"""OCR and text extraction router.

Public API kept stable for every existing caller. Engine selection happens via
the OCR_ENGINE env var ("docling" default, "auto" for Docling+GOT-OCR fallback,
"tesseract" for legacy behavior).

Pages that yield no usable text (scans, photographed handwriting) are flagged by
the Docling backend as `fallback_pages`. Two optional per-page rescuers consume
that signal: GOT-OCR (OCR_ENGINE=auto + GOT_OCR_ENABLED) and Gemini vision
(GEMINI_VISION_OCR_ENABLED). Both are off by default.

Neither rescuer applies to *every* engine: `fallback_pages` is produced only by
the Docling backend, so an OCR_ENGINE=tesseract run — and any run where Docling
raised and tesseract took over — has no per-page signal to rescue. The real
scope is "docling or auto, and Docling succeeded". When both rescuers are
enabled they run in sequence, GOT-OCR first (local, free), then vision over the
pages GOT-OCR could not fill.
"""
import contextvars
import hashlib
import importlib.util
import io
import logging
import os
from typing import Callable, Tuple


from services import cache
from services.image_safety import ImageTooLarge
from services.pdf_safety import check_pdf_streams
from services.pdf_text import extract_pdf_text
from services.pdf_sandbox import PdfUnreadable, SandboxedPdf
from services.extraction_backends import tesseract_backend
from services.extraction_backends.docling_backend import (
    DoclingProbeTimeout,
    DoclingUnavailableError,
    converter_retry_in,
    docling_available,
    extract_pdf_with_docling,
    probe_docling_in_child,
    reset_converter_cache,
)
from services.extraction_backends.got_ocr_backend import (
    GotOcrUnavailableError,
    extract_page_with_got_ocr,
    got_ocr_cache_identity,
)
from services.extraction_backends.gemini_vision_backend import (
    GeminiVisionUnavailableError,
    extract_page_with_gemini_vision,
    vision_model_name,
)

logger = logging.getLogger(__name__)

# "Docling isn't installed" is the normal state of local dev and CI, so it is
# reported once per process; a Docling that is installed but FAILS is reported
# every time, with its traceback (#700: a broken image downgraded every upload
# to Tesseract, which drops table rows, with no log line at all).
_DOCLING_UNAVAILABLE_WARNED = False

# Set whenever an installed Docling failed and Tesseract took over, or a
# GOT-OCR / vision page rescue raised, so extract_text_from_file can skip
# caching the degraded text (it would outlive the fix by the cache TTL).
_DOCLING_FELL_BACK: contextvars.ContextVar[bool] = contextvars.ContextVar(
    "docling_fell_back", default=False
)


def _docling_package_installed() -> bool:
    """True when the docling package itself is present. docling_backend wraps
    ANY ImportError as DoclingUnavailableError, so a missing transitive
    library in an installed Docling looks like "not installed" there."""
    try:
        return importlib.util.find_spec("docling") is not None
    except (ImportError, ValueError):
        return False


def reset_docling_fallback_state() -> None:
    """Test hook (tests/conftest.py): forget the once-per-process warning, the
    #704 boot-probe verdict, and the cached converter (and cached converter
    FAILURE) behind it, so which test ran first cannot decide what a later one
    sees."""
    global _DOCLING_UNAVAILABLE_WARNED, _OCR_PROBE
    _DOCLING_UNAVAILABLE_WARNED = False
    _OCR_PROBE = None
    reset_converter_cache()


def _warn_docling_fallback(err: Exception, where: str) -> None:
    global _DOCLING_UNAVAILABLE_WARNED
    if isinstance(err, DoclingUnavailableError) and not _docling_package_installed():
        # Not a degradation: with no Docling, tesseract text is the only result
        # there is, so it stays cacheable.
        if _DOCLING_UNAVAILABLE_WARNED:
            return
        _DOCLING_UNAVAILABLE_WARNED = True
        logger.warning(
            "Docling not installed (%s); %s falls back to tesseract "
            "(logged once per process)", err, where,
        )
        return
    _DOCLING_FELL_BACK.set(True)
    logger.warning(
        "Docling failed (%s: %s); %s falls back to tesseract, which loses "
        "tables and layout", type(err).__name__, err, where, exc_info=err,
    )


def _clean_text(value: str) -> str:
    return "\n".join(line.rstrip() for line in value.splitlines()).strip()


def _engine() -> str:
    return os.getenv("OCR_ENGINE", "docling").lower()


