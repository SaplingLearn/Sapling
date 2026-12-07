"""The observe-only tutor turn router (services/tutor_router.py, #640).

Pins the three properties that make it safe to ship before anyone trusts it:

1. **Observe-only.** Enabling it changes nothing about a turn — same agent
   call, same retrieval, same reply — even when its answers would argue for a
   different turn (no retrieval, a hard question).
2. **Zero added latency, zero added failure.** It is scheduled, not awaited;
   it never raises into the route; off (the default) does no work at all.
3. **Observable.** Every routed turn emits exactly one ``decision.made`` with
   the router's extras, including on its own timeout backstop.
"""

from __future__ import annotations

import asyncio
import json
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from pydantic_ai.messages import ModelRequest, ModelResponse, TextPart, ToolCallPart, UserPromptPart
from pydantic_ai.models.function import FunctionModel

from agents.decision import decision_agent
from main import app
from services import decisions, events_service, feature_flags, tutor_router


# This suite pins the preserved legacy tutor; active-loop ownership has separate regressions.

client = TestClient(app)

#: Answers that WOULD change the turn if anything acted on them.
DISRUPTIVE = [
    {"key": "needs_retrieval", "value": "no", "confidence": 0.95},
    {"key": "needs_rewrite", "value": "yes", "confidence": 0.9},
    {"key": "complexity", "value": "hard", "confidence": 0.9},
    {"key": "is_graded_work_request", "value": "yes", "confidence": 0.9},
    {"key": "injection_attempt", "value": "yes", "confidence": 0.9},
]


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch):
    for var in (decisions.FLOOR_ENV,
                decisions.TIMEOUT_ENV, decisions.JEV_TIMEOUT_ENV, "SAPLING_MODEL_MODE",
                "SAPLING_FLAG_DECISION_ROUTER"):
        monkeypatch.delenv(var, raising=False)
    # Hermetic flag store: no stored config, so `decision_router` resolves to
    # its "off" default instead of reading whatever DB .env points at.
    monkeypatch.setattr(feature_flags, "read_config",
                        lambda **k: feature_flags.Snapshot(flags={}, targets={}))


def _flash_lite(monkeypatch):
    """Route with the flash_lite backend (the decision agent, overridable
    with a FunctionModel) — what the flag would pick is tested separately."""
    monkeypatch.setattr(decisions, "router_backends",
                        lambda user_id: (decisions.FLASH_LITE, decisions.OFF))


def _model(answers, *, delay=0.0, calls=None):
    async def handler(messages, info):
        if calls is not None:
            calls.append(messages)
        if delay:
            await asyncio.sleep(delay)
        return ModelResponse(parts=[
            ToolCallPart(tool_name=info.output_tools[0].name, args={"answers": answers})
        ])

    return FunctionModel(handler, model_name="function:decision")


def _observe(**overrides):
    kwargs = dict(user_id="u1", session_id="s1", message="Why does my proof fail?",
                  history=[], mode="socratic", model_pref_requested=None,
                  model_tier="fast", tutor_model="claude-haiku-5-5",
                  request_id="req-9")
    kwargs.update(overrides)
    return tutor_router.observe_tutor_turn(**kwargs)


def _decision_events(sink):
    events_service.flush_now()
    return [r for r in sink if r.get("event_type") == "decision.made"]


# ── Safe defaults + state ─────────────────────────────────────────────────


def test_safe_defaults_are_todays_behaviour():
    result = decisions.defaults_result(tutor_router.QUESTIONS, reason="x")
    assert {k: a.value for k, a in result.answers.items()} == {
        "needs_retrieval": True,        # retrieve, as every turn does today
        "needs_rewrite": False,
        "complexity": None,             # no opinion → the user's model_pref stands
        "is_graded_work_request": False,
        "injection_attempt": False,
    }


def test_question_set_is_the_issue_contract():
    kinds = {q.key: type(q).__name__ for q in tutor_router.QUESTIONS}
    assert kinds == {
        "needs_retrieval": "YesNo", "needs_rewrite": "YesNo", "complexity": "Score",
        "is_graded_work_request": "YesNo", "injection_attempt": "YesNo",
    }
    complexity = next(q for q in tutor_router.QUESTIONS if q.key == "complexity")
    assert [k for k, _ in complexity.levels] == ["easy", "medium", "hard"]


