"""Admin view of the document indexing queue (#482).

A failed index used to be a WARNING in a background thread behind a
healthy-looking `documents` row — nothing anyone would see. `GET /unindexed`
lists every live document that has not finished indexing, and
`POST /{document_id}/reindex` forces one back through the shared entry point.

Every endpoint calls `require_admin`. The list reads only the scalar index
columns plus what identifies a document: never `extracted_text`, `summary` or
`concept_notes`, which are encrypted and have no business on an ops list.

#1087: `POST /{document_id}/reindex?reextract=1` first re-reads the text from
the document's kept original (services/documents/reextract.py), and
`POST /takedown` takes an original down by hash
(services/documents/takedown.py): a destructive action, so it needs the
recent step-up (`require_admin_recent`) and `confirm: "TAKEDOWN"`, like the
account wipe, and is audited with counts only.
"""
from __future__ import annotations

import asyncio
import logging
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

from db.connection import page_all, table
from services.admin_audit import log_admin_action
from services.auth_guard import get_session_user_id, require_admin, require_admin_recent
from services.document_indexing import (
    EXHAUSTED,
    FAILED,
    INDEX_MAX_ATTEMPTS,
    INDEXING,
    PARTIAL,
    PENDING,
    index_document,
)
from services.documents import reextract as reextract_service, takedown as takedown_service

logger = logging.getLogger(__name__)

router = APIRouter()

_UNFINISHED = (PENDING, INDEXING, PARTIAL, FAILED, EXHAUSTED)

#: `index_leased_at` on a finished row is when its last attempt BEGAN — the
#: claim's retry backoff reads it — not a live lease.
_LIST_COLUMNS = ",".join((
    "id", "file_name", "category", "offering_id", "created_at",
    "index_status", "index_attempts", "index_error", "index_chunk_count",
    "index_leased_at",
))


@router.get("/unindexed")
def list_unindexed(request: Request) -> dict:
    """Live documents that are not `indexed` (or a designed `skipped`).

    `exhausted` marks a document the sweeper has given up on: it will never
    retry it again, so it stays out of retrieval until someone forces it. It
    reads the STORED terminal status (#758) — not `index_attempts` against
    INDEX_MAX_ATTEMPTS, which flipped with the env var.
    """
    require_admin(request)
    rows = list(page_all(
        table("documents"), _LIST_COLUMNS,
        filters={
            "index_status": f"in.({','.join(_UNFINISHED)})",
            "deleted_at": "is.null",
        },
        # page_all needs a TOTAL order: offset paging over a sort with ties can
        # skip or repeat rows at page boundaries (bulk-inserted rows share a
        # created_at), and this list's `count` would then be wrong.
        order="created_at.desc,id",
    ))
    for row in rows:
        row["exhausted"] = row.get("index_status") == EXHAUSTED
    return {"documents": rows, "count": len(rows), "max_attempts": INDEX_MAX_ATTEMPTS}


_BUSY = "This document is being indexed right now; try again shortly."


async def _reextract(document_id: str) -> int:
    """`reextract_document` with its errors as HTTP answers."""
    try:
        return await asyncio.to_thread(reextract_service.reextract_document, document_id)
    except reextract_service.NoSuchDocument:
        raise HTTPException(status_code=404, detail="Document not found") from None
    except reextract_service.OriginalMissing as exc:
        raise HTTPException(status_code=409, detail=exc.detail) from None
    except reextract_service.ReextractBusy:
        raise HTTPException(status_code=409, detail=_BUSY) from None
    except reextract_service.ReextractUnreadable:
        raise HTTPException(
            status_code=422, detail="The original gave no readable text; nothing was changed.",
        ) from None
    except Exception as exc:  # noqa: BLE001  (any other failure is the fixed 502; logged by type)
        logger.error("re-extract of doc %s failed (%s)", document_id, type(exc).__name__)
        raise HTTPException(
            status_code=502, detail="Re-extraction failed; nothing was changed.",
        ) from None