# ── Boot / health probe (#704) ───────────────────────────────────────────────
#
# Before this, whether OCR actually worked was discovered by the first unlucky
# upload: `docling_available()` only imports the package, so #700's broken
# image passed startup and every health check and showed up solely as WARNING
# lines in upload logs, which nothing alerts on.
#
# The probe runs once, in the lifespan (main.py, after
# `encryption_canary.verify_encryption_key` — the existing precedent for a
# boot check), and its verdict is what `/api/health` and `/api/extract/health`
# report. It NEVER raises: unlike the encryption canary, a missing OCR stack is
# a legitimate state, not a misconfiguration. The `api` image deliberately has
# no Docling at all (Dockerfile; tests/test_api_image_imports.py), so "absent"
# is reported, not refused.

#: The engine can serve Docling-quality text.
OCR_OK = "ok"
#: No OCR stack in this image. Normal for `api`, local dev and CI.
OCR_ABSENT = "absent"
#: Installed but unusable — the #700 case. The engine falls back to Tesseract,
#: which loses tables and layout, so this is the state worth alerting on.
OCR_DEGRADED = "degraded"
#: Not probed on purpose: OCR_ENGINE=tesseract, under pytest, or the probe's
#: own kill switch.
OCR_SKIPPED = "skipped"
#: No verdict: no probe has run in this process yet, or it timed out.
OCR_UNKNOWN = "unknown"

#: The last probe's verdict, or None before one has run. Set once at boot and
#: read by the health routes, so a request never pays for a model init.
_OCR_PROBE: dict | None = None


def _boot_probe_enabled() -> bool:
    """`OCR_BOOT_PROBE=false` skips the probe's expensive half.

    The probe loads Docling's PDF pipeline in a child process, which on a cold
    worker can mean a model download; boot waits for it, up to
    `docling_backend.PROBE_TIMEOUT_S`. The server itself loads the pipeline
    only when a document needs OCR. An operator who would rather not have boot
    block on that turns it off and reads `unknown` on health instead."""
    return os.getenv("OCR_BOOT_PROBE", "true").strip().lower() != "false"


def ocr_engine_status() -> dict:
    """What the last probe found, for the health routes.

    ``state`` is one of the OCR_* constants above; ``unknown`` means no probe
    has run in this process, or it timed out (not that anything is wrong). A
    copy, so a caller cannot edit the snapshot."""
    if _OCR_PROBE is None:
        return {
            "engine": _engine(),
            "state": OCR_UNKNOWN,
            "docling_version": None,
            "detail": None,
        }
    return dict(_OCR_PROBE)


def probe_ocr_engine() -> dict:
    """Decide, once, whether this process's OCR engine can actually run.

    Never raises: every outcome is a state in the returned snapshot, which is
    also stored for `ocr_engine_status`."""
    global _OCR_PROBE
    engine = _engine()
    _, version = docling_available()
    state, detail = OCR_SKIPPED, None

    if engine == "tesseract":
        detail = "OCR_ENGINE=tesseract; Docling not used"
        logger.info("OCR engine probe: %s (%s)", state, detail)
    elif not _docling_package_installed():
        state = OCR_ABSENT
        detail = "docling is not installed in this image"
        # Not a warning: the api image is supposed to look like this.
        logger.info(
            "OCR engine probe: %s (%s); extraction falls back to tesseract",
            state, detail,
        )
    elif not _boot_probe_enabled():
        state, detail = OCR_UNKNOWN, "OCR_BOOT_PROBE=false"
        logger.info("OCR engine probe skipped (%s)", detail)
    else:
        try:
            probe_docling_in_child()
        except DoclingProbeTimeout as e:
            # Not `degraded`: nothing was found broken. An upload still tries
            # Docling, and falls back on its own if that fails.
            state, detail = OCR_UNKNOWN, f"probe timed out: {e}"
            logger.warning("OCR engine probe: %s (%s)", state, detail)
        except Exception as e:  # noqa: BLE001 — a probe must not fail a boot
            state = OCR_DEGRADED
            detail = f"{type(e).__name__}: {e}"
            logger.error(
                "OCR engine probe: %s — Docling %s is installed but unusable "
                "(%s). Every upload will fall back to tesseract, which loses "
                "tables and layout.",
                state, version or "?", detail, exc_info=e,
            )
        else:
            state = OCR_OK
            logger.info("OCR engine probe: %s (docling %s)", state, version or "?")

    _OCR_PROBE = {
        "engine": engine,
        "state": state,
        "docling_version": version,
        "detail": detail,
    }
    return dict(_OCR_PROBE)


