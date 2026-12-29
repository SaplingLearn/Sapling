"""
backend/services/documents/original_access.py

A student's own original (#1087): the body of
``GET /api/documents/doc/{id}/original`` (routes/document_originals.py) and
the Library's ``has_original``.

Download rules
--------------
* Owner only, through the Library's ownership read
  (``library.read_owned_document``: this user's, not in the Trash). Every
  "no" is :class:`OriginalNotFound` (404): missing, someone else's, in the
  Trash, no object store configured, no kept original, or the store no longer
  holds it. Never 403, so the answer never says a document exists.
* The bytes come from the document's own school scope when it holds them,
  else from any scope holding the same hash (originals.find_original_sync:
  identical bytes by definition, and the student uploaded them).
* A database, store or decryption failure is :class:`OriginalUnavailable`
  (503, fixed message), logged by exception type only.
* Headers (``response_headers``): the blob's stored MIME type, sanitised;
  ``Content-Disposition: inline; filename*=UTF-8''<stored file name>`` for
  types a browser renders without running anything of the file's
  (``INLINE_TYPES``: PDF and raster images), ``attachment`` for every other
  type (HTML, SVG, XML and anything else scriptable, the Office formats), so
  no uploaded file ever renders as a page on the app's origin;
  ``Cache-Control: private, no-store``; ``X-Content-Type-Options: nosniff``.

``has_original`` (the cheap honest rule)
----------------------------------------
True when an object store is configured, the document has ``blob_sha256``,
and some scope still holds that hash (one ``document_blobs`` read per 50
hashes, only when a store is configured and a document has a hash). That is
exactly when the download can find bytes, short of a store outage, so the
Library never offers a link that 404s after a takedown or GC. No store:
False on every row, and nothing extra is read. A failed read: False on every row,
logged (the Library still loads).
"""
from __future__ import annotations

import asyncio
import logging
import re
from dataclasses import dataclass
from urllib.parse import quote

from db.connection import table
from services.documents import note_progress, originals
from services.documents.errors import OriginalNotFound, OriginalUnavailable
from services.documents.library import read_owned_document
from services.encryption import bind, decrypt_if_present

logger = logging.getLogger(__name__)

#: Served inline; every other type is an attachment.
INLINE_TYPES = frozenset({
    "application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp",
})
_MIME_RE = re.compile(r"^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$")
_FALLBACK_TYPE = "application/octet-stream"


@dataclass(frozen=True)
class OriginalFile:
    data: bytes
    media_type: str
    headers: dict[str, str]


def safe_media_type(mime_type: str | None) -> str:
    """The stored type without parameters, lower-case, if well-formed; else
    ``application/octet-stream``."""
    base = (mime_type or "").split(";", 1)[0].strip().lower()
    return base if _MIME_RE.match(base) else _FALLBACK_TYPE


def response_headers(file_name: str | None, media_type: str) -> dict[str, str]:
    disposition = "inline" if media_type in INLINE_TYPES else "attachment"
    name = (file_name or "").strip() or "original"
    return {
        "Content-Disposition": f"{disposition}; filename*=UTF-8''{quote(name, safe='')}",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
    }


def _scope_of(offering_id: str | None) -> str | None:
    """The document's school scope now, or None when it cannot be told (no
    course, or not in the catalog): any scope will do then."""
    if not offering_id:
        return None
    try:
        return originals.school_scope(originals.school_scope_for_offering(offering_id))
    except LookupError:
        return None


def _find(sha256: str, offering_id: str | None) -> originals.StoredOriginal | None:
    return originals.find_original_sync(sha256, prefer_scope=_scope_of(offering_id))


