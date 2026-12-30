import inspect
import io
import logging
import re
import subprocess
import sys
import time
from pathlib import Path
from typing import Tuple

logger = logging.getLogger(__name__)

MATH_WITHOUT_LATEX = re.compile(r"[∫∑∏√∂∇≈≠≤≥±×÷]")
MATH_SCRIPT_PATTERN = re.compile(r"(?<![A-Za-z])[A-Za-z]\^[A-Za-z0-9]|_\{[^}]+\}")
MATH_LATEX_PATTERN = re.compile(r"\\frac|\\int|\\sum|\\sqrt|\\alpha|\\beta|\\theta|\$")

LOW_CHAR_THRESHOLD = 40

_FRONTMATTER_RE = re.compile(r"^---\n.*?\n---\n", re.DOTALL)
_IMAGE_PLACEHOLDER_RE = re.compile(r"<!--\s*image\s*-->\s*")


class DoclingUnavailableError(RuntimeError):
    """Raised when Docling cannot be imported or converter construction fails."""


# Bounds on one conversion (sec2 M5). Docling converts the WHOLE input unless
# told otherwise; `max_pages` used to trim only the output, after every page
# had been laid out, OCR'd and table-parsed.
#: Wall clock for one document (Docling's own `document_timeout`: pages past
#: it are skipped and the result is a partial success, not a hang).
DOCUMENT_TIMEOUT_S = 120.0
#: Largest input Docling accepts: a backstop just above the largest upload
#: (routes/documents.py::MAX_FILE_SIZE, 100 MB), so no route-capped file is
#: ever pushed off Docling by it.
MAX_FILE_BYTES = 110 * 1024 * 1024
#: Pages a document may have at all; past this Docling refuses it outright
#: (and the caller falls back to Tesseract over its first `max_pages`).
MAX_NUM_PAGES = 1000


_CACHED_CONVERTER = None

# #704: a FAILED construction is cached too. A broken (or absent) Docling used
# to be rebuilt on every upload — a whole model init, paid in full, to fail
# again — so one bad image turned every upload into a slow Tesseract fallback.
#
# Invalidation (CLAUDE.md #98 wants one spelled out): time, plus an explicit
# hook. The failure is deliberately NOT a permanent latch. Most of its causes
# are transient from this process's point of view — a model download that timed
# out, a cold HF cache, an allocation failure under load — and a worker that
# latched "Docling is dead" for its whole life would serve table-less Tesseract
# text until a human noticed and restarted it. So this takes the shape
# services/cache.py already uses for the Redis connect (#771): a capped
# exponential backoff, _RETRY_BASE_S doubling to _RETRY_MAX_S, after which one
# upload pays for one more attempt. A genuinely broken image (#700's
# `torchvision::nms`) therefore costs at most one init per 10 minutes per
# worker instead of one per upload, and a worker that would recover does,
# without a deploy. `reset_converter_cache()` clears it outright.
#
# Only CONSTRUCTION is cached. A converter that builds and then fails inside
# `convert()` is not latched here — that would mean refusing real documents on
# the strength of one bad file. The boot/health probe is what makes that case
# visible; see `probe_converter`.
_CONVERTER_ERROR: str | None = None
_CONVERTER_RETRY_AT = 0.0
_CONVERTER_FAILURES = 0
#: First retry a minute after a failed construction, doubling to ten.
_RETRY_BASE_S = 60.0
_RETRY_MAX_S = 600.0


def _build_converter(DocumentConverter):
    """A converter whose PDF pipeline stops at DOCUMENT_TIMEOUT_S. A Docling
    without the option still gets a converter (the page and size bounds in
    :func:`_convert_kwargs` apply either way), with a warning."""
    try:
        from docling.datamodel.base_models import InputFormat
        from docling.datamodel.pipeline_options import PdfPipelineOptions
        from docling.document_converter import PdfFormatOption

        options = PdfPipelineOptions()
        options.document_timeout = DOCUMENT_TIMEOUT_S
        return DocumentConverter(
            format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=options)}
        )
    except (ImportError, AttributeError, TypeError, ValueError) as e:
        logger.warning("Docling document_timeout unavailable (%s); converting without it", e)
        return DocumentConverter()


