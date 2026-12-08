"""documents_user_request_key: one live document per (user_id, request_id).

Migration 20261203100843 puts back the unique key the idempotent upload replay
was written against (0018's index was lost when 0025 recreated the table). The
replay lookup is check-then-act, so two attempts of one X-Request-ID can both
miss it; the key then refuses the second insert.

These tests model that refusal where it happens: the `documents` fake below
keeps rows and raises, from `insert`, the `httpx.HTTPStatusError` (409, body
code 23505) that `db.connection` raises for PostgREST's answer. The racing
attempt is modelled too: it saves its document right after this attempt's
first lookup missed. Nothing here patches `_persist_document` or
`_existing_doc_by_request_id`, so the real insert path and the real read-back
run against the conflict.

The same paths run with `unique=False` (an environment where the migration
skipped the key because it already held duplicates, or has not applied it):
the upload saves as it did before.
"""
from __future__ import annotations

import asyncio
import contextlib
import io
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from db.connection import is_unique_violation
from db.scope import in_service_scope
from services import document_jobs as dj
from services.documents import library
from services.documents import persistence
from tests.split_patches import patch_documents

USER, OFFERING, REQUEST_ID = "u1", "off-1", "req-race-1"


def _pg_error(status: int, code: str, message: str, details: str | None = None):
    """The error `db.connection` raises for a PostgREST refusal: httpx's
    `raise_for_status()` exception, with PostgREST's JSON body on the response."""
    request = httpx.Request("POST", "http://test/rest/v1/documents")
    response = httpx.Response(status, request=request, json={
        "code": code, "details": details, "hint": None, "message": message,
    })
    return httpx.HTTPStatusError(
        f"Client error '{status}' for url '{request.url}'", request=request, response=response,
    )


def _key_conflict():
    return _pg_error(
        409, "23505",
        'duplicate key value violates unique constraint "documents_user_request_key"',
        f"Key (user_id, request_id)=({USER}, {REQUEST_ID}) already exists.",
    )


def _result():
    from tests.test_documents_routes import _make_orchestrator_result

    return _make_orchestrator_result(concept_names=["Backprop"])


class _Documents:
    """The `documents` table as the upload paths use it.

    `unique=True` enforces the key the migration adds, over live rows only,
    exactly as the partial index does. `racer`, when set, runs once, right
    after a lookup has answered "no such document": the other attempt of the
    same request saving first.
    """

    def __init__(self, *, unique: bool = True):
        self.unique = unique
        self.rows: list[dict] = []
        self.insert_calls = 0
        self.racer = None

    @staticmethod
    def _matches(row: dict, filters: dict) -> bool:
        for key, want in filters.items():
            have = row.get(key)
            if want == "is.null":
                ok = have is None
            elif want == "not.is.null":
                ok = have is not None
            else:
                assert want.startswith("eq."), want
                ok = have == want[3:]
            if not ok:
                return False
        return True

    def _holds_key(self, row: dict) -> bool:
        return any(
            r.get("deleted_at") is None
            and r.get("user_id") == row.get("user_id")
            and r.get("request_id") == row.get("request_id")
            for r in self.rows
        )

    def select(self, columns="*", filters=None, **_):
        hits = [r for r in self.rows if self._matches(r, filters or {})]
        if not hits and self.racer is not None:
            racer, self.racer = self.racer, None
            racer()
        if columns == "*":
            return [dict(r) for r in hits]
        return [{c: r.get(c) for c in columns.split(",")} for r in hits]

    def insert(self, row):
        self.insert_calls += 1
        if (self.unique and row.get("request_id") and row.get("deleted_at") is None
                and self._holds_key(row)):
            raise _key_conflict()
        self.rows.append(dict(row))
        return [dict(row)]

    def update(self, data, filters, **_):
        hits = [r for r in self.rows if self._matches(r, filters)]
        for r in hits:
            after = {**r, **data}
            if (self.unique and after.get("request_id") and after.get("deleted_at") is None
                    and any(o is not r and o.get("deleted_at") is None
                            and o.get("user_id") == after.get("user_id")
                            and o.get("request_id") == after.get("request_id")
                            for o in self.rows)):
                raise _key_conflict()
        for r in hits:
            r.update(data)
        return [dict(r) for r in hits]

    def __call__(self, name):
        handle = MagicMock()
        if name == "documents":
            handle.select.side_effect = self.select
            handle.insert.side_effect = self.insert
            handle.update.side_effect = self.update
            handle.aupdate = AsyncMock(side_effect=self.update)
        return handle

    def live(self) -> list[dict]:
        return [r for r in self.rows if r.get("deleted_at") is None]


