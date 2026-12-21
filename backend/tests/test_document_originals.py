"""Uploaded originals (#1087): services/documents/originals.py and intake.py.

Against an in-memory PostgREST fake of the four tables they read and the
memory object store: flag off is a no-op, the same bytes in one school are
stored once, a blocklisted file is refused, a failure never reaches the
upload, and the extracted text of identical bytes is reused (re-sealed for
the new row) only inside the uploader's school.
"""
from __future__ import annotations

import asyncio
from collections import defaultdict
from unittest.mock import MagicMock, patch

import pytest

from db.scope import in_service_scope
from services import blob_store
from services.blob_store import MemoryBlobStore
from services.documents import intake, originals
from services.documents.errors import OriginalBlocked
from services.encryption import BindingMismatch, bind, decrypt_bytes, encrypt, object_binding
from tests.db_fakes import match_filters

DATA = b"%PDF-1.4 the same lecture slides"
SHA = originals.sha256_hex(DATA)
TEXT = "Lecture 3: gradient descent and the chain rule. " * 4


class FakeDB:
    """documents, document_blobs, document_blob_blocks and courses, as the
    originals code uses them. Records whether each call ran as the service."""

    KEYS = {"document_blobs": ("school_scope", "sha256"), "document_blob_blocks": ("sha256",)}

    def __init__(self):
        self.rows: dict[str, list[dict]] = defaultdict(list)
        self.calls: list[tuple[str, str, bool]] = []
        self.fail: set[tuple[str, str]] = set()

    def __call__(self, name):
        return _Handle(self, name)

    def _note(self, name, verb):
        self.calls.append((name, verb, in_service_scope()))
        if (name, verb) in self.fail:
            raise RuntimeError(f"{name}.{verb} failed (test)")


class _Handle:
    def __init__(self, db: FakeDB, name: str):
        self.db, self.name = db, name

    def select(self, columns="*", filters=None, order=None, limit=None, **_):
        self.db._note(self.name, "select")
        hits = [dict(r) for r in self.db.rows[self.name] if match_filters(r, filters)]
        if order:
            col, _, direction = order.partition(".")
            hits.sort(key=lambda r: r.get(col) or "", reverse=direction == "desc")
        return hits[:limit] if limit else hits

    def insert(self, row):
        self.db._note(self.name, "insert")
        self.db.rows[self.name].append(dict(row))
        return [dict(row)]

    def insert_ignore_duplicates(self, row, on_conflict="id"):
        self.db._note(self.name, "insert_ignore_duplicates")
        cols = on_conflict.split(",")
        if any(all(r.get(c) == row.get(c) for c in cols) for r in self.db.rows[self.name]):
            return []
        self.db.rows[self.name].append(dict(row))
        return [dict(row)]

    def update(self, data, filters=None, **_):
        self.db._note(self.name, "update")
        hits = [r for r in self.db.rows[self.name] if match_filters(r, filters)]
        for r in hits:
            r.update(data)
        return [dict(r) for r in hits]

    def delete(self, filters):
        self.db._note(self.name, "delete")
        gone = [r for r in self.db.rows[self.name] if match_filters(r, filters)]
        self.db.rows[self.name] = [r for r in self.db.rows[self.name] if r not in gone]
        return gone


#: offering -> course; course -> school (None = a schoolless course).
OFFERINGS = {"off-a": "course-1", "off-b": "course-2", "off-other": "course-9",
             "off-none": "course-x", "off-none-2": "course-y"}
SCHOOLS = {"course-1": "school-1", "course-2": "school-1", "course-9": "school-2",
           "course-x": None, "course-y": None}


@pytest.fixture
def db(monkeypatch):
    fake = FakeDB()
    for course, school in SCHOOLS.items():
        fake.rows["courses"].append({"id": course, "school_id": school})
    monkeypatch.setattr(originals, "table", fake)
    monkeypatch.setattr(intake, "table", fake)
    course_of = MagicMock(side_effect=lambda o: OFFERINGS.get(o))  # .cache_clear for conftest
    monkeypatch.setattr("services.academics.offering_course_id", course_of)
    return fake


@pytest.fixture
def store():
    s = MemoryBlobStore()
    blob_store.use(s)
    return s


@pytest.fixture
def flag(monkeypatch):
    """`document_originals` on for every user (the store itself is off by default)."""
    on = {"value": True}
    monkeypatch.setattr("services.feature_flags.flag_on",
                        lambda key, uid: on["value"] and key == originals.FLAG_KEY)
    return on


