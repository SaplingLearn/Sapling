"""Courses a student typed themselves, and the chunk partition of any course.

A student not at a catalog school types their school's name; any student may
type a course of their own: an optional code and a name (owner decision
2026-12-11). Such a course is an OWNED course: a `courses` row with
`owner_user_id` set (migration 20261212032606_custom_school_courses.sql).

It is private to its owner, everywhere:

* nobody else can find it (the catalog search skips owned rows), join it
  (`graph_service.add_course` answers "not found", and the database's
  `trg_enrollments_owned_course` refuses any other enrollment) or read it
  (the `courses` SELECT policy);
* it has no school (`school_id` NULL, a CHECK), so the one-school rule and the
  school directory never meet it;
* its chunks are never shared and its index partition is its own
  (:func:`chunk_partition`): ``custom:<course id>``, never the typed code,
  which would land in BU's catalog partition for "CAS CS 111" or in another
  student's pool for the same text.

Two students typing "CHEM 101" get two courses. One student typing it twice
gets the same course back (:func:`ensure_owned_course`, code + name ignoring
letter case; a unique index holds it). Linking these to a real catalog later
goes through the owner: `owner_user_id` -> `user_profiles.school_name` (🔒).
The typed code and name stay plaintext, like every `courses` column: SQL
joins and RLS read them.
"""
from __future__ import annotations

import logging
import uuid
from db.connection import is_unique_violation, like_literal, pg_quote_value, table
from db.scope import service_scope

logger = logging.getLogger(__name__)

#: Bounds of what a student types (the API's validation mirrors them).
COURSE_CODE_MAX = 32
COURSE_NAME_MAX = 120
SCHOOL_NAME_MAX = 120  # user_profiles.school_name

#: The `course_chunks.course_id` prefix of an owned course's partition.
CUSTOM_PARTITION_PREFIX = "custom:"

#: The `courses` columns :func:`chunk_partition` reads.
PARTITION_COLUMNS = "id,course_code,owner_user_id"

# ── The chunk partition (one rule for every reader and writer) ─────────────


def chunk_partition(row: dict | None) -> str | None:
    """The `course_chunks.course_id` partition of one `courses` row.

    A catalog course is partitioned by its course code (the BU catalog's and
    every upload's shared key); an owned course by ``custom:<its id>``, unique
    to it. None when the row is missing or a catalog row has no code (each
    caller keeps its own fallback for that)."""
    if not row:
        return None
    if row.get("owner_user_id"):
        return f"{CUSTOM_PARTITION_PREFIX}{row['id']}" if row.get("id") else None
    return row.get("course_code") or None


def is_custom_partition(key: str | None) -> bool:
    """Whether a partition key names an owned course (no catalog, never shared)."""
    return bool(key) and str(key).startswith(CUSTOM_PARTITION_PREFIX)


def offering_is_owned(offering_id: str | None) -> bool:
    """Whether an offering is of a course a student typed (so: private). A
    failed read answers yes, the private side."""
    if not offering_id:
        return False
    from services.academics import offering_course_id

    try:
        course_id = offering_course_id(offering_id)
        if not course_id:
            return False
        rows = table("courses").select(
            "owner_user_id", filters={"id": f"eq.{course_id}"}, limit=1,
        ) or []
    except Exception:  # noqa: BLE001 — unknown reads as private (fail closed)
        logger.warning("custom courses: owner read failed for offering=%s", offering_id, exc_info=True)
        return True
    return bool(rows and rows[0].get("owner_user_id"))


# ── What the student typed ──────────────────────────────────────────────────


def clean_text(value: str | None, limit: int) -> str:
    """One line, single spaces, at most ``limit`` characters."""
    return " ".join(str(value or "").split())[:limit].strip()


def course_identity(code: str | None, name: str | None) -> tuple[str, str]:
    """What makes two typed courses the same: code and name, lowercased (the
    unique index's `lower(course_code), lower(course_name)`)."""
    return (clean_text(code, COURSE_CODE_MAX).lower(), clean_text(name, COURSE_NAME_MAX).lower())


