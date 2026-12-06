"""Domain errors the plans package raises instead of ``HTTPException`` (no
``fastapi`` in a domain package, #118). ``routes/learn_plans.py`` answers each
with its ``status_code`` and ``detail``; where the frontend branches on the
answer, ``detail`` is a stable code (``plan_active``, ``plan_ended``,
``plan_session_locked``), otherwise a client-facing message."""
from __future__ import annotations


class PlanError(Exception):
    """Base class: ``status_code`` is the HTTP status, ``detail`` the answer."""

    status_code = 400
    default_detail = "plan_error"

    def __init__(self, detail: str | None = None):
        self.detail = detail or self.default_detail
        super().__init__(self.detail)


class PlanNotFound(PlanError):
    """The plan (or one of its sessions) is missing or is not the caller's
    (404: the same answer for "not there" and "not yours")."""

    status_code = 404
    default_detail = "Plan not found"


class PlanActive(PlanError):
    """The student already has an active plan for this course (409): they stop
    or finish it before making another."""

    status_code = 409
    default_detail = "plan_active"


class PlanInvalid(PlanError):
    """A choice in the request does not hold up (422): a concept that is not
    in the course, a target that does not exist, a session index out of range."""

    status_code = 422
    default_detail = "plan_invalid"


class PlanEnded(PlanError):
    """The plan has finished or was stopped, and cannot be edited or run (409)."""

    status_code = 409
    default_detail = "plan_ended"


class PlanSessionLocked(PlanError):
    """The plan session has already run and wrapped up, so it cannot be started
    again (409). Starting session n while an earlier one is not done is
    allowed and never raises this."""

    status_code = 409
    default_detail = "plan_session_locked"
