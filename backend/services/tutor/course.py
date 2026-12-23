"""Course and offering resolution for a tutor session (#118, moved verbatim
from routes/learn.py): topic -> abstract course, session -> offering -> course,
the course's code/name, its BU catalog chunk, and the offering a new session
row keys on.

`_get_catalog_chunk` is also the quiz's catalog read (services/quiz/grounding.py
imports it through ``services.tutor``).
"""
from __future__ import annotations

import logging
from collections.abc import Callable
from typing import NamedTuple


from db.connection import table
from services.custom_courses import (
    PARTITION_COLUMNS, chunk_partition, is_custom_partition, screened_description, screened_label,
)
from services.encryption import bind, decrypt_if_present

logger = logging.getLogger(__name__)


class _TopicRead(NamedTuple):
    """One read `_get_course_id_for_topic` (and its sync twin) tries: what it
    selects, how its rows answer, and whether a failed read is logged and
    skipped (best effort) or propagates."""

    table: str
    columns: str
    filters: dict
    limit: int | None
    match: Callable[[list, str], tuple[bool, str | None]]
    best_effort: bool


_ENROLLED_COLUMNS = (
    "offering_id,course_offerings!inner(course_id,courses!inner(course_code,course_name))"
)


def _first_course_id(rows: list, _topic_trim: str) -> tuple[bool, str | None]:
    """(found, course id) for graph rows: the first that carries a course."""
    for row in rows or []:
        if row.get("course_id"):
            return True, row["course_id"]
    return False, None


def _topic_reads(topic_trim: str, user_id: str) -> tuple[_TopicRead, ...]:
    """The reads, in the order they are tried: the student's enrolled courses
    (matched on code / name / subject-root label; best effort, as it always
    was), then their graph nodes by concept name, then by the legacy subject."""
    mine = {"user_id": f"eq.{user_id}"}
    return (
        _TopicRead("enrollments", _ENROLLED_COLUMNS, mine, None,
                   _enrolled_course_match, best_effort=True),
        _TopicRead("graph_nodes", "course_id", {**mine, "concept_name": f"eq.{topic_trim}"}, 10,
                   _first_course_id, best_effort=False),
        _TopicRead("graph_nodes", "course_id", {**mine, "subject": f"eq.{topic_trim}"}, 1,
                   _first_course_id, best_effort=False),
    )


def _read_failed(read: _TopicRead, topic_trim: str, user_id: str, exc: Exception) -> None:
    # Never the topic itself: it is the student's typed text.
    logger.warning(
        "Failed to resolve course_id from %s for topic (%d chars) user_id=%r: %s",
        read.table, len(topic_trim), user_id, type(exc).__name__,
    )


def _select_kwargs(read: _TopicRead) -> dict:
    return {"filters": read.filters, **({"limit": read.limit} if read.limit else {})}


async def _get_course_id_for_topic(topic: str, user_id: str) -> str:
    """
    Find the course_id associated with a topic/concept for a user.
    First checks if topic matches a course_code or course_name,
    then falls back to finding via graph_nodes.

    Enrollment keys on an offering; the abstract course (which the session and
    knowledge graph key on) sits behind offering_id → course_offerings.course_id
    → courses, so the topic is matched against the abstract course's code/name.
    """
    topic_trim = (topic or "").strip()
    if not topic_trim:
        return ""
    for read in _topic_reads(topic_trim, user_id):
        # The read AND its matching are guarded together: an enrollment row of
        # an unexpected shape is a failed best-effort read (logged, the graph
        # fallbacks still run), as it was before #866.
        try:
            rows = await table(read.table).aselect(read.columns, **_select_kwargs(read))
            found, course_id = read.match(rows or [], topic_trim)
        except Exception as exc:
            if not read.best_effort:
                raise
            _read_failed(read, topic_trim, user_id, exc)
            continue
        if found:
            return course_id
    return ""


