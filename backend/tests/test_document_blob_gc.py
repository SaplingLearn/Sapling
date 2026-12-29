"""The uploaded-originals GC (#1087 step 5, services/documents/blob_gc.py).

A blob is released only when no document (live OR in the Trash) in its
school links it, only past its grace, by compare-and-set on created_at, and
the row is put back when its object cannot be deleted. The daily account
purge pass runs it behind its own flag and lease.
"""
from __future__ import annotations

import contextlib
import threading
from datetime import datetime, timedelta, timezone

import pytest

from services import account_purge_sweeper as sweeper
from services import blob_store
from services.blob_store import BlobStoreError, MemoryBlobStore
from services.documents import blob_gc, originals
from tests.originals_fakes import install

NOW = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc)
OLD = (NOW - timedelta(days=3)).isoformat()
YOUNG = (NOW - timedelta(hours=2)).isoformat()


def sha(n: int) -> str:
    return f"{n:064x}"


@pytest.fixture
def db(monkeypatch):
    return install(monkeypatch, originals, blob_gc)


@pytest.fixture
def store():
    s = MemoryBlobStore()
    blob_store.use(s)
    yield s
    blob_store.use(None)


def blob(db, store, h, *, scope="school-1", created=OLD):
    key = originals.object_key(scope, h)
    store.objects[key] = b"sealed"
    row = {"school_scope": scope, "sha256": h, "byte_size": 6, "mime_type": "application/pdf",
           "storage_key": key, "created_at": created}
    db.rows["document_blobs"].append(row)
    return key


def sweep(**kw):
    return blob_gc.sweep(now=NOW, start="0" * 64, **kw)


def held(db):
    return {(r["school_scope"], r["sha256"]) for r in db.rows["document_blobs"]}


def test_an_unlinked_old_blob_is_released(db, store):
    key = blob(db, store, sha(1))
    assert sweep() == {"scanned": 1, "released": 1, "failed": 0}
    assert held(db) == set() and key not in store.objects


def test_a_blob_inside_its_grace_is_kept(db, store):
    """The object is stored before the document's row exists."""
    key = blob(db, store, sha(1), created=YOUNG)
    assert sweep()["scanned"] == 0
    assert key in store.objects


@pytest.mark.parametrize("deleted_at", [None, "2026-12-01T00:00:00+00:00"])
def test_a_live_or_trashed_document_keeps_it(db, store, deleted_at):
    blob(db, store, sha(1))
    db.doc("d1", blob_sha256=sha(1), deleted_at=deleted_at)
    assert sweep()["released"] == 0
    assert held(db) == {("school-1", sha(1))}


def test_a_document_in_another_school_does_not_keep_it_when_its_school_has_its_own(db, store):
    blob(db, store, sha(1), scope="school-1")
    blob(db, store, sha(1), scope="school-2")
    db.doc("d2", blob_sha256=sha(1), offering_id="off-other")  # school-2
    assert sweep()["released"] == 1
    assert held(db) == {("school-2", sha(1))}


def test_the_only_copy_a_moved_document_needs_is_kept(db, store):
    """A document whose course moved to another school opens any scope's copy."""
    blob(db, store, sha(1), scope="school-1")
    db.doc("d2", blob_sha256=sha(1), offering_id="off-other")  # school-2, no blob there
    assert sweep()["released"] == 0


@pytest.mark.parametrize("offering", [None, "off-unknown"])
def test_a_document_whose_school_cannot_be_told_keeps_every_copy(db, store, offering):
    blob(db, store, sha(1), scope="school-1")
    blob(db, store, sha(1), scope="school-2")
    db.doc("d1", blob_sha256=sha(1), offering_id=offering)
    assert sweep()["released"] == 0


def test_a_schoolless_scope_is_matched_like_a_school(db, store):
    blob(db, store, sha(1), scope=originals.NO_SCHOOL_SCOPE)
    db.doc("d1", blob_sha256=sha(1), offering_id="off-none")
    assert sweep()["released"] == 0
    db.rows["documents"].clear()
    assert sweep()["released"] == 1


def test_an_upload_that_renewed_the_blob_wins(db, store):
    """Compare-and-set on created_at: a dedupe hit after the pass read it."""
    blob(db, store, sha(1))
    stale = dict(db.rows["document_blobs"][0])
    db.rows["document_blobs"][0]["created_at"] = NOW.isoformat()
    assert blob_gc._release(stale) is False
    assert held(db) == {("school-1", sha(1))}


def test_a_dedupe_hit_renews_the_grace(db, store, monkeypatch):
    blob(db, store, sha(1))
    monkeypatch.setattr(blob_store, "put", lambda *a: pytest.fail("no second object"))
    assert originals.put_original(school_id="school-1", sha256=sha(1), data=b"x",
                                  mime_type="application/pdf") == sha(1)
    assert sweep()["scanned"] == 0  # created_at is now: inside the grace


def test_an_object_that_will_not_delete_puts_the_row_back(db, store, monkeypatch):
    blob(db, store, sha(1))
    before = dict(db.rows["document_blobs"][0])

    def refuse(keys):
        raise BlobStoreError("R2 DELETE answered 500")

    monkeypatch.setattr(store, "delete", refuse)
    assert sweep() == {"scanned": 1, "released": 0, "failed": 1}
    assert db.rows["document_blobs"] == [before]  # same created_at: retried next pass


