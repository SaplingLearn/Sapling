"""
backend/services/documents/notes_api.py

The handler bodies behind ``/api/documents/doc/{id}/notes`` — read (generating
on the first request, outside the Library workspace), save, regenerate, go back to the notes a regenerate
replaced, and Ask Clov.

The route is the HTTP surface only (#118); everything it does lives here. The
storage boundary is ``doc_notes.py`` and ``note_versions.py``, which own the
encryption; this owns the two agent runs and the shape of each answer.
"""
from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from typing import Literal

from fastapi import HTTPException

from agents import WORKER_LIMITS
from agents.deps import SaplingDeps
from agents.document_notes import document_notes_agent, document_notes_chat_agent
from agents.usage import record_agent_usage
from services import abuse_limits, integrity_guard
from services.academics import offering_course_id
from services.documents import doc_notes, note_progress, note_saves, note_versions
from services.documents.library import read_owned_document
from services.llm_budget import budget_error_in
from services.note_guard import open_note_guard
from services.request_limits import aenforce_abuse_limit

logger = logging.getLogger(__name__)

#: How many earlier turns Ask Clov is given. Enough to follow a thread,
#: bounded so a long chat cannot grow the prompt without limit.
_HISTORY_TURNS = 5

#: Caps on what one question may carry.
_MAX_QUOTE = 4_000
_MAX_HISTORY = 6_000

#: Asked about an original with no text in it, such as a photo of a page.
UNREADABLE_REPLY = (
    "I can't read any text in this file, so I can't answer questions about it. "
    "If it is a scan or a photo, try uploading a version with selectable text."
)


def agent_failure(e: Exception, action: str) -> HTTPException:
    """What a failed document-notes run answers, logged.

    The same split as ``routes/notes.py::_run_note_worker``: a budget trip is
    deterministic (retrying the same document fails identically) and answers
    413, while unexpected model behavior is a real bug and answers 500 with a
    traceback in the log.

    A `ModelHTTPError` is neither. The provider refused the call — a key that
    is wrong or expired, a rate limit, an outage — and that is not an internal
    error of ours, so it answers 503 and says the model is unavailable rather
    than "something went wrong". A misconfigured key used to surface as a bare
    500, which sent the reader looking in the wrong place entirely.
    """
    from pydantic_ai.exceptions import ModelHTTPError, UsageLimitExceeded

    if (budget := budget_error_in(e)) is not None:
        return HTTPException(status_code=429, detail=budget.detail)
    if isinstance(e, UsageLimitExceeded):
        logger.warning("document notes %s hit its usage budget", action, exc_info=e)
        return HTTPException(
            status_code=413,
            detail=(
                f"This document is too long to {action} automatically. "
                "Try a shorter document."
            ),
        )
    if isinstance(e, ModelHTTPError):
        logger.error(
            "document notes %s: the model refused the call (%s)", action, e.status_code,
        )
        return HTTPException(
            status_code=503,
            detail="The writing model is unavailable right now. Try again shortly.",
        )
    logger.error("document notes %s failed unexpectedly", action, exc_info=e)
    return HTTPException(
        status_code=500, detail="Something went wrong generating these notes.",
    )


async def run_agent(agent, prompt: str, deps: SaplingDeps, *, action: str) -> str:
    """Run one of the document-notes workers under WORKER_LIMITS."""
    from pydantic_ai.exceptions import (
        ModelHTTPError, UnexpectedModelBehavior, UsageLimitExceeded,
    )

    try:
        result = await agent.run(prompt, deps=deps, usage_limits=WORKER_LIMITS)
    except (UsageLimitExceeded, ModelHTTPError, UnexpectedModelBehavior) as e:
        raise agent_failure(e, action) from e
    record_agent_usage(result, feature="document_notes", user_id=deps.user_id)
    return str(result.output or "")


