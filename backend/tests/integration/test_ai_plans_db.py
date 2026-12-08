"""AI plans (20261207205241_ai_plans.sql) against real Postgres.

The hermetic suites pin what the backend does with these answers
(tests/test_ai_plans.py, tests/test_llm_budget.py); this pins the SQL itself:
the one resolution rule (override -> tier -> Free -> built-in), the UTC day
of `llm_spend_status`, the zero-filled series and groupings of
`llm_user_spend`, the ordering of `llm_top_spenders`, the CHECKs, and the
service-only privileges. Raw SQL over `db_conn` only.
"""
from pathlib import Path

import psycopg
import pytest

pytestmark = pytest.mark.integration

_MIGRATION = (Path(__file__).resolve().parents[2] / "db" / "migrations"
              / "20261207205241_ai_plans.sql")
FUNCTIONS = (
    "public.ai_plan_resolve(text)",
    "public.llm_spend_status(text)",
    "public.llm_user_spend(text, integer)",
    "public.llm_top_spenders(integer, integer)",
)
TABLES = ("public.ai_tiers", "public.user_ai_plans")
U = "aip-user-a"
V = "aip-user-b"


@pytest.fixture
def world(db_conn):
    for uid in (U, V):
        db_conn.execute(
            "INSERT INTO users (id, email) VALUES (%s, %s) ON CONFLICT DO NOTHING",
            (uid, f"{uid}@example.com"),
        )
    db_conn.execute("DELETE FROM public.user_ai_plans WHERE user_id LIKE 'aip-%'")
    saved = db_conn.execute("SELECT * FROM public.ai_tiers").fetchall()
    yield db_conn
    db_conn.execute("DELETE FROM public.user_ai_plans WHERE user_id LIKE 'aip-%'")
    db_conn.execute("DELETE FROM public.llm_usage WHERE user_id LIKE 'aip-%'")
    for row in saved:  # restore an admin-edited tier the test changed
        db_conn.execute(
            "INSERT INTO public.ai_tiers (slug, name, daily_usd_limit, position) VALUES (%s, %s, %s, %s) "
            "ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, "
            "daily_usd_limit = EXCLUDED.daily_usd_limit, position = EXCLUDED.position",
            (row["slug"], row["name"], row["daily_usd_limit"], row["position"]),
        )


def _status(conn, user=U) -> dict:
    return conn.execute("SELECT public.llm_spend_status(%s) AS s", (user,)).fetchone()["s"]


def _plan(conn, tier="free", mode="tier", limit=None, user=U):
    conn.execute(
        "INSERT INTO public.user_ai_plans (user_id, tier, limit_mode, daily_usd_limit) "
        "VALUES (%s, %s, %s, %s) ON CONFLICT (user_id) DO UPDATE SET tier = EXCLUDED.tier, "
        "limit_mode = EXCLUDED.limit_mode, daily_usd_limit = EXCLUDED.daily_usd_limit",
        (user, tier, mode, limit),
    )


def _usage(conn, cost, *, ago="0 seconds", user=U, tokens=100, feature="chat_tutor",
           model="claude-sonnet-5-5"):
    conn.execute(
        "INSERT INTO public.llm_usage (user_id, feature, model, total_tokens, cost_usd, created_at) "
        "VALUES (%s, %s, %s, %s, %s, now() - %s::interval)",
        (user, feature, model, tokens, cost, ago),
    )


def _num(v) -> float | None:
    return None if v is None else float(v)


# ── resolution ──────────────────────────────────────────────────────────────


def test_the_seeded_tiers(world):
    rows = world.execute("SELECT slug, name, position FROM public.ai_tiers ORDER BY position").fetchall()
    assert [(r["slug"], r["name"]) for r in rows] == [("free", "Free"), ("plus", "Plus"), ("pro", "Pro")]



def test_no_plan_is_free_at_the_tier_limit(world):
    world.execute("UPDATE public.ai_tiers SET daily_usd_limit = 2.5 WHERE slug = 'free'")
    s = _status(world)
    assert (s["tier"], s["tier_name"], s["limit_mode"], s["source"]) == ("free", "Free", "tier", "tier:free")
    assert _num(s["limit_usd"]) == 2.5 and _num(s["used_usd"]) == 0