def _get_converter():
    """The process's DocumentConverter, built once.

    Raises :class:`DoclingUnavailableError` when it cannot be built — as the
    class docstring has always promised, and as of #704 for a construction
    failure too, not only a missing import (they surfaced raw). Callers read
    the type, so the original exception stays in the message and is chained as
    ``__cause__``; extraction_service still tells "no Docling here" from
    "Docling is broken" by whether the package is importable, so wrapping does
    not turn a real breakage into a quiet "not installed".

    While a construction is failing, further calls raise straight out of the
    negative cache until its backoff expires.
    """
    global _CACHED_CONVERTER, _CONVERTER_ERROR, _CONVERTER_RETRY_AT, _CONVERTER_FAILURES
    if _CACHED_CONVERTER is not None:
        return _CACHED_CONVERTER
    if _CONVERTER_ERROR is not None and time.monotonic() < _CONVERTER_RETRY_AT:
        # A fresh exception each time: re-raising one stored instance staples
        # another traceback onto it on every upload.
        raise DoclingUnavailableError(_CONVERTER_ERROR)
    try:
        from docling.document_converter import DocumentConverter
        converter = _build_converter(DocumentConverter)
    except Exception as e:
        _CONVERTER_FAILURES += 1
        backoff = min(_RETRY_BASE_S * 2 ** (_CONVERTER_FAILURES - 1), _RETRY_MAX_S)
        _CONVERTER_RETRY_AT = time.monotonic() + backoff
        what = ("Docling not installed" if isinstance(e, ImportError)
                else "Docling converter construction failed")
        _CONVERTER_ERROR = (
            f"{what} ({type(e).__name__}: {e}); not retried for {backoff:.0f}s"
        )
        raise DoclingUnavailableError(_CONVERTER_ERROR) from e
    _CACHED_CONVERTER = converter
    _CONVERTER_ERROR = None
    _CONVERTER_RETRY_AT = 0.0
    _CONVERTER_FAILURES = 0
    return _CACHED_CONVERTER


def _convert_kwargs(converter, max_pages: int) -> dict:
    """The input bounds this Docling's ``convert`` accepts: only the first
    ``max_pages`` pages (``page_range``), no document over MAX_NUM_PAGES
    pages or MAX_FILE_BYTES bytes. Read off the signature so an older
    Docling still gets every bound it knows."""
    try:
        params = inspect.signature(converter.convert).parameters
    except (TypeError, ValueError):
        return {}
    wanted = {
        "page_range": (1, max(1, int(max_pages))),
        "max_num_pages": MAX_NUM_PAGES,
        "max_file_size": MAX_FILE_BYTES,
    }
    return {k: v for k, v in wanted.items() if k in params}


def reset_converter_cache():
    """For tests: drop the cached converter AND the cached failure (#704)."""
    global _CACHED_CONVERTER, _CONVERTER_ERROR, _CONVERTER_RETRY_AT, _CONVERTER_FAILURES
    _CACHED_CONVERTER = None
    _CONVERTER_ERROR = None
    _CONVERTER_RETRY_AT = 0.0
    _CONVERTER_FAILURES = 0


def converter_retry_in() -> float:
    """Seconds until another construction attempt is allowed; 0.0 when one is
    allowed now. For the probe's reporting and for tests — nothing branches
    on it."""
    if _CONVERTER_ERROR is None:
        return 0.0
    return max(0.0, _CONVERTER_RETRY_AT - time.monotonic())


def probe_converter() -> None:
    """Build the converter and load its PDF pipeline, raising on either (#704).

    `docling_available()` only imports the package, which cannot see #700's
    `torchvision::nms`: that one appears when the layout model loads, which is
    neither the import nor plain construction. So this asks Docling to
    `initialize_pipeline` — the same work the first `convert()` does. A Docling
    without that method gets the torchvision check instead, which is the #700
    tell on its own. The boot runs this in a child process
    (:func:`probe_docling_in_child`): torch and the models stay resident in
    whatever process loads them.

    Raises :class:`DoclingUnavailableError`. A construction failure is
    negative-cached by `_get_converter` as usual; a pipeline failure is not,
    because the converter itself is fine and `convert()` is still worth trying
    per document (it falls back to Tesseract on its own).
    """
    converter = _get_converter()
    initialize = getattr(converter, "initialize_pipeline", None)
    if initialize is None:
        _probe_torchvision_ops()
        return
    try:
        from docling.datamodel.base_models import InputFormat
        initialize(InputFormat.PDF)
    except Exception as e:
        raise DoclingUnavailableError(
            f"Docling PDF pipeline failed to load ({type(e).__name__}: {e})"
        ) from e


#: Wall clock for the child probe. Under Railway's 120 s health-check window
#: (railway.json `healthcheckTimeout`), so a slow model download costs the
#: verdict, not the deploy.
PROBE_TIMEOUT_S = 90.0
_BACKEND_DIR = Path(__file__).resolve().parents[2]


class DoclingProbeTimeout(RuntimeError):
    """The child probe did not answer in time: no verdict either way."""


def probe_docling_in_child(timeout: float | None = None) -> None:
    """:func:`probe_converter` in a short-lived child process.

    Run in the server, the probe left torch, Docling and the layout models
    loaded for the life of a process that may never OCR a page, and an idle
    backend is billed for that memory. The child gives all of it back when it
    exits, and any model it downloaded stays in the on-disk cache for the
    first real conversion, which loads the pipeline in the server on demand.

    Raises :class:`DoclingUnavailableError` with the child's own reason when
    Docling is unusable, :class:`DoclingProbeTimeout` when it did not finish.
    """
    limit = PROBE_TIMEOUT_S if timeout is None else timeout
    try:
        done = subprocess.run(
            [sys.executable, "-m", "services.extraction_backends.docling_probe"],
            cwd=_BACKEND_DIR, stdin=subprocess.DEVNULL, capture_output=True,
            text=True, errors="replace", timeout=limit, check=False,
        )
    except subprocess.TimeoutExpired as e:
        raise DoclingProbeTimeout(f"no answer within {limit:.0f}s") from e
    if done.returncode == 0:
        return
    # The reason is the last line; a child killed outright (out of memory)
    # leaves none, so its exit status is the reason.
    lines = done.stderr.strip().splitlines()
    reason = lines[-1] if lines else "no output"
    logger.warning("Docling probe child failed:\n%s", done.stderr[-4000:])
    raise DoclingUnavailableError(f"probe exited {done.returncode}: {reason}")


