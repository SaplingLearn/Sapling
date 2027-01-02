"""An Office file as a PDF, drawn by LibreOffice: what it looks like, for the
document page and the Library's previews (services/documents/office_pages.py).

    available() -> bool
    convert(data, mime_type) -> bytes     raises Unconvertible | ConverterUnavailable

The file is a stranger's and LibreOffice reads a great deal more of it than our
own parsers do, so:

* ``archive_limits.check_office_xml`` bounds it first, as for every parser.
* Every relationship that points outside the file is taken out (linked pictures,
  templates, workbooks, objects), and so is ``aFChunk``, which hands LibreOffice
  a second document in another format. A hyperlink stays: nothing opens it here.
* LibreOffice runs with macros off and links never updated, in a folder and
  profile of its own that are deleted afterwards, with none of the server's
  environment, inside services/office_sandbox.py's limits (its own files only,
  no network, bounded memory and time). Where the kernel cannot confine it,
  nothing is converted and :func:`available` turns false.

A slide is a page, hidden ones too, so page numbers are the deck's. A sheet is
laid out for a screen, as wide as it is (office_sheets.py), with its gridlines
as grey as Excel's (office_gridlines.py).
The fonts Office names and Debian does not have are matched in
``office/fonts.conf``.
"""
from __future__ import annotations

import io
import json
import logging
import os
import signal
import stat
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from xml.etree import ElementTree

from services.archive_limits import (
    MAX_PPTX_MARKUP,
    MAX_XLSX_MARKUP,
    MAX_XML_MARKUP,
    ArchiveTooLarge,
    check_office_xml,
)
from services import office_gridlines, office_sheets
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
#: LibreOffice's "start me again": a new profile was set up.
_START_AGAIN = 81
_SOCKET_DIR = "/tmp"  # noqa: S108  (LibreOffice's own, see office_sandbox.py)

#: Type -> (extension, export filter, its options, most markup).
_KINDS: dict[str, tuple[str, str, dict[str, bool], int]] = {
    DOCX: ("docx", "writer_pdf_Export", {}, MAX_XML_MARKUP),
    PPTX: ("pptx", "impress_pdf_Export", {"ExportHiddenSlides": True}, MAX_PPTX_MARKUP),
    XLSX: ("xlsx", "calc_pdf_Export", {"UseTaggedPDF": False}, MAX_XLSX_MARKUP),
}
TYPES = frozenset(_KINDS)

# Written back with no prefix, as Office writes it.
ElementTree.register_namespace("", "http://schemas.openxmlformats.org/package/2006/relationships")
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


def _points_outside(rel: ElementTree.Element) -> bool:
    kind = rel.get("Type", "").rsplit("/", 1)[-1].lower()
    external = rel.get("TargetMode", "").lower() == "external"
    return kind == "afchunk" or (external and kind != "hyperlink")


def _inward_rels(rels: bytes) -> bytes | None:
    """A ``.rels`` part without what points outside; None when nothing does."""
    root = ElementTree.fromstring(rels)  # check_office_xml refused a DTD
    gone = [rel for rel in root if _points_outside(rel)]
    if not gone:
        return None
    for rel in gone:
        root.remove(rel)
    return ElementTree.tostring(root, encoding="UTF-8", xml_declaration=True)


def without_outside_links(data: bytes) -> bytes:
    """The file with no relationship to anything outside it (module docstring).
    The same bytes when it had none."""
    with zipfile.ZipFile(io.BytesIO(data)) as source:
        changed: dict[str, bytes] = {}
        for name in source.namelist():
            if name.lower().endswith(".rels"):
                inward = _inward_rels(source.read(name))
                if inward is not None:
                    changed[name] = inward
        if not changed:
            return data
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as copy:
            for info in source.infolist():
                copy.writestr(info.filename, changed.get(info.filename) or source.read(info))
    return out.getvalue()