async def load_document(
    document_id: str, user_id: str, *, limit: int | None = doc_notes.MAX_SOURCE_CHARS,
) -> dict:
    """The document a notes request is about, with its source text (the first
    ``limit`` characters) and the abstract course id the agents are given as
    context."""
    text, doc = await doc_notes.source_text(document_id, user_id, limit=limit)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    doc["_source_text"] = text
    doc["course_id"] = (
        await asyncio.to_thread(offering_course_id, doc.get("offering_id"))
        if doc.get("offering_id") else None
    )
    return doc


def _fits(content: str | None) -> None:
    if content is not None and len(content) > doc_notes.MAX_CONTENT:
        raise HTTPException(
            status_code=413,
            detail="These notes are too long to save. Try removing some blocks.",
        )


def _deps(user_id: str, doc: dict, request_id: str, feature: str) -> SaplingDeps:
    return SaplingDeps(
        user_id=user_id,
        course_id=doc.get("course_id"),
        supabase=None,
        request_id=request_id,
        feature=feature,
    )


def too_thin(doc: dict) -> bool:
    """Whether there is too little text to draft from. Decided BEFORE the
    call, not by the model: handed a line of text it writes a paragraph
    explaining that a line of text is not enough, which costs a request and
    reads like an apology."""
    return len((doc.get("_source_text") or "").strip()) < doc_notes.MIN_SOURCE_CHARS


async def draft(doc: dict, user_id: str, request_id: str) -> str:
    """The model's notes for a document, or ``""`` when it wrote none."""
    text = (doc.get("_source_text") or "").strip()
    prompt = (
        f"Document title: {doc.get('file_name') or 'Untitled'}\n"
        f"Document type: {doc.get('category') or 'other'}\n\n"
        'Document text:\n"""\n' + text + '\n"""\n'
    )
    html = await run_agent(
        document_notes_agent, prompt, _deps(user_id, doc, request_id, "document_notes"),
        action="draft notes for",
    )
    return doc_notes.clean_generated(html)


async def generate(doc: dict, user_id: str, request_id: str) -> str:
    """The body a document's notes open with: the model's, or an honest
    fallback.

    A document with nothing readable in it is NOT an error the page should
    show — the editor is perfectly usable empty, and the student can write
    their own. Only the guardrail failures in `run_agent` surface as HTTP
    errors.
    """
    if too_thin(doc):
        return doc_notes.too_thin_notes(doc)
    return await draft(doc, user_id, request_id) or doc_notes.fallback_notes(doc)


async def read(document_id: str, user_id: str, request_id: str) -> dict:
    """The notes for a document, and what the page can offer beside them.

    In the Library workspace a read never writes: a document without notes
    answers ``exists: false``, and Create Notes (note_writer.py) is what makes
    them.
    """
    if await note_progress.workspace_on(user_id):
        return await _read_only(document_id, user_id)
    notes = await _read(document_id, user_id, request_id)
    return notes | await note_versions.choices(document_id, user_id)


async def _read_only(document_id: str, user_id: str) -> dict:
    row = await note_progress.read(document_id, user_id)
    progress = note_progress.progress_of(row)
    if not row or progress == "none":
        doc = await read_owned_document(document_id, user_id, columns="id,file_name")
        return {
            "document_id": document_id, "user_id": user_id, "exists": False,
            "title": (doc or {}).get("file_name") or "Notes", "content": "", "final": False,
            "unfinished": False, "created_at": "", "updated_at": "",
        }
    row.pop("draft_part", None)
    return (
        doc_notes.decrypt_row(row)
        | {"exists": True, "unfinished": progress == "unfinished"}
        | await note_versions.choices(document_id, user_id)
    )


