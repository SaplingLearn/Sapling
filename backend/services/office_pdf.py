"""An Office file as a PDF, drawn by LibreOffice: what it looks like, for the
document page and the Library's previews (services/documents/office_pages.py).

    available() -> bool
    convert(data, mime_type) -> bytes     raises Unconvertible | ConverterUnavailable

The file is a stranger's and LibreOffice reads a great deal more of it than our
own parsers do, so:

* ``archive_limits.check_office_xml`` bounds it first, as for every parser.
* Everything else that reads it runs inside services/office_sandbox.py's limits
  (its own folder only, no network, bounded memory and processor time), with
  none of the server's environment, and all of it within one
  :data:`TIMEOUT_S`. Where the system cannot confine it, nothing is converted
  and :func:`available` turns false.
* office_prepare.py takes out every link to the outside. LibreOffice is told
  which format to expect, runs with macros off and links never updated, in a
  folder and profile of its own that are deleted afterwards.
* This process writes into that folder only before any of it runs, and takes
  back one ordinary file, never what a link points to.

A slide is a page, hidden ones too, so page numbers are the deck's. A sheet is
laid out for a screen, as wide as it is (office_prepare.py), with its gridlines
as grey as Excel's (office_gridlines.py).
The fonts Office names and Debian does not have are matched in
``office/fonts.conf``.
"""
from __future__ import annotations

import json
import logging
import os
import signal
import stat
import subprocess
import sys
import tempfile
import time
import zipfile
import zlib
from dataclasses import dataclass
from pathlib import Path

from services.archive_limits import (
    MAX_PPTX_MARKUP,
    MAX_XLSX_MARKUP,
    MAX_XML_MARKUP,
    ArchiveTooLarge,
    check_office_xml,
)
from services.office_sandbox import UNCONFINED
from services.upload_validation import DOCX, PPTX, XLSX

logger = logging.getLogger(__name__)

MiB = 1024 * 1024

PROGRAM = "/usr/lib/libreoffice/program/soffice.bin"
#: Address space, not memory used: LibreOffice maps its libraries and fonts,
#: and a deck of ordinary slides was measured to need under 2 GB of it.
MEMORY_LIMIT_BYTES = 3072 * MiB
TIMEOUT_S = 60.0
#: Largest PDF kept. An upload may be 100 MB itself.
MAX_PDF_BYTES = 100 * MiB

_BACKEND_DIR = Path(__file__).resolve().parents[1]
#: Run as scripts of their own, in the child's folder (module docstrings).
_PREPARE, _GRIDLINES = "office_prepare.py", "office_gridlines.py"
#: LibreOffice's "start me again": a new profile was set up.
_START_AGAIN = 81
_SOCKET_DIR = "/tmp"  # noqa: S108  (LibreOffice's own, see office_sandbox.py)


@dataclass(frozen=True)
class _Kind:
    extension: str
    reads: str    # LibreOffice's import filter: this format or nothing
    writes: str   # its PDF export filter
    options: dict[str, bool]
    max_markup: int


_KINDS = {
    DOCX: _Kind("docx", "MS Word 2007 XML", "writer_pdf_Export", {}, MAX_XML_MARKUP),
    PPTX: _Kind("pptx", "Impress MS PowerPoint 2007 XML", "impress_pdf_Export",
                {"ExportHiddenSlides": True}, MAX_PPTX_MARKUP),
    XLSX: _Kind("xlsx", "Calc MS Excel 2007 XML", "calc_pdf_Export",
                {"UseTaggedPDF": False}, MAX_XLSX_MARKUP),
}
TYPES = frozenset(_KINDS)

_SETTING = ('<item oor:path="/org.openoffice.Office.{}"><prop oor:name="{}" oor:op="fuse">'
            "<value>{}</value></prop></item>")
_SETTINGS = (
    ("Common/Security/Scripting", "MacroSecurityLevel", "3"),
    ("Common/Security/Scripting", "DisableMacrosExecution", "true"),
    ("Common/Security/Scripting", "BlockUntrustedRefererLinks", "true"),
    ("Writer/Content/Update", "Link", "2"),  # never
    ("Calc/Content/Update", "Link", "2"),
    ("Calc/Formula/Load", "OOXMLRecalcMode", "1"),  # the values Excel saved
)
_PROFILE = (
    '<?xml version="1.0" encoding="UTF-8"?>\n'
    '<oor:items xmlns:oor="http://openoffice.org/2001/registry"'
    ' xmlns:xs="http://www.w3.org/2001/XMLSchema"'
    ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
    + "".join(_SETTING.format(*s) for s in _SETTINGS) + "</oor:items>"
)


class Unconvertible(ValueError):
    """This file cannot be drawn: too large, damaged, locked with a password,
    or more than the converter may spend on one."""


class ConverterUnavailable(RuntimeError):
    """This server cannot convert anything."""


_unconfined = False


def available() -> bool:
    """Whether this server has LibreOffice and can confine it. The second is
    only known after the first try."""
    return not _unconfined and os.path.exists(PROGRAM)


def _check(data: bytes, max_markup: int) -> None:
    try:
        check_office_xml(data, max_markup=max_markup)
    except (ArchiveTooLarge, zipfile.BadZipFile, zlib.error, ValueError,
            OSError, RuntimeError, NotImplementedError) as exc:
        raise Unconvertible(f"the file cannot be read safely ({type(exc).__name__})") from exc


