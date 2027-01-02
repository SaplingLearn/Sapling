"""POST /api/documents/doc/{id}/original (services/documents/attach.py):
adding the file to an older document. The upload's own type, size and
blocklist rules; only the owner's live document with a course and no file;
one conditional service write; nothing extracted.
"""
from __future__ import annotations

import asyncio
import io
import zipfile

import pytest
from fastapi.testclient import TestClient

import routes.document_originals as route
from main import app
from services import abuse_limits, blob_store, events_service
from services.blob_store import MemoryBlobStore
from services.documents import attach, intake, library, original_access, originals, thumbnails
from services.documents.errors import OriginalBlocked, OriginalConflict
from services.request_limits import claim_rate_limit
from tests.originals_fakes import install
from tests.support.uploads import make_pdf

client = TestClient(app)
URL = "/api/documents/doc/doc-1/original"
DATA = make_pdf()
SHA = originals.sha256_hex(DATA)

pytestmark = [pytest.mark.usefixtures("no_sync_db_on_loop")]


def docx() -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("word/document.xml", "<w/>")
    return out.getvalue()


@pytest.fixture
def db(monkeypatch):
    return install(monkeypatch, originals, library, original_access, intake, attach)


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


@pytest.fixture
def events(monkeypatch):
    """The document events (the request middleware logs its own for a 4xx)."""
    seen = []

    def log(event_type, **kw):
        if event_type.startswith("document."):
            seen.append((event_type, kw))
    monkeypatch.setattr(events_service, "log_event", log)
    return seen


@pytest.fixture
def doc(db, store, session, events):
    return db.doc("doc-1", blob_sha256=None, source="app", page_count=None, summary="kept")


def post(data=DATA, name="slides.pdf", url=URL):
    return client.post(url, files={"file": (name, io.BytesIO(data), "application/octet-stream")})


def untouched(db, store):
    return store.objects == {} and db.rows["document_blobs"] == [] and all(
        d.get("blob_sha256") is None for d in db.rows["documents"])


def test_the_file_is_kept_and_linked(db, store, doc):
    r = post()
    assert r.status_code == 200, r.text
    assert r.json() == {"document_id": "doc-1", "has_original": True, "original_state": "stored",
                        "has_preview": True, "has_pages": False,
                        "original_size": len(DATA), "page_count": 2}
    row = db.rows["documents"][0]
    assert row["blob_sha256"] == SHA and row["page_count"] == 2 and row["summary"] == "kept"
    assert set(row) == set(doc)  # nothing else was written
    assert DATA not in store.objects[originals.object_key("school-1", SHA)]
    assert client.get(URL).content == DATA
    (listed,) = asyncio.run(library.list_user_documents("u1"))
    assert {k: listed[k] for k in ("original_state", "has_preview", "original_size")} == {
        "original_state": "stored", "has_preview": True, "original_size": len(DATA)}


def test_the_link_is_written_as_the_service_role(db, doc):
    post()
    assert [c for c in db.calls if c[:2] == ("documents", "update")] == [
        ("documents", "update", True)]


def test_nothing_is_extracted_and_no_classmate_text_is_read(db, doc, monkeypatch):
    monkeypatch.setattr("services.extraction_service.extract_text_from_file",
                        lambda *a, **k: pytest.fail("attach extracts nothing"))
    monkeypatch.setattr(intake, "_reusable_text", lambda *a: pytest.fail("no reuse read"))
    assert post().status_code == 200


def test_the_event_holds_ids_and_counts_only(doc, events):
    post()
    assert events == [("document.original_attached", {
        "category": "usage", "user_id": "u1",
        "payload": {"document_id": "doc-1", "offering_id": "off-a", "file_type": "pdf",
                    "byte_size": len(DATA), "page_count": 2}})]
    assert "document.original_attached" in events_service.EVENT_TAXONOMY


def test_a_file_with_no_page_count_keeps_the_stored_one(db, doc):
    doc.update(file_name="notes.docx", page_count=7)
    r = post(docx(), "notes.docx")
    assert r.status_code == 200
    assert (r.json()["page_count"], r.json()["has_preview"]) == (7, False)
    assert db.rows["documents"][0]["page_count"] == 7


def test_the_same_file_in_the_school_is_not_stored_twice(db, store, doc):
    originals.put_original(school_id="school-1", sha256=SHA, data=DATA, mime_type="application/pdf")
    assert post().status_code == 200
    assert store.puts == 1


# ── refusals before the file is read ───────────────────────────────────────


@pytest.mark.parametrize("change,status", [
    ({"user_id": "u2"}, 404),
    ({"deleted_at": "2026-12-01T00:00:00+00:00"}, 404),
    ({"blob_sha256": "f" * 64}, 409),  # also a file taken down: the hash stays
    ({"offering_id": None}, 409),
    ({"source": "mcp"}, 409),
])
def test_a_document_that_takes_no_file(db, store, doc, events, change, status, monkeypatch):
    async def unread(file):
        pytest.fail("refused before the file is read")
    monkeypatch.setattr(route, "_read_upload", unread)
    doc.update(change)
    assert post().status_code == status
    assert store.objects == {} and events == []


def test_a_missing_document_is_404(db, store, doc):
    assert post(url="/api/documents/doc/nope/original").status_code == 404
    assert untouched(db, store)