def _save_as_the_other_attempt(docs: _Documents):
    """The racing attempt of the same request: it saves through the real
    `_persist_document`, so the stored row is a real one (sealed columns)."""
    def _save():
        persistence._persist_document(
            user_id=USER, offering_id=OFFERING, filename="notes.pdf", result=_result(),
            request_id=REQUEST_ID, course_id="c-1", char_count=10, extracted_text="winner text",
        )
    return _save


# ── the helper every conflict handler asks ──────────────────────────────────


@pytest.mark.parametrize("exc,expected", [
    (_pg_error(409, "23505", "duplicate key value violates unique constraint"), True),
    # PostgREST answers 409 for a foreign-key violation too.
    (_pg_error(409, "23503", "violates foreign key constraint"), False),
    (_pg_error(400, "23505", "not a conflict status"), False),
    (_pg_error(400, "PGRST204", "Could not find the 'request_id' column"), False),
    (RuntimeError("409 duplicate key value (23505)"), False),
])
def test_is_unique_violation_reads_the_sqlstate_of_a_409(exc, expected):
    assert is_unique_violation(exc) is expected


def test_is_unique_violation_survives_a_body_that_is_not_json():
    request = httpx.Request("POST", "http://test/rest/v1/documents")
    exc = httpx.HTTPStatusError(
        "409", request=request, response=httpx.Response(409, request=request, text="<html>"),
    )
    assert is_unique_violation(exc) is False


# ── _persist_document: the refused insert ───────────────────────────────────


def test_a_refused_insert_is_raised_once_and_pays_nothing():
    """The key refused the insert: another attempt saved this request. The
    insert is not retried (it is not a missing column), and the post-insert
    side effects (XP, `document.processed`) do not run a second time."""
    docs = _Documents()
    with patch_documents("table", side_effect=docs), \
         patch_documents("award_xp_safe") as award, \
         patch.object(persistence.events_service, "log_event") as log_event:
        _save_as_the_other_attempt(docs)()
        assert award.call_count == 1 and log_event.call_count == 1
        with pytest.raises(httpx.HTTPStatusError) as raised:
            _save_as_the_other_attempt(docs)()

    assert is_unique_violation(raised.value)
    assert docs.insert_calls == 2 and len(docs.rows) == 1
    assert award.call_count == 1 and log_event.call_count == 1


# ── POST /upload/sync ───────────────────────────────────────────────────────


def _sync_post(client, request_id=REQUEST_ID):
    return client.post(
        "/api/documents/upload/sync",
        files={"file": ("notes.pdf", io.BytesIO(b"%PDF-1.4 x"), "application/pdf")},
        data={"course_id": "c-1", "user_id": USER},
        headers={"X-Request-ID": request_id},
    )


