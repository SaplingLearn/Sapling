"""GET /api/documents/doc/{id}/pages (services/documents/office_pages.py): the
owner's Word, PowerPoint or Excel file as a PDF. Made once, kept sealed beside
the original and deleted with it, whoever wins a race; 404 for every "no", a
safe 503 on a store failure. LibreOffice itself is faked (test_office_pdf.py).
"""
from __future__ import annotations

import asyncio
import threading
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

import routes.document_originals as route
from main import app
from services import blob_store, office_pdf
from services.blob_store import BlobStoreError, MemoryBlobStore
from services.documents import (
    blob_gc,
    library,
    office_pages,
    original_access,
    originals,
    takedown,
    thumbnails,
)
from services.upload_validation import PPTX
from tests.originals_fakes import install

client = TestClient(app)
URL = "/api/documents/doc/doc-1/pages"

pytestmark = [pytest.mark.usefixtures("no_sync_db_on_loop")]

DATA = b"PK a deck"
SHA = originals.sha256_hex(DATA)
KEY = originals.pages_key("school-1", SHA)
PDF_BYTES = b"%PDF-1.7 the deck's pages"


@pytest.fixture(autouse=True)
def _forget():
    yield
    office_pages._refused.clear()
    thumbnails._undrawable.clear()
    originals._undeleted_previews.clear()


@pytest.fixture
def made(monkeypatch):
    """The files converted, and what converting one answers or raises."""
    class Converter:
        seen: list[bytes] = []
        answer: object = PDF_BYTES

    Converter.seen = []

    def convert(data, mime_type):
        Converter.seen.append(data)
        answer = Converter.answer
        if callable(answer):
            answer = answer()
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(office_pdf, "available", lambda: True)
    monkeypatch.setattr(office_pdf, "convert", convert)
    return Converter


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


def put(mime=PPTX, data=DATA, school="school-1"):
    originals.put_original(school_id=school, sha256=originals.sha256_hex(data), data=data, mime_type=mime)


@pytest.fixture
def stored(monkeypatch, store, session, made):
    db = install(monkeypatch, originals, library, original_access, blob_gc, takedown)
    put()
    db.doc("doc-1", blob_sha256=SHA, file_name="Week 3.final.pptx")
    return db


def test_the_owner_gets_the_pages_as_a_private_pdf(stored):
    r = client.get(URL)
    assert r.status_code == 200 and r.content == PDF_BYTES
    assert r.headers["content-type"] == "application/pdf"
    assert r.headers["cache-control"] == "private, no-store"
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["content-disposition"] == "inline; filename*=UTF-8''Week%203.final.pdf"


def test_they_are_made_once_and_kept_sealed(stored, store, made):
    assert [client.get(URL).status_code for _ in range(2)] == [200, 200]
    assert made.seen == [DATA]
    assert store.get(KEY) and b"the deck" not in store.get(KEY)
    assert originals.open_sealed(KEY) == PDF_BYTES


# ── every "no" is a 404 ────────────────────────────────────────────────────


def test_another_user_gets_404(stored, session, made):
    session["user"] = "u2"
    assert client.get(URL).status_code == 404
    assert made.seen == []


@pytest.mark.parametrize("change", [
    {"deleted_at": "2026-12-01T00:00:00+00:00"}, {"blob_sha256": None}, {"blob_sha256": "0" * 64},
])
def test_a_document_without_its_file_is_404(stored, made, change):
    stored.rows["documents"][0].update(change)
    assert client.get(URL).status_code == 404
    assert made.seen == []


def test_a_type_that_is_not_office_is_404(stored, made):
    stored.rows["document_blobs"][0]["mime_type"] = "application/pdf"
    assert client.get(URL).status_code == 404
    assert made.seen == []


def test_a_file_past_the_cap_is_404(stored, made, monkeypatch):
    monkeypatch.setattr(office_pages, "CONVERT_MAX_BYTES", len(DATA) - 1)
    assert client.get(URL).status_code == 404
    assert made.seen == []


def test_a_file_that_cannot_be_drawn_is_404_and_tried_once(stored, store, made, monkeypatch):
    made.answer = office_pdf.Unconvertible("locked")
    assert [client.get(URL).status_code for _ in range(2)] == [404, 404]
    assert len(made.seen) == 1 and store.get(KEY) is None
    later = office_pages.time.monotonic() + office_pages.REFUSED_TTL_S + 1
    monkeypatch.setattr(office_pages.time, "monotonic", lambda: later)
    made.answer = PDF_BYTES
    assert client.get(URL).status_code == 200


def test_a_server_that_cannot_convert_is_404_and_remembers_nothing(stored, made):
    made.answer = office_pdf.ConverterUnavailable("none")
    assert client.get(URL).status_code == 404
    made.answer = PDF_BYTES
    assert client.get(URL).status_code == 200


def test_a_store_failure_is_a_safe_503(stored, store, monkeypatch):
    def down(key):
        raise BlobStoreError("secret detail")
    monkeypatch.setattr(store, "get", down)
    r = client.get(URL)
    assert r.status_code == 503 and "secret" not in r.text


# ── they go with the original ──────────────────────────────────────────────


def _delete():
    originals.delete_original_sync(school_id="school-1", sha256=SHA)


def _takedown():
    takedown.take_down(SHA, reason="DMCA", admin_id="admin")


def _gc():
    old = (datetime.now(timezone.utc) - timedelta(days=400)).isoformat()
    db = originals.table
    db.rows["documents"].clear()
    db.rows["document_blobs"][0]["created_at"] = old
    blob_gc._release(dict(db.rows["document_blobs"][0]))


