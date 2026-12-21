"""The passage a question was written from (spec §9.2's study-guide drawer).

The drawer beside a question shows the student the material the item came
out of, with the sentences the writer actually quoted marked inside it.
Leaving the question to look something up and then coming back is exactly
the behaviour the quiz exists to replace, so the look-up happens here.

**This is not a key.** It is the same text the student could open in
another tab from their own library — the item's `key_json` never comes
near this module, and the chunks are the ones already named on the item's
public `source_json`. Withholding it would only teach them to keep that
tab open, which is the thing that breaks their attention.

The read is scoped twice over: the item is fetched through
``store.get_item``, which proves the session belongs to the caller, and
the chunk ids come off that item rather than from the request — so a
student cannot ask for a passage by id and be shown one that was never
theirs.
"""

from __future__ import annotations

import logging
from typing import Any

from db.connection import table
from services.encryption import bind, decrypt_if_present

logger = logging.getLogger("routes.quiz_v2")

CHUNKS = "course_chunks"

#: Enough for a drawer; a question is written from a handful of chunks and
#: a runaway `chunk_ids` must not turn one read into a table scan.
MAX_CHUNKS = 6


def _text_of(row: dict[str, Any]) -> str:
    """One chunk's plaintext, or "" when it will not open.

    A chunk whose ciphertext is bound to a different cell (M13) reads as
    None rather than raising, and an empty passage is a drawer that says
    there is nothing to show — which is true, and better than a 500 on a
    student who pressed G.
    """
    text = decrypt_if_present(
        row.get("chunk_text"), bind=bind(CHUNKS, "chunk_text", row))
    return str(text or "")


def passages_for_item(item: dict[str, Any]) -> list[dict[str, str]]:
    """The item's own source chunks, in the order it names them.

    An item with no material source has none: a `catalog` or `general`
    question was not written from a passage, and inventing one for the
    drawer would cite the student to something the writer never read.
    """
    source = item.get("source_json") or {}
    if str(source.get("kind") or "") != "material":
        return []
    ids = [str(c) for c in (source.get("chunk_ids") or []) if c][:MAX_CHUNKS]
    if not ids:
        return []
    try:
        # `id,chunk_text` only: the student's token reads five course_chunks
        # columns (never `doc_id`), and RLS applies the #629 visibility rule.
        rows = table(CHUNKS).select(
            "id,chunk_text",
            filters={"id": f"in.({','.join(ids)})"},
        ) or []
    except Exception:  # noqa: BLE001 - the drawer is help, not the quiz
        # A failed look-up is an empty drawer, never a failed question.
        logger.warning("quiz_v2: source passage read failed", exc_info=True)
        return []
    by_id = {str(row["id"]): row for row in rows}
    out: list[dict[str, str]] = []
    for chunk_id in ids:
        row = by_id.get(chunk_id)
        if row is None:
            continue
        text = _text_of(row)
        if text:
            out.append({"chunk_id": chunk_id, "text": text})
    return out


def drawer_for(item: dict[str, Any], *, concept: str | None = None) -> dict[str, Any]:
    """What the drawer renders, in one shape the frontend can hold.

    `title` and `source` come off the item's own source chip, so the drawer
    and the chip can never disagree about where a question came from.
    """
    source = item.get("source_json") or {}
    locator = str(source.get("locator") or "")
    doc_title = str(source.get("doc_title") or "")
    return {
        "concept": concept or "",
        "kind": str(source.get("kind") or "general"),
        "title": doc_title or concept or "Your material",
        "source": ", ".join(p for p in (doc_title, locator) if p),
        "paragraphs": [p["text"] for p in passages_for_item(item)],
    }


__all__ = ["drawer_for", "passages_for_item", "MAX_CHUNKS"]
