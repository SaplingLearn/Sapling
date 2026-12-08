"""/api/learn/plans — the Tutor's plans (docs/design/tutor-plans-backend.md).

Mounted beside the learning loop's router, with its dependencies (main.py).
Each handler is sync (the plan layer reads through the sync ``table()``, in
the threadpool), checks the caller first (``require_self``: a read names the
student in its query, a write in its body, as the loop's routes do), calls one
function of ``services/plans/`` and answers that package's domain errors
with the status and detail each carries (``services/plans/errors.py``).

A write's body may leave ``user_id`` empty: the session's student is then
the one named (``models/plans.py``'s bodies). Preview, create and edit share
the student's hourly plan budget (``services/plans/service.py::PLAN_LIMIT``),
charged in the package after the note's crisis screen. Starting a plan
session goes through the Tutor's own start, which charges the session-start
budget and the A20 rate limit itself (``services/plans/sessions.py``); a
resumed one is charged nothing.

Every call but the list read carries the student's ``tz_offset_min`` (JS
``getTimezoneOffset``: the options' query, the writes' bodies), so a plan's
"today" is their local day (``services/plans/service.py::_today``).

A test patches the function on the module the route looks it up on:
``routes.learn_plans.plans.<name>`` / ``routes.learn_plans.plan_sessions.<name>``.
"""
from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

from fastapi import APIRouter, HTTPException, Query, Request

from models.plans import (
    Plan,
    PlanDraftBody,
    PlanList,
    PlanOptions,
    PlanPatchBody,
    PlanPreview,
    PlanSessionStart,
    PlanSessionStartBody,
)
from services.auth_guard import get_session_user_id, require_self
from services.plans import service as plans
from services.plans import sessions as plan_sessions
from services.plans.errors import PlanError

router = APIRouter()


def _student(user_id: str, request: Request) -> str:
    """The student a write names (the session's when its body names none),
    checked to be the caller: 401 without a session, 403 for another student."""
    student = user_id or get_session_user_id(request)
    require_self(student, request)
    return student


@contextmanager
def _plan_errors() -> Iterator[None]:
    """Answer a ``services.plans`` domain error with its own status and detail."""
    try:
        yield
    except PlanError as e:
        raise HTTPException(status_code=e.status_code, detail=e.detail) from e


@router.get("", response_model=PlanList)
def list_plans(request: Request, user_id: str = Query(...), course_id: str | None = Query(None)) -> dict:
    """``PlanList``: the student's plans (one course's with ``course_id``),
    active first, then ended, newest first in each."""
    require_self(user_id, request)
    with _plan_errors():
        return plans.list_for(user_id, course_id or None)


@router.get("/options", response_model=PlanOptions)
def plan_options(
    request: Request, user_id: str = Query(...), course_id: str = Query(...), tz_offset_min: int = Query(0),
) -> dict:
    """``PlanOptions``: what New plan offers under "Studying for", and its
    defaults. ``tz_offset_min`` (JS ``getTimezoneOffset``) is the student's day."""
    require_self(user_id, request)
    with _plan_errors():
        return plans.options(user_id, course_id, tz_offset_min=tz_offset_min)


@router.post("/preview", response_model=PlanPreview)
def preview_plan(body: PlanDraftBody, request: Request) -> dict:
    """``PlanPreview``: the plan the draft would make. Nothing is saved."""
    user_id = _student(body.user_id, request)
    with _plan_errors():
        return plans.preview(user_id, body, tz_offset_min=body.tz_offset_min)


@router.post("")
def create_plan(body: PlanDraftBody, request: Request) -> dict:
    """Make the plan: the ``Plan``. 409 ``plan_active`` while the course has
    one; a note that matches the crisis screen makes nothing and answers the
    support card."""
    user_id = _student(body.user_id, request)
    with _plan_errors():
        return plans.create(user_id, body, request, tz_offset_min=body.tz_offset_min)


@router.get("/{plan_id}", response_model=Plan)
def get_plan(plan_id: str, request: Request, user_id: str = Query(...)) -> dict:
    """The ``Plan``; 404 when it is not the student's."""
    require_self(user_id, request)
    with _plan_errors():
        return plans.get(user_id, plan_id)


@router.patch("/{plan_id}")
def patch_plan(plan_id: str, body: PlanPatchBody, request: Request) -> dict:
    """Edit an active plan, or stop it (``status: "stopped"``): the ``Plan``.
    409 ``plan_ended`` once it has finished or stopped."""
    user_id = _student(body.user_id, request)
    with _plan_errors():
        return plans.patch(user_id, plan_id, body, request, tz_offset_min=body.tz_offset_min)


@router.post("/{plan_id}/sessions/{index}/start", response_model=PlanSessionStart)
def start_plan_session(plan_id: str, index: int, body: PlanSessionStartBody, request: Request) -> dict:
    """``PlanSessionStart``: opens (or resumes) the tutor session for one of
    the plan's sessions (1-based ``index``)."""
    user_id = _student(body.user_id, request)
    with _plan_errors():
        return plan_sessions.start_plan_session(user_id, plan_id, index, request)
