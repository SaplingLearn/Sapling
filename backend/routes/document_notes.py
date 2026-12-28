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

from typing import Literal

from fastapi import APIRouter, Body, Request
from pydantic import BaseModel, Field

from models import CHAT_MESSAGE_MAX, Id
from routes.documents import _require_owned_document, _session_or_self, _upload_request_id
from services.crisis import support as crisis_support
from services.documents import notes_api

router = APIRouter()


class NotesTurn(BaseModel):
    role: Literal["user", "ai"]
    text: str


class NotesAskBody(BaseModel):
    """What Ask Clov sends. Only the message is capped here: the rest is
    whatever is on screen, and `notes_api.question` cuts it to what the model
    is given."""

    user_id: Id
    message: str = Field(max_length=CHAT_MESSAGE_MAX)
    notes: str = ""
    quote: str | None = None
    history: list[NotesTurn] = []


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
    """Draft the notes again from the source document, keeping the old ones."""
    user_id = await _session_or_self(body.get("user_id"), request)
    await _require_owned_document(document_id, user_id)
    return await notes_api.regenerate(document_id, user_id, _upload_request_id(request))


@router.post("/doc/{document_id}/notes/restore")
async def restore_document_notes(
    document_id: str, request: Request, body: dict = Body(default={}),
):
    """Go back to the notes the last regenerate replaced."""
    user_id = await _session_or_self(body.get("user_id"), request)
    await _require_owned_document(document_id, user_id)
    return await notes_api.restore(document_id, user_id)


@router.post("/doc/{document_id}/notes/ask")
async def ask_document_notes(document_id: str, request: Request, body: NotesAskBody):
    """Ask Clov one question about the notes on screen."""
    # docs/safety/crisis-support.md: the typed message blocks, before every limit and budget
    if crisis := await crisis_support.screen_async(
        request, body.user_id, "document_notes_chat", body.message,
    ):
        return crisis_support.json_body(crisis)
    user_id = await _session_or_self(body.user_id, request)
    await _require_owned_document(document_id, user_id)
    question = await notes_api.question(document_id, user_id, body.model_dump())
    # ...the notes and the rest of what Clov reads never block: the card shows
    # beside the reply, every turn, and is recorded once a day per document.
    screen = await crisis_support.screen_content_async(
        request, user_id, "document_notes_chat", *question.student_texts(),
        once_a_day=(document_id,),
    )
    return await crisis_support.alongside(
        screen, notes_api.ask(question, user_id, _upload_request_id(request)),
    )
