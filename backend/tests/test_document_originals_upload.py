"""Uploaded originals in the upload pipeline (#1087).

Both upload routes (/upload/sync and the SSE /upload) and the queued
worker's `document.process`, with `document_originals` on and off: the
original is stored once per school and linked on the saved row
(`documents.blob_sha256`); the same bytes again in the same school write no
object and skip extraction, the text re-sealed for the new row; a
blocklisted file is refused (451) before anything is extracted or saved;
flag off, the insert and the store are exactly as before.

The routes run for real against an in-memory PostgREST fake
(tests/test_document_originals.py::FakeDB) and the memory object store; the
three model calls, the graph merge and the post-response work are stubbed.
"""
from __future__ import annotations

import contextlib
import io
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from services import blob_store
from services import document_jobs as dj
from services.blob_store import MemoryBlobStore
from services.documents import intake, originals, persistence
from services.documents.errors import OriginalBlocked
from services.encryption import bind, decrypt, encrypt_bytes
from tests.split_patches import patch_documents
from tests.test_document_originals import OFFERINGS, SCHOOLS, FakeDB
from tests.test_upload_sse_state import _agent_patches, _parse_sse

PDF = b"%PDF-1.4 week 3 slides"
SHA = originals.sha256_hex(PDF)
TEXT = "Week 3: gradient descent, learning rates and the chain rule. " * 3


def _app():
    from main import app

    return app


class _World:
    def __init__(self, *, flag: bool):
        self.db = FakeDB()
        for course, school in SCHOOLS.items():
            self.db.rows["courses"].append({"id": course, "school_id": school})
        self.store = MemoryBlobStore()
        self.flag = flag
        self.offering = "off-a"
        self.extract = MagicMock(return_value=TEXT)

    def documents(self) -> list[dict]:
        return self.db.rows["documents"]


@contextlib.contextmanager
def _env(world: _World):
    blob_store.use(world.store)
    with contextlib.ExitStack() as stack:
        enter = stack.enter_context
        enter(patch_documents("_validate_user"))
        enter(patch_documents("require_course_enrollment",
                              side_effect=lambda *_a: world.offering))
        enter(patch.object(dj, "flag_on", return_value=False))  # jobs_queue off: inline
        enter(patch("services.feature_flags.flag_on",
                    lambda key, _uid: world.flag and key == originals.FLAG_KEY))
        enter(patch_documents("extract_text_from_file", world.extract))
        enter(patch_documents("table", side_effect=world.db))
        enter(patch.object(originals, "table", world.db))
        enter(patch.object(intake, "table", world.db))
        enter(patch("services.academics.offering_course_id",
                    MagicMock(side_effect=lambda o: OFFERINGS.get(o))))
        for agent_patch in _agent_patches():
            enter(agent_patch)
        enter(patch("agents.tools.graph.apply_graph_update"))
        enter(patch_documents("apply_graph_update"))
        enter(patch.object(persistence.events_service, "log_event"))
        enter(patch_documents("award_xp_safe"))
        enter(patch_documents("_save_orchestrator_syllabus"))
        enter(patch_documents("_spawn_post_roll"))
        enter(patch_documents("_index_then_check_items"))
        enter(patch_documents("_refresh_course_context"))
        enter(patch_documents("_check_upload_achievements"))
        yield world


def _sync(request_id: str, user: str = "u1", data: bytes = PDF):
    return TestClient(_app()).post(
        "/api/documents/upload/sync",
        files={"file": ("week3.pdf", io.BytesIO(data), "application/pdf")},
        data={"course_id": "c-1", "user_id": user},
        headers={"X-Request-ID": request_id},
    )


def _stream(request_id: str, user: str = "u1", data: bytes = PDF):
    with TestClient(_app()).stream(
        "POST", "/api/documents/upload",
        files={"file": ("week3.pdf", io.BytesIO(data), "application/pdf")},
        data={"course_id": "c-1", "user_id": user},
        headers={"X-Request-ID": request_id},
    ) as r:
        assert r.status_code == 200
        return _parse_sse(r.read())


def _text_of(row: dict) -> str:
    return decrypt(row["extracted_text"], bind=bind("documents", "extracted_text", row))


# ── /upload/sync ────────────────────────────────────────────────────────────


def test_flag_on_stores_the_original_and_links_the_document():
    world = _World(flag=True)
    with _env(world):
        r = _sync("req-orig-0001")
    assert r.status_code == 200, r.text
    (row,) = world.documents()
    assert row["blob_sha256"] == SHA
    assert list(world.store.objects) == [f"originals/school-1/{SHA}"]
    assert world.db.rows["document_blobs"][0]["sha256"] == SHA
    world.extract.assert_called_once()


def test_the_same_bytes_twice_in_one_school_store_once_and_skip_extraction():
    world = _World(flag=True)
    with _env(world):
        assert _sync("req-orig-0001", user="u1").status_code == 200
        world.offering = "off-b"  # a classmate in another course of the same school
        assert _sync("req-orig-0002", user="u2").status_code == 200
    first, second = world.documents()
    assert first["blob_sha256"] == second["blob_sha256"] == SHA
    assert world.store.puts == 1 and len(world.db.rows["document_blobs"]) == 1
    world.extract.assert_called_once()  # the second upload ran no OCR
    # The reused text is the second row's own ciphertext, not a copy.
    assert second["extracted_text"] != first["extracted_text"]
    assert _text_of(second) == _text_of(first) == TEXT


