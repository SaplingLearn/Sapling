"""
backend/services/documents/thumbnails.py

An original's first page as a small WebP: the Library's real preview, behind
``GET /api/documents/doc/{id}/thumbnail`` (who may ask is
original_access.py's to say; this module only knows blobs).

Rendered on the first request, never while listing, then kept sealed in the
object store beside its original (``originals.thumbnail_key``), so there is
nothing to migrate or backfill and each file is drawn once.

An Office file is drawn from its pages (office_pages.py), made first when it has
none yet.

Memory. Only a PDF within :data:`PREVIEW_MAX_BYTES` is drawn, by pdfium in
the capped child process (services/pdf_sandbox.py) with a much lower ceiling
than a scan gets (measured: a 10 MB 300 dpi page needs ~80 MB there), and one
at a time per process. The one render thread is this module's own: waiting
renders queue there and hold no file, instead of taking the threads every
other request's database calls run on. A render re-reads the store first, so
two requests for one new preview cost one render.

A PDF that cannot be drawn is remembered (:data:`_undrawable`, bounded, per
process) and answers None without another try for :data:`UNDRAWABLE_TTL_S`.

A preview never outlives its original: it is stored, and only then is the
original's row looked for. The row gone means a takedown or the GC won, and
the preview is removed again; the row still there means their own preview
delete, which comes after the row's, has yet to run. A delete the store
refuses is tried again (``originals.delete_preview``), and a takedown run again
deletes the previews of its hash in every school, whether a row is left or not.
"""
from __future__ import annotations

import asyncio
import contextvars
import io
import logging
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

from services.documents import office_pages, originals
from services.http_cache import make_etag
from services.image_safety import ImageTooLarge
from services.pdf_sandbox import MiB, PdfUnreadable, SandboxedPdf
from services.upload_validation import PDF

logger = logging.getLogger(__name__)

MEDIA_TYPE = "image/webp"
#: Private like the original, but reusable for a day: the bytes behind a
#: document's hash never change.
CACHE_CONTROL = "private, max-age=86400"
#: Largest original drawn. Sealed text, decoded text and plaintext are held
#: together for a moment, ~5x this.
PREVIEW_MAX_BYTES = 25 * MiB
#: The page is fitted into this box, never enlarged. The height only bounds a
#: freakishly long page.
_BOX = (480, 1600)
_WEBP_QUALITY = 80
#: Part of the ETag: raise it when the drawing changes.
_VERSION = 1

_MEMORY_LIMIT_BYTES = 384 * MiB
_TIMEOUT_S = 15.0

UNDRAWABLE_TTL_S = 6 * 60 * 60
_UNDRAWABLE_MAX = 1024
_undrawable: OrderedDict[str, float] = OrderedDict()
_undrawable_lock = threading.Lock()

_renderer = ThreadPoolExecutor(max_workers=1, thread_name_prefix="thumbnail")


def previewable(blob: dict) -> bool:
    """Whether a ``document_blobs`` row's file is one this module draws."""
    if office_pages.convertible(blob):
        return True
    size = blob.get("byte_size")
    return (blob.get("mime_type") == PDF
            and isinstance(size, int) and 0 < size <= PREVIEW_MAX_BYTES)


def etag(sha256: str) -> str:
    return make_etag("thumbnail", _VERSION, sha256)


def _known_undrawable(sha256: str) -> bool:
    with _undrawable_lock:
        until = _undrawable.get(sha256)
        if until is not None and until <= time.monotonic():
            del _undrawable[sha256]
            until = None
        return until is not None


def _remember_undrawable(sha256: str) -> None:
    with _undrawable_lock:
        _undrawable[sha256] = time.monotonic() + UNDRAWABLE_TTL_S
        _undrawable.move_to_end(sha256)
        while len(_undrawable) > _UNDRAWABLE_MAX:
            _undrawable.popitem(last=False)


def _stored(sha256: str, scopes: list[str]) -> bytes | None:
    for scope in scopes:
        found = originals.open_sealed(originals.thumbnail_key(scope, sha256))
        if found is not None:
            return found
    return None


def _draw(pdf_bytes: bytes) -> bytes:
    """Page one as WebP. Raises ImageTooLarge / PdfUnreadable / IndexError
    (no pages) for a PDF that cannot be drawn."""
    with SandboxedPdf(pdf_bytes, memory_limit=_MEMORY_LIMIT_BYTES,
                      open_timeout=_TIMEOUT_S, page_timeout=_TIMEOUT_S) as pdf:
        image = pdf.render(0, scale=1)
    image = image.convert("RGB")
    image.thumbnail(_BOX, Image.Resampling.LANCZOS)
    out = io.BytesIO()
    image.save(out, "WEBP", quality=_WEBP_QUALITY)
    return out.getvalue()


def _store(sha256: str, scope: str, webp: bytes) -> bool:
    """Keep the preview while its original is held; False (and nothing left
    behind) when the original went away meanwhile. See the module docstring."""
    return originals.keep_copy(originals.thumbnail_key(scope, sha256), scope, sha256, webp)


def _pdf_of(sha256: str, scope: str, pages: bytes | None) -> bytes | None:
    """The PDF to draw: the original, or the ``pages`` made from it."""
    return pages or originals.open_sealed(originals.object_key(scope, sha256))


def _render(sha256: str, scopes: list[str], pages: bytes | None = None) -> bytes | None:
    originals.retry_preview_deletes()
    if _known_undrawable(sha256):
        return None
    ready = _stored(sha256, scopes)
    if ready is not None:
        return ready  # the render queued before this one made it
    for scope in scopes:
        data = _pdf_of(sha256, scope, pages)
        if data is None:
            continue
        try:
            webp = _draw(data)
        except (ImageTooLarge, PdfUnreadable, IndexError) as exc:
            logger.info("document thumbnails: a PDF could not be drawn (%s)", type(exc).__name__)
            _remember_undrawable(sha256)
            return None
        return webp if _store(sha256, scope, webp) else None
    return None


async def load(sha256: str, mime_type: str, scopes: list[str]) -> bytes | None:
    """The preview of the file held under ``sha256`` in ``scopes`` (the ones
    to try, best first), drawn now if it never was. None when it cannot be
    drawn (or not yet: office_pages.load) or its original is gone. Raises on a database or store failure."""
    if _known_undrawable(sha256):
        return None
    ready = await asyncio.to_thread(_stored, sha256, scopes)
    if ready is not None:
        return ready
    pages = None
    if mime_type != PDF:
        pages = await office_pages.load(sha256, mime_type, scopes, opened_by=None)
        if pages is None:
            return None
        if len(pages) > PREVIEW_MAX_BYTES:
            _remember_undrawable(sha256)
            return None
    context = contextvars.copy_context()
    return await asyncio.get_running_loop().run_in_executor(
        _renderer, lambda: context.run(_render, sha256, scopes, pages))
