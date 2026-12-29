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

from contextlib import aclosing
from typing import Literal

from fastapi import APIRouter, Body, Request
from pydantic import BaseModel, Field
from sse_starlette.sse import EventSourceResponse

from models import CHAT_MESSAGE_MAX, Id
from routes.documents import _require_owned_document, _session_or_self, _upload_request_id
from services.agent_events import SSE_CACHE_CONTROL, sapling_event_to_sse
from services.crisis import support as crisis_support
from services.documents import note_writer, notes_api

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
    #: What the student has open. For their original nothing on screen is sent:
    #: the server reads the document.
    about: Literal["notes", "original"] = "notes"
    notes: str = ""
    quote: str | None = None
    history: list[NotesTurn] = []


class NotesResolveBody(BaseModel):
    """The page as the student has it, and which of the two they chose."""

    user_id: Id
    keep: Literal["newer", "mine"]
    title: str = ""
    content: str


@router.get("/doc/{document_id}/notes")
async def get_document_notes(
    document_id: str, request: Request, user_id: str | None = None,
):
    """The notes for a document. Outside the Library workspace (flag
    ``library_workspace``) the first read drafts them."""
    user_id = await _session_or_self(user_id, request)
    await _require_owned_document(document_id, user_id)
    return await notes_api.read(document_id, user_id, _upload_request_id(request))


@router.put("/doc/{document_id}/notes")
async def save_document_notes(document_id: str, request: Request, body: dict = Body(...)):
    """Save the notes. Called on the editor's autosave debounce. With a
    ``base_version`` that is out of date, 409 ``notes_changed``."""
    user_id = await _session_or_self(body.get("user_id"), request)
    await _require_owned_document(document_id, user_id)
    return await notes_api.save(document_id, user_id, body)


@router.post("/doc/{document_id}/notes/create")
async def create_document_notes(
    document_id: str, request: Request, body: dict = Body(default={}),
):
    """Write the document's notes as a stream of finished sections. Everything
    that can refuse the run is answered with its status before the stream
    opens; after that a failure is an ``error`` event."""
    user_id = await _session_or_self(body.get("user_id"), request)
    await _require_owned_document(document_id, user_id)
    request_id = _upload_request_id(request)
    draft = await note_writer.prepare(
        document_id, user_id, request_id, resume=body.get("resume") is True,
    )

    async def events():
        # aclosing: Stop, or a closed page, ends the model's run at once.
        async with aclosing(note_writer.stream(draft)) as stream:
            async for event in stream:
                yield sapling_event_to_sse(event)

    return EventSourceResponse(
        events(), headers={"X-Request-ID": request_id, "Cache-Control": SSE_CACHE_CONTROL},
    )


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


@router.post("/doc/{document_id}/notes/resolve")
async def resolve_document_notes(document_id: str, request: Request, body: NotesResolveBody):
    """End a refused save: keep the student's page or the stored notes, and
    put the other away as an earlier version."""
    user_id = await _session_or_self(body.user_id, request)
    await _require_owned_document(document_id, user_id)
    return await notes_api.resolve(
        document_id, user_id, keep=body.keep, title=body.title, content=body.content,
    )


@router.post("/doc/{document_id}/notes/ask")
async def ask_document_notes(document_id: str, request: Request, body: NotesAskBody):
    """Ask Clov one question about the notes on screen, or the original."""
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
