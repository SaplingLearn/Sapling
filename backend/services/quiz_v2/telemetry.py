"""What a quiz v2 session reports (spec §13).

Eight events, and every one of them is a number or an enum. A student's
words, a model's words and a question's text never reach this module: what
they wrote lives encrypted on its response row, and what an operator needs
to answer §13's questions — which types people skip, where accuracy sits per
type, how many items get dropped and why — is counts.

That is not a style rule. `events` is a plaintext table an operator reads,
PostHog mirrors it, and invariant 14 says the journal carries no student
text. A payload builder that merely *tends* to carry counts eventually
carries a prompt, so each one below is a fixed dict with a fixed key set.

Nothing here raises. `log_event` never does, and the callers treat telemetry
as free: a student's answer must not fail because a count could not be
written.
"""

from __future__ import annotations

from services import events_service

#: Spec §13. Registered in `events_service.EVENT_TAXONOMY`; a type that is
#: not there is dropped, so these two lists are one decision.
SESSION_CREATED = "quiz_v2.session_created"
READY = "quiz_v2.ready"
ITEM_ANSWERED = "quiz_v2.item_answered"
UNGRADED = "quiz_v2.ungraded"
REPORTED = "quiz_v2.reported"
COMPLETED = "quiz_v2.completed"
ABANDONED = "quiz_v2.abandoned"
GENERATION_FAILED = "quiz_v2.generation_failed"

EVENTS = (
    SESSION_CREATED, READY, ITEM_ANSWERED, UNGRADED, REPORTED,
    COMPLETED, ABANDONED, GENERATION_FAILED,
)

#: `quiz`, as the old quiz's events are: the admin analytics group by
#: category, and splitting v2 into its own would hide the comparison the
#: rollout is being judged on.
CATEGORY = "quiz"


def _log(event_type: str, *, user_id: str, payload: dict,
         request_id: str | None = None) -> None:
    events_service.log_event(
        event_type, category=CATEGORY, user_id=user_id,
        request_id=request_id, payload=payload,
    )


def session_created(
    *, user_id: str, session_id: str, length: str, preset: str,
    types: int, concepts: int, entry: str, request_id: str | None = None,
) -> None:
    """A session was opened. Logged BEFORE generation, so a session that
    never became ready is still counted — the gap between this and `ready`
    is the generation failure rate."""
    _log(SESSION_CREATED, user_id=user_id, request_id=request_id, payload={
        "session_id": session_id,
        "length": length,
        "preset": preset,
        "types": types,
        "concepts": concepts,
        "entry": entry,
    })


def ready(
    *, user_id: str, session_id: str, served: int, wanted: int,
    dropped: dict, grounded: int, ms: int, request_id: str | None = None,
) -> None:
    """A session was built. `dropped` is the per-reason count from
    `checking.Outcome.counts` — the drop rate §13 asks for, by cause, which
    is what tells a bad prompt from a bad model day."""
    _log(READY, user_id=user_id, request_id=request_id, payload={
        "session_id": session_id,
        "served": served,
        "wanted": wanted,
        "short": served < wanted,
        "dropped": {str(k): int(v) for k, v in (dropped or {}).items()},
        "grounded": grounded,
        "ms": ms,
    })


def item_answered(
    *, user_id: str, session_id: str, item_id: str, type_key: str,
    outcome: str, credit: float, grader: str, ms: int, hints: int,
    wager: str | None, round_name: str, attempt: int, moved: bool,
    unmoved_reason: str | None = None, request_id: str | None = None,
) -> None:
    """One graded answer (spec §13's main row).

    `credit` is a number and `outcome` an enum; neither the question nor the
    answer appears. `moved` and `unmoved_reason` are here because "the
    answer was graded but moved nothing" is the single most confusing thing
    a student can report, and an operator should be able to see it without
    opening a row.
    """
    _log(ITEM_ANSWERED, user_id=user_id, request_id=request_id, payload={
        "session_id": session_id,
        "item_id": item_id,
        "type": type_key,
        "outcome": outcome,
        "credit": round(float(credit), 4),
        "grader": grader,
        "ms": int(ms),
        "hints": int(hints),
        "wager": wager,
        "round": round_name,
        "attempt": int(attempt),
        "moved": bool(moved),
        "unmoved_reason": unmoved_reason,
    })


def ungraded(
    *, user_id: str, session_id: str, item_id: str, type_key: str,
    reason: str, request_id: str | None = None,
) -> None:
    """Spec §5.4: the grader could not decide, and why.

    Its own event rather than an outcome on `item_answered` because the
    thing being watched is different: an ungraded answer is a failure of
    OURS, and its rate per reason is an operational number, not a learning
    one.
    """
    _log(UNGRADED, user_id=user_id, request_id=request_id, payload={
        "session_id": session_id,
        "item_id": item_id,
        "type": type_key,
        "reason": reason,
    })


def reported(
    *, user_id: str, session_id: str, item_id: str, type_key: str,
    reason: str, request_id: str | None = None,
) -> None:
    """A student reported a problem. The report rate per type is §13's, and
    it is the fastest signal that a type's prompt has gone wrong."""
    _log(REPORTED, user_id=user_id, request_id=request_id, payload={
        "session_id": session_id,
        "item_id": item_id,
        "type": type_key,
        "reason": reason,
    })


def completed(
    *, user_id: str, session_id: str, answered: int, correct: int,
    elapsed_ms: int, request_id: str | None = None,
) -> None:
    _log(COMPLETED, user_id=user_id, request_id=request_id, payload={
        "session_id": session_id,
        "answered": answered,
        "correct": correct,
        "elapsed_ms": int(elapsed_ms),
    })


def abandoned(
    *, user_id: str, session_id: str, answered: int, total: int,
    request_id: str | None = None,
) -> None:
    """Left before the end. `answered` of `total` is where they stopped,
    which is the number that says whether twelve items is too many."""
    _log(ABANDONED, user_id=user_id, request_id=request_id, payload={
        "session_id": session_id,
        "answered": answered,
        "total": total,
    })


def generation_failed(
    *, user_id: str, session_id: str, code: str, step: str | None = None,
    dropped: dict | None = None, request_id: str | None = None,
) -> None:
    """A session that never became ready, the code it failed with and, for
    `not_enough_items`, the per-reason drop counts (`ready`'s `dropped`)."""
    _log(GENERATION_FAILED, user_id=user_id, request_id=request_id, payload={
        "session_id": session_id,
        "code": code,
        "step": step,
        "dropped": {str(k): int(v) for k, v in (dropped or {}).items()},
    })


__all__ = [
    "ABANDONED",
    "CATEGORY",
    "COMPLETED",
    "EVENTS",
    "GENERATION_FAILED",
    "ITEM_ANSWERED",
    "READY",
    "REPORTED",
    "SESSION_CREATED",
    "UNGRADED",
    "abandoned",
    "completed",
    "generation_failed",
    "item_answered",
    "ready",
    "reported",
    "session_created",
    "ungraded",
]
