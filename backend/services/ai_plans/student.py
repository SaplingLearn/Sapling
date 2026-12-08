"""The student's own AI plan, for the Settings "Plan" section.

Shows the tier and how much of today's limit is used as a FRACTION, never in
dollars (owner decision 2026-12-07). The limit always applies (the learning
loop's caps are the plan's, services/ai_budget.py), so there is no "not
enforced" state to show. Read fresh, like the admin's detail: the gate's cached
status is per worker and up to its TTL old.
"""
from __future__ import annotations

import logging

from services import llm_budget
from services.ai_plans.errors import SpendUnavailable

logger = logging.getLogger("sapling.ai_plans")


def student_view(user_id: str) -> dict:
    """``{tier, tier_name, unlimited, custom_limit, used_fraction, reset_at}``.
    ``used_fraction`` is None when unlimited and 1.0 for a limit of $0 (no AI
    work at all)."""
    try:
        status = llm_budget.read_status(user_id)
    except Exception as exc:
        logger.warning("llm_spend_status unavailable for the student: %s", type(exc).__name__)
        raise SpendUnavailable("Your plan is unavailable right now.") from exc
    limit = status.limit
    if limit is None:
        fraction = None
    elif limit <= 0:
        fraction = 1.0
    else:
        fraction = round(min(status.used / limit, 1.0), 4)
    return {
        "tier": status.tier,
        "tier_name": status.tier_name,
        "unlimited": limit is None,
        "custom_limit": status.limit_mode != "tier",
        "used_fraction": fraction,
        "reset_at": status.reset_at.isoformat(),
    }
