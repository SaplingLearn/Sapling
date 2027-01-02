"""services/office_pdf.py and its helpers: an Office file as a PDF.

What surrounds LibreOffice runs everywhere, with the program faked. The real
conversions, and the confinement they run in, need the server's image
(LibreOffice on a Linux with Landlock) and are skipped elsewhere.
"""
from __future__ import annotations

import io
import json
import os
import sys
import time
import zipfile
from pathlib import Path

import pytest
from openpyxl import Workbook
from openpyxl.styles import Border, Side
from pptx import Presentation

from services import office_gridlines, office_pdf, office_prepare, office_sandbox
from services.office_pdf import ConverterUnavailable, Unconvertible
from services.upload_validation import DOCX, PPTX, XLSX

REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
PDF_BYTES = b"%PDF-1.7 drawn"
DOC_RELS = "word/_rels/document.xml.rels"


def rel(kind: str, target: str, external=True) -> str:
    mode = ' TargetMode="External"' if external else ""
    return f'<Relationship Id="r{kind}" Type="{REL}{kind}" Target="{target}"{mode}/>'


def _saved(doc) -> bytes:
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


_W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
_RELS = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{}</Relationships>'
_WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml"


def make_docx(text="Hello") -> bytes:
    parts = {
        "[Content_Types].xml": (
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            f'<Override PartName="/word/document.xml" ContentType="{_WORD}.document.main+xml"/>'
            f'<Override PartName="/word/styles.xml" ContentType="{_WORD}.styles+xml"/></Types>'),
        "_rels/.rels": _RELS.format(rel("officeDocument", "word/document.xml", external=False)),
        DOC_RELS: _RELS.format(rel("styles", "styles.xml", external=False)),
        "word/styles.xml": f"<w:styles {_W}/>",
        "word/document.xml": (
            f"<w:document {_W}><w:body><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>"),
    }
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, body in parts.items():
            z.writestr(name, '<?xml version="1.0" encoding="UTF-8"?>' + body)
    return out.getvalue()


def make_pptx(slides=3, hidden=()) -> bytes:
    deck = Presentation()
    for i in range(slides):
        slide = deck.slides.add_slide(deck.slide_layouts[5])
        slide.shapes.title.text = f"Slide {i + 1}"
        if i in hidden:
            slide._element.set("show", "0")
    return _saved(deck)


def make_xlsx(fill=None) -> bytes:
    book = Workbook()
    (fill or (lambda b: b.active.append(["a", 1])))(book)
    return _saved(book)


def edited(data: bytes, part: str, change) -> bytes:
    """The same file with one part changed."""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as old, zipfile.ZipFile(out, "w") as new:
        for info in old.infolist():
            body = old.read(info)
            new.writestr(info.filename, change(body) if info.filename == part else body)
    return out.getvalue()


def part_of(data: bytes, name: str) -> bytes:
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        return z.read(name)


def linked(*rels: str) -> bytes:
    more = "".join(rels).encode()
    return edited(make_docx(), DOC_RELS, lambda b: b.replace(b"</Relationships>", more + b"</Relationships>"))


# ── nothing reaches outside the file ───────────────────────────────────────


@pytest.mark.parametrize("kind,external", [
    ("image", True), ("attachedTemplate", True), ("oleObject", True), ("externalLinkPath", True),
    ("aFChunk", True), ("aFChunk", False),
])
def test_a_link_out_of_the_file_is_taken_out(kind, external):
    safe = office_prepare.without_outside_links(linked(rel(kind, "http://10.0.0.1/x", external)))
    rels = part_of(safe, DOC_RELS)
    assert b"10.0.0.1" not in rels
    assert b"styles.xml" in rels and b"ns0:" not in rels  # the rest stays, as Office writes it


def test_a_hyperlink_and_an_ordinary_file_are_left_alone():
    plain = make_docx()
    assert office_prepare.without_outside_links(plain) is plain
    links = linked(rel("hyperlink", "https://example.com/"))
    assert office_prepare.without_outside_links(links) is links


