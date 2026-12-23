"""The screenshot endpoints: POST /screenshot and GET /screenshot/{id}.

The composer uploads a screenshot BEFORE the message it belongs to, the same
way the Library's "+" picks a file that already exists: the turn then names it
by id (`ChatBody.image_ids`) and the server never has to carry bytes on the
turn request. Everything the two handlers do lives in
`services/tutor_screenshots.py`; these are the gate, the budget and the shape
of the answer.
"""
from __future__ import annotations

import asyncio
import logging

from fastapi import HTTPException, UploadFile
from starlette.requests import Request
from starlette.responses import Response

from services import storage_service, tutor_screenshots
from services.request_limits import read_within_limit

from services.loop.state import _agate

#: Every module of the package logs as the route always did.
logger = logging.getLogger("routes.learn_loop")

#: A screenshot's bytes are immutable once stored (a new upload is a new row),
#: so the client may keep one for as long as it likes. Private, never public:
#: the response carries a student's own coursework (CLAUDE.md's rule for every
#: user-scoped read).
_CACHE_CONTROL = "private, max-age=86400"


async def upload_screenshot(user_id: str, file: UploadFile, request: Request) -> dict:
    """Store one screenshot for the student and return it as `{id, width,
    height}` — what the composer needs to show a thumbnail and what the turn
    names it by. Nothing is attached to a session here: an upload the student
    never sends is swept, never read.
    """
    await _agate(user_id, request)
    content = await read_within_limit(
        file, tutor_screenshots.MAX_UPLOAD_BYTES, detail=tutor_screenshots.TOO_LARGE,
    )
    shot = await tutor_screenshots.upload(user_id, content, file.content_type)
    return {"id": shot.id, "width": shot.width, "height": shot.height}


async def delete_screenshot(user_id: str, image_id: str, request: Request) -> dict:
    """Forget one of the student's own screenshots — the composer's Remove.

    Without this the Remove was local only: the thumbnail left the composer
    and the row and its object stayed, which the orphan sweep would eventually
    take but only `tutor_screenshots.UNUSED_GRACE_HOURS` later. A student who
    removes a picture means it now.

    A 404 for anyone else's and for one already gone, the same answer and for
    the same reason as the read's. No model runs, so no budget; the gate's
    rate limit is the bound.
    """
    await _agate(user_id, request)
    await asyncio.to_thread(tutor_screenshots.delete, user_id, image_id)
    return {"ok": True}


async def read_screenshot(user_id: str, image_id: str, request: Request) -> Response:
    """One of the student's own screenshots, as its bytes.

    Served by the backend rather than by a signed bucket URL: the ownership
    check is the point, and a signed URL would outlive it. A 404 for anyone
    else's, and the same 404 for one that does not exist — a student cannot
    learn from this route whether a screenshot id is real.
    """
    await _agate(user_id, request)
    shot = await asyncio.to_thread(tutor_screenshots.one_screenshot, user_id, image_id)
    data = await storage_service.read_tutor_screenshot(shot.storage_path)
    if data is None:
        # The row is the student's, but its object is gone or the bucket is
        # unreachable: that is a 502 (an upstream failure), not a 404, which
        # would say the screenshot never existed.
        raise HTTPException(status_code=502, detail="Couldn't load that screenshot.")
    return Response(
        content=data,
        media_type=shot.media_type,
        headers={"Cache-Control": _CACHE_CONTROL},
    )
