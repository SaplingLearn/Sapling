"""Answering one question (spec §5, §7, §8, §9.2).

The handler bodies behind `/api/quiz/v2/items/{id}/*`. Everything a student
does to a single question goes through here: Check, Hint, Skip, Try again,
the self-assessment after an ungraded answer, and Report a problem.

The order inside `answer` is the part that matters, and it is A75(a)'s:

1. **Grade.** Deterministic first; the AI adapter finishes what it could not.
2. **Save** the response row. Its UNIQUE is the idempotency record, so a
   second tap of Check returns the stored result rather than grading twice.
3. **Write evidence**, once, from the FINAL grade. A provisional grade
   raises rather than being mapped — recording a case's choice parts as the
   whole answer leaves nothing to take back.
4. **Then** the misconception feed. In that order because a failed evidence
   write must close no misconception: a student whose answer was not counted
   has not demonstrated anything.
5. **Reveal** the key.

Step 5 is last on purpose. The key is read only after the answer is stored,
so a request that dies between grading and saving has shown the student
nothing (invariant 6).
"""

from __future__ import annotations

import logging

from services import grounding as base_grounding
from services.quiz_v2 import (
    errors,
    evidence,
    grading,
    hints,
    misconceptions,
    store,
    telemetry,
    types,
)
from services.quiz_v2.grading.result import Grade, UNGRADED
from services.quiz_v2.hints import HintNotAvailable

logger = logging.getLogger(__name__)

#: Spec §9.2: Try again is offered once, after a wrong main-round answer.
MAX_ATTEMPTS = 2

#: Spec §9.2: Skip unlocks only after all three hints are spent. The rule
#: comes from the simulation: a skip button available from the start is a
#: skip button, and a skip button after three hints is a way out.
SKIP_AFTER_HINTS = len(hints.QUIZ_RUNGS)

#: Spec §4.15: a dialogue item allows at most this many student turns.
MAX_DIALOGUE_TURNS = 6

#: Spec §7: what Report a problem accepts.
REPORT_REASONS = ("wrong_key", "unclear", "off_topic", "other")

#: Spec §3.4 event types this module logs.
EVENT_HINT = "hint"
EVENT_SKIP = "skip"
EVENT_REPORT = "report"
EVENT_DIALOGUE = "dialogue_turn"

#: Spec §5.4: the self-assessment is stored for the score and calibration
#: and is NEVER evidence, so it is recorded as its own grader.
GRADER_SELF = "self"
GRADER_DETERMINISTIC = "deterministic"
GRADER_AI = "ai"

#: The `unmoved_reason` of a replayed answer (the same `client_request_id`
#: sent again, or the loser of a double tap). The first request is the one
#: that wrote the evidence; this one wrote nothing.
REPLAYED = "replayed"


def _item(item_id: str, user_id: str, found: dict | None = None) -> dict:
    """The item, its session, and the ownership check.

    `found` lets a caller that has ALREADY read it hand it over. The answer
    path needs the item twice — once in `wire` to learn the course, once
    here — and that is two PostgREST round trips and two AES opens on the
    hottest request in the product.
    """
    if found is None:
        found = store.get_item(item_id, user_id=user_id)
    if found is None:
        raise errors.item_not_found()
    if found["session"]["status"] in (store.COMPLETED, store.FAILED):
        raise errors.session_closed()
    # A quiz the student left is resumable (§9.2): acting on it reopens it.
    found["session"] = store.reopen(
        found["session"], user_id=user_id, retry_round=bool(found.get("is_spare")))
    return found


def _answered(responses: list[dict], round_name: str) -> list[dict]:
    return [r for r in responses if r.get("round") == round_name]


#: The confidences an answer may state (the responses table's CHECK).
WAGERS = frozenset({"unsure", "fairly", "certain"})


def int_field(body: dict, name: str, default: int, *, lo: int | None = None,
              hi: int | None = None) -> int:
    """A whole number from a request body, or the 400 that says the request
    could not be read. Never a 500: a value the table's CHECK would refuse,
    or one `int()` cannot parse, is the client's mistake, not ours."""
    raw = body.get(name)
    if raw is None or raw == "":
        return default
    if isinstance(raw, bool):
        raise errors.answer_shape_invalid({"field": name})
    try:
        value = int(raw)
    except (TypeError, ValueError) as exc:
        raise errors.answer_shape_invalid({"field": name}) from exc
    if (lo is not None and value < lo) or (hi is not None and value > hi):
        raise errors.answer_shape_invalid({"field": name})
    return value