@pytest.mark.parametrize("name", ["mimetype", "content.xml", "META-INF/manifest.xml"])
def test_a_file_of_another_format_under_an_office_name_is_refused(name):
    """Its links are not relationships, so nothing would take them out."""
    out = io.BytesIO(make_docx())
    with zipfile.ZipFile(out, "a") as z:
        z.writestr(name, "x")
    with pytest.raises(office_prepare.NotOffice):
        office_prepare.without_outside_links(out.getvalue())
    with pytest.raises(office_prepare.NotOffice):
        bare = io.BytesIO()
        with zipfile.ZipFile(bare, "w") as z:
            z.writestr("word/document.xml", "x")
        office_prepare.without_outside_links(bare.getvalue())


# ── a workbook laid out for a screen ───────────────────────────────────────


def _wide(book):
    sheet = book.active
    sheet["A1"], sheet["T40"] = 1, 2
    sheet.column_dimensions["B"].width = 40
    sheet.column_dimensions["C"].hidden = True


def test_a_sheets_width_is_its_used_columns():
    assert office_prepare.sheet_widths(make_xlsx(_wide)) == [18 * 48.0 + 40 * 5.25]
    assert office_prepare.sheet_widths(make_xlsx(lambda b: None)) == [0.0]


@pytest.mark.parametrize("widths,page", [
    ([], (612.0, 792.0)),
    ([100.0, 200.0], (612.0, 792.0)),           # never smaller than a letter page
    ([2000.0, 50.0], (2090.0, 2090.0 * 0.77)),  # the widest sheet decides
    ([90000.0], (4000.0, 4000.0 * 0.77)),       # and is bounded
])
def test_the_page_is_as_wide_as_the_widest_sheet(widths, page):
    assert office_prepare.page_size(widths) == page


def test_every_sheet_fits_across_with_excels_headings_and_grid():
    def fill(book):
        _wide(book)
        book.active.print_area = "A1:B2"
        book.active.page_setup.orientation = "landscape"
        plain = book.create_sheet("No grid")
        plain["A1"] = 1
        plain.sheet_view.showGridLines = False

    laid = office_prepare.paged(make_xlsx(fill))
    first, second = (part_of(laid, f"xl/worksheets/sheet{n}.xml") for n in (1, 2))
    for sheet in (first, second):
        assert sheet.count(b"<pageSetup") == 1 and b'fitToWidth="1" fitToHeight="0"' in sheet
        assert b'fitToPage="1"' in sheet and b'headings="1"' in sheet
        assert b"landscape" not in sheet
    assert b'gridLines="1"' in first and b'gridLines="1"' not in second
    assert b"Print_Area" not in part_of(laid, "xl/workbook.xml")
    from openpyxl import load_workbook
    assert load_workbook(io.BytesIO(laid))["Sheet"]["T40"].value == 2


def test_only_the_gridlines_turn_grey():
    grid = b"10 10 m 10 90 l S\n20 10 m 20 90 l S\n"
    border = b"q 1 w\n0 0 0 RG\n5 5 m 9 5 l S\nQ\n"
    page = b"BT\nET\nQ\n0 0 0 RG\n" + grid + border
    assert office_gridlines.greyed(page) == (
        b"BT\nET\nQ\n" + office_gridlines.GREY + grid + b"0 0 0 RG\n" + border)
    assert office_gridlines.greyed(b"BT\nET\n") == b"BT\nET\n"


# ── around the program ─────────────────────────────────────────────────────


@pytest.fixture
def program(monkeypatch):
    """A LibreOffice that answers from a list of exit codes, and its commands."""
    class Program:
        codes: list[int] = []
        made: bytes | None = PDF_BYTES
        seen: list[dict] = []

    Program.codes, Program.seen = [], []

    def run(command, work, deadline):  # services/office_pdf.py::_run
        settings = Path(work, "profile", "user", "registrymodifications.xcu").read_text()
        name = next((Path(a).name for a in command if a.endswith(".py")), None)
        if name == "office_prepare.py":  # the real one, in this process
            try:
                office_prepare.main(*command[-2:])
            except Exception:  # noqa: BLE001  (a child's exit code)
                return 1
            return 0
        if name:
            return 1  # the gridline script
        Program.seen.append({"command": command, "work": work, "settings": settings,
                             "source": Path(command[-1]).read_bytes()})
        code = Program.codes.pop(0) if Program.codes else 0
        if code == 0 and Program.made is not None:
            Path(work, "file.pdf").write_bytes(Program.made)
        return code

    monkeypatch.setattr(office_pdf, "PROGRAM", sys.executable)
    monkeypatch.setattr(office_pdf, "_run", run)
    monkeypatch.setattr(office_pdf, "_unconfined", False)
    return Program


