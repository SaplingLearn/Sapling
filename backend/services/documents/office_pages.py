"""
backend/services/documents/office_pages.py

A Word, PowerPoint or Excel original as a PDF: the pages the document page
shows, behind ``GET /api/documents/doc/{id}/pages``, and what its preview is
drawn from (thumbnails.py). Who may ask is original_access.py's to say; this
module only knows blobs.

LibreOffice makes it (services/office_pdf.py) the first time the file is
opened or its preview is wanted. It is then kept sealed beside the original
(``originals.pages_key``) and lives and dies with it exactly as the preview
does (``originals.keep_copy``, ``originals.copy_keys``).

A conversion takes seconds and some 200 MB, so there are two lines, one file at
a time in each: one for a file somebody has opened, one for previews, so a
Library full of new files never holds up the one being read. Past
:data:`PREVIEWS_AWAITED_MAX` a request does not wait for its preview (a browser
has few connections to spare): the Library shows the file without one, and it
is made in its turn for the next visit. Past :data:`PREVIEWS_QUEUED_MAX` it is
not queued either.

A file LibreOffice cannot draw is remembered for a while (per process) and
answers None: the page shows its text instead.
"""
from __future__ import annotations

import asyncio
import contextvars
import logging
import threading
import time
from collections import OrderedDict
from concurrent.futures import Future, ThreadPoolExecutor

from services import office_pdf
from services.documents import originals

logger = logging.getLogger(__name__)

MiB = 1024 * 1024
#: Largest original converted. Sealed text, decoded text and plaintext are held
#: together for a moment, ~5x this.
CONVERT_MAX_BYTES = 50 * MiB
PREVIEWS_AWAITED_MAX = 3
PREVIEWS_QUEUED_MAX = 50

REFUSED_TTL_S = 6 * 60 * 60
_REFUSED_MAX = 1024
_refused: OrderedDict[str, float] = OrderedDict()
_lock = threading.Lock()  # _refused and _previews_queued

_opened = ThreadPoolExecutor(max_workers=1, thread_name_prefix="office-pages")
_previews = ThreadPoolExecutor(max_workers=1, thread_name_prefix="office-previews")
_previews_queued = 0


def convertible(blob: dict) -> bool:
    """Whether a ``document_blobs`` row's file is one this server converts."""
    size = blob.get("byte_size")
    return (blob.get("mime_type") in office_pdf.TYPES
            and isinstance(size, int) and 0 < size <= CONVERT_MAX_BYTES
            and office_pdf.available())


def _was_refused(sha256: str) -> bool:
    with _lock:
        until = _refused.get(sha256)
        if until is not None and until <= time.monotonic():
            del _refused[sha256]
            until = None
        return until is not None


def _remember_refused(sha256: str) -> None:
    with _lock:
        _refused[sha256] = time.monotonic() + REFUSED_TTL_S
        _refused.move_to_end(sha256)
        while len(_refused) > _REFUSED_MAX:
            _refused.popitem(last=False)


def _stored(sha256: str, scopes: list[str]) -> bytes | None:
    for scope in scopes:
        found = originals.open_sealed(originals.pages_key(scope, sha256))
        if found is not None:
            return found
    return None


def _make(sha256: str, mime_type: str, scopes: list[str]) -> bytes | None:
    originals.retry_preview_deletes()
    if _was_refused(sha256):
        return None
    ready = _stored(sha256, scopes)
    if ready is not None:
        return ready  # the one queued before this made it
    for scope in scopes:
        data = originals.open_sealed(originals.object_key(scope, sha256))
        if data is None:
            continue
        try:
            pdf = office_pdf.convert(data, mime_type)
        except office_pdf.Unconvertible as exc:
            logger.info("office pages: a file could not be drawn (%s)", exc)
            _remember_refused(sha256)
            return None
        except office_pdf.ConverterUnavailable:
            return None
        key = originals.pages_key(scope, sha256)
        return pdf if originals.keep_copy(key, scope, sha256, pdf) else None
    return None


def _submit(line: ThreadPoolExecutor, *args) -> Future[bytes | None]:
    context = contextvars.copy_context()
    return line.submit(lambda: context.run(_make, *args))


def _preview_done(future: Future[bytes | None]) -> None:
    global _previews_queued
    with _lock:
        _previews_queued -= 1
    if not future.cancelled() and (exc := future.exception()) is not None:
        logger.warning("office pages: a preview was not made (%s)", type(exc).__name__)


async def load(sha256: str, mime_type: str, scopes: list[str], *, opened: bool) -> bytes | None:
    """The PDF of the file held under ``sha256`` in ``scopes`` (the ones to
    try, best first), made now if it never was. ``opened``: somebody is waiting
    to read it, not to see its preview. None when it cannot be drawn, its
    original is gone, or it is a preview with too many before it. Raises on a database or
    store failure."""
    global _previews_queued
    if _was_refused(sha256):
        return None
    ready = await asyncio.to_thread(_stored, sha256, scopes)
    if ready is not None:
        return ready
    if opened:
        return await asyncio.wrap_future(_submit(_opened, sha256, mime_type, scopes))
    with _lock:
        before = _previews_queued
        if before >= PREVIEWS_QUEUED_MAX:
            return None
        _previews_queued += 1
    preview = _submit(_previews, sha256, mime_type, scopes)
    preview.add_done_callback(_preview_done)
    return None if before >= PREVIEWS_AWAITED_MAX else await asyncio.wrap_future(preview)
