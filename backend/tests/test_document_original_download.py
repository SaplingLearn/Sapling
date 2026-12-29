"""GET /api/documents/doc/{id}/original and the Library's has_original (#1087
step 6): owner-only, 404 for every "no" (never 403), a safe 503 on a store
failure, and headers that never let an uploaded file render as a page on the
app's origin.
"""
from __future__ import annotations

import asyncio

import pytest
from fastapi.testclient import TestClient

import routes.document_originals as route
from main import app
from services import blob_store
from services.blob_store import BlobStoreError, MemoryBlobStore
from services.documents import library, original_access, originals
from tests.originals_fakes import install

client = TestClient(app)

DATA = b"%PDF-1.4 week 3 slides"
SHA = originals.sha256_hex(DATA)
URL = "/api/documents/doc/doc-1/original"

pytestmark = [pytest.mark.usefixtures("no_sync_db_on_loop")]


@pytest.fixture
def db(monkeypatch):
    return install(monkeypatch, originals, library, original_access)


@pytest.fixture
def store():
    s = MemoryBlobStore()
    blob_store.use(s)
    yield s
    blob_store.use(None)


@pytest.fixture
def session(monkeypatch):
    who = {"user": "u1"}
    monkeypatch.setattr(route, "get_session_user_id", lambda request: who["user"])
    return who


def _put(db, *, school="school-1", data=DATA, mime="application/pdf"):
    sha = originals.put_original(school_id=school, sha256=originals.sha256_hex(data),
                                 data=data, mime_type=mime)
    assert sha
    return sha


@pytest.fixture
def stored(db, store, session):
    _put(db)
    db.doc("doc-1", blob_sha256=SHA, file_name="Week 3 – slides.pdf")
    return db


def test_the_owner_gets_the_bytes_with_safe_headers(stored):
    r = client.get(URL)
    assert r.status_code == 200
    assert r.content == DATA
    assert r.headers["content-type"] == "application/pdf"
    assert r.headers["content-disposition"] == (
        "inline; filename*=UTF-8''Week%203%20%E2%80%93%20slides.pdf")
    assert r.headers["cache-control"] == "private, no-store"
    assert r.headers["x-content-type-options"] == "nosniff"


def test_the_ownership_read_is_the_librarys(stored):
    client.get(URL)
    reads = [c for c in stored.calls if c[0] == "documents"]
    assert reads and not reads[0][2]  # as the student, not the service role


def test_another_user_gets_404(stored, session):
    session["user"] = "u2"
    r = client.get(URL)
    assert r.status_code == 404
    assert r.json()["detail"] == "Original not found."


def test_no_object_store_is_404_and_reads_nothing(stored):
    blob_store.use(None)
    calls = len(stored.calls)
    assert client.get(URL).status_code == 404
    assert stored.calls[calls:] == []


def test_a_document_without_an_original_is_404(db, store, session):
    db.doc("doc-1")
    assert client.get(URL).status_code == 404


def test_a_document_in_the_trash_is_404(stored):
    stored.rows["documents"][0]["deleted_at"] = "2026-12-01T00:00:00+00:00"
    assert client.get(URL).status_code == 404


def test_an_original_no_longer_stored_is_404(stored, store):
    store.objects.clear()
    stored.rows["document_blobs"].clear()
    assert client.get(URL).status_code == 404


def test_a_missing_document_is_404(stored):
    assert client.get("/api/documents/doc/nope/original").status_code == 404


def test_a_store_failure_is_a_safe_503(stored, store, monkeypatch):
    def boom(key):
        raise BlobStoreError("R2 GET answered 500 secret-ish-detail")
    monkeypatch.setattr(store, "get", boom)
    r = client.get(URL)
    assert r.status_code == 503
    assert "secret" not in r.text and "R2" not in r.text
    assert r.json()["detail"] == original_access.OriginalUnavailable.DETAIL


def test_a_database_failure_is_a_safe_503(stored):
    stored.fail.add(("document_blobs", "select"))
    r = client.get(URL)
    assert r.status_code == 503
    assert "failed (test)" not in r.text


