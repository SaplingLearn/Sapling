"""
backend/services/quiz/submission.py — moved from routes/quiz.py (#118).

POST /submit: grading a claimed attempt, the score/mastery writes, the
background quiz-context update and the G8 gamification block.

Function bodies are verbatim from the route; names (leading
underscores included) are unchanged, and routes/quiz.py re-exports them.
"""
import json
import logging
import os
from datetime import datetime, timedelta, timezone

from starlette.background import BackgroundTasks
from starlette.requests import Request

import config
from agents._providers import UnregisteredHandlerError
from agents._run import run_agent_sync
from agents.quiz_context import quiz_context_agent
from agents.usage import record_agent_usage
from db.connection import pg_quote_value, table
from db.scope import runs_as_service, service_scope
from models import SubmitQuizBody
from services import events_service
from services import llm_budget
from services.quiz.errors import QuizAPIError, QuizErrorCode
from services.profiles import get_display_name
from services.prompt_safety import neutralize_delimiters, wrap_untrusted
from services.encryption import bind, encrypt_json, decrypt_json_column
from services.quiz.grading import WRITTEN_TYPES, grade_written
from services.graph_service import apply_graph_update
from services import quiz_learning
from learning import quiz_evidence, quiz_gates
from learning.help_ledger import max_help_many
from learning.params import RUNG_ASSISTED_MIN, RUNG_NO_CREDIT_MIN
from services.quiz.context import get_quiz_context, save_quiz_context
from services.quiz.distractors import build_distractor_profile
from services.gamification_service import me_snapshot
from services.xp_service import XpAward, award_xp_safe
from services.request_context import current_request_id
from services.quiz.identity import wire_question_hash
from services.quiz.unmoved import mastery_unmoved
from services.quiz.attempts import (
    _already_completed,
    _attempt_not_found,
    _load_owned_attempt,
    _refuse_if_abandoned,
    _refuse_if_completed,
)
from services.quiz.multi import (
    ConceptWrite,
    all_written,
    attempt_concept_ids,
    concept_results as multi_concept_results,
    load_attempt_concepts,
    question_indexes_by_concept,
    tag_evidence,
    tagged_only,
    write_concept_evidence,
)
from services.quiz.wire import _written_response_text

# Log records keep the name they had in routes/quiz.py before the #118 split:
# the move must not change what an operator (or a caplog test) filters on.
logger = logging.getLogger("routes.quiz")


# One dirname more than in routes/quiz.py: this file sits a level deeper.
PROMPTS_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "prompts")


def _load_prompt(name: str) -> str:
    with open(os.path.join(PROMPTS_DIR, name)) as f:
        return f.read()


def _gamification_block(
    user_id: str, award: XpAward | None, quiz_id: str,
) -> dict:
    """G8: the XP/streak numbers the results screen needs, in the submit reply.

    Before this the close screen had to read `GET /api/gamification/me` once
    before the session and once after the submit and subtract — two extra
    round trips whose race or failure showed the student a blank where their
    XP should be (`frontend/src/lib/quiz/useGamificationDelta.ts`). The
    snapshot is built by `services/gamification_service.me_snapshot`, the same
    function `/api/gamification/me` serves, so the inline numbers and the
    endpoint can never disagree.

    The block has two independent halves, and each failure is reported as
    itself rather than papered over with a plausible number:

    * the AWARD half (`xp_awarded`, `leveled_up`, `duplicate`) comes off the
      `XpAward` already in memory and costs no query. All three are `None`
      TOGETHER when the XP write failed and `award_xp_safe` swallowed it —
      there is no award to report, and the client's rule is to omit the XP
      line rather than invent one.
    * the CARD half is the `/me` snapshot. If that read fails the award half
      still ships ALONE. It cost nothing to produce, the `/me` fallback that
      would otherwise supply it is aimed at the same database that just
      failed, and R-9a tells a migrated client to have dropped those reads
      entirely — so the fallback is least likely to work on exactly the
      request that needs it.

    `leveled_up` and `duplicate` ride along because a client cannot
    reconstruct either: three different paths all report `xp_awarded: 0` (a
    disabled rule, a zero-amount rule, an idempotent replay), and spotting a
    level-up without `leveled_up` means re-adding the round trip this block
    exists to remove.

    `xp_awarded` is what the `quiz_completed` award paid, which is the amount
    written to the `xp_events` ledger. A badge earned by the same submit pays
    its own XP separately; that is not in `xp_awarded` but IS in `total_xp`,
    which is read after the achievement pass.
    """
    paid = {
        "xp_awarded": award.awarded if award else None,
        "leveled_up": award.leveled_up if award else None,
        "duplicate": award.duplicate if award else None,
    }
    try:
        snapshot = me_snapshot(user_id)
    except Exception:
        # Display data must never fail the action that earned it — the same
        # rule `award_xp_safe` follows for the write itself. But swallowing it
        # silently is what let #529 live 51 days undetected in this very
        # function, so the log line is paired with a countable event exactly
        # as `_update_context` pairs its own.
        logger.exception(
            "quiz: gamification snapshot failed quiz_id=%s user=%s",
            quiz_id, user_id,
        )
        events_service.log_event(
            "quiz.gamification_snapshot_failed",
            category="error",
            user_id=user_id,
            request_id=current_request_id(),
            payload={"quiz_id": quiz_id},
        )
        return paid
    return {**paid, **snapshot}


