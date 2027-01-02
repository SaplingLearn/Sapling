"""
backend/services/documents/original_access.py

A student's own original (#1087): the bodies of
``GET /api/documents/doc/{id}/original``, ``/pages`` and ``/thumbnail``
(routes/document_originals.py) and what the Library says about each
original.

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

The thumbnail (thumbnails.py) follows the same rules; a file that is neither a
PDF nor an Office file, is past the preview size cap or cannot be drawn is one
more 404. So do the pages (office_pages.py): an Office file as a PDF, 404 for
every other type.

The text (``owned_text``) is the owner's too, and needs no store: it is what
the page shows of a file whose pages it cannot.

The Library's fields (the cheap honest rule)
--------------------------------------------
``original_state``:

* ``stored``: the document has ``blob_sha256`` and some scope still holds that
  hash. That is exactly when the download can find bytes, short of a store
  outage, so the Library never offers a link that 404s after a takedown or GC.
* ``removed``: it has a hash nothing holds any more.
* ``missing``: it has none and the student can add the file (attach.py).
* ``unavailable``: it has none and cannot get one (no course, or made by
  Claude), no object store is configured, or a read failed.

``has_original`` is ``stored``; ``has_preview`` is ``stored`` and a file
thumbnails.py draws; ``has_pages`` is ``stored`` and an Office file this server
converts; ``original_size`` is the stored file's bytes.

Two reads for the whole list, never one per row: the links and sources of
the student's documents, then ``document_blobs`` (one read per 50 hashes,
only when a document has one). No store: nothing extra is read. A failed read
is logged and the Library still loads.
"""
from __future__ import annotations

import asyncio
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import PurePath
from urllib.parse import quote

from db.connection import table
from services.documents import office_pages, originals, thumbnails
from services.documents.errors import OriginalNotFound, OriginalUnavailable
from services.documents.library import read_owned_document
from services.encryption import bind, decrypt_if_present
from services.upload_validation import PDF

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


async def _owned_link(document_id: str, user_id: str) -> tuple[dict, str]:
    """(document, blob hash) of one of ``user_id``'s live documents.
    OriginalNotFound for every "no" that needs no store."""
    if not originals.enabled():
        raise OriginalNotFound(OriginalNotFound.DETAIL)
    doc = await read_owned_document(
        document_id, user_id, columns="id,file_name,offering_id,blob_sha256")
    sha256 = (doc or {}).get("blob_sha256")
    if not doc or not isinstance(sha256, str) or not sha256:
        raise OriginalNotFound(OriginalNotFound.DETAIL)
    return doc, sha256


async def open_owned_original(document_id: str, user_id: str) -> OriginalFile:
    """The decrypted original of one of ``user_id``'s live documents, with
    its response headers. Raises OriginalNotFound / OriginalUnavailable."""
    doc, sha256 = await _owned_link(document_id, user_id)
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


async def owned_text(document_id: str, user_id: str) -> str:
    """The text read from one of ``user_id``'s live documents, or "" when
    none was. A takedown clears it (takedown.py), so it never outlives one.
    Raises OriginalNotFound."""
    doc = await read_owned_document(document_id, user_id, columns="id,extracted_text")
    if not doc:
        raise OriginalNotFound(OriginalNotFound.TEXT_DETAIL)
    return decrypt_if_present(
        doc.get("extracted_text"), bind=bind("documents", "extracted_text", document_id)) or ""


def _held(sha256: str, offering_id: str | None, usable: Callable[[dict], bool]) -> list[dict]:
    """The hash's blob rows that are ``usable``, the document's school first."""
    rows = originals.scopes_first(originals.blob_rows([sha256]), _scope_of(offering_id))
    return [r for r in rows if usable(r)]


def _pages_name(file_name: str | None) -> str:
    return f"{PurePath((file_name or '').strip()).stem or 'pages'}.pdf"


async def open_owned_pages(document_id: str, user_id: str) -> OriginalFile:
    """One of ``user_id``'s live Office documents as a PDF, made now if it
    never was. Raises OriginalNotFound / OriginalUnavailable."""
    doc, sha256 = await _owned_link(document_id, user_id)
    try:
        held = await asyncio.to_thread(
            _held, sha256, doc.get("offering_id"), office_pages.convertible)
        pdf = await office_pages.load(
            sha256, held[0]["mime_type"], [r["school_scope"] for r in held],
            opened_by=user_id) if held else None
    except office_pages.Busy as exc:
        logger.warning("document originals: no pages of document %s yet (%s)", document_id, exc)
        raise OriginalUnavailable(OriginalUnavailable.PAGES_DETAIL) from None
    except Exception as exc:  # noqa: BLE001  (any failure is the fixed 503; logged by type)
        logger.error("document originals: no pages of document %s (%s)",
                     document_id, type(exc).__name__)
        raise OriginalUnavailable(OriginalUnavailable.DETAIL) from None
    if pdf is None:
        raise OriginalNotFound(OriginalNotFound.PAGES_DETAIL)
    return OriginalFile(data=pdf, media_type=PDF,
                        headers=response_headers(_pages_name(doc.get("file_name")), PDF))


