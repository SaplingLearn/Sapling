"""
backend/services/quiz/attempts.py — moved from routes/quiz.py (#118).

Attempt lifecycle: the derived status, the owned-attempt load and its
refusals, the lazy abandon sweep, the attempt insert, and the /answer and
/abandon handler bodies (#542 D2, #541 C1, #537 G4, #760).

Function bodies are verbatim from the route; names (leading
underscores included) are unchanged, and routes/quiz.py re-exports them.
"""
import logging
from datetime import datetime, timedelta, timezone

from starlette.requests import Request

from db.async_connection import arpc
from db.connection import is_unique_violation, table
from db.scope import service_scope
from models import AnswerQuestionBody
from services.auth_guard import get_session_user_id, guard_off_loop, require_self
from services.quiz.config import QUIZ_ATTEMPT_ABANDON_TTL_HOURS
from services.quiz.errors import QuizAPIError, QuizErrorCode
from services.encryption import bind, encrypt_json, decrypt_json_column
from services.quiz.grading import WRITTEN_TYPES, grade_written
from services.timestamps import parse_ts
from services.quiz.wire import _strip_answer_key, _written_response_text
from learning import quiz_evidence
from learning.evidence import stated_confidence

# Log records keep the name they had in routes/quiz.py before the #118 split:
# the move must not change what an operator (or a caplog test) filters on.
logger = logging.getLogger("routes.quiz")


def _abandon_cutoff() -> datetime:
    return datetime.now(timezone.utc) - timedelta(
        hours=QUIZ_ATTEMPT_ABANDON_TTL_HOURS
    )


#: THE stored-timestamp parser, now in `services/timestamps.py` so a service
#: can use it without importing a route (see that module). Kept as a
#: module-level name because this file's readers — and their tests — refer to
#: it by this one.
_parse_ts = parse_ts


def _attempt_status(attempt: dict, last_activity_at=None) -> str:
    """#542 D2: status is DERIVED from the timestamps, never stored, so it
    can't drift. An in-progress row past the TTL reads as abandoned even
    before the lazy sweep has stamped abandoned_at.

    `last_activity_at` is the newest recorded answer (quiz_responses):
    a quiz generated days ago but answered minutes ago is being WORKED ON,
    not abandoned — keying the TTL on created_at alone would strand the
    responses already recorded against it.
    """
    if attempt.get("completed_at"):
        return "completed"
    if attempt.get("abandoned_at"):
        return "abandoned"
    cutoff = _abandon_cutoff()
    latest = max(
        (t for t in (_parse_ts(attempt.get("created_at")),
                     _parse_ts(last_activity_at)) if t is not None),
        default=None,
    )
    if latest is not None and latest < cutoff:
        return "abandoned"
    return "in_progress"


def _attempt_not_found() -> QuizAPIError:
    """The one 404 for "that attempt isn't there" — raised from the load
    preamble and from both lost-claim re-reads."""
    return QuizAPIError(
        status_code=404,
        code=QuizErrorCode.QUIZ_ATTEMPT_NOT_FOUND,
        message="We couldn't find that quiz.",
    )


def _already_completed() -> QuizAPIError:
    """The one 409 for "that attempt is already scored"."""
    return QuizAPIError(
        status_code=409,
        code=QuizErrorCode.QUIZ_ATTEMPT_ALREADY_COMPLETED,
        message="This quiz has already been submitted.",
    )


def _load_owned_attempt(attempt_id: str, request: Request, columns: str = "*") -> dict:
    """Read one attempt or 404, then refuse anyone but its owner.

    Verbatim in four routes before #537 G4's review (get_attempt,
    answer_question, submit_quiz, abandon_attempt). `columns` is a projection
    knob, not a policy one: `user_id` must be in it, because the ownership
    check is the whole point.

    The session is checked BEFORE the read: a request with none is a 401, not
    a lookup. Read first, it told a caller with no session which attempt ids
    exist (404 vs 401), and under `db_user_scope=enforce` the subjectless read
    was refused as a 500 (found by the security range, `make sec`). A
    signed-in stranger still gets 404 for an unknown id and 403 for another
    student's: the ids are random UUIDs, so that says nothing guessable.
    """
    get_session_user_id(request)
    rows = table("quiz_attempts").select(columns, filters={"id": f"eq.{attempt_id}"})
    if not rows:
        raise _attempt_not_found()
    attempt = rows[0]
    require_self(attempt["user_id"], request)
    return attempt


