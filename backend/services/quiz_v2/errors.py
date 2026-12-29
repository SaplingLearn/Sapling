"""The error contract for /api/quiz/v2 (spec §7, §11).

Quiz v2 raises through the same #540 envelope the old quiz uses — the paths
sit under /api/quiz/, so ``services/quiz/errors.py::is_quiz_path`` already
matches them and main.py's handlers already wrap them. This module adds the
two things v2 needs on top:

* its own codes, so the client can tell "we could not build your quiz" from
  "that answer was not a valid shape for this type"; and
* ``retryable``, the one field spec §7 adds to the envelope. It is the
  difference between a loading screen that offers **Try again** and one that
  offers **Back** — and the client must not have to guess it from the status
  code, because a 500 from the writer is worth retrying and a 422 never is.

Raising, not returning: a handler raises ``QuizV2Error`` and the envelope is
applied on the way out, so every raise site — including the shared
``require_self`` dependency — comes out in the same shape.
"""

from __future__ import annotations

from enum import Enum

from services.quiz.errors import QuizAPIError


class QuizV2ErrorCode(str, Enum):
    """Stable machine strings. Add codes here, never inline at a raise site:
    the frontend maps this one enum."""

    # ── Generation (spec §6.1, §11) ─────────────────────────────────────────
    #: The pipeline failed outright. Retryable: the rate-limit slot is
    #: refunded, so Try again costs the student nothing.
    GENERATION_FAILED = "QUIZ_V2_GENERATION_FAILED"
    #: Fewer than three items survived checking and the one top-up run
    #: (spec §6.5 step 5). Not retryable with the same plan — the student
    #: needs a different mix, which is why the screen offers Setup.
    NOT_ENOUGH_ITEMS = "QUIZ_V2_NOT_ENOUGH_ITEMS"
    #: The student is past the per-day generation budget (spec §6.7).
    RATE_LIMITED = "QUIZ_V2_RATE_LIMITED"

    # ── Sessions and items (spec §7 status codes) ───────────────────────────
    SESSION_NOT_FOUND = "QUIZ_V2_SESSION_NOT_FOUND"
    #: Abandoned, expired past the 7-day resume window, or already completed.
    SESSION_CLOSED = "QUIZ_V2_SESSION_CLOSED"
    ITEM_NOT_FOUND = "QUIZ_V2_ITEM_NOT_FOUND"
    #: The session has moved on since this tab last read it: it is open,
    #: and being answered, somewhere else (handoff §3.6).
    STALE = "QUIZ_V2_STALE"
    #: The answer body is not a valid shape for this item's type — a client
    #: bug, never a wrong answer (spec §7: 400, not 422).
    ANSWER_SHAPE_INVALID = "QUIZ_V2_ANSWER_SHAPE_INVALID"
    #: The main round requires a stated confidence before Check (spec §9.2).
    WAGER_REQUIRED = "QUIZ_V2_WAGER_REQUIRED"
    #: This (round, attempt) is already answered and the client_request_id
    #: does not match the stored one, so it is a different submission.
    ALREADY_ANSWERED = "QUIZ_V2_ALREADY_ANSWERED"
    #: Try again is offered once, after a wrong main-round answer.
    ATTEMPT_NOT_ALLOWED = "QUIZ_V2_ATTEMPT_NOT_ALLOWED"
    #: Skip unlocks after three hints (spec §9.2).
    SKIP_LOCKED = "QUIZ_V2_SKIP_LOCKED"
    #: The item has no hint at that rung: it carries fewer than were asked
    #: for, or none that could be checked against its answer. The QUESTION is
    #: still there, which is why this is not ITEM_NOT_FOUND: that code ends
    #: the question on the client, and a student who pressed Hint must not
    #: lose the session for it.
    HINT_NOT_AVAILABLE = "QUIZ_V2_HINT_NOT_AVAILABLE"
    #: The dialogue type allows at most six student turns (spec §4.15).
    DIALOGUE_TURNS_EXHAUSTED = "QUIZ_V2_DIALOGUE_TURNS_EXHAUSTED"
    NOT_AUTHORIZED = "QUIZ_V2_NOT_AUTHORIZED"


#: Whether Try again can plausibly succeed without the student changing
#: anything. Kept beside the codes so the two cannot drift: a code added
#: without a decision here fails ``test_every_code_states_whether_it_retries``.
RETRYABLE: dict[QuizV2ErrorCode, bool] = {
    QuizV2ErrorCode.GENERATION_FAILED: True,
    QuizV2ErrorCode.NOT_ENOUGH_ITEMS: False,
    # The budget is per day; retrying inside it fails the same way.
    QuizV2ErrorCode.RATE_LIMITED: False,
    QuizV2ErrorCode.SESSION_NOT_FOUND: False,
    QuizV2ErrorCode.SESSION_CLOSED: False,
    QuizV2ErrorCode.ITEM_NOT_FOUND: False,
    # Sending the same thing again meets the same number. Reloading is
    # what helps, and the screen offers that.
    QuizV2ErrorCode.STALE: False,
    QuizV2ErrorCode.ANSWER_SHAPE_INVALID: False,
    QuizV2ErrorCode.WAGER_REQUIRED: False,
    QuizV2ErrorCode.ALREADY_ANSWERED: False,
    QuizV2ErrorCode.ATTEMPT_NOT_ALLOWED: False,
    QuizV2ErrorCode.SKIP_LOCKED: False,
    QuizV2ErrorCode.HINT_NOT_AVAILABLE: False,
    QuizV2ErrorCode.DIALOGUE_TURNS_EXHAUSTED: False,
    QuizV2ErrorCode.NOT_AUTHORIZED: False,
}


