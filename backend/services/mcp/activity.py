"""What Claude added: the Settings card's activity log and week counts.

Read from the provenance columns (20261212223706_mcp_connect.sql): notes and
documents and bug reports with ``source = 'mcp'``, assignments with
``origin = 'mcp'``. Rows in the Trash are left out.

These reads run as the student (the request's db subject): they are the
student's own rows, through the same tables the app reads.
"""
from __future__ import annotations

from datetime import timedelta

from db.connection import table
from services import academics
from services.encryption import bind, decrypt_if_present
from services.mcp import clock

ACTIVITY_LIMIT = 20
_WEEK = timedelta(days=7)


def _course_codes(offering_ids: set[str]) -> dict[str, str | None]:
    """offering id -> its course's code (two bounded reads)."""
    course_of = {o: academics.offering_course_id(o) for o in offering_ids if o}
    course_ids = sorted({c for c in course_of.values() if c})
    codes: dict[str, str] = {}
    if course_ids:
        rows = table("courses").select(
            "id,course_code", filters={"id": f"in.({','.join(course_ids)})"},
        ) or []
        codes = {r["id"]: r.get("course_code") for r in rows}
    return {o: codes.get(c) if c else None for o, c in course_of.items()}


def _notes(user_id: str, since: str) -> tuple[list[dict], int]:
    filters = {"user_id": f"eq.{user_id}", "source": "eq.mcp", "deleted_at": "is.null"}
    rows = table("notes").select(
        "id,title,offering_id,created_at", filters=filters, order="created_at.desc",
        limit=ACTIVITY_LIMIT,
    ) or []
    _, week = table("notes").select_with_count(
        "id", filters={**filters, "created_at": f"gte.{since}"}, limit=1,
    )
    items = [{
        "kind": "note",
        "title": decrypt_if_present(r.get("title"), bind=bind("notes", "title", r)) or "Untitled note",
        "offering_id": r.get("offering_id"),
        "created_at": r.get("created_at"),
        "href": f"/notetaker?note={r['id']}",
    } for r in rows]
    return items, week


def _files(user_id: str, since: str) -> tuple[list[dict], int]:
    filters = {"user_id": f"eq.{user_id}", "source": "eq.mcp", "deleted_at": "is.null"}
    rows = table("documents").select(
        "id,file_name,offering_id,created_at", filters=filters, order="created_at.desc",
        limit=ACTIVITY_LIMIT,
    ) or []
    _, week = table("documents").select_with_count(
        "id", filters={**filters, "created_at": f"gte.{since}"}, limit=1,
    )
    items = [{
        "kind": "file", "title": r.get("file_name") or "Untitled file",
        "offering_id": r.get("offering_id"), "created_at": r.get("created_at"),
        "href": "/library",
    } for r in rows]
    return items, week


def _deadlines(user_id: str, since: str) -> tuple[list[dict], int]:
    enrollments = academics.user_enrollment_ids(user_id)
    offering_of = {e["id"]: e.get("offering_id") for e in enrollments if e.get("id")}
    if not offering_of:
        return [], 0
    filters = {"enrollment_id": f"in.({','.join(sorted(offering_of))})", "origin": "eq.mcp"}
    rows = table("assignments").select(
        "id,title,enrollment_id,created_at", filters=filters, order="created_at.desc",
        limit=ACTIVITY_LIMIT,
    ) or []
    _, week = table("assignments").select_with_count(
        "id", filters={**filters, "created_at": f"gte.{since}"}, limit=1,
    )
    items = [{
        "kind": "deadline", "title": r.get("title") or "Untitled deadline",
        "offering_id": offering_of.get(r.get("enrollment_id")), "created_at": r.get("created_at"),
        "href": "/calendar",
    } for r in rows]
    return items, week


def _bug_reports(user_id: str, since: str) -> tuple[list[dict], int]:
    filters = {"user_id": f"eq.{user_id}", "source": "eq.mcp"}
    rows = table("issue_reports").select(
        "id,topic,created_at", filters=filters, order="created_at.desc", limit=ACTIVITY_LIMIT,
    ) or []
    _, week = table("issue_reports").select_with_count(
        "id", filters={**filters, "created_at": f"gte.{since}"}, limit=1,
    )
    items = [{
        "kind": "bug_report",
        "title": decrypt_if_present(r.get("topic"), bind=bind("issue_reports", "topic", r))
        or "Bug report",
        "offering_id": None, "created_at": r.get("created_at"), "href": None,
    } for r in rows]
    return items, week


def read(user_id: str) -> tuple[list[dict], dict]:
    """(activity, week_counts) in the contract's shapes, newest first."""
    since = clock.iso(clock.now() - _WEEK)
    notes, note_week = _notes(user_id, since)
    files, file_week = _files(user_id, since)
    deadlines, deadline_week = _deadlines(user_id, since)
    bugs, bug_week = _bug_reports(user_id, since)
    merged = sorted([*notes, *files, *deadlines, *bugs],
                    key=lambda item: str(item.get("created_at") or ""), reverse=True)[:ACTIVITY_LIMIT]
    codes = _course_codes({i["offering_id"] for i in merged if i.get("offering_id")})
    activity = [{
        "kind": i["kind"], "title": i["title"],
        "course_code": codes.get(i.get("offering_id") or ""),
        "created_at": i["created_at"], "href": i["href"],
    } for i in merged]
    counts = {"notes": note_week, "files": file_week, "deadlines": deadline_week, "bug_reports": bug_week}
    return activity, counts
