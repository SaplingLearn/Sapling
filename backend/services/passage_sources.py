"""Where the passages in a tutor turn's prompt came from, as far as the reader
may be told (#635).

A shared `course_chunks` row belongs to every student whose upload produced
its text, and its `doc_id` and `chunk_index` are only the last writer's
(#629). So a passage names a document only when one of the documents that
produced it (the `course_chunk_sources` ledger, plus the row's own `doc_id`
for a row older than the ledger) is a live document of the reader's. Any other
passage is its category and nothing else: no document id, no file name, no
position, and nothing that says whose it is.

Two readers: the turn's `sources` array (services/loop/context.py) and its
activity trail's passages row (services/tutor_activity.py). Nothing here
reaches the model.
"""
from __future__ import annotations

import logging
from collections.abc import Iterable

from db.connection import pg_quote_value, table
from db.scope import runs_as_service

logger = logging.getLogger(__name__)


def _in(ids: Iterable[str]) -> str:
    return f"in.({','.join(pg_quote_value(i) for i in ids)})"


@runs_as_service  # the ledger and doc_id/chunk_index are not the student's to read: ids only, for rows already served
def _producers(chunk_ids: list[str]) -> tuple[dict[str, dict], dict[str, set[str]]]:
    """({chunk id: its row's doc_id and chunk_index}, {chunk id: every document
    that produced it}). Another student's document ids are in here: only
    `passage_sources` reads it."""
    rows = {
        r["id"]: r
        for r in table("course_chunks").select("id,doc_id,chunk_index", filters={"id": _in(chunk_ids)}) or []
        if r.get("id")
    }
    docs = {cid: {r["doc_id"]} for cid, r in rows.items() if r.get("doc_id")}
    for r in table("course_chunk_sources").select(
        "chunk_id,doc_id", filters={"chunk_id": _in(chunk_ids)}
    ) or []:
        if r.get("chunk_id") and r.get("doc_id"):
            docs.setdefault(r["chunk_id"], set()).add(r["doc_id"])
    return rows, docs


def _own_documents(doc_ids: list[str], user_id: str) -> dict[str, str]:
    """{document id: file name} for the ids that are the reader's own live
    documents. Reads as the student, so the row policy decides it too."""
    if not doc_ids:
        return {}
    rows = table("documents").select(
        "id,file_name",
        filters={"id": _in(doc_ids), "user_id": f"eq.{user_id}", "deleted_at": "is.null"},
    ) or []
    return {r["id"]: r.get("file_name") or "" for r in rows if r.get("id")}


def passage_sources(chunks: Iterable[dict], user_id: str) -> list[dict]:
    """One entry per passage, in the order given: `{category}`, and for a
    passage of the reader's own document also `doc_id`, `file_name` and, when
    the stored position is that document's, `chunk_index`. A key that does not
    apply is absent. Never raises: a failed read names no document."""
    chunks = list(chunks)
    ids = list(dict.fromkeys(str(c["id"]) for c in chunks if c.get("id")))
    rows: dict[str, dict] = {}
    docs: dict[str, set[str]] = {}
    own: dict[str, str] = {}
    if ids:
        try:
            rows, docs = _producers(ids)
            own = _own_documents(sorted(set().union(*docs.values())), user_id)
        except Exception:  # noqa: BLE001 - naming a source never fails the turn
            logger.warning("could not name this turn's passages", exc_info=True)
            own = {}
    out = []
    for chunk in chunks:
        entry: dict = {"category": chunk.get("category")}
        cid = str(chunk.get("id") or "")
        mine = sorted(docs.get(cid, set()) & own.keys())
        if mine:
            row = rows.get(cid, {})
            stored = row.get("doc_id") in mine
            doc = row["doc_id"] if stored else mine[0]
            entry.update(doc_id=doc, file_name=own[doc])
            if stored and row.get("chunk_index") is not None:
                entry["chunk_index"] = row["chunk_index"]
        out.append(entry)
    return out
