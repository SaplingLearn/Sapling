"""Settings > Connected accounts > Claude: the session routes' bodies.

``GET /api/mcp/connection`` (``view``), ``PATCH`` (``update``) and ``DELETE``
(``disconnect``). The caller is the session's student; every read and write
here is of their own connection only. A connection made before the student
signed out everywhere is not live: it is shown as disconnected and revoked
the first time it is seen.
"""
from __future__ import annotations

from services import academics, feature_flags
from services.mcp import activity, clock, events, store, tokens
from services.mcp.consent import FLAG
from services.mcp.errors import Invalid, NotFound
from services.mcp.urls import SCOPES, resource_url

MAX_COURSES = 100


def require_on(user_id: str) -> None:
    if not feature_flags.flag_on(FLAG, user_id):
        raise NotFound()


def live_connection(user_id: str) -> dict | None:
    """The student's live connection; a stale one (sign-out everywhere, a
    deleted or unapproved account) is revoked here and not returned."""
    for conn in store.live_connections(user_id):
        if tokens.connection_is_live(conn):
            return conn
        store.revoke_connection(conn["id"], clock.iso(clock.now()))
    return None


def _shape(conn: dict) -> dict:
    granted = set(conn.get("scopes") or [])
    course_ids = conn.get("course_ids")
    return {
        "id": conn["id"],
        "client_name": conn.get("client_name"),
        "created_at": conn.get("created_at"),
        "last_used_at": conn.get("last_used_at"),
        "scopes": {s: s in granted for s in SCOPES},
        "course_ids": None if course_ids is None else list(course_ids),
    }


def view(user_id: str) -> dict:
    require_on(user_id)
    conn = live_connection(user_id)
    items, counts = activity.read(user_id)
    return {
        "connected": conn is not None,
        "server_url": resource_url(),
        "connection": _shape(conn) if conn else None,
        "activity": items,
        "week_counts": counts,
    }


def _course_ids(user_id: str, raw) -> list[str] | None:
    if raw is None:
        return None
    ids = list(dict.fromkeys(raw))
    if len(ids) > MAX_COURSES:
        raise Invalid(f"At most {MAX_COURSES} courses.")
    unknown = set(ids) - academics.user_enrolled_course_ids(user_id)
    if unknown:
        raise Invalid("Pick only courses you are enrolled in.")
    return ids


def update(user_id: str, scopes: dict[str, bool] | None, course_ids_given: bool,
           course_ids: list[str] | None) -> dict:
    """Apply the switches (a partial map) and/or the course list (None = all
    courses, including future ones); the same shape as GET."""
    require_on(user_id)
    conn = live_connection(user_id)
    if conn is None:
        raise NotFound("Claude is not connected.")
    patch: dict = {}
    if scopes:
        granted = set(conn.get("scopes") or [])
        for name, on in scopes.items():
            (granted.add if on else granted.discard)(name)
        patch["scopes"] = [s for s in SCOPES if s in granted]
    if course_ids_given:
        patch["course_ids"] = _course_ids(user_id, course_ids)
    if patch:
        updated = store.update_connection(conn["id"], user_id, patch)
        if updated is None:
            raise NotFound("Claude is not connected.")
        events.scope_changed(user_id, conn["id"], list(updated.get("scopes") or []),
                             updated.get("course_ids"))
    return view(user_id)


def disconnect(user_id: str) -> dict:
    """Revoke the connection and every token it holds. What Claude saved stays."""
    require_on(user_id)
    now = clock.iso(clock.now())
    for conn in store.live_connections(user_id):
        if store.revoke_connection(conn["id"], now):
            events.disconnected(user_id, conn["id"], "user")
    return {"ok": True}
