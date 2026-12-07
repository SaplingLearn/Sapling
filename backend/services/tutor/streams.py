"""The streamed tutor turns (#118): the `chat_stream` and
`start_session_stream` handler bodies, which check ownership and limits and
hand the turn to the learning loop; routes/learn.py wraps them.
"""
from __future__ import annotations

import asyncio
import uuid

from sse_starlette.sse import EventSourceResponse
from starlette.requests import Request

from models import ChatBody, StartSessionBody
from services import ai_budget
from services.agent_events import SSE_CACHE_CONTROL
from services.auth_guard import guard_off_loop, require_self
from services import abuse_limits
from services.request_limits import aenforce_abuse_limit
from services.request_context import current_request_id
from services.tutor.messages import _replay_events
from services.tutor.turns import _loop_turn_entry


async def chat_stream(body: ChatBody, request: Request, loop_handler):
    """SSE chat turn: the learning loop's (spec §7). `loop_handler` is the
    loop's handler (routes/learn.py hands it over). The loop path reads the AI
    budget (owner decision 2026-11-18) after the #761 replay and the
    ended-session 409 (`_loop_turn_entry`): a re-sent turn that already
    persisted replays its stored reply over the same event vocabulary."""
    await guard_off_loop(require_self, body.user_id, request)
    await aenforce_abuse_limit(abuse_limits.TUTOR_TURN, body.user_id)
    request_id = (
        getattr(request.state, "request_id", None)
        or current_request_id()
        or str(uuid.uuid4())
    )
    replay = await _loop_turn_entry(body.session_id, body.user_id, body.turn_id)
    if replay is None:
        return await loop_handler(body, request)
    return EventSourceResponse(
        _replay_events(replay),
        headers={"X-Request-ID": request_id, "Cache-Control": SSE_CACHE_CONTROL},
    )


async def start_session_stream(body: StartSessionBody, request: Request, loop_handler):
    """Streamed session opener: the learning loop's (spec §7). Only the loop
    path reads the AI budget (owner decision 2026-11-18): A20's rate-limit
    read, after the ownership check (A93 review); off the event loop (#117:
    it reads llm_usage)."""
    await guard_off_loop(require_self, body.user_id, request)
    await aenforce_abuse_limit(abuse_limits.TUTOR_SESSION_START, body.user_id)
    await asyncio.to_thread(ai_budget.enforce_rate_limit_for, body.user_id)
    return await loop_handler(body, request)
