"""
backend/routes/document_notes.py

``/api/documents/doc/{document_id}/notes``: a document's editable notes page
(/library/{id}/notes). Mounted at the documents prefix beside
routes/documents.py (which is at its 600-line cap), whose acting-user and
ownership checks it shares. The bodies live in services/documents/notes_api.py
(#118): the agent runs, the prompts and the generate-once rule are that
module's business.
"""
from __future__ import annotations

from fastapi import APIRouter, Body, Request

from routes.documents import _require_owned_document, _session_or_self, _upload_request_id
from services.documents import notes_api

router = APIRouter()


@router.get("/doc/{document_id}/notes")
async def get_document_notes(
    document_id: str, request: Request, user_id: str | None = None,
):
    """The notes for a document, generated on the first read."""
    user_id = await _session_or_self(user_id, request)
    await _require_owned_document(document_id, user_id)
    return await notes_api.read(document_id, user_id, _upload_request_id(request))


@router.put("/doc/{document_id}/notes")
async def save_document_notes(document_id: str, request: Request, body: dict = Body(...)):
    """Save the notes. Called on the editor's autosave debounce."""
    user_id = await _session_or_self(body.get("user_id"), request)
    await _require_owned_document(document_id, user_id)
    return await notes_api.save(document_id, user_id, body)


@router.post("/doc/{document_id}/notes/regenerate")
async def regenerate_document_notes(
    document_id: str, request: Request, body: dict = Body(default={}),
):
    """Rebuild the notes from the source document, replacing the edits."""
    user_id = await _session_or_self(body.get("user_id"), request)
    await _require_owned_document(document_id, user_id)
    return await notes_api.regenerate(document_id, user_id, _upload_request_id(request))


@router.post("/doc/{document_id}/notes/ask")
async def ask_document_notes(document_id: str, request: Request, body: dict = Body(...)):
    """Ask Clov one question about the notes on screen."""
    user_id = await _session_or_self(body.get("user_id"), request)
    await _require_owned_document(document_id, user_id)
    return await notes_api.ask(document_id, user_id, body, _upload_request_id(request))