def _round_for(found: dict, body: dict) -> str:
    """The round an answer belongs to, decided here, not by the client.

    A retry-round question is a spare (§9.3, A164: the round serves
    isomorphs, never the missed item); every other question is main-round.
    A body naming another round is refused: re-posting a revealed main item
    as "retry" would otherwise grade it again, as fresh evidence.
    """
    expected = store.RETRY_ROUND if found.get("is_spare") else store.MAIN
    given = body.get("round")
    if given not in (None, "", expected):
        raise errors.answer_shape_invalid({"field": "round"})
    return expected


# ── Check (spec §7 POST /items/{id}/answer) ─────────────────────────────────


def answer(
    item_id: str,
    *,
    user_id: str,
    body: dict,
    grade_with_ai=None,
    commit_evidence,
    feed_misconceptions=None,
    item: dict | None = None,
) -> dict:
    """Grade one attempt and record everything it is evidence of.

    The three collaborators are injected: `grade_with_ai` finishes a
    provisional grade, `commit_evidence` is `apply_graph_update` (the single
    writer — this module never touches learner state), and
    `feed_misconceptions` is the misconception feed. Injected so the order
    above can be tested without a model, a database or the learning system.
    """
    found = _item(item_id, user_id, item)
    round_name = _round_for(found, body)
    attempt = int_field(body, "attempt", 1, lo=1, hi=2)
    wager = body.get("wager") or None
    if wager is not None and wager not in WAGERS:
        raise errors.answer_shape_invalid({"field": "wager"})
    time_ms = int_field(body, "time_ms", 0, lo=0)
    # The help this answer had is what the server served, never what the
    # body says: an answer posted with `hints_used: 0` after three hints
    # would otherwise count as unassisted, at full weight.
    hints_used = store.max_hint_rung(item_id)

    existing = store.responses_for([item_id]).get(item_id, [])
    stored = next(
        (r for r in existing
         if r.get("round") == round_name and int(r.get("attempt") or 0) == attempt),
        None,
    )
    if stored is not None:
        # Spec §7: 409 unless this is the same submission, in which case the
        # stored result comes back with a 200. A flaky network must not cost
        # a student their answer.
        if body.get("client_request_id") and body["client_request_id"] == stored.get(
                "feedback", {}).get("client_request_id"):
            return _replayed(found, stored, existing, round_name, attempt,
                             key=store.item_key(item_id))
        raise errors.already_answered()

    _check_attempt_allowed(round_name, attempt, existing, single=_one_attempt(found))
    # Spec §9.2 asked for a wager before every main-round Check. Owner
    # decision 2026-12-09: it is optional. A stated confidence still feeds
    # the calibration signal when given (§5.5); an answer without one is
    # graded and counted like any other, with no confidence factor.

    key = store.item_key(item_id)
    try:
        graded = grading.grade(found["type"], found["payload"], key,
                               body.get("answer") or {})
    except types.ItemInvalid as exc:
        # §7: an answer the server cannot read is ANSWER_SHAPE_INVALID, a
        # 400 with a sentence a student can act on. `grading.grade` has
        # always said so in a comment and nothing acted on it, so the
        # exception escaped the route as an unhandled 500 and the student
        # got a toast reading "Internal server error." — about their own
        # answer, with no way to tell what to do next.
        raise errors.answer_shape_invalid(
            {"type": found["type"], "reason": str(exc)}) from exc
    grader = GRADER_DETERMINISTIC
    if not graded.is_final:
        if grade_with_ai is None:
            graded = _unchecked(graded, "grader_unavailable")
        else:
            graded = grade_with_ai(found, key, body.get("answer") or {}, graded)
            grader = GRADER_AI

    response_id = store.new_response_id()
    written = store.save_response(
        response_id=response_id,
        item_id=item_id,
        round_name=round_name,
        attempt=attempt,
        answer=body.get("answer") or {},
        outcome=graded.outcome,
        credit=graded.credit,
        wager=wager,
        hints_used=hints_used,
        time_ms=time_ms,
        grader=grader,
        grader_confidence=None,
        feedback=_feedback_json(graded, body.get("client_request_id"),
                                found.get("payload")),
    )
    if written is None:
        # Lost the race with another tap of Check. The winner's row is the
        # answer; nothing here is written twice.
        again = store.responses_for([item_id]).get(item_id, [])
        stored = next(
            (r for r in again
             if r.get("round") == round_name
             and int(r.get("attempt") or 0) == attempt),
            None,
        )
        if stored is not None:
            return _replayed(found, stored, again, round_name, attempt, key=key)
        raise errors.already_answered()

    mastery = _commit(found, graded, commit_evidence, hints_used=hints_used,
                      attempt=attempt, round_name=round_name)
    _report_answer(found, graded, user_id=user_id, round_name=round_name,
                   attempt=attempt, hints_used=hints_used, wager=wager,
                   time_ms=time_ms, grader=grader,
                   mastery=mastery)
    if mastery.get("moved") and feed_misconceptions is not None:
        _feed(found, graded, key, body, feed_misconceptions,
              hints_used=hints_used, attempt=attempt)

    again = _can_try_again(round_name, attempt, graded.outcome,
                           single=_one_attempt(found))
    shown = _answer_payload(found, {
        "id": response_id,
        "round": round_name,
        "attempt": attempt,
        "outcome": graded.outcome,
        "credit": graded.credit,
        "feedback": _feedback_json(graded, body.get("client_request_id"),
                                   found.get("payload")),
    }, key=key)
    return {
        **(_held_back(shown) if again else shown),
        "mastery": mastery,
        "can_try_again": again,
    }


