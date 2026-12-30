"""
backend/routes/clov.py

``/api/clov``: Clov in the Library, one conversation about whatever is open
there. The bodies live in ``services/clov/`` (#118); a document that is not the
student's is a 404 from the read itself (``services/clov/sources.py``).
"""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

import services.clov as clov
from models import CHAT_MESSAGE_MAX, Id
from routes.documents import _session_or_self, _upload_request_id
from services.crisis import support as crisis_support

router = APIRouter()


class Turn(BaseModel):
    role: Literal["user", "ai"]
    text: str


class OpenDocument(BaseModel):
    """One document the student has open."""

    document_id: Id
    view: Literal["notes", "original"]
    #: The notes as they are on the page, with edits that are not saved yet.
    #: None: read the saved ones. Never used for an original.
    notes: str | None = None
    #: Those notes can be changed there, so Clov may suggest changes to them.
    editable: bool = False


class AskBody(BaseModel):
    """What Clov is asked. Only the message is capped here: the rest is
    whatever is on screen, cut in ``services/clov`` to what the model gets."""

    user_id: Id
    message: str = Field(max_length=CHAT_MESSAGE_MAX)
    #: The one being worked in first. None at all: the Library's list.
    sources: list[OpenDocument] = Field(default=[], max_length=clov.MAX_SOURCES)
    quote: str | None = None
    history: list[Turn] = []
    #: The saved chat it goes on with; None starts one.
    chat_id: Id | None = None
    #: The answer is to go in place of ``quote``.
    rewrite: bool = False


class RenameBody(BaseModel):
    user_id: Id
    title: str = Field(max_length=clov.MAX_TITLE)


@router.post("/ask")
async def ask_clov(request: Request, body: AskBody):
    """Ask Clov one question about what is open."""
    # docs/safety/crisis-support.md: the typed message blocks, before every limit and budget
    if crisis := await crisis_support.screen_async(
        request, body.user_id, "document_notes_chat", body.message,
    ):
        return crisis_support.json_body(crisis)
    user_id = await _session_or_self(body.user_id, request)
    question = await clov.question(user_id, body.model_dump())
    # ...the notes and the rest of what Clov reads never block: the card shows
    # beside the reply, every turn, and is recorded once a day per document.
    screen = await crisis_support.screen_content_async(
        request, user_id, "document_notes_chat", *question.student_texts(),
        once_a_day=question.document_ids(),
    )
    return await crisis_support.alongside(
        screen,
        clov.answer(
            question, user_id, _upload_request_id(request), keep=screen.support is None,
        ),
    )


@router.get("/chats")
async def list_clov_chats(request: Request, user_id: str):
    """The student's saved chats, the latest first."""
    return {"chats": await clov.list_chats(await _session_or_self(user_id, request))}


@router.get("/chats/{chat_id}")
async def read_clov_chat(request: Request, chat_id: str, user_id: str):
    return await clov.read_chat(chat_id, await _session_or_self(user_id, request))


@router.patch("/chats/{chat_id}")
async def rename_clov_chat(request: Request, chat_id: str, body: RenameBody):
    return await clov.rename_chat(chat_id, await _session_or_self(body.user_id, request), body.title)


@router.delete("/chats/{chat_id}")
async def delete_clov_chat(request: Request, chat_id: str, user_id: str):
    await clov.delete_chat(chat_id, await _session_or_self(user_id, request))
    return {"deleted": True}
