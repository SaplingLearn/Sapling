"""The learning loop's $ caps come from the student's AI plan (owner decision 2026-12-07).

services/ai_budget.py takes the daily $ cap from ``ai_plan_resolve`` (through
services/ai_plans/limits.py) instead of STUDENT_DAILY_BUDGET_USD; the monthly
cap keeps the configured month:day ratio; a plan with no limit has no $ cap;
an unreadable plan falls back to the configured caps. Usage is stubbed at
``ai_budget._usage`` so these tests pin only the cap arithmetic.
"""
from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

import pytest

import config
from services import ai_budget
from services.ai_plans import limits

UID = "user_plan_caps"
NOW = datetime(2026, 12, 7, 15, 0, tzinfo=timezone.utc)


def _usage(day: str = "0", month: str | None = None) -> ai_budget._Usage:
    return ai_budget._Usage(
        month_usd=Decimal(month if month is not None else day),
        day_usd=Decimal(day),
        day_tokens=0,
        day_grades=0,
        minute_rows=0,
        minute_stamps=(),
    )


@pytest.fixture
def world(monkeypatch):
    """``world(limit, usage)``: the plan read answers ``limit`` (a Decimal, None for no limit,
    or an exception to raise) and the usage read answers ``usage``."""
    monkeypatch.setattr(ai_budget, "_utcnow", lambda: NOW)
    monkeypatch.setattr(ai_budget, "_maybe_check_platform", lambda: None)
    monkeypatch.setattr(ai_budget, "_tutor_calls_today", lambda *a: 0)
    monkeypatch.setattr(config, "STUDENT_DAILY_BUDGET_USD", 0.20)
    monkeypatch.setattr(config, "STUDENT_MONTHLY_BUDGET_USD", 2.00)
    monkeypatch.setattr(config, "BUDGET_NOVICE_MULTIPLIER", 2.5)
    monkeypatch.setattr(config, "STUDENT_SOFT_FRACTION", 0.8)
    events: list[dict] = []
    monkeypatch.setattr(ai_budget, "log_event", lambda event_type, **kw: events.append(kw))
    reads: list[str] = []

    def install(limit, usage):
        def read(user_id):
            reads.append(user_id)
            if isinstance(limit, Exception):
                raise limit
            return limit

        monkeypatch.setattr(ai_budget, "daily_limit_usd", read)
        monkeypatch.setattr(ai_budget, "_usage", lambda user_id, fresh=False: usage)
        return events, reads

    return install


def _close(user_id: str = UID) -> ai_budget.BudgetDecision:
    return ai_budget.check(user_id, "close")


def test_a_plus_plan_raises_the_daily_cap_past_the_configured_one(world):
    world(Decimal("0.50"), _usage("0.30"))
    assert _close().level == "normal"  # $0.30 is over the old $0.20, under Plus's $0.50


def test_the_daily_cap_is_the_plan_limit(world):
    world(Decimal("0.50"), _usage("0.50"))
    d = _close()
    assert (d.level, d.scope, d.reset_at) == ("hard", "daily_usd", datetime(2026, 12, 8, tzinfo=timezone.utc))


def test_a_novice_turn_runs_to_the_multiplier_on_the_plan(world):
    world(Decimal("0.50"), _usage("1.20"))
    assert ai_budget.check(UID, "tutor", "novice").level != "hard"  # 2.5 x $0.50 = $1.25
    world(Decimal("0.50"), _usage("1.25"))
    assert ai_budget.check(UID, "tutor", "novice").scope == "daily_usd"


def test_the_soft_level_is_a_fraction_of_the_plan_limit(world):
    world(Decimal("1.00"), _usage("0.80"))
    d = ai_budget.check(UID, "tutor", "develop")
    assert (d.level, d.scope, d.tier_ceiling) == ("soft", "daily_usd", "standard")


def test_the_monthly_cap_is_ten_times_the_plan(world):
    assert ai_budget.PLAN_MONTHLY_MULTIPLIER == 10
    world(Decimal("0.50"), _usage("0", month="4.99"))  # $0.50 x 10 = $5.00
    assert _close().level == "normal"
    world(Decimal("0.50"), _usage("0", month="5.00"))
    assert _close().scope == "monthly_usd"


def test_no_limit_means_no_dollar_cap(world):
    world(None, _usage("40", month="900"))
    assert _close().level == "normal"
    assert ai_budget.check(UID, "tutor", "develop").level == "normal"