async def _aload_owned_attempt(attempt_id: str, request: Request, columns: str = "*") -> dict:
    """`_load_owned_attempt` on the async seam (#117), for `async def` routes."""
    await guard_off_loop(get_session_user_id, request)
    rows = await table("quiz_attempts").aselect(columns, filters={"id": f"eq.{attempt_id}"})
    if not rows:
        raise _attempt_not_found()
    await guard_off_loop(require_self, rows[0]["user_id"], request)
    return rows[0]


def _refuse_if_completed(attempt: dict) -> None:
    """409 on an attempt that has already been scored — the mirror of
    `_refuse_if_abandoned`, and the same shape everywhere it is used."""
    if attempt.get("completed_at"):
        raise _already_completed()


def _already_abandoned() -> QuizAPIError:
    """The one 409 for "that attempt is closed" — swept as stale (#542 D2) or
    discarded on purpose (#537 G4).

    The sentence covers BOTH ways a row gets that stamp, because nothing here
    can tell them apart — `abandoned_at` records when the row closed, not who
    closed it. The client's own copy for this code
    (`lib/quiz/errors.ts::QUIZ_ERROR_COPY`) says the same thing.

    A factory beside `_already_completed` rather than only the `_refuse_if_*`
    guard below, because #597's answer claim raises it from a RETURN VALUE
    (the attempt closed under the lock), not from a row it read.
    """
    return QuizAPIError(
        status_code=409,
        code=QuizErrorCode.QUIZ_ATTEMPT_ABANDONED,
        message="This quiz was discarded or expired. Start a new one when you're ready.",
    )


def _refuse_if_abandoned(attempt: dict) -> None:
    """409 on an attempt that is closed.

    Checks the STAMP, not the derived TTL: a student mid-quiz whose
    attempt merely crossed the age cutoff keeps working (their answers
    refresh the activity clock — see _attempt_status), but once the stamp is
    on the row the attempt is closed.
    """
    if attempt.get("abandoned_at"):
        raise _already_abandoned()


def _recent_activity(attempt_ids: set[str]) -> dict[str, str]:
    """Newest answer time per attempt, among answers inside the abandon window.

    The `last_activity_at` half of `_attempt_status`, read in bulk. Only
    answers newer than the cutoff can change a derived status (an answer is
    never older than its attempt's `created_at`), so filtering on the cutoff
    keeps the read small without changing any answer. Raises on a failed read:
    callers decide whether "unknown" means skip (the sweep) or fall back.
    """
    if not attempt_ids:
        return {}
    rows = table("quiz_responses").select(
        "attempt_id,answered_at", filters=_activity_filters(attempt_ids),
    ) or []
    return _latest_answers(rows)


async def _arecent_activity(attempt_ids: set[str]) -> dict[str, str]:
    """`_recent_activity` on the async seam (#117), for `async def` readers."""
    if not attempt_ids:
        return {}
    rows = await table("quiz_responses").aselect(
        "attempt_id,answered_at", filters=_activity_filters(attempt_ids),
    ) or []
    return _latest_answers(rows)


def _activity_filters(attempt_ids: set[str]) -> dict:
    return {
        "attempt_id": f"in.({','.join(sorted(attempt_ids))})",
        "answered_at": f"gte.{_abandon_cutoff().isoformat()}",
    }


def _latest_answers(rows: list[dict]) -> dict[str, str]:
    latest: dict[str, str] = {}
    for r in rows:
        aid, ts = r.get("attempt_id"), r.get("answered_at")
        if not aid or not ts:
            continue
        prev = latest.get(aid)
        parsed, prev_parsed = _parse_ts(ts), _parse_ts(prev)
        if prev is None or (
            parsed is not None and (prev_parsed is None or parsed > prev_parsed)
        ):
            latest[aid] = ts
    return latest


