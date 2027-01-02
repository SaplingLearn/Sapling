"""
backend/services/clov/sources.py

What one question to Clov reads. The page says which documents are on the
student's screen; an original's text is read here, and a note's comes from the
page, which may hold edits that are not saved yet.
"""
from __future__ import annotations

import asyncio
import re
from dataclasses import dataclass, field
from html import unescape
from typing import Any, Literal

from db.connection import table
from services.clov import passages
from services.documents import (
    MAX_SOURCE_CHARS,
    get_notes,
    list_user_documents,
    load_document,
)

#: How many documents one question may read.
MAX_SOURCES = 4

#: What all of them share. One alone gets no more than a set of notes is
#: written from (`MAX_SOURCE_CHARS`).
MAX_CHARS = 60_000

#: The Library's list: the newest documents, and how much is said of each.
_MAX_LISTED = 80
_MAX_SUMMARY = 240

_BLOCK_ENDS = re.compile(r"</(?:p|h[1-6]|li|tr|pre|blockquote|div)>|<br\s*/?>", re.IGNORECASE)
_EQUATION = re.compile(r'<(?:div|span)[^>]*\bdata-tex="([^"]*)"[^>]*>', re.IGNORECASE)
_TAG = re.compile(r"<[^>]+>")


@dataclass(frozen=True)
class Source:
    """One thing Clov reads, cut to what the model is given."""

    view: Literal["notes", "original", "library"]
    name: str
    text: str
    document_id: str | None = None
    course_id: str | None = None
    #: The document has more text than this: its first part, or the parts that
    #: the question is about.
    cut: Literal["", "first", "parts"] = ""
    #: All of it, to check a quote against. Never given to the model.
    whole: str = field(default="", repr=False)
    #: Notes that are open on the page and can be changed there.
    editable: bool = False

    def is_students(self) -> bool:
        """Notes are the student's writing: screened and guarded. An original
        is uploaded course material, and the list is Sapling's."""
        return self.view == "notes"

    def block(self, number: int) -> str:
        if self.view == "library":
            return f'The documents in the student\'s Library:\n"""\n{self.text}\n"""\n'
        what = f"{number}. " + ("The student's notes on" if self.view == "notes" else "The document")
        if not self.text.strip():
            return (f'{what} "{self.name}": nothing is written there yet.\n' if self.view == "notes"
                    else f'{what} "{self.name}": no text could be read in this file.\n')
        return (
            f'{what} "{self.name}":\n"""\n{self.text}\n"""\n'
            + _CUT[self.cut]
        )


_CUT = {
    "": "",
    "first": "That is only the first part of it. If the answer is not there, say that you could "
             "read only the first part.\n",
    "parts": "Those are its opening and the parts nearest to the question, with [...] where text "
             "was left out. If the answer is not there, say that you did not find it.\n",
}


def notes_text(html: str) -> str:
    """Saved notes as text, a line for each block."""
    text = _EQUATION.sub(lambda m: f"{m[0]}{m[1]}", html)
    text = unescape(_TAG.sub("", _BLOCK_ENDS.sub("\n", text)))
    return re.sub(r"\n{3,}", "\n\n", text).strip()


async def _saved_notes(document_id: str, user_id: str) -> str:
    row = await get_notes(document_id, user_id)
    return notes_text(row["content"]) if row else ""


def _fit(text: str, question: str, limit: int) -> tuple[str, Literal["", "first", "parts"]]:
    if len(text) <= limit:
        return text, ""
    near = passages.best(text, question, limit)
    return (near, "parts") if near else (text[:limit], "first")


async def _one(asked: dict[str, Any], user_id: str, question: str, limit: int) -> Source:
    """A document the student has open; 404 when it is not theirs."""
    document_id, view = asked["document_id"], asked["view"]
    doc = await load_document(document_id, user_id, limit=None)
    if view == "original":
        text = doc.get("_source_text") or ""
    else:
        shown = asked.get("notes")
        text = shown if shown is not None else await _saved_notes(document_id, user_id)
    given, cut = await asyncio.to_thread(_fit, text, question, limit)
    return Source(
        view=view, name=doc.get("file_name") or "Untitled", text=given,
        document_id=document_id, course_id=doc.get("course_id"), cut=cut, whole=text,
        editable=view == "notes" and bool(asked.get("editable")) and asked.get("notes") is not None,
    )


async def _course_names(course_ids: set[str]) -> dict[str, str]:
    if not course_ids:
        return {}
    rows = await table("courses").aselect(
        "id,course_code,course_name", filters={"id": f"in.({','.join(sorted(course_ids))})"},
    ) or []
    return {r["id"]: r.get("course_code") or r.get("course_name") or "" for r in rows}


async def _library(user_id: str) -> Source:
    """The names, courses and summaries of the student's documents."""
    docs = await list_user_documents(user_id)
    listed = docs[:_MAX_LISTED]
    courses = await _course_names({d["course_id"] for d in listed if d.get("course_id")})
    lines = [
        " | ".join(part for part in (
            d.get("file_name") or "Untitled",
            courses.get(d.get("course_id") or "", ""),
            " ".join((d.get("summary") or "").split())[:_MAX_SUMMARY],
        ) if part)
        for d in listed
    ]
    return Source(
        view="library", name="Library", text="\n".join(lines) or "The Library is empty.",
        cut="first" if len(docs) > len(listed) else "",
    )


async def read(asked: list[dict[str, Any]], user_id: str, question: str) -> list[Source]:
    """What a question reads: the documents it names, or the Library's list
    when it names none. Of a long one, the parts that ``question`` is about."""
    if not asked:
        return [await _library(user_id)]
    limit = min(MAX_SOURCE_CHARS, MAX_CHARS // len(asked))
    return list(await asyncio.gather(*(_one(one, user_id, question, limit) for one in asked)))