def _replayed(found: dict, stored: dict, existing: list[dict], round_name: str,
              attempt: int, *, key: dict) -> dict:
    """A stored answer, shown again to the request that made it.

    Shown exactly as it was the first time: a first attempt that could
    still be tried again came back with the answer held back, and a retried
    request must not be the way around that. Once the second attempt
    exists the question is over and the whole answer is shown.

    The same SHAPE as a first answer, `mastery` and `can_try_again`
    included: the client reads both off every answer, and a retried request
    that came back without them broke the feedback card. What the first
    request moved is not stored on the response row, so `mastery` here says
    only what is true of this request: it wrote no evidence
    (`REPLAYED`), and it names no concept.
    """
    shown = _answer_payload(found, stored, key=key)
    taken = {int(r.get("attempt") or 0) for r in _answered(existing, round_name)}
    open_still = (_can_try_again(round_name, attempt, stored.get("outcome"),
                                 single=_one_attempt(found))
                  and (attempt + 1) not in taken)
    return {
        **(_held_back(shown) if open_still else shown),
        "mastery": {"moved": False, "unmoved_reason": REPLAYED, "concepts": []},
        "can_try_again": open_still,
    }


def _report_answer(found, graded, *, user_id, round_name, attempt,
                   hints_used, wager, time_ms, grader, mastery) -> None:
    """Spec §13: one row per graded answer, and a second for an ungraded one.

    Separate events because the thing being watched differs: a wrong answer
    is a learning signal, an ungraded one is a failure of ours.
    """
    telemetry.item_answered(
        user_id=user_id,
        session_id=str(found.get("session_id") or ""),
        item_id=str(found.get("id") or ""),
        type_key=found["type"],
        outcome=graded.outcome,
        credit=graded.credit,
        grader=grader,
        ms=time_ms,
        hints=hints_used,
        wager=wager,
        round_name=round_name,
        attempt=attempt,
        moved=bool(mastery.get("moved")),
        unmoved_reason=mastery.get("unmoved_reason"),
    )
    if graded.outcome == UNGRADED:
        telemetry.ungraded(
            user_id=user_id,
            session_id=str(found.get("session_id") or ""),
            item_id=str(found.get("id") or ""),
            type_key=found["type"],
            reason=graded.unchecked_reason or "unknown",
        )


#: The first-attempt outcomes that earn a second (handoff §6.2).
TRY_AGAIN_AFTER = frozenset({"wrong", "partial"})


#: Sessions whose questions get ONE attempt (handoff §6.2: "the retry round
#: and Quick Reviews get one"). A review asks whether the student still
#: knows it; a second go after being told "not quite" answers something else.
ONE_ATTEMPT_ENTRIES = frozenset({"quick_review"})


def _one_attempt(found: dict) -> bool:
    return str((found.get("session") or {}).get("entry") or "") in ONE_ATTEMPT_ENTRIES