def test_build_state_keeps_a_short_clipped_tail():
    history = []
    for i in range(6):
        history.append(ModelRequest(parts=[UserPromptPart(content=f"q{i} " + "a" * 900)]))
        history.append(ModelResponse(parts=[TextPart(content=f"r{i}")]))
    history.append(ModelResponse(parts=[]))  # textless: skipped
    state = tutor_router.build_state("latest " + "b" * 9000, history)
    assert state["student_latest_message"].startswith("latest ")
    assert len(state["student_latest_message"]) == tutor_router.MESSAGE_CLIP_CHARS
    tail = state["recent_conversation"]
    # Last 4 messages minus the textless one, oldest first.
    assert [t["speaker"] for t in tail] == ["tutor", "student", "tutor"]
    assert tail[1]["text"].startswith("q5 ")
    assert len(tail[1]["text"]) == tutor_router.HISTORY_CLIP_CHARS


# ── Scheduling ────────────────────────────────────────────────────────────


def test_off_decides_nothing_and_emits_nothing(sink):
    """The flag's off default: the task reads the flag and ends — no
    decision, no event."""
    async def run():
        task = _observe()
        assert task is not None
        return await task

    assert asyncio.run(run()) is None
    assert _decision_events(sink) == []


def test_scheduling_never_raises_even_without_a_loop(monkeypatch):
    _flash_lite(monkeypatch)
    # No running loop here: create_task can't be reached; must not raise.
    assert _observe() is None


def test_the_flag_is_read_off_the_event_loop(monkeypatch):
    """#672 review: router_backends reads the flag store (a blocking httpx
    PostgREST call on a cache miss — every call on the E2E stack, TTL 0).
    It must run in a worker thread, never on the loop's thread."""
    import threading

    seen: dict = {}

    def router_backends(user_id):
        seen["thread"] = threading.get_ident()
        return decisions.OFF, decisions.OFF

    monkeypatch.setattr(decisions, "router_backends", router_backends)

    async def run():
        seen["loop"] = threading.get_ident()
        return await _observe()

    assert asyncio.run(run()) is None
    assert seen["thread"] != seen["loop"]


def test_observe_does_no_flag_io_before_returning(monkeypatch):
    """On a cold cache observe_tutor_turn only schedules: the flag read
    happens later, inside the task."""
    calls: list = []
    monkeypatch.setattr(decisions, "router_backends",
                        lambda user_id: calls.append(user_id) or (decisions.OFF, decisions.OFF))

    async def run():
        task = _observe()
        assert calls == [], "no flag read before the task runs"
        assert await task is None, "the flag read off: nothing decided"
        return calls

    assert asyncio.run(run()) == ["u1"]


def test_an_unreadable_flag_store_skips_the_turn_without_a_row(monkeypatch, sink, caplog):
    """#672 final review: no decision.made during a blip (it would cover
    students the router never routes); a WARNING instead."""
    import httpx

    def down(**k):
        raise httpx.ConnectError("db down")

    monkeypatch.setattr(feature_flags, "read_config", down)

    async def run():
        return await _observe()

    with caplog.at_level("WARNING", logger="sapling.tutor_router"):
        assert asyncio.run(run()) is None
    assert _decision_events(sink) == []
    assert any("unreadable" in r.getMessage() for r in caplog.records)


def test_any_cold_read_failure_ends_the_task_cleanly(monkeypatch, sink, caplog):
    """#672 final review: an unexpected error in the cold read (e.g. the
    executor already shut down at lifespan teardown) must not escape the
    fire-and-forget task as "Task exception was never retrieved"."""
    def boom(user_id):
        raise RuntimeError("cannot schedule new futures after shutdown")

    monkeypatch.setattr(decisions, "router_backends", boom)

    async def run():
        task = _observe()
        result = await task
        return task, result

    with caplog.at_level("WARNING", logger="sapling.tutor_router"):
        task, result = asyncio.run(run())
    assert result is None and task.exception() is None
    assert any("RuntimeError" in r.getMessage() for r in caplog.records)
    assert _decision_events(sink) == []


