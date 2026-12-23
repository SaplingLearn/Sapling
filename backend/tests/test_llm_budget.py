"""#119: the per-user daily AI spend budget in USD (`services/llm_budget.py`,
flag `llm_budget`) at the model chokepoint, and how every surface maps its
refusal.

Hermetic: the primary is a pydantic-ai `FunctionModel` wearing the real
`_ResilientModelMixin` (as in test_llm_resilience.py); the status read
(`read_status`, one `llm_spend_status` RPC) is replaced by a recorder; the
session user is set the way RequestIDMiddleware sets it. The SQL itself is
pinned in tests/integration/test_ai_plans_db.py.
"""
from __future__ import annotations

import asyncio
import contextlib
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from pydantic_ai import Agent
from pydantic_ai.messages import ModelRequest, ModelResponse, RetryPromptPart, TextPart, ToolCallPart, ToolReturnPart, UserPromptPart
from pydantic_ai.models.function import FunctionModel

from agents import _resilience
from agents._providers import _ResilientModelMixin
from services import llm_budget, request_context
from services.llm_budget import BudgetStatus, LLMBudgetExceeded
from tests.split_patches import patch_documents

USER = "user_budget"
# Twelve hours from import, not the next UTC midnight: it is read once, and a
# run that crossed midnight saw a reset in the past, which disables the status
# cache and failed the caching tests (CI at 23:55 UTC, 2026-12-10). Still
# under a day, as the Retry-After assertion needs.
RESET = datetime.now(timezone.utc) + timedelta(hours=12)


# ── fixtures / helpers ───────────────────────────────────────────────────


@pytest.fixture(autouse=True)
def _fresh(monkeypatch):
    _resilience.reset_for_tests()
    monkeypatch.setenv("SAPLING_FLAG_LLM_FALLBACK", "off")
    monkeypatch.setenv("SAPLING_FLAG_LLM_BUDGET", "on")
    llm_budget.clear_llm_budget_cache()
    yield
    llm_budget.clear_llm_budget_cache()
    _resilience.reset_for_tests()


@pytest.fixture
def status(monkeypatch):
    """Script `read_status`: set `.value` (a BudgetStatus, or an exception to
    raise); `.calls` counts reads."""
    box = SimpleNamespace(value=BudgetStatus(limit=100.0, used=0.0, source="tier:free", reset_at=RESET),
                          calls=[], timeouts=[])

    def fake(user_id, *, timeout=None):
        box.calls.append(user_id)
        box.timeouts.append(timeout)
        if isinstance(box.value, BaseException):
            raise box.value
        return box.value

    monkeypatch.setattr(llm_budget, "read_status", fake)
    return box


def _over(limit=2.0):
    return BudgetStatus(limit=limit, used=limit, source="tier:free", reset_at=RESET)


@contextlib.contextmanager
def session_user(user_id: str | None = USER):
    """What RequestIDMiddleware + auth_guard leave behind for a request."""
    view = request_context.RequestView({"state": {"user_id": user_id} if user_id else {}})
    token = request_context._REQUEST_CTX.set(view)
    try:
        yield
    finally:
        request_context._REQUEST_CTX.reset(token)


class _ResilientFn(_ResilientModelMixin, FunctionModel):
    def __init__(self, function=None, *, stream_function=None, task="chat_tutor",
                 fallback=True, model_name="claude-sonnet-5-5"):
        super().__init__(function, stream_function=stream_function, model_name=model_name)
        self._init_resilience(provider="anthropic", task=task, allow_fallback=fallback)


def _counting(text="ok"):
    calls = {"n": 0}

    def fn(messages, info):
        calls["n"] += 1
        return ModelResponse(parts=[TextPart(text)])

    return fn, calls


# ── the run-start heuristic ──────────────────────────────────────────────


def test_only_the_first_request_of_a_run_is_a_run_start():
    first = [ModelRequest(parts=[UserPromptPart("hi")])]
    assert llm_budget.starts_run(first)
    assert llm_budget.starts_run([])
    tool_loop = first + [
        ModelResponse(parts=[ToolCallPart("t", {}, tool_call_id="c1")]),
        ModelRequest(parts=[ToolReturnPart("t", "x", tool_call_id="c1")]),
    ]
    assert not llm_budget.starts_run(tool_loop)
    retry = first + [ModelResponse(parts=[TextPart("bad")]),
                     ModelRequest(parts=[RetryPromptPart("fix it")])]
    assert not llm_budget.starts_run(retry)
    # a new turn on top of a history is a new run
    next_turn = tool_loop + [ModelResponse(parts=[TextPart("done")]),
                             ModelRequest(parts=[UserPromptPart("again")])]
    assert llm_budget.starts_run(next_turn)


