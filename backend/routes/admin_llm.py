"""Admin LLM controls: AI plans and per-student spend (#119; AI plans
2026-12-07), and the outage-drill state.

Mounted at `/api/admin/llm` (admin_service_route: `ai_tiers`,
`user_ai_plans` and `llm_usage` are service-only). Every endpoint also calls
`require_admin`; the writes need the step-up (`require_admin_recent`), since
a `0` limit takes a student's AI work away.

* ``GET  /tiers``                   Free / Plus / Pro: name, daily USD limit,
                                    students on each, and the flag's variant
* ``PUT  /tiers/{slug}``            set a tier's name and daily limit
* ``GET  /spend/top?days=&limit=``  top spenders over the last N UTC days
                                    (1 = today), with their plan and limit
* ``GET  /users/{user_id}?days=``   one student: plan, today's spend against
                                    their limit, spend by day/feature/model
* ``PUT  /users/{user_id}/plan``    set a student's tier and limit override
* ``GET  /drill``                   drill flag, fallback flag, breakers

A limit only bites while the `llm_budget` flag is on for the student
(services/llm_budget.py); editing plans with the flag off changes nothing.
`daily_usd_limit: null` means unlimited, `0` means no AI work at all. The
logic lives in services/ai_plans/ (#118); this module is the HTTP surface.
"""
from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field, model_validator

from services import ai_plans, feature_flags, llm_budget
from services.auth_guard import get_session_user_id, require_admin, require_admin_recent

router = APIRouter()

_STATUS = {
    ai_plans.UnknownUser: 404,
    ai_plans.UnknownTier: 404,
    ai_plans.InvalidPlan: 422,
    ai_plans.SpendUnavailable: 503,
}


def _http(exc: ai_plans.AiPlanError) -> HTTPException:
    return HTTPException(status_code=_STATUS.get(type(exc), 400), detail=exc.detail)


class TierBody(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    #: USD per UTC day; null = unlimited, 0 = no AI work.
    daily_usd_limit: Optional[float] = Field(default=None, ge=0, le=ai_plans.MAX_DAILY_USD)


class PlanBody(BaseModel):
    tier: Literal["free", "plus", "pro"] = "free"
    limit_mode: Literal["tier", "custom", "unlimited"] = "tier"
    #: Only with limit_mode "custom": USD per UTC day, 0 = no AI work.
    daily_usd_limit: Optional[float] = Field(default=None, ge=0, le=ai_plans.MAX_DAILY_USD)
    note: Optional[str] = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def _limit_matches_mode(self):
        if (self.limit_mode == "custom") != (self.daily_usd_limit is not None):
            raise ValueError("daily_usd_limit is required for a custom limit and refused otherwise")
        return self


def _tiers_view() -> dict:
    return {
        "flag": feature_flags.flag_variant(llm_budget.FLAG_KEY, None),
        "tiers": ai_plans.list_tiers(),
    }


@router.get("/tiers")
def list_tiers(request: Request, response: Response):
    require_admin(request)
    response.headers["Cache-Control"] = "private"
    return _tiers_view()


@router.put("/tiers/{slug}")
def set_tier(slug: str, body: TierBody, request: Request):
    require_admin_recent(request)
    actor = get_session_user_id(request)
    try:
        ai_plans.update_tier(slug, name=body.name, daily_usd_limit=body.daily_usd_limit, actor=actor)
    except ai_plans.AiPlanError as exc:
        raise _http(exc) from exc
    return _tiers_view()


@router.get("/spend/top")
def top_spenders(
    request: Request,
    response: Response,
    days: int = Query(1, ge=1, le=30),
    limit: int = Query(25, ge=1, le=200),
):
    require_admin(request)
    response.headers["Cache-Control"] = "private"
    try:
        return ai_plans.top_spenders(days=days, limit=limit)
    except ai_plans.AiPlanError as exc:
        raise _http(exc) from exc


@router.get("/users/{user_id}")
def user_detail(
    user_id: str,
    request: Request,
    response: Response,
    days: int = Query(30, ge=1, le=90),
):
    require_admin(request)
    response.headers["Cache-Control"] = "private"
    try:
        return ai_plans.user_detail(user_id, days=days)
    except ai_plans.AiPlanError as exc:
        raise _http(exc) from exc


@router.put("/users/{user_id}/plan")
def set_plan(user_id: str, body: PlanBody, request: Request):
    require_admin_recent(request)
    actor = get_session_user_id(request)
    try:
        plan = ai_plans.set_plan(
            user_id, tier=body.tier, limit_mode=body.limit_mode,
            daily_usd_limit=body.daily_usd_limit, note=body.note, actor=actor,
        )
    except ai_plans.AiPlanError as exc:
        raise _http(exc) from exc
    return {"plan": plan}


@router.get("/drill")
def drill_state(request: Request, response: Response):
    """The outage drill as this worker sees it (docs/ops/llm-outage-drill.md):
    the `llm_outage_drill` flag's global variant, the providers it forces down
    here (none when this process's production interlock refuses it), and
    this process's breakers."""
    require_admin(request)
    response.headers["Cache-Control"] = "private"
    from agents import _resilience

    return {
        "forced_outage": _resilience.forced_outage_status(),
        "llm_fallback": feature_flags.flag_variant(_resilience.FALLBACK_FLAG, None),
        "breakers": _resilience.breaker_states(),
    }
