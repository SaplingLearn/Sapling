"""The ``whoami`` tool's body: who Claude is connected as.

Runs as the student (the MCP request's db subject, db_user_scope forced to
``enforce`` by the /mcp gate): their display name and the codes of the
courses they are enrolled in this term (every term when none is current),
narrowed to the connection's course picker when it has one.
"""
from __future__ import annotations

from db.connection import table
from services import academics, profiles
from services.mcp.tokens import Principal


def _course_ids(user_id: str) -> set[str]:
    term = academics.current_term()
    ids = academics.user_course_ids_for_term(user_id, term["id"]) if term and term.get("id") else set()
    return ids or academics.user_enrolled_course_ids(user_id)


def whoami(principal: Principal) -> dict:
    ids = _course_ids(principal.user_id)
    if principal.course_ids is not None:
        ids &= set(principal.course_ids)
    codes: list[str] = []
    if ids:
        rows = table("courses").select(
            "id,course_code", filters={"id": f"in.({','.join(sorted(ids))})"},
        ) or []
        codes = sorted({r["course_code"] for r in rows if r.get("course_code")})
    return {
        "display_name": profiles.get_display_name(principal.user_id) or None,
        "courses": codes,
    }