def test_a_missing_free_row_is_the_builtin_limit_never_unlimited(world):
    world.execute("DELETE FROM public.ai_tiers WHERE slug = 'free'")
    s = _status(world)
    assert (_num(s["limit_usd"]), s["source"], s["tier"]) == (0.2, "tier:free:builtin", "free")


def test_resolution_order_override_then_tier(world):
    world.execute("UPDATE public.ai_tiers SET daily_usd_limit = 9 WHERE slug = 'pro'")
    _plan(world, "pro", "tier")
    s = _status(world)
    assert (s["tier"], s["source"], _num(s["limit_usd"])) == ("pro", "tier:pro", 9.0)

    _plan(world, "pro", "custom", 0.75)
    s = _status(world)
    assert (s["source"], s["limit_mode"], _num(s["limit_usd"])) == ("user", "custom", 0.75)

    _plan(world, "free", "unlimited")
    s = _status(world)
    assert (s["source"], s["limit_usd"], s["tier"]) == ("user", None, "free")

    world.execute("UPDATE public.ai_tiers SET daily_usd_limit = NULL WHERE slug = 'plus'")
    _plan(world, "plus", "tier")
    assert _status(world)["limit_usd"] is None  # an unlimited tier


def test_a_zero_limit_is_kept_as_zero(world):
    _plan(world, "free", "custom", 0)
    assert _num(_status(world)["limit_usd"]) == 0.0


# ── today's spend ───────────────────────────────────────────────────────────


def test_used_is_this_utc_day_for_this_user_only(world):
    _usage(world, 0.25)
    _usage(world, "0.0000001")
    _usage(world, None)                     # an unpriced call adds nothing
    _usage(world, 5, ago="2 days")          # an earlier day never counts
    _usage(world, 7, user=V)
    s = _status(world)
    assert _num(s["used_usd"]) == pytest.approx(0.2500001)
    assert s["calls"] == 3
    window = world.execute(
        "SELECT date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS d"
    ).fetchone()["d"]
    got = world.execute(
        "SELECT %s::timestamptz AS ws, %s::timestamptz AS ra", (s["window_start"], s["reset_at"]),
    ).fetchone()
    assert got["ws"] == window and (got["ra"] - got["ws"]).total_seconds() == 86400


# ── one student's spend ─────────────────────────────────────────────────────


def test_user_spend_series_groups_and_totals(world):
    _usage(world, 0.5, tokens=1000)
    _usage(world, 0.25, tokens=500, feature="quiz", model="claude-haiku-5-5")
    _usage(world, 1, ago="3 days", tokens=2000)
    _usage(world, 4, ago="40 days", tokens=8000)   # outside a 30-day window
    _usage(world, 9, user=V)
    sp = world.execute("SELECT public.llm_user_spend(%s, 30) AS s", (U,)).fetchone()["s"]
    assert sp["days"] == 30 and len(sp["series"]) == 30
    assert [d["date"] for d in sp["series"]] == sorted(d["date"] for d in sp["series"])
    today = sp["series"][-1]
    assert (_num(today["usd"]), today["tokens"], today["calls"]) == (0.75, 1500, 2)
    assert sum(d["calls"] for d in sp["series"]) == 3
    assert (_num(sp["totals"]["usd"]), sp["totals"]["tokens"], sp["totals"]["calls"]) == (1.75, 3500, 3)
    assert [(f["key"], _num(f["usd"])) for f in sp["by_feature"]] == [("chat_tutor", 1.5), ("quiz", 0.25)]
    assert [m["key"] for m in sp["by_model"]] == ["claude-sonnet-5-5", "claude-haiku-5-5"]
    assert _num(sp["all_time_usd"]) == 5.75 and sp["all_time_calls"] == 4


def test_user_spend_bounds_the_window_and_answers_an_empty_student(world):
    sp = world.execute("SELECT public.llm_user_spend(%s, 0) AS s", (U,)).fetchone()["s"]
    assert sp["days"] == 1 and len(sp["series"]) == 1
    assert sp["by_feature"] == [] and sp["by_model"] == []
    assert _num(sp["totals"]["usd"]) == 0 and sp["first_call_at"] is None
    assert world.execute("SELECT public.llm_user_spend(%s, 500) AS s", (U,)).fetchone()["s"]["days"] == 90


# ── top spenders ────────────────────────────────────────────────────────────


