"""
backend/routes/study.py — the /api/study HTTP surface (the Study hub's Daily
Goal panel + learner-next for Focus / Quick Reviews + exam readiness).

Each handler is a thin wrapper over the same-named function in
``services/study/`` (#118): it checks the caller, parses the request and
returns what the service answers. How the minutes are estimated is documented
with the code that does it, ``services/study/daily.py``. Learner-next is
``services/study/next.py`` (W8.3).

Mounted behind the ``hide_study`` nav flag (``main.py``,
``services/feature_flags.py::NAV_FEATURE_API``). The client is
``frontend/src/lib/studyApi.ts``.
"""
from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

import services.study as study_service
from services.auth_guard import require_self

router = APIRouter()


@router.get("/{user_id}/daily")
def get_daily(user_id: str, request: Request, tz_offset_min: int = 0):
    """Estimated study minutes for the last seven local days, plus the daily
    goal. ``tz_offset_min`` is JS ``Date#getTimezoneOffset`` (minutes behind
    UTC); a value outside real-world offsets is clamped, not refused."""
    require_self(user_id, request)
    return study_service.get_daily(user_id, tz_offset_min)


class DailyGoalBody(BaseModel):
    minutes: int = Field(ge=study_service.MIN_GOAL_MIN, le=study_service.MAX_GOAL_MIN)


@router.patch("/{user_id}/daily-goal")
def set_daily_goal(user_id: str, body: DailyGoalBody, request: Request):
    """Set the daily goal, in minutes a day."""
    require_self(user_id, request)
    return study_service.set_daily_goal(user_id, body.minutes)


@router.get("/{user_id}/next")
def get_next(user_id: str, request: Request, course_id: str | None = None):
    """W8.3: FSRS-due / misconception / ready buckets for Hub Focus and Quick
    Reviews. Same wire entries as ``GET /api/quiz/plan`` concepts, uncapped.
    503 when the student's state could not be read."""
    require_self(user_id, request)
    return study_service.get_next(user_id, course_id)


@router.get("/{user_id}/readiness")
def get_readiness(user_id: str, request: Request, course_id: str, assessment_id: str):
    """Spec §13 A159: one exam's (or assignment's) covered concepts with each
    one's skill today and on the exam's day, and the mean of each. 404 when
    the item is not the student's in that course; 503 when the student's
    state could not be read."""
    require_self(user_id, request)
    return study_service.get_readiness(user_id, course_id, assessment_id)