def test_no_object_store_is_503(db, doc):
    blob_store.use(None)
    r = post()
    assert r.status_code == 503 and r.json()["detail"] == attach.NOT_STORED_DETAIL


def test_past_the_hourly_budget_is_429(db, store, doc):
    limit = abuse_limits.DOCUMENT_ATTACH
    while not claim_rate_limit(f"{limit.name}:u1", limit=limit.limit,
                               window_sec=limit.window_sec).retry_after:
        pass
    calls = len(db.calls)
    assert post().status_code == 429
    assert db.calls[calls:] == [] and untouched(db, store)


# ── the upload's own file rules ────────────────────────────────────────────


@pytest.mark.parametrize("data,name", [
    (b"plain text", "notes.txt"),
    (b"not a pdf at all", "slides.pdf"),
    (docx(), "slides.pdf"),
])
def test_a_type_the_upload_refuses_is_400(db, store, doc, data, name):
    assert post(data, name).status_code == 400
    assert untouched(db, store)


def test_a_file_past_the_upload_cap_is_400(db, store, doc, monkeypatch):
    monkeypatch.setattr("routes.documents.MAX_FILE_SIZE", 64)
    r = post()
    assert r.status_code == 400 and "MB limit" in r.json()["detail"]
    assert untouched(db, store)


def test_a_body_past_the_middleware_ceiling_is_413():
    """A real document id must get the upload ceiling, not the 12 MB JSON one."""
    from services.body_limit import BodySizeLimitMiddleware

    limits = BodySizeLimitMiddleware(app, json_max_bytes=1, multipart_max_bytes=3,
                                     anonymous_multipart_max_bytes=2)

    def limit(path):
        return limits._limit_for({"type": "http", "method": "POST", "path": path, "headers": [
            (b"content-type", b"multipart/form-data; boundary=x")]})
    assert limit(URL) == 2  # no session here; the upload's own rule
    assert limit("/api/documents/upload") == 2
    for other in ("/api/documents/doc/a/b/original", "/api/documents/doc//original",
                  URL + "/x", "/x" + URL, "/api/documents/doc/doc-1/rerun"):
        assert limit(other) == 1
    r = client.post(URL, content=b"", headers={
        "content-type": "multipart/form-data; boundary=x", "content-length": str(200 * 1024 ** 2)})
    assert r.status_code == 413


def test_another_format_than_the_documents_is_400(db, store, doc):
    doc["file_name"] = "Week 3.PPTX"
    r = post()
    assert r.status_code == 400 and "PPTX" in r.json()["detail"]
    assert untouched(db, store)


@pytest.mark.parametrize("name", ["Week 3", "Week 3.v2", None])
def test_a_renamed_document_takes_any_accepted_format(doc, name):
    doc["file_name"] = name
    assert post().status_code == 200


def test_blocked_bytes_are_451(db, store, doc, events):
    db.rows["document_blob_blocks"].append({"sha256": SHA})
    r = post()
    assert r.status_code == OriginalBlocked.STATUS == 451
    assert r.json()["detail"] == OriginalBlocked.DETAIL
    assert untouched(db, store) and events == []


# ── failures and races ─────────────────────────────────────────────────────


@pytest.mark.parametrize("fail", [
    ("document_blob_blocks", "select"),  # cannot tell whether it is blocked
    ("document_blobs", "insert_ignore_duplicates"),
    ("documents", "update"),
])
def test_a_database_failure_is_a_safe_503(db, doc, events, fail):
    db.fail.add(fail)
    r = post()
    assert r.status_code == 503 and "failed (test)" not in r.text
    assert db.rows["documents"][0]["blob_sha256"] is None and events == []


def test_a_store_failure_is_503(db, store, doc):
    store.fail_puts = True
    assert post().status_code == 503
    assert untouched(db, store)


def test_two_attaches_cannot_both_win(db, store, doc):
    other = make_pdf(color="green")

    async def one(data, gate):
        found = await attach.attachable_document("doc-1", "u1")
        await gate.wait()
        return await attach.attach_original(found, filename="a.pdf", data=data,
                                            content_type="application/pdf")

    async def both():
        gate = asyncio.Event()
        runs = [asyncio.create_task(one(d, gate)) for d in (DATA, other)]
        await asyncio.sleep(0.05)
        gate.set()
        return await asyncio.gather(*runs, return_exceptions=True)

    results = asyncio.run(both())
    won = [r for r in results if isinstance(r, dict)]
    assert len(won) == 1
    assert [type(r) for r in results if not isinstance(r, dict)] == [OriginalConflict]
    winner = DATA if results[0] is won[0] else other
    assert db.rows["documents"][0]["blob_sha256"] == originals.sha256_hex(winner)


def test_a_document_deleted_meanwhile_is_404(db, doc, monkeypatch):
    real = intake.keep_original_sync

    def keep(**kw):
        doc["deleted_at"] = "2026-12-29T00:00:00+00:00"
        return real(**kw)
    monkeypatch.setattr(intake, "keep_original_sync", keep)
    assert post().status_code == 404
    assert doc["blob_sha256"] is None


def test_the_answer_agrees_with_the_library_on_the_preview_cap(doc, monkeypatch):
    monkeypatch.setattr(thumbnails, "PREVIEW_MAX_BYTES", len(DATA) - 1)
    assert post().json()["has_preview"] is False
