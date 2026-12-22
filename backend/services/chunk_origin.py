"""The term and school a document's chunks are indexed for (#560).

`course_chunks.semester` / `.school` used to hold the constants "current" and
"". The indexer now fills them from the document's offering: `semester` is the
`terms.id`, `school` the `schools.id` of the course (NULL when it has none).
Catalog rows (scripts/ingest_catalog.py) keep their own values there: a
catalog tag and a BU college code.

They describe the LAST upload that wrote the row, like `doc_id`, and nothing
more. A shared chunk's id covers the course code and the text, not the term,
so the same handout uploaded in two terms is one row whose `semester` is the
later index's. Never filter or rank on these columns: every term a chunk came
from is in `course_chunk_sources` -> `documents.offering_id`, which is what
`chunk_term_affinity()` reads to put the reader's own term first.

`section_id` stays NULL: an upload is filed under the term's class offering,
whatever section the student is in (`academics.resolve_offering`), so nothing
here knows the section.
"""
from __future__ import annotations

import logging
from typing import NamedTuple

import httpx

from db.connection import table
from services.academics import offering_course_id, term_for_offering

logger = logging.getLogger(__name__)


class ChunkOrigin(NamedTuple):
    """The three columns, named as they are stored."""

    semester: str | None = None
    school: str | None = None
    section_id: None = None


UNKNOWN_ORIGIN = ChunkOrigin()


def chunk_origin(offering_id: str | None) -> ChunkOrigin:
    """The term and school of ``offering_id``. A failed read is unknown
    (NULLs), never an error: metadata must not fail a student's index."""
    if not offering_id:
        return UNKNOWN_ORIGIN
    try:
        term = term_for_offering(offering_id) or {}
        course_id = offering_course_id(offering_id)
        courses = table("courses").select(
            "school_id", filters={"id": f"eq.{course_id}"}, limit=1,
        ) if course_id else []
    except httpx.HTTPError:
        logger.warning("[RAG] could not read the term of offering %s", offering_id, exc_info=True)
        return UNKNOWN_ORIGIN
    return ChunkOrigin(term.get("id"), courses[0].get("school_id") if courses else None)