@pytest.mark.parametrize("remove", [_delete, _takedown, _gc])
def test_the_pages_go_with_the_original(stored, store, remove):
    assert client.get(URL).status_code == 200
    remove()
    assert store.get(KEY) is None
    assert client.get(URL).status_code == 404


@pytest.mark.parametrize("remove", [_delete, _takedown, _gc])
def test_a_removal_while_they_are_made_leaves_none(stored, store, made, remove):
    made.answer = lambda: remove() or PDF_BYTES
    assert client.get(URL).status_code == 404
    assert store.get(KEY) is None


# ── the two lines ──────────────────────────────────────────────────────────


def _load(**how):
    return office_pages.load(SHA, PPTX, ["school-1"], **how)


def test_a_file_being_opened_never_waits_for_previews(stored, made):
    hold, started = threading.Event(), threading.Event()
    other = b"PK another"
    put(data=other)

    async def run():
        made.answer = lambda: started.set() or hold.wait(10) and PDF_BYTES
        preview = asyncio.create_task(office_pages.load(
            originals.sha256_hex(other), PPTX, ["school-1"], opened_by=None))
        assert await asyncio.to_thread(started.wait, 5)
        made.answer = PDF_BYTES
        opened = await asyncio.wait_for(_load(opened_by="u1"), 5)
        assert not preview.done()
        hold.set()
        return opened, await preview

    assert asyncio.run(run()) == (PDF_BYTES, PDF_BYTES)


def test_a_preview_behind_a_long_line_is_made_but_not_waited_for(stored, store, made, monkeypatch):
    monkeypatch.setattr(office_pages, "PREVIEWS_AWAITED_MAX", 0)
    assert asyncio.run(_load(opened_by=None)) is None
    office_pages._previews.submit(lambda: None).result(5)  # its turn has come and gone
    assert store.get(KEY) and office_pages._previews_queued == 0
    assert asyncio.run(_load(opened_by=None)) == PDF_BYTES


def test_the_line_has_an_end(stored, made, monkeypatch):
    monkeypatch.setattr(office_pages, "PREVIEWS_QUEUED_MAX", 0)
    assert asyncio.run(_load(opened_by=None)) is None
    assert made.seen == []
    assert asyncio.run(_load(opened_by="u1")) == PDF_BYTES


def test_twins_share_one_conversion(stored, made):
    async def run():
        return await asyncio.gather(*(_load(opened_by="u1") for _ in range(3)))
    assert asyncio.run(run()) == [PDF_BYTES] * 3
    assert len(made.seen) == 1


def test_one_student_cannot_hold_everybody_up(stored, made, monkeypatch):
    monkeypatch.setattr(office_pages, "OPENING_MAX", 1)
    hold, started = threading.Event(), threading.Event()
    put(data=b"PK slow")
    slow = originals.sha256_hex(b"PK slow")

    async def run():
        made.answer = lambda: started.set() or hold.wait(10) and PDF_BYTES
        first = asyncio.create_task(office_pages.load(slow, PPTX, ["school-1"], opened_by="u2"))
        assert await asyncio.to_thread(started.wait, 5)
        made.answer = PDF_BYTES
        with pytest.raises(office_pages.Busy):
            await _load(opened_by="u2")
        mine = await asyncio.wait_for(_load(opened_by="u1"), 5)
        hold.set()
        return mine, await first

    assert asyncio.run(run()) == (PDF_BYTES, PDF_BYTES)
    assert office_pages._opening == {}


def test_a_slow_file_is_a_503_and_ready_at_the_next_try(stored, made, monkeypatch):
    hold = threading.Event()
    made.answer = lambda: hold.wait(10) and PDF_BYTES
    monkeypatch.setattr(office_pages, "OPEN_WAIT_S", 0.05)
    r = client.get(URL)
    assert r.status_code == 503 and "still being prepared" in r.json()["detail"]
    hold.set()
    monkeypatch.setattr(office_pages, "OPEN_WAIT_S", 5)
    assert client.get(URL).status_code == 200
    assert len(made.seen) == 1


# ── what the Library says, and the preview ─────────────────────────────────


def _row(stored) -> dict:
    doc = {"id": "doc-1", "offering_id": "off-a"}
    asyncio.run(original_access.attach_original_fields("u1", [doc]))
    return doc


def test_the_library_says_there_are_pages(stored):
    row = _row(stored)
    assert (row["has_pages"], row["has_preview"]) == (True, True)


def test_the_library_says_none_where_nothing_can_be_made(stored, monkeypatch):
    monkeypatch.setattr(office_pdf, "available", lambda: False)
    row = _row(stored)
    assert (row["has_original"], row["has_pages"], row["has_preview"]) == (True, False, False)


def test_the_preview_is_drawn_from_the_pages(stored, made, monkeypatch):
    drawn = []
    monkeypatch.setattr(thumbnails, "_draw", lambda pdf: drawn.append(pdf) or b"webp")
    r = client.get(URL.replace("pages", "thumbnail"))
    assert r.status_code == 200 and r.content == b"webp"
    assert drawn == [PDF_BYTES]
    client.get(URL)
    assert len(made.seen) == 1  # the same pages open the document


def test_no_preview_where_the_file_cannot_be_drawn(stored, made):
    made.answer = office_pdf.Unconvertible("locked")
    assert client.get(URL.replace("pages", "thumbnail")).status_code == 404