def _sweep_abandoned(user_id: str, *, active_attempt_ids: set[str] | None = None) -> None:
    """Stamp abandoned_at on this user's stale in-progress attempts (#542
    D2). Conditional-update filters arbitrate — same idiom as the submit
    claim — and it runs lazily on the read paths, so no scheduler is
    needed. Best-effort: a failure never breaks the read.

    #760: "stale" is `_attempt_status`'s rule, not `created_at` alone. An
    attempt generated more than a TTL ago but ANSWERED inside it is being
    worked on; stamping it (as opening history used to) made the student's
    next answer and submit 409. Candidates old by `created_at` are checked
    against their recent responses and the live ones are exempted. If that
    activity read fails, nothing is swept — a later read will try again,
    whereas a wrong stamp cannot be taken back.

    `active_attempt_ids` are attempts the caller already knows are live.
    """
    filters = {
        "user_id": f"eq.{user_id}",
        "completed_at": "is.null",
        "abandoned_at": "is.null",
        "created_at": f"lt.{_abandon_cutoff().isoformat()}",
    }
    try:
        candidates = table("quiz_attempts").select("id", filters=filters) or []
        stale = {r["id"] for r in candidates if r.get("id")}
        stale -= active_attempt_ids or set()
        if stale:
            stale -= set(_recent_activity(stale))
        if not stale:
            return
        filters["id"] = f"in.({','.join(sorted(stale))})"
        # Service role (audit L6): a student's token cannot UPDATE
        # quiz_attempts. `filters` already pins `user_id`.
        with service_scope():
            table("quiz_attempts").update(
                {"abandoned_at": datetime.now(timezone.utc).isoformat()},
                filters=filters,
                # The sweep is a side effect of a READ; without this PostgREST's
                # global Prefer: return=representation drags every swept row
                # back in full — including the encrypted questions_json /
                # answers_json blobs — on each history page load.
                prefer_return_minimal=True,
            )
    except Exception:
        logger.exception("quiz: abandon sweep failed user=%s", user_id)


#: The columns a new attempt row may carry. The INSERT is the student's own
#: write (its policy also checks that the concept node is theirs), and their
#: token holds INSERT on exactly these: everything an attempt earns later
#: (completion, score, answers, the mastery snapshot, a discard) is written by
#: the service role (audit L6). PostgREST refuses a whole row for one key
#: outside the grant, so a new column goes here AND into the grant in a
#: migration (pattern: 20261203*_schema_hardening_permission_narrowings.sql).
#: `session_mode` (an Exam Twin start, learning/quiz_session_mode.py) is granted
#: by the learning system's hardening unit
#: (20261206174653_learning_system.sql, unit 20261206180000_learning_system_hardening).
#: `concept_node_ids` (a quiz over several concepts, services/quiz/multi.py) by
#: 20261207062112_quiz_attempts_concept_node_ids_insert_grant.sql.
ATTEMPT_INSERT_COLUMNS = frozenset({
    "id", "user_id", "concept_node_id", "concept_node_ids", "difficulty", "questions_json",
    "exam_days_away", "session_mode", "created_at",
})


def _insert_attempt(attempt_row: dict) -> None:
    """Write the attempt row. A refused insert raises: `generate_quiz` refunds
    the slot, records `quiz.generation_failed` and answers a retryable 502
    (#760).

    A key outside `ATTEMPT_INSERT_COLUMNS` is refused here, before the
    database is asked: under the service role it would be written, and under
    a student's token it would fail only in production.

    There is no retry without `exam_days_away`. The column has been in every
    environment since 20260822090747; the retry that covered the deploy
    window ran on ANY failure and would have hidden a schema that really lost
    the column, with quizzes still working and the measurement gone.
    """
    extra = sorted(set(attempt_row) - ATTEMPT_INSERT_COLUMNS)
    if extra:
        raise ValueError(
            f"quiz attempt insert names server-decided column(s) {extra}; "
            "see ATTEMPT_INSERT_COLUMNS"
        )
    table("quiz_attempts").insert(attempt_row)


#: The #597 claim function (migration
#: 20261206125000_quiz_response_insert_if_attempt_open). Named here so a test
#: and an operator both find it by one name.
RESPONSE_CLAIM_FN = "insert_quiz_response_if_attempt_open"


