"""AI plans (owner decision 2026-12-07): Free / Plus / Pro tiers with a daily
USD limit, a per-student override, per-student spend for the admin, and the
student's own plan in Settings.

Hermetic: the tables are an in-memory PostgREST fake, the spend RPCs and the
gate's status read are scripted. The SQL (resolution order, the UTC day,
the spend series and the privileges) is pinned against real Postgres in
tests/integration/test_ai_plans_db.py; the gate that enforces the limit is
tests/test_llm_budget.py.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from services import ai_plans, llm_budget
from services.ai_plans import plans as plans_mod
from services.ai_plans import spend as spend_mod
from services.ai_plans import tiers as tiers_mod
from services.llm_budget import BudgetStatus
from tests.db_fakes import match_filters

USER = "user_plan_a"
OTHER = "user_plan_b"
RESET = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)


class _Table:
    """The PostgREST verbs the package uses, over one in-memory list."""

    def __init__(self, store: dict, name: str):
        self.rows = store.setdefault(name, [])
        self.key = {"ai_tiers": "slug", "user_ai_plans": "user_id"}.get(name, "id")

    def select(self, columns="*", filters=None, order=None, **_):
        return [dict(r) for r in self.rows if match_filters(r, filters)]

    def select_with_count(self, columns="*", filters=None, order=None, limit=None, offset=0, **_):
        hit = self.select(columns, filters)
        return hit[offset:offset + (limit or len(hit))], len(hit)

    def upsert(self, data, on_conflict="id", **_):
        self.rows[:] = [r for r in self.rows if r.get(on_conflict) != data.get(on_conflict)]
        self.rows.append({**data, "updated_at": "2026-12-07T00:00:00+00:00"})
        return [data]

    def delete(self, filters):
        hit = [r for r in self.rows if match_filters(r, filters)]
        self.rows[:] = [r for r in self.rows if r not in hit]
        return hit


@pytest.fixture
def db(monkeypatch):
    store = {
        "ai_tiers": [
            {"slug": "free", "name": "Free", "daily_usd_limit": "0.2000", "position": 1},
            {"slug": "plus", "name": "Plus", "daily_usd_limit": "0.5000", "position": 2},
            {"slug": "pro", "name": "Pro", "daily_usd_limit": "1.5000", "position": 3},
        ],
        "user_ai_plans": [],
        "users": [{"id": USER, "email": "a@bu.edu"}, {"id": OTHER, "email": "b@bu.edu"}],
    }
    audits: list[dict] = []
    rpcs: dict = {"calls": [], "answers": {}}

    def table(name):
        return _Table(store, name)

    def rpc(name, params, **_):
        rpcs["calls"].append((name, params))
        answer = rpcs["answers"].get(name)
        if isinstance(answer, BaseException):
            raise answer
        return answer

    for mod in (tiers_mod, plans_mod, spend_mod):
        monkeypatch.setattr(mod, "table", table)
    for mod in (tiers_mod, plans_mod):
        monkeypatch.setattr(mod, "log_admin_action", lambda **kw: audits.append(kw))
    monkeypatch.setattr(spend_mod, "rpc", rpc)
    monkeypatch.setattr(spend_mod, "get_display_names", lambda ids: {USER: "Ada"} if USER in ids else {})
    monkeypatch.setattr(spend_mod, "decrypt_if_present", lambda value, **_: value)
    return SimpleNamespace(store=store, audits=audits, rpcs=rpcs)


@pytest.fixture
def status(monkeypatch):
    box = SimpleNamespace(value=BudgetStatus(limit=2.0, used=0.5, source="tier:free", reset_at=RESET))

    def fake(user_id, *, timeout=None):
        if isinstance(box.value, BaseException):
            raise box.value
        return box.value

    monkeypatch.setattr(llm_budget, "read_status", fake)
    return box


@pytest.fixture
def client():
    from main import app

    return TestClient(app)


# ── tiers ────────────────────────────────────────────────────────────────


def test_tiers_list_cheapest_first_with_students_per_tier(db, client):
    db.store["user_ai_plans"] += [
        {"user_id": USER, "tier": "pro", "limit_mode": "tier"},
        {"user_id": OTHER, "tier": "pro", "limit_mode": "unlimited"},
    ]
    r = client.get("/api/admin/llm/tiers")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["flag"] in ("off", "on")
    assert [t["slug"] for t in body["tiers"]] == ["free", "plus", "pro"]
    assert [t["daily_usd_limit"] for t in body["tiers"]] == [0.2, 0.5, 1.5]
    assert [t["students"] for t in body["tiers"]] == [0, 0, 2]
    assert all(t["stored"] for t in body["tiers"])
    assert r.headers["cache-control"] == "private"


def test_a_missing_tier_row_shows_its_seed_and_saving_stores_it(db, client):
    db.store["ai_tiers"][:] = [t for t in db.store["ai_tiers"] if t["slug"] != "free"]
    free = client.get("/api/admin/llm/tiers").json()["tiers"][0]
    assert free == {**free, "stored": False, "name": "Free",
                    "daily_usd_limit": llm_budget.BUILTIN_FREE_USD}
    r = client.put("/api/admin/llm/tiers/free", json={"name": "Free", "daily_usd_limit": 1.5})
    assert r.status_code == 200 and r.json()["tiers"][0]["stored"] is True


def test_setting_a_tier_stores_audits_and_clears_the_gate_cache(db, client):
    llm_budget._remember(USER, BudgetStatus(limit=2.0, used=2.0, source="tier:plus", reset_at=RESET))
    r = client.put("/api/admin/llm/tiers/plus", json={"name": " Plus+ ", "daily_usd_limit": 7.123456})
    assert r.status_code == 200, r.text
    plus = r.json()["tiers"][1]
    assert plus["name"] == "Plus+" and plus["daily_usd_limit"] == 7.1235
    assert db.audits[-1]["action"] == "ai_tier.update"
    assert db.audits[-1]["payload"] == {
        "before": {"name": "Plus", "daily_usd_limit": 0.5},
        "after": {"name": "Plus+", "daily_usd_limit": 7.1235},
    }
    assert llm_budget._cached(USER) == (False, None)
    r = client.put("/api/admin/llm/tiers/pro", json={"name": "Pro", "daily_usd_limit": None})
    assert r.status_code == 200 and r.json()["tiers"][2]["daily_usd_limit"] is None  # unlimited


@pytest.mark.parametrize(("slug", "body", "code"), [
    ("gold", {"name": "Gold", "daily_usd_limit": 1}, 404),
    ("free", {"name": "", "daily_usd_limit": 1}, 422),
    ("free", {"name": "   ", "daily_usd_limit": 1}, 422),
    ("free", {"name": "x" * 41, "daily_usd_limit": 1}, 422),
    ("free", {"name": "Free", "daily_usd_limit": -0.01}, 422),
    ("free", {"name": "Free", "daily_usd_limit": 10_000.01}, 422),
])
def test_tier_validation(db, client, slug, body, code):
    assert client.put(f"/api/admin/llm/tiers/{slug}", json=body).status_code == code
    assert not db.audits


# ── one student's plan ───────────────────────────────────────────────────


def test_setting_a_plan_stores_it_and_the_default_deletes_the_row(db, client):
    llm_budget._remember(USER, BudgetStatus(limit=2.0, used=2.0, source="tier:free", reset_at=RESET))
    r = client.put(f"/api/admin/llm/users/{USER}/plan",
                   json={"tier": "plus", "limit_mode": "custom", "daily_usd_limit": 3.5,
                         "note": "  exam week  "})
    assert r.status_code == 200, r.text
    plan = r.json()["plan"]
    assert plan == {**plan, "tier": "plus", "limit_mode": "custom", "daily_usd_limit": 3.5,
                    "note": "exam week", "stored": True}
    assert llm_budget._cached(USER) == (False, None)
    assert db.audits[-1] == {
        "actor_id": USER, "action": "ai_plan.update", "target_type": "user", "target_id": USER,
        "payload": {"before": {"tier": "free", "limit_mode": "tier", "daily_usd_limit": None},
                    "after": {"tier": "plus", "limit_mode": "custom", "daily_usd_limit": 3.5}},
    }
    # Back to Free with the tier's limit and no note: the row goes.
    r = client.put(f"/api/admin/llm/users/{USER}/plan", json={"tier": "free", "limit_mode": "tier"})
    assert r.status_code == 200
    assert r.json()["plan"] == {**r.json()["plan"], "tier": "free", "stored": False}
    assert db.store["user_ai_plans"] == []


def test_unlimited_and_zero_limits_are_plans_too(db, client):
    r = client.put(f"/api/admin/llm/users/{USER}/plan", json={"tier": "free", "limit_mode": "unlimited"})
    assert r.json()["plan"]["limit_mode"] == "unlimited"
    r = client.put(f"/api/admin/llm/users/{USER}/plan",
                   json={"tier": "pro", "limit_mode": "custom", "daily_usd_limit": 0})
    assert r.json()["plan"]["daily_usd_limit"] == 0.0  # no AI at all


@pytest.mark.parametrize(("body", "code"), [
    ({"tier": "free", "limit_mode": "custom"}, 422),                         # no amount
    ({"tier": "free", "limit_mode": "tier", "daily_usd_limit": 1}, 422),     # amount without custom
    ({"tier": "free", "limit_mode": "unlimited", "daily_usd_limit": 1}, 422),
    ({"tier": "gold", "limit_mode": "tier"}, 422),
    ({"tier": "free", "limit_mode": "weekly"}, 422),
    ({"tier": "free", "limit_mode": "custom", "daily_usd_limit": -1}, 422),
    ({"tier": "free", "limit_mode": "tier", "note": "x" * 501}, 422),
])
def test_plan_validation(db, client, body, code):
    assert client.put(f"/api/admin/llm/users/{USER}/plan", json=body).status_code == code
    assert not db.audits and db.store["user_ai_plans"] == []


def test_a_plan_for_an_unknown_account_is_a_404(db, client):
    r = client.put("/api/admin/llm/users/user_nobody/plan", json={"tier": "pro", "limit_mode": "tier"})
    assert r.status_code == 404 and not db.audits


def test_the_domain_refuses_what_the_route_would(db):
    with pytest.raises(ai_plans.InvalidPlan):
        ai_plans.set_plan(USER, tier="free", limit_mode="custom", daily_usd_limit=float("nan"),
                          note=None, actor="admin")
    with pytest.raises(ai_plans.UnknownTier):
        ai_plans.set_plan(USER, tier="gold", limit_mode="tier", daily_usd_limit=None,
                          note=None, actor="admin")


# ── spend ────────────────────────────────────────────────────────────────


_SPEND = {
    "user_id": USER, "days": 30, "from": "2026-11-08T00:00:00+00:00", "to": "2026-12-08T00:00:00+00:00",
    "series": [{"date": "2026-12-07", "usd": 0.5, "tokens": 9000, "calls": 3}],
    "by_feature": [{"key": "chat_tutor", "usd": 0.5, "tokens": 9000, "calls": 3}],
    "by_model": [{"key": "claude-sonnet-5-5", "usd": 0.5, "tokens": 9000, "calls": 3}],
    "totals": {"usd": 0.5, "tokens": 9000, "calls": 3},
    "month_usd": 0.5, "all_time_usd": 4.25, "all_time_calls": 40,
    "first_call_at": "2026-10-01T00:00:00+00:00",
}


def test_user_detail_is_plan_status_and_spend(db, status, client):
    db.store["user_ai_plans"].append({"user_id": USER, "tier": "plus", "limit_mode": "tier",
                                      "daily_usd_limit": None})
    db.rpcs["answers"]["llm_user_spend"] = _SPEND
    status.value = BudgetStatus(limit=5.0, used=5.25, source="tier:plus", reset_at=RESET,
                                tier="plus", tier_name="Plus")
    r = client.get(f"/api/admin/llm/users/{USER}?days=30")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["user"] == {"id": USER, "name": "Ada", "email": "a@bu.edu"}
    assert body["plan"]["tier"] == "plus" and body["plan"]["stored"] is True
    assert body["status"] == {**body["status"], "limit_usd": 5.0, "used_usd": 5.25,
                              "exceeded": True, "tier_name": "Plus", "source": "tier:plus"}
    assert body["spend"] == _SPEND
    assert db.rpcs["calls"] == [("llm_user_spend", {"p_user_id": USER, "p_days": 30})]
    assert isinstance(body["all_features"], bool)


def test_user_detail_without_a_status_still_answers_but_without_spend_is_a_503(db, status, client):
    db.rpcs["answers"]["llm_user_spend"] = [_SPEND]  # a one-element list is tolerated
    status.value = RuntimeError("status down")
    r = client.get(f"/api/admin/llm/users/{USER}")
    assert r.status_code == 200 and r.json()["status"] is None
    db.rpcs["answers"]["llm_user_spend"] = RuntimeError("db down")
    assert client.get(f"/api/admin/llm/users/{USER}").status_code == 503
    assert client.get("/api/admin/llm/users/user_nobody").status_code == 404
    assert client.get(f"/api/admin/llm/users/{USER}?days=91").status_code == 422


def test_top_spenders_carry_names_plans_and_limits(db, client):
    db.rpcs["answers"]["llm_top_spenders"] = {
        "days": 1, "from": "2026-12-07T00:00:00+00:00",
        "users": [
            {"user_id": USER, "usd": "1.900000", "tokens": 50000, "calls": 12, "tier": "free",
             "tier_name": "Free", "limit_mode": "tier", "limit_usd": "2.0000", "source": "tier:free"},
            {"user_id": OTHER, "usd": 0.1, "tokens": 900, "calls": 1, "tier": "pro",
             "tier_name": "Pro", "limit_mode": "unlimited", "limit_usd": None, "source": "user"},
        ],
    }
    r = client.get("/api/admin/llm/spend/top?days=1&limit=10")
    assert r.status_code == 200, r.text
    body = r.json()
    assert db.rpcs["calls"] == [("llm_top_spenders", {"p_days": 1, "p_limit": 10})]
    first, second = body["users"]
    assert first == {"user_id": USER, "name": "Ada", "email": "a@bu.edu", "tier": "free",
                     "tier_name": "Free", "limit_mode": "tier", "limit_usd": 2.0,
                     "source": "tier:free", "usd": 1.9, "tokens": 50000, "calls": 12}
    assert second["name"] is None and second["email"] == "b@bu.edu" and second["limit_usd"] is None
    db.rpcs["answers"]["llm_top_spenders"] = RuntimeError("db down")
    assert client.get("/api/admin/llm/spend/top").status_code == 503
    assert client.get("/api/admin/llm/spend/top?days=31").status_code == 422


def test_the_admin_routes_are_admin_only(monkeypatch, client):
    import routes.admin_llm as admin_llm

    def deny(request):
        raise HTTPException(status_code=403, detail="Admin access required")

    monkeypatch.setattr(admin_llm, "require_admin", deny)
    monkeypatch.setattr(admin_llm, "require_admin_recent", deny)
    assert client.get("/api/admin/llm/tiers").status_code == 403
    assert client.get("/api/admin/llm/spend/top").status_code == 403
    assert client.get(f"/api/admin/llm/users/{USER}").status_code == 403
    assert client.get("/api/admin/llm/drill").status_code == 403
    assert client.put("/api/admin/llm/tiers/free", json={"name": "F", "daily_usd_limit": 1}).status_code == 403
    assert client.put(f"/api/admin/llm/users/{USER}/plan",
                      json={"tier": "pro", "limit_mode": "tier"}).status_code == 403


# ── the student's own plan ───────────────────────────────────────────────


@pytest.mark.parametrize(("limit", "used", "fraction", "unlimited"), [
    (2.0, 0.5, 0.25, False),
    (2.0, 9.0, 1.0, False),     # over the limit: capped at 100%
    (0.0, 0.0, 1.0, False),     # a $0 limit: no AI work at all
    (None, 40.0, None, True),   # unlimited
])
def test_student_view_is_a_fraction_never_dollars(status, client, limit, used, fraction, unlimited):
    status.value = BudgetStatus(limit=limit, used=used, source="tier:plus", reset_at=RESET,
                                tier="plus", tier_name="Plus", limit_mode="tier")
    r = client.get(f"/api/profile/{USER}/ai-plan")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body == {"tier": "plus", "tier_name": "Plus",
                    "unlimited": unlimited, "custom_limit": False, "used_fraction": fraction,
                    "reset_at": RESET.isoformat()}
    assert not any("usd" in k for k in body)


def test_admin_detail_says_whether_the_limit_covers_every_feature(db, status, client, monkeypatch):
    status.value = BudgetStatus(limit=0.5, used=0.0, source="tier:plus", reset_at=RESET)
    db.rpcs["answers"]["llm_user_spend"] = _SPEND
    monkeypatch.setenv("SAPLING_FLAG_LLM_BUDGET", "on")
    assert client.get(f"/api/admin/llm/users/{USER}").json()["all_features"] is True
    monkeypatch.setenv("SAPLING_FLAG_LLM_BUDGET", "off")
    assert client.get(f"/api/admin/llm/users/{USER}").json()["all_features"] is False


def test_student_view_custom_limit_and_read_failure(status, client):
    status.value = BudgetStatus(limit=1.0, used=0.0, source="user", reset_at=RESET, limit_mode="custom")
    assert client.get(f"/api/profile/{USER}/ai-plan").json()["custom_limit"] is True
    status.value = RuntimeError("down")
    assert client.get(f"/api/profile/{USER}/ai-plan").status_code == 503


def test_student_view_is_self_only(monkeypatch, client):
    import routes.profile as profile_routes

    def deny(user_id, request, **_):
        raise HTTPException(status_code=403, detail="Forbidden")

    monkeypatch.setattr(profile_routes, "require_self", deny)
    assert client.get(f"/api/profile/{OTHER}/ai-plan").status_code == 403


# ── Admin → Users: the tier column ───────────────────────────────────────


def test_admin_users_rows_carry_their_tier(db):
    from services import users_search

    db.store["user_ai_plans"].append({"user_id": OTHER, "tier": "pro", "limit_mode": "custom"})
    next(t for t in db.store["ai_tiers"] if t["slug"] == "pro")["name"] = "Pro+"
    rows = [{"id": USER}, {"id": OTHER}]
    users_search._attach_ai_tiers(rows)
    assert rows == [
        {"id": USER, "ai_tier": "free", "ai_tier_name": "Free", "ai_limit_mode": "tier"},
        {"id": OTHER, "ai_tier": "pro", "ai_tier_name": "Pro+", "ai_limit_mode": "custom"},
    ]


def test_admin_users_still_load_when_the_tier_read_fails(monkeypatch):
    from services import users_search

    def boom(users):
        users[0]["ai_tier"] = "half-written"
        raise RuntimeError("relation user_ai_plans does not exist")

    monkeypatch.setattr(users_search, "attach_tiers", boom)
    rows = [{"id": USER}]
    users_search._attach_ai_tiers(rows)
    assert rows == [{"id": USER}]


# ── constants that mirror the migration ──────────────────────────────────


_SQL = (Path(__file__).resolve().parents[1] / "db" / "migrations"
        / "20261207205241_ai_plans.sql").read_text(encoding="utf-8")


def test_the_builtin_free_limit_matches_the_sql_fallback_and_seed():
    # Free is the learning loop's owner-approved $0.20/day (config.STUDENT_DAILY_BUDGET_USD's
    # default), so plans change no student's caps on the day they ship.
    assert llm_budget.BUILTIN_FREE_USD == 0.20 == tiers_mod.SEED["free"]["daily_usd_limit"]
    assert 'os.getenv("STUDENT_DAILY_BUDGET_USD", "0.20")' in (
        Path(__file__).resolve().parents[1] / "config.py").read_text(encoding="utf-8")
    assert "SELECT 0.2000::numeric, 'tier:free:builtin', 3" in _SQL
    for slug, seed in tiers_mod.SEED.items():
        assert f"('{slug}', '{seed['name']}'," in _SQL.replace("  ", " ")
        assert f"{seed['daily_usd_limit']:.4f}, {seed['position']})" in _SQL


def test_the_python_enums_match_the_sql_checks():
    assert "CHECK (slug IN ('free', 'plus', 'pro'))" in _SQL
    assert ai_plans.TIER_SLUGS == ("free", "plus", "pro")
    assert "CHECK (limit_mode IN ('tier', 'custom', 'unlimited'))" in _SQL
    assert ai_plans.LIMIT_MODES == ("tier", "custom", "unlimited")
