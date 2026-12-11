"""The documents a study guide is made from: the class's materials, the set
suggested for a scope, their text for the prompt, and what arrived since.

Only the student's own ``documents`` rows are read, through the grounding
base's ``study_guide`` profile (`services/grounding`), never a classmate's
material: a section's passages too come only from these documents' own
chunks (`SourcePassage`).
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from db.connection import table
from models.study_guide import MaterialOption, Source
from services import grounding
from services.study_guides.scopes import Scope

profiles = grounding.profiles

#: The source budget, as the topic outline reads the same columns
#: (`services/topic_checklist_service.py`); the profile holds it.
MAX_SOURCES = profiles.STUDY_GUIDE_MAX_SOURCES
MAX_SOURCE_CHARS = profiles.STUDY_GUIDE_SOURCE_CHARS
MAX_TOTAL_CHARS = profiles.STUDY_GUIDE_TOTAL_CHARS
#: A source's id is its document's, prefixed.
DOCUMENT_PREFIX = "document:"

SYLLABUS = "syllabus"
LECTURE_CATEGORIES = ("lecture_notes", "slides")


@dataclass(frozen=True)
class SourceText:
    """One document as the prompt reads it. ``text`` is not wrapped: the
    prompt builder wraps it as untrusted."""

    label: str
    source: Source
    concepts: list[str]
    text: str


@dataclass(frozen=True)
class SourcePassage:
    """A passage of one of the guide's sources, retrieved for one section:
    more of that document than its share of the budget held. It is cited as
    its source (``label``, ``source_id``). ``text`` is not wrapped."""

    label: str
    source_id: str
    text: str


def _live(user_id: str, **more: str) -> dict:
    """Filters for the student's own documents that are not deleted."""
    return {"user_id": f"eq.{user_id}", "deleted_at": "is.null", **more}


# ── The class's materials and the suggested set ───────────────────────────────


async def alist_materials(user_id: str, offering_id: str) -> list[MaterialOption]:
    """The student's live documents in the class, oldest first so lectures
    read in the order they were given."""
    rows = await table("documents").aselect(
        "id,file_name,category,created_at",
        filters=_live(user_id, offering_id=f"eq.{offering_id}"),
        order="created_at.asc,id.asc",
    ) or []
    return [
        MaterialOption(
            id=row["id"], file_name=row["file_name"],
            category=row["category"], created_at=row["created_at"],
        )
        for row in rows
    ]


def _day(stamp: str) -> str:
    """``YYYY-MM-DD`` of a date or a UTC timestamp. ISO days compare as text."""
    return stamp[:10]


def _since_last_exam(
    materials: list[MaterialOption], scope: Scope, scopes: list[Scope],
) -> list[MaterialOption]:
    """Materials uploaded after the exam before this scope, up to its date."""
    due = _day(scope.due_date)
    earlier = [
        _day(s.due_date) for s in scopes
        if s.kind == "exam" and s.due_date and _day(s.due_date) < due
    ]
    start = max(earlier, default="")
    return [m for m in materials if start < _day(m.created_at) <= due]


def suggest_materials(
    materials: list[MaterialOption], scope: Scope, scopes: list[Scope],
) -> list[str]:
    """The material ids pre-selected for a scope.

    The whole course takes everything. An exam or assignment takes what was
    uploaded since the exam before it, up to its own date, and never the
    syllabus. With no date, or nothing in that window, it takes every
    material but the syllabus. Past the `MAX_SOURCES` a guide reads, the
    newest are suggested: the oldest material is the one left out, as the
    source budget leaves it out (`aload_sources`).
    """
    if scope.kind == "course":
        chosen = materials
    else:
        usable = [m for m in materials if m.category != SYLLABUS]
        chosen = (_since_last_exam(usable, scope, scopes) if scope.due_date else []) or usable
    return [m.id for m in chosen][-MAX_SOURCES:]


# ── Source text for the prompt ────────────────────────────────────────────────


def _kind(file_name: str) -> str:
    _, dot, extension = file_name.rpartition(".")
    return extension.upper() if dot and extension.isalnum() and len(extension) <= 5 else "FILE"