def _text(n: int = 120) -> str:
    return "document text " * (n // 14 + 1)


@contextlib.contextmanager
def _upload_env(docs: _Documents):
    """The upload routes against the `documents` fake: guards, OCR and the
    model stubbed; the post-insert side effects observable."""
    with contextlib.ExitStack() as stack:
        enter = stack.enter_context
        enter(patch_documents("_validate_user"))
        enter(patch_documents("require_course_enrollment", return_value=OFFERING))
        enter(patch.object(dj, "flag_on", return_value=False))
        enter(patch_documents("extract_text_from_file", return_value=_text()))
        enter(patch_documents("process_document", AsyncMock(return_value=_result())))
        enter(patch_documents("table", side_effect=docs))
        log_event = enter(patch.object(persistence.events_service, "log_event"))
        yield SimpleNamespace(
            award=enter(patch_documents("award_xp_safe")),
            # the post-response index (+ the learning loop's check-item
            # drafting, one chained task: services/documents/post_roll.py)
            sched=enter(patch_documents("_index_then_check_items")),
            refresh=enter(patch_documents("_refresh_course_context")),
            achievements=enter(patch_documents("_check_upload_achievements")),
            processed_events=lambda: sum(
                1 for c in log_event.call_args_list if c.args[:1] == ("document.processed",)),
        )


def test_sync_upload_that_loses_the_race_answers_with_the_replay_of_the_winner():
    docs = _Documents()
    docs.racer = _save_as_the_other_attempt(docs)
    client = TestClient(app_())
    with _upload_env(docs) as env:
        lost = _sync_post(client)
        # A later retry of the same request takes the lookup at the top.
        replayed = _sync_post(client)

    assert lost.status_code == 200 and replayed.status_code == 200
    (winner,) = docs.live()
    assert docs.insert_calls == 2  # this attempt did insert, and was refused
    assert lost.json()["id"] == winner["id"]
    # Byte for byte what the select path answers for the same row.
    assert lost.content == replayed.content
    assert lost.json()["summary"] == "A concise overview." and lost.json()["categories"] == []
    # One document, one payout, one event: the winner's.
    assert env.award.call_count == 1
    assert env.award.call_args.kwargs["source_id"] == winner["id"]
    assert env.processed_events() == 1
    # The winner's request runs its own post-roll; this one adds none.
    env.sched.assert_not_called()
    env.refresh.assert_not_called()
    env.achievements.assert_not_called()


def test_sync_upload_without_the_key_saves_as_it_did_before():
    """No key (the migration skipped it, or has not run): the insert is
    accepted and the upload answers with its own row. The duplicate this
    leaves is what the key prevents; nothing errors."""
    docs = _Documents(unique=False)
    docs.racer = _save_as_the_other_attempt(docs)
    with _upload_env(docs) as env:
        r = _sync_post(TestClient(app_()))

    assert r.status_code == 200
    assert len(docs.live()) == 2
    assert r.json()["id"] == docs.live()[1]["id"]
    env.sched.assert_called_once()


def test_sync_upload_still_fails_when_the_insert_is_refused_and_nobody_saved_it():
    """A refusal with no saved row to answer with stays an error: the handler
    adopts a winner, it does not swallow failures."""
    docs = _Documents()
    refused = MagicMock(side_effect=_pg_error(409, "23503", "violates foreign key constraint"))
    with _upload_env(docs), patch.object(docs, "insert", refused):
        r = _sync_post(TestClient(app_(), raise_server_exceptions=False))
    assert r.status_code == 500
    assert docs.rows == []


# ── POST /upload (SSE) ──────────────────────────────────────────────────────


def test_stream_upload_that_loses_the_race_reports_the_document_the_winner_saved():
    from tests.test_upload_sse_state import _agent_patches, _parse_sse

    docs = _Documents()
    docs.racer = _save_as_the_other_attempt(docs)
    a, b, c, d = _agent_patches()
    with _upload_env(docs) as env, a, b, c, d, patch_documents("_spawn_post_roll") as spawn:
        with TestClient(app_()).stream(
            "POST", "/api/documents/upload",
            files={"file": ("notes.pdf", io.BytesIO(b"%PDF-1.4 x"), "application/pdf")},
            data={"course_id": "c-1", "user_id": USER},
            headers={"X-Request-ID": REQUEST_ID},
        ) as r:
            assert r.status_code == 200
            events = _parse_sse(r.read())

    (winner,) = docs.live()
    assert docs.insert_calls == 2
    steps = [(t, d["step"]) for t, d in events]
    assert ("error", "failed") not in steps
    assert steps[-1] == ("status", "done")
    assert events[-1][1]["data"]["document_id"] == winner["id"]
    assert env.award.call_count == 1 and env.processed_events() == 1
    spawn.assert_not_called()


# ── the document.process worker ─────────────────────────────────────────────


def test_worker_that_loses_the_race_records_the_document_the_winner_saved():
    from tests.test_document_upload_jobs import _agent_patches, _staged_row, _Uploads

    docs = _Documents()
    docs.racer = _save_as_the_other_attempt(docs)
    uploads = _Uploads(_staged_row(request_id=REQUEST_ID))
    patches = list(_agent_patches())
    with patch.object(dj, "table", uploads), \
         patch_documents("table", side_effect=docs), \
         patch_documents("extract_text_from_file", return_value=_text()), \
         patch_documents("award_xp_safe") as award, \
         patch_documents("_refresh_course_context") as refresh, \
         patch_documents("_check_upload_achievements"), \
         patch.object(persistence.events_service, "log_event"), \
         patch("services.document_indexing.schedule_document_index") as sched:
        for p in patches:
            p.start()
        try:
            dj._run_document_process_job({"upload_id": "up-1"})
        finally:
            for p in patches:
                p.stop()

    (winner,) = docs.live()
    assert docs.insert_calls == 2
    assert uploads.row["stage"] == "done"
    assert uploads.row["document_id"] == winner["id"]
    assert award.call_count == 1
    sched.assert_not_called()
    refresh.assert_not_called()


# ── Trash restore: the key belongs to the newer document ────────────────────


def _restore(docs: _Documents, document_id: str):
    seen: list[tuple[bool, dict]] = []
    real_update = docs.update

    def _recording_update(data, filters=None, **kw):
        seen.append((in_service_scope(), dict(data)))
        return real_update(data, filters or kw.get("filters"))

    handle = MagicMock()
    handle.aupdate = AsyncMock(side_effect=_recording_update)
    requeue, schedule = AsyncMock(), MagicMock()
    with patch.object(library, "table", lambda name: handle), \
         patch.object(library, "requeue_document", requeue), \
         patch.object(library, "schedule_document_index", schedule):
        asyncio.run(library.restore_document(document_id, USER))
    return seen, requeue, schedule


def test_restore_gives_up_the_request_key_a_newer_upload_took():
    """Upload, trash it, retry the upload (a new document under the same
    X-Request-ID), then restore the first: both documents are live, and the
    key stays with the newer one, which is what the replay answers with."""
    docs = _Documents()
    docs.rows = [
        {"id": "old", "user_id": USER, "request_id": REQUEST_ID, "deleted_at": "2026-12-01T00:00:00Z"},
        {"id": "new", "user_id": USER, "request_id": REQUEST_ID, "deleted_at": None},
    ]
    seen, requeue, schedule = _restore(docs, "old")

    by_id = {r["id"]: r for r in docs.rows}
    assert by_id["old"]["deleted_at"] is None and by_id["old"]["request_id"] is None
    assert by_id["new"]["request_id"] == REQUEST_ID
    # The student's own write first; the retry that clears request_id (not in
    # authenticated's column grant) runs as the service role.
    assert seen == [
        (False, {"deleted_at": None}),
        (True, {"deleted_at": None, "request_id": None}),
    ]
    requeue.assert_awaited_once_with("old", USER)
    schedule.assert_called_once_with("old", USER)
    assert in_service_scope() is False


def test_restore_without_a_collision_is_one_write_as_the_student():
    docs = _Documents()
    docs.rows = [{"id": "old", "user_id": USER, "request_id": REQUEST_ID,
                  "deleted_at": "2026-12-01T00:00:00Z"}]
    seen, requeue, _ = _restore(docs, "old")

    assert seen == [(False, {"deleted_at": None})]
    assert docs.rows[0]["deleted_at"] is None and docs.rows[0]["request_id"] == REQUEST_ID
    requeue.assert_awaited_once_with("old", USER)


def test_restore_does_not_swallow_any_other_refusal():
    handle = MagicMock()
    handle.aupdate = AsyncMock(side_effect=_pg_error(409, "23503", "violates foreign key constraint"))
    requeue = AsyncMock()
    with patch.object(library, "table", lambda name: handle), \
         patch.object(library, "requeue_document", requeue):
        with pytest.raises(httpx.HTTPStatusError):
            asyncio.run(library.restore_document("old", USER))
    assert handle.aupdate.await_count == 1
    requeue.assert_not_awaited()


def app_():
    from main import app

    return app
