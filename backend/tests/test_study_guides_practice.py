"""Whether a guide's check questions count (services/study_guides/practice.py,
Trov #176).

Only a guide written from course material alone moves mastery: every one of
its document sources must be course material under the share rule (the
stored label, its confidence at the share floor, no stored screen reason).
One of the student's own notes, an unreadable source, or no document at all
makes it practice.
"""
from __future__ import annotations

import pytest

from models.study_guide import GuideContent, Source
from models.study_guide import QUIZ_HISTORY_SOURCE
from services.study_guides import practice

ME = "user_practice_me"


def _content(*doc_ids: str, history: bool = False) -> GuideContent:
    sources = [Source(id=f"document:{d}", name=f"{d}.pdf", kind="PDF") for d in doc_ids]
    if history:
        sources.append(Source(id=QUIZ_HISTORY_SOURCE, name="Quiz history", kind="Sapling"))
    return GuideContent(title="Guide", sources=sources)


def _doc(doc_id: str, **over) -> dict:
    return {"id": doc_id, "shareability": "course_material", "shareability_confidence": 0.9,
            "share_block_reason": None, **over}


class _Docs:
    def __init__(self, rows, *, fail=False):
        self.rows, self.fail, self.filters = rows, fail, None

    def __call__(self, name):
        assert name == "documents"
        return self

    def select(self, columns, *, filters):
        self.filters = filters
        if self.fail:
            raise RuntimeError("down")
        return self.rows


@pytest.fixture
def docs(monkeypatch):
    def install(rows, **kw):
        handle = _Docs(rows, **kw)
        monkeypatch.setattr(practice, "table", handle)
        return handle
    return install


def test_every_source_course_material_counts(docs):
    handle = docs([_doc("d1"), _doc("d2")])
    assert practice.checks_count(ME, _content("d1", "d2", history=True)) is True
    # only the student's own documents are read
    assert handle.filters["user_id"] == f"eq.{ME}"


@pytest.mark.parametrize("bad", [
    {"shareability": "personal_notes"},
    {"shareability": "completed_work"},
    {"shareability_confidence": 0.4},
    {"shareability_confidence": None},
    {"share_block_reason": "student_authored:own_notes"},
    # a document Claude wrote through the MCP (documents.source)
    {"source": "mcp"},
])
def test_one_source_that_is_not_course_material_makes_it_practice(docs, bad):
    docs([_doc("d1"), _doc("d2", **bad)])
    assert practice.checks_count(ME, _content("d1", "d2")) is False


def test_a_source_that_cannot_be_read_is_practice(docs):
    docs([_doc("d1")])  # d2 is not the student's, or gone
    assert practice.checks_count(ME, _content("d1", "d2")) is False


def test_a_failed_read_is_practice_never_an_error(docs):
    docs([], fail=True)
    assert practice.checks_count(ME, _content("d1")) is False


def test_a_guide_with_no_document_is_practice(docs):
    handle = docs([])
    assert practice.checks_count(ME, _content(history=True)) is False
    assert handle.filters is None  # nothing to read


def test_document_ids_keep_order_and_drop_duplicates():
    assert practice.document_ids(_content("b", "a", "b", history=True)) == ["b", "a"]