def probe_ocr_engine_at_boot() -> dict:
    """Lifespan hook (#704). Swallows everything: an OCR probe must never be
    the reason a process refuses to serve.

    Skipped under pytest, the same way `account_purge_sweeper.sweeper_enabled`
    says it: the probe loads real Docling models, and a lifespan must not do
    that in the unit lane. It deliberately does NOT also gate on
    `model_mode() == "real"`, as the sweepers do. Those gates exist because a
    background loop writing to the database has no business running in a
    function-mode lane; this is a read-only one-shot, and the local and E2E
    stacks run function mode over REAL OCR (the extraction path sits below the
    agent seam), so gating on the mode would blind exactly the lane a developer
    debugs a broken Docling in."""
    import sys

    if "pytest" in sys.modules:
        return ocr_engine_status()
    try:
        return probe_ocr_engine()
    except Exception:  # noqa: BLE001 — defence in depth; probe_ocr_engine catches
        logger.warning("OCR engine probe raised; continuing", exc_info=True)
        return ocr_engine_status()


def _got_ocr_enabled() -> bool:
    return os.getenv("GOT_OCR_ENABLED", "false").lower() == "true"


def _gemini_vision_enabled() -> bool:
    return os.getenv("GEMINI_VISION_OCR_ENABLED", "false").lower() == "true"


# Per-document ceiling on metered vision transcriptions. One flagged page is one
# LLM call, and nothing upstream bounds how many pages a single document can
# flag: `routes/extract.py` allows up to `min(max_pages, 50)` and the upload path
# in `routes/documents.py` defaults to 20 with no rate limit at all. The #182
# rate limit (10 requests / 60s on /api/extract/*) was sized when a request meant
# one bounded LOCAL OCR run, so it is not a cost control for this. 10 keeps the
# worst case at 10 metered calls per document — enough to carry a typical
# handwritten problem set into the classify prompt, low enough that a mass upload
# cannot quietly run up a bill. Operators who want a whole 20-page scan
# transcribed raise it deliberately.
_DEFAULT_VISION_MAX_PAGES = 10


def _gemini_vision_max_pages() -> int:
    raw = os.getenv("GEMINI_VISION_OCR_MAX_PAGES", "").strip()
    if not raw:
        return _DEFAULT_VISION_MAX_PAGES
    try:
        return max(0, int(raw))
    except ValueError:
        logger.warning(
            "GEMINI_VISION_OCR_MAX_PAGES=%r is not an integer; using %d",
            raw,
            _DEFAULT_VISION_MAX_PAGES,
        )
        return _DEFAULT_VISION_MAX_PAGES


def _capped_vision_pages(pages: list) -> list:
    """Trim the vision worklist to the per-document cap, saying so out loud.

    A silent cap reads downstream as "we OCR'd the whole document" when we did
    not, so the pages left behind are named in the log.
    """
    cap = _gemini_vision_max_pages()
    pages = list(pages)
    if len(pages) <= cap:
        return pages
    logger.warning(
        "Gemini vision OCR capped at %d of %d page(s) needing transcription; "
        "%d page(s) left as Docling extracted them "
        "(raise GEMINI_VISION_OCR_MAX_PAGES to transcribe more)",
        cap,
        len(pages),
        len(pages) - cap,
    )
    return pages[:cap]


def extract_text_from_image_bytes(image_bytes: bytes, lang: str = "eng") -> str:
    engine = _engine()
    if engine == "tesseract":
        return tesseract_backend.extract_text_from_image_bytes_impl(image_bytes, lang=lang)

    try:
        pdf_bytes = _image_to_pdf_bytes(image_bytes)
    except ImageTooLarge:
        raise
    except Exception:
        # PIL could not read the image: not a Docling failure, so no alarm.
        logger.debug("image not convertible for Docling; using tesseract", exc_info=True)
        return tesseract_backend.extract_text_from_image_bytes_impl(image_bytes, lang=lang)
    try:
        text, _, _ = extract_pdf_with_docling(pdf_bytes, max_pages=1)
        if text.strip():
            return text
    except Exception as e:
        _warn_docling_fallback(e, "image OCR")

    return tesseract_backend.extract_text_from_image_bytes_impl(image_bytes, lang=lang)


