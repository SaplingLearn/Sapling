"""Shared by the document indexing tests (#927)."""

from dataclasses import dataclass

import pytest

from services import document_indexing as di
from services.chunk_origin import ChunkOrigin
from services.encryption import encrypt_if_present


TEXT = "Gradient descent minimises a loss. " * 60


def _match_one(row, col, op, val):
    cur = row.get(col)
    if op == "eq":
        return cur is not None and str(cur) == val
    if op == "neq":
        return str(cur) != val
    if op == "is":
        return cur is None if val == "null" else str(cur).lower() == val
    if op == "in":
        return str(cur) in val.strip("()").split(",")
    if op == "lt":
        return cur is not None and str(cur) < val
    raise AssertionError(f"filter op {op!r} not modelled")


def _matches(row, filters):
    for key, cond in (filters or {}).items():
        if key == "or":
            parts = [p.split(".", 2) for p in cond.strip("()").split(",")]
            if not any(_match_one(row, c, o, v) for c, o, v in parts):
                return False
            continue
        op, _, val = cond.partition(".")
        if not _match_one(row, key, op, val):
            return False
    return True


class FakeDB:
    def __init__(self):
        self.documents: dict[str, dict] = {}
        self.updates: list[tuple[dict, dict]] = []

    def table(self, name):
        db = self

        class _T:
            def select(self, columns="*", filters=None, limit=None, **_):
                if name == "courses":
                    return [{"id": "course-1", "course_code": "CAS CS 132",
                             "owner_user_id": getattr(db, "course_owner", None)}]
                rows = [dict(r) for r in db.documents.values() if _matches(r, filters)]
                return rows[:limit] if limit else rows

            def update(self, data, filters, *, prefer_return_minimal=False):
                assert name == "documents"
                db.updates.append((dict(data), dict(filters)))
                hit = [r for r in db.documents.values() if _matches(r, filters)]
                for r in hit:
                    r.update(data)
                return [] if prefer_return_minimal else [dict(r) for r in hit]

        return _T()


@dataclass
class _Chunks:
    upserted: int
    total: int
    embedding_disabled: bool = False
    embed_error: str | None = None
    chunk_ids: tuple = ()


@pytest.fixture
def db(monkeypatch):
    fake = FakeDB()
    monkeypatch.setattr(di, "table", fake.table)
    monkeypatch.setattr(di, "offering_course_id", lambda off: "course-1")
    monkeypatch.setattr(di, "chunk_origin", lambda off: ChunkOrigin(f"term-of-{off}", "bu"))
    monkeypatch.setattr(di, "_BACKOFF_SECONDS", (0, 0))
    monkeypatch.setattr(di, "_observe_course_relevance", lambda *a, **k: None)
    fake.sources = []
    fake.withdrawn = []
    fake.stale = []
    fake.stale_ok = True
    monkeypatch.setattr(di, "withdraw_stale_chunks",
                        lambda row, partition, keep: fake.stale.append(
                            (row["id"], partition, tuple(keep))) or fake.stale_ok)
    monkeypatch.setattr(di, "record_sources",
                        lambda ids, doc_id: fake.sources.append((tuple(ids), doc_id)))
    monkeypatch.setattr(di, "withdraw_document_chunks",
                        lambda doc_id, user_id: fake.withdrawn.append((doc_id, user_id)))
    return fake


@pytest.fixture
def events(monkeypatch):
    seen = []
    monkeypatch.setattr(
        di, "log_event", lambda event_type, **kw: seen.append((event_type, kw))
    )
    return seen


@pytest.fixture
def visibility(monkeypatch):
    seen = {}

    def fake(user_id, *, shareability, confidence, screen, private_course=False, source=None):
        seen.update(user_id=user_id, shareability=shareability, confidence=confidence,
                    screen=screen, private_course=private_course, source=source)
        return "private" if private_course else "shared"

    monkeypatch.setattr(di, "decide_visibility", fake)
    return seen


def _rag(monkeypatch, *results):
    """Script successive rag_service results; an Exception entry is raised."""
    calls = []
    queue = list(results)

    def fake(course_code, doc_id, uploader_id, chunks, *, visibility, category, origin):
        calls.append(dict(course_code=course_code, doc_id=doc_id,
                          uploader_id=uploader_id, n_chunks=len(chunks),
                          visibility=visibility, category=category, origin=origin))
        item = queue.pop(0) if len(queue) > 1 else queue[0]
        if isinstance(item, Exception):
            raise item
        return item

    monkeypatch.setattr(di, "index_document_chunks_detailed", fake)
    return calls


def _doc(db, doc_id="doc-1", **over):
    row = {
        "id": doc_id, "user_id": "u1", "offering_id": "off-1",
        "category": "lecture_notes", "shareability": "course_material",
        "shareability_confidence": 0.91,
        "extracted_text": encrypt_if_present(TEXT),
        "summary": encrypt_if_present("an abstract"),
        "deleted_at": None,
        "index_status": "pending", "index_attempts": 0,
        "index_leased_at": None, "index_chunk_count": None, "index_error": None,
        # documents.source (20261212223706_mcp_connect.sql): NOT NULL DEFAULT 'app'.
        "source": "app",
    }
    row.update(over)
    db.documents[doc_id] = row
    return row
