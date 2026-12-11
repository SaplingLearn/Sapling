"""The documents reader: the student's OWN live ``documents`` rows, opened
and cut to a budget. Moved from ``services/study_guides/materials.py``.

Every 🔒 column is opened bound to its row (M13). A column that does not
decrypt costs the document only that column, and a row that cannot be read
at all is left out, each with a warning and never with its value: one bad
row cannot fail a generation. A database error is raised: `gather` turns it
into an empty part, a caller that refuses on it (a study guide with no
readable source) sees it.
"""
from __future__ import annotations

import logging
from collections.abc import Callable, Sequence
from dataclasses import replace
from typing import Any

from db.connection import pg_quote_value, table
from services.encryption import bind, decrypt, decrypt_json_column
from services.grounding.bundle import SourceDoc
from services.grounding.spec import DocumentRead

logger = logging.getLogger(__name__)

#: No id of ours is longer (a uuid is 36 characters). A longer one in a
#: request names nothing, and is never put into a query.
MAX_ID_CHARS = 100
_META_COLUMNS = ("id", "file_name", "category", "created_at")
#: The two selects (literal, for the schema drift check): the extracted text
#: is the big column, read only when asked for.
_SELECT = "id,file_name,category,created_at,summary,concept_notes"
_SELECT_TEXT = "id,file_name,category,created_at,summary,concept_notes,extracted_text"


def live(user_id: str, **more: str) -> dict:
    """Filters for the student's own documents that are not deleted."""
    return {"user_id": f"eq.{user_id}", "deleted_at": "is.null", **more}


def _in(values: Sequence[str]) -> str:
    return f"in.({','.join(pg_quote_value(v) for v in values)})"


def _offering_filter(offering_ids: Sequence[str]) -> str:
    # One offering keeps the `eq.` the study guide has always sent.
    return f"eq.{offering_ids[0]}" if len(offering_ids) == 1 else _in(offering_ids)


def wanted_ids(read: DocumentRead) -> list[str]:
    """The ids an explicit read asks for: usable ones, without repeats, and
    past ``max_sources`` the LAST ones given (callers list them oldest
    first, so it is the oldest that are left out)."""
    known = [i for i in dict.fromkeys(read.material_ids or ()) if i and len(i) <= MAX_ID_CHARS]
    return known[-read.max_sources:]


def _kept(rows: list[dict] | None, read: DocumentRead) -> list[dict]:
    """The rows with only the columns the read asked to open."""
    return [
        {k: v for k, v in row.items() if k in _META_COLUMNS or k in read.columns}
        for row in rows or []
    ]


# ── Opening a row ─────────────────────────────────────────────────────────────


def _column(row: dict, column: str, *, as_json: bool = False) -> Any:
    """One column opened (JSON when ``as_json``), or None when it is empty or
    cannot be read (a wrong key, a damaged or moved value, not JSON)."""
    value = row.get(column)
    if not value:
        return None
    try:
        binding = bind("documents", column, row)
        if as_json:
            return decrypt_json_column(value, bind=binding)
        return decrypt(value, bind=binding)
    except Exception as exc:  # noqa: BLE001 — the column is left out, the row is kept
        logger.warning(
            "grounding: document %s %s did not decrypt (%s); left out",
            row.get("id"), column, type(exc).__name__,
        )
        return None


def notes_of(row: dict) -> list[tuple[str, str]]:
    """``concept_notes`` as (name, description) pairs. Notes stored before
    encryption (plain JSON) read as they are; notes that are not a list of
    notes (a sentence some old rows hold) are none."""
    raw = _column(row, "concept_notes", as_json=True)
    if not isinstance(raw, list):
        return []
    pairs = [
        (str(n.get("name") or "").strip(), str(n.get("description") or "").strip())
        for n in raw if isinstance(n, dict)
    ]
    return [(name, description) for name, description in pairs if name]


def _text(row: dict, column: str) -> str:
    text = _column(row, column)
    return text.strip() if isinstance(text, str) else ""


def _note_lines(notes: Sequence[tuple[str, str]]) -> str:
    lines = [f"- {name}: {description}" if description else f"- {name}" for name, description in notes]
    return "Key concepts:\n" + "\n".join(lines) if lines else ""


def opened(row: dict) -> SourceDoc:
    """One row as a source with its whole text, before labels and budget.
    Old rows have no ``extracted_text``; they read from the other two."""
    notes = tuple(notes_of(row)) if "concept_notes" in row else ()
    summary = _text(row, "summary")
    text = _text(row, "extracted_text")
    parts = [f"Summary: {summary}" if summary else "", _note_lines(notes), text]
    return SourceDoc(
        id=row["id"],
        file_name=str(row.get("file_name") or ""),
        label="",
        body="\n\n".join(part for part in parts if part),
        summary=summary,
        notes=notes,
        text=text,
        category=row.get("category"),
        created_at=row.get("created_at"),
    )


