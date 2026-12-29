"""Where a tutor turn's passages came from (#635): the turn's `sources` and
the activity trail's passages row.

A shared chunk's `doc_id` is only its last writer, so whose it is comes from
the documents that produced it. A passage that is not from one of the reader's
own live documents is its category and nothing else.

The trail used to read `course_chunks.doc_id` as the student, a column a
student's token cannot select, so every read was refused and the student's own
files were never named.
"""
from __future__ import annotations

import json
from unittest.mock import MagicMock

import pytest

from db import scope as db_scope
from services import passage_sources as module
from services.passage_sources import passage_sources

READER = "reader"
CHUNKS = [
    {"id": "k1", "category": "slides", "chunk_text": "secret text", "similarity": 0.9},
    {"id": "k2", "category": "lecture_notes", "chunk_text": "t"},
    {"id": "k3", "category": "reading", "chunk_text": "t"},
    {"id": "k4", "category": "catalog", "chunk_text": "t"},
    {"category": "slides", "chunk_text": "t"},
]


class _Db:
    """`table()` over fixed rows. `documents` answers as RLS and the filters
    do: only the reader's own live rows."""

    def __init__(self, ledger, rows, *, fail=()):
        self.ledger, self.rows, self.fail = ledger, rows, fail
        self.calls: list[tuple[str, bool]] = []
        self.documents_filters: dict = {}

    def __call__(self, name):
        def select(_columns, *, filters):
            self.calls.append((name, db_scope.in_service_scope()))
            if name in self.fail:
                raise RuntimeError("down")
            if name == "documents":
                self.documents_filters = filters
                return [{"id": d, "file_name": f"{d}.pdf"} for d in ("mine-a", "mine-b") if d in filters["id"]]
            return self.ledger if name == "course_chunk_sources" else self.rows

        return MagicMock(select=select)


@pytest.fixture
def db(monkeypatch):
    fake = _Db(
        ledger=[
            {"chunk_id": "k1", "doc_id": "theirs"},
            {"chunk_id": "k1", "doc_id": "mine-a"},
            {"chunk_id": "k3", "doc_id": "theirs"},
        ],
        rows=[
            # both uploaded k1; the classmate was the last writer
            {"id": "k1", "doc_id": "theirs", "chunk_index": 7},
            # older than the ledger: only the row says who made it
            {"id": "k2", "doc_id": "mine-b", "chunk_index": 0},
            {"id": "k3", "doc_id": "theirs", "chunk_index": 2},
            {"id": "k4", "doc_id": None, "chunk_index": 0},
        ],
    )
    monkeypatch.setattr(module, "table", fake)
    return fake


def test_only_the_readers_own_document_is_named(db):
    got = passage_sources(CHUNKS, READER)
    assert got == [
        # theirs too, so it is named; the stored position is the classmate's, so it is not given
        {"category": "slides", "doc_id": "mine-a", "file_name": "mine-a.pdf"},
        {"category": "lecture_notes", "doc_id": "mine-b", "file_name": "mine-b.pdf", "chunk_index": 0},
        {"category": "reading"},
        {"category": "catalog"},
        {"category": "slides"},
    ]
    assert "theirs" not in json.dumps(got) and "secret text" not in json.dumps(got)


def test_whose_a_document_is_gets_decided_as_the_student(db):
    """doc_id and the ledger are not the student's columns, so those two reads
    are the service's; the ownership read is the student's own."""
    passage_sources(CHUNKS, READER)
    assert dict(db.calls) == {"course_chunks": True, "course_chunk_sources": True, "documents": False}
    assert db.documents_filters["user_id"] == f"eq.{READER}"
    assert db.documents_filters["deleted_at"] == "is.null"


@pytest.mark.parametrize("down", ["course_chunks", "course_chunk_sources", "documents"])
def test_a_failed_read_names_no_document_and_never_raises(db, down):
    db.fail = (down,)
    assert passage_sources(CHUNKS, READER) == [{"category": c["category"]} for c in CHUNKS]


def test_nothing_to_name_reads_nothing(db):
    assert passage_sources([], READER) == []
    assert passage_sources([{"category": "slides"}], READER) == [{"category": "slides"}]
    assert db.calls == []