@router.post("/{document_id}/reindex")
async def reindex(document_id: str, request: Request, reextract: int = 0) -> dict:
    """Force one document through the indexer now, and report what happened.

    Synchronous on purpose: an operator forcing a single document wants to know
    whether it worked. `force` re-drives any status and resets the attempt
    budget, but never takes a row on a live lease — that answers 409.

    `reextract=1` (#1087) first re-reads its text from the kept original:
    404 no such live document, 409 no original kept or stored any more (or
    being indexed), 422 the original gave no readable text, 502 extraction
    failed; nothing is written in any of those. After a re-extract a lost
    index claim is not a 409: the new text is saved and the row is queued.
    """
    await run_in_threadpool(require_admin, request)
    chars = None
    if reextract:
        chars = await _reextract(document_id)
    else:
        found = await asyncio.to_thread(
            table("documents").select,
            "id", filters={"id": f"eq.{document_id}", "deleted_at": "is.null"}, limit=1,
        )
        if not found:
            raise HTTPException(status_code=404, detail="Document not found")

    outcome = await asyncio.to_thread(index_document, document_id, force=True)
    if outcome.status == INDEXING and chars is None:
        raise HTTPException(status_code=409, detail=_BUSY)
    body = {
        "document_id": document_id,
        "status": outcome.status,
        "chunk_count": outcome.chunk_count,
        "error": outcome.error,
    }
    if chars is not None:
        body["reextracted_chars"] = chars
    return body


class TakedownBody(BaseModel):
    """Exactly one of `sha256` / `document_id`. Optional so a missing one is
    a 400 like the account tools', not a 422."""
    sha256: Optional[str] = None
    document_id: Optional[str] = None
    reason: Optional[str] = None
    confirm: Optional[str] = None


def _takedown_hash(body: TakedownBody) -> str:
    if (body.sha256 is None) == (body.document_id is None):
        raise HTTPException(status_code=400, detail="Give exactly one of sha256 or document_id.")
    if body.sha256 is not None:
        sha = body.sha256.strip().lower()
        if len(sha) != 64 or any(c not in "0123456789abcdef" for c in sha):
            raise HTTPException(status_code=400, detail="sha256 must be 64 hex characters.")
        return sha
    try:
        return takedown_service.sha256_for_document(body.document_id or "")
    except takedown_service.NoSuchDocument:
        raise HTTPException(status_code=404, detail="Document not found") from None
    except takedown_service.NoOriginal:
        raise HTTPException(
            status_code=409, detail="This document has no kept original to take down.",
        ) from None


@router.post("/takedown")
def takedown(body: TakedownBody, request: Request) -> dict:
    """Take an uploaded original down by hash, in every school: blocklist it,
    delete its objects, clear the derived content of every document linking
    it and move them to the Trash (services/documents/takedown.py).
    Idempotent: re-run it to finish one that answered 503."""
    require_admin_recent(request)
    actor = get_session_user_id(request)
    if body.confirm != "TAKEDOWN":
        raise HTTPException(status_code=400, detail='confirm must be "TAKEDOWN"')
    reason = (body.reason or "").strip()
    if not reason:
        raise HTTPException(status_code=400, detail="A takedown needs a reason.")
    sha = _takedown_hash(body)
    try:
        result = takedown_service.take_down(
            sha, reason=reason[:takedown_service.MAX_REASON], admin_id=actor)
    except Exception:
        # Possibly after the blocklist write: audited, then the 500 handler.
        log_admin_action(actor_id=actor, action="document.takedown", target_type="document_blob",
                         target_id=sha, payload={"outcome": "failed", "reason": "error"})
        raise
    counts = result.as_dict()
    log_admin_action(actor_id=actor, action="document.takedown", target_type="document_blob",
                     target_id=sha, payload={"outcome": "ok" if result.complete else "incomplete",
                                             **counts})
    if not result.complete:
        raise HTTPException(status_code=503, detail="Takedown incomplete: re-run it.")
    return {"sha256": sha, **counts}