async def _read(document_id: str, user_id: str, request_id: str) -> dict:
    """The notes for a document, generated on the first read.

    Generation happens once: the generated body is stored straight away, so a
    reload — or a second tab — gets the same document rather than a second
    draft, and every edit after that is the student's.

    A generation that fails does NOT fail the read. The draft is a convenience,
    not a precondition: a student whose model call died still gets the editor,
    titled, and can write the notes themselves — where raising here took the
    whole page down with it and left them nothing. Nothing is stored in that
    case, so the next open tries the draft again.
    """
    stored = await doc_notes.get_notes(document_id, user_id)
    if stored and (stored.get("content") or "").strip():
        return stored

    doc = await load_document(document_id, user_id)
    title = (stored or {}).get("title") or doc.get("file_name") or "Notes"
    try:
        content = await generate(doc, user_id, request_id)
    except HTTPException as e:
        if e.status_code < 500 and e.status_code != 413:
            raise
        logger.warning(
            "document notes draft unavailable for %s (%s); opening an empty editor",
            document_id, e.status_code,
        )
        return (stored or {}) | {
            "document_id": document_id, "user_id": user_id,
            "title": title, "content": "", "final": False,
            "draft_failed": True,
        }
    return await doc_notes.save_notes(
        document_id, user_id, title=title, content=content,
    )


async def save(document_id: str, user_id: str, body: dict) -> dict:
    """Save the notes. The editor autosaves on a debounce, so this is called
    often and writes only the fields it is given — an autosaved body must not
    clear the title, and Finalize must not clear the body.

    A body with ``base_version`` (the Library workspace) is refused when the
    stored notes have moved on from it (note_saves.py)."""
    content = body.get("content")
    _fits(content)
    if "base_version" in body:
        return await note_saves.save(
            document_id, user_id, base=body["base_version"],
            fields={
                k: body[k] for k in ("title", "content", "final") if body.get(k) is not None
            },
            settled=body.get("unfinished") is False,
        )
    saved = await doc_notes.save_notes(
        document_id, user_id,
        title=body.get("title"),
        content=content,
        final=body.get("final"),
    )
    if body.get("unfinished") is False:
        await note_progress.settle(document_id, user_id)
    return saved


async def resolve(
    document_id: str, user_id: str, *, keep: Literal["newer", "mine"], title: str, content: str,
) -> dict:
    """End a save that was refused: put the student's page (``mine``) or the
    stored notes (``newer``) first, and keep the other as an earlier version."""
    _fits(content)
    notes = await note_versions.keep_both(
        document_id, user_id, title=title, content=content, mine=keep == "mine",
    )
    return notes | await note_versions.choices(document_id, user_id)


async def regenerate(document_id: str, user_id: str, request_id: str) -> dict:
    """Draft the notes again from the source document, keeping the ones this
    replaces (`restore`). The page asks for confirmation before calling it.

    Only a real draft replaces anything. The stand-ins `generate` opens an
    empty page with would be a line of apology in place of the student's work.
    """
    doc = await load_document(document_id, user_id)
    if too_thin(doc):
        raise HTTPException(
            status_code=422,
            detail="This document has too little text to write notes from. "
                   "Your notes have not changed.",
        )
    content = await draft(doc, user_id, request_id)
    if not content.strip():
        raise HTTPException(
            status_code=503,
            detail="No new notes came back. Your notes have not changed. Try again shortly.",
        )
    notes = await note_versions.replace(
        document_id, user_id, title=doc.get("file_name") or "Notes", content=content,
    )
    if await note_progress.workspace_on(user_id):
        at = await note_progress.settle(document_id, user_id)
        notes = notes | ({"updated_at": at} if at else {})
    return notes | await note_versions.choices(document_id, user_id)


async def restore(document_id: str, user_id: str) -> dict:
    """Go back to the notes the last regenerate replaced. The ones on the page
    are kept in turn, so this can be undone by doing it again."""
    notes = await note_versions.restore(document_id, user_id)
    return notes | await note_versions.choices(document_id, user_id)