def _counts(tokens: int = 0, grades: int = 0, minute_rows: int = 0) -> ai_budget._Usage:
    stamps = tuple(NOW for _ in range(minute_rows))
    return ai_budget._Usage(Decimal("0"), Decimal("0"), tokens, grades, minute_rows, stamps)


def test_no_limit_lifts_the_daily_count_caps(world, monkeypatch):
    # owner decision 2026-12-08: an unlimited account is never paused by tokens, calls or grades
    world(None, _counts(tokens=config.STUDENT_DAILY_TOKENS * 50, grades=config.STUDENT_DAILY_GRADES * 50))
    monkeypatch.setattr(ai_budget, "_tutor_calls_today", lambda *a: config.STUDENT_DAILY_TUTOR_CALLS * 50)
    assert _close().level == "normal"
    assert ai_budget.check(UID, "tutor", "develop").level == "normal"
    assert ai_budget.check(UID, "grader").level == "normal"
    ai_budget.admit_counted_tutor_call(UID, config.STUDENT_DAILY_TUTOR_CALLS * 50)  # admits


def test_no_limit_keeps_the_rate_limit(world):
    world(None, _counts(minute_rows=config.LEARN_RATE_LIMIT_PER_MIN))
    assert ai_budget.check(UID, "tutor", "develop").scope == "rate_limit"


def test_the_count_caps_scale_with_the_plan(world, monkeypatch):
    # Pro's $1.50 is 7.5 Free days: 7.5x the configured tokens, tutor calls and grades
    tokens = config.STUDENT_DAILY_TOKENS
    world(Decimal("1.50"), _counts(tokens=int(tokens * 7.5) - 1))
    assert _close().level == "normal"
    world(Decimal("1.50"), _counts(tokens=int(tokens * 7.5)))
    assert _close().scope == "daily_tokens"
    calls = config.STUDENT_DAILY_TUTOR_CALLS
    monkeypatch.setattr(ai_budget, "_tutor_calls_today", lambda *a: int(calls * 7.5) - 1)
    world(Decimal("1.50"), _counts())
    assert ai_budget.check(UID, "tutor", "develop").level == "normal"
    ai_budget.admit_counted_tutor_call(UID, int(calls * 7.5))  # the last call inside the cap
    with pytest.raises(ai_budget.AIBudgetExceeded):
        ai_budget.admit_counted_tutor_call(UID, int(calls * 7.5) + 1)
    world(Decimal("1.50"), _counts(grades=int(config.STUDENT_DAILY_GRADES * 7.5)))
    assert ai_budget.check(UID, "grader").scope == "daily_grades"


def test_free_and_smaller_plans_keep_the_configured_count_caps(world):
    for limit in (Decimal("0.20"), Decimal("0.05")):
        world(limit, _counts(tokens=config.STUDENT_DAILY_TOKENS))
        assert _close().scope == "daily_tokens"


def test_an_unreadable_plan_keeps_the_configured_count_caps(world):
    world(limits.PlanUnreadable("ReadTimeout"), _counts(tokens=config.STUDENT_DAILY_TOKENS))
    assert _close().scope == "daily_tokens"


def test_the_rate_limit_counts_only_the_students_own_turns(monkeypatch):
    # an upload's pipeline and check-item drafting land many rows a minute under the student;
    # none of them pause the chat
    rows = [{"created_at": NOW.isoformat(), "task": task, "cost_usd": 0, "total_tokens": 10}
            for task in ("ocr_vision", "check_items", "check_items_verify", "classifier",
                         "topic_checklist", "decision", "quiz") * 10]
    usage = ai_budget._summarise(rows, NOW)
    assert usage.minute_rows == 0
    assert usage.day_tokens == 700  # still counted toward the day
    turns = [{"created_at": NOW.isoformat(), "task": t} for t in sorted(ai_budget.RATE_LIMITED_TASKS)]
    assert ai_budget._summarise(turns, NOW).minute_rows == len(ai_budget.RATE_LIMITED_TASKS)


def test_a_zero_limit_means_no_ai_at_all(world):
    events, _ = world(Decimal("0"), _usage("0"))
    d = _close()
    assert (d.level, d.tier_ceiling) == ("hard", "none")
    assert {e["payload"]["scope"] for e in events} == {"daily_usd", "monthly_usd"}  # both caps are $0


