"""pypdf's text walk, bounded (AUD-P5-09).

``PageObject.extract_text`` tokenises a page's content stream in Python, at
about 1.5 to 2 s per decoded MB (and more under load: 16 MB of text operators
held the security range's only worker for 74 s), and it walks a form XObject
again at every ``Do`` that draws it, so a small file can ask for any amount of
work. Run in the caller, that work has no deadline: a thread cannot be
stopped, and the extract route, the inline upload and the job worker all
called it directly.

So :func:`extract_pdf_text` first measures what the walk would read, from the
document's own object graph (the decoded page content streams of the pages it
will walk, and whether any of them can draw a form XObject):

* past :data:`MAX_WALK_BYTES` it walks nothing and raises
  :class:`~services.image_safety.ImageTooLarge`, the "too large to scan"
  answer the callers already give;
* small and form-free (:data:`IN_PROCESS_WALK_BYTES`), which is what an
  ordinary text PDF is, it walks in the caller, as before: no process to
  start for a one-page handout;
* anything else is walked in a child process (``python -m services.pdf_text``)
  that caps its own address space before it imports pypdf, under a wall-clock
  deadline the parent enforces by killing it. A walk that runs out of either
  is :class:`ImageTooLarge` too.

The PDF stream pre-flight (``services/pdf_safety.check_pdf_streams``) runs
before any of this, so the measuring pass only decodes what that admitted.
A document pypdf cannot read raises :class:`PdfTextUnreadable` (a
``ValueError``), which the callers answer by scanning the pages instead.
"""
from __future__ import annotations

import io
import json
import struct
import subprocess
import sys
from pathlib import Path
from typing import Any

from services.image_safety import ImageTooLarge

MiB = 1024 * 1024

#: Decoded page content the walk may read at all. A text-heavy page is tens
#: of KB, a dense slide a few hundred; 8 MiB is 160 KB a page over the 50
#: pages the upload walks, and ~15 s of pypdf on an idle core.
MAX_WALK_BYTES = 8 * MiB
#: Decoded page content walked in the calling process (with no form XObject
#: on any walked page): ~0.5 s at worst.
IN_PROCESS_WALK_BYTES = 256 * 1024
#: Wall clock for one walk in the child, start-up included.
WALK_TIMEOUT_S = 30.0
#: Address space the child may map: Python + pypdf is ~60 MB; the file
#: (up to the upload cap) and the decoded content sit on top.
MEMORY_LIMIT_BYTES = 1024 * MiB
#: Most text the child sends back. Far past what the document agents read.
MAX_TEXT_CHARS = 4_000_000

_BACKEND_DIR = Path(__file__).resolve().parents[1]
_HEADER = struct.Struct(">I")


class PdfTextUnreadable(ValueError):
    """pypdf could not read the document; the caller may scan it instead."""


def extract_pdf_text(pdf_bytes: bytes, max_pages: int = 50) -> tuple[str, int]:
    """(raw text of the first ``max_pages`` pages joined by blank lines,
    pages walked). :class:`ImageTooLarge` past a bound,
    :class:`PdfTextUnreadable` when pypdf cannot read the file."""
    try:
        reader = _open(pdf_bytes)
        pages = min(len(reader.pages), max_pages)
        size, forms = measure_walk(reader, pages)
    except ImageTooLarge:
        raise
    except Exception as e:  # noqa: BLE001 - any pypdf failure is "unreadable"
        raise PdfTextUnreadable(f"{type(e).__name__}: {e}") from e
    _refuse_past_limit(size)
    if size <= IN_PROCESS_WALK_BYTES and not forms:
        try:
            return _walk(reader, pages)
        except Exception as e:  # noqa: BLE001 - as above
            raise PdfTextUnreadable(f"{type(e).__name__}: {e}") from e
    return _walk_in_child(pdf_bytes, max_pages)