@dataclass(frozen=True)
class Question:
    """One question to Clov, cut to what the model will be given, so that what
    is screened and guarded is exactly what is read."""

    doc: dict
    message: str
    notes: str
    quote: str
    history: list[dict]
    #: The original's text, when that is what is open and not the notes. It is
    #: uploaded course material, which is neither screened nor guarded (the
    #: reply is guarded as always).
    original: str | None = None

    def student_texts(self) -> tuple[str, ...]:
        """The student's writing around the message: the document's name, the
        notes, the passage and their own earlier turns (never Clov's)."""
        return (
            self.doc.get("file_name") or "", self.notes, self.quote,
            *(h["text"] for h in self.history if h["role"] == "user"),
        )

    def guarded_texts(self) -> tuple[str, ...]:
        """Everything the client sent that the model reads. Both sides of the
        chat: the client supplies Clov's turns too, so a check pasted as one
        is still a check the student brought here."""
        return (
            self.message, self.doc.get("file_name") or "", self.notes, self.quote,
            *(h["text"] for h in self.history),
        )

    def prompt(self) -> str:
        turns = "\n".join(
            f"{'Student' if h['role'] == 'user' else 'Tutor'}: {h['text']}" for h in self.history
        )[:_MAX_HISTORY]
        return (
            self._page()
            + (f"\nEarlier in this chat:\n{turns}\n" if turns else "")
            + (f'\nThe student selected this passage:\n"{self.quote}"\n'
               if self.quote else "")
            + f"\nStudent: {self.message}"
        )

    def _page(self) -> str:
        """What the student has open, as the model reads it."""
        name = self.doc.get("file_name") or "Untitled"
        if self.original is None:
            return (
                f'The student is working in their notes document "{name}".\n\n'
                'Their current notes:\n"""\n' + self.notes + '\n"""\n'
            )
        cut = len(self.original) > doc_notes.MAX_SOURCE_CHARS
        return (
            f'The student is reading "{name}", a document they uploaded. They '
            "are not in their notes, so answer from the document.\n\n"
            'The text of the document:\n"""\n'
            + self.original[:doc_notes.MAX_SOURCE_CHARS] + '\n"""\n'
            + ("\nThat is only the first part of a longer document. If the answer "
               "is not in it, say that you could read only the first part.\n" if cut else "")
        )


async def question(document_id: str, user_id: str, body: dict) -> Question:
    """The question an Ask Clov request carries.

    The client sends the notes text it is actually showing, since the student
    may have unsaved edits, along with the recent turns and the passage they
    selected. About the original it sends no text, and any it does is dropped:
    the document is read here.
    """
    message = (body.get("message") or "").strip()
    if not message:
        raise HTTPException(status_code=400, detail="Ask Clov a question first.")
    about_original = body.get("about") == "original"
    doc = await load_document(document_id, user_id, limit=None)
    return Question(
        doc=doc,
        message=message,
        original=(doc.get("_source_text") or "") if about_original else None,
        notes="" if about_original else (body.get("notes") or "")[:doc_notes.MAX_SOURCE_CHARS],
        quote=(body.get("quote") or "")[:_MAX_QUOTE],
        history=[
            {**h, "text": h["text"][:_MAX_HISTORY]}
            for h in (body.get("history") or [])[-_HISTORY_TURNS:]
        ],
    )


async def ask(asked: Question, user_id: str, request_id: str) -> dict:
    """Clov's answer, behind the note chat's limit and integrity guard (spec
    §13 A125): text quoting one of the student's open checks never reaches the
    model, and a reply stating one's answer is never served. The crisis screen
    is the route's, before any of this."""
    await aenforce_abuse_limit(abuse_limits.NOTE_AI_ACTION, user_id)
    guard = await open_note_guard(user_id, "document_notes_chat", asked.guarded_texts())
    if guard.refused:
        return {"reply": integrity_guard.REFUSED_REPLY, "integrity": "refused"}
    if asked.original is not None and not asked.original.strip():
        return {"reply": UNREADABLE_REPLY}
    reply = (await run_agent(
        document_notes_chat_agent, asked.prompt(),
        _deps(user_id, asked.doc, request_id, "document_notes_chat"),
        action="answer about",
    )).strip()
    if not await asyncio.to_thread(guard.screen, reply):
        return {"reply": integrity_guard.WITHHELD_REPLY, "integrity": "withheld"}
    return {"reply": reply}
