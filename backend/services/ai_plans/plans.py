"""One student's AI plan (`user_ai_plans`): their tier and which limit applies.

``limit_mode``:

* ``tier``      the tier's daily limit (``daily_usd_limit`` is None);
* ``custom``    ``daily_usd_limit``, whatever the tier says (0 = no AI);
* ``unlimited`` no limit, whatever the tier says.

A student with no row is on Free with the tier's limit, so the table holds
only the students an admin moved off that default: saving Free + ``tier``
with no note deletes the row instead of storing the default.
"""
from __future__ import annotations

from typing import Any, Iterable

import httpx

from db.connection import table
from services import llm_budget
from services.admin_audit import log_admin_action
from services.ai_plans.errors import InvalidPlan, UnknownTier, UnknownUser
from services.ai_plans.tiers import SEED, TIER_SLUGS, check_limit, usd

LIMIT_MODES: tuple[str, ...] = ("tier", "custom", "unlimited")
MAX_NOTE_CHARS = 500
_COLUMNS = "user_id,tier,limit_mode,daily_usd_limit,note,updated_by,updated_at"
_IN_CHUNK = 50


def _default(user_id: str) -> dict:
    return {"user_id": user_id, "tier": "free", "limit_mode": "tier", "daily_usd_limit": None,
            "note": None, "updated_by": None, "updated_at": None, "stored": False}


def _view(row: dict) -> dict:
    return {**row, "daily_usd_limit": usd(row.get("daily_usd_limit")), "stored": True}


def user_exists(user_id: str) -> bool:
    try:
        return bool(table("users").select("id", filters={"id": f"eq.{user_id}"}))
    except httpx.HTTPStatusError as exc:
        if 400 <= exc.response.status_code < 500:
            return False
        raise


def read_plan(user_id: str) -> dict:
    rows = table("user_ai_plans").select(_COLUMNS, filters={"user_id": f"eq.{user_id}"}) or []
    return _view(rows[0]) if rows else _default(user_id)


def _validated(tier: str, limit_mode: str, daily_usd_limit: float | None,
               note: str | None) -> tuple[float | None, str | None]:
    if tier not in TIER_SLUGS:
        raise UnknownTier("Unknown tier")
    if limit_mode not in LIMIT_MODES:
        raise InvalidPlan("limit_mode must be tier, custom or unlimited.")
    if (limit_mode == "custom") != (daily_usd_limit is not None):
        raise InvalidPlan("A custom limit needs a daily amount; the other modes take none.")
    note = (note or "").strip() or None
    if note is not None and len(note) > MAX_NOTE_CHARS:
        raise InvalidPlan(f"A note must be at most {MAX_NOTE_CHARS} characters.")
    return check_limit(daily_usd_limit), note


def set_plan(
    user_id: str,
    *,
    tier: str,
    limit_mode: str,
    daily_usd_limit: float | None,
    note: str | None,
    actor: str,
) -> dict:
    """Store a student's plan (or delete the row when it is the default) and
    return it. The gate sees it at once on this worker and within its cache
    TTL on the others."""
    limit, note = _validated(tier, limit_mode, daily_usd_limit, note)
    if not user_exists(user_id):
        raise UnknownUser("Unknown user")
    before = read_plan(user_id)
    is_default = tier == "free" and limit_mode == "tier" and note is None
    if is_default:
        table("user_ai_plans").delete(filters={"user_id": f"eq.{user_id}"})
    else:
        table("user_ai_plans").upsert(
            {"user_id": user_id, "tier": tier, "limit_mode": limit_mode,
             "daily_usd_limit": limit, "note": note, "updated_by": actor},
            on_conflict="user_id",
        )
    log_admin_action(
        actor_id=actor, action="ai_plan.update", target_type="user", target_id=user_id,
        payload={
            "before": {k: before[k] for k in ("tier", "limit_mode", "daily_usd_limit")},
            "after": {"tier": tier, "limit_mode": limit_mode, "daily_usd_limit": limit},
        },
    )
    llm_budget.clear_llm_budget_cache(user_id)
    return read_plan(user_id)


def _chunks(items: list[str], size: int = _IN_CHUNK) -> Iterable[list[str]]:
    for i in range(0, len(items), size):
        yield items[i:i + size]


def plans_for(user_ids: Iterable[str | None]) -> dict[str, dict[str, Any]]:
    """Stored plans keyed by user id (a student with none is on the default)."""
    ids = list(dict.fromkeys(i for i in user_ids if i))
    out: dict[str, dict[str, Any]] = {}
    for chunk in _chunks(ids):
        rows = table("user_ai_plans").select(
            "user_id,tier,limit_mode", filters={"user_id": f"in.({','.join(chunk)})"},
        ) or []
        for r in rows:
            out[r["user_id"]] = r
    return out


def tier_names() -> dict[str, str]:
    """Each tier's display name: the admin's name, else the seeded one."""
    names = {slug: seed["name"] for slug, seed in SEED.items()}
    for row in table("ai_tiers").select("slug,name") or []:
        if row.get("slug") in names and row.get("name"):
            names[row["slug"]] = row["name"]
    return names


def attach_tiers(users: list[dict]) -> None:
    """Admin → Users: set each row's ``ai_tier``, ``ai_tier_name`` and
    ``ai_limit_mode``, in one query per chunk of ids plus one for the names."""
    plans = plans_for([u.get("id") for u in users])
    names = tier_names() if users else {}
    for user in users:
        plan = plans.get(str(user.get("id") or "")) or {}
        tier = plan.get("tier") or "free"
        user["ai_tier"] = tier
        user["ai_tier_name"] = names.get(tier, SEED.get(tier, {}).get("name", tier))
        user["ai_limit_mode"] = plan.get("limit_mode") or "tier"