def _image_to_pdf_bytes(image_bytes: bytes) -> bytes:
    from services.image_safety import open_image

    img = open_image(image_bytes).convert("RGB")
    buf = io.BytesIO()
    img.save(buf, format="PDF")
    return buf.getvalue()


def extract_text_from_pdf_native(pdf_bytes: bytes, max_pages: int = 50) -> Tuple[str, int]:
    """The PDF's own text layer. AUD-P5-09: the stream pre-flight runs FIRST
    (it used to run only before OCR, after pypdf had walked everything), then
    ``services/pdf_text`` bounds pypdf's walk: a size cap on the decoded page
    content, and a child process with a deadline for anything past a small
    form-free document. Every caller (the extract route, the inline upload,
    the job worker) comes through here. ImageTooLarge past a bound."""
    check_pdf_streams(pdf_bytes)
    text, page_count = extract_pdf_text(pdf_bytes, max_pages=max_pages)
    return _clean_text(text), page_count


def extract_text_from_pdf_ocr(
    pdf_bytes: bytes, max_pages: int = 20, lang: str = "eng"
) -> Tuple[str, int]:
    engine = _engine()
    # P6-U2: refuse a decompression bomb before anything parses the streams
    # (ImageTooLarge, the routes' "too large to scan").
    check_pdf_streams(pdf_bytes)

    if engine == "tesseract":
        return tesseract_backend.extract_text_from_pdf_ocr_impl(pdf_bytes, max_pages=max_pages, lang=lang)

    _probe_before_docling(pdf_bytes, max_pages)
    try:
        markdown, page_count, metadata = extract_pdf_with_docling(pdf_bytes, max_pages=max_pages)
    except Exception as e:
        _warn_docling_fallback(e, "PDF OCR")
        state = "unavailable" if isinstance(e, DoclingUnavailableError) else "failed"
        try:
            return tesseract_backend.extract_text_from_pdf_ocr_impl(pdf_bytes, max_pages=max_pages, lang=lang)
        except ImageTooLarge:
            raise
        except Exception as tess_err:
            raise RuntimeError(f"Docling {state} ({e}) and tesseract fallback failed ({tess_err})") from e

    per_page = list(metadata.get("per_page_markdown") or [])
    flagged = list(metadata.get("fallback_pages") or [])
    if flagged and per_page:
        rescued: set = set()
        rewritten = False

        # GOT-OCR keeps its original gate so existing deployments are unchanged.
        if engine == "auto" and _got_ocr_enabled():
            result = _apply_got_ocr_fallback(pdf_bytes, per_page, flagged)
            if result is not None:
                per_page, rescued = result
                rewritten = True

        # Gemini vision is deliberately NOT gated on engine == "auto". That gate
        # was why the signal was useless in practice: the default engine is
        # "docling", so flagged pages were detected and then silently dropped.
        #
        # It runs AFTER GOT-OCR rather than instead of it. As an `elif`, enabling
        # both meant vision never ran at all — including on the pages GOT-OCR
        # failed to fill, which recreates the exact "signal computed then
        # dropped" bug this code exists to fix. GOT-OCR goes first because it is
        # local and free; vision only sees what it left unrescued, so nothing is
        # transcribed (or paid for) twice.
        if _gemini_vision_enabled():
            pending = [idx for idx in flagged if idx not in rescued]
            result = _apply_gemini_vision_fallback(pdf_bytes, per_page, pending)
            if result is not None:
                per_page, _ = result
                rewritten = True

        if rewritten:
            markdown = _join_pages(per_page)

    return markdown, page_count


#: Scale of the docling probe: small, since only surviving the page matters.
_PROBE_SCALE = 0.25


def _probe_before_docling(pdf_bytes: bytes, max_pages: int) -> None:
    """P6-U2: Docling renders and parses pages with pdfium (and its own
    parser) IN this process, where an allocation failure aborts it. Before it
    runs, the pages it will read are loaded and rendered in the capped
    sandbox; one that ends the sandbox raises ImageTooLarge here instead.
    Skipped when Docling is not installed (Tesseract renders sandboxed
    anyway), and likewise while its converter is in #704's failure backoff:
    this guards a Docling run that is about to be refused without one, and
    rendering every page twice to find that out is exactly the per-upload cost
    #704 is about. A file pdfium cannot open is left for Docling to report."""
    if not _docling_package_installed() or converter_retry_in() > 0:
        return
    try:
        with SandboxedPdf(pdf_bytes) as pdf:
            for i in range(min(len(pdf), max_pages)):
                try:
                    pdf.render(i, scale=_PROBE_SCALE)
                except PdfUnreadable:
                    continue
    except PdfUnreadable:
        return