# ── the gate at the chokepoint ───────────────────────────────────────────


def test_over_budget_refuses_before_the_model_is_called(status):
    status.value = _over()
    fn, calls = _counting()
    with session_user(), pytest.raises(LLMBudgetExceeded) as exc:
        asyncio.run(Agent(_ResilientFn(fn)).run("hi"))
    assert calls["n"] == 0
    err = exc.value
    assert isinstance(err, HTTPException) and err.status_code == 429
    assert "today's limit" in err.detail and "midnight UTC" in err.detail
    assert 0 < int(err.headers["Retry-After"]) <= 86400
    assert err.code == "LLM_BUDGET_EXCEEDED" and err.reset_at == RESET


def test_under_budget_and_unlimited_runs_go_through(status):
    fn, calls = _counting()
    with session_user():
        assert asyncio.run(Agent(_ResilientFn(fn)).run("hi")).output == "ok"
    status.value = BudgetStatus(limit=None, used=10**6, source="user", reset_at=RESET)
    llm_budget.clear_llm_budget_cache()
    with session_user():
        assert asyncio.run(Agent(_ResilientFn(fn)).run("hi")).output == "ok"
    assert calls["n"] == 2 and len(status.calls) == 2


def test_no_session_user_is_never_budgeted(status):
    """The sweeper, the job worker, scripts and evals run with no user."""
    status.value = _over()
    fn, calls = _counting()
    with session_user(None):
        assert asyncio.run(Agent(_ResilientFn(fn)).run("hi")).output == "ok"
    assert asyncio.run(Agent(_ResilientFn(fn)).run("hi")).output == "ok"  # no request at all
    assert status.calls == []


def test_flag_off_reads_nothing(status, monkeypatch):
    monkeypatch.setenv("SAPLING_FLAG_LLM_BUDGET", "off")
    status.value = _over()
    fn, _ = _counting()
    with session_user():
        assert asyncio.run(Agent(_ResilientFn(fn)).run("hi")).output == "ok"
    assert status.calls == []


def test_the_flag_resolves_per_user(status, monkeypatch):
    from services import feature_flags as ff

    monkeypatch.delenv("SAPLING_FLAG_LLM_BUDGET")
    seen = []
    monkeypatch.setattr(ff, "cached_explain", lambda key, uid: seen.append((key, uid)) or
                        ff.Resolution("on", "user"))
    status.value = _over()
    with session_user(), pytest.raises(LLMBudgetExceeded):
        asyncio.run(Agent(_ResilientFn(_counting()[0])).run("hi"))
    assert seen == [("llm_budget", USER)]


def test_a_run_that_started_under_budget_is_never_cut_off(status):
    """Only the run's first request is checked: the tool loop finishes even
    if the budget runs out mid-run (its tools may already have written)."""
    calls = {"n": 0}

    def fn(messages, info):
        calls["n"] += 1
        if calls["n"] == 1:
            status.value = _over()  # spent while the first request ran
            llm_budget.clear_llm_budget_cache()
            return ModelResponse(parts=[ToolCallPart("lookup", {}, tool_call_id="c1")])
        return ModelResponse(parts=[TextPart("answer")])

    agent = Agent(_ResilientFn(fn))

    @agent.tool_plain
    def lookup() -> str:
        return "fact"

    with session_user():
        assert asyncio.run(agent.run("hi")).output == "answer"
        assert calls["n"] == 2
    with session_user(), pytest.raises(LLMBudgetExceeded):  # ...but the NEXT request is
        asyncio.run(agent.run("again"))


def test_fallback_models_and_the_health_probe_are_not_budgeted(status):
    status.value = _over()
    fn, calls = _counting()
    with session_user():
        asyncio.run(Agent(_ResilientFn(fn, fallback=False)).run("hi"))
        asyncio.run(Agent(_ResilientFn(fn, task=None)).run("hi"))
    assert calls["n"] == 2 and status.calls == []


def test_function_mode_never_meets_the_budget(status, monkeypatch):
    from agents import _providers

    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    status.value = _over()
    _providers.register_function_handler(
        "classifier", lambda messages, info: ModelResponse(parts=[TextPart("scripted")])
    )
    try:
        with session_user():
            assert asyncio.run(Agent(_providers.model_for("classifier")).run("hi")).output == "scripted"
    finally:
        _providers.clear_function_handlers()
    assert status.calls == []


# ── fail open + caching ──────────────────────────────────────────────────