async def _insert_response_if_attempt_open(row: dict, user_id: str) -> str:
    """Insert one `quiz_responses` row, but only while its attempt is open.

    Returns the function's outcome: 'inserted', 'abandoned', 'completed',
    'not_found' or 'not_owner' (see the migration). A UNIQUE violation on
    (attempt_id, question_index) is raised, not returned — the caller
    arbitrates that race with `is_unique_violation`, as the plain insert did.

    Service role, and NOT for convenience: this write is one a student's token
    could do (it holds INSERT on `quiz_responses` plus an owner-scoped policy
    keyed through `quiz_attempts.user_id`), and the opt-out widens nothing —
    the same columns, the same table, and nothing written to `quiz_attempts`
    at all. What it buys is the ROW LOCK. The function's
    `SELECT … FOR KEY SHARE` on `quiz_attempts` is what makes the check and the
    insert atomic, and under RLS a locking read applies that table's UPDATE
    policy as well as its SELECT one — which 20261203211919 §5 revokes and
    drops for `authenticated`. A student-token caller therefore cannot take
    the lock, and without the lock this is only the pre-read again, one
    statement lower down.

    EXECUTE is granted to `service_role` alone (PostgREST exposes every
    public-schema function and the frontend ships the anon key), and the OWNER
    is checked twice: here, in the arguments the function is given, and again
    inside it — because the function runs with RLS behind it and has no
    session of its own to check. The route has already loaded the attempt as
    the student, so this adds no authority the request did not have.

    `answer_text` is 🔒 and is passed as the ciphertext Python already sealed
    against this row's keys (`bind(..., row)`), so the function never moves a
    sealed value between rows.
    """
    with service_scope():
        out = await arpc(RESPONSE_CLAIM_FN, {
            "p_attempt_id": row["attempt_id"],
            "p_user_id": user_id,
            "p_question_index": row["question_index"],
            "p_selected_index": row.get("selected_index"),
            "p_is_correct": row["is_correct"],
            "p_time_ms": row.get("time_ms"),
            "p_confidence": row.get("confidence"),
            "p_answer_text": row.get("answer_text"),
        })
    # A function returning a scalar comes back bare; PostgREST wraps a set.
    if isinstance(out, list):
        out = out[0] if out else None
    return str(out) if out is not None else ""


async def _stated(body: AnswerQuestionBody, user_id: str, written: bool) -> float | None:
    """The confidence an answer stores (learning-loop spec §13 A132), or None.

    The stated confidence is the learning system's (owner decision
    2026-11-18, #866 K46)."""
    if body.confidence is None:
        return None
    return stated_confidence(
        body.confidence, idk=written and quiz_evidence.is_idk_answer(body.answer_text)
    )


def _refuse_unless_inserted(outcome: str, attempt_id: str) -> None:
    """#597: turn the claim function's verdict into the route's own refusals.

    Refuse with the SAME errors the pre-read refusals raise: which side of the
    race the student lost on is not something the client should have to tell
    apart, and the copy for both codes already covers "discarded or expired"
    (`_refuse_if_abandoned`).
    """
    if outcome == "abandoned":
        raise _already_abandoned()
    if outcome == "completed":
        raise _already_completed()
    if outcome == "not_found":
        # Deleted under us between the load and the claim.
        raise _attempt_not_found()
    if outcome != "inserted":
        # 'not_owner', or a value this code does not know. The route checked
        # ownership before it got here, so either is a bug rather than a
        # student error; 404 is the same answer the load preamble gives a
        # stranger, and it leaks nothing.
        logger.error(
            "quiz: answer claim refused unexpectedly (%s) attempt=%s", outcome, attempt_id,
        )
        raise _attempt_not_found()