def _probe_torchvision_ops() -> None:
    """Run `torchvision.ops.nms` on two boxes, the #700 tell: a torchvision
    built for another torch raises `operator torchvision::nms does not exist`
    at the import or at the call. Mirrors the build-time check in
    `scripts/lock_constraints.py::nms_keeps`."""
    try:
        import torch
        from torchvision.ops import nms

        nms(
            torch.tensor([[0.0, 0.0, 10.0, 10.0], [20.0, 20.0, 30.0, 30.0]]),
            torch.tensor([0.9, 0.7]),
            iou_threshold=0.5,
        )
    except Exception as e:
        raise DoclingUnavailableError(
            f"Docling's torch stack is broken ({type(e).__name__}: {e})"
        ) from e


def _strip_frontmatter(markdown: str) -> str:
    return _FRONTMATTER_RE.sub("", markdown, count=1).lstrip()


def _strip_image_placeholders(markdown: str) -> str:
    return _IMAGE_PLACEHOLDER_RE.sub("", markdown)


def _detect_math_without_latex(page_text: str) -> bool:
    if MATH_LATEX_PATTERN.search(page_text):
        return False
    return bool(MATH_WITHOUT_LATEX.search(page_text) or MATH_SCRIPT_PATTERN.search(page_text))


def extract_pdf_with_docling(pdf_bytes: bytes, max_pages: int = 50) -> Tuple[str, int, dict]:
    try:
        from docling.datamodel.base_models import DocumentStream
    except ImportError as e:
        raise DoclingUnavailableError(f"Docling not installed: {e}") from e

    if len(pdf_bytes) > MAX_FILE_BYTES:
        raise ValueError(f"PDF is larger than {MAX_FILE_BYTES // (1024 * 1024)} MB")
    converter = _get_converter()
    stream = DocumentStream(name="input.pdf", stream=io.BytesIO(pdf_bytes))
    result = converter.convert(stream, **_convert_kwargs(converter, max_pages))
    doc = result.document

    page_count = 0
    try:
        page_count = min(len(doc.pages), max_pages) if doc.pages else 0
    except Exception:
        page_count = 0

    per_page_markdown = []
    per_page_char_counts = []
    per_page_math_flags = []
    fallback_pages = []

    try:
        page_numbers = sorted(doc.pages.keys()) if doc.pages else []
    except Exception:
        page_numbers = []

    per_page_supported = True
    for idx, pno in enumerate(page_numbers[:max_pages]):
        page_md = ""
        if per_page_supported:
            try:
                page_md = doc.export_to_markdown(page_no=pno, traverse_pictures=True)
            except TypeError:
                per_page_supported = False
            except Exception:
                page_md = ""
        if not per_page_supported:
            # API mismatch: bail to the single-doc branch below
            per_page_markdown = []
            per_page_char_counts = []
            per_page_math_flags = []
            fallback_pages = []
            break
        page_md = _strip_image_placeholders(_strip_frontmatter(page_md or ""))
        per_page_markdown.append(page_md)
        char_count = len(page_md.strip())
        per_page_char_counts.append(char_count)
        math_flag = _detect_math_without_latex(page_md)
        per_page_math_flags.append(math_flag)
        if char_count < LOW_CHAR_THRESHOLD or math_flag:
            fallback_pages.append(idx)

    if not per_page_markdown:
        try:
            full_md = doc.export_to_markdown(traverse_pictures=True)
        except TypeError:
            full_md = doc.export_to_markdown()
        full_md = _strip_image_placeholders(_strip_frontmatter(full_md or ""))
        per_page_markdown = [full_md]
        per_page_char_counts = [len(full_md.strip())]
        per_page_math_flags = [_detect_math_without_latex(full_md)]
        if page_count == 0:
            page_count = 1 if full_md else 0
        if per_page_char_counts[0] < LOW_CHAR_THRESHOLD or per_page_math_flags[0]:
            fallback_pages = [0]

    merged = "\n\n".join(md for md in per_page_markdown if md).strip()

    table_count = 0
    try:
        table_count = len(getattr(doc, "tables", []) or [])
    except Exception:
        table_count = 0

    metadata = {
        "per_page_markdown": per_page_markdown,
        "per_page_char_counts": per_page_char_counts,
        "per_page_math_flags": per_page_math_flags,
        "fallback_pages": fallback_pages,
        "table_count": table_count,
    }
    return merged, page_count or len(per_page_markdown), metadata


def docling_available() -> Tuple[bool, str | None]:
    try:
        import importlib.metadata as md
        try:
            import docling  # noqa: F401
        except Exception:
            return False, None
        try:
            return True, md.version("docling")
        except Exception:
            return True, None
    except Exception:
        return False, None