def _quiz_evidence(
    concept_node_id: str,
    questions: list,
    results: list[dict],
    stated: list[float | None] | None = None,
) -> list[dict]:
    """PKG-11: one `learning.evidence.Evidence` dict per graded question.

    Every quiz format conservatively uses the existing "mc" likelihood
    bucket (spec §3.1, §13 A10). Multiple choice records a selected label;
    short_answer, numeric and symbolic record typed text and deterministically
    compare it with stored keys. Typed input alone supplies neither the reason
    required by "mc_reasoned" nor rubric/reference-grounded "free_response"
    evidence, so it does not earn a strong channel.

    `question_hash` reads the stored identity (E5) or recomputes it; None when
    the stored item has none. The caller applies the same rolling replay guard
    and help-ledger floor to every format. Otherwise Evidence keeps its model
    defaults, including rung 0 and derived weight; quiz grades do not invent
    learning-check planning provenance. The student's self-reported confidence
    is NOT Evidence.confidence (that field is grader confidence, spec §5): it
    is `student_confidence` (spec §13 A132, as A127 (f)), `stated[i]` for the
    i-th question, written only when one was stated — an evidence dict without
    one is exactly the dict it was before A132.
    """
    stated = stated or []
    out = []
    for i, (question, result) in enumerate(zip(questions, results, strict=True)):
        ev = {
            "node_id": concept_node_id,
            "channel": "mc",
            "correct": bool(result["correct"]),
            "question_hash": wire_question_hash(question),
            "check_item_id": None,
            "session_id": None,
        }
        confidence = stated[i] if i < len(stated) else None
        if confidence is not None:
            ev["student_confidence"] = confidence
        out.append(ev)
    return out


def _lint_gate(
    user_id: str,
    quiz_id: str,
    concept_node_id: str,
    questions: list,
    results: list[dict],
    evidence: list[dict],
) -> list[dict]:
    """Learning-loop spec §13 A132: keep an answer to a flawed item out of
    mastery evidence. `evidence[i]` is `questions[i]`'s (`_quiz_evidence`).
    An item carrying one of `quiz_evidence.EVIDENCE_EXCLUDING_FLAGS` (its
    stored `lint_flags`, or the linter's answer now for a question stored
    without them) writes nothing, whichever way it was answered, and claims
    no farm-guard window (this runs first). One `quiz.evidence_excluded`
    event per such item: ids, codes and the outcome only. The score and the
    results are not touched."""
    kept: list[dict] = []
    for question, result, ev in zip(questions, results, evidence, strict=True):
        flags = quiz_evidence.question_lint_flags(question)
        # Spec §13 A145: a question its item gate did not verify is no
        # evidence either ([] for a question stored without a gate: one stored
        # before the gates shipped).
        excluded_by = quiz_evidence.evidence_exclusion(flags) + quiz_gates.evidence_exclusion(question)
        if not excluded_by:
            kept.append(ev)
            continue
        events_service.log_event(
            "quiz.evidence_excluded",
            category=events_service.SYSTEM_CATEGORY,
            user_id=user_id,
            request_id=current_request_id(),
            payload={
                "quiz_id": quiz_id,
                "concept_node_id": concept_node_id,
                "question_hash": ev.get("question_hash"),
                "flags": flags,
                "excluded_by": excluded_by,
                "correct": bool(result.get("correct")),
            },
        )
    return kept


#: † spec §13 A100 (tightens A94): a quiz question earns at most one evidence per
#: student per this ROLLING window (never a UTC calendar day: two submits either
#: side of midnight were two evidences ten minutes apart)
QUIZ_EVIDENCE_WINDOW_HOURS = 24
_CLAIMS = "quiz_evidence_claims"  # migration 20261001060408


@runs_as_service  # spec §13 A148: quiz_evidence_claims is service-only (learning loop)
def _claim_quiz_evidence(user_id: str, attempt_id: str, hashes: list[str], now: datetime) -> set[str]:
    """Spec §13 A100: the hashes THIS submit may write evidence for — the ones it
    claims in quiz_evidence_claims, by two database-arbitrated statements: an
    insert that ignores an existing (student, hash) row (a fresh hash), then a
    conditional update of a claim older than the window (a stale one). Two
    concurrent submits sharing a hash: exactly one claims it. Raises on a failed
    store call (the caller writes nothing)."""
    wanted = sorted(set(hashes))
    if not wanted:
        return set()
    stamp = now.isoformat()
    claims = table(_CLAIMS)
    inserted = claims.insert_ignore_duplicates(
        [
            {"user_id": user_id, "question_hash": qh, "attempt_id": attempt_id, "claimed_at": stamp}
            for qh in wanted
        ],
        on_conflict="user_id,question_hash",
    ) or []
    claimed = {r["question_hash"] for r in inserted if r.get("question_hash") in wanted}
    stale = [qh for qh in wanted if qh not in claimed]
    if stale:
        cutoff = now - timedelta(hours=QUIZ_EVIDENCE_WINDOW_HOURS)
        renewed = claims.update(
            {"attempt_id": attempt_id, "claimed_at": stamp},
            filters={
                "user_id": f"eq.{user_id}",
                "question_hash": f"in.({','.join(pg_quote_value(qh) for qh in stale)})",
                "claimed_at": f"lt.{cutoff.isoformat()}",
            },
        ) or []
        claimed |= {r["question_hash"] for r in renewed if r.get("question_hash") in stale}
    return claimed


