"""
backend/services/documents/note_writer.py

Create Notes: a document's AI notes, written while the student watches
(``POST /api/documents/doc/{id}/notes/create``).

The model's answer is cut at its section headings as it arrives. Each finished
section is cleaned and stored BEFORE it is sent, so what the student has seen
is always what a reload finds, and stopping (closing the page, or Stop) costs
at most the section being written. A document longer than one model call reads
well is written part by part; ``note_progress`` remembers which part it was in,
and ``resume`` carries on from there.
"""
from __future__ import annotations

import asyncio
import re
from collections.abc import AsyncGenerator
from contextlib import aclosing
from dataclasses import dataclass

from fastapi import HTTPException

from agents import WORKER_LIMITS
from agents.deps import SaplingDeps
from agents.document_notes import document_notes_agent
from agents.usage import record_agent_usage
from services import abuse_limits
from services.agent_events import SaplingEvent
from services.documents import doc_notes, note_progress, notes_api
from services.documents.note_progress import Superseded
from services.request_limits import aenforce_abuse_limit

#: How much of the document one model call reads, the same as a Regenerate.
PART_CHARS = doc_notes.MAX_SOURCE_CHARS
#: How many parts one press writes: about 45 pages of dense text. Past it the
#: page says that the rest was not covered.
MAX_PARTS = 6

_HEADING = re.compile(r"<h2\b[^>]*>(.*?)</h2>", re.IGNORECASE | re.DOTALL)
_TAG = re.compile(r"<[^>]+>")


@dataclass
class Draft:
    """One press of Create Notes (or Continue Writing), claimed and ready."""

    document_id: str
    user_id: str
    request_id: str
    doc: dict
    parts: list[str]
    #: Counted from 1, like ``draft_part``.
    part: int
    covered: bool
    #: The page so far.
    written: str
    #: The row's ``updated_at`` as this draft last left it.
    at: str


