"""
backend/services/documents/attach.py

Adding the file to a live document that has none: the body of
``POST /api/documents/doc/{id}/original`` (routes/document_originals.py, which
reads the upload under the upload route's own type and size rules).

For documents uploaded before originals were kept (#1087). Only the file is
saved: no extraction, no model call, nothing else on the row changes but
``page_count`` when the file says one.

* :func:`attachable_document` comes before the file is read: 404 for a
  document that is not the student's or is in the Trash; 409 when a file is
  already linked (one taken down or collected included: its hash stays, so a
  removed file is never added again), when it has no course (no school, so
  nowhere to keep it) or when Claude made it; 503 with no object store.
* :func:`attach_original` then refuses a file of another format than the
  document's name says (400: the name is what a download and a re-read go
  by) and blocklisted bytes (OriginalBlocked, 451), stores it
  (intake.keep_original_sync) and links it with ONE conditional write: live,
  this student's, still without a file. Two attaches cannot both win; the
  loser's bytes, if no document links them, go to the GC after their grace.
* The write is the service role's: ``blob_sha256`` and ``page_count`` are not
  a student's to set.
"""
from __future__ import annotations

import asyncio
import logging

from db.connection import table
from services import events_service
from services.documents import intake, office_pages, originals, thumbnails
from services.documents.errors import (
    OriginalConflict,
    OriginalNotFound,
    OriginalUnavailable,
    WrongFileType,
)
from services.documents.library import read_owned_document
from services.documents.page_count import page_count_of
from services.upload_validation import DOCX, EXTENSIONS, PDF, PPTX, XLSX, extension_of

logger = logging.getLogger(__name__)

NOT_FOUND_DETAIL = "Document not found."
HAS_FILE_DETAIL = "A file was already saved for this document."
NO_COURSE_DETAIL = "Move this document into a course before adding its file."
MADE_BY_CLAUDE_DETAIL = "This document was made by Claude, so it has no original file."
NOT_STORED_DETAIL = "Couldn't save this file right now. Please try again in a moment."

#: What each accepted upload type is called in the wrong-format message and
#: in the event.
_FORMATS = {PDF: "pdf", DOCX: "docx", PPTX: "pptx", XLSX: "xlsx"}


async def attachable_document(document_id: str, user_id: str) -> dict:
    """The document a file can be added to, or the refusal (module docstring)."""
    doc = await read_owned_document(
        document_id, user_id,
        columns="id,user_id,file_name,offering_id,page_count,blob_sha256,source")
    if doc is None:
        raise OriginalNotFound(NOT_FOUND_DETAIL)
    if doc.get("blob_sha256"):
        raise OriginalConflict(HAS_FILE_DETAIL)
    if doc.get("source") == "mcp":
        raise OriginalConflict(MADE_BY_CLAUDE_DETAIL)
    if not doc.get("offering_id"):
        raise OriginalConflict(NO_COURSE_DETAIL)
    if not originals.enabled():
        raise OriginalUnavailable(NOT_STORED_DETAIL)
    return doc


def _check_format(document_name: str | None, content_type: str) -> None:
    named = extension_of(document_name)
    if named in {f".{ext}" for ext in _FORMATS.values()} and named not in EXTENSIONS[content_type]:
        raise WrongFileType(
            f"This document is a {named[1:].upper()} file. Please choose the original "
            f"{named[1:].upper()}.")


def _keep(doc: dict, data: bytes, content_type: str) -> str:
    kept = intake.keep_original_sync(
        offering_id=doc["offering_id"], data=data, mime_type=content_type)
    if kept is None:
        raise OriginalUnavailable(NOT_STORED_DETAIL)
    return kept[1]


def _link(doc: dict, sha256: str, pages: int | None) -> bool:
    """Link the stored file; False when the document has one by now or left
    the Library."""
    data: dict = {"blob_sha256": sha256}
    if pages is not None:
        data["page_count"] = pages
    rows = originals._svc(lambda: table("documents").update(data, filters={
        "id": f"eq.{doc['id']}", "user_id": f"eq.{doc['user_id']}",
        "deleted_at": "is.null", "blob_sha256": "is.null"}))
    return bool(rows)


def _keep_and_link(doc: dict, filename: str, data: bytes, content_type: str) -> tuple[bool, int | None]:
    sha256 = _keep(doc, data, content_type)
    pages = page_count_of(data, filename, content_type)
    try:
        return _link(doc, sha256, pages), pages
    except Exception as exc:  # noqa: BLE001  (any failure is the fixed 503; logged by type)
        logger.error("document originals: could not link a file to document %s (%s)",
                     doc["id"], type(exc).__name__)
        raise OriginalUnavailable(NOT_STORED_DETAIL) from None


async def attach_original(doc: dict, *, filename: str, data: bytes, content_type: str) -> dict:
    """Store ``data`` as ``doc``'s original and answer the endpoint's body."""
    _check_format(doc.get("file_name"), content_type)
    linked, pages = await asyncio.to_thread(_keep_and_link, doc, filename, data, content_type)
    if not linked:
        if await read_owned_document(doc["id"], doc["user_id"]) is None:
            raise OriginalNotFound(NOT_FOUND_DETAIL)
        raise OriginalConflict(HAS_FILE_DETAIL)
    events_service.log_event(
        "document.original_attached", category="usage", user_id=doc["user_id"],
        payload={"document_id": doc["id"], "offering_id": doc["offering_id"],
                 "file_type": _FORMATS[content_type], "byte_size": len(data),
                 "page_count": pages},
    )
    blob = {"mime_type": content_type, "byte_size": len(data)}
    return {
        "document_id": doc["id"], "has_original": True, "original_state": "stored",
        "has_preview": thumbnails.previewable(blob),
        "has_pages": office_pages.convertible(blob),
        "original_size": len(data),
        "page_count": doc.get("page_count") if pages is None else pages,
    }
