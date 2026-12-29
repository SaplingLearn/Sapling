"""GET /api/documents/doc/{id}/thumbnail (services/documents/thumbnails.py):
page one of the owner's PDF as WebP. Drawn once in the capped child process,
kept sealed beside the original and deleted with it, whoever wins a race with
a takedown or the GC; 404 for every "no", a safe 503 on a store failure.
"""
from __future__ import annotations

import asyncio
import io
import threading
import time
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from PIL import Image

import routes.document_originals as route
from main import app
from services import blob_store
from services.blob_store import BlobStoreError, MemoryBlobStore
from services.documents import blob_gc, library, original_access, originals, takedown, thumbnails
from services.image_safety import ImageTooLarge
from tests.originals_fakes import install

client = TestClient(app)
URL = "/api/documents/doc/doc-1/thumbnail"

pytestmark = [pytest.mark.usefixtures("no_sync_db_on_loop")]


def make_pdf(size=(612, 792), color="red") -> bytes:
    out = io.BytesIO()
    first, second = Image.new("RGB", size, color), Image.new("RGB", size, "blue")
    first.save(out, "PDF", resolution=72, save_all=True, append_images=[second])
    return out.getvalue()


DATA = make_pdf()
SHA = originals.sha256_hex(DATA)
KEY = originals.thumbnail_key("school-1", SHA)


@pytest.fixture(autouse=True)
def _forget():
    thumbnails._undrawable.clear()
    yield
    thumbnails._undrawable.clear()


@pytest.fixture
def db(monkeypatch):
    return install(monkeypatch, originals, library, original_access, blob_gc, takedown)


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


def put(*, school="school-1", data=DATA, mime="application/pdf") -> str:
    sha = originals.put_original(school_id=school, sha256=originals.sha256_hex(data),
                                 data=data, mime_type=mime)
    assert sha
    return sha


@pytest.fixture
def stored(db, store, session):
    put()
    db.doc("doc-1", blob_sha256=SHA)
    return db


@pytest.fixture
def draws(monkeypatch):
    """How often a page was really drawn."""
    seen = []
    real = thumbnails._draw
    monkeypatch.setattr(thumbnails, "_draw", lambda data: seen.append(1) or real(data))
    return seen


# ── what it answers ────────────────────────────────────────────────────────


def test_the_owner_gets_page_one_with_private_headers(stored):
    r = client.get(URL)
    assert r.status_code == 200
    assert r.headers["content-type"] == "image/webp"
    assert r.headers["cache-control"] == "private, max-age=86400"
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["etag"]
    image = Image.open(io.BytesIO(r.content))
    assert image.format == "WEBP" and image.size == (480, 621)
    red, _green, blue = image.convert("RGB").getpixel((240, 300))
    assert red > 200 and blue < 60  # page one, not page two


@pytest.mark.parametrize("size,expected", [
    ((300, 200), (300, 200)),     # never enlarged
    ((100, 8000), (20, 1600)),    # a freakishly long page stays in the box
])
def test_the_page_is_fitted_never_enlarged(size, expected):
    assert Image.open(io.BytesIO(thumbnails._draw(make_pdf(size)))).size == expected


def test_a_known_copy_is_304_without_drawing(stored, draws):
    etag = client.get(URL).headers["etag"]
    r = client.get(URL, headers={"If-None-Match": etag})
    assert r.status_code == 304 and r.content == b""
    assert r.headers["cache-control"] == "private, max-age=86400"
    assert len(draws) == 1


def test_a_known_copy_is_not_confirmed_once_the_original_is_gone(stored):
    etag = client.get(URL).headers["etag"]
    originals.delete_original_sync(school_id="school-1", sha256=SHA)
    assert client.get(URL, headers={"If-None-Match": etag}).status_code == 404


# ── every "no" is a 404 ────────────────────────────────────────────────────


def test_another_user_gets_404(stored, session, draws):
    session["user"] = "u2"
    r = client.get(URL)
    assert r.status_code == 404
    assert draws == []


def test_the_ownership_read_is_the_students(stored):
    client.get(URL)
    reads = [c for c in stored.calls if c[0] == "documents"]
    assert reads and not any(service for _t, _v, service in reads)


def test_a_document_in_the_trash_is_404(stored):
    client.get(URL)
    stored.rows["documents"][0]["deleted_at"] = "2026-12-01T00:00:00+00:00"
    assert client.get(URL).status_code == 404


