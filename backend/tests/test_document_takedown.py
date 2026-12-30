"""Takedown of an uploaded original by hash (#1087 step 8):
POST /api/admin/documents/takedown and services/documents/takedown.py.

Admin with the destructive step-up and confirm "TAKEDOWN"; blocklists the
hash, deletes the object in every school, clears every linked document's
derived content and moves it to the Trash through the delete path's chunk
withdrawal; audited with counts only; idempotent; a re-upload is refused.
"""
from __future__ import annotations

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import routes.admin_documents as admin_documents
from main import app
from services import blob_store
from services.blob_store import MemoryBlobStore
from services.documents import intake, originals, takedown
from services.documents.errors import OriginalBlocked
from services.encryption import bind, decrypt, encrypt
from tests.originals_fakes import install

client = TestClient(app)
URL = "/api/admin/documents/takedown"

DATA = b"%PDF-1.4 a whole textbook chapter"
SHA = originals.sha256_hex(DATA)


@pytest.fixture
def db(monkeypatch):
    return install(monkeypatch, originals, takedown, intake)


@pytest.fixture
def store():
    s = MemoryBlobStore()
    blob_store.use(s)
    yield s
    blob_store.use(None)


@pytest.fixture
def effects(monkeypatch):
    seen = {"withdrawn": [], "retired": [], "reported": [], "audit": []}
    monkeypatch.setattr(takedown, "withdraw_document_chunks",
                        lambda doc_id, user_id: seen["withdrawn"].append((doc_id, user_id)) or {})
    monkeypatch.setattr(takedown, "retire_items_for_documents",
                        lambda ids: seen["retired"].extend(ids))
    monkeypatch.setattr(takedown, "report_withdrawal_failure",
                        lambda user_id, doc_id: seen["reported"].append(doc_id))
    monkeypatch.setattr(admin_documents, "log_admin_action",
                        lambda **kw: seen["audit"].append(kw))
    return seen


@pytest.fixture
def admin(monkeypatch):
    monkeypatch.setattr(admin_documents, "require_admin_recent", lambda request: None)
    monkeypatch.setattr(admin_documents, "get_session_user_id", lambda request: "admin-1")


@pytest.fixture
def world(db, store):
    """The same bytes in two schools; three documents link them (one in the
    Trash already, one another student's), one document is unrelated."""
    for school in ("school-1", "school-2"):
        assert originals.put_original(school_id=school, sha256=SHA, data=DATA,
                                      mime_type="application/pdf") == SHA
    for doc_id, user, offering, deleted in (
        ("d1", "u1", "off-a", None),
        ("d2", "u2", "off-other", None),
        ("d3", "u1", "off-b", "2026-12-01T00:00:00+00:00"),
    ):
        db.doc(doc_id, user_id=user, offering_id=offering, deleted_at=deleted, blob_sha256=SHA,
               extracted_text=encrypt("text", bind=bind("documents", "extracted_text", doc_id)),
               summary=encrypt("old summary", bind=bind("documents", "summary", doc_id)),
               concept_notes="[]")
    db.doc("other", extracted_text="keep", summary="keep")
    return db


def _post(**body):
    return client.post(URL, json={"reason": "DMCA notice 2026-0042", "confirm": "TAKEDOWN", **body})


# ── the route's gates ──────────────────────────────────────────────────────


def test_needs_the_destructive_step_up(monkeypatch, world, effects):
    def deny(request):
        raise HTTPException(status_code=401, detail={"code": "reauth_required"})
    monkeypatch.setattr(admin_documents, "require_admin_recent", deny)
    assert _post(sha256=SHA).status_code == 401
    assert world.rows["document_blob_blocks"] == []


@pytest.mark.parametrize("body,status", [
    ({"sha256": SHA, "confirm": "yes"}, 400),
    ({"sha256": SHA, "reason": "  "}, 400),
    ({}, 400),
    ({"sha256": SHA, "document_id": "d1"}, 400),
    ({"sha256": "not-a-hash"}, 400),
    ({"document_id": "nope"}, 404),
    ({"document_id": "other"}, 409),
])
def test_refuses_a_malformed_request_before_doing_anything(admin, world, effects, body, status):
    assert _post(**body).status_code == status
    assert world.rows["document_blob_blocks"] == []
    assert effects["withdrawn"] == []


# ── what it does ───────────────────────────────────────────────────────────