@pytest.mark.parametrize("mime,expected_type", [
    ("text/html", "text/html"),
    ("image/svg+xml", "image/svg+xml"),
    ("application/xml", "application/xml"),
    ("text/xml; charset=utf-8", "text/xml"),
    ("application/vnd.openxmlformats-officedocument.wordprocessingml.document",
     "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    ("text/html\r\nSet-Cookie: x=1", "application/octet-stream"),
])
def test_risky_types_are_attachments(db, store, session, mime, expected_type):
    data = b"<html><script>alert(1)</script></html>"
    sha = _put(db, data=data, mime=mime)
    db.doc("doc-1", blob_sha256=sha, file_name="page.html")
    r = client.get(URL)
    assert r.status_code == 200
    assert r.headers["content-disposition"].startswith("attachment; ")
    assert r.headers["content-type"].split(";")[0] == expected_type
    assert r.headers["x-content-type-options"] == "nosniff"


@pytest.mark.parametrize("mime", ["application/pdf", "image/png", "image/jpeg"])
def test_rendered_types_are_inline(mime):
    assert original_access.response_headers("a.pdf", mime)["Content-Disposition"].startswith(
        "inline; ")


def test_a_document_moved_to_another_school_still_opens(db, store, session):
    _put(db, school="school-1")
    db.doc("doc-1", blob_sha256=SHA, offering_id="off-other")  # now school-2's course
    r = client.get(URL)
    assert r.status_code == 200 and r.content == DATA


def test_its_own_school_is_preferred(db, store, session):
    _put(db, school="school-2")
    _put(db, school="school-1")
    db.doc("doc-1", blob_sha256=SHA)
    found = originals.find_original_sync(SHA, prefer_scope="school-1")
    assert found and found.school_scope == "school-1"
    assert client.get(URL).content == DATA


# ── has_original on the Library list ───────────────────────────────────────


def _list():
    return {d["id"]: d["has_original"] for d in asyncio.run(library.list_user_documents("u1"))}


def test_has_original_is_true_only_where_the_bytes_are_held(db, store):
    _put(db)
    db.doc("kept", blob_sha256=SHA)
    db.doc("gone", blob_sha256="f" * 64)  # taken down or collected
    db.doc("none")
    db.doc("trashed", blob_sha256=SHA, deleted_at="2026-12-01T00:00:00+00:00")
    db.doc("other-user", blob_sha256=SHA, user_id="u2")
    assert _list() == {"kept": True, "gone": False, "none": False}


def test_has_original_is_false_and_reads_nothing_without_an_object_store(db, store):
    _put(db)
    db.doc("kept", blob_sha256=SHA)
    blob_store.use(None)
    calls = len(db.calls)
    assert _list() == {"kept": False}
    assert not any(name == "document_blobs" for name, *_ in db.calls[calls:])


def test_has_original_failure_still_lists(db, store):
    _put(db)
    db.doc("kept", blob_sha256=SHA)
    db.fail.add(("document_blobs", "select"))
    assert _list() == {"kept": False}


# ── GET .../view: what the document page opens on ────────────────────────────

VIEW = "/api/documents/doc/doc-1/view"


@pytest.fixture
def notes(monkeypatch):
    from unittest.mock import AsyncMock

    progress = AsyncMock(return_value="none")
    monkeypatch.setattr(original_access.note_progress, "progress", progress)
    return progress


def test_a_kept_pdf_is_shown_as_the_file(stored, notes):
    stored.rows["documents"][0]["extracted_text"] = "Volume."
    notes.return_value = "unfinished"
    r = client.get(VIEW)
    assert r.status_code == 200
    assert r.json() == {
        "document_id": "doc-1", "file_name": "Week 3 – slides.pdf", "kind": "file",
        "media_type": "application/pdf", "has_file": True, "text": None, "notes": "unfinished",
    }


def test_a_kept_file_no_browser_draws_is_shown_as_its_text(db, store, session, notes):
    sha = _put(db, data=b"PK", mime="application/vnd.ms-powerpoint")
    db.doc("doc-1", blob_sha256=sha, extracted_text="Volume.")
    got = client.get(VIEW).json()
    assert (got["kind"], got["has_file"], got["text"]) == ("text", True, "Volume.")


def test_an_upload_whose_file_was_not_kept_is_shown_as_its_text(db, store, session, notes):
    db.doc("doc-1", extracted_text="Volume.")
    got = client.get(VIEW).json()
    assert (got["kind"], got["has_file"], got["text"]) == ("text", False, "Volume.")


def test_a_page_made_in_sapling_opens_on_its_notes(db, store, session, notes):
    db.doc("doc-1", file_name="New Document")
    notes.return_value = "ready"
    got = client.get(VIEW).json()
    assert (got["kind"], got["text"], got["notes"]) == ("notes", None, "ready")


def test_a_lookup_that_fails_falls_back_to_the_text(stored, notes):
    stored.rows["documents"][0]["extracted_text"] = "Volume."
    stored.fail.add(("document_blobs", "select"))
    got = client.get(VIEW).json()
    assert (got["kind"], got["has_file"], got["text"]) == ("text", False, "Volume.")


def test_the_view_of_someone_elses_document_is_404(stored, session, notes):
    session["user"] = "u2"
    assert client.get(VIEW).status_code == 404
