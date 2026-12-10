"""A Trash restore re-queues the document as the service role (#115).

``documents.index_*`` are document_indexing's columns and are deliberately not
in authenticated's column UPDATE grant (20261108094130_rls_authenticated_grants
.sql), so under ``db_user_scope=enforce`` a reset written as the student was
refused (42501) and ``restore_document`` logged it and carried on: the document
came back with its chunks withdrawn and never indexed again. The reset now
lives in ``document_indexing.requeue_document``, under ``@runs_as_service``.
"""
from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, MagicMock

from db.scope import in_service_scope
from services import document_indexing as di
from services.documents import library


def test_requeue_document_writes_index_columns_as_the_service_role(monkeypatch):
    seen = {}

    async def _aupdate(data, **kwargs):
        seen["service"] = in_service_scope()
        seen["data"] = data
        seen["kwargs"] = kwargs
        return []

    handle = MagicMock()
    handle.aupdate = _aupdate
    monkeypatch.setattr(di, "table", lambda name: handle if name == "documents" else None)

    asyncio.run(di.requeue_document("d1", "u1"))

    assert seen["service"] is True
    assert seen["data"] == {
        "index_status": di.PENDING, "index_attempts": 0,
        "index_leased_at": None, "index_error": None,
    }
    assert seen["kwargs"]["filters"] == {"id": "eq.d1", "user_id": "eq.u1"}
    assert in_service_scope() is False  # the scope does not leak to the caller


def test_restore_clears_the_stamp_as_the_student_then_requeues(monkeypatch):
    calls = []

    async def _aupdate(data, **kwargs):
        calls.append(("stamp", in_service_scope(), data))
        return []

    handle = MagicMock()
    handle.aupdate = _aupdate
    monkeypatch.setattr(library, "table", lambda name: handle)
    requeue = AsyncMock()
    monkeypatch.setattr(library, "requeue_document", requeue)
    schedule = MagicMock()
    monkeypatch.setattr(library, "schedule_document_index", schedule)

    asyncio.run(library.restore_document("d1", "u1"))

    # deleted_at is a granted column: it stays on the student's own scope.
    assert calls == [("stamp", False, {"deleted_at": None})]
    requeue.assert_awaited_once_with("d1", "u1")
    schedule.assert_called_once_with("d1", "u1")
