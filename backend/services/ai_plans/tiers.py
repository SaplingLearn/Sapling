"""The three AI tiers (`ai_tiers`): Free, Plus and Pro, each with a daily USD
limit. The slugs are fixed; an admin edits a tier's display name and limit.

A tier row that is missing (deleted by hand) is listed with its seeded values
and ``stored: False``; saving it stores it again. While the Free row is
missing the gate applies the built-in Free limit (`ai_plan_resolve`'s
'tier:free:builtin'), so a missing row never reads as "unlimited".
"""
from __future__ import annotations

from collections import Counter
from typing import Any

from db.connection import page_all, table
from services import llm_budget
from services.admin_audit import log_admin_action
from services.ai_plans.errors import InvalidPlan, UnknownTier

#: The tiers, cheapest first. Keep in step with ai_tiers_slug_check
#: (20261207205241_ai_plans.sql).
TIER_SLUGS: tuple[str, ...] = ("free", "plus", "pro")
#: The highest daily limit an admin may set, in USD (a typo guard).
MAX_DAILY_USD = 10_000.0
MAX_NAME_CHARS = 40

#: The seeded rows (20261207205241_ai_plans.sql): what a missing row shows.
SEED: dict[str, dict[str, Any]] = {
    "free": {"name": "Free", "daily_usd_limit": llm_budget.BUILTIN_FREE_USD, "position": 1},
    "plus": {"name": "Plus", "daily_usd_limit": 0.5, "position": 2},
    "pro": {"name": "Pro", "daily_usd_limit": 1.5, "position": 3},
}

_COLUMNS = "slug,name,daily_usd_limit,position,updated_by,updated_at"


def usd(value: Any) -> float | None:
    """A NUMERIC column as PostgREST returns it (number or string) -> float."""
    return None if value is None else float(value)


def check_limit(value: float | None) -> float | None:
    """A daily USD limit as stored: None (unlimited) or 0..MAX_DAILY_USD,
    rounded to the column's 4 decimal places."""
    if value is None:
        return None
    if value != value or value < 0 or value > MAX_DAILY_USD:  # NaN, negative, typo
        raise InvalidPlan(f"A daily limit must be between $0 and ${MAX_DAILY_USD:,.0f}.")
    return round(float(value), 4)


def _plan_counts() -> Counter:
    """How many students have a stored plan on each tier. `user_ai_plans` is
    sparse (a student with no row is on Free), so it is read whole."""
    rows = page_all(table("user_ai_plans"), "user_id,tier", order="user_id.asc")
    return Counter(r.get("tier") or "free" for r in rows)


def list_tiers() -> list[dict]:
    """The three tiers, cheapest first, each with how many students have a
    stored plan on it (`students`; Free also holds everyone with no row,
    which `students` does not count)."""
    stored = {r["slug"]: r for r in table("ai_tiers").select(_COLUMNS) or []}
    counts = _plan_counts()
    out = []
    for slug in TIER_SLUGS:
        row = stored.get(slug)
        seed = SEED[slug]
        out.append({
            "slug": slug,
            "name": (row or seed)["name"],
            "daily_usd_limit": usd(row["daily_usd_limit"]) if row else seed["daily_usd_limit"],
            "position": (row or seed)["position"],
            "updated_by": row.get("updated_by") if row else None,
            "updated_at": row.get("updated_at") if row else None,
            "stored": row is not None,
            "students": counts.get(slug, 0),
        })
    return out


def update_tier(slug: str, *, name: str, daily_usd_limit: float | None, actor: str) -> list[dict]:
    """Set one tier's name and daily limit (None = unlimited, 0 = no AI).
    Takes effect for every student on the tier within the gate's cache TTL
    (this worker's cache is cleared at once)."""
    if slug not in TIER_SLUGS:
        raise UnknownTier("Unknown tier")
    name = (name or "").strip()
    if not 1 <= len(name) <= MAX_NAME_CHARS:
        raise InvalidPlan(f"A tier name must be 1 to {MAX_NAME_CHARS} characters.")
    limit = check_limit(daily_usd_limit)
    before = table("ai_tiers").select("name,daily_usd_limit", filters={"slug": f"eq.{slug}"}) or []
    table("ai_tiers").upsert(
        {"slug": slug, "name": name, "daily_usd_limit": limit,
         "position": SEED[slug]["position"], "updated_by": actor},
        on_conflict="slug",
    )
    log_admin_action(
        actor_id=actor, action="ai_tier.update", target_type="ai_tier", target_id=slug,
        payload={
            "before": ({"name": before[0].get("name"),
                        "daily_usd_limit": usd(before[0].get("daily_usd_limit"))}
                       if before else None),
            "after": {"name": name, "daily_usd_limit": limit},
        },
    )
    llm_budget.clear_llm_budget_cache()
    return list_tiers()