def test_an_unreadable_status_fails_open_and_is_remembered_briefly(status):
    status.value = RuntimeError("db down")
    fn, calls = _counting()
    for _ in range(2):  # two requests
        with session_user():
            asyncio.run(Agent(_ResilientFn(fn)).run("hi"))
    assert calls["n"] == 2
    assert len(status.calls) == 1  # the failure is cached (FAILURE_TTL_S), not retried per run


def test_a_slow_status_read_fails_open(status):
    """The read is bounded by the RPC's own per-call timeout (no wait_for
    around the thread, so no thread outlives it); a timeout fails open."""
    import httpx

    status.value = httpx.ReadTimeout("slow")
    fn, calls = _counting()
    with session_user():
        assert asyncio.run(Agent(_ResilientFn(fn)).run("hi")).output == "ok"
    assert status.timeouts == [llm_budget.STATUS_TIMEOUT_S]


def test_status_for_leaves_no_thread_behind(monkeypatch):
    """#838 review: asyncio.wait_for(to_thread(...)) returned on time but
    left the read running; now the timeout lives in the read itself."""
    seen = {}

    def fake_rpc(name, params, *, timeout=None):
        seen["timeout"] = timeout
        return {"limit_usd": 1, "used_usd": 0, "source": "tier:free", "reset_at": RESET.isoformat()}

    from db import connection

    monkeypatch.setattr(connection, "rpc", fake_rpc)
    assert asyncio.run(llm_budget.status_for(USER)).limit == 1
    assert seen["timeout"] == llm_budget.STATUS_TIMEOUT_S <= 2.0


def test_status_is_cached_per_user_until_cleared(status):
    fn, _ = _counting()
    for _ in range(2):  # two requests
        with session_user():
            asyncio.run(Agent(_ResilientFn(fn)).run("hi"))
    assert len(status.calls) == 1
    status.value = _over()
    llm_budget.clear_llm_budget_cache(USER)  # what the admin write does
    with session_user(), pytest.raises(LLMBudgetExceeded):
        asyncio.run(Agent(_ResilientFn(fn)).run("hi"))
    assert len(status.calls) == 2


def test_a_cached_status_never_outlives_the_reset(monkeypatch):
    past = datetime.now(timezone.utc) - timedelta(seconds=1)
    llm_budget._remember(USER, BudgetStatus(limit=1, used=1, source="default", reset_at=past))
    assert llm_budget._cached(USER) == (False, None)


def test_parse_status_reads_the_rpc_payload():
    """`llm_spend_status`: USD amounts (PostgREST may send a NUMERIC as a
    number or a string) and the plan it resolved."""
    s = llm_budget.parse_status({"limit_usd": 2.5, "used_usd": "2.6000001", "source": "user",
                                 "tier": "plus", "tier_name": "Plus", "limit_mode": "custom",
                                 "reset_at": "2026-11-09T00:00:00+00:00"})
    assert s.exceeded and s.limit == 2.5 and s.used == 2.6000001 and s.reset_at.tzinfo is not None
    assert (s.tier, s.tier_name, s.limit_mode) == ("plus", "Plus", "custom")
    bare = llm_budget.parse_status([{"limit_usd": None, "used_usd": 0, "source": "user",
                                     "reset_at": "2026-11-09T00:00:00Z"}])
    assert bare.exceeded is False and bare.limit is None
    assert (bare.tier, bare.tier_name, bare.limit_mode) == ("free", "Free", "tier")
    assert llm_budget.parse_status({"llm_spend_status": {
        "limit_usd": 0, "used_usd": 0, "source": "user", "reset_at": "2026-11-09T00:00:00Z",
    }}).exceeded is True  # a $0 limit: no AI work at all


def test_read_status_calls_the_rpc_as_service(monkeypatch):
    from db import connection, scope

    seen = {}

    def fake_rpc(name, params, *, timeout=None):
        seen.update(name=name, params=params, service=scope.in_service_scope())
        return {"limit_usd": 1, "used_usd": 0, "source": "tier:free", "reset_at": RESET.isoformat()}

    monkeypatch.setattr(connection, "rpc", fake_rpc)
    assert llm_budget.read_status(USER).limit == 1
    assert seen == {"name": "llm_spend_status", "params": {"p_user_id": USER}, "service": True}


def test_the_flag_is_registered_server_only_and_off_first():
    from services.feature_flags import REGISTRY

    fd = REGISTRY["llm_budget"]
    assert fd.variants == ("off", "on") and not fd.client_visible


def test_user_message_wording():
    now = datetime(2026, 11, 8, 18, 30, tzinfo=timezone.utc)
    reset = datetime(2026, 11, 9, tzinfo=timezone.utc)
    assert "in about 6 hours" in llm_budget.user_message(reset, now=now)
    assert "in under an hour" in llm_budget.user_message(reset, now=reset - timedelta(minutes=5))