def test_a_warm_off_flag_schedules_nothing(monkeypatch):
    """With the flag cache warm and the flag off, observe_tutor_turn answers
    inline: no state, no task, no thread hop."""

    async def run():
        feature_flags.explain("decision_router", "u1")  # warms the snapshot
        with patch("services.tutor_router.build_state") as build, \
             patch("asyncio.to_thread") as hop:
            assert _observe() is None
        return build.called, hop.called

    assert asyncio.run(run()) == (False, False)


def test_routed_turn_is_fire_and_forget_and_emits_one_event(monkeypatch, sink):
    _flash_lite(monkeypatch)
    answers = [dict(a, value=v) for a, v in zip(
        DISRUPTIVE, ["yes", "no", "medium", "no", "no"], strict=True)]

    async def run():
        task = _observe()
        assert task is not None
        assert not task.done(), "observe_tutor_turn must return before the decision runs"
        return await task

    with decision_agent.override(model=_model(answers, delay=0.05)):
        result = asyncio.run(run())

    assert result.backend == "flash_lite"
    assert result.value("complexity") == "medium"
    (event,) = _decision_events(sink)
    p = event["payload"]
    assert p["feature"] == "tutor_router"
    assert (p["session_id"], p["mode"]) == ("s1", "socratic")
    assert (p["model_pref_requested"], p["model_tier"], p["tutor_model"]) == (
        None, "fast", "claude-haiku-5-5")
    assert p["history_messages"] == 0
    assert set(p["answers"]) == {q.key for q in tutor_router.QUESTIONS}
    assert event["user_id"] == "u1" and event["request_id"] == "req-9"
    assert "proof" not in json.dumps(event), "the student's text never enters the event"


def test_backstop_timeout_emits_defaults(monkeypatch, sink):
    _flash_lite(monkeypatch)
    monkeypatch.setattr(decisions, "worst_case_s", lambda: -0.95)  # backstop = 50ms

    async def hang(*a, **k):
        await asyncio.sleep(5)

    monkeypatch.setattr(decisions, "decide", hang)

    async def run():
        return await _observe()

    result = asyncio.run(run())
    assert result.fallback_reason == "router_timeout"
    assert result.value("needs_retrieval") is True
    (event,) = _decision_events(sink)
    assert event["payload"]["fallback_reason"] == "router_timeout"
    assert event["payload"]["session_id"] == "s1"


def test_router_error_still_emits_one_decision(monkeypatch, sink, caplog):
    """#672 review: an unexpected failure in the router task left NO event, so
    one-decision-per-persisted-turn silently broke on the error path."""
    _flash_lite(monkeypatch)

    async def broken(*a, **k):
        raise RuntimeError("bug in the seam")

    monkeypatch.setattr(decisions, "decide", broken)

    async def run():
        return await _observe()

    with caplog.at_level("DEBUG", logger="sapling.tutor_router"):
        result = asyncio.run(run())
    assert result.fallback_reason == "router_error"
    (event,) = _decision_events(sink)
    p = event["payload"]
    assert p["fallback_reason"] == "router_error" and p["backend"] == "none"
    assert p["session_id"] == "s1" and event["request_id"] == "req-9"
    loud = [r for r in caplog.records if r.levelno >= 30]
    assert loud and all(r.exc_info is None for r in loud), "WARN, no traceback"


@pytest.mark.parametrize("failure,reason", [("hang", "router_timeout"),
                                            ("raise", "router_error")])
def test_flag_driven_failure_logs_the_backend_it_requested(monkeypatch, sink, failure, reason):
    """A defaults row from the router's own backstop/error path logs the
    backend the turn requested (jev, from the flag), not "off"."""
    monkeypatch.setattr(decisions, "worst_case_s", lambda: -0.95)  # backstop = 50ms

    async def broken(*a, **k):
        if failure == "hang":
            await asyncio.sleep(5)
        raise RuntimeError("bug in the seam")

    monkeypatch.setattr(decisions, "decide", broken)

    async def run():
        return await _observe()

    with patch("services.feature_flags.explain",
               return_value=feature_flags.Resolution("jev", "default", "")):
        result = asyncio.run(run())
    assert (result.fallback_reason, result.requested) == (reason, "jev")
    (event,) = _decision_events(sink)
    assert event["payload"]["requested"] == "jev"