def _budget_error_in(exc: BaseException):
    from services.llm_budget import budget_error_in  # lazy: keeps this module light

    return budget_error_in(exc)


def _join_pages(per_page: list) -> str:
    return "\n\n".join(md for md in per_page if md).strip()


def _rescue_flagged_pages(
    pdf_bytes: bytes,
    per_page: list,
    pages: list,
    transcribe: Callable[[bytes], str],
    unavailable_error: type,
) -> tuple | None:
    """Re-transcribe `pages` with `transcribe`, leaving every other page alone.

    Shared by both rescuers so they can run in sequence over one per-page list.
    The second stage has to know which pages the first one actually filled, and
    a joined-markdown return value cannot express that — hence the explicit
    (per-page markdown, indices replaced) pair. Returns None when the rescuer
    could not run at all (no pypdfium2, unreadable PDF), in which case the caller
    keeps the markdown it already had.

    A per-page error keeps whatever Docling produced for that page (better a
    partial document than none), while an unavailability error aborts the loop,
    since misconfiguration will not fix itself on page 2 and a long scan would
    otherwise burn a failed call per page.
    """
    try:
        pdf = SandboxedPdf(pdf_bytes)  # P6-U2: pdfium renders in a capped child
    except Exception:
        return None

    with pdf:
        return _rescue_pages(pdf, per_page, pages, transcribe, unavailable_error)


def _rescue_pages(pdf: SandboxedPdf, per_page: list, pages: list,
                  transcribe: Callable[[bytes], str], unavailable_error: type) -> tuple:
    per_page = list(per_page)
    rescued: set = set()
    for idx in pages:
        if idx >= len(pdf) or idx >= len(per_page):
            continue
        try:
            pil = pdf.render(idx, scale=2)
            buf = io.BytesIO()
            pil.save(buf, format="PNG")
            text = transcribe(buf.getvalue())
            if text:
                per_page[idx] = text
                rescued.add(idx)
        except unavailable_error:
            break
        except Exception as exc:
            # #119: the per-user LLM budget refusing a page is not a page
            # outcome — every later page would be refused too, and it must
            # reach the upload as its 429 / terminal event. Propagating also
            # keeps the partial document out of the shared OCR cache
            # (extract_text_from_file writes it only after a clean return).
            if _budget_error_in(exc) is not None:
                raise
            # A page whose rescue RAISED (quota, network) is a degraded
            # result too: never cache it under the content key.
            _DOCLING_FELL_BACK.set(True)
            continue

    return per_page, rescued


def _apply_got_ocr_fallback(pdf_bytes: bytes, per_page: list, pages: list) -> tuple | None:
    """GOT-OCR stage: local OCR over the pages Docling flagged.

    Behavior is unchanged from when this owned its own loop — same gate, same
    pages, same per-page/unavailable error handling. Only the return shape moved,
    from a joined document to (per-page markdown, indices replaced), so the
    vision stage can run after it on the pages it did not fill.
    """
    return _rescue_flagged_pages(
        pdf_bytes,
        per_page,
        pages,
        lambda image: extract_page_with_got_ocr(image, ocr_type="format"),
        GotOcrUnavailableError,
    )


def _apply_gemini_vision_fallback(
    pdf_bytes: bytes, per_page: list, pages: list
) -> tuple | None:
    """Vision stage: re-transcribe still-empty pages, leaving others untouched.

    Capped at GEMINI_VISION_OCR_MAX_PAGES pages per document — every page here
    is a metered LLM call, and how many there are is decided by the uploaded
    file, not by anything this process controls.
    """
    pages = _capped_vision_pages(pages)
    if not pages:
        return None
    return _rescue_flagged_pages(
        pdf_bytes,
        per_page,
        pages,
        lambda image: extract_page_with_gemini_vision(image),
        GeminiVisionUnavailableError,
    )


def extract_text_from_docx(file_bytes: bytes) -> str:
    return tesseract_backend.extract_text_from_docx_impl(file_bytes)


def extract_text_from_pptx(file_bytes: bytes) -> str:
    return tesseract_backend.extract_text_from_pptx_impl(file_bytes)


def extract_text_from_xlsx(file_bytes: bytes) -> str:
    return tesseract_backend.extract_text_from_xlsx_impl(file_bytes)