# ── how each surface answers ─────────────────────────────────────────────


def _exc() -> LLMBudgetExceeded:
    return LLMBudgetExceeded(limit=1000, used=1200, reset_at=RESET)


def test_the_tutor_json_route_passes_the_429_through():
    from services.tutor.turns import _agent_turn_or_http_error

    async def turn():
        raise _exc()

    with pytest.raises(LLMBudgetExceeded):
        asyncio.run(_agent_turn_or_http_error(turn(), what="chat agent"))


def test_the_429_body_carries_code_message_and_reset():
    from starlette.requests import Request

    from main import llm_budget_exceeded_handler

    request = Request({"type": "http", "method": "POST", "path": "/api/learn/chat",
                       "headers": [], "query_string": b"", "state": {"request_id": "rid-1"}})
    resp = asyncio.run(llm_budget_exceeded_handler(request, _exc()))
    import json

    body = json.loads(resp.body)
    assert resp.status_code == 429 and "retry-after" in resp.headers
    assert body["detail"].startswith("You've reached today's limit")
    assert body["error"]["code"] == "LLM_BUDGET_EXCEEDED"
    assert body["error"]["reset_at"] == RESET.isoformat()




def test_quiz_generation_answers_its_daily_limit_code_and_refunds_the_slot(monkeypatch):
    from services.quiz import generation
    from services.quiz.errors import QuizAPIError, QuizErrorCode
    from tests.split_patches import setattr_quiz

    async def refused(**_kw):
        raise _exc()

    refunds = []
    setattr_quiz(monkeypatch, "_quiz_via_agent", refused)
    setattr_quiz(monkeypatch, "_refund_generate_slot", lambda uid, slot: refunds.append((uid, slot)))
    body = SimpleNamespace(user_id=USER, concept_node_id="n1", difficulty="medium",
                           use_shared_context=True, model_pref=None,
                           question_format="multiple_choice", num_questions=5)
    with pytest.raises(QuizAPIError) as exc:
        asyncio.run(generation._generate_or_502(
            body, request_id="rid", course_id="c1", concept_name="limits",
            times_studied=None, count=5, slot=1.5,
        ))
    assert exc.value.status_code == 429
    assert exc.value.code is QuizErrorCode.QUIZ_DAILY_LIMIT_REACHED
    assert "today's limit" in exc.value.detail
    assert refunds == [(USER, 1.5)]


def test_document_upload_sync_answers_429_not_502():
    from tests.test_documents_routes import _doc_text, _make_upload, _mock_validate_user

    with (
        _mock_validate_user(),
        patch_documents("extract_text_from_file", return_value=_doc_text("text")),
        patch_documents("process_document", side_effect=_exc()),
        patch_documents("table") as t,
    ):
        t.return_value.select.return_value = []
        r = _make_upload()
    assert r.status_code == 429
    assert r.json()["error"]["code"] == "LLM_BUDGET_EXCEEDED"
    t.return_value.insert.assert_not_called()


# ── admin API ────────────────────────────────────────────────────────────
# The AI-plan admin (tiers, per-student plans and spend) is pinned in
# tests/test_ai_plans.py.


# ── reraise_budget_refusal: the routes' broad `except` (release doc §11) ─────


def _a_refusal() -> LLMBudgetExceeded:
    return LLMBudgetExceeded(limit=1, used=1,
                             reset_at=datetime.now(timezone.utc) + timedelta(hours=1))


def test_reraise_budget_refusal_is_a_no_op_for_other_errors():
    llm_budget.reraise_budget_refusal(None)
    llm_budget.reraise_budget_refusal(RuntimeError("model exploded"))


@pytest.mark.parametrize("wrap", ["itself", "cause", "context", "group"])
def test_reraise_budget_refusal_finds_the_refusal(wrap):
    refusal = _a_refusal()
    if wrap == "itself":
        exc = refusal
    elif wrap == "group":
        exc = ExceptionGroup("tg", [ValueError("x"), refusal])
    else:
        exc = RuntimeError("wrapper")
        setattr(exc, f"__{wrap}__", refusal)
    with pytest.raises(LLMBudgetExceeded) as raised:
        llm_budget.reraise_budget_refusal(exc)
    assert raised.value is refusal


# ── race safety (sec2 M4) ────────────────────────────────────────────────


def _run_parallel(n: int, fn) -> list[BaseException | object]:
    """n concurrent units of work (n requests), each one agent run."""
    async def one():
        with session_user():
            return await Agent(_ResilientFn(fn)).run("hi")

    async def all_of():
        return await asyncio.gather(*(one() for _ in range(n)), return_exceptions=True)

    return asyncio.run(all_of())


