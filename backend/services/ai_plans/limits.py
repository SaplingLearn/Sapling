"""The student's daily AI limit, as ``services/ai_budget.py`` caps it.

One number per student (owner decision 2026-12-07): the plan's daily limit is
the learning loop's daily $ cap too, and the monthly cap is
PLAN_MONTHLY_MULTIPLIER times it. The
limit comes from ``ai_plan_resolve`` (20261207205241_ai_plans.sql), the same
resolution rule the `llm_budget` gate and the admin screens read.
"""
from __future__ import annotations

from decimal import Decimal, InvalidOperation
from typing import Any

from db.connection import rpc
from db.scope import runs_as_service

#: Bounds the plan read inside a model call's budget check.
READ_TIMEOUT_S = 2.0
#: A plan's monthly $ cap is this many times its daily limit (owner decision
#: 2026-12-07: "10x daily, today's ratio" of $2.00 / $0.20). The topic
#: checklist's ledger applies the same number in SQL
#: (20261208030110_checklist_budget_follows_plan.sql).
PLAN_MONTHLY_MULTIPLIER = 10


class PlanUnreadable(Exception):
    """``ai_plan_resolve`` failed or answered something other than a plan."""


def parse_limit(payload: Any) -> Decimal | None:
    """``limit_usd`` from an ``ai_plan_resolve`` answer: a Decimal, or None
    for "no limit". PostgREST returns a scalar function's value bare; a
    one-element list or a ``{"ai_plan_resolve": …}`` wrapper is tolerated.
    Anything else raises PlanUnreadable, never reads as "no limit"."""
    if isinstance(payload, list):
        payload = payload[0] if len(payload) == 1 else None
    if isinstance(payload, dict) and "ai_plan_resolve" in payload:
        payload = payload["ai_plan_resolve"]
    if not isinstance(payload, dict) or "limit_usd" not in payload:
        raise PlanUnreadable("unexpected ai_plan_resolve answer")
    raw = payload["limit_usd"]
    if raw is None:
        return None
    try:
        value = Decimal(str(raw))
    except (InvalidOperation, ValueError) as exc:
        raise PlanUnreadable("limit_usd is not a number") from exc
    if not value.is_finite() or value < 0:
        raise PlanUnreadable("limit_usd is out of range")
    return value


@runs_as_service  # #115: ai_tiers / user_ai_plans are service-only (bucket E)
def daily_limit_usd(user_id: str) -> Decimal | None:
    """The student's daily $ limit (None = no limit). Raises on any failure:
    the caller decides what an unreadable plan means."""
    try:
        payload = rpc("ai_plan_resolve", {"p_user_id": user_id}, timeout=READ_TIMEOUT_S)
    except Exception as exc:  # noqa: BLE001 — re-raised as the one failure type
        raise PlanUnreadable(type(exc).__name__) from exc
    return parse_limit(payload)
