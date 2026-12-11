"""The teach turns: POST /chat, /chat/stream, /action, /start-session and
/start-session/stream (the legacy /api/learn routes delegate here).
"""
from __future__ import annotations

import asyncio
import logging
from fastapi import HTTPException
from starlette.requests import Request
from models import ActionBody, ChatBody, StartSessionBody
from services import abuse_limits
from services.agent_events import SaplingEvent
from services.request_limits import aenforce_abuse_limit
from services.tutor import _consume_pending_off_loop, map_block
from services.tutor_activity import (
    artifact_decided,
    artifact_deciding,
    artifact_finished,
    artifact_started,
)
from services.tutor_attachments import attached_documents
from services.tutor_artifacts import artifact_making, decide_artifact, might_ask_artifact, respond_artifact

from services.loop.flags import _ACTION_PROMPTS
from services.loop.state import _agate, _is_just_ask_session, _teaching_open
from services.loop.turn import _LoopTurn
from services.loop.opener import _LoopOpener
from services.loop.runner import _json_turn, _sse

#: Every module of the package logs as the route always did.
logger = logging.getLogger("routes.learn_loop")
#: The SSE step of the artifact events.
_ARTIFACT_STEP = "artifact"
#: A JSON start's 422 when it carries a chat's first message.
FIRST_MESSAGE_STREAMED = "A chat's first message is answered on the stream: POST /start-session/stream."


# ── An artifact the student asks for (docs/design/tutor-artifacts-in-chat.md) ──


async def _artifact_step(turn: _LoopTurn):
    """A student chat turn's artifact step, run on the built turn before it is
    planned (runner `prepare`): when the message asks the Tutor to make one of
    its components, make it, and give the turn the `artifact` its answer
    carries and Sapling's note on it (`instruction`, trusted text before the
    student's words). Yields the stream's `progress` (while it is made) and
    `artifact` events. Never raises: anything that goes wrong is logged and
    the turn is an ordinary one (or carries a `failed` artifact). It is also a
    row of the turn's activity trail: "Deciding what to make" while the
    chooser reads a message that might ask (a model run), then "Making a cheat
    sheet" and "Made a cheat sheet", or "Decided to just answer", or "Asked
    which one to make" (services/tutor_activity.py)."""
    starting = None
    deciding = might_ask_artifact(turn.message)
    try:
        if deciding and (row_ev := turn.activity.put(artifact_deciding())) is not None:
            yield row_ev
        ask = await asyncio.to_thread(
            decide_artifact, turn.user_id, turn.course_id, turn.session_id, turn.message, turn.concept_node
        )
        if ask is None:
            if deciding and (row_ev := turn.activity.put(artifact_decided(asked=False))) is not None:
                yield row_ev
            return
        starting = artifact_making(ask)
        if starting is not None:
            yield SaplingEvent(type="progress", step=_ARTIFACT_STEP, message=f"Making a {starting['label'].lower()}.",
                               data=starting)
            if (row_ev := turn.activity.put(artifact_started(starting))) is not None:
                yield row_ev
        made = await asyncio.to_thread(
            respond_artifact, turn.user_id, turn.course_id, turn.session_id, turn.message, ask, turn.concept_node
        )
    except Exception:  # noqa: BLE001 — the artifact step never fails the turn
        logger.warning("artifact step failed; the turn goes on without one", exc_info=True)
        failed = artifact_finished({"status": "failed", "kind": starting.get("kind")}) if starting else None
        if (row_ev := turn.activity.put(failed or (artifact_decided(asked=False) if deciding else None))) is not None:
            yield row_ev
        return
    turn.artifact, turn.instruction = made.payload, made.note
    yield SaplingEvent(type="artifact", step=_ARTIFACT_STEP, message="Artifact.", data=made.payload)
    asks = made.payload.get("status") == "ask"
    finished = artifact_decided(asked=True) if asks else artifact_finished(made.payload)
    if (row_ev := turn.activity.put(finished)) is not None:
        yield row_ev


# ── A turn asked from Graph Mode (Clov, docs/design/graph-mode.md) ──