def _safe_copy(data: bytes, mime_type: str, max_markup: int) -> bytes:
    try:
        check_office_xml(data, max_markup=max_markup)
        safe = without_outside_links(data)
        return office_sheets.paged(safe) if mime_type == XLSX else safe
    except (ArchiveTooLarge, zipfile.BadZipFile, ElementTree.ParseError, ValueError,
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


def _run(command: list[str], work: str) -> int:
    """The child's exit code. Unconvertible, and everything it started killed,
    past the time it has."""
    environment = {"PATH": "/usr/bin:/bin", "HOME": work, "TMPDIR": work, "LANG": "C.UTF-8",
                   "PYTHONDONTWRITEBYTECODE": "1"}
    before = _sockets()
    child = subprocess.Popen(  # noqa: S603  (our own command; the file is only a path in it)
        command, cwd=_BACKEND_DIR, env=environment, start_new_session=True,
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        return child.wait(timeout=TIMEOUT_S)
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
            work, str(MEMORY_LIMIT_BYTES), str(int(TIMEOUT_S))]


def _grey_gridlines(work: str, pdf: bytes) -> bytes:
    """The same pages with lighter lines; the black ones if that fails."""
    script = os.path.join(work, "gridlines.py")
    Path(script).write_bytes(Path(office_gridlines.__file__).read_bytes())
    target = Path(work, "grey.pdf")
    try:
        code = _run([*_confined(work), sys.executable, script,
                     os.path.join(work, "file.pdf"), str(target)], work)
        return _read_pdf(target, code)
    except Unconvertible as exc:
        logger.info("office pages: gridlines stay black (%s)", exc)
        return pdf


def _command(work: str, source: str, export: str, options: dict[str, bool]) -> list[str]:
    wanted = {name: {"type": "boolean", "value": str(on).lower()} for name, on in options.items()}
    return [
        *_confined(work), PROGRAM,
        "--headless", "--norestore", "--nolockcheck", f"-env:UserInstallation=file://{work}/profile",
        "--convert-to", f"pdf:{export}:{json.dumps(wanted)}", "--outdir", work, source,
    ]


def _refuse_from_now_on() -> None:
    global _unconfined
    _unconfined = True
    logger.error("office pages: this system cannot confine LibreOffice (no Landlock); "
                 "Office files are shown as text")


def convert(data: bytes, mime_type: str) -> bytes:
    """The file as a PDF. Blocks for seconds: call it off the event loop, one
    at a time. Raises Unconvertible or ConverterUnavailable."""
    if not available():
        raise ConverterUnavailable("no LibreOffice here")
    extension, export, options, max_markup = _KINDS[mime_type]
    safe = _safe_copy(data, mime_type, max_markup)
    with tempfile.TemporaryDirectory(prefix="office-") as work:
        source = os.path.join(work, f"file.{extension}")
        Path(source).write_bytes(safe)
        profile = Path(work, "profile", "user")
        profile.mkdir(parents=True)
        (profile / "registrymodifications.xcu").write_text(_PROFILE, encoding="utf-8")
        command = _command(work, source, export, options)
        code = _run(command, work)
        if code == _START_AGAIN:
            code = _run(command, work)
        if code == UNCONFINED:
            _refuse_from_now_on()
            raise ConverterUnavailable("LibreOffice cannot be confined here")
        pdf = _read_pdf(Path(work, "file.pdf"), code)
        return _grey_gridlines(work, pdf) if mime_type == XLSX else pdf


def _read_pdf(path: Path, code: int) -> bytes:
    """LibreOffice exits 0 for a file it could not read; only the PDF tells."""
    try:
        size = path.stat().st_size
        if size <= MAX_PDF_BYTES:
            pdf = path.read_bytes()
            if pdf.startswith(b"%PDF-"):
                return pdf
    except FileNotFoundError:
        raise Unconvertible(f"LibreOffice made no PDF (exit {code})") from None
    raise Unconvertible(f"LibreOffice made no PDF we keep ({size} bytes)")
