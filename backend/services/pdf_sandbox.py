"""pdfium in a child process with a memory and time ceiling (P6-U2).

pdfium aborts the WHOLE process (SIGABRT) when an allocation fails, and how
much one page needs is decided by the file: a 3 MB upload whose content
stream inflates to 3 GiB, or a 300 KB one holding 128 MiB of dense path
operators (measured: ~2.9 GB to render), killed the uvicorn worker or the job
worker that rendered it. ``services/pdf_safety.py`` refuses the gross
decompression bombs up front, but bytes cannot say what a page will cost, so
every render runs here instead: a child process (``python -m
services.pdf_sandbox``) caps its own address space with ``RLIMIT_AS`` before
it imports pdfium, and the parent bounds each answer with a timeout. A page
that would need more than :data:`MEMORY_LIMIT_BYTES`, or more than
:data:`PAGE_TIMEOUT_S`, ends the child, never the server, and the caller gets
:class:`~services.image_safety.ImageTooLarge`, which the routes already answer
as "too large to scan".

:class:`SandboxedPdf` mirrors the pdfium calls the OCR paths made::

    with SandboxedPdf(pdf_bytes) as pdf:
        for i in range(min(len(pdf), max_pages)):
            image = pdf.render(i, scale=2)   # a PIL image, as render_pdf_page returned

Pages cross the pipe one at a time as raw pixels (a letter page at scale 2 is
~5.6 MB of RGB; the render clamp in ``image_safety`` holds any page to 16 MP).
"""
from __future__ import annotations

import os
import selectors
import struct
import subprocess
import sys
import time
from pathlib import Path

from PIL import Image

from services.image_safety import ImageTooLarge, render_pdf_page

MiB = 1024 * 1024

#: Address space the render child may map. Its own baseline (Python, PIL,
#: pdfium) is ~60 MB; real pages measured: a 300 dpi RGB page scan ~0.2 GB
#: on top of the file itself, and the largest upload (100 MB) is held once.
#: Blank content costs pdfium ~2 bytes per decoded byte and dense path
#: operators ~20, so this admits a ~700 MB blank stream or ~60 MB of dense
#: vector content on one page (48 MiB of them measured 0.98 GB), far past
#: any real lecture or scan.
MEMORY_LIMIT_BYTES = 1536 * MiB
#: Opening the document (the file crosses the pipe; pdfium reads the xref).
OPEN_TIMEOUT_S = 60.0
#: One page rendered. The slowest page measured, 128 MiB of path operators,
#: took ~10 s; a real page takes well under a second.
PAGE_TIMEOUT_S = 60.0

_BACKEND_DIR = Path(__file__).resolve().parents[1]
_QUIT = 0xFFFFFFFF
_HEADER = struct.Struct(">cI")
_REQUEST = struct.Struct(">Id")
_PIXELS = struct.Struct(">4sII")


def _ready(fd: int, event: int, timeout: float) -> bool:
    """Whether ``fd`` is ready for ``event`` within ``timeout`` seconds.

    Not ``select.select``: it raises ValueError for a descriptor at or above
    FD_SETSIZE (1024), which a busy server process reaches (sockets, pools,
    model files), and then every PDF would fail to open (code review of #980).
    """
    with selectors.DefaultSelector() as sel:
        sel.register(fd, event)
        return bool(sel.select(timeout))


class PdfUnreadable(ValueError):
    """pdfium could not open the document (or one page of it)."""