def test_shutdown_drains_an_inflight_decision(monkeypatch, sink):
    """#672 review: the lifespan closes the Jev client and stops the events
    worker after the router tasks; draining first keeps a turn persisted just
    before shutdown from losing its decision.made row."""
    _flash_lite(monkeypatch)

    async def run():
        with decision_agent.override(model=_model(DISRUPTIVE, delay=0.05)):
            task = _observe()
            assert task is not None and not task.done()
            await tutor_router.drain_inflight()
            return task

    task = asyncio.run(run())
    assert task.done()
    assert len(_decision_events(sink)) == 1


def test_function_mode_routes_with_the_e2e_handler(monkeypatch, sink):
    """The E2E lane's shape: function mode, the flag switched on through its
    env override (scripts/e2e-up.sh), the env-named handlers module — the
    router runs the scripted backend and every key is answered above floor."""
    import sys

    import agents._providers as providers

    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FLAG_DECISION_ROUTER", "jev")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")
    monkeypatch.setattr(providers, "_ENV_HANDLERS_LOADED", False)
    providers.clear_function_handlers()
    sys.modules.pop("agents.function_handlers_e2e", None)
    try:
        async def run():
            return await _observe()

        with decision_agent.override(model=providers.model_for("decision")):
            result = asyncio.run(run())
    finally:
        providers.clear_function_handlers()
        sys.modules.pop("agents.function_handlers_e2e", None)

    assert result.backend == "function"
    assert not any(a.defaulted for a in result.answers.values())
    (event,) = _decision_events(sink)
    assert event["payload"]["backend"] == "function"


# ── Route wiring: observe-only, once per PERSISTED turn ──────────────────


def _table_factory(name):
    mock = MagicMock()
    # The sessions row answers both reads: the turn's offering, and the
    # ownership check (services.tutor_sessions) that it is the caller's.
    mock.select.return_value = (
        [{"offering_id": "off1", "user_id": "user_andres"}] if name == "sessions" else []
    )
    mock.insert.return_value = []
    mock.update.return_value = []
    return mock


def _post_chat(**overrides):
    body = {
        "session_id": "s1", "user_id": "user_andres", "message": "What is recursion?",
        "mode": "socratic", "model_pref": "fast",
    }
    body.update(overrides)
    return client.post("/api/learn/chat", json=body)


def _post_stream(**overrides):
    body = {
        "session_id": "s1", "user_id": "user_andres", "message": "What is recursion?",
        "mode": "socratic", "model_pref": "smart",
    }
    body.update(overrides)
    return client.post("/api/learn/chat/stream", json=body)


class _RouterSpy:
    """Stands in for `observe_tutor_turn` inside the route: records each
    scheduling call without starting a task (a task started on the
    per-request TestClient loop is cancelled when the request's loop closes,
    before it could emit). :meth:`replay` then runs every recorded call
    through the REAL router, so tests count genuine ``decision.made`` events."""

    def __init__(self):
        self.calls: list[dict] = []

    def __call__(self, **kwargs):
        self.calls.append(kwargs)
        return None

    def replay(self, answers=DISRUPTIVE):
        # Replay from a cold flag cache, so the router asks the test's
        # (monkeypatched) `router_backends`: the turn's rate limiter
        # (services/abuse_limits.py) read the flag snapshot during the
        # request, which warmed it with this lane's real (all-off) flags.
        from services.feature_flags import clear_feature_flags_cache

        clear_feature_flags_cache()

        async def run():
            return [await tutor_router.observe_tutor_turn(**kw) for kw in self.calls]

        with decision_agent.override(model=_model(answers)):
            return asyncio.run(run())


@pytest.fixture
def router_on(monkeypatch):
    _flash_lite(monkeypatch)
























def _served_by(output: str, model_name: str):
    """A run result whose response names the model that served it."""
    from tests.agent_run_fakes import FakeRunResult

    return FakeRunResult(output, [ModelResponse(parts=[TextPart(content=output)],
                                                model_name=model_name)])