@dataclass(frozen=True)
class ThumbnailSource:
    """A held file the student may see page one of."""
    document_id: str
    sha256: str
    mime_type: str
    scopes: list[str]

    @property
    def etag(self) -> str:
        return thumbnails.etag(self.sha256)


def _thumbnail_failure(document_id: str, exc: Exception) -> OriginalUnavailable:
    logger.error("document thumbnails: no thumbnail of document %s (%s)",
                 document_id, type(exc).__name__)
    return OriginalUnavailable(OriginalUnavailable.THUMBNAIL_DETAIL)


async def owned_thumbnail_source(document_id: str, user_id: str) -> ThumbnailSource:
    """Where the thumbnail of one of ``user_id``'s live documents comes from,
    checked against what is held NOW, so a browser's copy is only confirmed
    while the original stands. Raises OriginalNotFound / OriginalUnavailable."""
    doc, sha256 = await _owned_link(document_id, user_id)
    try:
        held = await asyncio.to_thread(
            _held, sha256, doc.get("offering_id"), thumbnails.previewable)
    except Exception as exc:  # noqa: BLE001  (any failure is the fixed 503; logged by type)
        raise _thumbnail_failure(document_id, exc) from None
    if not held:
        raise OriginalNotFound(OriginalNotFound.THUMBNAIL_DETAIL)
    return ThumbnailSource(document_id, sha256, held[0]["mime_type"],
                           [r["school_scope"] for r in held])


async def read_thumbnail(source: ThumbnailSource) -> bytes:
    """Page one as WebP. Raises OriginalNotFound / OriginalUnavailable."""
    try:
        webp = await thumbnails.load(source.sha256, source.mime_type, source.scopes)
    except Exception as exc:  # noqa: BLE001  (any failure is the fixed 503; logged by type)
        raise _thumbnail_failure(source.document_id, exc) from None
    if webp is None:
        raise OriginalNotFound(OriginalNotFound.THUMBNAIL_DETAIL)
    return webp


#: A Library row's fields when nothing is known about its original.
_UNAVAILABLE = {"has_original": False, "original_state": "unavailable",
                "has_preview": False, "has_pages": False, "original_size": None}


def _links(user_id: str) -> dict[str, dict]:
    """document id -> its ``blob_sha256`` and ``source``, for the user's live
    documents. Its own read (never `_LIBRARY_COLS`): the columns are newer
    than the last promotion. As the caller (the student's own rows); only the
    blob lookup is the service's."""
    rows = table("documents").select(
        "id,blob_sha256,source",
        filters={"user_id": f"eq.{user_id}", "deleted_at": "is.null"},
        order="created_at.desc")
    return {r["id"]: r for r in rows or [] if isinstance(r, dict) and r.get("id")}


def _fields(link: dict | None, offering_id: str | None, held: dict[str, dict]) -> dict:
    if link is None:
        return _UNAVAILABLE
    sha256 = link.get("blob_sha256")
    if not sha256:
        can_add = bool(offering_id) and link.get("source") != "mcp"
        return {**_UNAVAILABLE, "original_state": "missing" if can_add else "unavailable"}
    blob = held.get(sha256)
    if blob is None:
        return {**_UNAVAILABLE, "original_state": "removed"}
    return {"has_original": True, "original_state": "stored",
            "has_preview": thumbnails.previewable(blob),
            "has_pages": office_pages.convertible(blob), "original_size": blob.get("byte_size")}


def _original_fields(user_id: str, docs: list[dict]) -> list[dict]:
    """Each Library row's fields, in order (module docstring)."""
    links = _links(user_id)
    hashes = [link["blob_sha256"] for link in links.values() if link.get("blob_sha256")]
    held: dict[str, dict] = {}
    for blob in originals.blob_rows(hashes):
        # One file, so one size; a scope that stored it as a PDF is drawable.
        if blob["sha256"] not in held or thumbnails.previewable(blob):
            held[blob["sha256"]] = blob
    return [_fields(links.get(d.get("id") or ""), d.get("offering_id"), held) for d in docs]


async def attach_original_fields(user_id: str, docs: list[dict]) -> None:
    """Set ``has_original``, ``original_state``, ``has_preview``,
    ``has_pages`` and ``original_size`` on every Library row."""
    fields = [_UNAVAILABLE] * len(docs)
    if docs:
        try:  # `enabled` too: it raises on a malformed store address
            if originals.enabled():
                fields = await asyncio.to_thread(_original_fields, user_id, docs)
        except Exception:  # noqa: BLE001  (the Library still loads; no row offers its original)
            logger.warning("document originals: unreadable for the Library; showing none",
                           exc_info=True)
    for d, extra in zip(docs, fields, strict=True):
        d.update(extra)