class SandboxedPdf:
    """A PDF opened by pdfium in a capped child process. Use as a context
    manager (or call :meth:`close`): the child lives until then."""

    def __init__(
        self,
        pdf_bytes: bytes,
        *,
        memory_limit: int | None = None,
        open_timeout: float | None = None,
        page_timeout: float | None = None,
    ):
        """Unset limits are the module's constants, read at call time."""
        memory_limit = memory_limit or MEMORY_LIMIT_BYTES
        open_timeout = open_timeout or OPEN_TIMEOUT_S
        self._page_timeout = page_timeout or PAGE_TIMEOUT_S
        self._dead: str | None = None
        self._proc = subprocess.Popen(
            [sys.executable, "-m", "services.pdf_sandbox", str(int(memory_limit))],
            cwd=_BACKEND_DIR,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
        )
        assert self._proc.stdin is not None and self._proc.stdout is not None
        self._stdin, self._stdout = self._proc.stdin, self._proc.stdout
        try:
            deadline = time.monotonic() + open_timeout
            self._send(struct.pack(">Q", len(pdf_bytes)), deadline)
            self._send(pdf_bytes, deadline)
            kind, payload = self._receive(deadline)
        except BaseException:
            self.close()
            raise
        if kind != b"K":
            self.close()
            raise PdfUnreadable(payload.decode("utf-8", "replace"))
        (self._pages,) = struct.unpack(">I", payload)

    def __len__(self) -> int:
        return self._pages

    def __enter__(self) -> SandboxedPdf:
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    def render(self, index: int, scale: float = 2.0) -> Image.Image:
        """Page ``index`` at ``scale`` (clamped by ``image_safety``), as PIL.
        :class:`ImageTooLarge` when the page is refused or ended the child."""
        if self._dead:
            raise ImageTooLarge(self._dead)
        if not 0 <= index < self._pages:
            raise IndexError(index)
        deadline = time.monotonic() + self._page_timeout
        self._send(_REQUEST.pack(index, float(scale)), deadline)
        kind, payload = self._receive(deadline)
        if kind == b"T":
            raise ImageTooLarge(payload.decode("utf-8", "replace"))
        if kind != b"P":
            raise PdfUnreadable(payload.decode("utf-8", "replace"))
        mode, width, height = _PIXELS.unpack_from(payload)
        return Image.frombytes(mode.rstrip(b"\0").decode(), (width, height), payload[_PIXELS.size:])

    def close(self) -> None:
        proc = self._proc
        if proc.poll() is None:
            try:
                if not self._dead:
                    self._send(_REQUEST.pack(_QUIT, 0.0), time.monotonic() + 1)
                self._stdin.close()
                proc.wait(timeout=2)
            except (OSError, ValueError, subprocess.TimeoutExpired, ImageTooLarge):
                proc.kill()
                proc.wait()
        for stream in (self._stdin, self._stdout):
            try:
                stream.close()
            except OSError:
                pass

    # ── the pipe ─────────────────────────────────────────────────────────────

    def _send(self, data: bytes, deadline: float) -> None:
        fd = self._stdin.fileno()
        view = memoryview(data)
        while view:
            if not _ready(fd, selectors.EVENT_WRITE, self._remaining(deadline)):
                self._end("the PDF took too long to open or render")
            try:
                n = os.write(fd, view[:MiB])
            except BrokenPipeError:
                self._end(self._death())
            view = view[n:]

    def _receive(self, deadline: float) -> tuple[bytes, bytes]:
        kind, length = _HEADER.unpack(self._read(_HEADER.size, deadline))
        return kind, self._read(length, deadline)

    def _read(self, n: int, deadline: float) -> bytes:
        fd = self._stdout.fileno()
        buf = bytearray()
        while len(buf) < n:
            if not _ready(fd, selectors.EVENT_READ, self._remaining(deadline)):
                self._end("a PDF page took too long to render")
            chunk = os.read(fd, min(n - len(buf), MiB))
            if not chunk:
                self._end(self._death())
            buf += chunk
        return bytes(buf)

    def _remaining(self, deadline: float) -> float:
        left = deadline - time.monotonic()
        if left <= 0:
            self._end("a PDF page took too long to render")
        return left

    def _death(self) -> str:
        try:
            code = self._proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            code = None
        return f"a PDF page needs more memory than a scan may use (renderer exit {code})"

    def _end(self, reason: str):
        self._dead = reason
        if self._proc.poll() is None:
            self._proc.kill()
            self._proc.wait()
        raise ImageTooLarge(reason)


# ── the child ────────────────────────────────────────────────────────────────


def _frame(out, kind: bytes, payload: bytes) -> None:
    out.write(_HEADER.pack(kind, len(payload)))
    out.write(payload)
    out.flush()


def _read_exact(inp, n: int) -> bytes:
    data = inp.read(n)
    if len(data) != n:
        raise SystemExit(0)
    return data


def _serve(memory_limit: int) -> None:
    try:
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (memory_limit, memory_limit))
    except (ImportError, ValueError, OSError):  # not POSIX: no cap to set
        pass
    inp, out = sys.stdin.buffer, sys.stdout.buffer
    (size,) = struct.unpack(">Q", _read_exact(inp, 8))
    data = _read_exact(inp, size)
    try:
        import pypdfium2 as pdfium

        pdf = pdfium.PdfDocument(data)
        count = len(pdf)
    except Exception as e:  # noqa: BLE001 — any failure to open is "unreadable"
        _frame(out, b"E", f"{type(e).__name__}: {e}".encode()[:500])
        return
    _frame(out, b"K", struct.pack(">I", count))
    while True:
        index, scale = _REQUEST.unpack(_read_exact(inp, _REQUEST.size))
        if index == _QUIT:
            return
        try:
            page = pdf[index]
            try:
                image = render_pdf_page(page, scale=scale)
            finally:
                page.close()
        except ImageTooLarge as e:
            _frame(out, b"T", str(e).encode()[:500])
            continue
        except MemoryError:
            os._exit(3)  # the parent reads the death as "too large"
        except Exception as e:  # noqa: BLE001 — one page pdfium cannot render
            _frame(out, b"E", f"{type(e).__name__}: {e}".encode()[:500])
            continue
        header = _PIXELS.pack(image.mode.encode(), image.width, image.height)
        _frame(out, b"P", header + image.tobytes())


if __name__ == "__main__":
    _serve(int(sys.argv[1]))