def each_readable(rows: list[dict], read: Callable[[dict], Any]) -> list:
    """``read(row)`` for every row that can be read. One that cannot is left
    out with a warning (a column that does not decrypt is already left out on
    its own, `_column`)."""
    out = []
    for row in rows:
        try:
            out.append(read(row))
        except Exception as exc:  # noqa: BLE001 — a wrong key, a damaged value, not JSON
            logger.warning(
                "grounding: document %s did not decrypt (%s); left out",
                row.get("id"), type(exc).__name__,
            )
    return out


# ── The budget ────────────────────────────────────────────────────────────────


def source_chars(count: int, read: DocumentRead) -> int | None:
    """Characters each of ``count`` sources may bring: an even share of the
    total, so the last material chosen is read as much as the first. None
    when the read has no bound."""
    share = read.total_chars // max(count, 1) if read.total_chars is not None else None
    if read.per_source_chars is None:
        return share
    return read.per_source_chars if share is None else min(read.per_source_chars, share)


def budgeted(rows: list[dict], read: DocumentRead) -> list[SourceDoc]:
    """The rows as labelled sources (``S1``, ``S2``, ...) in the read's
    order, each within its share of the budget. A source with nothing to read
    is left out before the shares are cut."""
    sources = [s for s in each_readable(rows, opened) if s.body]
    if read.material_ids is None and read.order == "oldest_first":
        sources.reverse()  # read newest first to keep the newest; shown oldest first
    elif read.material_ids is not None and read.order == "newest_first":
        sources.reverse()
    share = source_chars(len(sources), read)
    return [
        replace(source, label=f"S{number}", body=source.body if share is None else source.body[:share])
        for number, source in enumerate(sources, start=1)
    ]


# ── Reads ─────────────────────────────────────────────────────────────────────


async def aread_documents(user_id: str, read: DocumentRead, *, offering_ids: Sequence[str]) -> list[SourceDoc]:
    """The read's documents as labelled, budgeted sources. [] with no
    offering or no usable id, without a read."""
    if not offering_ids:
        return []
    offering = _offering_filter(offering_ids)
    select = _SELECT_TEXT if "extracted_text" in read.columns else _SELECT
    if read.material_ids is None:
        rows = await table("documents").aselect(
            select, filters=live(user_id, offering_id=offering),
            order="created_at.desc,id.desc", limit=read.max_sources,
        )
        return budgeted(_kept(rows, read), read)
    ids = wanted_ids(read)
    if not ids:
        return []
    rows = await table("documents").aselect(
        select, filters=live(user_id, offering_id=offering, id=_in(ids)), order="created_at.asc,id.asc",
    )
    return budgeted(_kept(rows, read), read)


def read_documents(user_id: str, read: DocumentRead, *, offering_ids: Sequence[str]) -> list[SourceDoc]:
    """`aread_documents`, for a caller already in the threadpool."""
    if not offering_ids:
        return []
    offering = _offering_filter(offering_ids)
    select = _SELECT_TEXT if "extracted_text" in read.columns else _SELECT
    if read.material_ids is None:
        rows = table("documents").select(
            select, filters=live(user_id, offering_id=offering),
            order="created_at.desc,id.desc", limit=read.max_sources,
        )
        return budgeted(_kept(rows, read), read)
    ids = wanted_ids(read)
    if not ids:
        return []
    rows = table("documents").select(
        select, filters=live(user_id, offering_id=offering, id=_in(ids)), order="created_at.asc,id.asc",
    )
    return budgeted(_kept(rows, read), read)


async def aconcept_names(
    user_id: str, material_ids: Sequence[str], *, offering_ids: Sequence[str], max_sources: int = 30,
) -> list[str]:
    """The named documents' concept names, oldest document first, without
    reading their text (a planned outline needs only these)."""
    ids = wanted_ids(DocumentRead(material_ids=tuple(material_ids), max_sources=max_sources))
    if not offering_ids or not ids:
        return []
    rows = await table("documents").aselect(
        "id,concept_notes",
        filters=live(user_id, offering_id=_offering_filter(offering_ids), id=_in(ids)),
        order="created_at.asc,id.asc",
    ) or []
    return [name for names in each_readable(rows, notes_of) for name, _ in names]
