"""
backend/routes/document_originals.py

A document's original file (#1087), mounted at the documents prefix beside
routes/documents.py (which is at its 600-line cap):

- ``GET /doc/{document_id}/original``: the student's own uploaded file,
  decrypted by the backend and handed back after the ownership check.
- ``GET /doc/{document_id}/pages``: a Word, PowerPoint or Excel file as a PDF.
- ``GET /doc/{document_id}/thumbnail``: its first page as WebP.
- ``GET /doc/{document_id}/text``: the text read from it, for a document whose
  pages cannot be shown.
- ``POST /doc/{document_id}/original``: add the file to an older document
  that has none.

The bodies and every rule (404 for any "no", the 503, the headers) are
services/documents/original_access.py and attach.py.
"""
from __future__ import annotations

from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from fastapi.responses import Response

from routes._errors import domain_status
from routes.documents import _read_upload
from services import abuse_limits
from services.auth_guard import get_session_user_id, guard_off_loop
from services.documents import thumbnails
from services.documents.attach import attach_original, attachable_document
from services.documents.errors import (
    DocumentError,
    OriginalBlocked,
    OriginalConflict,
    OriginalNotFound,
    OriginalUnavailable,
    WrongFileType,
)
from services.documents.original_access import (
    open_owned_original,
    open_owned_pages,
    owned_text,
    owned_thumbnail_source,
    read_thumbnail,
)
from services.http_cache import conditional
from services.request_limits import aenforce_abuse_limit

router = APIRouter()

_STATUSES = {OriginalNotFound: 404, OriginalConflict: 409, WrongFileType: 400,
             OriginalUnavailable: 503}


def _http(exc: DocumentError) -> HTTPException:
    return HTTPException(status_code=domain_status(exc, _STATUSES), detail=exc.detail)


@router.get("/doc/{document_id}/original")
async def download_original(document_id: str, request: Request) -> Response:
    """The session user's original of one of their live documents."""
    user_id = await guard_off_loop(get_session_user_id, request)
    try:
        original = await open_owned_original(document_id, user_id)
    except DocumentError as exc:
        raise _http(exc) from None
    return Response(content=original.data, media_type=original.media_type,
                    headers=original.headers)


@router.get("/doc/{document_id}/pages")
async def document_pages(document_id: str, request: Request) -> Response:
    """The session user's Office file as a PDF, made on the first request."""
    user_id = await guard_off_loop(get_session_user_id, request)
    try:
        pages = await open_owned_pages(document_id, user_id)
    except DocumentError as exc:
        raise _http(exc) from None
    return Response(content=pages.data, media_type=pages.media_type, headers=pages.headers)


@router.get("/doc/{document_id}/thumbnail")
async def document_thumbnail(document_id: str, request: Request) -> Response:
    """Page one of the session user's file, drawn on the first request."""
    user_id = await guard_off_loop(get_session_user_id, request)
    try:
        source = await owned_thumbnail_source(document_id, user_id)
        unchanged = conditional(request, source.etag, thumbnails.CACHE_CONTROL)
        if unchanged is not None:
            return unchanged
        webp = await read_thumbnail(source)
    except DocumentError as exc:
        raise _http(exc) from None
    return Response(content=webp, media_type=thumbnails.MEDIA_TYPE, headers={
        "ETag": source.etag, "Cache-Control": thumbnails.CACHE_CONTROL,
        "X-Content-Type-Options": "nosniff"})


@router.get("/doc/{document_id}/text")
async def document_text(document_id: str, request: Request) -> dict:
    """The text Sapling read from one of the session user's documents."""
    user_id = await guard_off_loop(get_session_user_id, request)
    try:
        return {"text": await owned_text(document_id, user_id)}
    except DocumentError as exc:
        raise _http(exc) from None


@router.post("/doc/{document_id}/original")
async def add_original(document_id: str, request: Request, file: UploadFile = File(...)) -> dict:
    """Save a file on one of the session user's documents that has none.
    Nothing is extracted from it."""
    user_id = await guard_off_loop(get_session_user_id, request)
    await aenforce_abuse_limit(abuse_limits.DOCUMENT_ATTACH, user_id)
    try:
        doc = await attachable_document(document_id, user_id)
        filename, data, content_type = await _read_upload(file)
        return await attach_original(doc, filename=filename, data=data, content_type=content_type)
    except OriginalBlocked:
        raise  # main.py answers the 451
    except DocumentError as exc:
        raise _http(exc) from None