async def _map_blocks(body: ChatBody | StartSessionBody) -> tuple[str, ...]:
    """What the map is showing, for a turn that carries a `graph_context`:
    one server-built block, rebuilt from the ids alone
    (services/tutor/map_context.py). An id that is not a concept on the
    student's own map is a 404, raised here before the turn opens, runs or
    writes anything; so is any context while `graph_mode` is off for the
    student (map_block checks the flag first, the router's 404). Empty for
    every other turn.

    The context belongs to a just-ask chat only (docs/design/graph-mode.md):
    a start that carries one is one (`StartSessionBody` refuses it on any
    other origin), and a follow-up's is IGNORED unless its session is the
    student's own just-ask chat, so a teaching session is never handed the
    map block nor loses its artifact step. Ignored, like the body's other
    hints, rather than refused: the turn is still the student's message."""
    ctx = body.graph_context
    if ctx is None:
        return ()
    if isinstance(body, ChatBody) and not await asyncio.to_thread(
        _is_just_ask_session, body.session_id, body.user_id
    ):
        return ()
    return (await map_block(body.user_id, ctx),)


def _told(turn: _LoopTurn, blocks: tuple[str, ...]) -> _LoopTurn:
    """The turn, carrying `blocks` after its own context."""
    turn.more_blocks = blocks
    return turn


async def chat(body: ChatBody, request: Request):
    """A student's chat turn; a message asking the Tutor to make an artifact
    makes it first, and the answer carries it (`artifact`, `_artifact_step`).
    A turn asked from Graph Mode (`graph_context`) is told the map instead and
    makes no artifact: the panel has nowhere to show one."""
    await _agate(body.user_id, request)
    blocks = await _map_blocks(body)
    await _consume_pending_off_loop(body.session_id, body.user_id)
    await asyncio.to_thread(_teaching_open, body.session_id, body.user_id)  # #117: off the loop
    return await _json_turn(
        lambda: _told(_LoopTurn(body=body, request=request, message=body.message), blocks),
        "loop chat agent",
        prepare=None if blocks else _artifact_step,
    )


async def chat_stream(body: ChatBody, request: Request):
    """The streamed chat turn; an artifact the message asks for is made first
    (`progress`, then `artifact`, before the reply's events). A turn asked
    from Graph Mode: as `chat`."""
    await _agate(body.user_id, request)
    blocks = await _map_blocks(body)
    await _consume_pending_off_loop(body.session_id, body.user_id)
    await asyncio.to_thread(_teaching_open, body.session_id, body.user_id)  # #117: off the loop
    # #117: building the turn reads the session's state; off the event loop
    turn = await asyncio.to_thread(
        lambda: _told(_LoopTurn(body=body, request=request, message=body.message), blocks)
    )
    return _sse(turn, prepare=None if blocks else _artifact_step)


async def action(body: ActionBody, request: Request):
    """An "[ACTION: ...]" turn: in the check phase a hint at the item's current
    rung, otherwise the current phase. Assistant-only persistence; never graded
    (invariant 26)."""
    await _agate(body.user_id, request)
    await _consume_pending_off_loop(body.session_id, body.user_id)
    await asyncio.to_thread(_teaching_open, body.session_id, body.user_id)  # #117: off the loop
    message = f"[ACTION: {_ACTION_PROMPTS.get(body.action_type, '')}]"
    chat_body = ChatBody(
        session_id=body.session_id,
        user_id=body.user_id,
        message=message,
        mode=body.mode,
        use_shared_context=body.use_shared_context,
    )
    return await _json_turn(
        lambda: _LoopTurn(
            body=chat_body,
            request=request,
            message=message,
            kind="action",
            persist_user_row=False,
        ),
        "loop action agent",
    )


# ── A chat that starts on the student's message (Tutor hierarchy, call 3) ──


class _FirstChatTurn(_LoopTurn):
    """A just-ask chat's first turn, run by its streamed start: the student's
    message, answered on the session the start just opened (no greeting
    before it). Its stream opens on a `session` event naming that session
    (`_first_chat_prepare`), and its `done` names it too."""

    def complete(self, reply: str, merged: dict, mastery: list) -> dict:
        return {**super().complete(reply, merged, mastery), "session_id": self.session_id}


