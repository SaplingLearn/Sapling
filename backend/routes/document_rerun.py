"""
backend/routes/document_rerun.py

``POST /api/documents/doc/{document_id}/rerun``: read a student's document
again from its kept original, as a stream of the upload's own steps. Mounted
at the documents prefix beside routes/documents.py (which is at its 600-line
cap). Every rule is services/documents/rerun.py.
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request
from sse_starlette.sse import EventSourceResponse

from services.agent_events import SSE_CACHE_CONTROL
from services.auth_guard import get_session_user_id, guard_off_loop
from services.documents.errors import OriginalNotFound, OriginalUnavailable, RerunConflict
from services.documents.rerun import Rerun, open_rerun, rerun_event_stream
from services.request_context import new_request_id

router = APIRouter()


class _RerunResponse(EventSourceResponse):
    """The stream, which gives the run's slot back even when it ended before
    its body began (then nothing in the body can)."""

    def __init__(self, run: Rerun):
        super().__init__(rerun_event_stream(run), headers={"Cache-Control": SSE_CACHE_CONTROL})
        self._run = run

    async def __call__(self, scope, receive, send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            self._run.settle()


@router.post("/doc/{document_id}/rerun")
async def rerun_document(document_id: str, request: Request) -> EventSourceResponse:
    """Run extraction again on the session user's own document."""
    user_id = await guard_off_loop(get_session_user_id, request)
    try:
        run = await open_rerun(
            document_id, user_id,
            getattr(request.state, "request_id", None) or new_request_id())
    except OriginalNotFound as exc:
        raise HTTPException(status_code=404, detail=exc.detail) from None
    except RerunConflict as exc:
        raise HTTPException(status_code=409, detail=exc.detail) from None
    except OriginalUnavailable as exc:
        raise HTTPException(status_code=503, detail=exc.detail) from None
    return _RerunResponse(run)