def split_parts(text: str, size: int = PART_CHARS) -> list[str]:
    """``text`` in pieces of at most ``size``, cut between paragraphs where
    one ends in the last fifth of a piece, else between lines or words."""
    parts, rest = [], text.strip()
    while len(rest) > size:
        cut = next(
            (at for mark in ("\n\n", "\n", " ")
             if (at := rest.rfind(mark, size * 4 // 5, size)) > 0),
            size,
        )
        parts.append(rest[:cut].rstrip())
        rest = rest[cut:].lstrip()
    return [*parts, rest] if rest else parts


def section_end(html: str) -> int:
    """Where the first finished section of ``html`` stops: at the next section
    heading that is not inside a block. -1 while there is none."""
    at = html.find("<h2", 1)
    while at > 0:
        head = html[:at]
        if head.strip() and head.count("<div") == head.count("</div>"):
            return at
        at = html.find("<h2", at + 1)
    return -1


def clean_section(html: str) -> str:
    """``clean_generated`` for a piece of an answer: the closing fence of one
    wrapped in a code block arrives in a piece that has no opening fence."""
    out = doc_notes.clean_generated(html).rstrip()
    return out[:-3].rstrip() if out.endswith("```") else out


def headings(html: str) -> list[str]:
    return [t for m in _HEADING.findall(html) if (t := _TAG.sub("", m).strip())]


def part_prompt(draft: Draft) -> str:
    doc, n, total = draft.doc, draft.part, len(draft.parts)
    lines = [
        f"Document title: {doc.get('file_name') or 'Untitled'}",
        f"Document type: {doc.get('category') or 'other'}",
    ]
    if total > 1:
        lines.append(
            f"This is part {n} of {total} of a long document. Write the notes for this part only."
            + (" Do not write an opening paragraph." if n > 1 else "")
            + (" Do not write the Questions to Review checklist yet." if n < total else "")
        )
    if done := headings(draft.written):
        lines.append(
            "These sections are already on the page, in this order:\n"
            + "\n".join(f"- {h}" for h in done)
            + "\nCarry on after them. Keep their numbering going, and do not write "
              "any of them again."
        )
    return "\n".join(lines) + '\n\nDocument text:\n"""\n' + draft.parts[n - 1] + '\n"""\n'


async def prepare(document_id: str, user_id: str, request_id: str, *, resume: bool) -> Draft:
    """Everything that can refuse the run, so that a refusal is a status code
    and the stream only ever starts on a page that is this run's to write."""
    row = await note_progress.read(document_id, user_id)
    progress = note_progress.progress_of(row)
    if resume and progress != "unfinished":
        raise HTTPException(status_code=409, detail="These notes are already finished.")
    if not resume and progress != "none":
        raise HTTPException(status_code=409, detail="This document already has notes.")

    doc = await notes_api.load_document(document_id, user_id, limit=None)
    if notes_api.too_thin(doc):
        raise HTTPException(
            status_code=422,
            detail="There is not enough readable text in this file to write notes from.",
        )
    await aenforce_abuse_limit(abuse_limits.NOTE_AI_ACTION, user_id)

    every = split_parts(doc["_source_text"])
    parts = every[:MAX_PARTS]
    if resume and row:
        part = min(int(row["draft_part"]), len(parts))
        written = doc_notes.decrypt_row(row)["content"]
        if not written:
            # It has a body that does not open. Adding to "nothing" would
            # write over the only copy.
            raise HTTPException(
                status_code=500, detail="These notes could not be read, so nothing was added.",
            )
        try:
            at = await note_progress.write(document_id, user_id, at=row["updated_at"], part=part)
        except Superseded:
            at = None
    else:
        part, written = 1, ""
        at = await note_progress.claim(
            document_id, user_id, title=doc.get("file_name") or "Notes", row=row,
        )
    if at is None:
        raise HTTPException(
            status_code=409, detail="These notes are being written in another window.",
        )
    return Draft(
        document_id=document_id, user_id=user_id, request_id=request_id, doc=doc, parts=parts,
        part=part, covered=len(every) <= MAX_PARTS, written=written, at=at,
    )


async def _answer(draft: Draft, out: asyncio.Queue[str | None]) -> None:
    """Put the model's notes for the draft's current part on ``out`` a section
    at a time, then ``None``."""
    deps = SaplingDeps(
        user_id=draft.user_id, course_id=draft.doc.get("course_id"), supabase=None,
        request_id=draft.request_id, feature="document_notes",
    )
    buffer = ""
    try:
        async with document_notes_agent.run_stream(
            part_prompt(draft), deps=deps, usage_limits=WORKER_LIMITS,
        ) as run:
            try:
                async for delta in run.stream_text(delta=True, debounce_by=None):
                    buffer += delta
                    while (end := section_end(buffer)) > 0:
                        out.put_nowait(buffer[:end])
                        buffer = buffer[end:]
            finally:
                # A run the student stopped was still paid for up to here.
                record_agent_usage(
                    run, feature="document_notes", user_id=draft.user_id,
                    request_id=draft.request_id,
                )
        out.put_nowait(buffer)
    finally:
        out.put_nowait(None)


async def _sections(draft: Draft) -> AsyncGenerator[str, None]:
    """The sections of the draft's current part. The model runs in a task of
    its own: a generator closed while suspended inside ``run_stream`` cannot
    leave it cleanly, and a task can simply be cancelled."""
    out: asyncio.Queue[str | None] = asyncio.Queue()
    task = asyncio.create_task(_answer(draft, out))
    try:
        while (section := await out.get()) is not None:
            yield section
        await task  # its failure, if that is why it ended
    finally:
        task.cancel()
        await asyncio.wait({task})


async def _write(draft: Draft) -> AsyncGenerator[SaplingEvent, None]:
    total = len(draft.parts)
    while draft.part <= total:
        yield SaplingEvent(
            type="status", step="part", message="Writing notes.",
            data={"part": draft.part, "total": total},
        )
        grew = False
        async with aclosing(_sections(draft)) as sections:
            async for raw in sections:
                html = clean_section(raw)
                if not html:
                    continue
                grew = True
                draft.written = f"{draft.written}{html}"[:doc_notes.MAX_CONTENT]
                draft.at = await note_progress.write(
                    draft.document_id, draft.user_id, at=draft.at,
                    part=draft.part, content=draft.written,
                )
                yield SaplingEvent(
                    type="result", step="section", message="", data={"html": html},
                )
        if not grew:
            raise HTTPException(
                status_code=503, detail="No notes came back. Try again shortly.")
        draft.part += 1
        draft.at = await note_progress.write(
            draft.document_id, draft.user_id, at=draft.at,
            part=draft.part if draft.part <= total else None,
        )
    yield SaplingEvent(
        type="done", step="notes", message="Notes written.",
        data={"covered": draft.covered, "version": draft.at},
    )


async def stream(draft: Draft) -> AsyncGenerator[SaplingEvent, None]:
    """The events of one run. It ends on ``done`` or on one ``error``, whose
    message is fit to show; what was written before it stays on the page."""
    try:
        async with aclosing(_write(draft)) as events:
            async for event in events:
                yield event
    except Superseded:
        message = "These notes were changed in another window, so writing stopped."
    except HTTPException as e:
        message = str(e.detail)
    except Exception as e:  # noqa: BLE001  (the stream has started: an error is an event now)
        message = notes_api.agent_failure(e, "draft notes for").detail
    else:
        return
    yield SaplingEvent(
        type="error", step="failed", message=message, data={"written": bool(draft.written)},
    )
