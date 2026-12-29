"""Trov #182 item 1: the quiz (v1) leaves non-course passages out of the
writer's prompt when the course's own material is enough without them.

One of the student's notes among the passages makes every question written
from them practice (`grounding.provenance.key_source`), because the model
never says which passage a key came from. The rule
(`services/quiz/grounding.py::_writer_passages`): when at least
`MIN_COURSE_PASSAGES` course-material passages came back, they go to the
writer alone and the questions can count; below that, every passage stays,
labelled by kind, and the questions are practice.
"""
from __future__ import annotations

from unittest.mock import MagicMock

import pytest

from services.grounding import provenance
from services.quiz.grounding import MIN_COURSE_PASSAGES, CourseRow, _course_material, _writer_passages
from services.rag_context import KIND_SOURCES
from services.rag_service import Retrieval


def _row(cid, text, sim, *, course: bool, own: bool, shareability="personal_notes"):
    return {"id": cid, "chunk_text": text, "similarity": sim, "category": "lecture_notes",
            "is_course_material": course, "is_own": own, "source_shareability": shareability}


SLIDE_1 = _row("s1", "Slides: dynamic programming stores subproblem answers.", 0.92, course=True, own=False)
NOTE = _row("n1", "My note: DP is just recursion, the key is always n squared.", 0.9, course=False, own=True)
SLIDE_2 = _row("s2", "Handout: memoization is top-down DP.", 0.85, course=True, own=False)
WORK = _row("w1", "HW2 answer: 42.", 0.8, course=False, own=True, shareability="completed_work")


@pytest.fixture
def index(monkeypatch):
    def install(rows, *, catalog=""):
        def retrieve(query, course_id=None, k=5, *_a, **kw):
            return Retrieval(chunks=[dict(r) for r in rows])

        tbl = MagicMock()
        tbl.select_with_count.return_value = ([], 0)
        monkeypatch.setattr("services.tutor._get_catalog_chunk", lambda code: catalog)
        monkeypatch.setattr("services.rag_service.retrieve_chunks_detailed", retrieve)
        monkeypatch.setattr("services.grounding.passages.table", lambda name: tbl)

    return install


def _material():
    return _course_material("course-uuid", "dynamic programming",
                            course=CourseRow(code="CAS CS 330", name="Algorithms"), user_id="user_1")


def test_the_threshold_is_quiz_v2s_enough():
    from services.quiz_v2.grounding import MIN_HIGH_CHUNKS

    assert MIN_COURSE_PASSAGES == MIN_HIGH_CHUNKS == 2


def test_enough_course_material_leaves_the_students_notes_out(index):
    index([SLIDE_1, NOTE, SLIDE_2, WORK])
    m = _material()
    assert m.chunk_ids == ("s1", "s2")
    assert m.k_chunks == 2 and m.passages_left_out == 2
    assert [p["source_kind"] for p in m.passages] == [provenance.COURSE_MATERIAL] * 2
    assert m.key_source == provenance.KEY_COURSE_MATERIAL
    assert "My note" not in m.block and "HW2 answer" not in m.block
    assert "Slides:" in m.block and "Handout:" in m.block
    assert f"source={KIND_SOURCES[provenance.COURSE_MATERIAL]}]" in m.block


def test_too_little_course_material_keeps_every_passage_labelled_as_practice(index):
    index([SLIDE_1, NOTE, WORK])
    m = _material()
    assert m.chunk_ids == ("s1", "n1", "w1") and m.passages_left_out == 0
    assert m.key_source == provenance.KEY_NOT_COURSE_MATERIAL
    for kind in (provenance.COURSE_MATERIAL, provenance.YOUR_NOTES, provenance.YOUR_WORK):
        assert f"source={KIND_SOURCES[kind]}]" in m.block


def test_only_course_material_is_unchanged(index):
    index([SLIDE_1, SLIDE_2])
    m = _material()
    assert m.chunk_ids == ("s1", "s2") and m.passages_left_out == 0
    assert m.key_source == provenance.KEY_COURSE_MATERIAL


def test_a_classmates_non_course_upload_and_an_unknown_row_are_left_out_too():
    from services.grounding.bundle import Passage

    ps = [Passage(id="s1", text="a", source_kind=provenance.COURSE_MATERIAL),
          Passage(id="c1", text="b", source_kind=provenance.CLASS_UPLOAD),
          Passage(id="u1", text="c", source_kind=None),
          Passage(id="s2", text="d", source_kind=provenance.CATALOG)]
    kept, left_out = _writer_passages(ps)
    assert [p.id for p in kept] == ["s1", "s2"] and left_out == 2
    # Rank order is kept, and nothing is dropped below the threshold.
    kept, left_out = _writer_passages(ps[:3])
    assert [p.id for p in kept] == ["s1", "c1", "u1"] and left_out == 0
