"""
backend/services/ai_plans/ — AI plans (owner decision 2026-12-07).

Every student has a tier (Free / Plus / Pro) that sets their daily AI limit
in US dollars, and an admin may override that limit per student (a custom
amount, or unlimited). The limit is enforced twice: always by
``services/ai_budget.py`` on the learning loop (tutor, grading, session close,
checklist and check-item drafting; its daily and monthly $ caps), and by
``services/llm_budget.py`` at the model chokepoint for every feature while the
`llm_budget` flag is on. This package is the admin and student surface over
the same tables and SQL
(20261207205241_ai_plans.sql):

- ``tiers``: the three tiers and their limits (``list_tiers`` / ``update_tier``).
- ``plans``: one student's tier and override (``read_plan`` / ``set_plan``),
  and the tier column of Admin → Users (``attach_tiers``).
- ``spend``: per-student spend from ``llm_usage`` (``user_detail``,
  ``top_spenders``).
- ``student``: the student's own plan, as a fraction of today's limit.
- ``limits``: the plan's daily limit as ``services/ai_budget.py`` caps the
  learning loop with it (``daily_limit_usd``): one number per student.
- ``errors``: domain errors the routes map to HTTP statuses.
"""
from __future__ import annotations

from services.ai_plans.errors import (  # noqa: F401
    AiPlanError,
    InvalidPlan,
    SpendUnavailable,
    UnknownTier,
    UnknownUser,
)
from services.ai_plans.limits import (  # noqa: F401
    PLAN_MONTHLY_MULTIPLIER,
    PlanUnreadable,
    daily_limit_usd,
)
from services.ai_plans.plans import LIMIT_MODES, attach_tiers, read_plan, set_plan, tier_names  # noqa: F401
from services.ai_plans.spend import identities, top_spenders, user_detail  # noqa: F401
from services.ai_plans.student import student_view  # noqa: F401
from services.ai_plans.tiers import MAX_DAILY_USD, TIER_SLUGS, list_tiers, update_tier  # noqa: F401