def _farm_guard(user_id: str, attempt_id: str, evidence: list[dict]) -> list[dict]:
    """`_farm_guard_outcome`'s kept evidence alone."""
    return _farm_guard_outcome(user_id, attempt_id, evidence)[0]


def _farm_guard_outcome(user_id: str, attempt_id: str, evidence: list[dict]) -> tuple[list[dict], bool]:
    """Owner decision 2 (spec §13 A94, tightened by A100): quiz farming. A question
    counts at most ONCE per (student, question_hash) per rolling
    QUIZ_EVIDENCE_WINDOW_HOURS — decided by the guard's OWN claim journal
    (`_claim_quiz_evidence`), never by counting the evidence rows, so a
    concurrent submit and a dropped evidence insert both stay closed. Within
    one attempt a repeated hash counts once; questions with no hash count ONCE
    per (student, node, attempt). A failed claim writes nothing (fail closed:
    the score stands, mastery does not move). Answers (kept, whether the claim
    was answered): False only for that failed claim (#866 K40)."""
    hashes = [e["question_hash"] for e in evidence if e.get("question_hash")]
    try:
        claimed = _claim_quiz_evidence(user_id, attempt_id, hashes, datetime.now(timezone.utc))
    except Exception:  # noqa: BLE001 - #760 best effort: the score is persisted, so the attempt just moves nothing
        logger.warning("quiz: evidence claim failed; the attempt moves nothing", exc_info=True)
        return [], False
    out: list[dict] = []
    used: set[str] = set()
    hashless_seen = False
    for ev in evidence:
        qh = ev.get("question_hash")
        if qh:
            if qh not in claimed or qh in used:
                continue
            used.add(qh)
        else:
            if hashless_seen:
                continue
            hashless_seen = True
        out.append(ev)
    return out, True


def _help_floor(
    user_id: str, evidence: list[dict], answered_at: dict[str, datetime] | None = None,
) -> list[dict]:
    """Spec §13 A99: quiz evidence carries the help ledger's floor (A93). A
    question the student had help on — a quiz-ask session about it
    (services/quiz_ask.py, RUNG_NO_CREDIT_MIN), or any loop help on the same
    hash — is graded at that rung: assisted at RUNG_ASSISTED_MIN.., no upward
    credit at RUNG_NO_CREDIT_MIN.. (`learning.evidence.evidence_weight`). One
    batched read (`help_ledger.max_help_many`); a failed read floors EVERY
    hashed question at RUNG_NO_CREDIT_MIN (fail closed). Hashless questions have
    no ledger identity, so nothing can be recorded against them either.

    `answered_at` (#866 K20): {hash: when its answer was recorded through
    /answer}. Help on that hash recorded afterwards — "Ask about this" opens
    only on an answer already locked — does not floor the answer it followed;
    an answer known only from the submit payload has no time and keeps every
    row (fail closed)."""
    hashes = [e["question_hash"] for e in evidence if e.get("question_hash")]
    if not hashes:
        return evidence
    cutoffs = {h: answered_at[h] for h in hashes if answered_at and h in answered_at}
    try:
        floors = max_help_many(user_id, hashes, **({"before": cutoffs} if cutoffs else {}))
    except Exception:  # noqa: BLE001 - fail closed: an unreadable help ledger gives hashed questions no credit
        logger.warning("quiz: help ledger unreadable; hashed questions carry no credit", exc_info=True)
        floors = dict.fromkeys(hashes, RUNG_NO_CREDIT_MIN)
    for ev in evidence:
        floor = int(floors.get(ev.get("question_hash"), 0) or 0)
        if floor >= RUNG_ASSISTED_MIN:
            ev["max_rung"] = floor
            ev["assisted"] = True
    return evidence


def _mastery_span(applied, shown_before: float) -> tuple[float, float]:
    """PKG-11: (before, last after) over the changes the graph reported.

    The loop path applies one evidence per question, so the attempt's
    after is the last change's. "Before" is the mastery the screens showed
    (the node's stored score), never the graph's first `before`: that is
    the BKT p_before — the prior of an unmeasured concept or a decayed
    estimate — which no screen showed (#866 K19; the study guide's answer
    does the same). An unrecognisable return degrades to "no change", as
    the legacy reduction does.
    """
    recognised = [
        c for c in (applied or [])
        if isinstance(c, dict) and c.get("after") is not None
    ]
    if not recognised:
        return shown_before, shown_before
    return shown_before, recognised[-1]["after"]


def _answered_times(questions: list[dict], recorded_by_index: dict) -> dict[str, datetime]:
    """#866 K20: {question_hash: when its response was recorded} for the
    questions answered through /answer (an unreadable time is left out)."""
    out: dict[str, datetime] = {}
    for i, q in enumerate(questions):
        raw = (recorded_by_index.get(i) or {}).get("answered_at")
        qh = wire_question_hash(q) if isinstance(q, dict) else None
        if not raw or not qh:
            continue
        try:
            at = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        except ValueError:
            continue
        out[qh] = at if at.tzinfo else at.replace(tzinfo=timezone.utc)
    return out


