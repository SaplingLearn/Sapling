"""
backend/services/documents/reextract.py

Re-read a document's text from its kept original (#1087 step 7): the body of
``POST /api/admin/documents/{id}/reindex?reextract=1``
(routes/admin_documents.py).

1. The live document and its original (originals.find_original_sync: its
   school's blob first, else any scope holding the hash). No original kept,
   or none stored any more (GC, takedown): :class:`OriginalMissing` (409).
2. The text is extracted again (services/extraction_service.py, the stored
   MIME type and file name); unusable text is :class:`ReextractUnreadable`
   (422). Nothing is written before this point.
3. ONE write, as the service role (the admin router's mount): the new text
   sealed for this row (``bind("documents", "extracted_text", id)``) and the
   row back in the indexing queue (``REQUEUE_COLUMNS``), conditional on the
   row being live and not on a live index lease. Lost: :class:`ReextractBusy`
   (409, being indexed right now, or deleted meanwhile).
4. The document's chunks are withdrawn from every course partition
   (``withdraw_moved_document_chunks``: the chunks of the OLD text, which a
   re-index would otherwise leave behind, since the document is still a live
   source of them; a shared chunk a classmate also contributed stays
   theirs). A failure is logged: the row is ``pending``, the old chunks
   linger until a later re-extract or delete.
5. The caller then force-indexes (``index_document(force=True)``).

The stored ``share_block_reason`` is left as it is: the indexer ORs it with
a fresh screen of the new text, so a block only ever tightens.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from db.connection import table
from services.chunk_visibility import withdraw_moved_document_chunks
from services.document_indexing import INDEX_LEASE_SECONDS, INDEXING, REQUEUE_COLUMNS
from services.documents import originals
from services.documents.upload import _has_usable_text
from services.encryption import bind, encrypt_if_present
from services.upload_validation import name_for_type

logger = logging.getLogger(__name__)


class NoSuchDocument(LookupError):
    """No live document with that id (404)."""


class OriginalMissing(RuntimeError):
    """No original was kept for it, or none is stored any more (409)."""

    NONE_KEPT = "This document has no kept original to re-extract from."
    GONE = "This document's original is no longer stored."

    def __init__(self, detail: str):
        super().__init__(detail)
        self.detail = detail


class ReextractUnreadable(RuntimeError):
    """The original gave no usable text (422)."""


class ReextractBusy(RuntimeError):
    """Being indexed right now, or deleted meanwhile (409)."""


def _scope_of(offering_id: str | None) -> str | None:
    if not offering_id:
        return None
    try:
        return originals.school_scope(originals.school_scope_for_offering(offering_id))
    except LookupError:
        return None


def _extract(doc: dict) -> str:
    sha = doc.get("blob_sha256")
    if not sha:
        raise OriginalMissing(OriginalMissing.NONE_KEPT)
    found = originals.find_original_sync(sha, prefer_scope=_scope_of(doc.get("offering_id")))
    if found is None:
        raise OriginalMissing(OriginalMissing.GONE)
    from services.extraction_service import extract_text_from_file

    text = extract_text_from_file(
        found.data, name_for_type(doc.get("file_name") or "", found.mime_type), found.mime_type)
    if not _has_usable_text(text):
        raise ReextractUnreadable(doc["id"])
    return text


def reextract_document(document_id: str) -> int:
    """Steps 1-4 of the module docstring. Returns the new text's length.
    Raises the errors above, and whatever a database, store or extraction
    failure raises (nothing written then)."""
    rows = table("documents").select(
        "id,user_id,file_name,offering_id,blob_sha256",
        filters={"id": f"eq.{document_id}", "deleted_at": "is.null"}, limit=1)
    if not rows:
        raise NoSuchDocument(document_id)
    doc = rows[0]
    text = _extract(doc)
    cutoff = (datetime.now(timezone.utc) - timedelta(seconds=INDEX_LEASE_SECONDS)
              ).strftime("%Y-%m-%dT%H:%M:%SZ")
    written = table("documents").update(
        {"extracted_text": encrypt_if_present(
            text, bind=bind("documents", "extracted_text", document_id)),
         **REQUEUE_COLUMNS},
        filters={"id": f"eq.{document_id}", "deleted_at": "is.null",
                 "or": f"(index_status.neq.{INDEXING},index_leased_at.lt.{cutoff})"},
    )
    if not written:
        raise ReextractBusy(document_id)
    try:
        withdraw_moved_document_chunks(document_id, doc.get("user_id") or "")
    except Exception:  # noqa: BLE001  (logged; the requeued index takes them out)
        logger.error("re-extract: withdrawing the old chunks of doc %s failed", document_id,
                     exc_info=True)
    return len(text)
