"""Which of a course's `tutor_artifacts` rows are still on the shelf.

A reference row (a deck, a practice set or a study guide made in a chat,
`models/tutor_artifact.py::REFS`) points at a thing that lives in its own
feature. Once that thing is gone (every card of the deck deleted in
Flashcards, the concept taken out of the graph, the guide gone from Study)
the row points at nothing: the pane has nothing to show for it, the student
has nothing to delete, and it must not fill the shelf. `gone` names those
rows: `store.list_artifacts` leaves them out and `store.assert_room` deletes
them before it counts.

A reference is gone only when its target is KNOWN to be missing: a row whose
content names no target (unreadable, or an old shape) and a target read that
fails both keep it. Nothing is decrypted here: the rows come in the clear
(`store.public`), and the targets are read by their plaintext ids.
"""
from __future__ import annotations

import logging
import re
from collections.abc import Callable, Iterable

from db.connection import table
from services.study_guides import existing_guide_ids

logger = logging.getLogger(__name__)

#: Ids put into a PostgREST `in.(...)` list: anything else is never read (and
#: its row is kept), so no id can break the filter.
_SAFE_ID = re.compile(r"^[A-Za-z0-9_-]{1,128}$")
#: Ids per target read (a deck names up to 50 cards; a shelf holds 60 rows).
_BATCH = 100


def _targets(row: dict) -> list[str]:
    """The ids a reference row points at (any one of them alive keeps it)."""
    raw = row.get("content")
    content: dict = raw if isinstance(raw, dict) else {}
    kind = row.get("kind")
    if kind == "guide":
        ids: Iterable = [content.get("guide_id")]
    elif kind == "flashcards":
        ids = content.get("card_ids") or []
    elif kind == "practice":
        ids = content.get("concept_ids") or []
    else:
        return []
    return [i for i in ids if isinstance(i, str) and _SAFE_ID.match(i)]


def _read_ids(name: str, user_id: str, ids: list[str]) -> set[str] | None:
    """The ids of `ids` still in the student's `name` rows; None when unreadable."""
    found: set[str] = set()
    try:
        for i in range(0, len(ids), _BATCH):
            batch = ids[i:i + _BATCH]
            rows = table(name).select("id", filters={"user_id": f"eq.{user_id}", "id": f"in.({','.join(batch)})"},
                                      limit=len(batch)) or []
            found.update(str(r["id"]) for r in rows if r.get("id"))
    except Exception:  # noqa: BLE001 — unknown is not gone: every row on it is kept
        logger.warning("tutor_artifacts shelf: %s unreadable", name, exc_info=True)
        return None
    return found


#: One reader per reference kind (`models/tutor_artifact.py::REF_KINDS`; a test pins the two).
_READERS: dict[str, Callable[[str, list[str]], set[str] | None]] = {
    "guide": lambda user_id, ids: existing_guide_ids(user_id, ids),  # the guide's own store reads its table
    "flashcards": lambda user_id, ids: _read_ids("flashcards", user_id, ids),
    "practice": lambda user_id, ids: _read_ids("graph_nodes", user_id, ids),
}


def gone(user_id: str, rows: list[dict]) -> set[str]:
    """The ids of the reference rows in `rows` (in the clear) whose target is
    known to be gone. One read per reference kind present; none without one."""
    wanted: dict[str, list[str]] = {}
    for row in rows:
        if row.get("kind") in _READERS:
            wanted.setdefault(row["kind"], []).extend(_targets(row))
    alive = {kind: _READERS[kind](user_id, list(dict.fromkeys(ids))) if ids else set()
             for kind, ids in wanted.items()}
    out: set[str] = set()
    for row in rows:
        found = alive.get(row.get("kind") or "")
        targets = _targets(row)
        if found is not None and targets and not found.intersection(targets):
            out.add(row["id"])
    return out