def measure_walk(reader: Any, pages: int) -> tuple[int, bool]:
    """(decoded bytes of the walked pages' content streams, whether any of
    those pages can draw a form XObject). Stops counting past the limit."""
    from pypdf.generic import ArrayObject

    total, forms, seen = 0, False, set()
    for i in range(pages):
        page = reader.pages[i]
        contents = page.get("/Contents")
        contents = contents.get_object() if contents is not None else None
        streams = contents if isinstance(contents, ArrayObject) else [contents]
        for ref in streams:
            if ref is None:
                continue
            key = getattr(ref, "idnum", None) or id(ref)
            obj = ref.get_object()
            if key in seen or not hasattr(obj, "get_data"):
                continue
            seen.add(key)
            total += len(obj.get_data())
            if total > MAX_WALK_BYTES:
                return total, forms
        forms = forms or _draws_forms(page)
    return total, forms


def _draws_forms(page: Any) -> bool:
    resources = page.get("/Resources")
    resources = resources.get_object() if resources is not None else None
    xobjects = resources.get("/XObject") if resources is not None else None
    xobjects = xobjects.get_object() if xobjects is not None else None
    if not xobjects:
        return False
    for ref in xobjects.values():
        obj = ref.get_object()
        if obj is not None and obj.get("/Subtype") == "/Form":
            return True
    return False


def _refuse_past_limit(size: int) -> None:
    if size > MAX_WALK_BYTES:
        raise ImageTooLarge(
            f"the PDF's page content decodes to more than {MAX_WALK_BYTES // MiB} MB"
        )


def _open(pdf_bytes: bytes) -> Any:
    from pypdf import PdfReader

    return PdfReader(io.BytesIO(pdf_bytes))


def _walk(reader: Any, pages: int) -> tuple[str, int]:
    chunks = [reader.pages[i].extract_text() or "" for i in range(pages)]
    return "\n\n".join(chunks), pages


# ── the child ────────────────────────────────────────────────────────────────


def _walk_in_child(pdf_bytes: bytes, max_pages: int) -> tuple[str, int]:
    request = _HEADER.pack(max(0, int(max_pages))) + pdf_bytes
    try:
        done = subprocess.run(
            [sys.executable, "-m", "services.pdf_text", str(int(MEMORY_LIMIT_BYTES))],
            cwd=_BACKEND_DIR, input=request, capture_output=True,
            timeout=WALK_TIMEOUT_S, check=False,
        )
    except subprocess.TimeoutExpired:
        raise ImageTooLarge("the PDF's text took too long to read") from None
    try:
        answer = json.loads(done.stdout.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise ImageTooLarge(
            f"reading the PDF's text needs more memory than a document may use "
            f"(reader exit {done.returncode})"
        ) from None
    if answer.get("ok"):
        return answer["text"], int(answer["pages"])
    if answer.get("kind") == "too_large":
        raise ImageTooLarge(answer.get("detail") or "the PDF is too large to read")
    raise PdfTextUnreadable(answer.get("detail") or "pypdf could not read the PDF")


def _serve(memory_limit: int) -> None:
    try:
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (memory_limit, memory_limit))
    except (ImportError, ValueError, OSError):  # not POSIX: no cap to set
        pass
    data = sys.stdin.buffer.read()
    (max_pages,) = _HEADER.unpack_from(data)
    out = sys.stdout
    try:
        reader = _open(data[_HEADER.size:])
        pages = min(len(reader.pages), max_pages)
        size, _ = measure_walk(reader, pages)
        _refuse_past_limit(size)
        text, walked = _walk(reader, pages)
    except ImageTooLarge as e:
        answer: dict[str, Any] = {"ok": False, "kind": "too_large", "detail": str(e)[:500]}
    except MemoryError:
        sys.exit(3)  # the parent reads a death as "too large"
    except Exception as e:  # noqa: BLE001 - any failure to read is "unreadable"
        answer = {"ok": False, "kind": "unreadable", "detail": f"{type(e).__name__}: {e}"[:500]}
    else:
        answer = {"ok": True, "text": text[:MAX_TEXT_CHARS], "pages": walked}
    out.write(json.dumps(answer))
    out.flush()


if __name__ == "__main__":
    _serve(int(sys.argv[1]))