def test_takes_the_original_down_everywhere(admin, world, store, effects):
    r = _post(sha256=SHA.upper())
    assert r.status_code == 200, r.text
    body = r.json()
    assert body == {"sha256": SHA, "already_blocked": False, "blobs_deleted": 2,
                    "blobs_remaining": 0, "documents": 3, "moved_to_trash": 2,
                    "chunk_withdrawals_failed": 0, "complete": True}

    (block,) = world.rows["document_blob_blocks"]
    assert block == {"sha256": SHA, "reason": "DMCA notice 2026-0042", "created_by": "admin-1"}
    assert world.rows["document_blobs"] == [] and store.objects == {}

    docs = {d["id"]: d for d in world.rows["documents"]}
    for doc_id in ("d1", "d2", "d3"):
        d = docs[doc_id]
        assert d["extracted_text"] is None and d["concept_notes"] is None
        assert decrypt(d["summary"], bind=bind("documents", "summary", doc_id)) == \
            takedown.TAKEDOWN_SUMMARY
        assert d["deleted_at"] is not None
        assert d["blob_sha256"] == SHA  # the record of what it reached
    assert docs["d3"]["deleted_at"] == "2026-12-01T00:00:00+00:00"  # Trash date kept
    assert docs["other"]["extracted_text"] == "keep"

    assert sorted(effects["withdrawn"]) == [("d1", "u1"), ("d2", "u2"), ("d3", "u1")]
    assert sorted(effects["retired"]) == ["d1", "d2", "d3"]


def test_audit_entry_has_counts_only(admin, world, effects):
    _post(sha256=SHA)
    (entry,) = effects["audit"]
    assert entry["action"] == "document.takedown" and entry["actor_id"] == "admin-1"
    assert entry["target_type"] == "document_blob" and entry["target_id"] == SHA
    payload = entry["payload"]
    assert "reason" not in payload or payload["reason"] != "DMCA notice 2026-0042"
    assert "DMCA" not in str(payload) and "u1" not in str(payload) and "d1" not in str(payload)
    assert payload["outcome"] == "ok" and payload["documents"] == 3


def test_by_document_id(admin, world, effects):
    r = _post(document_id="d2")
    assert r.status_code == 200 and r.json()["sha256"] == SHA


def test_idempotent(admin, world, effects):
    first = _post(sha256=SHA).json()
    trashed_at = {d["id"]: d["deleted_at"] for d in world.rows["documents"]}
    again = _post(sha256=SHA).json()
    assert again["already_blocked"] is True and again["blobs_deleted"] == 0
    assert again["documents"] == first["documents"] and again["moved_to_trash"] == 0
    assert {d["id"]: d["deleted_at"] for d in world.rows["documents"]} == trashed_at
    assert len(world.rows["document_blob_blocks"]) == 1


def test_the_same_bytes_cannot_be_uploaded_again(admin, world, effects):
    _post(sha256=SHA)
    with pytest.raises(OriginalBlocked):
        intake.take_original_sync(user_id="u9", offering_id="off-a", data=DATA,
                                  mime_type="application/pdf")
    assert world.rows["document_blobs"] == []


def test_without_an_object_store_it_answers_503_and_is_re_runnable(admin, world, effects):
    blob_store.use(None)
    r = _post(sha256=SHA)
    assert r.status_code == 503
    assert len(world.rows["document_blobs"]) == 2  # rows kept: their objects may be there
    assert world.rows["document_blob_blocks"]  # the block holds meanwhile
    assert effects["audit"][0]["payload"]["outcome"] == "incomplete"
    assert effects["audit"][0]["payload"]["blobs_remaining"] == 2


def test_without_an_object_store_a_preview_no_row_names_is_not_called_gone(
        admin, world, effects):
    assert _post(sha256=SHA).status_code == 200  # the rows are gone
    blob_store.use(None)
    assert _post(sha256=SHA).status_code == 503


def test_a_failed_check_item_retirement_is_reported(admin, world, effects, monkeypatch):
    def boom(ids):
        raise RuntimeError("down")
    monkeypatch.setattr(takedown, "retire_items_for_documents", boom)
    assert _post(sha256=SHA).status_code == 200
    assert sorted(effects["reported"]) == ["d1", "d2", "d3"]


def test_a_database_failure_is_audited_as_failed(admin, world, effects):
    world.fail.add(("document_blob_blocks", "insert_ignore_duplicates"))
    with pytest.raises(RuntimeError):
        _post(sha256=SHA)
    assert effects["audit"][0]["payload"] == {"outcome": "failed", "reason": "error"}
