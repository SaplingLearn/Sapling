import asyncio
import logging
import os
import threading
from typing import Any, Callable, NamedTuple, TypeVar

from fastapi import APIRouter, File, HTTPException, Query, Request, UploadFile
from starlette.concurrency import run_in_threadpool

from services.extraction_service import (
    extract_text_from_image_bytes,
    extract_text_from_pdf_native,
    extract_text_from_pdf_ocr,
    ocr_engine_status,
)
from services.extraction_backends.docling_backend import docling_available
from services.extraction_backends.got_ocr_backend import got_ocr_available
from services.extraction_backends.tesseract_backend import tesseract_available, validate_lang
from services.image_safety import ImageTooLarge
from services.auth_guard import get_session_user_id
from services.request_limits import claim_rate_limit, read_within_limit, refund_rate_limit
from services.request_context import current_request_id
from services.upload_validation import PDF, sniff_image, sniff_type

logger = logging.getLogger(__name__)

_T = TypeVar("_T")

router = APIRouter()

# #182: these endpoints run multi-second Docling/tesseract OCR. They were
# unauthenticated, unbounded, and unthrottled — an anonymous caller could drive
# unbounded OCR load/cost. Require a session, cap upload size, and rate-limit.
MAX_OCR_BYTES = 20 * 1024 * 1024  # 20 MB
_OCR_RATE_LIMIT = 10              # requests...
_OCR_RATE_WINDOW = 60             # ...per 60s, per user


class _OcrCaller(NamedTuple):
    """Who is asking, and the rate-limit slot this request was charged: the
    handle that gives the slot back when the request is refused as busy."""

    user_id: str
    slot: Any = None


def _ocr_key(user_id: str) -> str:
    return f"ocr:{user_id}"


def _enforce_ocr_limits(request: Request) -> _OcrCaller:
    """Require an authenticated session (401) and a per-user rate limit (429).
    Returns the authenticated caller."""
    user_id = get_session_user_id(request)
    claim = claim_rate_limit(_ocr_key(user_id), limit=_OCR_RATE_LIMIT, window_sec=_OCR_RATE_WINDOW)
    retry = claim.retry_after
    if retry is not None:
        # main.py's HTTPException handler forwards exc.headers as of #544, so
        # the budget rides in a real Retry-After. It stays in the detail
        # string too — clients that only surface the message keep working.
        raise HTTPException(
            status_code=429,
            detail=f"Too many OCR requests. Retry in {retry}s.",
            headers={"Retry-After": str(retry)},
        )
    return _OcrCaller(user_id, claim.slot)


def _checked_lang(lang: str) -> str:
    """The OCR language, allowlisted to what this Tesseract has installed:
    the value names a traineddata file, so it is never passed on unchecked."""
    try:
        return validate_lang(lang)
    except ValueError:
        raise HTTPException(status_code=400, detail="Unsupported OCR language.") from None


#: Past the pixel ceiling (services/image_safety.py): a decompression bomb, or
#: a page too large to render.
IMAGE_TOO_LARGE_DETAIL = "This file is too large to scan. Try a smaller image or page."


#: What a client reads when OCR is not installed or a run fails. Never the
#: exception text (it names binaries, paths and library internals); that is
#: logged under the request id.
OCR_UNAVAILABLE_DETAIL = "Text scanning isn't available right now. Try again later."
PDF_OCR_FAILED_DETAIL = "We couldn't read text from this PDF. Try a different file."
IMAGE_OCR_FAILED_DETAIL = "We couldn't read text from this image. Try a different file."


def _ocr_unavailable_error(detail: str) -> HTTPException:
    """Log the OCR error server-side and return a generic 503."""
    logger.warning(
        "OCR unavailable [request_id=%s]: %s (install tesseract-ocr to enable OCR features)",
        current_request_id(), detail,
    )
    return HTTPException(status_code=503, detail=OCR_UNAVAILABLE_DETAIL)

#: AUD-P5-08: how many extract parses one process runs at once. A parse runs on
#: a worker thread, and a thread cannot be killed, so a slow file holds its
#: thread until the parse ends. The cap keeps slow files from filling the pool
#: the upload routes share (asyncio's default executor); past it the answer is
#: 503 at once, before any thread is taken.
MAX_CONCURRENT_PARSES = 4
#: How many of those one student may hold. Without it one account could post
#: four slow files and keep both routes at 503 for everyone else, since the
#: parse has no deadline yet. Per process, like the cap above.
MAX_PARSES_PER_USER = 1
PARSE_BUSY_RETRY_SECONDS = 5
PARSE_BUSY_DETAIL = "Text scanning is busy right now. Try again in a few seconds."
PARSE_IN_PROGRESS_DETAIL = "You already have a scan running. Try again when it finishes."

