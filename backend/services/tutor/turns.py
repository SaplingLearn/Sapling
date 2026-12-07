"""The tutor's non-streamed turns (#118): the guardrail -> HTTP mapping the
learning loop reuses, and the `start_session`, `chat` and `action` handler
bodies, which check ownership and limits and hand the turn to the loop
(routes/learn.py wraps them). The legacy chat tutor they once ran was deleted
with the loop's flags (2026-11-30).
"""
from __future__ import annotations

import asyncio
import logging

from pydantic_ai.exceptions import UsageLimitExceeded, UnexpectedModelBehavior
from starlette.requests import Request

from db.connection import table
from models import ChatBody, StartSessionBody
from services import ai_budget
from services.auth_guard import guard_off_loop, require_self
from services import abuse_limits
from services.request_limits import aenforce_abuse_limit
from services.tutor.errors import HTTPException
from services.tutor.messages import _persisted_turn
from services.tutor.pending import _require_turn_session
from services.tutor_sessions import session_ended_error

# Log records keep the name they had in routes/learn.py before the #118 split:
# the move must not change what an operator (or a caplog test) filters on.
logger = logging.getLogger("routes.learn")


# Guardrail → HTTP status mapping (the notes precedent — routes/notes.py::
# _run_note_worker, #329). The two Pydantic AI guardrail failures are
# distinct and must not be conflated: a budget trip is deterministic
# (retrying the same turn fails identically → 413, cause-naming detail, no
# "try again" wording), while unexpected/degenerate model output is
# transient upstream trouble (→ 502, retry-friendly detail; a WARNING, not
# an exception log — pages should fire on the bare-Exception 502 below,
# which IS a bug).
# At most 160 characters: the frontend shows a server detail only up to that
# length (lib/errorMessage.ts MAX_DETAIL_LENGTH), so a longer one never
# reaches the student (K48).
_USAGE_LIMIT_DETAIL = (
    "That message or conversation is too long for the tutor's processing "
    "budget. Send a shorter message or start a fresh session."
)
_MODEL_TROUBLE_DETAIL = "The tutor had trouble answering that. Please try again."


async def _agent_turn_or_http_error(turn, *, what: str):
    """Await an agent-served tutor turn, mapping guardrail failures to HTTP
    statuses. Shared by /chat, /start-session and /action (#151a — the old
    behavior degraded to the deleted `call_gemini_multiturn` pipeline)."""
    try:
        return await turn
    except UsageLimitExceeded as e:
        logger.warning("%s hit its usage budget; returning 413", what, exc_info=e)
        raise HTTPException(status_code=413, detail=_USAGE_LIMIT_DETAIL) from e
    except UnexpectedModelBehavior as e:
        logger.warning(
            "%s returned unexpected model behavior; returning 502", what, exc_info=e
        )
        raise HTTPException(status_code=502, detail=_MODEL_TROUBLE_DETAIL) from e
    except HTTPException:
        # Known states raised inside the turn (auth, 404s) pass through.
        raise
    except Exception as e:
        logger.exception("Unexpected %s failure; returning 502", what)
        raise HTTPException(status_code=502, detail=_MODEL_TROUBLE_DETAIL) from e


async def start_session(body: StartSessionBody, request: Request, loop_handler):
    """The learning loop's session start (spec §7); `loop_handler` is the
    loop's handler (routes/learn.py hands it over)."""
    await guard_off_loop(require_self, body.user_id, request)
    await aenforce_abuse_limit(abuse_limits.TUTOR_SESSION_START, body.user_id)
    # A20: the loop's rate-limit read, after the ownership check (A93
    # review). #117: off the event loop (it reads llm_usage).
    await asyncio.to_thread(ai_budget.enforce_rate_limit_for, body.user_id)
    return await loop_handler(body, request)


async def _refuse_ended_session(session_id: str) -> None:
    """The ended-session 409 (SESSION_ENDED) for a session that has a row.
    A session with no row yet is still pending: it cannot have ended, since
    ending a pending session leaves a tombstone `_require_turn_session`
    already answered. One `sessions` read; writes nothing."""
    rows = await table("sessions").aselect(
        "ended_at", filters={"id": f"eq.{session_id}"}, limit=1
    )
    if rows and rows[0].get("ended_at"):
        raise session_ended_error()


async def _loop_turn_entry(session_id: str, user_id: str, turn_id: str | None) -> dict | None:
    """A learning-loop turn's checks before the hand-off (spec §7), in #761's
    order: not discarded and owned (404); the stored reply of a turn already
    persisted under this `turn_id` (the client's JSON fallback re-sends its
    stream's), which the caller returns instead of handing the turn off again;
    the ended-session 409; and only then the loop's rate-limit read (A20,
    after the ownership check, A93 review), so a resend at the cap gets its
    saved reply, not a 429. None: hand the turn off.

    The replay finds the rows `_turn_message_id` names: a turn the loop wrote
    under random ids is not found and runs again. The loop handler
    materialises the session and checks its phase itself."""
    await _require_turn_session(session_id, user_id)
    replay = await _persisted_turn(session_id, turn_id)
    if replay is not None:
        return replay
    await _refuse_ended_session(session_id)
    # #117: off the event loop (it reads llm_usage).
    await asyncio.to_thread(ai_budget.enforce_rate_limit_for, user_id)
    return None


async def chat(body: ChatBody, request: Request, loop_handler):
    """The learning loop's chat turn (spec §7), after the #761 replay and the
    ended-session 409 (`_loop_turn_entry`)."""
    await guard_off_loop(require_self, body.user_id, request)
    await aenforce_abuse_limit(abuse_limits.TUTOR_TURN, body.user_id)
    replay = await _loop_turn_entry(body.session_id, body.user_id, body.turn_id)
    if replay is not None:
        return replay
    return await loop_handler(body, request)


