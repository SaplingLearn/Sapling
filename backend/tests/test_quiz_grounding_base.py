"""The quiz reads its course material through the grounding base
(docs/design/unified-grounding.md, phase 2): `_course_material` is the
`quiz` profile's passages read, formatted with `format_rag_context`.

Pinned here: the prompt block is byte-for-byte the block the quiz built when
it ran its own retrieval (catalog first, then the retrieved chunks minus any
that repeat the catalog, in rank order; since Trov #182 labelled by kind), and every `CourseMaterial` field the
E5 provenance and E8 diagnostics read comes out as before.
"""
from __future__ import annotations

from unittest.mock import MagicMock

import pytest

from services import grounding
from services.prompt_safety import wrap_untrusted
from services.quiz.grounding import (
    _EMPTY_MATERIAL,
    _RAG_K,
    _UNKNOWN_MATERIAL,
    CourseRow,
    _course_material,
)
from services.rag_context import KIND_HEADERS, KIND_SOURCES, RAG_LABELLED_ATTRIBUTION
from services.rag_service import Retrieval

CATALOG = "Course: CAS CS 330 - Algorithms\nPrerequisites: CAS CS 112."
ROWS = [
    {"id": "c1", "chunk_text": "Dynamic programming stores subproblem answers.",
     "similarity": 0.91, "doc_id": "d1", "category": "lecture_notes"},
    # A catalog row that ranked into the results: dropped, never sent twice.
    {"id": "cat", "chunk_text": CATALOG, "similarity": 0.88, "category": "catalog"},
    {"id": "c2", "chunk_text": "Memoization is top-down DP.", "similarity": 0.8,
     "doc_id": "d2", "category": "lecture_notes"},
    # A row with no id is still prompt text; it is only missing from provenance.
    {"chunk_text": "Bellman equations.", "similarity": 0.705},
]

#: The block the quiz's own retrieval produced for CATALOG + ROWS, spelled out,
#: with the passages labelled by kind (Trov #182 item 5 / F7). These rows carry
#: no provenance columns, so the base reads each as not course material and
#: the label says so: a classmate's upload, not the course's own material.
EXPECTED_BLOCK = (
    "COURSE CATALOG (official BU course data):\n\n" + CATALOG + "\n\n"
    "RETRIEVED COURSE CONTEXT (semantically relevant to this question):\n"
    + RAG_LABELLED_ATTRIBUTION + "\n"
    + KIND_HEADERS["class_upload"] + "\n"
    + wrap_untrusted(
        "[1] (relevance 0.91)\nDynamic programming stores subproblem answers.\n\n"
        "[2] (relevance 0.80)\nMemoization is top-down DP.\n\n"
        "[3] (relevance 0.70)\nBellman equations.",
        source=KIND_SOURCES["class_upload"],
    )
)


@pytest.fixture
def index(monkeypatch):
    """The base's three reads: the catalog, the retrieval, the coverage count."""
    seen: dict = {}

    def install(rows, *, catalog=CATALOG, failed=False, total=0):
        def retrieve(query, course_id=None, k=5, *_a, **kw):
            seen.update(query=query, course_id=course_id, k=k, **kw)
            return Retrieval(chunks=[dict(r) for r in rows], failed=failed)

        tbl = MagicMock()
        tbl.select_with_count.return_value = ([], total)
        monkeypatch.setattr("services.tutor._get_catalog_chunk", lambda code: catalog)
        monkeypatch.setattr("services.rag_service.retrieve_chunks_detailed", retrieve)
        monkeypatch.setattr("services.grounding.passages.table", lambda name: tbl)
        seen["table"] = tbl
        return seen

    return install


def _material(**kw):
    return _course_material(
        "course-uuid", "dynamic programming",
        course=CourseRow(code="CAS CS 330", name="Algorithms"), user_id="user_1", **kw,
    )


def test_the_block_is_byte_identical_to_the_quizs_own_retrieval(index):
    seen = index(ROWS)

    m = _material()

    assert m.block == EXPECTED_BLOCK
    assert m.chunk_ids == ("c1", "c2")
    assert m.k_chunks == 3
    assert m.has_catalog is True
    assert m.bu_code == "CAS CS 330"
    assert (m.course_chunks, m.retrieval_failed, m.resolution_failed) == (None, False, False)
    # Trov #175: each passage carries its kind. These rows carry none of
    # `match_course_chunks`' provenance columns, so none is course material,
    # and the questions written from them would be practice.
    assert m.passages == (
        {"id": "c1", "text": "Dynamic programming stores subproblem answers.", "source_kind": "class_upload"},
        {"id": "c2", "text": "Memoization is top-down DP.", "source_kind": "class_upload"},
        {"id": None, "text": "Bellman equations.", "source_kind": "class_upload"},
    )
    assert m.key_source == "not_course_material"
    # The quiz's profile, for the student taking it, on the pre-read row:
    # no `courses` read, and no coverage count when chunks came back.
    assert (seen["query"], seen["course_id"], seen["k"], seen["user_id"]) == (
        "dynamic programming", "CAS CS 330", _RAG_K, "user_1")
    assert seen["own_only"] is False
    seen["table"].select_with_count.assert_not_called()


def test_the_profile_is_the_quizs_read():
    read = grounding.profiles.quiz("dp").passages
    assert (read.k, read.include_catalog, read.include_shared, read.coverage) == (_RAG_K, True, True, True)


def test_nothing_retrieved_counts_coverage_for_e8(index):
    seen = index([], catalog="", total=0)

    m = _material()

    assert (m.block, m.k_chunks, m.has_catalog, m.course_chunks) == ("", 0, False, 0)
    assert 'uploader_id.eq."user_1"' in seen["table"].select_with_count.call_args.kwargs["filters"]["or"]


def test_a_failed_retrieval_is_reported_with_the_catalog_kept(index):
    index([], failed=True, total=12)

    m = _material()

    assert m.retrieval_failed is True
    assert m.block == "COURSE CATALOG (official BU course data):\n\n" + CATALOG
    assert m.course_chunks == 12


def test_no_code_and_a_failed_lookup_keep_their_materials(index):
    index(ROWS)
    assert _course_material("c", "dp", course=CourseRow()) is _EMPTY_MATERIAL
    assert _course_material("c", "dp", course=CourseRow(failed=True)) is _UNKNOWN_MATERIAL