_parse_slots = threading.BoundedSemaphore(MAX_CONCURRENT_PARSES)
_user_parses: dict[str, int] = {}
_user_parses_lock = threading.Lock()


def _take_slot(user_id: str) -> HTTPException | None:
    """Take one of the student's slots and one of the process's, or say why
    not. The student's own cap is checked first, so a student who is already
    scanning is told so (429) and is not counted against the shared cap."""
    with _user_parses_lock:
        if _user_parses.get(user_id, 0) >= MAX_PARSES_PER_USER:
            return HTTPException(
                status_code=429,
                detail=PARSE_IN_PROGRESS_DETAIL,
                headers={"Retry-After": str(PARSE_BUSY_RETRY_SECONDS)},
            )
        if not _parse_slots.acquire(blocking=False):
            return HTTPException(
                status_code=503,
                detail=PARSE_BUSY_DETAIL,
                headers={"Retry-After": str(PARSE_BUSY_RETRY_SECONDS)},
            )
        _user_parses[user_id] = _user_parses.get(user_id, 0) + 1
    return None


def _give_slot_back(user_id: str) -> None:
    with _user_parses_lock:
        left = _user_parses.get(user_id, 0) - 1
        if left > 0:
            _user_parses[user_id] = left
        else:
            _user_parses.pop(user_id, None)
    _parse_slots.release()


async def _parse_off_loop(caller: _OcrCaller, fn: Callable[..., _T], *args: Any, **kwargs: Any) -> _T:
    """Run one blocking parse on a worker thread, inside the concurrency caps.

    The handlers are ``async def``: pypdf and OCR called inline hold the event
    loop, and every other request with it, for the whole parse (AUD-P5-08).

    A request refused as busy parsed nothing, so its rate-limit slot is given
    back: a client that waits and retries as told is not then answered 429 for
    scans that never ran.

    The slot is given back when the THREAD ends, not when the request does: a
    client that disconnects mid-parse leaves the thread running, and that
    thread still counts. A request cancelled before its thread started gives
    the slot back itself, and the thread then does nothing."""
    busy = _take_slot(caller.user_id)
    if busy is not None:
        refund_rate_limit(_ocr_key(caller.user_id), caller.slot)
        raise busy
    lock = threading.Lock()
    state = {"phase": "waiting"}  # waiting -> running | abandoned

    def _run() -> _T:
        with lock:
            if state["phase"] == "abandoned":
                # nobody is waiting for this result, and the slot is already back
                raise RuntimeError("extract parse abandoned before it started")
            state["phase"] = "running"
        try:
            return fn(*args, **kwargs)
        finally:
            _give_slot_back(caller.user_id)

    try:
        return await asyncio.to_thread(_run)
    except BaseException:
        # Cancelled, or the executor refused the work, before the thread
        # started: nothing else will give the slot back. Once the thread is
        # running this is a no-op and the thread's own `finally` releases.
        with lock:
            if state["phase"] == "waiting":
                state["phase"] = "abandoned"
                _give_slot_back(caller.user_id)
        raise


ALLOWED_IMAGE_TYPES = {"image/png", "image/jpeg", "image/jpg", "image/webp"}
ALLOWED_PDF_TYPES = {"application/pdf"}


@router.get("/health")
def extraction_health():
    tess_ok, tess_ver = tesseract_available()
    docling_ok, docling_ver = docling_available()
    return {
        "tesseract_available": tess_ok,
        "tesseract_version": tess_ver,
        # #704: `docling_available` only imports the package, so it reads True
        # for an installed Docling that cannot run (#700). `ocr_engine` is the
        # boot probe's verdict — ok | absent | degraded | skipped | unknown —
        # and is the field to watch. Its `detail` is NOT returned: this route
        # takes no session, and the exception text names binaries, paths and
        # library internals (see OCR_UNAVAILABLE_DETAIL). It is in the logs.
        "docling_available": docling_ok,
        "docling_version": docling_ver,
        "got_ocr_available": got_ocr_available(),
        "active_engine": os.getenv("OCR_ENGINE", "docling").lower(),
        "ocr_engine": ocr_engine_status()["state"],
    }


