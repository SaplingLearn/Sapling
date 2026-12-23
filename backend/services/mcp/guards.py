"""The checks every MCP tool runs before it reads or writes, as the student.

There is no new permission logic here: each check is the web app's own,
answered as a tool error instead of an HTTP status.

* who: the principal the /mcp gate verified (``require_self``'s answer: a
  tool never takes a user id, so it can only act for its own student);
* the connection's switches (``scopes``: notes, deadlines, bugs; reading is
  implicit) and its course picker (``course_ids``, None = every course);
* ``require_course_enrollment`` (#115), the gate every course-keyed write in
  the app passes;
* the ``hide_<feature>`` nav flags (services/feature_flags.py
  NAV_FEATURE_API), which 404 the same feature's API for the web app;
* the abuse limits of the route the tool stands in for.

All sync (PostgREST reads): an async body calls them through
``asyncio.to_thread``.
"""
from __future__ import annotations

from fastapi import HTTPException

from services import academics, feature_flags
from services.mcp.errors import ToolRefused
from services.mcp.tokens import Principal
from services.request_limits import AbuseLimit, enforce_abuse_limit

#: error_code values a tool answers with (mcp.tool_called's enum).
SCOPE_OFF = "scope_off"
COURSE_NOT_ALLOWED = "course_not_allowed"
NOT_FOUND = "not_found"
FEATURE_HIDDEN = "feature_hidden"
RATE_LIMITED = "rate_limited"
INVALID = "invalid"

_SCOPE_LABELS = {
    "notes": "saving notes", "deadlines": "adding deadlines", "bugs": "sending bug reports",
    "files": "adding files",
}


def require_scope(principal: Principal, scope: str) -> None:
    """The connection's Settings switch for this write is on."""
    if scope not in principal.scopes:
        label = _SCOPE_LABELS.get(scope, scope)
        raise ToolRefused(
            SCOPE_OFF,
            f"The student has turned off {label} for Claude in Sapling "
            "(Settings > Connected accounts).",
        )


def course_allowed(principal: Principal, course_id: str | None) -> bool:
    """Whether the connection's course picker lets Claude see `course_id`."""
    if principal.course_ids is None:
        return True
    return bool(course_id) and course_id in principal.course_ids


def require_course(principal: Principal, course_id: str) -> str:
    """The course is in the connection's picker AND the student is enrolled
    in it (academics.require_course_enrollment, #115). Returns the offering
    a course-keyed write files under, as the web routes do."""
    if not course_allowed(principal, course_id):
        raise ToolRefused(
            COURSE_NOT_ALLOWED,
            "The student has not given Claude access to that course "
            "(Settings > Connected accounts).",
        )
    try:
        return academics.require_course_enrollment(principal.user_id, course_id)
    except HTTPException as exc:
        if exc.status_code == 404:
            raise ToolRefused(NOT_FOUND, "The student is not enrolled in that course.") from exc
        raise


def feature_visible(principal: Principal, flag: str) -> bool:
    """A ``hide_<feature>`` flag is not hiding the feature for the student."""
    return feature_flags.flag_variant(flag, principal.user_id) != "on"


def require_feature(principal: Principal, flag: str) -> None:
    if not feature_visible(principal, flag):
        raise ToolRefused(FEATURE_HIDDEN, "That part of Sapling is turned off for this student.")


def charge(limit: AbuseLimit, principal: Principal) -> None:
    """The web route's abuse limit, charged to the same student budget."""
    try:
        enforce_abuse_limit(limit, principal.user_id)
    except HTTPException as exc:
        if exc.status_code == 429:
            raise ToolRefused(RATE_LIMITED, str(exc.detail or "Too many requests.")) from exc
        raise