async def answer_question(attempt_id: str, body: AnswerQuestionBody, request: Request):
    """#541 C1: grade one question server-side and record the response.

    Idempotent on (attempt_id, question_index): re-answering returns the
    FIRST recorded response (`recorded: false` marks the replay) rather
    than overwriting — no revision, decided for the #537 revamp flow.
    """
    attempt = await _aload_owned_attempt(attempt_id, request)
    _refuse_if_completed(attempt)
    _refuse_if_abandoned(attempt)

    questions = decrypt_json_column(
        attempt["questions_json"], bind=bind("quiz_attempts", "questions_json", attempt_id),
    ) or []
    if body.question_index >= len(questions):
        raise QuizAPIError(
            status_code=400,
            code=QuizErrorCode.QUIZ_QUESTION_INVALID,
            message="That question isn't part of this quiz.",
        )
    question = questions[body.question_index]
    options = question.get("options", [])
    written = question.get("type") in WRITTEN_TYPES
    if (written and body.answer_text is None) or (not written and body.selected_index is None):
        raise QuizAPIError(status_code=400, code=QuizErrorCode.QUIZ_QUESTION_INVALID,
                           message="Use the answer format shown for this question.")
    if not written and body.selected_index >= len(options):
        raise QuizAPIError(
            status_code=400,
            code=QuizErrorCode.QUIZ_QUESTION_INVALID,
            message="That answer choice isn't part of this question.",
        )
    # Wire ids are 1-based, question_index is 0-based. When the client sends
    # both, they must agree — otherwise passing the displayed id as the index
    # silently grades the NEXT question and idempotency locks that in.
    if body.question_id is not None and body.question_id != question.get("id"):
        raise QuizAPIError(
            status_code=400,
            code=QuizErrorCode.QUIZ_QUESTION_INVALID,
            message="That answer doesn't match the question it was sent for.",
        )

    # The correct option is a property of the question, not of the answer —
    # resolve it once. -1 means a malformed item with no correct option,
    # which must never grade correct (same rule as submit's #129 fix).
    correct_index = next(
        (i for i, o in enumerate(options) if o.get("correct")), -1
    )

    def _is_correct(selected_index: int | None, answer_text: str | None = None) -> bool:
        if written:
            return grade_written(question, answer_text or "")
        return correct_index >= 0 and correct_index == selected_index

    recorded = True
    response_row = None
    this_answer = {
        "attempt_id": f"eq.{attempt_id}",
        "question_index": f"eq.{body.question_index}",
    }
    existing = await table("quiz_responses").aselect("*", filters=this_answer)
    if existing:
        recorded = False
        response_row = existing[0]
    else:
        row = {
            "attempt_id": attempt_id,
            "question_index": body.question_index,
            "selected_index": body.selected_index,
            "is_correct": _is_correct(body.selected_index, body.answer_text),
            "time_ms": body.time_ms,
            # Learning-loop spec §13 A132: the stated label's
            # STUDENT_CONFIDENCE_LEVELS value, or None for a skip; an idk
            # written answer states none (A127 (c)). Submit carries it onto
            # the question's evidence. Kept only with the loop on (K46).
            "confidence": await _stated(body, attempt["user_id"], written),
        }
        if written:
            row["answer_text"] = encrypt_json(
                {"text": body.answer_text},
                bind=bind("quiz_responses", "answer_text", row),
            )
        # #597: the refusals above are a FAST PATH, not the arbitration. They
        # read the attempt and then this inserts, and a Discard (#537 G4 made
        # it a button, reachable from a second tab in seconds) landing between
        # the two used to record a graded response against a closed attempt.
        # The accepted-risk comment that stood here is gone with the race: the
        # check and the insert are now one locked sequence inside
        # `insert_quiz_response_if_attempt_open`, because an INSERT into
        # `quiz_responses` conditioned on `quiz_attempts`'s state has no atomic
        # PostgREST form (`insert … where` is not on the wire).
        try:
            outcome = await _insert_response_if_attempt_open(row, attempt["user_id"])
        except Exception as exc:
            # ONLY a unique violation is a lost race (`is_unique_violation`,
            # not a bare `except`): a concurrent answer to the SAME index won,
            # the UNIQUE arbitrated, and whatever it wrote is the answer.
            # Anything else — a refused call, a 500, a transport failure — is a
            # real error, and swallowing it here used to turn it into a 404 via
            # the empty re-read below.
            if not is_unique_violation(exc):
                raise
            recorded = False
            raced = await table("quiz_responses").aselect("*", filters=this_answer)
            if not raced:
                raise
            response_row = raced[0]
        else:
            _refuse_unless_inserted(outcome, attempt_id)
            response_row = row

    next_index = body.question_index + 1
    next_question = (
        _strip_answer_key([questions[next_index]])[0]
        if next_index < len(questions)
        else None
    )
    return {
        # Echo both addressing schemes so a client that mixed them up sees
        # it immediately rather than discovering it at submit time.
        "question_index": body.question_index,
        "question_id": question.get("id"),
        "is_correct": _is_correct(response_row["selected_index"],
                                  _written_response_text(response_row)),
        "correct_answer": question.get("correct_answer") if written else None,
        **({"answer_text": _written_response_text(response_row)} if written else {}),
        "correct_index": correct_index,
        "explanation": question.get("explanation", ""),
        "next_question": next_question,
        "recorded": recorded,
    }