def dedupe_typed(courses: list[dict]) -> list[dict]:
    """Typed courses (``course_code``, ``course_name``) cleaned, without a
    nameless one, and with duplicates (code + name, any case) collapsed, in
    the order typed."""
    out: dict[tuple[str, str], dict] = {}
    for c in courses:
        code = clean_text(c.get("course_code"), COURSE_CODE_MAX)
        name = clean_text(c.get("course_name"), COURSE_NAME_MAX)
        if name:
            out.setdefault(course_identity(code, name), {"course_code": code, "course_name": name})
    return list(out.values())


# ── Owned courses ───────────────────────────────────────────────────────────


def foreign_owned(user_id: str, course_ids: list[str]) -> set[str]:
    """Of ``course_ids``, those owned by a student other than ``user_id``.
    Read as the service role, so RLS hiding them cannot make them look like
    catalog courses."""
    ids = [c for c in dict.fromkeys(course_ids or []) if c]
    if not ids:
        return set()
    with service_scope():
        rows = table("courses").select(
            "id,owner_user_id",
            filters={"id": f"in.({','.join(pg_quote_value(c) for c in ids)})",
                     "owner_user_id": "not.is.null"},
        ) or []
    return {r["id"] for r in rows if r.get("owner_user_id") and r["owner_user_id"] != user_id}


def find_owned_course(user_id: str, code: str, name: str) -> str | None:
    """The student's owned course with this code + name (any case), or None.
    One targeted read: the owner's rows with this name, the code compared
    here (an empty code included)."""
    want = course_identity(code, name)
    if not user_id or not want[1]:
        return None
    rows = table("courses").select(
        "id,course_code,course_name",
        filters={"owner_user_id": f"eq.{user_id}",
                 "course_name": f"ilike.{like_literal(clean_text(name, COURSE_NAME_MAX))}"},
    ) or []
    for row in rows:
        if course_identity(row.get("course_code"), row.get("course_name")) == want:
            return row["id"]
    return None


def create_owned_course(user_id: str, code: str, name: str) -> str:
    """Insert one owned course and return its id. The service role writes it:
    a student's token holds no INSERT on `courses`. Raises on a unique
    violation (`courses_owner_code_name_key`); see :func:`ensure_owned_course`."""
    course_id = str(uuid.uuid4())
    with service_scope():
        table("courses").insert({
            "id": course_id,
            "owner_user_id": user_id,
            "school_id": None,
            "course_code": clean_text(code, COURSE_CODE_MAX),
            "course_name": clean_text(name, COURSE_NAME_MAX),
        })
    return course_id


def ensure_owned_course(user_id: str, code: str, name: str) -> str:
    """The student's owned course with this code + name (any case), created
    when they hold none. Two requests racing to create it: the loser's insert
    hits the unique index and it re-reads the winner's row."""
    found = find_owned_course(user_id, code, name)
    if found:
        return found
    try:
        return create_owned_course(user_id, code, name)
    except Exception as exc:
        if not is_unique_violation(exc):
            raise
        found = find_owned_course(user_id, code, name)
        if not found:
            raise
        return found


def add_custom_course(
    user_id: str,
    code: str,
    name: str,
    *,
    color: str | None = None,
    nickname: str | None = None,
    term: str | None = None,
) -> dict:
    """``POST /api/graph/{uid}/courses/custom``: the student's owned course
    with this code + name (made when they hold none), then enrolled exactly as a catalog
    add enrolls (`graph_service.add_course`: the term, the offering, the
    no-retake rule, the course-context refresh). Same answer shape:
    ``{course_id, already_existed, term?}`` or ``{course_id, error}``."""
    # Lazily: graph_service is the graph's whole module, and it reaches this
    # one only through its callers.
    from services.graph_service import add_course

    course_id = ensure_owned_course(user_id, code, name)
    return add_course(user_id, course_id, color, nickname, term)
