"""Shared by the tests of one tutor turn: the hierarchy's materializer, the
structured stream and the turn template (#927).
"""

from __future__ import annotations

import copy
import json
from unittest.mock import AsyncMock, MagicMock

from pydantic_ai.models.function import DeltaToolCall, FunctionModel

from agents.deps import SaplingDeps
from learning.ladder import Rung
from learning.turn_shape import turn_limits
from services.chat_stream import stream_structured_turn
from tests import loop_support as _routes
from tests.loop_support import _json_agent, client
from tests.split_patches import patch_loop


OUT = {
    "key_idea": "A hash function turns each key into a slot index.",
    "body": "Lookups jump straight to that slot.",
    "question": "What happens when two keys land in the same slot?",
}
CHAT = {"session_id": "s1", "user_id": "u1"}


def _chat(message: str = "go on", *, out: dict | None = None):
    """One JSON chat turn whose model returns the scripted structured `out`.
    Returns (the response body, what the model was sent: `msg` and `kw`)."""
    agent, seen = _json_agent(out or OUT)
    with (
        patch_loop("loop_tutor_agent", agent),
        patch_loop("record_agent_usage", side_effect=lambda r, **k: r),
    ):
        r = client.post("/api/learn/loop/chat", json={**CHAT, "message": message})
    assert r.status_code == 200, r.text
    return r.json(), seen


def _names(names: dict):
    """The graph read of the plan concept's name (`_plan_node_names`)."""
    return patch_loop("_plan_node_names", side_effect=lambda user_id, ids: {i: names[i] for i in ids if i in names})


LOOP = "/api/learn/loop"


def _start(path="/start-session", *, agent=None, materialize=None, **extra):
    from tests.tutor_pending_fake import PENDING_SESSIONS

    topic_p, offering_p, graph_p = _routes._opener_patches()
    if agent is None:
        agent = MagicMock()
        agent.run = AsyncMock(side_effect=AssertionError("a chat's start runs no model"))
    with topic_p, offering_p, graph_p, \
            patch_loop("loop_tutor_agent", agent), \
            patch_loop("record_agent_usage", side_effect=lambda r, **k: r), \
            patch_loop("_consume_pending_off_loop", AsyncMock(side_effect=materialize or (lambda *a: False))):
        r = client.post(LOOP + path, json={"user_id": "u1", "topic": "Ask anything", "course_id": "c1",
                                           "origin": "just_ask", **extra})
    return r, PENDING_SESSIONS


def _materializer(seams, seen):
    """What the first turn's materialisation does, here: the pending chat's row
    (its loop document) and — since it has no greeting — no message."""
    from tests.tutor_pending_fake import PENDING_SESSIONS

    def materialize(session_id, user_id):
        payload = PENDING_SESSIONS.pop(session_id)
        seen.update(session_id=session_id, payload=payload)
        seams.store["doc"] = copy.deepcopy(payload["loop_state"])
        return True

    return materialize


def make_deps():
    return SaplingDeps(
        user_id="u1", course_id="c1", supabase=None,
        request_id="r1", session_id="s1",
    )


_TURN = {
    "key_idea": "A base case is where a recursive function stops.",
    "body": "Without one, every call makes another call and the stack overflows.",
    "question": "Which input should make factorial stop?",
}


def _streamed_model(turns, *, fail_at=None, chunk=6, tool_first=None):
    """One FunctionModel request per entry of `turns` (a dict → its JSON), each
    streamed in `chunk`-char deltas. fail_at=(request, delta) raises there;
    tool_first=<name> makes the FIRST request a call to that tool."""
    calls = {"n": 0}

    async def stream_fn(messages, info):
        i = calls["n"]
        calls["n"] += 1
        if tool_first and i == 0:
            yield {0: DeltaToolCall(name=tool_first, json_args="{}", tool_call_id="t1")}
            return
        body = turns[i - (1 if tool_first else 0)]
        text = body if isinstance(body, str) else json.dumps(body)
        for j in range(0, len(text), chunk):
            if fail_at is not None and (i, j // chunk) == fail_at:
                raise RuntimeError("model blew up")
            yield text[j : j + chunk]

    def fn(messages, info):  # the non-stream path is never used here
        raise AssertionError("stream_structured_turn must stream")

    return FunctionModel(fn, stream_function=stream_fn), calls


def _loop_deps(limits=None):
    deps = make_deps()
    deps.loop_turn = limits or turn_limits("teach", Rung.H3, False)
    return deps


async def collect_structured(
    agent,
    deps,
    model,
    on_complete,
    *,
    nonstream_fallback=None,
    on_usage=None,
    on_incomplete_usage=None,
    run_kwargs=None,
    transform=None,
    transform_final=None,
):
    events = []
    async for ev in stream_structured_turn(
        agent=agent,
        user_message="hi",
        run_kwargs={"deps": deps, "model": model, **(run_kwargs or {})},
        deps=deps,
        on_complete=on_complete,
        nonstream_fallback=nonstream_fallback,
        on_usage=on_usage,
        on_incomplete_usage=on_incomplete_usage,
        request_id="r1",
        transform=transform,
        transform_final=transform_final,
    ):
        events.append(ev)
    return events


def _loop_agent():
    from agents.loop_tutor import loop_tutor_agent

    return loop_tutor_agent