def _check_attempt_allowed(round_name: str, attempt: int, existing: list[dict],
                           *, single: bool = False) -> None:
    """Try again is one extra attempt, after a wrong or partly right answer.

    Partly right is included (handoff §1.4, §6.2: "Almost there · Attempt 1
    of 2"). The earlier rule refused it because the feedback on a partial
    answer says which parts were right, and resubmitting against that turns
    the feedback into the answer. That is now prevented at the source: a
    first attempt that can be tried again is answered with the verdict
    only (`_held_back`), so there is nothing to resubmit against.
    """
    if attempt == 1:
        return
    if single or attempt > MAX_ATTEMPTS:
        raise errors.attempt_not_allowed()
    first = next((r for r in _answered(existing, round_name)
                  if int(r.get("attempt") or 0) == 1), None)
    if first is None or first.get("outcome") not in TRY_AGAIN_AFTER:
        raise errors.attempt_not_allowed()


def _can_try_again(round_name: str, attempt: int, outcome, *,
                   single: bool = False) -> bool:
    return (
        not single
        and round_name == store.MAIN
        and attempt < MAX_ATTEMPTS
        and outcome in TRY_AGAIN_AFTER
    )


def _held_back(payload: dict) -> dict:
    """An answer response with everything that would give the answer away
    removed (spec invariant 6: "the key is not shown until after attempt
    2").

    What is left is the verdict and the credit: enough to say "not quite
    yet". The key, the explanation, the per-part marks and their expected
    values, and the named misconception all describe the right answer, and
    a student with one attempt left must not be handed any of them — in the
    response body any more than on the screen. The stored row keeps the
    whole feedback, which the summary reads once the question is over.
    """
    return {
        **payload,
        "key": {},
        "feedback": held_back_feedback(payload.get("feedback")),
    }


def held_back_feedback(feedback: dict | None) -> dict:
    """A feedback block reduced to what does not describe the right answer:
    the verdict, and why it could not be checked. One definition, because
    the answer response and the session view (`reveal.py`) must hold back
    the same things or a reload undoes the first."""
    feedback = feedback or {}
    return {
        "verdict": feedback.get("verdict"),
        "explanation": "",
        "parts": [],
        "misconception": None,
        "unchecked_reason": feedback.get("unchecked_reason"),
    }


def _unchecked(graded: Grade, reason: str) -> Grade:
    from services.quiz_v2.grading.result import unchecked

    logger.info("quiz_v2: falling back to self-assessment (%s)", reason)
    return unchecked(reason)


def _explanation(graded: Grade, payload: dict) -> str:
    """What the card teaches with, after the verdict (spec §6.4, §19.4).

    Two different things, and the card had only one of them. `graded.feedback`
    is the GRADER's remark about this answer — "That isn't the one.", "Right
    answer, wrong reason.", the first wrong step of a `steps` item. The
    item's own `explanation` is the 1-3 sentences the writer produced for
    every item, which is where the learning is.

    Only the grader's remark was sent, so a student who answered correctly
    read "Nice work!" and nothing else — every deterministic grader returns
    an empty remark when the answer is right, so the teaching was dropped
    exactly when the explanation was free to read. A wrong answer got the
    remark and still no explanation, which is worse: that is the moment the
    sentence exists for.

    Both, in that order: what happened to this answer, then why the answer
    is what it is.
    """
    remark = (graded.feedback or "").strip()
    written = str(payload.get("explanation") or "").strip()
    if not written:
        return remark
    if not remark or remark in written:
        return written
    return f"{remark} {written}"


def _feedback_json(graded: Grade, client_request_id, payload: dict | None = None) -> dict:
    """What the student reads, stored encrypted with their answer."""
    return {
        "verdict": graded.outcome,
        "explanation": _explanation(graded, payload or {}),
        "parts": [
            {"label": p.label, "correct": p.correct, "credit": p.credit,
             "expected": p.expected, "note": p.note}
            for p in graded.parts
        ],
        "misconception": graded.misconception,
        "unchecked_reason": graded.unchecked_reason,
        "client_request_id": client_request_id,
    }


def _answer_payload(found: dict, response: dict, *, key: dict) -> dict:
    """Spec §7's answer response. The key is in it, and only here.

    This function is the reveal: it is called after the answer is stored, so
    a request that died earlier showed the student nothing (invariant 6).
    """
    return {
        "outcome": response.get("outcome"),
        "credit": response.get("credit"),
        "feedback": {k: v for k, v in (response.get("feedback") or {}).items()
                     if k != "client_request_id"},
        "key": key,
    }


