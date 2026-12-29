"""
backend/routes/document_originals.py

``GET /api/documents/doc/{document_id}/original`` (#1087): a student's own
uploaded file, decrypted by the backend and handed back after the ownership check. Mounted at the documents
prefix beside routes/documents.py (which is at its 600-line cap). The body
and every rule (404 for any "no", the 503, the headers) are
services/documents/original_access.py.
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response

from services.auth_guard import get_session_user_id, guard_off_loop
from services.documents.errors import OriginalNotFound, OriginalUnavailable
from services.documents.original_access import document_view, open_owned_original

router = APIRouter()


@router.get("/doc/{document_id}/original")
async def download_original(document_id: str, request: Request) -> Response:
    """The session user's original of one of their live documents."""
    user_id = await guard_off_loop(get_session_user_id, request)
    try:
        original = await open_owned_original(document_id, user_id)
    except OriginalNotFound as exc:
        raise HTTPException(status_code=404, detail=exc.detail) from None
    except OriginalUnavailable as exc:
        raise HTTPException(status_code=503, detail=exc.detail) from None
    return Response(content=original.data, media_type=original.media_type,
                    headers=original.headers)


@router.get("/doc/{document_id}/view")
async def view_document(document_id: str, request: Request) -> dict:
    """What the Library's document page opens on: the file, its text, or the
    notes of a page made in Sapling. The file's bytes are ``/original``."""
    user_id = await guard_off_loop(get_session_user_id, request)
    try:
        return await document_view(document_id, user_id)
    except OriginalNotFound as exc:
        raise HTTPException(status_code=404, detail=exc.detail) from None