def _source_text(doc: grounding.SourceDoc) -> SourceText:
    return SourceText(
        label=doc.label,
        source=Source(id=f"{DOCUMENT_PREFIX}{doc.id}", name=doc.file_name[:200], kind=_kind(doc.file_name)),
        concepts=doc.concepts,
        text=doc.body,
    )


def source_chars(count: int) -> int:
    """Characters each of ``count`` sources may bring. An even share of the
    total, so the last material chosen is read as much as the first."""
    share = grounding.source_chars(count, profiles.STUDY_GUIDE_DOCUMENTS)
    return MAX_SOURCE_CHARS if share is None else share


async def aload_sources(
    user_id: str, offering_id: str, material_ids: list[str],
) -> list[SourceText]:
    """The chosen documents as labelled sources (``S1``, ``S2``, ... oldest
    first), each with its concept names and its text within the budget. A
    document with nothing to read is left out. Past the budget the last ids
    given are the ones read: callers give them oldest first, with the
    lectures new to a guide at the end, so it is the oldest material that is
    left out and never the new."""
    read = profiles.study_guide_documents(material_ids)
    docs = await grounding.aread_documents(user_id, read, offering_ids=[offering_id])
    return [_source_text(doc) for doc in docs]


async def aload_concepts(
    user_id: str, offering_id: str, material_ids: list[str],
) -> list[str]:
    """The chosen documents' concept names, oldest document first. The planned
    outline needs only these, so the documents' text is not read."""
    return await grounding.aconcept_names(
        user_id, material_ids, offering_ids=[offering_id], max_sources=MAX_SOURCES,
    )


def document_id(source: SourceText) -> str:
    """The ``documents`` id a source was read from."""
    return source.source.id.removeprefix(DOCUMENT_PREFIX)


def _squeezed(text: str) -> str:
    return " ".join(text.split())


async def aload_passages(user_id: str, sources: list[SourceText], query: str) -> list[SourcePassage]:
    """Passages of ``sources`` that bear on ``query`` (a section's concept),
    best first, each under its source's label: the later parts of a long
    lecture that its share of the budget cut off. Only these documents' own
    chunks, and only rows the student uploaded or contributed to, never the
    class's pool (the ``study_guide_section`` profile). A passage the
    source's text already holds is left out.

    [] when retrieval is off (function mode, no key), fails or finds nothing:
    the section is written from the sources alone, as before passages."""
    by_doc = {document_id(source): source for source in sources}
    read = profiles.study_guide_passages(query, list(by_doc))
    found = await grounding.aread_passages(user_id, read, feature=profiles.STUDY_GUIDE)
    out: list[SourcePassage] = []
    for passage in found.passages:
        source = by_doc.get(passage.doc_id or "")
        if source is None or _squeezed(passage.text) in _squeezed(source.text):
            continue
        out.append(SourcePassage(label=source.label, source_id=source.source.id, text=passage.text))
    return out


# ── New lectures since a guide was made ───────────────────────────────────────


async def alist_lecture_docs(user_id: str) -> list[dict]:
    """Every live lecture document of the student, as ``{id, offering_id,
    created_at}``. One read serves the whole home list."""
    return await table("documents").aselect(
        "id,offering_id,created_at",
        filters=_live(user_id, category=f"in.({','.join(LECTURE_CATEGORIES)})"),
        order="created_at.asc,id.asc",
    ) or []


def new_material_ids(
    lecture_docs: list[dict], *, offering_id: str, material_ids: list[str], since: str | None,
) -> list[str]:
    """The class's lecture documents added after ``since`` (when the guide was
    made) that the guide does not already use. No ``since``: nothing is new."""
    if not since:
        return []
    made = datetime.fromisoformat(since)
    used = set(material_ids)
    return [
        doc["id"] for doc in lecture_docs
        if doc.get("offering_id") == offering_id
        and doc["id"] not in used
        and datetime.fromisoformat(doc["created_at"]) > made
    ]
