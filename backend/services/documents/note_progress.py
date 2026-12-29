"""
backend/services/documents/note_progress.py

Whether a document has notes, and how far Create Notes got
(``document_notes.draft_part``, 20261229142239_document_notes_draft_part.sql).

A row with no body whose ``draft_part`` is set is a claim: Create Notes was
pressed and nothing came of it yet. It counts as no notes at all.

Every write a running draft makes names the ``updated_at`` it last saw. So if
Create Notes is pressed again in another window, or the student edits the page
there, the older run finds its row moved and stops. It can never write over
them, and two runs can never both add to one page.

``draft_part`` is newer than the last promotion, so only the Library workspace
(flag ``library_workspace``) reads it, and never through ``doc_notes.COLS``.
"""
from __future__ import annotations

import asyncio
import logging
from typing import Literal

from db.connection import table
from services.documents import doc_notes
from services.feature_flags import flag_on

logger = logging.getLogger(__name__)

FLAG = "library_workspace"

Progress = Literal["none", "unfinished", "ready"]


class Superseded(Exception):
    """The row changed under a running draft, so the draft must stop."""


async def workspace_on(user_id: str) -> bool:
    return await asyncio.to_thread(flag_on, FLAG, user_id)


def _mine(document_id: str, user_id: str) -> dict:
    return {"document_id": f"eq.{document_id}", "user_id": f"eq.{user_id}"}


def progress_of(row: dict | None) -> Progress:
    """``row`` may hold the body encrypted: an empty one is stored as NULL."""
    if not row:
        return "none"
    if row.get("draft_part") is None:
        return "ready"
    return "unfinished" if row.get("content") else "none"


async def read(document_id: str, user_id: str) -> dict | None:
    """The notes row with its ``draft_part``, still encrypted."""
    rows = await table("document_notes").aselect(
        f"{doc_notes.COLS},draft_part", filters=_mine(document_id, user_id), limit=1,
    ) or []
    return rows[0] if rows else None


async def progress(document_id: str, user_id: str) -> Progress:
    return progress_of(await read(document_id, user_id))


async def claim(document_id: str, user_id: str, *, title: str, row: dict | None) -> str | None:
    """Take the page for a new draft. The ``updated_at`` its first write must
    name, or ``None`` when someone else took it first."""
    if row:
        taken = await table("document_notes").aupdate(
            {"draft_part": 1},
            filters=_mine(document_id, user_id) | {"updated_at": f"eq.{row['updated_at']}"},
        )
    else:
        taken = await table("document_notes").aupsert(
            {
                "document_id": document_id, "user_id": user_id, "final": False,
                "title": doc_notes.sealed("title", title, document_id), "draft_part": 1,
            },
            "document_id", ignore_duplicates=True,
        )
    return taken[0]["updated_at"] if taken else None


async def write(
    document_id: str, user_id: str, *, at: str, part: int | None, content: str | None = None,
) -> str:
    """Move a running draft on: a longer body, the next part, or both. Answers
    the new ``updated_at``; raises :class:`Superseded` when ``at`` is stale."""
    patch: dict = {"draft_part": part}
    if content is not None:
        patch["content"] = doc_notes.sealed("content", content, document_id)
    written = await table("document_notes").aupdate(
        patch, filters=_mine(document_id, user_id) | {"updated_at": f"eq.{at}"},
    )
    if not written:
        raise Superseded
    return written[0]["updated_at"]


async def settle(document_id: str, user_id: str) -> str | None:
    """The notes are the student's as they stand: stop offering to carry on.
    The new ``updated_at``, or ``None`` when nothing was on offer."""
    settled = await table("document_notes").aupdate(
        {"draft_part": None},
        filters=_mine(document_id, user_id) | {"draft_part": "not.is.null"},
    )
    return settled[0]["updated_at"] if settled else None


async def attach_has_notes(user_id: str, docs: list[dict]) -> None:
    """Set ``has_notes`` on every Library row, for the workspace only."""
    if not docs or not await workspace_on(user_id):
        return
    try:
        rows = await table("document_notes").aselect(
            "document_id",
            filters={
                "user_id": f"eq.{user_id}",
                "or": "(draft_part.is.null,content.not.is.null)",
            },
        ) or []
    except Exception:  # noqa: BLE001  (the Library still loads; no row shows the mark)
        logger.warning("library: has_notes unreadable; showing none", exc_info=True)
        rows = []
    written = {r.get("document_id") for r in rows if isinstance(r, dict)}
    for d in docs:
        d["has_notes"] = d.get("id") in written