def _commit(
    found: dict,
    graded: Grade,
    commit_evidence,
    *,
    hints_used: int,
    attempt: int,
    round_name: str,
) -> dict:
    """Map the grade to evidence and hand it to the single writer.

    An excluded answer is reported with its reason rather than silently not
    moving: "this didn't count, and here's why" is the difference between a
    rule and a bug (§8.2).
    """
    meta = found.get("generation_meta") or {}
    facts = evidence.ItemFacts(
        type_key=found["type"],
        concept_node_id=found.get("concept_node_id"),
        secondary_concept_ids=tuple(found.get("secondary_concept_ids") or ()),
        question_hash=found.get("question_hash"),
        session_id=found.get("session_id"),
        gate_status=str(meta.get("gate") or "verified"),
        lint_flags=tuple(meta.get("lint_flags") or ()),
        # Trov #175: only a key written from course material counts. An item
        # stored without a key source (written before it was recorded) is
        # unknown, and an unknown answer never counts.
        key_course_material=base_grounding.provenance.counts_as_evidence(meta.get("key_source")),
        reported=bool(meta.get("reported")),
        revealed=bool(found.get("is_returning")),
        max_rung=hints_used,
        same_session_recheck=attempt > 1 and round_name == store.MAIN,
    )
    if graded.outcome == UNGRADED:
        # Spec §5.4: never evidence. Said here rather than relying on the
        # mapping to notice, because this is the rule a reader comes looking
        # for.
        return {"moved": False, "unmoved_reason": "ungraded", "concepts": []}
    mapped = evidence.map_answer(graded, facts)
    if mapped.excluded:
        # `Exclusion` is a plain enum string; the student-facing copy for it
        # lives in services/quiz/unmoved.py, which the summary reads.
        return {
            "moved": False,
            "unmoved_reason": mapped.excluded[0],
            "concepts": [],
        }
    changes = commit_evidence(mapped)
    if changes is None:
        # Nothing was written: mastery did not move, so it is not said to.
        return {"moved": False, "unmoved_reason": None, "concepts": []}
    return {"moved": True, "unmoved_reason": None, "concepts": changes}


def _feed(found, graded, key, body, feed, *, hints_used: int, attempt: int) -> None:
    """Spec §5.5: record or close, after the evidence committed.

    Never raises: a misconception row is a diagnosis, and failing a
    student's answer because a diagnosis could not be filed would be the
    tail wagging the dog.
    """
    try:
        meta = found.get("generation_meta") or {}
        feed(misconceptions.plan(
            graded,
            question_hash=str(found.get("question_hash") or ""),
            node_id=found.get("concept_node_id"),
            item_keys=misconceptions.keys_of_item(found["payload"], key),
            confidence=body.get("wager"),
            gate_status=str(meta.get("gate") or "verified"),
            assisted=hints_used > 0,
            first_attempt=attempt == 1,
        ))
    except Exception:  # noqa: BLE001 - a diagnosis must not fail an answer
        logger.warning("quiz_v2: misconception feed failed", exc_info=True)


# ── Hint (spec §7 POST /items/{id}/hint) ────────────────────────────────────


def hint(item_id: str, *, user_id: str, rung: int) -> dict:
    """One hint, leak-checked before it leaves (invariant 27).

    Idempotent per rung: asking for H2 twice is one help event, because a
    student who re-read a hint has not taken more help than one who read it
    carefully the first time.
    """
    found = _item(item_id, user_id)
    key = store.item_key(item_id)
    answer_text = _answer_text(found["payload"], key)
    if not answer_text:
        # The leak check needs something to check AGAINST. With nothing to
        # compare, a hint cannot be shown to withhold the answer, and an
        # unchecked hint is exactly what invariant 27 exists to stop.
        raise errors.hint_not_available()
    try:
        given = hints.hint_for(
            rung,
            hints=store.item_hints(item_id),
            answer_text=answer_text,
            canonical_answer=_numeric_answer(key),
            correct_option=key.get("correct_option"),
        )
    except HintNotAvailable as exc:
        # Not `item_not_found`: the question is still there, and the client
        # treats that code as the end of it (it replaced the whole session
        # with the error screen when a student pressed Hint on an item that
        # carried none).
        raise errors.hint_not_available() from exc

    store.log_item_event(
        session_id=str(found["session_id"]),
        item_id=item_id,
        event_type=EVENT_HINT,
        meta={"rung": rung, "source": given.source, "withheld": given.withheld},
    )
    return {
        "rung": rung,
        "text": given.text,
        "withheld": given.withheld,
        "help_floor": hints.help_floor(list(range(1, rung + 1))),
        "skip_unlocked": rung >= SKIP_AFTER_HINTS,
    }