def _store(user="u1", school="school-1", data=DATA, mime="application/pdf"):
    return asyncio.run(originals.store_original(
        user_id=user, school_id=school, data=data, mime_type=mime))


# ── keys and scopes ─────────────────────────────────────────────────────────


def test_object_key_scheme_and_the_schoolless_scope():
    assert originals.object_key("school-1", SHA) == f"originals/school-1/{SHA}"
    assert originals.object_key(None, SHA) == f"originals/none/{SHA}"
    assert originals.OBJECT_KEY == "originals/{school_scope}/{sha256}"
    with pytest.raises(ValueError):
        originals.object_key("school-1", "not-a-hash")
    with pytest.raises(ValueError):
        originals.object_key("a/b", SHA)


def test_school_scope_for_offering(db):
    assert originals.school_scope_for_offering("off-a") == "school-1"
    assert originals.school_scope_for_offering("off-none") is None
    with pytest.raises(LookupError):
        originals.school_scope_for_offering("off-missing")
    assert all(svc for name, _verb, svc in db.calls if name == "courses")


# ── store_original ──────────────────────────────────────────────────────────


def test_flag_off_is_a_no_op(db, store, flag):
    flag["value"] = False
    assert _store() is None
    assert store.objects == {} and db.calls == []


def test_flag_off_by_default_touches_nothing(db, store):
    """No flag override: the store's default (off) answers."""
    assert _store() is None
    assert store.objects == {}
    assert not [c for c in db.calls if c[0].startswith("document_")]


def test_an_unconfigured_store_keeps_nothing(db, flag):
    assert _store() is None
    assert db.rows["document_blobs"] == []


def test_stores_once_per_school_encrypted_and_bound_to_its_key(db, store, flag):
    assert _store() == SHA
    assert _store(user="u2") == SHA  # a classmate, same bytes, same school
    assert store.puts == 1
    key = f"originals/school-1/{SHA}"
    sealed = store.objects[key]
    assert DATA not in sealed
    assert sealed.startswith(b"enc2:")  # always v2, whatever ENCRYPTION_WRITE_V2 says
    assert decrypt_bytes(sealed.decode("ascii"), bind=object_binding(key)) == DATA
    (row,) = db.rows["document_blobs"]
    renewed = row.pop("created_at")  # the second upload renewed the GC grace (blob_gc.py)
    assert renewed
    assert row == {"school_scope": "school-1", "sha256": SHA, "byte_size": len(DATA),
                   "mime_type": "application/pdf", "storage_key": key}
    assert all(svc for name, _verb, svc in db.calls if name.startswith("document_"))


def test_another_school_and_the_schoolless_scope_get_their_own_object(db, store, flag):
    assert _store(school="school-1") == SHA
    assert _store(school="school-2") == SHA
    assert _store(school=None) == SHA
    assert set(store.objects) == {f"originals/{s}/{SHA}" for s in ("school-1", "school-2", "none")}


def test_a_sealed_object_does_not_open_under_another_key(db, store, flag):
    _store(school="school-1")
    sealed = store.objects[f"originals/school-1/{SHA}"]
    store.objects[f"originals/school-2/{SHA}"] = sealed  # copied across schools
    db.rows["document_blobs"].append({"school_scope": "school-2", "sha256": SHA,
                                      "storage_key": f"originals/school-2/{SHA}"})
    with pytest.raises(BindingMismatch):
        asyncio.run(originals.read_original(school_id="school-2", sha256=SHA))


def test_a_blocked_file_is_never_stored(db, store, flag):
    db.rows["document_blob_blocks"].append({"sha256": SHA, "reason": "dmca", "created_by": "a"})
    assert asyncio.run(originals.is_blocked(SHA)) is True
    assert asyncio.run(originals.is_blocked("0" * 64)) is False
    assert _store() is None
    assert store.objects == {} and db.rows["document_blobs"] == []


@pytest.mark.parametrize("broken", [
    ("document_blob_blocks", "select"), ("document_blobs", "update"),
    ("document_blobs", "insert_ignore_duplicates"),
])
def test_a_database_failure_never_raises(db, store, flag, broken):
    db.fail.add(broken)
    assert _store() is None


def test_a_store_failure_never_raises_and_leaves_no_row(db, store, flag):
    store.fail_puts = True
    assert _store() is None
    assert db.rows["document_blobs"] == []
    store.fail_puts = False
    assert _store() == SHA  # the next upload stores it


