"""Unit tests for services/chat_stream.py against a fake event stream.

No live LLM: FakeAgent yields stand-ins whose CLASS NAMES and attribute
shapes match Pydantic AI 1.89.1 (verified by inspection). The legacy chat
tutor's `stream_agent_turn` and its tests were deleted with it (2026-11-30).
"""
import asyncio

import pytest

from agents.deps import SaplingDeps
from services.chat_stream import merge_graph_updates

#: #117 wave 3: a sync PostgREST call on the event loop raises here.
pytestmark = pytest.mark.usefixtures("no_sync_db_on_loop")


# ── Fakes mirroring pydantic_ai event shapes ──────────────────────────────

class TextPartDelta:
    def __init__(self, content_delta):
        self.content_delta = content_delta
        self.part_delta_kind = "text"


class ThinkingPartDelta:
    """Mirrors pydantic_ai.messages.ThinkingPartDelta: same attribute name
    (`content_delta`) as TextPartDelta, discriminated only by
    `part_delta_kind`. Must never surface as a `token` event."""
    def __init__(self, content_delta):
        self.content_delta = content_delta
        self.part_delta_kind = "thinking"


class PartDeltaEvent:
    def __init__(self, content_delta, part_delta_kind="text"):
        self.delta = (
            ThinkingPartDelta(content_delta)
            if part_delta_kind == "thinking"
            else TextPartDelta(content_delta)
        )


class _TextPart:
    def __init__(self, content):
        self.content = content
        self.part_kind = "text"


class _ThinkingPart:
    """Mirrors pydantic_ai.messages.ThinkingPart: same attribute name
    (`content`) as TextPart, discriminated only by `part_kind`. Must never
    surface as a `token` event."""
    def __init__(self, content):
        self.content = content
        self.part_kind = "thinking"


class PartStartEvent:
    """First text chunk arrives here — NOT as a delta."""
    def __init__(self, content, part_kind="text"):
        self.part = _ThinkingPart(content) if part_kind == "thinking" else _TextPart(content)


class PartEndEvent:
    """Carries the FULL assembled text on the same `.part.content`
    attribute PartStartEvent uses. Must NOT produce a token."""
    def __init__(self, content):
        self.part = _TextPart(content)


class _ToolPart:
    def __init__(self, tool_name):
        self.tool_name = tool_name


class FunctionToolCallEvent:
    def __init__(self, tool_name):
        self.part = _ToolPart(tool_name)


class FunctionToolResultEvent:
    def __init__(self, on_fire=None):
        # Simulates the tool having written to deps during its execution.
        if on_fire:
            on_fire()


class _Result:
    def __init__(self, output):
        self.output = output


class AgentRunResultEvent:
    def __init__(self, output):
        self.result = _Result(output)


class FakeAgent:
    def __init__(self, events, raise_after=None):
        self._events = events
        self._raise_after = raise_after

    async def run_stream_events(self, user_message, **kwargs):
        for i, ev in enumerate(self._events):
            if self._raise_after is not None and i == self._raise_after:
                raise RuntimeError("model blew up")
            yield ev


def make_deps():
    return SaplingDeps(
        user_id="u1", course_id="c1", supabase=None,
        request_id="r1", session_id="s1",
    )


# ── merge ─────────────────────────────────────────────────────────────────

def test_merge_concatenates_and_never_clobbers():
    merged = merge_graph_updates(
        [{"new_nodes": [{"n": 1}]}, {"new_nodes": [{"n": 2}]}, {"updated_nodes": [{"n": 3}]}]
    )
    assert merged == {"new_nodes": [{"n": 1}, {"n": 2}], "updated_nodes": [{"n": 3}]}


# ── happy path ────────────────────────────────────────────────────────────


# ── failure rungs ─────────────────────────────────────────────────────────