async def _first_chat_prepare(turn: _LoopTurn):
    """A chat start's stream: first the `session` event (the client keys the
    conversation's artifacts and its log on the id before anything else
    arrives), then the chat turn's artifact step."""
    yield SaplingEvent(type="session", step="loop", message="Session.", data={"session_id": turn.session_id})
    async for ev in _artifact_step(turn):
        yield ev


async def _session_event(turn: _LoopTurn):
    """A Graph Mode chat start's stream: the `session` event alone (no
    artifact step, as on its later turns)."""
    yield SaplingEvent(type="session", step="loop", message="Session.", data={"session_id": turn.session_id})


def _first_message(body: StartSessionBody) -> str | None:
    """The student's first message a just-ask start carries, or None (a blank
    one is none: the chat then waits for the student's first message)."""
    return (body.message or "").strip() or None


async def _open_chat(body: StartSessionBody, request: Request, message: str) -> ChatBody:
    """Open the chat (its opener stashes the lazy session with no greeting and
    runs no model) and materialise it: the first turn's body on `message`."""
    opened = await _json_turn(
        lambda: _LoopOpener(body=body, request=request), "loop start-session agent"
    )
    session_id = opened["session_id"]
    await _consume_pending_off_loop(session_id, body.user_id)
    await asyncio.to_thread(_teaching_open, session_id, body.user_id)  # #117: off the loop
    return ChatBody(
        session_id=session_id,
        user_id=body.user_id,
        message=message,
        mode=body.mode,
        use_shared_context=body.use_shared_context,
        document_ids=body.document_ids,
    )


# crisis support: a crisis topic, goal or first message opens no session (nothing
# is stashed or written). The legacy /api/learn routes that delegate here screen
# first themselves.
async def start_session(body: StartSessionBody, request: Request, *, practice_exam: bool = False):
    """The session start. A just-ask chat (`origin: "just_ask"`) saves no
    greeting; one that starts on the student's first message is answered on
    the stream (POST /start-session/stream), so `message` here is a 422.
    Started empty, nothing is saved until the student's first message (POST
    /chat on the returned `session_id`). `practice_exam`: a plan's practice
    exam session (services/plans/sessions.py), whose opener is the exam's."""
    if _first_message(body) is not None:
        raise HTTPException(status_code=422, detail=FIRST_MESSAGE_STREAMED)
    await _agate(body.user_id, request)
    result = await _json_turn(
        lambda: _LoopOpener(body=body, request=request, practice_exam=practice_exam),
        "loop start-session agent",
    )
    out = {
        "session_id": result["session_id"],
        "initial_message": result["reply"],
        "graph_state": result["graph_state"],
    }
    if result.get("budget"):
        out["budget"] = result["budget"]
    if result.get("materials_grounded"):
        out["materials_grounded"] = True  # W4.3: present only when true
    return out


async def start_session_stream(body: StartSessionBody, request: Request):
    """The streamed start. A just-ask chat with `message` streams that
    message's turn: a `session` event naming the chat first, then POST
    /chat/stream's events; its `done` also carries `session_id`. One asked
    from Graph Mode (`graph_context`) is told the map, like its later turns."""
    await _agate(body.user_id, request)
    first = _first_message(body)
    if first is not None:
        await aenforce_abuse_limit(abuse_limits.TUTOR_TURN, body.user_id)
        # a file that is not the student's own refuses the start before any chat opens
        await asyncio.to_thread(attached_documents, body.user_id, body.document_ids)
        # so does a map id that is not the student's own
        blocks = await _map_blocks(body)
        chat_body = await _open_chat(body, request, first)
        # #117: building the turn reads the session's state; off the event loop
        return _sse(await asyncio.to_thread(
            lambda: _told(_FirstChatTurn(body=chat_body, request=request, message=first), blocks)
        ), prepare=_session_event if blocks else _first_chat_prepare)
    # #117: the opener's reads, off the event loop
    return _sse(await asyncio.to_thread(_LoopOpener, body=body, request=request))