def test_an_unreadable_flag_store_reads_as_off(db, store, monkeypatch):
    def boom(*_a):
        raise RuntimeError("flag store down")
    monkeypatch.setattr("services.feature_flags.flag_on", boom)
    assert _store() is None


# ── read / delete ───────────────────────────────────────────────────────────


def test_read_and_delete(db, store, flag):
    _store()
    assert asyncio.run(originals.read_original(school_id="school-1", sha256=SHA)) == DATA
    assert asyncio.run(originals.read_original(school_id="school-2", sha256=SHA)) is None
    assert asyncio.run(originals.delete_original(school_id="school-1", sha256=SHA)) is True
    assert store.objects == {} and db.rows["document_blobs"] == []
    assert asyncio.run(originals.read_original(school_id="school-1", sha256=SHA)) is None


def test_delete_without_a_store_keeps_the_row(db, flag):
    db.rows["document_blobs"].append({"school_scope": "school-1", "sha256": SHA})
    assert asyncio.run(originals.delete_original(school_id="school-1", sha256=SHA)) is False
    assert len(db.rows["document_blobs"]) == 1


# ── intake: what an upload does with its original ───────────────────────────


def _doc(db, doc_id, offering, *, text=TEXT, deleted=False, sha=SHA, created="2026-12-01"):
    db.rows["documents"].append({
        "id": doc_id, "offering_id": offering, "blob_sha256": sha, "created_at": created,
        "deleted_at": "2026-12-02" if deleted else None,
        "extracted_text": encrypt(text, bind=bind("documents", "extracted_text", doc_id)),
    })


def _take(offering="off-a", user="u1", data=DATA):
    return intake.take_original_sync(user_id=user, offering_id=offering, data=data,
                                     mime_type="application/pdf")


def test_intake_flag_off_hashes_and_reads_nothing(db, store, flag):
    flag["value"] = False
    with patch.object(originals, "sha256_hex") as digest:
        assert _take() is intake.NOTHING
    digest.assert_not_called()
    assert db.calls == []


def test_intake_stores_and_links(db, store, flag):
    out = _take()
    assert out == intake.OriginalIntake(sha256=SHA, text=None)
    assert f"originals/school-1/{SHA}" in store.objects


def test_intake_reuses_text_from_the_same_school_only(db, store, flag):
    _doc(db, "doc-other-school", "off-other", created="2026-12-03")  # school-2: never read
    _doc(db, "doc-trashed", "off-b", text="trashed " * 20, deleted=True, created="2026-12-04")
    _doc(db, "doc-classmate", "off-b", created="2026-12-01")  # course-2, school-1
    out = _take(offering="off-a")
    assert out.sha256 == SHA and out.text == TEXT
    # Reads classmates' rows, so as the service role.
    assert all(svc for name, _v, svc in db.calls if name == "documents")


def test_intake_does_not_reuse_across_schools(db, store, flag):
    _doc(db, "doc-other-school", "off-other")
    assert _take(offering="off-a").text is None


def test_schoolless_courses_share_one_scope(db, store, flag):
    _doc(db, "doc-none", "off-none-2")
    out = _take(offering="off-none")
    assert out.text == TEXT
    assert f"originals/none/{SHA}" in store.objects


def test_intake_refuses_blocked_bytes(db, store, flag):
    db.rows["document_blob_blocks"].append({"sha256": SHA, "reason": "dmca", "created_by": "a"})
    with pytest.raises(OriginalBlocked) as exc:
        _take()
    assert exc.value.detail == OriginalBlocked.DETAIL and OriginalBlocked.STATUS == 451
    assert store.objects == {}


@pytest.mark.parametrize("broken", [
    ("document_blob_blocks", "select"), ("courses", "select"), ("document_blobs", "update"),
])
def test_intake_failures_are_the_flag_off_answer(db, store, flag, broken):
    db.fail.add(broken)
    assert _take() is intake.NOTHING


def test_intake_reuse_failure_still_links(db, store, flag):
    db.fail.add(("documents", "select"))
    assert _take() == intake.OriginalIntake(sha256=SHA, text=None)


def test_intake_without_a_store_links_nothing(db, flag):
    assert _take() is intake.NOTHING


def test_take_original_skips_a_replay(db, store, flag):
    out = asyncio.run(intake.take_original("u1", "off-a", DATA, "application/pdf", skip=True))
    assert out is intake.NOTHING and store.objects == {}


def test_the_flag_is_declared_off_per_user_and_client_visible():
    from services.feature_flags import REGISTRY

    fd = REGISTRY[originals.FLAG_KEY]
    assert fd.variants == ("off", "on") and fd.client_visible is True