# ── degenerate blank reply (#153, ADR-0023 follow-up) ─────────────────────
#
# Observed live while recording the #149 eval cassettes: with the "call
# update_mastery at the END of the turn" guidance, gemini-2.5-pro sometimes
# follows the final tool return with a bare-newline text part (2/3 rolls on
# one expository case). Without special handling that whitespace becomes the
# run OUTPUT, and the turn persists an empty assistant row + streams a blank
# bubble. The rungs below pin the fix.


# ── on_usage hook (#118) ──────────────────────────────────────────────────


# ── textless-with-writes continuation (#646) ──────────────────────────────
#
# The rung above is the COMMON case, not an edge: by #562's measurements
# roughly 25-40% of gemini-2.5-flash-lite turns end textless, and Flash-Lite
# is the UI default (Pro is opt-in). Failing those turns outright shows the
# student "The tutor was interrupted" after the tutor has already done the
# work, and the only recovery offered — a manual retry — re-runs the tools
# and can apply the same mastery event twice.
#
# A continuation asks the model to finish the turn it abandoned, passing the
# run's own messages back. The tool results are already IN those messages, so
# the model writes its reply from them instead of calling the tools again.


# ── stream_structured_turn (PKG-07 unblock S1) ──────────────────────────────
#
# Driven through a REAL pydantic-ai run (agent.iter + node.stream) against a
# FunctionModel that streams the turn's JSON in small chunks: the structured
# path dispatches on pydantic-ai's graph nodes, not on event class names, so a
# fake would only test itself.

import json  # noqa: E402

import pytest  # noqa: E402
from pydantic_ai import Agent, PromptedOutput  # noqa: E402
from pydantic_ai.models.function import DeltaToolCall, FunctionModel  # noqa: E402

from learning.ladder import Rung  # noqa: E402
from learning.turn_shape import LoopTurnOut, render_turn, turn_limits  # noqa: E402
from services.chat_stream import stream_structured_turn  # noqa: E402

