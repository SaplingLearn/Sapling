"""PKG-14b: spec §11 removals and launch changes that inv_21's grep does not cover."""

import inspect
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient
from tests.split_patches import patch_tutor
from tests.db_fakes import with_async_twins


def test_onboarding_ignores_learning_style():
    from models import OnboardingBody

    # main's onboarding (#886): a year choice and the accepted legal versions
    base = dict(
        user_id="u", first_name="A", last_name="B", year="junior", majors=["x"], course_ids=["c"],
        accepted_terms_version="t", accepted_privacy_version="p",
    )
    body = OnboardingBody(**base)
    assert body.learning_style is None
    # A legacy client that still sends it is accepted and the value ignored.
    assert OnboardingBody(**base, learning_style="visual").learning_style == "visual"
    from routes import onboarding

    assert "learning_style" not in inspect.getsource(onboarding.save_onboarding_profile)




def _route(path: str):
    """The route object on routes.learn's own router (never app.routes — the
    framework's included-router shape differs across fastapi versions)."""
    from routes import learn

    local = path.removeprefix("/api/learn")
    for r in learn.router.routes:
        if getattr(r, "path", None) == local and "POST" in getattr(r, "methods", set()):
            return r
    raise AssertionError(path)


@pytest.mark.parametrize(
    "path",
    [
        "/api/learn/start-session",
        "/api/learn/start-session/stream",
        "/api/learn/chat",
        "/api/learn/chat/stream",
    ],
)
def test_no_delegating_route_reads_the_rate_limit_as_a_dependency(path):
    """A20 on the delegating routes (A93 review): the rate-limit read is never a
    route dependency, which FastAPI would run before the handler's require_self.
    The behaviour (the replay and the 409 before the read) is pinned by the
    request tests below."""
    from services import ai_budget

    route = _route(path)
    deps = [d.call for d in route.dependant.dependencies]
    assert ai_budget.enforce_rate_limit not in deps, path


# ── the /api/learn tutor routes (they always hand off to the loop) ─────────────


@pytest.fixture
def legacy_client():
    """TestClient over the real app with the tutor package's table patched."""
    from main import app

    client = TestClient(app)

    def _table(name):
        m = MagicMock()
        m.select.return_value = [{"user_id": "user_andres", "offering_id": "off1", "mode": "socratic"}] if name == "sessions" else []
        m.update.return_value = []
        m.insert.return_value = []
        return m

    with patch_tutor("table", side_effect=with_async_twins(_table)):
        yield client


@pytest.fixture
def legacy_chat_body():
    return {
        "session_id": "s1",
        "user_id": "user_andres",
        "message": "What is recursion?",
        "mode": "socratic",
        "use_shared_context": True,
    }


def _hard():
    from services import ai_budget

    return ai_budget.BudgetDecision(level="hard", tier_ceiling="none", scope="daily_usd")


#: Every ai_budget entry point a request could read through, and the read
#: under them all (`_usage`: the one llm_usage read; `_tutor_calls_today`).
_AI_BUDGET_READS = (
    "check", "count_tutor_call", "enforce_rate_limit_for", "rate_limited",
    "_rate_limit_decision", "_usage", "_tutor_calls_today",
)


@pytest.fixture
def ai_budget_reads(monkeypatch):
    """Records every ai_budget read a request makes, and makes none."""
    from services import ai_budget

    reads = []
    for name in _AI_BUDGET_READS:
        monkeypatch.setattr(
            ai_budget, name, lambda *a, _name=name, **k: reads.append((_name, a)) or _hard()
        )
    return reads




def _must_not_hand_off(why: str):
    """A loop handler (resolved at route entry) that fails the test if called."""

    async def _handler(body, request):
        pytest.fail(why)

    return _handler


def test_loop_path_replays_a_persisted_turn_before_the_rate_limit(
    monkeypatch, legacy_client, legacy_chat_body, ai_budget_reads,
):
    """B3/B4: a JSON fallback that re-sends a turn the stream already persisted
    gets the stored reply, even at the cap: the replay precedes the rate-limit
    read and the hand-off, so the loop never runs the turn twice."""
    from routes import learn

    replay = {"reply": "saved", "graph_update": {}, "mastery_changes": [], "replayed": True}
    monkeypatch.setattr(learn, "_loop_delegate", lambda name: _must_not_hand_off("the loop ran a replayed turn"))
    with patch_tutor("_persisted_turn", new=AsyncMock(return_value=replay)):
        r = legacy_client.post("/api/learn/chat", json={**legacy_chat_body, "turn_id": "turn-0001"})
        assert r.status_code == 200 and r.json() == replay
        s = legacy_client.post("/api/learn/chat/stream", json={**legacy_chat_body, "turn_id": "turn-0001"})
        assert s.status_code == 200 and '"saved"' in s.text
    assert ai_budget_reads == []


def test_loop_path_answers_the_ended_session_409_before_the_rate_limit(
    monkeypatch, legacy_chat_body, ai_budget_reads,
):
    """B3: a turn on an ended session is the SESSION_ENDED 409, never the loop's
    rate-limit 429 and never a hand-off."""
    from main import app
    from routes import learn

    def _table(name):
        m = MagicMock()
        m.select.return_value = (
            [{"user_id": "user_andres", "ended_at": "2026-11-18T00:00:00Z"}] if name == "sessions" else []
        )
        return m

    monkeypatch.setattr(learn, "_loop_delegate", lambda name: _must_not_hand_off("an ended session was handed off"))
    with patch_tutor("table", side_effect=with_async_twins(_table)):
        client = TestClient(app)
        for path in ("/api/learn/chat", "/api/learn/chat/stream"):
            r = client.post(path, json=legacy_chat_body)
            assert r.status_code == 409, (path, r.text)
    assert ai_budget_reads == []


def test_loop_path_delegates_after_only_the_rate_limit_read(monkeypatch, legacy_client, legacy_chat_body):
    """The /api/learn handler reads the rate limit, then delegates to the loop,
    whose own budget code runs. The handler itself never runs
    `ai_budget.check`."""
    from routes import learn
    from services import ai_budget

    seen = []
    monkeypatch.setattr(ai_budget, "check", lambda *a, **k: seen.append(a) or _hard())

    async def _loop_chat(body, request):
        return {"delegated": True}

    monkeypatch.setattr(learn, "_loop_delegate", lambda name: _loop_chat)
    r = legacy_client.post("/api/learn/chat", json=legacy_chat_body)
    assert r.json() == {"delegated": True}
    assert seen == []