def test_the_same_bytes_in_another_school_are_stored_and_read_again():
    world = _World(flag=True)
    with _env(world):
        assert _sync("req-orig-0001").status_code == 200
        world.offering = "off-other"
        assert _sync("req-orig-0002", user="u9").status_code == 200
    assert world.store.puts == 2
    assert world.extract.call_count == 2


def test_flag_off_the_upload_is_unchanged():
    world = _World(flag=False)
    with _env(world):
        assert _sync("req-orig-0001").status_code == 200
        assert _sync("req-orig-0002").status_code == 200
    assert all("blob_sha256" not in row for row in world.documents())
    assert world.store.objects == {} and world.store.puts == 0
    assert world.extract.call_count == 2
    assert not [c for c in world.db.calls if c[0].startswith("document_blob")]


def test_a_blocklisted_file_is_refused_with_451_before_anything_runs():
    world = _World(flag=True)
    world.db.rows["document_blob_blocks"].append(
        {"sha256": SHA, "reason": "dmca", "created_by": "admin"})
    with _env(world):
        r = _sync("req-orig-0001")
    assert r.status_code == 451
    body = r.json()
    assert body["detail"] == OriginalBlocked.DETAIL
    assert body["error"]["code"] == "original_blocked"
    assert world.documents() == [] and world.store.objects == {}
    world.extract.assert_not_called()


def test_a_store_outage_does_not_fail_the_upload():
    world = _World(flag=True)
    world.store.fail_puts = True
    with _env(world):
        r = _sync("req-orig-0001")
    assert r.status_code == 200
    (row,) = world.documents()
    assert "blob_sha256" not in row
    world.extract.assert_called_once()


def test_a_replay_keeps_nothing_new():
    world = _World(flag=True)
    with _env(world):
        assert _sync("req-orig-0001").status_code == 200
        assert _sync("req-orig-0001").status_code == 200  # the client's retry
    assert len(world.documents()) == 1
    assert world.store.puts == 1


# ── /upload (SSE) ───────────────────────────────────────────────────────────


def test_the_stream_stores_links_and_reuses():
    world = _World(flag=True)
    with _env(world):
        first = _stream("req-orig-0001")
        second = _stream("req-orig-0002", user="u2")
    assert first[-1][1]["step"] == "done" and second[-1][1]["step"] == "done"
    rows = world.documents()
    assert [r["blob_sha256"] for r in rows] == [SHA, SHA]
    assert world.store.puts == 1
    world.extract.assert_called_once()
    assert _text_of(rows[1]) == TEXT


def test_the_stream_refuses_a_blocklisted_file_before_it_opens():
    world = _World(flag=True)
    world.db.rows["document_blob_blocks"].append(
        {"sha256": SHA, "reason": "dmca", "created_by": "admin"})
    with _env(world):
        r = TestClient(_app()).post(
            "/api/documents/upload",
            files={"file": ("week3.pdf", io.BytesIO(PDF), "application/pdf")},
            data={"course_id": "c-1", "user_id": "u1"},
            headers={"X-Request-ID": "req-orig-0001"})
    assert r.status_code == 451
    assert world.documents() == []


def test_the_stream_flag_off_is_unchanged():
    world = _World(flag=False)
    with _env(world):
        _stream("req-orig-0001")
    (row,) = world.documents()
    assert "blob_sha256" not in row and world.store.objects == {}


# ── the queued worker (document.process) ────────────────────────────────────


def _worker(intake_answer=None, *, side_effect=None):
    from tests.test_document_upload_jobs import _process, _staged_row

    take = MagicMock(return_value=intake_answer, side_effect=side_effect)
    extract = MagicMock(return_value=TEXT)
    with patch.object(dj, "take_original_sync", take):
        out = _process(_staged_row(file_data=encrypt_bytes(
            PDF, bind=bind("document_uploads", "file_data", "up-1"))), extract=extract)
    return SimpleNamespace(**vars(out), take=take)


def test_the_worker_links_the_original_and_reuses_its_text():
    out = _worker(intake.OriginalIntake(sha256=SHA, text=TEXT))
    out.take.assert_called_once_with(user_id="u1", offering_id="off-1", data=PDF,
                                     mime_type="application/pdf")
    out.extract.assert_not_called()
    assert out.persist.call_args.kwargs["blob_sha256"] == SHA
    assert out.persist.call_args.kwargs["extracted_text"] == TEXT
    assert out.uploads.row["stage"] == "done"


def test_the_worker_with_nothing_kept_extracts_as_before():
    out = _worker(intake.NOTHING)
    out.extract.assert_called_once()
    assert out.persist.call_args.kwargs["blob_sha256"] is None


def test_the_worker_records_a_blocklisted_file_as_blocked():
    out = _worker(side_effect=OriginalBlocked(OriginalBlocked.DETAIL))
    out.extract.assert_not_called()
    out.persist.assert_not_called()
    assert out.uploads.row["stage"] == "failed"
    assert out.uploads.row["error_code"] == dj.ERR_BLOCKED


def test_a_blocked_queued_upload_answers_451_on_sync(monkeypatch):
    import asyncio

    monkeypatch.setattr(dj, "stage_and_enqueue", lambda **_k: "up-1")

    async def done(*_a, **_k):
        return dj.Watch(kind=dj.FAILED, row={"error_code": dj.ERR_BLOCKED})
    monkeypatch.setattr(dj, "wait_for_upload", done)
    with pytest.raises(OriginalBlocked):
        asyncio.run(dj.sync_via_queue(user_id="u1"))
    assert dj._error_message(dj.ERR_BLOCKED) == OriginalBlocked.DETAIL