def test_parallel_first_requests_cannot_all_pass_on_one_cached_status(status):
    # Three runs' worth of budget left; twenty requests at once.
    status.value = BudgetStatus(limit=3 * llm_budget.RESERVE_USD_PER_RUN, used=0,
                                source="default", reset_at=RESET)
    fn, calls = _counting()
    results = _run_parallel(20, fn)
    refused = [r for r in results if isinstance(r, LLMBudgetExceeded)]
    assert calls["n"] == 3
    assert len(refused) == 17
    assert len(status.calls) <= 20  # reads may overlap; admission is what is serialized


def test_reservations_age_out_once_a_later_read_covers_them(status, monkeypatch):
    status.value = BudgetStatus(limit=llm_budget.RESERVE_USD_PER_RUN, used=0,
                                source="default", reset_at=RESET)
    fn, calls = _counting()
    clock = {"t": 1_000_000.0}
    monkeypatch.setattr(llm_budget.time, "time", lambda: clock["t"])
    with session_user():
        asyncio.run(Agent(_ResilientFn(fn)).run("hi"))
    with session_user(), pytest.raises(LLMBudgetExceeded):  # the reservation counts
        asyncio.run(Agent(_ResilientFn(fn)).run("hi"))
    # Past the land lag a fresh read is trusted to hold that run's usage.
    clock["t"] += llm_budget.LAND_LAG_S + llm_budget.STATUS_TTL_S + 1
    with session_user():
        asyncio.run(Agent(_ResilientFn(fn)).run("hi"))
    assert calls["n"] == 2


def test_a_failed_read_falls_back_to_the_last_good_status(status, monkeypatch):
    status.value = _over()
    fn, calls = _counting()
    with session_user(), pytest.raises(LLMBudgetExceeded):
        asyncio.run(Agent(_ResilientFn(fn)).run("hi"))
    # The cache expires and the next read fails: the student was over
    # budget a moment ago, so they still are; no fail-open.
    with llm_budget._cache_lock:
        llm_budget._cache.clear()
    status.value = RuntimeError("db down")
    with session_user(), pytest.raises(LLMBudgetExceeded):
        asyncio.run(Agent(_ResilientFn(fn)).run("hi"))
    assert calls["n"] == 0


def test_the_status_cache_is_short():
    assert llm_budget.STATUS_TTL_S <= 10.0
    assert llm_budget.FAILURE_TTL_S <= 10.0


def test_settled_runs_are_not_counted_twice_once_their_usage_has_landed(monkeypatch):
    """Review fix: eight quick turns whose usage is already in `used` must
    not also be charged a reservation each (the old 120 s horizon
    counted every recent run twice and refused students under budget)."""
    clock = {"t": 1_000_000.0}
    monkeypatch.setattr(llm_budget.time, "time", lambda: clock["t"])
    per_run = llm_budget.RESERVE_USD_PER_RUN / 4
    limit = 4 * llm_budget.RESERVE_USD_PER_RUN
    for turn in range(8):
        status = BudgetStatus(limit=limit, used=turn * per_run, source="default",
                              reset_at=RESET, read_at=clock["t"])
        assert llm_budget._admit("u1", status) is None, f"turn {turn} refused"
        clock["t"] += 5
        llm_budget.note_usage_recorded("u1")  # the run's usage row is queued
        clock["t"] += llm_budget.SETTLE_LAG_S + 1  # ...and has landed by the next read
    with llm_budget._cache_lock:
        assert all(r[1] is not None for r in llm_budget._reservations["u1"])
    status = BudgetStatus(limit=limit, used=8 * per_run, source="default",
                          reset_at=RESET, read_at=clock["t"])
    assert llm_budget._admit("u1", status) is None


def test_an_in_flight_or_just_settled_run_still_counts(monkeypatch):
    clock = {"t": 1_000_000.0}
    monkeypatch.setattr(llm_budget.time, "time", lambda: clock["t"])
    limit = 2 * llm_budget.RESERVE_USD_PER_RUN
    status = BudgetStatus(limit=limit, used=0, source="default", reset_at=RESET, read_at=clock["t"])
    assert llm_budget._admit("u1", status) is None  # run 1, in flight
    assert llm_budget._admit("u1", status) is None  # run 2, in flight
    assert llm_budget._admit("u1", status) is not None  # both still count
    llm_budget.note_usage_recorded("u1")
    clock["t"] += 1
    # Run 1 settled a moment ago: a read from before it landed still counts it.
    assert llm_budget._admit("u1", status) is not None
