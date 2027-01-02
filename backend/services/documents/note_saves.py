"""
backend/services/documents/note_saves.py

Saving notes that may be open in two windows at once (the Library workspace,
flag ``library_workspace``).

The page names the version it started from: the ``updated_at`` it last had, or
``None`` when the document had no notes. The update applies only if that is
still the version stored, so an older window can never write over a newer one.
It is refused (409, code ``notes_changed``) and the student picks one.
Whichever they do not pick is kept as an earlier version (``note_versions``).
"""
from __future__ import annotations

from fastapi import HTTPException

from db.connection import table
from services.documents import doc_notes, note_progress

CHANGED = "notes_changed"

_COLS = doc_notes.COLS.split(",")


def _changed() -> HTTPException:
    return HTTPException(
        status_code=409,
        detail={"code": CHANGED, "message": "These notes were changed in another window."},
    )


def _already(stored: dict, fields: dict) -> bool:
    """The stored notes are what this save asks for. That is a save which
    landed while its answer was lost, sent again: not a second writer. Only a
    save with the body can say so: one without may be from an older body."""
    notes = doc_notes.decrypt_row(stored)
    return "content" in fields and all(notes[k] == v for k, v in fields.items())


async def _first(document_id: str, user_id: str, patch: dict) -> list[dict]:
    """The first notes of a document that had none when the page opened."""
    row = await note_progress.read(document_id, user_id)
    if row is None:
        return await table("document_notes").aupsert(
            {"document_id": document_id, "user_id": user_id, "final": False, **patch},
            "document_id", ignore_duplicates=True,
        )
    if note_progress.progress_of(row) != "none":
        return []
    return await _update(document_id, user_id, row["updated_at"], patch)


async def _update(document_id: str, user_id: str, base: str, patch: dict) -> list[dict]:
    return await table("document_notes").aupdate(
        patch,
        filters={
            "document_id": f"eq.{document_id}", "user_id": f"eq.{user_id}",
            "updated_at": f"eq.{base}",
        },
    )


async def save(
    document_id: str, user_id: str, *, base: str | None, fields: dict, settled: bool = False,
) -> dict:
    """Write ``fields`` (any of title, content and final) over version ``base``.
    ``settled`` also stops offering to carry on with unfinished notes."""
    patch: dict = {
        k: doc_notes.sealed(k, v, document_id) if k in ("title", "content") else bool(v)
        for k, v in fields.items()
    }
    if settled or base is None:
        patch["draft_part"] = None
    written = await (
        _first(document_id, user_id, patch) if base is None
        else _update(document_id, user_id, base, patch)
    )
    if written:
        row = written[0]
    else:
        row = await note_progress.read(document_id, user_id)
        if row is None or not _already(row, fields):
            raise _changed()
    return doc_notes.decrypt_row({k: row.get(k) for k in _COLS})
