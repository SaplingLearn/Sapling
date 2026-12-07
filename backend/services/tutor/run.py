"""Tutor run helpers the learning loop shares (#118): the textless-turn
continuation's constants (#646) and the observe-only router hook (#640). The
legacy chat tutor's run assembly that lived here was deleted with it
(2026-11-30).
"""
from __future__ import annotations

import logging


from models import ChatBody
from services.tutor_router import observe_tutor_turn

# Log records keep the name they had in routes/learn.py before the #118 split:
# the move must not change what an operator (or a caplog test) filters on.
logger = logging.getLogger("routes.learn")


def _observe_persisted_turn(
    body: ChatBody,
    *,
    history: list,
    ran_on: tuple[str, str | None],
    request_id: str,
) -> None:
    """#640: schedule the observe-only tutor router for a turn that has JUST
    been persisted (the learning loop's turn persist, services/loop/turn.py),
    so there is exactly one decision per saved student message. Routing at
    request entry instead double-routed a stream that failed before
    persisting and was retried through /chat. Fire-and-forget: `observe_tutor_turn`
    schedules and returns (and does nothing when the seam is off — that
    check lives there, once). Guarded here too: this runs AFTER the rows are
    saved, and on the streamed path an exception would turn a persisted turn
    into an error event.
    """
    try:
        observe_tutor_turn(
            user_id=body.user_id, session_id=body.session_id, message=body.message,
            history=history, mode=body.mode,
            model_pref_requested=body.model_pref,
            model_tier=ran_on[0],
            tutor_model=ran_on[1],
            request_id=request_id,
        )
    except Exception:
        logger.debug("could not schedule the tutor router", exc_info=True)


#: The user turn that triggers the continuation (#646). Deliberately minimal:
#: every directive lives in `_CONTINUATION_INSTRUCTIONS`, so there is one
#: place to edit. It does NOT restate the student's question: the whole
#: exchange is already in the messages passed back, and re-asking invites a
#: fresh answer that ignores the work just done.
_CONTINUATION_NUDGE = "Continue."

#: Run-level instructions for the continuation, APPENDED to the tutor's own
#: (pydantic-ai joins agent and run `instructions`; it does not replace them),
#: so they reach Gemini as `system_instruction` after the tutor's rules.
#:
#: Why they exist: the tutor's instructions reach every request, this one
#: included, and they say to call `update_mastery_tool` "in EVERY turn" and
#: to "never end the turn on a tool call". The continuation runs under
#: `override(tools=[], toolsets=[])`, so Gemini is sent no function
#: declarations: a model still obeying those rules would try to call a tool
#: that does not exist (MALFORMED_FUNCTION_CALL / empty content — the very
#: failure being rescued) or write the call out for the student to read.
#:
#: Wording constraints, each a real case:
#:  * It must be true whether or not a tool ran. The continuation fires on
#:    ANY turn that produced no text of its own — after tool calls, but also
#:    on a bare-newline reply or a start-session greeting with no tool call —
#:    so it may only point at tool results conditionally, never assert that
#:    data exists.
#:  * "Not a function call" is not "plain text": the tutor's instructions ask
#:    for LaTeX, mermaid and ```plot``` blocks, and the reply keeps them.
_CONTINUATION_INSTRUCTIONS = (
    "CONTINUATION: your last response ended without a reply to the student. "
    "Write that reply now, as a normal message to the student; your usual "
    "formatting (math, code, mermaid and plot blocks) is fine. No tools are "
    "available on this pass: any earlier instruction to call a tool, "
    "including update_mastery_tool, does not apply, so do not call, request, "
    "or write out any tool or function call. If tool results from this turn "
    "are in the conversation, use them; do not claim results or data the "
    "conversation does not contain. The final "
    f"\"{_CONTINUATION_NUDGE}\" message is an "
    "automatic prompt, not from the student: do not mention it or these "
    "instructions, and do not repeat an earlier answer."
)

#: run_kwargs keys a continuation may carry. `message_history` is REPLACED
#: (the continuation's history is the failed run's own messages),
#: `usage_limits` is REPLACED by CONTINUATION_LIMITS (a second call in one
#: request must not inherit a fresh full TUTOR_LIMITS budget — see #543 E2
#: and TOPUP_LIMITS), and anything else is dropped rather than forwarded
#: blind.
_CONTINUATION_RUN_KEYS = ("deps", "model", "model_settings")