async def abandon_attempt(attempt_id: str, request: Request):
    """#537 G4: close an unfinished attempt ON PURPOSE.

    Before this route, quiz home's "Discard" was a localStorage flag
    (`lib/quiz/session.ts::dismissAttempt`): the row stayed in_progress until
    D2's 24h sweep found it, so the resume strip came back on the student's
    phone, in a second tab, and in this browser the moment the key was
    cleared. Nothing new is stored — the client writes the same `abandoned_at`
    stamp `_sweep_abandoned` writes; it is just allowed to say "now".

    Idempotent by design: a second abandon is a 200 no-op carrying the stamp
    already on the row. The client fires this and forgets it, so a retry after
    a dropped response must not surface as an error. A COMPLETED attempt 409s
    instead — the score, mastery and XP are already paid out, and there is
    nothing here that could take them back.
    """
    attempt = await _aload_owned_attempt(
        attempt_id,
        request,
        # Not "*": the decision needs the owner and three timestamps, and
        # there is no reason to drag the encrypted questions_json blob across
        # the wire to write one column.
        columns="id,user_id,created_at,completed_at,abandoned_at",
    )
    _refuse_if_completed(attempt)

    abandoned_at = attempt.get("abandoned_at")
    if not abandoned_at:
        now = datetime.now(timezone.utc).isoformat()
        # The same conditional claim submit uses: the FILTERS arbitrate, so a
        # concurrent submit and abandon cannot both win the row. The read
        # above is only the fast path.
        #
        # NOT `prefer_return_minimal`: the returned rows ARE the arbitration
        # (`[]` means someone else won), and minimal mode returns `[]`
        # unconditionally (db/connection.py) — every discard would read as
        # lost.
        #
        # What the stamp means: `abandoned_at` records when the row was
        # CLOSED, not when it went quiet. Discarding an attempt that was
        # already dead by the TTL therefore writes the moment of the click.
        # Nothing consumes the column as an elapsed time today — the derived
        # status only asks whether it is set — and a consumer that wants "when
        # did this go quiet" wants `created_at` plus the last response, which
        # is what `_attempt_status` already computes.
        #
        # Service role (audit L6): a student's token cannot UPDATE
        # quiz_attempts, so the owner the route just checked goes in the
        # filter in place of the row-level policy.
        with service_scope():
            claimed = await table("quiz_attempts").aupdate(
                {"abandoned_at": now},
                filters={
                    "id": f"eq.{attempt_id}",
                    "user_id": f"eq.{attempt['user_id']}",
                    "completed_at": "is.null",
                    "abandoned_at": "is.null",
                },
            )
        if claimed:
            # `now` is the value this request WROTE, so preferring the echoed
            # column and falling back to it is the same timestamp either way.
            abandoned_at = claimed[0].get("abandoned_at") or now
        else:
            # Losing the claim is not an error on its own — it means the row
            # moved between the read and the write. Re-read to find out which
            # way: a submit that got there first must 409 rather than be
            # reported back as a successful discard.
            current_rows = await table("quiz_attempts").aselect(
                "completed_at,abandoned_at",
                filters={"id": f"eq.{attempt_id}"},
            )
            if not current_rows:
                # Deleted under us. There is no stamp to report and no row to
                # report it for — the same 404 the top of the route gives.
                raise _attempt_not_found()
            current = current_rows[0]
            _refuse_if_completed(current)
            # A concurrent abandon (or the sweep) won; its stamp is the
            # answer. No `or now` fallback: this request wrote NOTHING, so
            # substituting its own clock would invent a stamp for a row whose
            # real state we just failed to explain. If the row somehow reads
            # open here, that is what the response says (`abandoned_at: null`,
            # status `in_progress`) — the honest answer to "we did not close
            # it", rather than a fabricated success.
            abandoned_at = current.get("abandoned_at")

    return {
        "quiz_id": attempt_id,
        # DERIVED like every other status the quiz routes report, never the
        # literal "abandoned" — this endpoint must not be the one place that
        # can disagree with the read paths.
        "status": _attempt_status({**attempt, "abandoned_at": abandoned_at}),
        "abandoned_at": abandoned_at,
    }