def test_an_unreadable_plan_falls_back_to_the_configured_caps(world, caplog):
    world(limits.PlanUnreadable("ReadTimeout"), _usage("0.20"))
    assert _close().scope == "daily_usd"  # the $0.20 from before plans, never "no limit"
    assert "AI plan unreadable" in caplog.text
    world(limits.PlanUnreadable("ReadTimeout"), _usage("0", month="2.00"))
    assert _close().scope == "monthly_usd"


def test_the_capped_event_reports_the_plan_cap(world):
    events, _ = world(Decimal("0.50"), _usage("0.60", month="1.00"))
    _close()
    daily = next(e["payload"] for e in events if e["payload"]["scope"] == "daily_usd")
    assert (daily["cap_usd"], daily["spent_usd"]) == (0.5, 0.6)


def test_one_plan_read_per_request(world, monkeypatch):
    _, reads = world(Decimal("0.50"), _usage("0"))
    monkeypatch.setattr(ai_budget, "current_request_key", lambda: "req-1")
    _close()
    ai_budget.check(UID, "tutor", "develop")
    assert reads == [UID]
    monkeypatch.setattr(ai_budget, "current_request_key", lambda: "req-2")
    _close()
    assert reads == [UID, UID]


def test_a_failed_plan_read_is_cached_for_the_request_too(world, monkeypatch):
    _, reads = world(limits.PlanUnreadable("ConnectError"), _usage("0"))
    monkeypatch.setattr(ai_budget, "current_request_key", lambda: "req-1")
    _close()
    _close()
    assert reads == [UID]


def test_grading_reads_no_plan(world):
    _, reads = world(Decimal("0.50"), _usage("9"))
    assert ai_budget.check(UID, "grader").level == "normal"
    assert reads == []


# ── services/ai_plans/limits.py ─────────────────────────────────────────


@pytest.mark.parametrize(("payload", "expected"), [
    ({"limit_usd": "0.5000", "tier": "plus"}, Decimal("0.5")),
    ({"limit_usd": 0}, Decimal("0")),
    ({"limit_usd": None}, None),
    ([{"limit_usd": "1.5"}], Decimal("1.5")),
    ({"ai_plan_resolve": {"limit_usd": "0.2"}}, Decimal("0.2")),
])
def test_parse_limit_reads_the_plan(payload, expected):
    assert limits.parse_limit(payload) == expected


@pytest.mark.parametrize("payload", [
    [],                          # the hermetic client's empty answer
    None,
    {},                          # no limit_usd key: never "no limit"
    {"limit_usd": "abc"},
    {"limit_usd": "NaN"},
    {"limit_usd": "-1"},
    [{"limit_usd": 1}, {"limit_usd": 2}],
])
def test_parse_limit_refuses_anything_else(payload):
    with pytest.raises(limits.PlanUnreadable):
        limits.parse_limit(payload)


def test_a_failed_rpc_is_unreadable(monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("connection refused")

    monkeypatch.setattr(limits, "rpc", boom)
    with pytest.raises(limits.PlanUnreadable):
        limits.daily_limit_usd(UID)


def test_the_read_is_bounded_and_names_the_student(monkeypatch):
    seen = {}

    def rpc(name, params, *, timeout=None):
        seen.update(name=name, params=params, timeout=timeout)
        return {"limit_usd": "0.5"}

    monkeypatch.setattr(limits, "rpc", rpc)
    assert limits.daily_limit_usd(UID) == Decimal("0.5")
    assert seen == {"name": "ai_plan_resolve", "params": {"p_user_id": UID},
                    "timeout": limits.READ_TIMEOUT_S}


def test_the_checklist_ledger_applies_the_same_monthly_multiplier():
    """20261208030110_checklist_budget_follows_plan.sql caps a checklist refresh at the plan
    too; its monthly cap must be the same multiple as the loop's."""
    from pathlib import Path

    sql = (Path(__file__).resolve().parents[1] / "db" / "migrations"
           / "20261208030110_checklist_budget_follows_plan.sql").read_text(encoding="utf-8")
    assert sql.count(f"cap_monthly := cap_daily * {ai_budget.PLAN_MONTHLY_MULTIPLIER};") == 2
    assert sql.count("cap_daily := (public.ai_plan_resolve(p_user_id)->>'limit_usd')::numeric;") == 2


def test_every_rate_limited_task_is_a_model_slot():
    # a renamed slot would silently stop counting toward the rate limit
    from agents import _providers

    assert ai_budget.RATE_LIMITED_TASKS <= set(_providers._DEFAULTS)