def _grade_submission(
    body: SubmitQuizBody, questions: list[dict],
) -> tuple[list[dict], list[dict], int, list[float | None], dict[str, datetime]]:
    """Grade a claimed attempt: (results, graded_answers, score, stated,
    answered_at) — `answered_at` per `_answered_times` (#866 K20).

    `stated[i]` is the confidence the student stated on question i's
    recorded response (learning-loop spec §13 A132), as the exact
    STUDENT_CONFIDENCE_LEVELS value (`quiz_evidence.evidence_confidence`), or
    None: skipped, idk, or answered only through the submit payload, which
    carries no statement."""
    # #541 C4: responses recorded through /attempts/{id}/answer are the
    # source of truth — a payload answer for the same question is ignored
    # (the recorded response was graded at answer time; letting the final
    # POST override it would reopen the client-side-grading hole C exists
    # to close). Questions never answered through C1 fall back to the
    # submitted payload, so the current all-at-the-end client keeps working.
    recorded_rows = table("quiz_responses").select(
        "attempt_id,question_index,selected_index,answer_text,confidence,answered_at",
        filters={"attempt_id": f"eq.{body.quiz_id}"},
    ) or []
    recorded_by_index = {r["question_index"]: r for r in recorded_rows}
    stated = [
        quiz_evidence.evidence_confidence((recorded_by_index.get(i) or {}).get("confidence"))
        for i in range(len(questions))
    ]

    answer_map = {str(a.question_id): a.selected_label for a in body.answers}
    results = []
    # The reconciled answer set — what was ACTUALLY graded, which is what
    # answers_json must persist. Storing the raw payload instead left a
    # recorded-only submit with a full score beside an empty answer list,
    # and a contradicted payload answer stored despite losing to the
    # recorded response.
    graded_answers: list[dict] = []
    score = 0
    for q_index, q in enumerate(questions):
        qid = str(q["id"])
        recorded = recorded_by_index.get(q_index)
        if q.get("type") in WRITTEN_TYPES:
            # Written responses must have been accepted through /answer. Never
            # let a submission payload override the first recorded response.
            selected_text = _written_response_text(recorded) if recorded else ""
            is_correct = grade_written(q, selected_text)
            if selected_text:
                graded_answers.append({"question_id": q["id"], "answer_text": selected_text})
            score += int(is_correct)
            results.append({"question_id": qid, "selected": selected_text,
                            "correct": is_correct, "correct_answer": q.get("correct_answer", ""),
                            "explanation": q.get("explanation", "")})
            continue
        if recorded is not None:
            sel_idx = recorded.get("selected_index")
            options = q.get("options", [])
            selected = (
                options[sel_idx]["label"]
                if isinstance(sel_idx, int) and 0 <= sel_idx < len(options)
                else ""
            )
        else:
            selected = answer_map.get(qid, "")
        if selected:
            graded_answers.append({
                "question_id": q["id"],
                "selected_label": selected,
            })
        correct_opt = next((o for o in q["options"] if o.get("correct")), None)
        correct_label = correct_opt["label"] if correct_opt else ""
        # #129: a malformed item with NO correct option must never grade as
        # correct — '' == '' would otherwise hand a free point whenever the
        # answer is also missing.
        is_correct = bool(correct_opt) and selected == correct_label
        if is_correct:
            score += 1
        results.append({
            "question_id": qid,
            "selected": selected,
            "correct": is_correct,
            "correct_answer": correct_label,
            "explanation": q.get("explanation", ""),
        })

    return results, graded_answers, score, stated, _answered_times(questions, recorded_by_index)


def _attempt_filter(quiz_id: str, user_id: str) -> dict:
    """The filter every submit write addresses its attempt with.

    Completion, the score, the answers and the mastery snapshot are decided
    by the server, so a student's database token cannot UPDATE quiz_attempts
    (schema audit 2026-12, L6) and each of those writes runs as the service
    role. No row-level policy stands behind a service-role write: the owner
    `_load_owned_attempt` checked against the session is in the filter
    instead."""
    return {"id": f"eq.{quiz_id}", "user_id": f"eq.{user_id}"}


def _release_submit_claim(quiz_id: str, claim_stamp: str, user_id: str) -> None:
    """Undo the submit claim when grading/scoring failed before any write.

    Conditional on THIS request's stamp and a still-NULL score, so it can
    only reopen the row this request closed and never one that was scored.
    Best-effort: if the release itself fails the attempt stays stranded,
    which is logged loudly rather than masking the original error.
    """
    try:
        with service_scope():  # audit L6: see _attempt_filter
            table("quiz_attempts").update(
                {"completed_at": None},
                filters={
                    **_attempt_filter(quiz_id, user_id),
                    "completed_at": f"eq.{claim_stamp}",
                    "score": "is.null",
                },
                prefer_return_minimal=True,
            )
    except Exception:
        logger.exception(
            "quiz: submit claim release failed; attempt stranded "
            "completed-but-scoreless quiz_id=%s", quiz_id,
        )