async def open_owned_original(document_id: str, user_id: str) -> OriginalFile:
    """The decrypted original of one of ``user_id``'s live documents, with
    its response headers. Raises OriginalNotFound / OriginalUnavailable."""
    if not originals.enabled():
        raise OriginalNotFound(OriginalNotFound.DETAIL)
    doc = await read_owned_document(
        document_id, user_id, columns="id,file_name,offering_id,blob_sha256")
    sha256 = (doc or {}).get("blob_sha256")
    if not doc or not isinstance(sha256, str) or not sha256:
        raise OriginalNotFound(OriginalNotFound.DETAIL)
    try:
        found = await asyncio.to_thread(_find, sha256, doc.get("offering_id"))
    except Exception as exc:  # noqa: BLE001  (any failure is the fixed 503; logged by type)
        logger.error("document originals: could not read the original of document %s (%s)",
                     document_id, type(exc).__name__)
        raise OriginalUnavailable(OriginalUnavailable.DETAIL) from None
    if found is None:
        raise OriginalNotFound(OriginalNotFound.DETAIL)
    media_type = safe_media_type(found.mime_type)
    return OriginalFile(data=found.data, media_type=media_type,
                        headers=response_headers(doc.get("file_name"), media_type))


async def document_view(document_id: str, user_id: str) -> dict:
    """How the Library's document page shows one of ``user_id``'s documents
    (``GET /api/documents/doc/{id}/view``):

    * ``file``: a type a browser can draw, whose bytes are kept;
    * ``text``: everything else that was uploaded, as the text read from it;
    * ``notes``: a page the student made in Sapling, which is only its notes.

    A file whose store cannot be asked shows as its text, not as an error.
    """
    doc = await read_owned_document(
        document_id, user_id,
        columns="id,file_name,summary,concept_notes,extracted_text,blob_sha256")
    if not doc:
        raise OriginalNotFound("Document not found.")
    sha256 = doc.get("blob_sha256")
    held: list[dict] = []
    if isinstance(sha256, str) and sha256 and originals.enabled():
        try:
            held = await asyncio.to_thread(originals.blob_rows, [sha256])
        except Exception:  # noqa: BLE001  (the text still shows; logged)
            logger.warning("document originals: could not look up the original of %s",
                           document_id, exc_info=True)
    media_type = safe_media_type(held[0].get("mime_type")) if held else None
    uploaded = bool(sha256 or any(
        doc.get(c) for c in ("extracted_text", "summary", "concept_notes")))
    kind = "file" if media_type in INLINE_TYPES else "text" if uploaded else "notes"
    return {
        "document_id": document_id,
        "file_name": doc.get("file_name") or "Untitled",
        "kind": kind,
        "media_type": media_type,
        "has_file": bool(held),
        "text": (decrypt_if_present(
            doc.get("extracted_text"),
            bind=bind("documents", "extracted_text", document_id)) or "")
        if kind == "text" else None,
        "notes": await note_progress.progress(document_id, user_id),
    }


def _linked_hashes(user_id: str) -> dict[str, str]:
    """document id -> blob_sha256 for the user's live documents that have one.
    Its own read (never `_LIBRARY_COLS`): the column is newer than the last
    promotion. As the caller
    (the student's own rows); only the blob lookup is the service's."""
    rows = table("documents").select(
        "id,blob_sha256",
        filters={"user_id": f"eq.{user_id}", "deleted_at": "is.null",
                 "blob_sha256": "not.is.null"})
    return {r["id"]: r["blob_sha256"] for r in rows or []
            if isinstance(r, dict) and r.get("id") and r.get("blob_sha256")}


def has_original_map(user_id: str) -> dict[str, bool]:
    """document id -> True for each live document whose original can be
    opened (see the module docstring). Empty when no store is configured."""
    if not originals.enabled():
        return {}
    linked = _linked_hashes(user_id)
    if not linked:
        return {}
    held = originals.stored_hashes(linked.values())
    return {doc_id: sha in held for doc_id, sha in linked.items()}


async def attach_has_original(user_id: str, docs: list[dict]) -> None:
    """Set ``has_original`` on every Library row (False unless proven)."""
    try:
        present = await asyncio.to_thread(has_original_map, user_id) if docs else {}
    except Exception:  # noqa: BLE001  (the Library still loads; no row offers its original)
        logger.warning("document originals: has_original unreadable; showing none", exc_info=True)
        present = {}
    for d in docs:
        doc_id = d.get("id")
        d["has_original"] = isinstance(doc_id, str) and bool(present.get(doc_id))
