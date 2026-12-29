"""POST /api/admin/documents/{id}/reindex?reextract=1 (#1087 step 7): re-read
the text from the kept original, re-seal documents.extracted_text for that
row, withdraw the old text's chunks, then force the re-index.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import routes.admin_documents as admin_documents
from main import app
from services import blob_store
from services.blob_store import MemoryBlobStore
from services.document_indexing import INDEXED, INDEXING, REQUEUE_COLUMNS, IndexOutcome
from services.documents import originals, reextract
from services.encryption import bind, decrypt
from tests.originals_fakes import install

client = TestClient(app)

DATA = b"%PDF-1.4 scanned lecture notes"
SHA = originals.sha256_hex(DATA)
NEW_TEXT = "Better OCR: the chain rule composes derivatives of nested functions. " * 3
URL = "/api/admin/documents/doc-1/reindex?reextract=1"


@pytest.fixture
def db(monkeypatch):
    return install(monkeypatch, originals, reextract, admin_documents)


@pytest.fixture
def store():
    s = MemoryBlobStore()
    blob_store.use(s)
    yield s
    blob_store.use(None)


@pytest.fixture
def seen(monkeypatch):
    seen = {"extract": [], "withdrawn": [], "indexed": []}

    def extract(data, filename, content_type):
        seen["extract"].append((data, filename, content_type))
        return NEW_TEXT

    monkeypatch.setattr("services.extraction_service.extract_text_from_file", extract)
    monkeypatch.setattr(reextract, "withdraw_moved_document_chunks",
                        lambda doc_id, user_id: seen["withdrawn"].append((doc_id, user_id)))
    seen["outcome"] = IndexOutcome(INDEXED, 4)

    def index(doc_id, *, force=False, claimed=False):
        seen["indexed"].append((doc_id, force))
        return seen["outcome"]

    monkeypatch.setattr(admin_documents, "index_document", index)
    monkeypatch.setattr(admin_documents, "require_admin", lambda request: None)
    return seen


@pytest.fixture
def doc(db, store):
    originals.put_original(school_id="school-1", sha256=SHA, data=DATA, mime_type="application/pdf")
    return db.doc("doc-1", file_name="notes", blob_sha256=SHA, extracted_text="old-ciphertext",
                  index_status=INDEXED, index_attempts=1, index_leased_at=None)


def test_reextracts_reseals_and_reindexes(db, doc, seen):
    r = client.post(URL)
    assert r.status_code == 200, r.text
    assert r.json() == {"document_id": "doc-1", "status": INDEXED, "chunk_count": 4,
                        "error": None, "reextracted_chars": len(NEW_TEXT)}
    # The stored MIME type picks the extractor (a renamed file has no extension).
    assert seen["extract"] == [(DATA, "original.pdf", "application/pdf")]
    sealed = doc["extracted_text"]
    assert NEW_TEXT not in sealed
    assert decrypt(sealed, bind=bind("documents", "extracted_text", "doc-1")) == NEW_TEXT
    assert {k: doc[k] for k in REQUEUE_COLUMNS} == REQUEUE_COLUMNS
    assert seen["withdrawn"] == [("doc-1", "u1")]
    assert seen["indexed"] == [("doc-1", True)]
    (cond,) = db.ors
    assert cond.startswith(f"(index_status.neq.{INDEXING},index_leased_at.lt.")


def test_without_the_param_nothing_is_read_from_the_store(db, doc, seen, store):
    r = client.post("/api/admin/documents/doc-1/reindex")
    assert r.status_code == 200
    assert seen["extract"] == [] and doc["extracted_text"] == "old-ciphertext"
    assert "reextracted_chars" not in r.json()


def _unchanged(doc, seen):
    assert doc["extracted_text"] == "old-ciphertext"
    assert seen["indexed"] == [] and seen["withdrawn"] == []


def test_no_original_kept_is_409(db, store, seen):
    d = db.doc("doc-1", extracted_text="old-ciphertext")
    r = client.post(URL)
    assert r.status_code == 409
    assert r.json()["detail"] == reextract.OriginalMissing.NONE_KEPT
    _unchanged(d, seen)


def test_an_original_no_longer_stored_is_409(db, doc, seen, store):
    store.objects.clear()
    r = client.post(URL)
    assert r.status_code == 409
    assert r.json()["detail"] == reextract.OriginalMissing.GONE
    _unchanged(doc, seen)


def test_a_missing_or_trashed_document_is_404(db, doc, seen):
    doc["deleted_at"] = "2026-12-01T00:00:00+00:00"
    assert client.post(URL).status_code == 404
    _unchanged(doc, seen)


def test_unreadable_text_is_422(db, doc, seen, monkeypatch):
    monkeypatch.setattr("services.extraction_service.extract_text_from_file",
                        lambda *a: "  ")
    assert client.post(URL).status_code == 422
    _unchanged(doc, seen)


def test_an_extraction_failure_is_502_without_leaking(db, doc, seen, monkeypatch):
    def boom(*a):
        raise RuntimeError("tesseract exploded at /secret/path")
    monkeypatch.setattr("services.extraction_service.extract_text_from_file", boom)
    r = client.post(URL)
    assert r.status_code == 502 and "secret" not in r.text
    _unchanged(doc, seen)


def test_a_live_index_lease_is_409(db, doc, seen):
    db.busy = True
    r = client.post(URL)
    assert r.status_code == 409
    _unchanged(doc, seen)


def test_a_lost_claim_after_the_reextract_is_not_a_409(db, doc, seen):
    """The text is saved and the row queued: the sweeper finishes it."""
    seen["outcome"] = IndexOutcome(INDEXING)
    r = client.post(URL)
    assert r.status_code == 200 and r.json()["status"] == INDEXING


def test_a_failed_withdrawal_still_reindexes(db, doc, seen, monkeypatch):
    def boom(doc_id, user_id):
        raise RuntimeError("down")
    monkeypatch.setattr(reextract, "withdraw_moved_document_chunks", boom)
    assert client.post(URL).status_code == 200
    assert seen["indexed"] == [("doc-1", True)]


def test_reads_from_another_school_when_the_document_moved(db, store, seen):
    originals.put_original(school_id="school-2", sha256=SHA, data=DATA, mime_type="application/pdf")
    db.doc("doc-1", blob_sha256=SHA, extracted_text="old")
    assert client.post(URL).status_code == 200