@pytest.mark.parametrize("mime,data,export,options", [
    (DOCX, make_docx(), "writer_pdf_Export", {}),
    (PPTX, make_pptx(1), "impress_pdf_Export", {"ExportHiddenSlides": "true"}),
    (XLSX, make_xlsx(), "calc_pdf_Export", {"UseTaggedPDF": "false"}),
], ids=["word", "powerpoint", "excel"])
def test_each_type_is_drawn_its_own_way(program, mime, data, export, options):
    assert office_pdf.convert(data, mime) == PDF_BYTES
    command = program.seen[0]["command"]
    _pdf, name, wanted = command[command.index("--convert-to") + 1].split(":", 2)
    assert name == export
    assert any(a.startswith("--infilter=") and "2007 XML" in a for a in command)
    assert {k: v["value"] for k, v in json.loads(wanted).items()} == options
    assert command[1:3] == ["-m", "services.office_sandbox"]
    assert "MacroSecurityLevel" in program.seen[0]["settings"]


def test_what_libreoffice_gets_has_no_link_out_and_its_folder_is_removed(program):
    office_pdf.convert(linked(rel("image", "http://10.0.0.1/x")), DOCX)
    assert b"10.0.0.1" not in part_of(program.seen[0]["source"], DOC_RELS)
    assert not Path(program.seen[0]["work"]).exists()


def test_a_new_profile_is_started_twice(program):
    program.codes = [81, 0]
    assert office_pdf.convert(make_docx(), DOCX) == PDF_BYTES
    assert len(program.seen) == 2


@pytest.mark.parametrize("made", [None, b"not a pdf"])
def test_no_pdf_is_unconvertible(program, made):
    program.made = made
    with pytest.raises(Unconvertible):
        office_pdf.convert(make_docx(), DOCX)


def test_a_pdf_past_the_cap_is_unconvertible(program, monkeypatch):
    monkeypatch.setattr(office_pdf, "MAX_PDF_BYTES", 3)
    with pytest.raises(Unconvertible):
        office_pdf.convert(make_docx(), DOCX)


@pytest.mark.parametrize("data", [b"", b"\xd0\xcf\x11\xe0 a file with a password", make_docx()[:900]],
                         ids=["empty", "locked", "cut short"])
def test_a_file_that_cannot_be_read_never_reaches_libreoffice(program, data):
    with pytest.raises(Unconvertible):
        office_pdf.convert(data, DOCX)
    assert program.seen == []


def test_a_system_that_cannot_confine_it_stops_converting(program):
    program.codes = [office_sandbox.UNCONFINED]
    assert office_pdf.available()
    with pytest.raises(ConverterUnavailable):
        office_pdf.convert(make_docx(), DOCX)
    assert not office_pdf.available()
    with pytest.raises(ConverterUnavailable):
        office_pdf.convert(make_docx(), DOCX)
    assert len(program.seen) == 1


def test_without_libreoffice_nothing_is_converted(monkeypatch):
    monkeypatch.setattr(office_pdf, "PROGRAM", "/no/such/program")
    assert not office_pdf.available()


# ── the real thing ─────────────────────────────────────────────────────────

real = pytest.mark.skipif(not office_pdf.available(), reason="needs LibreOffice (the server's image)")


def _pages(pdf: bytes) -> list[str]:
    from pypdf import PdfReader
    return [p.extract_text() for p in PdfReader(io.BytesIO(pdf)).pages]


@real
def test_a_deck_has_a_page_for_every_slide_hidden_ones_too():
    pages = _pages(office_pdf.convert(make_pptx(3, hidden=(1,)), PPTX))
    assert [f"Slide {i + 1}" in p for i, p in enumerate(pages)] == [True] * 3


@real
def test_a_workbook_keeps_its_rows_whole_and_its_hidden_sheets_hidden():
    def fill(book):
        for r in range(200):
            book.active.append([f"r{r}c{c}" for c in range(30)])
        book.active["A1"].border = Border(left=Side("thin"))
        secret = book.create_sheet("Hidden")
        secret["A1"] = "not shown"
        secret.sheet_state = "hidden"

    pages = _pages(office_pdf.convert(make_xlsx(fill), XLSX))
    assert all(f"r{r}c29" in "".join(pages) for r in range(1, 200))
    assert "r5c0" in pages[0] and "r5c29" in pages[0]
    assert "not shown" not in "".join(pages)


