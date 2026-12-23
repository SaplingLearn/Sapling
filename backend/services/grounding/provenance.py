"""Where a passage came from, and whether a key written from it may count
(Trov #172, #174, #175). Pure: no I/O, no model.

The owner's rule (2026-12): only material the course itself produced (slides,
handouts, readings, syllabus, past exams, instructor notes) may be shared with
the class or used to write answer keys that count toward mastery. A student's
own notes, recaps, AI summaries and graded work still ground that student's
own tutor, labelled as theirs, but a question built from them is practice:
its score is kept, it is no mastery evidence.

`match_course_chunks` (migration 20261212234119) returns each row's
`visibility`, `is_own`, `is_course_material` and `source_shareability`;
`source_kind` turns those into one of five labels. A row without them (a
database that has not run the migration yet, a test double) is read as NOT
course material: the unknown answer never counts.

`document_is_course_material` is the same rule over a `documents` row, for a
reader that has the document rather than a retrieved chunk (the study guide's
sources, a scope="documents" read). The SQL in the migration and this function
are pinned to each other by tests/test_match_course_chunks_provenance.py.
Neither counts a document the MCP connector wrote (`documents.source = 'mcp'`,
20261212223706_mcp_connect.sql): it is the student's, like their notes.
"""
from __future__ import annotations

from collections.abc import Iterable, Mapping

from services.chunk_visibility import (
    COMPLETED_WORK,
    COURSE_MATERIAL as COURSE_MATERIAL_SHAREABILITY,
    MIN_SHARE_CONFIDENCE,
    SOURCE_APP,
)

#: The course produced it: a key from it may count toward mastery.
COURSE_MATERIAL = "course_material"
#: The BU catalog block (official course data): counts like course material.
CATALOG = "catalog"
#: The reader's own notes, recaps, study sheets or AI summaries.
YOUR_NOTES = "your_notes"
#: The reader's own completed or graded work.
YOUR_WORK = "your_work"
#: A classmate's shared row whose documents are no longer course material
#: (a share that predates the authorship rule). Never the reader's own.
CLASS_UPLOAD = "class_upload"
SOURCE_KINDS = (COURSE_MATERIAL, CATALOG, YOUR_NOTES, YOUR_WORK, CLASS_UPLOAD)

#: The kinds a counted key may be written from.
KEY_SOURCE_KINDS: frozenset[str] = frozenset({COURSE_MATERIAL, CATALOG})

#: What a question's key was written from, as a whole (`key_source`).
#: Course material or the catalog only, and at least one of them.
KEY_COURSE_MATERIAL = "course_material"
#: Some passage in the prompt was not course material: practice.
KEY_NOT_COURSE_MATERIAL = "not_course_material"
#: Nothing from the course was in the prompt: the model's own knowledge.
KEY_UNGROUNDED = "ungrounded"
KEY_SOURCES = (KEY_COURSE_MATERIAL, KEY_NOT_COURSE_MATERIAL, KEY_UNGROUNDED)

_CATALOG_CATEGORY = "catalog"


def source_kind(row: Mapping) -> str:
    """One retrieved row's kind, from the RPC's provenance columns."""
    if row.get("category") == _CATALOG_CATEGORY:
        return CATALOG
    if row.get("is_course_material") is True:
        return COURSE_MATERIAL
    if row.get("is_own") is not True:
        return CLASS_UPLOAD
    if row.get("source_shareability") == COMPLETED_WORK:
        return YOUR_WORK
    return YOUR_NOTES


def document_is_course_material(row: Mapping) -> bool:
    """A `documents` row is course material: made in the app (`source`, not
    the MCP connector: a document Claude wrote is the student's, grounding
    audit F6), the stored label, its confidence at or above the share floor,
    no stored share-screen reason, not deleted. The migration's
    `is_course_material`, per document. A row read without `source` keeps
    the label's answer (`chunk_visibility.decide_visibility` reads it the same
    way)."""
    if row.get("deleted_at"):
        return False
    if row.get("source") not in (None, SOURCE_APP):
        return False
    if row.get("shareability") != COURSE_MATERIAL_SHAREABILITY:
        return False
    confidence = row.get("shareability_confidence")
    if isinstance(confidence, bool) or not isinstance(confidence, (int, float)):
        return False
    if confidence < MIN_SHARE_CONFIDENCE:
        return False
    reason = row.get("share_block_reason")
    return not (isinstance(reason, str) and reason.strip())


def document_source_kind(row: Mapping) -> str:
    """A reader's OWN document's kind (scope="documents" reads)."""
    if document_is_course_material(row):
        return COURSE_MATERIAL
    if row.get("shareability") == COMPLETED_WORK:
        return YOUR_WORK
    return YOUR_NOTES


def key_source(kinds: Iterable[str | None], *, has_catalog: bool = False) -> str:
    """What a key written from passages of these kinds was written from.

    Every passage must be course material (or catalog), and there must be at
    least one of them or the catalog block: one of the student's own notes in
    the prompt is enough to make the question practice, because the model
    never says which passage it drew the key from. A passage of unknown kind
    (None) is not course material.
    """
    kinds = list(kinds)
    if any(kind not in KEY_SOURCE_KINDS for kind in kinds):
        return KEY_NOT_COURSE_MATERIAL
    if kinds or has_catalog:
        return KEY_COURSE_MATERIAL
    return KEY_UNGROUNDED


def counts_as_evidence(key: str | None) -> bool:
    """A key written from this source may count toward mastery."""
    return key == KEY_COURSE_MATERIAL


__all__ = [
    "CATALOG",
    "CLASS_UPLOAD",
    "COURSE_MATERIAL",
    "KEY_COURSE_MATERIAL",
    "KEY_NOT_COURSE_MATERIAL",
    "KEY_SOURCES",
    "KEY_SOURCE_KINDS",
    "KEY_UNGROUNDED",
    "SOURCE_KINDS",
    "YOUR_NOTES",
    "YOUR_WORK",
    "counts_as_evidence",
    "document_is_course_material",
    "document_source_kind",
    "key_source",
    "source_kind",
]
