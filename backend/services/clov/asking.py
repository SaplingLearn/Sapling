"""
backend/services/clov/asking.py

One question to Clov and its answer. The crisis screen is the route's, before
any of this (docs/safety/crisis-support.md).
"""
from __future__ import annotations

import asyncio
from dataclasses import dataclass
from typing import Any

from fastapi import HTTPException

from agents.deps import SaplingDeps
from agents.document_notes import document_notes_chat_agent
from services import abuse_limits, integrity_guard
from services.clov import sources
from services.clov.sources import Source
from services.documents import run_agent
from services.note_guard import open_note_guard
from services.request_limits import aenforce_abuse_limit

#: The crisis screen's and the integrity guard's name for Clov.
SURFACE = "document_notes_chat"

#: How many earlier turns Clov is given. Enough to follow a thread, bounded so
#: a long chat cannot grow the prompt without limit.
_HISTORY_TURNS = 5
_MAX_QUOTE = 4_000
_MAX_HISTORY = 6_000

#: Asked only about files with no text in them, such as a photo of a page.
UNREADABLE_REPLY = (
    "I can't read any text in this file, so I can't answer questions about it. "
    "If it is a scan or a photo, try uploading a version with selectable text."
)


@dataclass(frozen=True)
class Question:
    """One question, cut to what the model will be given, so that what is
    screened and guarded is exactly what is read."""

    message: str
    sources: list[Source]
    quote: str
    history: list[dict]

    def document_ids(self) -> tuple[str, ...]:
        return tuple(sorted({s.document_id for s in self.sources if s.document_id}))

    def _written(self) -> tuple[str, ...]:
        """The names of the documents, the student's notes and the passage."""
        return (
            *(s.name for s in self.sources), *(s.text for s in self.sources if s.is_students()),
            self.quote,
        )

    def student_texts(self) -> tuple[str, ...]:
        """The student's writing around the message, with their own earlier
        turns (never Clov's)."""
        return (*self._written(), *(h["text"] for h in self.history if h["role"] == "user"))

    def guarded_texts(self) -> tuple[str, ...]:
        """Everything the client sent that the model reads. Both sides of the
        chat: the client supplies Clov's turns too, so a check pasted as one
        is still a check the student brought here."""
        return (self.message, *self._written(), *(h["text"] for h in self.history))

    def unreadable(self) -> bool:
        return all(s.view == "original" and not s.text.strip() for s in self.sources)

    def prompt(self) -> str:
        turns = "\n".join(
            f"{'Student' if h['role'] == 'user' else 'Tutor'}: {h['text']}" for h in self.history
        )[:_MAX_HISTORY]
        opened = (
            "The student has these open. They are working in the first one.\n\n"
            if len(self.sources) > 1 else "The student has this open.\n\n"
        )
        return (
            opened
            + "\n".join(s.block() for s in self.sources)
            + (f"\nEarlier in this chat:\n{turns}\n" if turns else "")
            + (f'\nThe student selected this passage:\n"{self.quote}"\n' if self.quote else "")
            + f"\nStudent: {self.message}"
        )


async def question(user_id: str, body: dict[str, Any]) -> Question:
    """The question a request carries, with its documents read."""
    message = (body.get("message") or "").strip()
    if not message:
        raise HTTPException(status_code=400, detail="Ask Clov a question first.")
    return Question(
        message=message,
        sources=await sources.read(body.get("sources") or [], user_id),
        quote=(body.get("quote") or "")[:_MAX_QUOTE],
        history=[
            {**h, "text": h["text"][:_MAX_HISTORY]}
            for h in (body.get("history") or [])[-_HISTORY_TURNS:]
        ],
    )


async def answer(asked: Question, user_id: str, request_id: str) -> dict:
    """Clov's answer, behind the notes' AI limit and the integrity guard (spec
    §13 A125): text quoting one of the student's open checks never reaches the
    model, and a reply stating one's answer is never served."""
    await aenforce_abuse_limit(abuse_limits.NOTE_AI_ACTION, user_id)
    guard = await open_note_guard(user_id, SURFACE, asked.guarded_texts())
    if guard.refused:
        return {"reply": integrity_guard.REFUSED_REPLY, "integrity": "refused"}
    if asked.unreadable():
        return {"reply": UNREADABLE_REPLY}
    deps = SaplingDeps(
        user_id=user_id, course_id=asked.sources[0].course_id, supabase=None,
        request_id=request_id, feature=SURFACE,
    )
    reply = (await run_agent(
        document_notes_chat_agent, asked.prompt(), deps, action="answer about",
    )).strip()
    if not await asyncio.to_thread(guard.screen, reply):
        return {"reply": integrity_guard.WITHHELD_REPLY, "integrity": "withheld"}
    return {"reply": reply}