@real
def test_a_document_cannot_read_the_servers_files(monkeypatch):
    """Word's own include fields, which LibreOffice follows when it is allowed."""
    monkeypatch.setenv("SAPLING_TEST_SECRET", "do-not-show-this")
    field = ('<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>INCLUDETEXT "{}"'
             '</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>old</w:t>'
             '</w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>')
    fields = "".join(field.format(f"file://{p}") for p in ("/proc/1/environ", "/proc/self/environ", "/etc/passwd"))
    trap = edited(make_docx(), "word/document.xml",
                  lambda b: b.replace(b"<w:body>", b"<w:body>" + fields.encode(), 1))
    text = "".join(_pages(office_pdf.convert(trap, DOCX)))
    assert "Hello" in text
    assert "do-not-show-this" not in text and "root:" not in text


@real
def test_the_confined_child_has_its_folder_and_no_more(tmp_path):
    """The same confinement, holding a program that tries."""
    program = tmp_path / "try.py"
    program.write_text(
        "import ctypes, os, socket\n"
        "def t(f):\n"
        "    try: f(); return 'yes'\n"
        "    except OSError: return 'no'\n"
        f"print(t(lambda: open({str(tmp_path / 'own')!r}, 'w')),\n"
        "      t(lambda: open('/proc/self/environ')), t(lambda: open('/tmp/other', 'w')),\n"
        f"      t(lambda: open({office_pdf.__file__!r})),\n"
        "      t(lambda: os.listdir(os.path.expanduser('~root'))), t(lambda: open('/etc/hostname')),\n"
        "      t(lambda: socket.socket(socket.AF_INET)), t(lambda: socket.socket(socket.AF_INET6)),\n"
        "      t(lambda: socket.socket(socket.AF_INET, socket.SOCK_DGRAM)),\n"
        "      t(lambda: socket.socket(socket.AF_UNIX)),\n"
        "      ctypes.CDLL(None).syscall(425, 1, 0), sep=',')\n")
    import subprocess
    done = subprocess.run(
        [*office_pdf._confined(str(tmp_path)), sys.executable, str(program)],
        cwd=office_pdf._BACKEND_DIR, capture_output=True, text=True, timeout=30,
        env={"PATH": "/usr/bin:/bin", "PYTHONDONTWRITEBYTECODE": "1"})
    assert done.stdout.strip() == "yes,no,no,no,no,no,no,no,no,yes,-1", done.stderr


@real
def test_a_workbook_made_to_be_slow_is_stopped(monkeypatch):
    """A well-formed file of a few hundred bytes that a pattern reads for hours."""
    monkeypatch.setattr(office_pdf, "TIMEOUT_S", 4.0)
    slow = edited(make_xlsx(), "xl/worksheets/sheet1.xml",
                  lambda b: b.replace(b"</worksheet>", b"<pageMargins>" * 60_000 + b"</worksheet>"))
    started = time.monotonic()
    with pytest.raises(Unconvertible):
        office_pdf.convert(slow, XLSX)
    assert time.monotonic() - started < 10


@pytest.mark.skipif(not hasattr(os, "O_NOFOLLOW"), reason="needs POSIX")
@pytest.mark.parametrize("plant", [
    lambda path, secret: os.symlink(secret, path), lambda path, secret: os.mkfifo(path),
    lambda path, secret: os.mkdir(path),
], ids=["link", "pipe", "folder"])
def test_only_an_ordinary_file_is_taken_back(tmp_path, plant):
    secret = tmp_path / "secret"
    secret.write_bytes(PDF_BYTES)
    plant(str(tmp_path / "file.pdf"), str(secret))
    with pytest.raises(Unconvertible):
        office_pdf._take(str(tmp_path / "file.pdf"))


@real
def test_a_file_past_its_time_is_stopped(monkeypatch):
    monkeypatch.setattr(office_pdf, "TIMEOUT_S", 0.3)
    with pytest.raises(Unconvertible):
        office_pdf.convert(make_docx(), DOCX)