def _sockets() -> set[str]:
    prefix = f"OSL_PIPE_{os.getuid()}_SingleOfficeIPC_"
    return {name for name in os.listdir(_SOCKET_DIR) if name.startswith(prefix)}


def _remove_sockets(since: set[str]) -> None:
    """The sockets LibreOffice left: it may make one and not remove it."""
    for name in _sockets() - since:
        path = os.path.join(_SOCKET_DIR, name)
        try:
            if stat.S_ISSOCK(os.lstat(path).st_mode):
                os.unlink(path)
        except OSError:
            pass


def _run(command: list[str], work: str, deadline: float) -> int:
    """The child's exit code. Unconvertible, and everything it started killed,
    past the deadline."""
    environment = {"PATH": "/usr/bin:/bin", "HOME": work, "TMPDIR": work, "LANG": "C.UTF-8",
                   "PYTHONDONTWRITEBYTECODE": "1"}
    before = _sockets()
    child = subprocess.Popen(  # noqa: S603  (our own command; the file is only a path in it)
        command, cwd=_BACKEND_DIR, env=environment, start_new_session=True,
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        return child.wait(timeout=max(0.0, deadline - time.monotonic()))
    except subprocess.TimeoutExpired:
        raise Unconvertible("the file took too long to draw") from None
    finally:
        try:
            os.killpg(child.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        child.wait()
        _remove_sockets(before)


def _confined(work: str) -> list[str]:
    return [sys.executable, "-m", "services.office_sandbox",
            work, str(MEMORY_LIMIT_BYTES), str(int(TIMEOUT_S) + 1)]


def _take(path: str) -> bytes:
    """A PDF the children left. They own the folder, so a link, a pipe or
    anything else in its place is refused, not followed."""
    try:
        fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
                     | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0))
    except OSError as exc:
        raise Unconvertible(f"no PDF was made ({type(exc).__name__})") from None
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise Unconvertible("no PDF was made (not a file)")
    with os.fdopen(fd, "rb") as file:
        pdf = file.read(MAX_PDF_BYTES + 1)
    if len(pdf) > MAX_PDF_BYTES or not pdf.startswith(b"%PDF-"):
        raise Unconvertible(f"no PDF we keep was made ({len(pdf)} bytes)")
    return pdf


class _Job:
    """One file in a folder of its own. Every file the children need is
    written here, before the first of them runs."""

    def __init__(self, work: str, data: bytes, kind: _Kind) -> None:
        self.work, self.kind = work, kind
        self.deadline = time.monotonic() + TIMEOUT_S
        Path(self.path("upload")).write_bytes(data)
        for script in (_PREPARE, _GRIDLINES):
            Path(self.path(script)).write_bytes((_BACKEND_DIR / "services" / script).read_bytes())
        profile = Path(work, "profile", "user")
        profile.mkdir(parents=True)
        (profile / "registrymodifications.xcu").write_text(_PROFILE, encoding="utf-8")

    def path(self, name: str) -> str:
        return os.path.join(self.work, name)

    @property
    def ready(self) -> str:
        return self.path(f"file.{self.kind.extension}")

    def run(self, *command: str) -> int:
        code = _run([*_confined(self.work), *command], self.work, self.deadline)
        if code == UNCONFINED:
            _refuse_from_now_on()
            raise ConverterUnavailable("LibreOffice cannot be confined here")
        return code

    def script(self, name: str, *arguments: str) -> int:
        return self.run(sys.executable, self.path(name), *arguments)

    def draw(self) -> int:
        wanted = {name: {"type": "boolean", "value": str(on).lower()}
                  for name, on in self.kind.options.items()}
        return self.run(
            PROGRAM, "--headless", "--norestore", "--nolockcheck",
            f"-env:UserInstallation=file://{self.work}/profile", f"--infilter={self.kind.reads}",
            "--convert-to", f"pdf:{self.kind.writes}:{json.dumps(wanted)}",
            "--outdir", self.work, self.ready)


def _refuse_from_now_on() -> None:
    global _unconfined
    _unconfined = True
    logger.error("office pages: this system cannot confine LibreOffice (no Landlock or "
                 "seccomp); Office files are shown as text")


def _grey_gridlines(job: _Job, pdf: bytes) -> bytes:
    """The same pages with lighter lines; the black ones if that fails."""
    try:
        job.script(_GRIDLINES, job.path("file.pdf"), job.path("grey.pdf"))
        return _take(job.path("grey.pdf"))
    except Unconvertible as exc:
        logger.info("office pages: gridlines stay black (%s)", exc)
        return pdf


def convert(data: bytes, mime_type: str) -> bytes:
    """The file as a PDF. Blocks for seconds: call it off the event loop.
    Raises Unconvertible or ConverterUnavailable."""
    if not available():
        raise ConverterUnavailable("no LibreOffice here")
    kind = _KINDS[mime_type]
    _check(data, kind.max_markup)
    with tempfile.TemporaryDirectory(prefix="office-") as work:
        job = _Job(work, data, kind)
        if code := job.script(_PREPARE, job.path("upload"), job.ready):
            raise Unconvertible(f"the file cannot be prepared (exit {code})")
        if job.draw() == _START_AGAIN:
            job.draw()
        # LibreOffice exits 0 for a file it could not read; only the PDF tells.
        pdf = _take(job.path("file.pdf"))
        return _grey_gridlines(job, pdf) if mime_type == XLSX else pdf
