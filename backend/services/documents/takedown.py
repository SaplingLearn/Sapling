"""
backend/services/documents/takedown.py

Takedown of an uploaded original by hash (#1087 step 8): the body of
``POST /api/admin/documents/takedown`` (routes/admin_documents.py, which holds
the admin step-up, the ``confirm`` word and the audit entry).

In order, each step idempotent, so a re-run (after a failure, or for a
document an upload in flight linked after the first run) finishes the job:

1. Blocklist the hash (``document_blob_blocks``, ``created_by`` = the admin,
   ``reason`` as given; a hash already blocked keeps its first record). From
   here no upload in any school stores or extracts these bytes (451).
2. Delete the object, its preview and its ``document_blobs`` row in EVERY school scope
   that holds the hash (originals.delete_original_sync: object before row, so
   an object is never left without one). Then its preview in every scope there
   is, so a re-run also removes one whose blob row is already gone.
3. Every document linking the hash, any user, live or already in the Trash:
   - its derived content is cleared: ``extracted_text`` and
     ``concept_notes`` become NULL and ``summary`` becomes ``TAKEDOWN_SUMMARY``
     (sealed for its row), so the student's row still says what happened;
   - a live one moves to the Trash (``deleted_at``; one already there keeps
     its date, so a re-run never extends the Trash's grace);
   - its chunks are withdrawn through the delete path
     (chunk_visibility.withdraw_document_chunks: AFTER the Trash stamp, so
     the document no longer counts as a live holder; a chunk a classmate's
     other upload also produced stays theirs) and the check items drafted
     from it are retired (A23), with the same failure report as a delete.
   ``blob_sha256`` is kept: it is the record of which documents the takedown
   reached, and a re-run finds them again. A student who restores one from
   the Trash gets a document with the notice as its summary and no text (the
   re-index fails ``no_extracted_text``).

Result: counts only (``TakedownResult``); nothing names a student. A step
that could not finish (no object store configured, a store or database
failure on one blob) is counted in ``blobs_remaining`` and the caller answers
503 so the admin re-runs it.
"""
from __future__ import annotations

import logging
from dataclasses import asdict, dataclass
from datetime import datetime, timezone

from db.connection import page_all, table
from services import blob_store
from services.chunk_visibility import withdraw_document_chunks
from services.check_item_service import report_withdrawal_failure, retire_items_for_documents
from services.documents import originals
from services.encryption import bind, encrypt_if_present

logger = logging.getLogger(__name__)

#: What the student's row says instead of its summary.
TAKEDOWN_SUMMARY = (
    "This file was removed from Sapling after a copyright or policy notice. "
    "Its text, summary and concepts were deleted."
)
#: Longest reason stored (the table's CHECK).
MAX_REASON = 2000


@dataclass
class TakedownResult:
    already_blocked: bool = False
    blobs_deleted: int = 0
    blobs_remaining: int = 0
    documents: int = 0
    moved_to_trash: int = 0
    chunk_withdrawals_failed: int = 0

    @property
    def complete(self) -> bool:
        return self.blobs_remaining == 0

    def as_dict(self) -> dict:
        return {**asdict(self), "complete": self.complete}


class NoSuchDocument(LookupError):
    """``document_id`` names no document."""


class NoOriginal(LookupError):
    """The document was never linked to an original (nothing to take down)."""


def sha256_for_document(document_id: str) -> str:
    """The hash a document was uploaded as, whoever owns it and wherever it
    is. Raises NoSuchDocument / NoOriginal."""
    rows = table("documents").select(
        "id,blob_sha256", filters={"id": f"eq.{document_id}"}, limit=1)
    if not rows:
        raise NoSuchDocument(document_id)
    sha = rows[0].get("blob_sha256")
    if not sha:
        raise NoOriginal(document_id)
    return sha


def _block(sha256: str, reason: str, admin_id: str) -> bool:
    """Blocklist the hash; True when it already was."""
    inserted = originals._svc(lambda: table("document_blob_blocks").insert_ignore_duplicates(
        {"sha256": sha256, "reason": reason[:MAX_REASON], "created_by": admin_id},
        on_conflict="sha256"))
    return not inserted


def _delete_blobs(sha256: str, result: TakedownResult) -> None:
    for row in originals.blob_rows([sha256]):
        try:
            if originals.delete_original_sync(school_id=row["school_scope"], sha256=sha256):
                result.blobs_deleted += 1
            else:
                result.blobs_remaining += 1  # no object store configured here
        except Exception as exc:  # noqa: BLE001  (counted; the admin re-runs the takedown)
            result.blobs_remaining += 1
            logger.error("takedown: could not delete an original (%s)", type(exc).__name__)


def _delete_previews(sha256: str, result: TakedownResult) -> None:
    """The hash's previews in EVERY scope, held or not: once a blob's row is
    gone nothing else names them, so this is what lets a re-run remove one
    that a failed delete left behind."""
    try:
        asked = blob_store.delete([key for scope in originals.known_scopes()
                                   for key in originals.copy_keys(scope, sha256)])
        if asked is None and not result.blobs_remaining:
            result.blobs_remaining += 1  # no object store configured here
    except Exception as exc:  # noqa: BLE001  (counted; the admin re-runs the takedown)
        result.blobs_remaining += 1
        logger.error("takedown: could not delete every preview (%s)", type(exc).__name__)


def _clear(doc: dict, now: str) -> bool:
    """Clear one document's derived content (and Trash it if live). True
    when it was live."""
    live = doc.get("deleted_at") is None
    data = {
        "extracted_text": None,
        "concept_notes": None,
        "summary": encrypt_if_present(
            TAKEDOWN_SUMMARY, bind=bind("documents", "summary", doc["id"])),
    }
    if live:
        data["deleted_at"] = now
    table("documents").update(data, filters={"id": f"eq.{doc['id']}"},
                              prefer_return_minimal=True)
    return live


def _withdraw(doc: dict, result: TakedownResult) -> None:
    """The delete path's withdrawal (library.soft_delete_document)."""
    doc_id, user_id = doc["id"], doc.get("user_id") or ""
    if withdraw_document_chunks(doc_id, user_id).get("failed"):
        result.chunk_withdrawals_failed += 1
    try:
        retire_items_for_documents([doc_id])
    except Exception:  # noqa: BLE001  (reported on the document, as a delete does)
        logger.warning("takedown: retiring the check items of doc %s failed", doc_id,
                       exc_info=True)
        report_withdrawal_failure(user_id, doc_id)


def take_down(sha256: str, *, reason: str, admin_id: str) -> TakedownResult:
    """Run the takedown of one hash (module docstring). Raises ValueError on
    a malformed hash or reason, and on a database failure in the blocklist
    write or the document reads (nothing after the failing step ran)."""
    originals._check_sha(sha256)
    reason = (reason or "").strip()
    if not reason:
        raise ValueError("a takedown needs a reason")
    result = TakedownResult(already_blocked=_block(sha256, reason, admin_id))
    _delete_blobs(sha256, result)
    _delete_previews(sha256, result)
    docs = list(page_all(
        table("documents"), "id,user_id,deleted_at",
        filters={"blob_sha256": f"eq.{sha256}"}, order="id"))
    now = datetime.now(timezone.utc).isoformat()
    for doc in docs:
        if _clear(doc, now):
            result.moved_to_trash += 1
        _withdraw(doc, result)
        result.documents += 1
    logger.info("takedown: %s", result.as_dict())
    return result