_TURN = {
    "key_idea": "A base case is where a recursive function stops.",
    "body": "Without one, every call makes another call and the stack overflows.",
    "question": "Which input should make factorial stop?",
}
_BAD_TURN = {  # two questions: the loop tutor's output validator retries it
    "key_idea": "A base case is where a recursive function stops.",
    "body": "Without one, every call makes another call and the stack overflows.",
    "question": "Which input stops it? Or is there none?",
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


def _tokens(events):
    return "".join(e.data["delta"] for e in events if e.type == "token")


def _loop_agent():
    from agents.loop_tutor import loop_tutor_agent

    return loop_tutor_agent


def test_structured_stream_emits_rendered_sentences_not_json():
    model, _ = _streamed_model([_TURN])
    persisted, usage = [], []
    deps = _loop_deps()

    def on_complete(reply, gu, mc):
        persisted.append(reply)
        return {"message_id": "m1"}

    events = asyncio.run(
        collect_structured(_loop_agent(), deps, model, on_complete, on_usage=usage.append)
    )
    types = [e.type for e in events]
    assert types[0] == "status" and types[-1] == "done"
    assert "error" not in types and "retract" not in types
    tokens = [e.data["delta"] for e in events if e.type == "token"]
    assert len(tokens) >= 3  # streamed sentence by sentence, not one blob at the end
    assert _tokens(events) == render_turn(_TURN)
    for t in tokens:  # never the raw JSON
        assert "{" not in t and '"key_idea"' not in t and '"body"' not in t
    # the first token is the completed key idea sentence, before the body finished
    assert tokens[0].startswith("Key idea: A base case")
    assert persisted == [render_turn(_TURN)]
    done = events[-1]
    assert done.data["reply"] == render_turn(_TURN) and done.data["message_id"] == "m1"
    assert len(usage) == 1 and usage[0].output == _TURN  # on_usage gets run.result


def test_structured_stream_retract_on_retry():
    model, calls = _streamed_model([_BAD_TURN, _TURN])
    persisted = []
    events = asyncio.run(
        collect_structured(
            _loop_agent(), _loop_deps(), model, lambda r, g, m: persisted.append(r) or {}
        )
    )
    types = [e.type for e in events]
    assert calls["n"] == 2
    assert types.count("retract") == 1
    at = types.index("retract")
    assert "token" in types[:at]  # the bad turn had streamed before it was superseded
    assert events[at].data["reason"] == "retry"
    after = "".join(e.data["delta"] for e in events[at + 1 :] if e.type == "token")
    assert after == render_turn(_TURN)
    assert types[-1] == "done" and events[-1].data["reply"] == render_turn(_TURN)
    assert persisted == [render_turn(_TURN)]


# ── spec §13 A174: LaTeX turns on the wire ───────────────────────────────────

_TEX_TURN = {
    "key_idea": r"Half of $\beta$ is $\frac{\beta}{2}$.",
    "body": (
        r"So $x \neq 0$ here. Stack it."
        "\n\n"
        r"$$\frac{1}{2} \times \theta \neq \frac{\theta}{3}$$"
        "\n\n"
        r"Then $2 \times 3 \to 6$ follows."
    ),
    "question": r"What is $\theta \times \rho$ when $\theta \neq 0$?",
}


def _shown_texts(events) -> list[str]:
    """The text on the student's screen after each token (a retract clears it)."""
    shown, out = "", []
    for e in events:
        if e.type == "retract":
            shown = ""
        elif e.type == "token":
            shown += e.data["delta"]
            out.append(shown)
    return out


@pytest.mark.parametrize("doubled", [True, False])
@pytest.mark.parametrize("chunk", [1, 3, 7])
def test_structured_stream_serves_typeset_math_whichever_way_the_backslashes_came(doubled, chunk):
    """A model that doubles its LaTeX backslashes in the JSON and one that
    writes each ONCE (JSON then reads `\\frac` as FORM FEED + "rac") stream and
    save the same text: the repair sits at the one seam every parsed turn —
    partial or final — passes (agents.loop_tutor._validate_loop_turn)."""
    from learning.turn_math import math_spans

    wire = json.dumps(_TEX_TURN)
    if not doubled:
        wire = wire.replace("\\\\", "\\")
        assert set("".join(json.loads(wire).values())) & set("\x08\x0c\t"), "JSON really ate them"
    model, calls = _streamed_model([wire], chunk=chunk)
    persisted, usage = [], []
    deps = _loop_deps(turn_limits("teach", Rung.H5, False))
    events = asyncio.run(
        collect_structured(
            _loop_agent(), deps, model, lambda r, g, m: persisted.append(r) or {},
            on_usage=usage.append,
        )
    )
    want = render_turn(_TEX_TURN)
    types = [e.type for e in events]
    assert calls["n"] == 1 and "retract" not in types and "error" not in types
    assert _tokens(events) == want
    assert events[-1].type == "done" and events[-1].data["reply"] == want
    assert persisted == [want], "the saved message is the repaired text"
    assert usage[0].output == _TEX_TURN, "result.output is the repaired turn"
    spans = math_spans(want).closed
    shown = _shown_texts(events)
    assert len(shown) >= 3, "sentence by sentence, not one blob"
    for text in shown:
        assert want.startswith(text)  # a prefix of the served text, growing
        assert not set(text) & set("\x08\x0c\t\r"), text
        # never a text that stops inside a math span (raw `$\frac{1}{`)
        assert not [1 for a, b in spans if a < len(text) < b], text


@pytest.mark.parametrize("chunk", [1, 4])
def test_structured_stream_serves_dollars_for_a_turn_written_with_paren_delimiters(chunk):
    """Spec §13 A174: `\\(…\\)` / `\\[…\\]` from the model are rewritten to dollar
    delimiters at the repair seam, so the stream, `done.reply` and the saved
    message hold `$…$` / `$$…$$` only, and no token stops inside a span."""
    from learning.turn_math import math_spans, unrendered_math

    written = {
        "key_idea": r"Half of \(\beta\) is \(\frac{\beta}{2}\).",
        "body": r"So \(x \neq 0\) here. Stack it: \[\frac{1}{2} \times \theta\] is a block.",
        "question": r"What is \(\theta \times \rho\) when \(\theta \neq 0\)?",
    }
    served = {
        "key_idea": r"Half of $\beta$ is $\frac{\beta}{2}$.",
        "body": r"So $x \neq 0$ here. Stack it: $$\frac{1}{2} \times \theta$$ is a block.",
        "question": r"What is $\theta \times \rho$ when $\theta \neq 0$?",
    }
    want = render_turn(served)
    model, calls = _streamed_model([written], chunk=chunk)
    persisted, usage = [], []
    deps = _loop_deps(turn_limits("teach", Rung.H5, False))
    events = asyncio.run(
        collect_structured(
            _loop_agent(), deps, model, lambda r, g, m: persisted.append(r) or {},
            on_usage=usage.append,
        )
    )
    types = [e.type for e in events]
    assert calls["n"] == 1 and "retract" not in types and "error" not in types
    assert _tokens(events) == want == events[-1].data["reply"]
    assert persisted == [want] and usage[0].output == served
    assert unrendered_math(want) == []
    spans = math_spans(want).closed
    for text in _shown_texts(events):
        assert want.startswith(text) and "\\(" not in text and "\\[" not in text
        assert not [1 for a, b in spans if a < len(text) < b], text


def test_structured_stream_never_shows_a_macro_definition_and_retries_the_turn():
    """Spec §13 A174: a turn that defines a macro is retried (`tex_command`),
    and no token of the rejected attempt reaches the browser from the
    definition on — a `\\gdef` it typeset would outlive the retract."""
    bad = {
        "key_idea": "A base case is where a recursive function stops.",
        "body": r"It stops here. Then $\gdef\a{6x}\a^{2}$ is the slope. And more.",
        "question": "Which input should make factorial stop?",
    }
    model, calls = _streamed_model([bad, _TURN], chunk=3)
    persisted = []
    deps = _loop_deps(turn_limits("teach", Rung.H5, False))
    events = asyncio.run(
        collect_structured(_loop_agent(), deps, model, lambda r, g, m: persisted.append(r) or {})
    )
    types = [e.type for e in events]
    assert calls["n"] == 2 and types.count("retract") == 1 and "error" not in types
    before = _shown_texts(events[: types.index("retract")])
    assert before[-1] == "Key idea: A base case is where a recursive function stops.\n\nIt stops here."
    assert not [t for t in _shown_texts(events) if "\\gdef" in t or "6x" in t]
    assert events[-1].data["reply"] == render_turn(_TURN) and persisted == [render_turn(_TURN)]


def test_structured_stream_an_escape_json_does_not_have_takes_one_output_retry():
    """`\\pi` written with one backslash is not valid JSON at all. Measured on
    pydantic-ai 1.107 (the turn is prompted TEXT, not constrained JSON, on
    every Claude slot): the parse fails, the model gets a retry prompt naming
    the invalid escape, and the corrected turn is served — one output retry,
    exactly what a broken turn cost before A174. Text shown before the bad
    escape is retracted like any superseded attempt."""
    bad = '{"key_idea": "A circle has area.", "body": "It is $\\pi r^2$ here.", "question": "Why?"}'
    with pytest.raises(json.JSONDecodeError):
        json.loads(bad)
    good = {"key_idea": "A circle has area.", "body": r"It is $\pi r^2$ here.", "question": "Why?"}
    model, calls = _streamed_model([bad, good])
    persisted = []
    deps = _loop_deps(turn_limits("teach", Rung.H5, False))  # H4+: an example of its own is allowed
    events = asyncio.run(
        collect_structured(_loop_agent(), deps, model, lambda r, g, m: persisted.append(r) or {})
    )
    types = [e.type for e in events]
    assert calls["n"] == 2, "one retry, not a failed turn"
    assert types.count("retract") == 1 and "error" not in types
    assert events[types.index("retract")].data["reason"] == "retry"
    # nothing of the unparseable attempt past its key idea was ever shown
    before = _shown_texts(events[: types.index("retract")])
    assert before and all(t == "Key idea: A circle has area." for t in before)
    assert events[-1].type == "done" and events[-1].data["reply"] == render_turn(good)
    assert persisted == [render_turn(good)]


def test_structured_stream_fallback_before_first_token():
    """The fallback is handed the failed run's messages (PKG-07 review round 3,
    m2) so the caller can continue from them instead of replaying the turn."""
    model, _ = _streamed_model([_TURN], fail_at=(0, 0))
    persisted, fallback_calls, usage = [], [], []

    async def fallback(messages):
        fallback_calls.append(1)
        prompts = [p.content for m in messages for p in m.parts if p.part_kind == "user-prompt"]
        assert prompts, "the failed run's own request is among the messages"
        return {"reply": "Fallback reply.", "message_id": "fb"}

    events = asyncio.run(
        collect_structured(
            _loop_agent(),
            _loop_deps(),
            model,
            lambda r, g, m: persisted.append(r) or {},
            nonstream_fallback=fallback,
            on_usage=usage.append,
        )
    )
    assert [e.type for e in events] == ["status", "token", "done"]
    assert events[1].data["delta"] == "Fallback reply."
    assert events[-1].data["message_id"] == "fb"
    assert fallback_calls == [1] and persisted == [] and usage == []


def test_a_budget_refused_structured_turn_is_the_terminal_budget_error_not_a_fallback():
    """#119 on the loop's structured stream (as stream_agent_turn does): the
    per-user LLM budget refused the run's first request, so nothing was shown
    or written and the Rung-1 fallback would meet the same budget — one
    terminal, non-retryable `error` carrying the budget's code and reset."""
    from datetime import datetime, timedelta, timezone

    from services.llm_budget import ERROR_CODE, LLMBudgetExceeded

    reset = datetime.now(timezone.utc) + timedelta(hours=3)

    async def refuse(messages, info):
        raise LLMBudgetExceeded(limit=10, used=12, reset_at=reset)
        yield  # pragma: no cover - makes this an async generator

    def never(messages, info):
        raise AssertionError("the non-stream path is never used here")

    fallback_calls = []

    async def fallback(messages):
        fallback_calls.append(1)
        return {"reply": "Fallback reply."}

    events = asyncio.run(
        collect_structured(
            _loop_agent(),
            _loop_deps(),
            FunctionModel(never, stream_function=refuse),
            lambda r, g, m: {},
            nonstream_fallback=fallback,
        )
    )
    assert [e.type for e in events] == ["status", "error"]
    data = events[-1].data
    assert data["code"] == ERROR_CODE and data["retryable"] is False
    assert data["reset_at"] == reset.isoformat()
    assert fallback_calls == []


def test_structured_stream_fallback_before_first_token_without_fallback_errors():
    model, _ = _streamed_model([_TURN], fail_at=(0, 0))
    events = asyncio.run(
        collect_structured(_loop_agent(), _loop_deps(), model, lambda r, g, m: {})
    )
    assert [e.type for e in events] == ["status", "error"]
    assert events[-1].data["retryable"] is True


def test_structured_stream_error_after_tokens():
    text = json.dumps(_TURN)
    late = (len(text) // 6) - 2  # well after the key idea sentence completed
    model, _ = _streamed_model([_TURN], fail_at=(0, late))
    persisted, fallback_calls = [], []

    async def fallback(messages):
        fallback_calls.append(1)
        return {"reply": "x"}

    events = asyncio.run(
        collect_structured(
            _loop_agent(),
            _loop_deps(),
            model,
            lambda r, g, m: persisted.append(r) or {},
            nonstream_fallback=fallback,
        )
    )
    types = [e.type for e in events]
    assert "token" in types
    assert types[-1] == "error" and "done" not in types
    assert events[-1].message == "The tutor was interrupted. Please retry."
    assert events[-1].data == {"request_id": "r1", "retryable": True}
    assert fallback_calls == [] and persisted == []  # never re-run, never persisted


def test_structured_stream_applies_transform_before_emit():
    """The caller's transform (the loop route passes its stream cut) runs on the
    CUMULATIVE text before anything is emitted: the raw span never reaches a
    token, and done.reply is the transformed render. on_complete gets the RAW
    render so the route's own leak accounting still sees what the model wrote."""
    model, _ = _streamed_model([_TURN])
    persisted = []

    def transform(text):
        return text.replace("stack overflows", "[withheld]")

    events = asyncio.run(
        collect_structured(
            _loop_agent(),
            _loop_deps(),
            model,
            lambda r, g, m: persisted.append(r) or {"reply": "route text"},
            transform=transform,
        )
    )
    assert all("stack overflows" not in e.data["delta"] for e in events if e.type == "token")
    assert _tokens(events) == transform(render_turn(_TURN))
    assert events[-1].type == "done"
    assert events[-1].data["reply"] == transform(render_turn(_TURN))
    assert persisted == [render_turn(_TURN)]


def test_structured_stream_final_text_can_replace_what_the_partial_filter_hid():
    """PKG-07 fix round 2 (N1): the loop's partial filter HIDES a leaking
    sentence (never masks it) and `transform_final` serves a replacement for
    the final text; the client discards what it was shown (retract) and
    done.reply is the replacement. on_complete still gets the raw render."""
    model, _ = _streamed_model([_TURN])
    persisted = []

    def hide(text):
        return text.split("Without one")[0].rstrip()

    events = asyncio.run(
        collect_structured(
            _loop_agent(),
            _loop_deps(),
            model,
            lambda r, g, m: persisted.append(r) or {},
            transform=hide,
            transform_final=lambda text: "What input stops it?",
        )
    )
    assert all("stack overflows" not in e.data["delta"] for e in events if e.type == "token")
    types = [e.type for e in events]
    assert "retract" in types
    after = events[len(types) - 1 - types[::-1].index("retract") :]
    assert events[-1].data["reply"] == "What input stops it?" == _tokens(after)
    assert persisted == [render_turn(_TURN)]


def test_structured_stream_retracts_when_the_transform_rewrites_shown_text():
    """A transform that changes text it already let through (a leak only
    detectable once more text arrived) retracts and re-sends the whole text."""
    model, _ = _streamed_model([_TURN])

    def transform(text):  # rewrites the KEY IDEA only once the question exists
        return text.replace("A base case", "[withheld]") if "factorial" in text else text

    events = asyncio.run(
        collect_structured(_loop_agent(), _loop_deps(), model, lambda r, g, m: {}, transform=transform)
    )
    types = [e.type for e in events]
    assert "retract" in types
    at = len(types) - 1 - types[::-1].index("retract")
    assert events[at].data["reason"] == "transform"
    after = "".join(e.data["delta"] for e in events[at + 1 :] if e.type == "token")
    assert after == transform(render_turn(_TURN))
    assert events[-1].data["reply"] == transform(render_turn(_TURN))


def test_structured_stream_tool_round_emits_progress():
    agent = Agent(output_type=PromptedOutput(LoopTurnOut), deps_type=SaplingDeps)

    @agent.tool_plain
    def search_course_materials() -> str:
        return "Base cases stop recursion."

    model, calls = _streamed_model([_TURN], tool_first="search_course_materials")
    events = asyncio.run(collect_structured(agent, _loop_deps(), model, lambda r, g, m: {}))
    types = [e.type for e in events]
    assert calls["n"] == 2
    assert "progress" in types and events[types.index("progress")].step == "search_course_materials"
    assert types.index("progress") < types.index("token")
    assert "retract" not in types  # the tool round streamed no text
    assert _tokens(events) == render_turn(_TURN)


def test_structured_stream_cancel_persists_nothing():
    model, _ = _streamed_model([_TURN])
    persisted = []

    async def run():
        gen = stream_structured_turn(
            agent=_loop_agent(),
            user_message="hi",
            run_kwargs={"deps": _loop_deps(), "model": model},
            deps=_loop_deps(),
            on_complete=lambda r, g, m: persisted.append(r) or {},
        )
        async for ev in gen:
            if ev.type == "token":
                break
        await gen.aclose()

    asyncio.run(run())
    assert persisted == []


def test_structured_stream_consumer_cancel_stops_the_run():
    """A disconnect cancels the consuming task: the cancellation propagates,
    the producer task running the agent is cancelled with it, nothing persists."""
    persisted, gate = [], {}

    async def stream_fn(messages, info):
        text = json.dumps(_TURN)
        for j in range(0, len(text), 6):
            if j > len(text) // 2:
                gate["waiting"] = True
                await asyncio.sleep(3600)  # the model stalls mid-turn
            yield text[j : j + 6]

    def fn(messages, info):
        raise AssertionError

    model = FunctionModel(fn, stream_function=stream_fn)

    async def run():
        deps = _loop_deps()

        async def consume():
            async for _ev in stream_structured_turn(
                agent=_loop_agent(),
                user_message="hi",
                run_kwargs={"deps": deps, "model": model},
                deps=deps,
                on_complete=lambda r, g, m: persisted.append(r) or {},
            ):
                pass

        task = asyncio.create_task(consume())
        while not gate.get("waiting"):
            await asyncio.sleep(0)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        await asyncio.sleep(0)
        others = [t for t in asyncio.all_tasks() if t is not asyncio.current_task()]
        assert all(t.done() for t in others)

    asyncio.run(run())
    assert persisted == []


@pytest.mark.parametrize("bad", ['{"key_idea": "x"', "not json at all"])
def test_structured_stream_invalid_output_after_retries_is_a_terminal_error(bad):
    """Output retries exhausted: text had streamed from the first bad attempt
    (or not) — either way no fallback re-run after tokens, never a persist."""
    model, _ = _streamed_model([bad, bad, bad])
    persisted = []
    events = asyncio.run(
        collect_structured(
            _loop_agent(), _loop_deps(), model, lambda r, g, m: persisted.append(r) or {}
        )
    )
    assert events[-1].type == "error" and persisted == []


# ── ADR 0030: Claude writes text, calls a tool, then writes more ──────────


# ── #761: on_complete off the event loop; partial persistence ─────────────


def test_refusal_event_carries_a_session_refusal_and_skips_everything_else():
    """#866 K11: a 4xx a loop turn's step raised (the session closed in another
    tab) is the terminal error with its status and detail, never retryable; a
    5xx, a plain failure and a lost compare-and-set race keep their own ladder."""
    from fastapi import HTTPException

    from services.chat_stream import refusal_event
    from services.loop.state import _StateConflict

    ev = refusal_event(HTTPException(status_code=409, detail="this session is closed"), "r1")
    assert ev.type == "error" and ev.message == "this session is closed"
    assert ev.data == {"request_id": "r1", "retryable": False, "status": 409, "detail": "this session is closed"}
    assert refusal_event(HTTPException(status_code=502, detail="x"), "r1") is None
    assert refusal_event(RuntimeError("boom"), "r1") is None
    assert refusal_event(_StateConflict(), "r1") is None


def test_a_structured_turn_the_session_refused_on_save_ends_in_that_refusal():
    """#866 K11: the turn's save found the session closed meanwhile — the
    terminal error says so (status + detail), not "interrupted, retry"."""
    from fastapi import HTTPException

    model, _ = _streamed_model([_TURN])

    def closed(reply, graph, mastery):
        raise HTTPException(status_code=409, detail="this session is closed")

    events = asyncio.run(collect_structured(_loop_agent(), _loop_deps(), model, closed))
    last = events[-1]
    assert last.type == "error" and last.data["status"] == 409
    assert last.data["detail"] == "this session is closed" and last.data["retryable"] is False
