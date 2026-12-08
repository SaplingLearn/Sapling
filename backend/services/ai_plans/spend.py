"""Per-student AI spend for the admin: one student's detail, and today's (or
the last few days') top spenders. Every number comes from `llm_usage` through
the SQL functions of 20261207205241_ai_plans.sql (`llm_user_spend`,
`llm_top_spenders`, `llm_spend_status`), so the gate, this page and the
student's Settings card read one definition of "spent today".
"""
from __future__ import annotations

import logging
from typing import Any

from db.connection import rpc, table
from services import feature_flags, llm_budget
from services.ai_plans.errors import SpendUnavailable, UnknownUser
from services.ai_plans.plans import _chunks, read_plan, user_exists
from services.ai_plans.tiers import usd
from services.encryption import bind, decrypt_if_present
from services.profiles import get_display_names

logger = logging.getLogger("sapling.ai_plans")

MAX_DETAIL_DAYS = 90
MAX_TOP_DAYS = 30
MAX_TOP_USERS = 200


def _scalar(payload: Any) -> dict:
    """A scalar jsonb function's value (PostgREST returns it bare; tolerate a
    one-element list too)."""
    if isinstance(payload, list):
        payload = payload[0] if payload else None
    if not isinstance(payload, dict):
        raise ValueError(f"unexpected payload: {type(payload).__name__}")
    return payload


def _unavailable(name: str, exc: Exception) -> SpendUnavailable:
    logger.warning("%s unavailable: %s", name, type(exc).__name__)
    return SpendUnavailable("AI spend is unavailable right now.")


def identities(user_ids: list[str]) -> dict[str, dict]:
    """``{id: {"name", "email"}}`` for the admin lists: the display name off
    `user_profiles`, the email decrypted in its own row."""
    ids = list(dict.fromkeys(i for i in user_ids if i))
    names = get_display_names(ids) if ids else {}
    out = {i: {"name": names.get(i), "email": None} for i in ids}
    for chunk in _chunks(ids):
        for row in table("users").select("id,email", filters={"id": f"in.({','.join(chunk)})"}) or []:
            out.setdefault(row["id"], {"name": names.get(row["id"])})
            out[row["id"]]["email"] = decrypt_if_present(
                row.get("email"), bind=bind("users", "email", row))
    return out


def _all_features(user_id: str | None) -> bool:
    """Whether the `llm_budget` flag extends the limit to every AI feature. The
    learning loop (tutor, session close, checklists, check-item drafting) is
    capped at the plan's limit whatever the flag says (services/ai_budget.py)."""
    try:
        return feature_flags.flag_variant(llm_budget.FLAG_KEY, user_id) == "on"
    except Exception:  # noqa: BLE001 — an unreadable flag reads as off, as the gate's does
        logger.warning("llm_budget flag unreadable", exc_info=True)
        return False


def status_view(status: llm_budget.BudgetStatus) -> dict:
    return {
        "tier": status.tier,
        "tier_name": status.tier_name,
        "limit_mode": status.limit_mode,
        "limit_usd": status.limit,
        "used_usd": round(status.used, 6),
        "source": status.source,
        "exceeded": status.exceeded,
        "reset_at": status.reset_at.isoformat(),
    }


def user_detail(user_id: str, *, days: int = 30) -> dict:
    """One student's plan, today's spend against their limit (read fresh, as
    the gate would see it) and their spend over the last ``days`` UTC days."""
    if not user_exists(user_id):
        raise UnknownUser("Unknown user")
    days = max(1, min(int(days), MAX_DETAIL_DAYS))
    try:
        spend = _scalar(rpc("llm_user_spend", {"p_user_id": user_id, "p_days": days}))
    except Exception as exc:
        raise _unavailable("llm_user_spend", exc) from exc
    try:
        status: dict | None = status_view(llm_budget.read_status(user_id))
    except Exception as exc:  # noqa: BLE001 — the page still shows plan and spend without it
        logger.warning("llm_spend_status unavailable for the admin: %s", type(exc).__name__)
        status = None
    who = identities([user_id]).get(user_id) or {}
    return {
        "user": {"id": user_id, "name": who.get("name"), "email": who.get("email")},
        "plan": read_plan(user_id),
        "status": status,
        "all_features": _all_features(user_id),
        "spend": spend,
    }


def top_spenders(*, days: int = 1, limit: int = 25) -> dict:
    """The students who spent the most over the last ``days`` UTC days (1 =
    today), with their plan and limit. ``all_features`` is the flag's GLOBAL
    variant; a per-student rule may differ (the detail says per student)."""
    days = max(1, min(int(days), MAX_TOP_DAYS))
    limit = max(1, min(int(limit), MAX_TOP_USERS))
    try:
        payload = _scalar(rpc("llm_top_spenders", {"p_days": days, "p_limit": limit}))
    except Exception as exc:
        raise _unavailable("llm_top_spenders", exc) from exc
    users = payload.get("users") or []
    who = identities([u.get("user_id") for u in users])
    rows = []
    for u in users:
        ident = who.get(u.get("user_id")) or {}
        limit_usd = usd(u.get("limit_usd"))
        spent = usd(u.get("usd")) or 0.0
        rows.append({
            "user_id": u.get("user_id"),
            "name": ident.get("name"),
            "email": ident.get("email"),
            "tier": u.get("tier") or "free",
            "tier_name": u.get("tier_name") or "Free",
            "limit_mode": u.get("limit_mode") or "tier",
            "limit_usd": limit_usd,
            "source": u.get("source"),
            "usd": spent,
            "tokens": int(u.get("tokens") or 0),
            "calls": int(u.get("calls") or 0),
        })
    return {
        "days": payload.get("days", days),
        "from": payload.get("from"),
        "all_features": _all_features(None),
        "users": rows,
    }
