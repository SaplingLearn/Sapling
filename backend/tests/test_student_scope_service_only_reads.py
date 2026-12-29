"""Reads a student-scoped request makes of what a student's token cannot read.

Every request runs as the student (db/scope.py, Trov #199). Three request
paths still read rows or columns `authenticated` holds no grant on, and each
swallowed the refusal, so the feature degraded silently instead of failing:

* the quiz's results block (`quiz_learning._servable_due_count`) builds Study's
  due queue (`learning/review.py`), whose item pick reads `check_items`, a
  service-only course asset (spec §13 A148): the count came back "unreadable";
* a scope="documents" passage read (`rag_service.retrieve_document_chunks`:
  study-guide sections, quiz v2, tutor attachments) reads the
  `course_chunk_sources` ledger (service-only), `course_chunks.embedding` and
  `visibility`/`uploader_id` (not in the student's five columns): every read
  failed and the generators lost their passages;
* the quiz v2 source drawer (`quiz_v2/passages.py`) asked for `doc_id`, which
  is not one of the student's five `course_chunks` columns: every drawer came
  back empty.

The first two now run as the service role (the reader's rule is applied in
code); the drawer asks only for the student's columns and RLS decides.
"""

from __future__ import annotations

from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from db import scope as db_scope
from learning import review
from services import rag_service
from services.quiz_v2 import passages as quiz_v2_passages

USER = "user-scope-reads"
#: What `authenticated` may SELECT on course_chunks (the column grant).
STUDENT_CHUNK_COLUMNS = {"id", "course_id", "chunk_text", "category", "created_at"}


class _Recorder:
    """A `table()` stand-in noting, per read, the table, the columns and
    whether it ran in the service scope."""

    def __init__(self, rows: dict[str, list[dict]] | None = None) -> None:
        self.rows = rows or {}
        self.calls: list[tuple[str, str, bool]] = []

    def __call__(self, name: str):
        handle = MagicMock()

        def select(columns="*", *_a, **_k):
            self.calls.append((name, columns, db_scope.in_service_scope()))
            return [dict(r) for r in self.rows.get(name, [])]

        handle.select.side_effect = select
        return handle


def test_the_review_queue_picks_its_check_item_as_service():
    """`_Selector.item` reads the concept's bank (`check_items`) as service, so
    the quiz's results block sees Study's real due count."""
    seen: list[bool] = []

    def fake_list_items(course_id, key):
        seen.append(db_scope.in_service_scope())
        return []

    concept = SimpleNamespace(
        node={"id": "n1", "course_id": "c1", "concept_name": "Recursion"},
        row={}, band="novice", stability=1.0, last_review_at=None,
    )
    with (
        patch.object(review, "list_items", fake_list_items),
        patch.object(review, "seen_hashes", lambda u: set()),
        patch.object(review, "revealed_hashes", lambda u: set()),
        patch.object(review, "reported_hashes", lambda u: set()),
        patch.object(review, "familiarity_for", lambda *a: None),
    ):
        out = review._Selector(USER, set(), {}).item(concept, datetime.now(timezone.utc))

    assert out is None  # an empty bank: nothing to serve
    assert seen == [True]
    assert not db_scope.in_service_scope()


def test_a_documents_passage_read_runs_its_three_reads_as_service(monkeypatch):
    rec = _Recorder({
        "course_chunk_sources": [{"chunk_id": "ch1", "doc_id": "d1"}],
        "course_chunks": [{"id": "ch1", "embedding": "[1,0]", "course_id": "c1",
                           "chunk_text": None, "visibility": "private", "uploader_id": USER}],
    })
    monkeypatch.setattr(rag_service, "table", rec)
    monkeypatch.setattr(rag_service, "_embed_query", lambda q: [1.0, 0.0])

    got = rag_service.retrieve_document_chunks("q", ["d1"], user_id=USER)

    assert not got.failed, got
    assert [c["id"] for c in got.chunks] == ["ch1"]
    reads = {(name, service) for name, _cols, service in rec.calls}
    assert reads == {("course_chunk_sources", True), ("course_chunks", True)}, rec.calls
    assert not db_scope.in_service_scope()


def test_chunks_for_ids_still_applies_the_named_readers_rule_as_service(monkeypatch):
    """Service scope bypasses RLS, so the rule in code is what keeps a
    classmate's private row out."""
    rec = _Recorder({
        "course_chunks": [
            {"id": "mine", "course_id": "c1", "chunk_text": None, "visibility": "private", "uploader_id": USER},
            {"id": "theirs", "course_id": "c1", "chunk_text": None, "visibility": "private", "uploader_id": "u2"},
            {"id": "class", "course_id": "c1", "chunk_text": None, "visibility": "shared", "uploader_id": "u2"},
        ],
        "course_chunk_contributors": [],
    })
    monkeypatch.setattr(rag_service, "table", rec)

    got = rag_service.chunks_for_ids(["mine", "theirs", "class"], user_id=USER)

    assert [r["id"] for r in got] == ["mine", "class"]
    assert rec.calls and all(service for _n, _c, service in rec.calls), rec.calls


def test_the_quiz_v2_drawer_asks_only_for_the_students_chunk_columns(monkeypatch):
    rec = _Recorder({"course_chunks": []})
    monkeypatch.setattr(quiz_v2_passages, "table", rec)

    quiz_v2_passages.passages_for_item({"source_json": {"kind": "material", "chunk_ids": ["ch1"]}})

    [(name, columns, service)] = rec.calls
    assert name == "course_chunks" and service is False
    assert set(columns.split(",")) <= STUDENT_CHUNK_COLUMNS, columns