def _answer_text(payload: dict, key: dict) -> str:
    """What a hint must not state.

    Everything the item says the answer is, joined: a leak check that saw
    only one field would pass a hint that spelled out another.

    For a choice type the answer is not IN the key — the key names an index,
    and the words live in the payload the student is already looking at. So
    the chosen options are resolved here. Without this, every `mc` item's
    answer text would be empty and its hints would go out unchecked.
    """
    parts: list = [
        key.get("canonical_answer"),
        key.get("correct_option"),
        key.get("final_answer"),
        key.get("explanation"),
        payload.get("explanation"),
        # The written types' answers, under the names their keys use. The
        # four names above are the loop's and no quiz key carries them, so
        # an `explain` hint was checked against the explanation alone.
        key.get("model_answer"),
        key.get("fix_model"),
        key.get("reveal_text"),
    ]
    parts.extend(key.get("accepted") or [])
    options = payload.get("options") or payload.get("items") or []
    correct = key.get("correct")
    if correct is not None and isinstance(options, list):
        wanted = correct if isinstance(correct, list) else [correct]
        for index in wanted:
            if isinstance(index, int) and 0 <= index < len(options):
                parts.append(options[index])
    if isinstance(key.get("value"), bool):
        # `tf`: the answer is "True" or "False", and a hint that says either
        # has given it away.
        parts.append(str(key["value"]))
    return " ".join(str(p) for p in parts if p)


def _numeric_answer(key: dict) -> str | None:
    """A calculation's number, for the leak check's numeric rule.

    Passed apart from the answer text because a number is matched as a
    value, in any notation, where text is matched as a run of words: a
    hint that says "about 4,200" has given a `calc` item away.
    """
    value = key.get("canonical_answer", key.get("value"))
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return None
    return str(value) or None


# ── Skip (spec §9.2) ────────────────────────────────────────────────────────


def skip(item_id: str, *, user_id: str, hints_taken: int, last_position: int,
         anytime: bool = False) -> dict:
    """Move the item to the end, once.

    Locked until all three hints are spent: a skip available from the start
    is a skip button; a skip after three hints is a way out. `anytime` is
    the student's own setting that removes the lock (handoff §6.5); the
    caller reads it, so this stays a rule with no database in it.
    """
    found = _item(item_id, user_id)
    # The lock reads the hints the server served; `hints_taken` from the
    # body is not trusted (posting 3 would skip a question never hinted).
    hints_taken = store.max_hint_rung(item_id)
    if hints_taken < SKIP_AFTER_HINTS and not anytime:
        raise errors.skip_locked()
    if found.get("is_returning"):
        # It has already come back once. A second skip would loop.
        raise errors.skip_locked()
    position = _end_position(found, last_position)
    store.mark_returning(item_id, position=position)
    store.log_item_event(
        session_id=str(found["session_id"]), item_id=item_id,
        event_type=EVENT_SKIP, meta={"hints_taken": hints_taken},
    )
    return {"returning": True, "position": position}


def _end_position(found: dict, last_position: int) -> int:
    """Where "the end" is, for an item that is coming back (§9.2).

    Past every slot in the PLAN, not just every question the client has
    seen. The later questions may still be being written, each into the
    slot it was planned for, and a position is unique in a session — so
    "one past the last question on my screen" could be a slot that is
    about to be filled, and the skip or the question would be refused.
    """
    session = found.get("session") or {}
    planned = len((session.get("plan") or {}).get("slots") or [])
    stored = store.last_position(str(found["session_id"]))
    return max(int(last_position), planned - 1, stored) + 1


# ── Self-assessment after an ungraded answer (spec §5.4) ────────────────────


def self_assess(item_id: str, *, user_id: str, got_it: bool) -> dict:
    """Record what the student said about their own ungraded answer.

    For the score and for calibration. NEVER evidence — only a graded answer
    is (invariant 2) — so this writes no evidence, and says so.
    """
    found = _item(item_id, user_id)
    responses = store.responses_for([item_id]).get(item_id, [])
    latest = responses[-1] if responses else None
    if latest is None or latest.get("outcome") != UNGRADED:
        raise errors.item_not_found()
    # On the ungraded answer's own row: a new attempt would be a third one
    # after an ungraded Try again, which the table does not allow.
    store.settle_ungraded(
        str(latest["id"]),
        outcome="correct" if got_it else "wrong",
        credit=1.0 if got_it else 0.0,
    )
    return {
        "got_it": bool(got_it),
        "mastery": {"moved": False, "unmoved_reason": "self_assessed",
                    "concepts": []},
        "session_id": found["session_id"],
    }