def test_top_spenders_order_window_and_plan(world):
    _plan(world, "plus", "custom", 3, user=V)
    _usage(world, 0.5)
    _usage(world, 2, user=V)
    _usage(world, 50, user=V, ago="2 days")  # outside "today"
    top = world.execute("SELECT public.llm_top_spenders(1, 200) AS s").fetchone()["s"]
    ours = [u for u in top["users"] if u["user_id"].startswith("aip-")]
    assert [u["user_id"] for u in ours] == [V, U]
    v = ours[0]
    assert (_num(v["usd"]), v["tier"], v["limit_mode"], _num(v["limit_usd"]), v["source"]) == (
        2.0, "plus", "custom", 3.0, "user")
    week = world.execute("SELECT public.llm_top_spenders(7, 200) AS s").fetchone()["s"]
    assert _num(next(u for u in week["users"] if u["user_id"] == V)["usd"]) == 52.0


# ── constraints, privileges, idempotency ────────────────────────────────────


@pytest.mark.parametrize(("tier", "mode", "limit"), [
    ("gold", "tier", None),        # no such tier (FK)
    ("free", "weekly", None),      # no such mode
    ("free", "custom", None),      # custom needs an amount
    ("free", "tier", 1),           # an amount needs custom
    ("free", "unlimited", 1),
    ("free", "custom", -1),
])
def test_plans_are_constrained(world, tier, mode, limit):
    with pytest.raises((psycopg.errors.CheckViolation, psycopg.errors.ForeignKeyViolation)):
        with world.transaction():
            _plan(world, tier, mode, limit)


def test_tiers_are_constrained(world):
    for sql in (
        "INSERT INTO public.ai_tiers (slug, name) VALUES ('gold', 'Gold')",
        "UPDATE public.ai_tiers SET name = '  ' WHERE slug = 'free'",
        "UPDATE public.ai_tiers SET daily_usd_limit = -1 WHERE slug = 'free'",
    ):
        with pytest.raises(psycopg.errors.CheckViolation):
            with world.transaction():
                world.execute(sql)


def test_a_plan_goes_with_its_account(world):
    world.execute("INSERT INTO users (id, email) VALUES ('aip-gone', 'g@example.com')")
    _plan(world, "pro", "tier", user="aip-gone")
    world.execute("DELETE FROM users WHERE id = 'aip-gone'")
    assert not world.execute("SELECT 1 FROM public.user_ai_plans WHERE user_id = 'aip-gone'").fetchall()


def test_the_new_tables_and_functions_are_service_only(db_conn):
    roles = [r["rolname"] for r in db_conn.execute(
        "SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')"
    ).fetchall()]
    if set(roles) != {"anon", "authenticated", "service_role"}:
        pytest.skip("needs the Supabase roles")
    for t in TABLES:
        assert db_conn.execute(
            "SELECT relrowsecurity FROM pg_class WHERE oid = %s::regclass", (t,)
        ).fetchone()["relrowsecurity"], t
        for role in ("anon", "authenticated"):
            for priv in ("SELECT", "INSERT", "UPDATE", "DELETE"):
                assert not db_conn.execute(
                    "SELECT has_table_privilege(%s, %s, %s) AS ok", (role, t, priv)
                ).fetchone()["ok"], f"{role} holds {priv} on {t}"
    for fn in FUNCTIONS:
        for role in ("anon", "authenticated"):
            assert not db_conn.execute(
                "SELECT has_function_privilege(%s, %s, 'EXECUTE') AS ok", (role, fn)
            ).fetchone()["ok"], f"{role} can execute {fn}"
        assert db_conn.execute(
            "SELECT has_function_privilege('service_role', %s, 'EXECUTE') AS ok", (fn,)
        ).fetchone()["ok"], f"service_role cannot execute {fn}"


def test_the_migration_is_safe_to_apply_again_and_keeps_edits(world):
    world.execute("UPDATE public.ai_tiers SET daily_usd_limit = 1.23 WHERE slug = 'free'")
    _plan(world, "pro", "unlimited")
    with world.transaction() as tx:
        world.execute(_MIGRATION.read_text(encoding="utf-8"))
        assert _num(_status(world)["limit_usd"]) is None  # the plan survived
        tier = world.execute("SELECT daily_usd_limit FROM public.ai_tiers WHERE slug = 'free'").fetchone()
        assert _num(tier["daily_usd_limit"]) == 1.23   # the seed never overwrites an admin's value
        raise psycopg.Rollback(tx)