def test_a_missing_document_is_404(stored):
    assert client.get("/api/documents/doc/nope/thumbnail").status_code == 404


def test_a_document_without_an_original_is_404(db, store, session):
    db.doc("doc-1")
    assert client.get(URL).status_code == 404


def test_no_object_store_is_404_and_reads_nothing(stored):
    blob_store.use(None)
    calls = len(stored.calls)
    assert client.get(URL).status_code == 404
    assert stored.calls[calls:] == []


def test_an_original_no_longer_held_is_404(stored, store):
    store.objects.clear()
    stored.rows["document_blobs"].clear()
    r = client.get(URL)
    assert r.status_code == 404 and r.json()["detail"] == "Preview not found."


def test_a_row_whose_object_is_gone_is_404(stored, store):
    store.objects.clear()
    assert client.get(URL).status_code == 404
    assert store.objects == {}


def test_a_file_that_is_not_a_pdf_is_404(db, store, session, draws):
    sha = put(data=b"PK word", mime="application/vnd.openxmlformats-officedocument."
                                    "wordprocessingml.document")
    db.doc("doc-1", blob_sha256=sha)
    assert client.get(URL).status_code == 404
    assert draws == []


def test_a_pdf_past_the_size_cap_is_404_and_never_opened(stored, store, monkeypatch):
    monkeypatch.setattr(thumbnails, "PREVIEW_MAX_BYTES", len(DATA) - 1)
    monkeypatch.setattr(store, "get", lambda key: pytest.fail("read past the cap"))
    assert client.get(URL).status_code == 404


def test_a_pdf_at_the_size_cap_is_drawn(stored, monkeypatch):
    monkeypatch.setattr(thumbnails, "PREVIEW_MAX_BYTES", len(DATA))
    assert client.get(URL).status_code == 200


# ── failures ───────────────────────────────────────────────────────────────


def test_a_store_failure_is_a_safe_503_and_is_tried_again(stored, store, monkeypatch):
    real = store.get

    def boom(key):
        raise BlobStoreError("R2 GET answered 500 secret-ish-detail")
    monkeypatch.setattr(store, "get", boom)
    r = client.get(URL)
    assert r.status_code == 503
    assert "secret" not in r.text and "R2" not in r.text
    monkeypatch.setattr(store, "get", real)
    assert client.get(URL).status_code == 200


def test_a_database_failure_is_a_safe_503(stored):
    stored.fail.add(("document_blobs", "select"))
    r = client.get(URL)
    assert r.status_code == 503 and "failed (test)" not in r.text


def test_a_preview_that_cannot_be_stored_is_503_and_leaves_nothing(stored, store):
    store.fail_puts = True
    assert client.get(URL).status_code == 503
    assert KEY not in store.objects


def test_a_broken_pdf_is_404_and_drawn_once(db, store, session, draws):
    sha = put(data=b"%PDF-1.4 not really")
    db.doc("doc-1", blob_sha256=sha)
    assert [client.get(URL).status_code for _ in range(3)] == [404, 404, 404]
    assert len(draws) == 1
    assert not any(k.startswith("thumbs/") for k in store.objects)


def test_a_pdf_too_heavy_to_draw_is_404_and_drawn_once(stored, monkeypatch):
    tries = []

    def heavy(data):
        tries.append(1)
        raise ImageTooLarge("renderer exit -9")
    monkeypatch.setattr(thumbnails, "_draw", heavy)
    assert [client.get(URL).status_code for _ in range(2)] == [404, 404]
    assert len(tries) == 1