def test_a_preview_that_will_not_delete_leaves_the_original_whole(db, store, monkeypatch):
    """The row goes back, so the next upload of these bytes stores nothing: its
    object must still be there."""
    key = blob(db, store, sha(1))
    preview = originals.thumbnail_key("school-1", sha(1))
    store.objects[preview] = b"sealed"
    real = store.delete

    def refuse_previews(keys):
        for k in keys:
            if k == preview:
                raise BlobStoreError("R2 DELETE answered 500")
            real([k])

    monkeypatch.setattr(store, "delete", refuse_previews)
    assert sweep()["failed"] == 1
    assert held(db) == {("school-1", sha(1))} and key in store.objects

    monkeypatch.setattr(store, "delete", real)
    assert sweep()["released"] == 1
    assert store.objects == {}


def test_idempotent_a_second_pass_finds_nothing(db, store):
    blob(db, store, sha(1))
    assert sweep()["released"] == 1
    assert sweep() == {"scanned": 0, "released": 0, "failed": 0}


def test_without_an_object_store_nothing_is_read(db):
    blob_store.use(None)
    db.rows["document_blobs"].append({"school_scope": "school-1", "sha256": sha(1),
                                      "created_at": OLD})
    assert sweep()["scanned"] == 0
    assert db.calls == []


def test_bounded_and_wrapping(db, store, monkeypatch):
    for n in range(1, 8):
        blob(db, store, sha(n))
    monkeypatch.setattr(blob_gc, "SCAN_LIMIT", 5)
    monkeypatch.setattr(blob_gc, "RELEASE_LIMIT", 3)
    monkeypatch.setattr(originals, "HASH_BATCH", 2)
    counts = blob_gc.sweep(now=NOW, start=sha(5))
    assert counts == {"scanned": 5, "released": 3, "failed": 0}
    # Read from sha(5) up, then wrapping round to sha(1), sha(2); released
    # in that order until the limit.
    released = {sha(n) for n in range(1, 8)} - {h for _s, h in held(db)}
    assert released == {sha(5), sha(6), sha(7)}


def test_a_stop_request_ends_the_pass(db, store):
    blob(db, store, sha(1))
    stop = threading.Event()
    stop.set()
    assert sweep(stop=stop)["released"] == 0


# ── run_pass: flag, lease, never raises ────────────────────────────────────


@pytest.fixture
def lease(monkeypatch):
    state = {"held": True, "keys": []}

    @contextlib.contextmanager
    def fake(key, ttl):
        state["keys"].append((key, ttl))
        yield state["held"]

    monkeypatch.setattr("services.pg_lease.lease", fake)
    return state


@pytest.fixture
def flag(monkeypatch):
    on = {"value": True}
    monkeypatch.setattr("services.feature_flags.flag_on",
                        lambda key, uid: on["value"] and key == blob_gc.FLAG_KEY and uid is None)
    return on


def test_run_pass_is_a_no_op_with_the_flag_off(db, store, lease, flag):
    flag["value"] = False
    blob(db, store, sha(1))
    assert blob_gc.run_pass() == 0
    assert lease["keys"] == [] and held(db)


def test_run_pass_skips_while_another_replica_holds_the_lease(db, store, lease, flag):
    lease["held"] = False
    blob(db, store, sha(1))
    assert blob_gc.run_pass() == 0
    assert held(db)


def test_run_pass_collects_under_its_lease(db, store, lease, flag):
    blob(db, store, sha(1))
    assert blob_gc.run_pass() == 1
    assert lease["keys"] == [(blob_gc.LEASE_KEY, blob_gc.LEASE_SECONDS)]


def test_run_pass_never_raises(db, store, lease, flag):
    blob(db, store, sha(1))
    db.fail.add(("document_blobs", "select"))
    assert blob_gc.run_pass() == 0


def test_the_flag_is_declared_global_and_server_only():
    from services.feature_flags import REGISTRY

    flag_def = REGISTRY[blob_gc.FLAG_KEY]
    assert flag_def.variants[0] == "off" and flag_def.client_visible is False


def test_the_daily_pass_runs_it_after_the_purge(monkeypatch):
    order = []
    monkeypatch.setattr(sweeper, "sweep_leftover_credentials", lambda stop: order.append("creds"))
    monkeypatch.setattr(sweeper, "reconcile_posthog_erasures", lambda stop: order.append("posthog"))
    monkeypatch.setattr(sweeper, "purge_once", lambda stop: order.append("purge") or 2)
    monkeypatch.setattr(blob_gc, "run_pass", lambda stop: order.append("blobs") or 0)
    assert sweeper.run_pass() == 2
    assert order == ["creds", "posthog", "purge", "blobs"]


def test_the_daily_pass_survives_a_gc_that_raises(monkeypatch):
    monkeypatch.setattr(sweeper, "sweep_leftover_credentials", lambda stop: 0)
    monkeypatch.setattr(sweeper, "reconcile_posthog_erasures", lambda stop: 0)
    monkeypatch.setattr(sweeper, "purge_once", lambda stop: 0)

    def boom(stop):
        raise RuntimeError("unexpected")

    monkeypatch.setattr(blob_gc, "run_pass", boom)
    assert sweeper.run_pass() == 0