class QuizV2Error(QuizAPIError):
    """A quiz v2 failure, with the code and the message the student reads.

    ``retryable`` comes from RETRYABLE, not from the raise site: whether an
    error is worth retrying is a property of the error, and letting each site
    decide is how two screens end up offering different buttons for the same
    failure.
    """

    def __init__(
        self,
        status_code: int,
        code: QuizV2ErrorCode,
        message: str,
        machine_detail=None,
        headers: dict[str, str] | None = None,
    ):
        super().__init__(
            status_code=status_code,
            code=code,  # type: ignore[arg-type]  (a str Enum, like QuizErrorCode)
            message=message,
            machine_detail=machine_detail,
            headers=headers,
        )
        self.retryable = RETRYABLE[code]


def generation_failed(message: str = "We couldn't build your quiz.") -> QuizV2Error:
    return QuizV2Error(502, QuizV2ErrorCode.GENERATION_FAILED, message)


def not_enough_items(served: int, dropped: dict[str, int] | None = None) -> QuizV2Error:
    """`dropped` is `checking.Outcome.counts` (plaintext reason enums and
    counts, invariant 14), carried so `generation_failed` can say WHY. Without
    it a failed build told PostHog only its code: on 2026-12-13 every grounded
    item was dropped as `shape_invalid`, and only the short builds that did
    become ready showed it."""
    detail: dict = {"served": served}
    if dropped:
        detail["dropped"] = {str(k): int(v) for k, v in dropped.items()}
    return QuizV2Error(
        502,
        QuizV2ErrorCode.NOT_ENOUGH_ITEMS,
        "We couldn't make enough good questions for this mix. Try a different mix.",
        machine_detail=detail,
    )


def session_not_found() -> QuizV2Error:
    return QuizV2Error(404, QuizV2ErrorCode.SESSION_NOT_FOUND, "That quiz is not available.")


def session_closed() -> QuizV2Error:
    return QuizV2Error(
        410, QuizV2ErrorCode.SESSION_CLOSED, "That quiz has already finished."
    )


def stale(version: int) -> QuizV2Error:
    """Handoff §3.6, §9.2: 409, with the number the session is at now."""
    return QuizV2Error(
        409, QuizV2ErrorCode.STALE, "This quiz is open in another tab.",
        machine_detail={"version": int(version)},
    )


def item_not_found() -> QuizV2Error:
    return QuizV2Error(404, QuizV2ErrorCode.ITEM_NOT_FOUND, "That question is not available.")


def answer_shape_invalid(detail=None) -> QuizV2Error:
    return QuizV2Error(
        400,
        QuizV2ErrorCode.ANSWER_SHAPE_INVALID,
        "That answer didn't arrive in a shape we could read.",
        machine_detail=detail,
    )


def wager_required() -> QuizV2Error:
    return QuizV2Error(
        422, QuizV2ErrorCode.WAGER_REQUIRED, "Say how sure you are before you check."
    )


def already_answered() -> QuizV2Error:
    """Spec §7: 409. The same (round, attempt) arrived twice and the
    client_request_id did not match, so this is a different submission, not
    a retry of the same one."""
    return QuizV2Error(
        409,
        QuizV2ErrorCode.ALREADY_ANSWERED,
        "You've already answered this one.",
    )


def attempt_not_allowed() -> QuizV2Error:
    """Spec §9.2: Try again is one extra attempt, after a WRONG main-round
    answer. Not after a partial one — a student being shown which halves of
    a case were right would be resubmitting against the feedback."""
    return QuizV2Error(
        409,
        QuizV2ErrorCode.ATTEMPT_NOT_ALLOWED,
        "There's no second try on this one.",
    )


def skip_locked() -> QuizV2Error:
    """Spec §9.2: Skip unlocks after three hints. Available from the start it
    is a skip button; after three hints it is a way out."""
    return QuizV2Error(
        409,
        QuizV2ErrorCode.SKIP_LOCKED,
        "Try the hints first — skip opens once you've used all three.",
    )


def hint_not_available() -> QuizV2Error:
    """No hint at that rung. 409 like the other refusals of one action: the
    request was understood and the item exists, it just has nothing to give."""
    return QuizV2Error(
        409,
        QuizV2ErrorCode.HINT_NOT_AVAILABLE,
        "There are no more hints for this question.",
    )


def rate_limited(retry_after_s: int | None = None) -> QuizV2Error:
    """Spec §6.7: past the per-day generation budget."""
    headers = {"Retry-After": str(retry_after_s)} if retry_after_s else None
    return QuizV2Error(
        429,
        QuizV2ErrorCode.RATE_LIMITED,
        "You've built a lot of quizzes today. Try again tomorrow.",
        headers=headers,
    )


def dialogue_turns_exhausted() -> QuizV2Error:
    """Spec §4.15: at most six student turns, so a dialogue item stays a
    question rather than becoming a chat."""
    return QuizV2Error(
        409,
        QuizV2ErrorCode.DIALOGUE_TURNS_EXHAUSTED,
        "That's the end of this conversation — give your answer.",
    )


def not_authorized() -> QuizV2Error:
    return QuizV2Error(
        403, QuizV2ErrorCode.NOT_AUTHORIZED, "That quiz is not yours."
    )


__all__ = [
    "RETRYABLE",
    "already_answered",
    "attempt_not_allowed",
    "dialogue_turns_exhausted",
    "not_authorized",
    "rate_limited",
    "skip_locked",
    "QuizV2Error",
    "QuizV2ErrorCode",
    "answer_shape_invalid",
    "generation_failed",
    "item_not_found",
    "not_enough_items",
    "session_closed",
    "session_not_found",
    "wager_required",
]