def test_the_memory_of_undrawable_files_expires_and_is_bounded(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(thumbnails.time, "monotonic", lambda: now[0])
    monkeypatch.setattr(thumbnails, "_UNDRAWABLE_MAX", 2)
    for sha in ("a", "b", "c"):
        thumbnails._remember_undrawable(sha)
    assert [thumbnails._known_undrawable(s) for s in ("a", "b", "c")] == [False, True, True]
    now[0] += thumbnails.UNDRAWABLE_TTL_S
    assert not thumbnails._known_undrawable("b")
    assert "b" not in thumbnails._undrawable


# ── stored once, sealed ────────────────────────────────────────────────────


def test_it_is_drawn_once_and_reused(stored, store, draws):
    first = client.get(URL).content
    puts = store.puts
    assert client.get(URL).content == first
    assert len(draws) == 1 and store.puts == puts


def test_it_is_sealed_at_rest_and_bound_to_its_key(stored, store):
    webp = client.get(URL).content
    sealed = store.objects[KEY]
    assert sealed.startswith(b"enc2:") and b"WEBP" not in sealed
    assert originals.open_sealed(KEY) == webp
    other = originals.thumbnail_key("school-2", SHA)
    store.objects[other] = sealed
    with pytest.raises(Exception):  # noqa: B017, PT011  (any refusal; never the bytes)
        originals.open_sealed(other)


def test_a_document_moved_to_another_school_uses_the_scope_that_holds_it(db, store, session):
    put(school="school-1")
    db.doc("doc-1", blob_sha256=SHA, offering_id="off-other")  # now school-2's course
    assert client.get(URL).status_code == 200
    assert KEY in store.objects


def test_renders_run_one_at_a_time_and_twins_share_one(stored, monkeypatch):
    active, most, drawn = [0], [0], []
    lock = threading.Lock()

    def slow(data):
        with lock:
            active[0] += 1
            most[0] = max(most[0], active[0])
        time.sleep(0.05)
        with lock:
            active[0] -= 1
        drawn.append(data)
        return b"webp"
    monkeypatch.setattr(thumbnails, "_draw", slow)
    other = put(data=make_pdf(color="green"))

    async def both():
        return await asyncio.gather(*(
            thumbnails.load(sha, ["school-1"]) for sha in (SHA, other, SHA, other)))
    assert asyncio.run(both()) == [b"webp"] * 4
    assert most[0] == 1 and len(drawn) == 2


def test_listing_the_library_draws_nothing(stored, store, draws, monkeypatch):
    monkeypatch.setattr(store, "get", lambda key: pytest.fail("the list reads no object"))
    docs = asyncio.run(library.list_user_documents("u1"))
    assert docs[0]["has_preview"] is True and draws == []


# ── deleted with the original ──────────────────────────────────────────────


@pytest.fixture
def quiet_takedown(monkeypatch):
    monkeypatch.setattr(takedown, "withdraw_document_chunks", lambda *a: {})
    monkeypatch.setattr(takedown, "retire_items_for_documents", lambda ids: None)


def _age(db):
    old = (datetime.now(timezone.utc) - timedelta(days=3)).isoformat()
    for row in db.rows["document_blobs"]:
        row["created_at"] = old


def _delete():
    assert originals.delete_original_sync(school_id="school-1", sha256=SHA)


def _take_down():
    assert takedown.take_down(SHA, reason="DMCA", admin_id="admin").complete


@pytest.fixture
def collect(stored):
    def run():
        stored.rows["documents"].clear()
        _age(stored)
        assert blob_gc.sweep()["released"] == 1
    return run


@pytest.fixture(params=["delete", "takedown", "gc"])
def remover(request, collect, quiet_takedown):
    return {"delete": _delete, "takedown": _take_down, "gc": collect}[request.param]


def test_the_preview_goes_with_the_original(stored, store, remover):
    assert client.get(URL).status_code == 200 and KEY in store.objects
    remover()
    assert store.objects == {}
    assert client.get(URL).status_code == 404


def test_a_removal_during_the_drawing_leaves_no_preview(stored, store, remover, monkeypatch):
    real = thumbnails._draw

    def draw_while_removed(data):
        webp = real(data)
        remover()
        return webp
    monkeypatch.setattr(thumbnails, "_draw", draw_while_removed)
    assert client.get(URL).status_code == 404
    assert store.objects == {}


def test_a_preview_stored_inside_the_delete_is_removed_too(stored, store, monkeypatch):
    """The render's put and row check both land between the delete's object
    delete and its row delete: the row is still there, so the render keeps the
    preview, and the delete's own last step removes it."""
    real, kept = store.delete, []

    def delete_then_render(keys):
        real(keys)
        if not kept:
            kept.append(thumbnails._store(SHA, "school-1", b"webp"))
    monkeypatch.setattr(store, "delete", delete_then_render)
    _delete()
    assert kept == [True]
    assert store.objects == {}


def test_an_unreadable_row_after_the_put_leaves_no_preview(stored, store, monkeypatch):
    def boom(**kw):
        raise RuntimeError("database away")
    monkeypatch.setattr(originals, "blob_exists", boom)
    assert client.get(URL).status_code == 503
    assert KEY not in store.objects


def test_deleting_keeps_another_schools_preview(stored, store):
    put(school="school-2")
    other = originals.thumbnail_key("school-2", SHA)
    originals.put_sealed(other, b"webp")
    _delete()
    assert other in store.objects