# Cached extractions can live a long time: the same file bytes produce the same
# text for a given engine config.
#
# Caveat now that Gemini vision can transcribe pages: that step is NOT
# deterministic, so two runs over the same scan can differ slightly. A cache hit
# is what keeps them stable — but `services/cache.py` is off by default and
# degrades to a clean miss, so stability must not be *depended* on.
#
# Today that instability is invisible downstream: `rag_service` derives chunk ids
# from f"{doc_id}::{i}::{chunk_text}" with a fresh uuid4 doc_id per upload, so
# two uploads of the same scan never dedup no matter how identically they
# transcribe. It starts to matter under PR #352, which re-keys chunk ids on
# f"{course_code}::{chunk_text}" — from then on, two students uploading the same
# scanned handout collapse into one embedding only if the transcriptions match.
# Persisting OCR output content-addressed, rather than merely caching it, is the
# real fix and is not attempted here.
_OCR_CACHE_TTL = 30 * 24 * 3600  # 30 days


def _ocr_cache_key(file_bytes: bytes) -> str:
    """Content-addressed cache key for an extraction.

    Carries the engine and both rescuer flags, so flipping a rescuer on cannot
    return text produced while it was off — otherwise enabling vision OCR would
    keep serving the empty string cached from before it existed. With vision on
    it also carries the vision model and the per-document page cap, both of which
    change the transcription.

    The native GOT adapter and checkpoint/revision are included only when the
    GOT stage can run. This also invalidates legacy GOT transcriptions after
    migration. Local weights must live in immutable directories; change their
    path/revision and restart when replacing them. Unused knobs do not
    invalidate configurations that cannot use those stages.
    """
    key = (
        f"ocr:{hashlib.sha256(file_bytes).hexdigest()}"
        f":{_engine()}:{_got_ocr_enabled()}:{_gemini_vision_enabled()}"
    )
    if _gemini_vision_enabled():
        key += f":{vision_model_name()}:{_gemini_vision_max_pages()}"
    if _engine() == "auto" and _got_ocr_enabled():
        key += f":got:{got_ocr_cache_identity()}"
    return key


def extract_text_from_file(file_bytes: bytes, filename: str, content_type: str) -> str:
    """Extract raw text from a PDF, DOCX, PPTX, XLSX, plain-text, or image file.

    Content-addressed cache (#97): re-extracting the same bytes (re-uploads,
    retries, resubmissions) is a Redis hit instead of a full OCR run. Keyed on
    sha256(file_bytes) + the engine config, so a different engine or a changed
    file misses. No-op (and no hashing cost) when Redis isn't configured."""
    if not cache.enabled():
        return _extract_text_from_file_uncached(file_bytes, filename, content_type)
    key = _ocr_cache_key(file_bytes)
    hit = cache.get_str(key)
    if hit is not None:
        return hit
    token = _DOCLING_FELL_BACK.set(False)
    try:
        text = _extract_text_from_file_uncached(file_bytes, filename, content_type)
        fell_back = _DOCLING_FELL_BACK.get()
    finally:
        _DOCLING_FELL_BACK.reset(token)
    # A Tesseract fallback is a degraded result under the Docling key; caching
    # it would keep serving table-less text for the TTL after Docling is fixed.
    if not fell_back:
        cache.set_str(key, text, ttl_seconds=_OCR_CACHE_TTL)
    return text


def _extract_text_from_file_uncached(file_bytes: bytes, filename: str, content_type: str) -> str:
    """Extract raw text from a PDF, DOCX, PPTX, XLSX, plain-text, or image file."""
    lower = filename.lower()
    if content_type == "text/plain" or lower.endswith(".txt"):
        return _clean_text(file_bytes.decode("utf-8", errors="replace"))
    if content_type == "application/pdf" or lower.endswith(".pdf"):
        try:
            text, _ = extract_text_from_pdf_native(file_bytes)
            if len(text) >= 50:
                return text
        except ImageTooLarge:
            raise  # AUD-P5-09: past a bound; scanning the same pages costs as much
        except Exception:
            pass
        text, _ = extract_text_from_pdf_ocr(file_bytes)
        return text
    if lower.endswith(".docx") or content_type in (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ):
        return extract_text_from_docx(file_bytes)
    if lower.endswith(".pptx") or content_type in (
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ):
        return extract_text_from_pptx(file_bytes)
    if lower.endswith(".xlsx") or content_type in (
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ):
        return extract_text_from_xlsx(file_bytes)
    else:
        return extract_text_from_image_bytes(file_bytes)
