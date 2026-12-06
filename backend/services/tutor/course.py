"""Course and offering resolution for a tutor session (#118, moved verbatim
from routes/learn.py): topic -> abstract course, session -> offering -> course,
the course's code/name, its BU catalog chunk, and the offering a new session
row keys on.

`_get_catalog_chunk` is also the quiz's catalog read (services/quiz/grounding.py
imports it through ``services.tutor``).
"""
from __future__ import annotations

import logging
import random
import threading
import time
from collections import OrderedDict

from starlette.concurrency import run_in_threadpool

from db.connection import table
from models import StartSessionBody
from services import academics
from services.academics import offering_course_id, require_course_enrollment, resolve_offering
from services.encryption import bind, decrypt_if_present

logger = logging.getLogger(__name__)


async def _get_course_id_for_topic(topic: str, user_id: str) -> str:
    """
    Find the course_id associated with a topic/concept for a user.
    First checks if topic matches a course_code or course_name,
    then falls back to finding via graph_nodes.
    """
    if not topic:
        return ""
    topic_trim = topic.strip()
    if not topic_trim:
        return ""
    
    # First, check if topic matches a course code or name in user's enrolled
    # courses. Enrollment keys on an offering; the abstract course (which the
    # session + knowledge graph key on) sits behind
    # offering_id → course_offerings.course_id → courses. Match the topic against
    # the abstract course's code/name and return the abstract course_id.
    try:
        enrolled = await table("enrollments").aselect(
            "offering_id,course_offerings!inner(course_id,courses!inner(course_code,course_name))",
            filters={"user_id": f"eq.{user_id}"},
        )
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
                return abstract_course_id
            # Match on course_name
            if course_name and topic_trim.lower() == course_name.lower():
                return abstract_course_id
            # Same label as graph subject roots (graph_service)
            label = f"{course_code} - {course_name}" if course_code else course_name
            if label and topic_trim == label:
                return abstract_course_id
    except Exception as e:
        # Never the topic itself: it is the student's typed text.
        logger.warning(
            "Failed to resolve course_id for topic (%d chars) user_id=%r: %s",
            len(topic_trim), user_id, type(e).__name__,
        )
    
    # Fallback: find via graph_nodes - look for nodes matching topic
    # that have a course_id
    node_rows = await table("graph_nodes").aselect(
        "course_id",
        filters={
            "user_id": f"eq.{user_id}",
            "concept_name": f"eq.{topic_trim}",
        },
        limit=10,
    )
    for row in (node_rows or []):
        if row.get("course_id"):
            return row["course_id"]
    
    # Try matching on subject field (legacy support)
    subject_rows = await table("graph_nodes").aselect(
        "course_id",
        filters={
            "user_id": f"eq.{user_id}",
            "subject": f"eq.{topic_trim}",
        },
        limit=1,
    )
    for row in (subject_rows or []):
        if row.get("course_id"):
            return row["course_id"]
    
    return ""


async def _get_session_offering_id(session_id: str) -> str:
    """Get the offering_id a session is scoped to, if any.

    Sessions key on the offering (0025); the abstract course id (the graph
    key) is derived from it via ``offering_course_id`` where needed.
    """
    rows = await table("sessions").aselect("offering_id", filters={"id": f"eq.{session_id}"}, limit=1)
    if rows and rows[0].get("offering_id"):
        return rows[0]["offering_id"]
    return ""


async def _session_course_id(session_id: str) -> str | None:
    """The abstract course (the graph key) behind a session's offering."""
    offering_id = await _get_session_offering_id(session_id)
    return await run_in_threadpool(offering_course_id, offering_id) if offering_id else ""


def _get_course_info(course_id: str) -> dict:
    """Get course info (code and name) for a course_id."""
    if not course_id:
        return {"course_code": "", "course_name": ""}
    try:
        rows = table("courses").select(
            "course_code,course_name",
            filters={"id": f"eq.{course_id}"},
            limit=1,
        )
        if rows:
            return {
                "course_code": rows[0].get("course_code", ""),
                "course_name": rows[0].get("course_name", ""),
            }
    except Exception as e:
        logger.warning("Failed to load course info for course_id=%r: %s", course_id, e)
    return {"course_code": "", "course_name": ""}


#: Upper bound on how stale a cached catalog blurb can be (#98/#598).
#:
#: The catalog partition (``category='catalog'``) has exactly ONE writer,
#: ``scripts/ingest_catalog.py``, and it cannot run in a serving process: it is
#: a ``if __name__ == "__main__"`` CLI that no application module imports (only
#: tests do), and every request-path write to ``course_chunks`` goes through
#: ``rag_service.index_document_chunks``, which refuses ``category='catalog'``
#: outright. So there is no same-process mutator to hang a clear hook on, and a
#: cache invalidated ONLY by a clear hook would serve a stale blurb for the
#: whole life of the worker after a re-ingest. A bounded TTL is what makes a
#: long-lived worker converge after an ingest (or after
#: ``scripts/dedupe_course_chunks.py`` drops a duplicate listing) without a
#: deploy. That is the reasoning #771 applied to the class-context rollup's own
#: per-entry TTL cache, in preference to an ``lru_cache`` (that particular read
#: has since been deleted as dead code, so this is now the pattern's live
#: example). A semester's catalog changes about once, so this TTL is
#: deliberately long.
CATALOG_CHUNK_TTL_S = 600.0
_TTL_JITTER = 0.1
#: Entries kept per process; expired entries go first, then least recently
#: used. BU's catalog is ~8.7k courses, but one process only ever sees the
#: codes its own students actually study.
CATALOG_CHUNK_CACHE_MAX = 512