def _digest_prompt(
    user_id: str,
    concept_node_id: str,
    *,
    concept_name: str,
    student_name: str,
    score: int,
    total: int,
    results: list[dict],
    questions: list[dict],
) -> str:
    """The quiz-context update prompt for one concept's graded answers
    (`submit_quiz`'s prompt assembly, unchanged)."""
    existing_ctx = get_quiz_context(user_id, concept_node_id)
    # M8: the student's own answers (written answers are free text, and the
    # chosen distractors' wording rides along) and the previous notes the
    # model wrote from earlier answers are UNTRUSTED: each block goes in the
    # envelope, and the short scalars get delimiter neutralization. These
    # notes feed `common_mistakes`, which (aggregated across at least three
    # students) reaches classmates' quiz agents.
    return (
        _load_prompt("quiz_context_update.txt")
        .replace("{concept_name}", neutralize_delimiters(concept_name))
        .replace("{student_name}", neutralize_delimiters(student_name))
        .replace(
            "{existing_quiz_context_json}",
            wrap_untrusted(json.dumps(existing_ctx), source="previous learning notes")
            if existing_ctx else "{}",
        )
        .replace("{score}", str(score))
        .replace("{total}", str(total))
        .replace(
            "{quiz_results_json}",
            wrap_untrusted(json.dumps(results, indent=2), source="the student's quiz answers"),
        )
        # H2/#554: the wrong answers in WORDS. `results` carries labels only
        # ("picked B, answer was C"), which is not something a model can turn
        # into a misconception — it can only guess one. The option text lives
        # in questions_json, one join away, and has been sitting unread since
        # answers_json existed.
        .replace(
            "{distractor_profile_json}",
            wrap_untrusted(
                json.dumps(build_distractor_profile(questions, results), indent=2),
                source="the student's wrong answers",
            ),
        )
    )


def _digest_prompts(
    user_id: str,
    concept_node_id: str,
    *,
    concept_name: str,
    score: int,
    total: int,
    results: list[dict],
    questions: list[dict],
    concept_results: list[dict] | None,
) -> list[tuple[str, str]]:
    """(concept_node_id, prompt) for each quiz-context update this submit
    schedules: the attempt's one concept, or — for a quiz over several
    (spec 8.7) — each concept it asked about, on that concept's own questions
    and results, so one concept's mistakes are not written into another's
    notes."""
    # Display name lives on user_profiles (0024); resolve + decrypt via helper.
    student_name = get_display_name(user_id) or "Student"
    if concept_results is None:
        return [(concept_node_id, _digest_prompt(
            user_id, concept_node_id, concept_name=concept_name, student_name=student_name,
            score=score, total=total, results=results, questions=questions,
        ))]
    indexes = question_indexes_by_concept(
        questions, [r["concept_node_id"] for r in concept_results],
    )
    prompts: list[tuple[str, str]] = []
    for outcome in concept_results:
        own = indexes.get(outcome["concept_node_id"], [])
        prompts.append((outcome["concept_node_id"], _digest_prompt(
            user_id, outcome["concept_node_id"],
            concept_name=outcome.get("concept_name") or "Unknown", student_name=student_name,
            score=outcome["score"], total=outcome["total"],
            results=[results[i] for i in own], questions=[questions[i] for i in own],
        )))
    return prompts


def _schedule_digests(background_tasks: BackgroundTasks, update, digests, user_id, quiz_id, request_id) -> None:
    """One post-response quiz-context update per concept the quiz asked about."""
    for node_id, prompt in digests:
        background_tasks.add_task(update, prompt, user_id, node_id, quiz_id, request_id)


def _write_evidence(
    user_id: str,
    quiz_id: str,
    evidence: list[dict],
    node: dict,
    concept_node_id: str,
    concept_nodes: dict[str, dict] | None,
    background_tasks: BackgroundTasks,
) -> tuple[list, ConceptWrite | None]:
    """The submit's one evidence write: (the graph's changes for the attempt's
    concept, the multi-concept write or None).

    A single-concept attempt writes exactly as it always has and may raise
    (the caller's #760 handling). A quiz over several concepts (spec 8.7,
    `concept_nodes`) writes each evidence to its own concept, per course; the
    changes returned are then the FIRST concept's, which is what the attempt's
    `mastery_before`/`mastery_after` and the response's scalars describe.
    """
    if not evidence:
        return [], None
    if concept_nodes is None:
        return apply_graph_update(
            user_id, {"evidence": evidence}, course_id=node.get("course_id"),
            defer=background_tasks.add_task,
        ), None
    write = write_concept_evidence(
        user_id, quiz_id, evidence, nodes=concept_nodes, defer=background_tasks.add_task,
    )
    return write.changes.get(concept_node_id, []), write


