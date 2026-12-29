"""
backend/services/documents/note_versions.py

The notes a Regenerate replaced (``document_notes.earlier_versions``,
20261228003820_document_notes_earlier_versions.sql).

A Regenerate writes a new draft over the student's notes, so what it replaces
is put away in the SAME update: there is no moment when their writing is in
neither place, and none when a failure leaves it lost. Going back swaps the
two, so that loses nothing either; pressing it again walks through every
version kept and round to where it started.

Encrypted here, like ``doc_notes.py``: routes never touch ciphertext.
"""
from __future__ import annotations

import asyncio
from collections.abc import Callable
from datetime import datetime, timezone

from fastapi import HTTPException

from db.connection import table
from services.documents import doc_notes
from services.encryption import bind, decrypt_json, encrypt_json

#: How many replaced versions a document keeps. Past it the oldest goes.
MAX_EARLIER = 10

#: How often a replacement is tried again when an autosave lands under it.
_TRIES = 3

#: A version is ``{"title", "content", "at"}``; `at` is when it was last edited.
Version = dict
#: ``(current, earlier) -> (what goes on the page, what is kept)``.
Change = Callable[[Version, list[Version]], tuple[Version, list[Version]]]


def _same(a: Version, b: Version) -> bool:
    return a["title"] == b["title"] and a["content"] == b["content"]


def _written(v: Version) -> bool:
    return bool(v["content"].strip())


def put_away(current: Version, earlier: list[Version]) -> list[Version]:
    """``earlier`` with the notes on the page added as the newest, once."""
    if not _written(current):
        return earlier
    kept = [v for v in earlier if not _same(v, current)] + [current]
    while len(kept) > MAX_EARLIER:
        kept.remove(min(kept, key=lambda v: v["at"]))
    return kept


def go_back(current: Version, earlier: list[Version]) -> tuple[Version, list[Version]]:
    """The newest earlier version, and the rest with the current notes put
    behind them, so going back again reaches the one before."""
    *rest, last = earlier
    if not _written(current):
        return last, rest
    return last, [current] + [v for v in rest if not _same(v, current)]


def _mine(document_id: str, user_id: str) -> dict:
    return {"document_id": f"eq.{document_id}", "user_id": f"eq.{user_id}"}


def _open(row: dict) -> tuple[Version, list[Version]]:
    """The row's notes and its earlier versions. Raises rather than reading
    something that does not decrypt as empty: a replacement would then write
    over the only copy."""
    notes = doc_notes.decrypt_row(row)
    if any(row.get(c) and not notes[c] for c in ("title", "content")):
        raise HTTPException(
            status_code=500, detail="These notes could not be read, so nothing was replaced.",
        )
    sealed = row.get("earlier_versions")
    earlier = decrypt_json(
        sealed, bind=bind("document_notes", "earlier_versions", row["document_id"]),
    ) if sealed else []
    return (
        {"title": notes["title"], "content": notes["content"], "at": row["updated_at"]},
        list(earlier),
    )


async def _swap(
    document_id: str, user_id: str, change: Change, *, reopen: bool = True,
) -> dict | None:
    """Apply ``change`` to the stored notes in one update, or ``None`` when
    there are none. The update names the ``updated_at`` it read, so an autosave
    landing in between is read again and put away too, never written over.
    ``reopen`` makes finalized notes editable again."""
    for _ in range(_TRIES):
        rows = await table("document_notes").aselect(
            f"{doc_notes.COLS},earlier_versions",
            filters=_mine(document_id, user_id), limit=1,
        ) or []
        if not rows:
            return None
        page, kept = change(*_open(rows[0]))
        written = await table("document_notes").aupdate(
            {
                "title": doc_notes.sealed("title", page["title"], document_id),
                "content": doc_notes.sealed("content", page["content"], document_id),
                **({"final": False} if reopen else {}),
                "earlier_versions": encrypt_json(
                    kept, bind=bind("document_notes", "earlier_versions", document_id),
                ) if kept else None,
            },
            filters=_mine(document_id, user_id) | {"updated_at": f"eq.{rows[0]['updated_at']}"},
        )
        if written:
            return await doc_notes.get_notes(document_id, user_id)
    raise HTTPException(
        status_code=409,
        detail="These notes are being edited somewhere else. Try again in a moment.",
    )


async def replace(document_id: str, user_id: str, *, title: str, content: str) -> dict:
    """Put a new draft on the page and keep what it replaces. ``title`` is for
    notes that have none: a title the student has is theirs and stays."""
    def change(current: Version, earlier: list[Version]) -> tuple[Version, list[Version]]:
        page = {"title": current["title"] or title, "content": content}
        return page, put_away(current, earlier)

    return (
        await _swap(document_id, user_id, change)
        or await doc_notes.save_notes(document_id, user_id, title=title, content=content)
    )


async def restore(document_id: str, user_id: str) -> dict:
    """Put the last replaced version back, keeping the notes it replaces."""
    def change(current: Version, earlier: list[Version]) -> tuple[Version, list[Version]]:
        if not earlier:
            raise HTTPException(
                status_code=404, detail="There are no earlier notes to go back to.",
            )
        return go_back(current, earlier)

    notes = await _swap(document_id, user_id, change)
    if notes is None:
        raise HTTPException(status_code=404, detail="There are no earlier notes to go back to.")
    return notes


async def keep_both(
    document_id: str, user_id: str, *, title: str, content: str, mine: bool,
) -> dict:
    """The student's page and the stored notes went separate ways, and they
    chose one. It goes on the page and the other is kept."""
    def change(current: Version, earlier: list[Version]) -> tuple[Version, list[Version]]:
        page = {
            "title": title or current["title"], "content": content,
            "at": datetime.now(timezone.utc).isoformat(),
        }
        if _same(page, current):
            return current, earlier
        return (page, put_away(current, earlier)) if mine else (current, put_away(page, earlier))

    notes = await _swap(document_id, user_id, change, reopen=mine)
    if notes is None:
        raise HTTPException(status_code=404, detail="These notes are no longer there.")
    return notes


async def choices(document_id: str, user_id: str) -> dict:
    """What the page can offer beside the notes: going back to earlier ones,
    and a Regenerate, which a New Document has nothing to do from."""
    earlier, source = await asyncio.gather(
        table("document_notes").aselect(
            "document_id",
            filters=_mine(document_id, user_id) | {"earlier_versions": "not.is.null"}, limit=1,
        ),
        table("documents").aselect(
            "id",
            filters={
                "id": f"eq.{document_id}", "user_id": f"eq.{user_id}",
                "or": "(extracted_text.not.is.null,summary.not.is.null,concept_notes.not.is.null)",
            },
            limit=1,
        ),
    )
    return {"has_earlier": bool(earlier), "can_regenerate": bool(source)}