# ── Report a problem (spec §7) ──────────────────────────────────────────────


#: Spec §7's reasons in the loop ledger's enum (`params.ITEM_REPORT_REASONS`).
#: The ledger has no "other": its job is counting how many DIFFERENT students
#: hit a problem with a question, and a student who cannot categorise what is
#: wrong has still hit one. `unclear` is the reading that claims least about
#: the item — the precise reason is kept on the quiz's own event row, which
#: is where the per-reason analytics are read from anyway.
_LEDGER_REASON = {
    "wrong_key": "wrong_answer",
    "unclear": "unclear",
    "off_topic": "not_from_my_course",
    "other": "unclear",
}


def report(item_id: str, *, user_id: str, reason: str, note: str | None = None,
           void_evidence=None, record_report=None) -> dict:
    """Record a student's report of this item, and say what it changed.

    Three things happen, and the order matters.

    The event is logged first, so the report is recorded whatever else
    fails. The note is NOT stored: `quiz_v2_item_events.meta` is plaintext
    and holds counts and enums only (invariant 14). A student's words about
    a bad question belong in the existing feedback surface, which is
    encrypted.

    Then a void of the evidence already earned is ATTEMPTED (§19.4 row 4).
    Today it is refused for every quiz item: the one void there is (A123)
    needs a staff `retired` row, which a quiz item never has. So the answer
    KEEPS the mastery it moved, and `excluded_from_mastery` says so.

    Then the report joins the loop's own ledger (§19.2.6), which counts
    DISTINCT reporters and quarantines the question at two. A quiz item's
    `question_hash` is its cross-attempt identity, so the same bad question
    generated for two students is one question with two reporters.
    """
    found = _item(item_id, user_id)
    if reason not in REPORT_REASONS:
        raise errors.answer_shape_invalid({"reason": reason})
    store.log_item_event(
        session_id=str(found["session_id"]), item_id=item_id,
        event_type=EVENT_REPORT,
        meta={"reason": reason, "had_note": bool(note)},
    )
    telemetry.reported(
        user_id=user_id, session_id=str(found["session_id"]), item_id=item_id,
        type_key=found["type"], reason=reason,
    )

    question_hash = str(found.get("question_hash") or "")
    voided = False
    void_refused = False
    if void_evidence is not None and question_hash:
        # Best effort, and deliberately after the event: a void that fails
        # must not swallow the report. The item is already excluded from
        # everything served NEXT; this is about what it already moved.
        try:
            voided = bool(void_evidence(question_hash))
        except Exception as exc:  # noqa: BLE001 - the report is the thing to keep
            void_refused = True
            logger.error("quiz_v2: evidence NOT voided for reported item %s (%s): its answer "
                         "still counts toward mastery", item_id, type(exc).__name__, exc_info=True)

    quarantined = False
    if record_report is not None and question_hash:
        try:
            quarantined = bool(record_report(
                question_hash, _LEDGER_REASON.get(reason, "unclear")))
        except Exception:  # noqa: BLE001 - same rule
            logger.warning("quiz_v2: could not record report for %s", item_id,
                           exc_info=True)

    return {
        "reported": True,
        # Never claimed when a void was attempted and did not happen.
        "excluded_from_mastery": not void_refused,
        "reason": reason,
        # What actually happened, rather than what was intended: the summary
        # shows this, and a mastery bar that did not move needs explaining.
        "evidence_voided": voided,
        "quarantined": quarantined,
    }


__all__ = [
    "EVENT_DIALOGUE",
    "EVENT_HINT",
    "EVENT_REPORT",
    "EVENT_SKIP",
    "GRADER_AI",
    "GRADER_DETERMINISTIC",
    "GRADER_SELF",
    "MAX_ATTEMPTS",
    "MAX_DIALOGUE_TURNS",
    "REPORT_REASONS",
    "SKIP_AFTER_HINTS",
    "answer",
    "hint",
    "report",
    "self_assess",
    "skip",
]