def _enrolled_course_match(enrolled, topic_trim: str) -> tuple[bool, str | None]:
    """(matched, abstract course id) for the first enrolled course whose code,
    name or graph subject-root label is the topic. Shared by
    `_get_course_id_for_topic` and its sync twin."""
    for row in enrolled:
        offering = row.get("course_offerings", {})
        if not isinstance(offering, dict):
            continue
        abstract_course_id = offering.get("course_id")
        course = offering.get("courses", {}) if isinstance(offering.get("courses"), dict) else {}
        course_code = course.get("course_code", "") or ""
        course_name = course.get("course_name", "") or ""

        # Match on course_code (exact or case-insensitive)
        if course_code and topic_trim.upper() == course_code.upper():
            return True, abstract_course_id
        # Match on course_name
        if course_name and topic_trim.lower() == course_name.lower():
            return True, abstract_course_id
        # Same label as graph subject roots (graph_service)
        label = f"{course_code} - {course_name}" if course_code else course_name
        if label and topic_trim == label:
            return True, abstract_course_id
    return False, None


def _get_course_id_for_topic_sync(topic: str, user_id: str) -> str:
    """`_get_course_id_for_topic` for sync callers: the learning loop's
    session opener, which resolves the course in sync code. The same reads
    (`_topic_reads`), matchers and logging."""
    topic_trim = (topic or "").strip()
    if not topic_trim:
        return ""
    for read in _topic_reads(topic_trim, user_id):
        # The read AND its matching are guarded together: an enrollment row of
        # an unexpected shape is a failed best-effort read (logged, the graph
        # fallbacks still run), as it was before #866.
        try:
            rows = table(read.table).select(read.columns, **_select_kwargs(read))
            found, course_id = read.match(rows or [], topic_trim)
        except Exception as exc:
            if not read.best_effort:
                raise
            _read_failed(read, topic_trim, user_id, exc)
            continue
        if found:
            return course_id
    return ""


def _get_course_info(course_id: str) -> dict:
    """Get course info (code and name) for a course_id, plus ``partition``:
    the course's chunk partition (`custom_courses.chunk_partition`: its code,
    or ``custom:<id>`` for a course a student typed), which retrieval and the
    catalog read key on — never the typed code — and, for a course the
    student typed, ``own_description``: the description they wrote (else
    absent), which stands in for the catalog entry such a course lacks."""
    if not course_id:
        return {"course_code": "", "course_name": "", "partition": None}
    try:
        rows = table("courses").select(
            f"course_name,description,{PARTITION_COLUMNS}",
            filters={"id": f"eq.{course_id}"},
            limit=1,
        )
        if rows:
            info = {
                "course_code": rows[0].get("course_code", ""),
                "course_name": rows[0].get("course_name", ""),
                "partition": chunk_partition(rows[0]),
            }
            if rows[0].get("owner_user_id"):
                # A typed course's own words go to prompts screened: a code
                # or name stored before the routes screened them never does.
                info["course_code"] = screened_label(info["course_code"], "")
                info["course_name"] = screened_label(info["course_name"])
                own = screened_description(rows[0].get("description"))
                if own:
                    info["own_description"] = own
            return info
    except Exception as e:
        logger.warning("Failed to load course info for course_id=%r: %s", course_id, e)
    return {"course_code": "", "course_name": "", "partition": None}


def _get_catalog_chunk(course_code: str) -> str:
    """Return the catalog chunk_text for a BU course code, or empty string.

    Fetches up to 5 catalog chunks and returns the longest one — handles
    courses that were scraped from multiple listing pages (duplicates with
    slightly different content) by preferring the most complete entry.
    """
    if not course_code or is_custom_partition(course_code):
        # A course a student typed themselves has no catalog entry.
        return ""
    try:
        rows = table("course_chunks").select(
            "id,chunk_text",
            filters={"course_id": f"eq.{course_code}", "category": "eq.catalog"},
            limit=5,
        )
        # Decrypt BEFORE the "Prerequisites:" test and the longest-chunk choice
        # below (#484): both read the text, and against ciphertext the first
        # would never match and the second would compare base64 lengths.
        for row in rows or []:
            row["chunk_text"] = decrypt_if_present(
                row.get("chunk_text"), bind=bind("course_chunks", "chunk_text", row),
            ) or ""
        if rows:
            # Prefer a chunk that has an explicit Prerequisites line; fall back
            # to the longest chunk. Handles courses scraped from two listing
            # pages where one entry has prerequisites and one doesn't.
            with_prereq = [r for r in rows if "Prerequisites:" in r.get("chunk_text", "")]
            candidates = with_prereq if with_prereq else rows
            return max(candidates, key=lambda r: len(r.get("chunk_text", "")))["chunk_text"]
    except Exception as e:
        logger.warning("[RAG] Failed to load catalog chunk for %r: %s", course_code, e)
    return ""