# course_code -> (expires_at monotonic, catalog text). LRU order, newest last.
_catalog_cache: "OrderedDict[str, tuple[float, str]]" = OrderedDict()
_catalog_cache_lock = threading.Lock()
#: Bumped by every clear: a read that began before a clear must not store its
#: (pre-clear) result after it.
_catalog_cache_generation = 0


def _read_catalog_chunk(course_code: str) -> str:
    """Uncached read of the catalog blurb for a BU course code.

    Fetches up to 5 catalog chunks and returns the longest one — handles
    courses that were scraped from multiple listing pages (duplicates with
    slightly different content) by preferring the most complete entry.

    Raises on a store error, so the caller can answer "" and cache NOTHING:
    a transient PostgREST failure must never pin an empty catalog onto a
    course for the whole TTL.
    """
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
    return ""


def _get_catalog_chunk(course_code: str) -> str:
    """Return the catalog chunk_text for a BU course code, or empty string.

    Cached per process for CATALOG_CHUNK_TTL_S (#98). This read runs on EVERY
    tutor turn (``services/tutor/run.py::_prepare_chat_run``) and every quiz
    generate (``services/quiz/grounding.py::_course_material``) for the same
    handful of course codes, against a partition only an offline CLI writes.

    What is cached is the DECRYPTED text, not the ciphertext. Two reasons:
    the point is to skip the AES-GCM open of up to 5 chunks as well as the
    round trip, and ``bind()`` needs the row dict, so caching ciphertext would
    mean caching the rows and opening them again every turn anyway. That is
    safe here because the value is public BU course-catalog data, not student
    content: ``course_chunks.chunk_text`` is encrypted at rest UNIFORMLY
    across document and catalog rows so the ``ciphertext`` oracle can assert
    one invariant (ADR 0025/#484), not because a catalog blurb is sensitive,
    and this exact text is already injected verbatim into the prompt of every
    student who asks about the course.

    The cached value cannot leak across readers because the row set is
    reader-INDEPENDENT, which is a property of the data rather than an
    assumption: catalog rows are ``visibility='shared'`` (the column default;
    the ingest never sets it) and have no ``course_chunk_sources`` entries, so
    the ``course_chunks_select_readable`` policy's
    ``app_auth.chunk_in_reader_school`` arm short-circuits true for ANY
    reader. Catalog rows also carry no ``uploader_id`` and no
    ``course_chunk_contributors`` row, so no per-student arm of that policy
    is involved at all. Hence the course code is a complete cache key: this
    is not a per-reader value filed under a course key.

    A successful read is cached even when it found nothing — "this code is not
    in the catalog" is a real fact about the catalog, and it is the common case
    for a course outside BU's listing, which would otherwise pay a round trip
    on every single turn. A FAILED read is not cached and still answers "".

    The value is a ``str``, which is immutable, so no caller can mutate the
    shared entry and there is nothing to deep-copy on the way out.
    """
    if not course_code:
        return ""
    now = time.monotonic()
    with _catalog_cache_lock:
        hit = _catalog_cache.get(course_code)
        if hit is not None and hit[0] > now:
            _catalog_cache.move_to_end(course_code)
            return hit[1]
        generation = _catalog_cache_generation
    try:
        value = _read_catalog_chunk(course_code)
    except Exception as e:
        logger.warning("[RAG] Failed to load catalog chunk for %r: %s", course_code, e)
        return ""
    ttl = CATALOG_CHUNK_TTL_S * (1.0 - random.uniform(0.0, _TTL_JITTER))
    with _catalog_cache_lock:
        if generation == _catalog_cache_generation:
            _catalog_cache[course_code] = (time.monotonic() + ttl, value)
            _catalog_cache.move_to_end(course_code)
            _evict_catalog_cache_locked()
    return value


def _evict_catalog_cache_locked() -> None:
    """Hold the size bound: drop expired entries, then the least recently
    used. Caller holds _catalog_cache_lock."""
    if len(_catalog_cache) <= CATALOG_CHUNK_CACHE_MAX:
        return
    now = time.monotonic()
    for key in [k for k, (exp, _) in _catalog_cache.items() if exp <= now]:
        del _catalog_cache[key]
    while len(_catalog_cache) > CATALOG_CHUNK_CACHE_MAX:
        _catalog_cache.popitem(last=False)


def clear_catalog_chunk_cache() -> None:
    """Drop the per-process BU-catalog blurb cache (#98).

    There is no in-process mutator of the ``category='catalog'`` partition to
    call this (see CATALOG_CHUNK_TTL_S), which is exactly what
    ``tests/test_catalog_chunk_cache.py`` pins: if one is ever added, that test
    fails until the new writer calls this. It exists for test setup and for a
    future in-process catalog writer.
    """
    global _catalog_cache_generation
    with _catalog_cache_lock:
        _catalog_cache.clear()
        _catalog_cache_generation += 1


def _session_offering(body: StartSessionBody, course_id: str) -> str:
    """The offering a new session row keys on. A client-named
    ``body.course_id`` passes the #115 enrollment gate (404 unless the student
    is enrolled) and lands on the offering it returns. A topic-derived course
    lands on the offering the student is enrolled in when there is one (after a
    term rollover that is last term's, where their documents and class stats
    for the course live; resolving the current term instead minted an offering
    nobody is enrolled in and filed the session there), and only for a course
    they hold no enrollment in keeps the current-term resolution."""
    if body.course_id:
        return require_course_enrollment(body.user_id, body.course_id)
    if not course_id:
        return ""
    # Through the module, as `require_course_enrollment` reads it: one patch
    # of `academics.enrolled_offering_for_course` covers both.
    return (
        academics.enrolled_offering_for_course(body.user_id, course_id)
        or resolve_offering(course_id, create=True)
    )