def submit_quiz(body: SubmitQuizBody, background_tasks: BackgroundTasks, request: Request):
    attempt = _load_owned_attempt(body.quiz_id, request)
    user_id = attempt["user_id"]

    # #521: ciphertext str for new rows, plaintext JSONB for pre-backfill rows.
    questions = decrypt_json_column(
        attempt["questions_json"], bind=bind("quiz_attempts", "questions_json", body.quiz_id))

    # #129: completed_at is written on the first successful submit. A re-POST
    # of the same quiz_id must not re-run apply_graph_update (double mastery
    # delta + duplicate node_mastery_events row + streak bump), the background
    # quiz-context task, or achievements. 409 rather than replaying the original
    # 200: quiz_attempts stores no mastery_before/after, so faithfully
    # reconstructing the first response would need a migration.
    _refuse_if_completed(attempt)
    # An abandoned attempt must not pay out mastery, XP or achievements —
    # otherwise the TTL is a label and the sweep enforces nothing.
    _refuse_if_abandoned(attempt)

    concept_node_id = attempt["concept_node_id"]
    # Spec 8.7: a quiz over several concepts stores them all (the first is
    # `concept_node_id`), and mastery then moves per question's concept. None
    # for a single-concept attempt, which takes every step below as before.
    concept_ids = attempt_concept_ids(attempt)

    # Owner-scoped read: the attempt's concept node must belong to the
    # attempt's owner. A missing/foreign node means we'd otherwise write
    # mastery to someone else's row (IDOR) — refuse before any write.
    # mastery_events was DROPPED in 0023 (events moved to node_mastery_events);
    # we no longer read or write that column here.
    #
    # #760: BEFORE the claim. A pure precondition that 404s after the claim
    # stranded the attempt completed-but-scoreless — every retry 409'd and no
    # XP was ever paid. Refusing here leaves the attempt open.
    node_rows = table("graph_nodes").select(
        "concept_name,mastery_score,course_id",
        filters={"id": f"eq.{concept_node_id}", "user_id": f"eq.{user_id}"},
    )
    if not node_rows:
        raise QuizAPIError(
            status_code=404,
            code=QuizErrorCode.QUIZ_CONCEPT_NOT_FOUND,
            message="We couldn't find that concept in your knowledge graph.",
        )
    node = node_rows[0]
    # The same precondition for every other concept of a multi-concept
    # attempt: all of them must still be this student's, or nothing is written.
    concept_nodes = load_attempt_concepts(user_id, concept_ids)

    # The read above is only the fast path — two CONCURRENT submits (a
    # double-click on the final submit) would both pass it. The atomic claim
    # below (conditional update on completed_at IS NULL, PR #464 review) is
    # the real gate: exactly one request wins the row; the loser 409s before
    # any mastery write.
    #
    # #760: once claimed, the SCORE must land. Grading + the score write come
    # next, and a failure in them releases the claim (nothing else has been
    # written yet, so a retry is safe). The graph/mastery update runs only
    # after the score is persisted and is best-effort: its failure is logged
    # and emitted, never allowed to strand the attempt scoreless.
    claim_stamp = datetime.now(timezone.utc).isoformat()
    with service_scope():  # audit L6: see _attempt_filter
        claimed = table("quiz_attempts").update(
            {"completed_at": claim_stamp},
            filters={
                **_attempt_filter(body.quiz_id, user_id),
                "completed_at": "is.null",
                # Symmetric with abandon_attempt's claim (#537 G4). Without it the
                # two claims can BOTH win — mid-quiz in one tab, Discard in
                # another — and the row ends up completed AND abandoned.
                # `_refuse_if_abandoned` above is only a pre-read; the filters are
                # what actually arbitrate.
                "abandoned_at": "is.null",
            },
        )
    if not claimed:
        # Two ways to lose the claim now, and they are different sentences to
        # the student ("already submitted" vs "you discarded this"). The
        # pre-read cannot see a stamp written since, so re-read rather than
        # assume the completed case.
        #
        # That re-read is a REFINEMENT of an answer this branch already has.
        # Losing the claim used to be infallible — no I/O between the refusal
        # and the response — so a transient PostgREST failure here must fall
        # back to the 409 a double-submit always got, not turn an ordinary
        # double-click into a 500.
        try:
            current_rows = table("quiz_attempts").select(
                "abandoned_at", filters={"id": f"eq.{body.quiz_id}"},
            )
        except Exception:  # noqa: BLE001 - a lost claim answers already-completed rather than failing the submit
            logger.warning(
                "quiz: submit re-read failed after a lost claim attempt=%s; "
                "answering already-completed", body.quiz_id, exc_info=True,
            )
            current_rows = None
        if current_rows is not None:
            if not current_rows:
                # Deleted under us: neither sentence is true any more.
                raise _attempt_not_found()
            _refuse_if_abandoned(current_rows[0])
        raise _already_completed()

    try:
        results, graded_answers, score, stated, answered_at = _grade_submission(body, questions)
        total = len(questions)
        # The score lands FIRST and alone (#760): everything after it is
        # best-effort, so nothing after it can strand the attempt scoreless.
        with service_scope():  # audit L6: see _attempt_filter
            table("quiz_attempts").update(
                {
                    "score": score,
                    "total": total,
                    # The reconciled set (recorded responses winning over payload),
                    # not the raw request — the attempt's stored answers must agree
                    # with the score computed from them.
                    "answers_json": encrypt_json(
                        graded_answers, bind=bind("quiz_attempts", "answers_json", body.quiz_id)),
                    # completed_at was already stamped by the atomic claim above.
                },
                filters=_attempt_filter(body.quiz_id, user_id),
            )
    except Exception:
        # Nothing else has been written: hand the attempt back so a retry
        # can grade it, rather than leave it completed with no score.
        _release_submit_claim(body.quiz_id, claim_stamp, user_id)
        raise

    mastery_before = node["mastery_score"]
    from learning import quiz_session_mode

    # W7.8: stored mode decides the evidence path (client cannot flip after
    # generate). Exam Twin = score only — no mastery, no farm claim, no
    # misconceptions, no Ask (refused at quiz_ask).
    session_mode = quiz_session_mode.parse(attempt.get("session_mode"))
    exam_twin = not quiz_session_mode.writes_mastery(session_mode)
    # Learning-loop spec §13 A146/A147: what they need from before the
    # evidence write is read here: the skill meters the results compare
    # against, and what the journal said about the attempt's questions and
    # the concept (A127's first attempt, A76).
    # A quiz over several concepts records and resolves none: its questions
    # are unplanned (no tagged distractors), and one concept's right answers
    # must not close another's misconception.
    misconceptions_on = (
        not exam_twin and not concept_ids and quiz_session_mode.allows_misconceptions(session_mode)
    )
    skills_before = quiz_learning.skill_snapshot(user_id, concept_node_id)
    exposure = (
        quiz_learning.exposure_before(
            user_id,
            concept_node_id,
            [q.get("question_hash") for q in questions if isinstance(q, dict) and quiz_gates.verified(q)],
            datetime.now(timezone.utc),
        )
        if misconceptions_on and any(isinstance(q, dict) and quiz_gates.verified(q) for q in questions)
        else None
    )
    evidence: list[dict] = []
    # PKG-11 / PKG-14b (spec §11.2): graded evidence is the ONLY write — no
    # gate, no flat per-item delta, for every student and under the kill
    # switch alike. The graph runs BKT per question and writes
    # event_type='evidence' rows; this route only reports what it wrote.
    # owner decision 2 (spec §13 A94, A100): at most ONE evidence per (student,
    # question_hash) per rolling 24 h, by claim; hashless questions count once per attempt
    # spec §13 A99: then the help ledger's floor (a question asked about in a
    # quiz-ask session earns no unassisted credit)
    # spec §13 A132: before both, an answer to an item the linter flagged with
    # an excluding code is no evidence (`_lint_gate`), and each evidence
    # carries the confidence the student stated on its response
    #
    # #760: best-effort. The score is already persisted; a graph failure here
    # must not turn a scored submit into a 500 (whose retry would 409 and pay
    # no XP). It is logged and emitted, and the attempt keeps NULL mastery
    # columns — history then shows no delta rather than one the graph never
    # took. A claim the farm guard took stays taken (fail closed).
    # #866 K40: what each gate kept, so the results can say why nothing moved.
    graded: list[dict] = []
    checked: list[dict] = []
    counted: list[dict] = []
    claim_ok = True
    applied: list = []
    concept_write: ConceptWrite | None = None
    if exam_twin:
        # W7.8: dress rehearsal — score stands; graph and farm untouched.
        mastery_written = True
        mastery_score_after = mastery_before
    else:
        try:
            # Spec 8.7: on a quiz over several concepts each question's
            # evidence names ITS concept (`tag_evidence`; a no-op otherwise).
            graded = tag_evidence(
                _quiz_evidence(concept_node_id, questions, results, stated), questions, concept_ids,
            )
            checked = tagged_only(
                _lint_gate(user_id, body.quiz_id, concept_node_id, questions, results, graded)
            )
            counted, claim_ok = _farm_guard_outcome(user_id, body.quiz_id, checked)
            evidence = _help_floor(user_id, counted, answered_at)
            # #849: the class-aggregate refresh this write triggers can make an LLM
            # call; it runs after the response, never inside the submit.
            applied, concept_write = _write_evidence(
                user_id, body.quiz_id, evidence, node, concept_node_id, concept_nodes,
                background_tasks,
            )
        except Exception:
            logger.exception(
                "quiz: mastery update failed after scoring quiz_id=%s concept=%s",
                body.quiz_id, concept_node_id,
            )
            events_service.log_event(
                "quiz.mastery_write_failed",
                category="error",
                user_id=user_id,
                request_id=current_request_id(),
                payload={"quiz_id": body.quiz_id, "concept_node_id": concept_node_id},
            )
            mastery_written = False
            # Mastery did not move: report it as unchanged.
            mastery_score_after = mastery_before
        else:
            # A multi-concept write is best-effort per course and never raises
            # (`write_concept_evidence`): a failed one is reported the same way.
            mastery_written = all_written(concept_write)
            mastery_before, mastery_score_after = _mastery_span(applied, mastery_before)
    p_delta = mastery_score_after - mastery_before
    # Spec 8.7: each concept's own score and move (None for one concept).
    concept_results = multi_concept_results(
        concept_ids, concept_nodes, questions, results, concept_write, stored=mastery_written,
    )
    unmoved = mastery_unmoved(
        graded=len(graded), checked=len(checked), counted=len(counted), written=evidence,
        stored=mastery_written and claim_ok,
        exam_twin=exam_twin,
    )

    if mastery_written:
        try:
            with service_scope():  # audit L6: see _attempt_filter
                table("quiz_attempts").update(
                    {
                        # #542 D1: the mastery snapshot — without it a
                        # replayed/audited submit can't reconstruct what the
                        # student saw, and history can't show progression.
                        # Plaintext scalars (#521 rationale).
                        "mastery_before": mastery_before,
                        "mastery_after": mastery_score_after,
                    },
                    filters=_attempt_filter(body.quiz_id, user_id),
                )
        except Exception:
            # The score and the graph both landed; only the history snapshot
            # is missing. Not worth failing the submit that earned it.
            logger.exception(
                "quiz: mastery snapshot write failed quiz_id=%s", body.quiz_id,
            )
    if mastery_written and misconceptions_on and evidence:
        # Spec §13 A146: after the one evidence write (A75 (a)'s order: a
        # failed write records and closes nothing). Never raises.
        quiz_learning.misconceptions_after_submit(
            user_id,
            concept_node_id,
            questions=questions,
            results=results,
            stated=stated,
            written=evidence,
            exposure=exposure,
            request_id=current_request_id(),
        )

    node2_rows = table("graph_nodes").select(
        "concept_name",
        filters={"id": f"eq.{concept_node_id}", "user_id": f"eq.{user_id}"},
    )
    concept_name = node2_rows[0]["concept_name"] if node2_rows else "Unknown"
    digests = _digest_prompts(
        user_id, concept_node_id, concept_name=concept_name, score=score, total=total,
        results=results, questions=questions, concept_results=concept_results,
    )

    # Correlate the background write with this request's trace.
    ctx_request_id = getattr(request.state, "request_id", None) or current_request_id()

    def _update_context(prompt: str, uid: str, node_id: str, quiz_id: str,
                        request_id: str | None):
        # #529/B3: this write was `except Exception: pass` for months while
        # every attempt 42P10'd — the adaptive loop died silently. Failures
        # are loud now: ERROR log with the attempt id + request id, a
        # `quiz.context_write_failed` analytics event, and a re-raise in
        # local/test envs so a regression fails CI instead of going quiet.
        try:
            # #119: post-response work — the per-user LLM budget never refuses
            # it (services/llm_budget.py); its tokens still count.
            with llm_budget.background_work():
                run = run_agent_sync(quiz_context_agent.run(prompt))
            result = record_agent_usage(
                run, feature="quiz", task="quiz_context", user_id=uid,
            )
            save_quiz_context(uid, node_id, result.output.model_dump())
        except UnregisteredHandlerError:
            # E2E function mode leaves quiz_context deliberately
            # unregistered (agents/function_handlers_e2e.py) so no
            # post-response DB write races the next test's re-seed. One
            # WARNING, no traceback: the logscan oracle reports tracebacks.
            logger.warning(
                "quiz: context update skipped — quiz_context handler "
                "unregistered (function-mode seam) quiz_id=%s", quiz_id,
            )
        except Exception:
            logger.exception(
                "quiz: context update failed quiz_id=%s concept=%s "
                "request_id=%s", quiz_id, node_id, request_id,
            )
            events_service.log_event(
                "quiz.context_write_failed",
                category="error",
                user_id=uid,
                request_id=request_id,
                payload={"quiz_id": quiz_id, "concept_node_id": node_id},
            )
            if config.IS_LOCAL:
                raise

    _schedule_digests(background_tasks, _update_context, digests, user_id, body.quiz_id, ctx_request_id)

    # XP + achievements: after the attempt row (score/total/answers_json) is
    # persisted above (the atomic completed_at claim + the update at :486-494
    # together gate this to exactly one successful submit per attempt id;
    # a replay 409s before reaching here). source_id=body.quiz_id is the
    # attempt id, so a hypothetical double-invocation is a no-op via the
    # xp_events idempotency key rather than a double payout.
    award = award_xp_safe(user_id, "quiz_completed", source_type="quiz",
                          source_id=body.quiz_id)

    # Check for achievements after quiz completion
    try:
        from services.achievement_service import check_achievements
        check_achievements(user_id, "quizzes_completed", {})
    except Exception:  # noqa: BLE001 - an achievement check never fails a scored submit
        logger.warning("quizzes_completed achievement check failed", exc_info=True)

    # G8: read AFTER the achievement pass — a badge earned by this submit pays
    # its own XP and moves earned_count, so a snapshot taken before it would
    # be stale the moment it was serialized.
    gamification = _gamification_block(user_id, award, body.quiz_id)

    # #117: quiz.completed on the success path only — a 409 replay (the
    # atomic completed_at claim above) or any earlier 4xx never reaches here.
    events_service.log_event(
        "quiz.completed",
        category="usage",
        user_id=user_id,
        payload={
            "quiz_id": body.quiz_id,
            "concept_node_id": concept_node_id,
            "score": score,
            "total": total,
            "p_delta": p_delta,
        },
    )

    # Spec §13 A147, additive: how each skill meter moved, what is due, the
    # next step. Present only when a block could be built.
    learning = quiz_learning.results_block(
        user_id,
        {"id": concept_node_id, "course_id": node.get("course_id"), "concept_name": concept_name},
        skills_before,
        tz_offset_min=body.tz_offset_min,  # #866 K17: Study's review day is local
    )
    return {
        "score": score,
        "total": total,
        "mastery_before": mastery_before,
        "mastery_after": mastery_score_after,
        # PKG-14b: p_after − p_before of the evidence this submit applied.
        "p_delta": p_delta,
        "results": results,
        # Spec 8.7, additive: only for a quiz over several concepts.
        **({"concept_results": concept_results} if concept_results is not None else {}),
        # G8, additive: what the award paid (`xp_awarded`, `leveled_up`,
        # `duplicate`) plus the /api/gamification/me snapshot as of right now.
        # Always present. If the snapshot read failed it carries the award
        # half ALONE — see `_gamification_block` for why that half survives.
        "gamification": gamification,
        **({"learning": learning} if learning is not None else {}),
        # #866 K40, additive: present only when no question could move the
        # mastery, naming why (services/quiz/unmoved.py).
        **({"mastery_unmoved": unmoved} if unmoved else {}),
    }