def _parse_pdf(pdf_bytes: bytes, *, force_ocr: bool, max_pages: int, lang: str):
    """The blocking half of ``extract_pdf``: native text, then the OCR
    fallback. Runs on a worker thread (the request's context is copied, so
    the request id still reaches the log lines)."""
    warnings = []
    text = ""
    page_count = 0
    method = "pdf_text"

    if not force_ocr:
        try:
            text, page_count = extract_text_from_pdf_native(pdf_bytes, max_pages=max_pages)
        except Exception:
            logger.warning("native PDF extraction failed [request_id=%s]",
                           current_request_id(), exc_info=True)
            warnings.append("Native text extraction failed; scanned the pages instead.")

    if force_ocr or len(text) < 50:
        try:
            text, page_count = extract_text_from_pdf_ocr(
                pdf_bytes, max_pages=min(max_pages, 50), lang=lang
            )
            method = "pdf_ocr"
            if not force_ocr and text:
                warnings.append("Native text was short; OCR fallback used")
        except ImageTooLarge:
            raise HTTPException(status_code=413, detail=IMAGE_TOO_LARGE_DETAIL) from None
        except RuntimeError as e:
            raise _ocr_unavailable_error(str(e)) from e
        except Exception as e:
            # Tesseract binary missing raises TesseractNotFoundError (an OSError subclass)
            err = str(e)
            if "tesseract" in err.lower() or "not found" in err.lower():
                raise _ocr_unavailable_error(err) from e
            logger.exception("PDF OCR failed [request_id=%s]", current_request_id())
            raise HTTPException(status_code=500, detail=PDF_OCR_FAILED_DETAIL) from e

    return text, page_count, method, warnings


@router.post("/pdf")
async def extract_pdf(
    request: Request,
    file: UploadFile = File(...),
    force_ocr: bool = Query(False),
    max_pages: int = Query(25, ge=1, le=200),
    lang: str = Query("eng"),
):
    # #182: 401 unauthenticated, 429 rate-limited. Off the loop (#117): the
    # session check can read the account and the limiter can be a DB call.
    caller = await run_in_threadpool(_enforce_ocr_limits, request)
    lang = _checked_lang(lang)
    if file.content_type not in ALLOWED_PDF_TYPES:
        raise HTTPException(status_code=400, detail="Only PDF files are supported")
    pdf_bytes = await read_within_limit(file, MAX_OCR_BYTES)  # 413 if oversize (#182)
    if not pdf_bytes:
        raise HTTPException(status_code=400, detail="Empty file")
    if sniff_type(pdf_bytes) != PDF:  # the bytes, not the declared type
        raise HTTPException(status_code=400, detail="Only PDF files are supported")

    # AUD-P5-08: both parses run off the event loop, as one unit of work.
    text, page_count, method, warnings = await _parse_off_loop(
        caller, _parse_pdf, pdf_bytes, force_ocr=force_ocr, max_pages=max_pages, lang=lang
    )

    return {
        "source_type": "pdf",
        "method": method,
        "text": text,
        "warnings": warnings,
        "metadata": {"filename": file.filename, "pages_processed": page_count},
    }


@router.post("/image")
async def extract_image(
    request: Request,
    file: UploadFile = File(...),
    lang: str = Query("eng"),
):
    # #182: 401 unauthenticated, 429 rate-limited. Off the loop (#117): the
    # session check can read the account and the limiter can be a DB call.
    caller = await run_in_threadpool(_enforce_ocr_limits, request)
    lang = _checked_lang(lang)
    if file.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(status_code=400, detail="Only PNG/JPG/WEBP images are supported")
    image_bytes = await read_within_limit(file, MAX_OCR_BYTES)  # 413 if oversize (#182)
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Empty file")
    if sniff_image(image_bytes) not in ALLOWED_IMAGE_TYPES:  # the bytes, not the declared type
        raise HTTPException(status_code=400, detail="Only PNG/JPG/WEBP images are supported")

    try:
        # AUD-P5-08: OCR runs off the event loop.
        text = await _parse_off_loop(caller, extract_text_from_image_bytes, image_bytes, lang=lang)
        return {
            "source_type": "image",
            "method": "image_ocr",
            "text": text,
            "warnings": [] if text else ["No text found in image"],
            "metadata": {"filename": file.filename},
        }
    except HTTPException:
        raise  # the busy answer from _parse_off_loop
    except ImageTooLarge:
        raise HTTPException(status_code=413, detail=IMAGE_TOO_LARGE_DETAIL) from None
    except RuntimeError as e:
        raise _ocr_unavailable_error(str(e)) from e
    except Exception as e:
        err = str(e)
        if "tesseract" in err.lower() or "not found" in err.lower():
            raise _ocr_unavailable_error(err) from e
        logger.exception("image OCR failed [request_id=%s]", current_request_id())
        raise HTTPException(status_code=500, detail=IMAGE_OCR_FAILED_DETAIL) from e
