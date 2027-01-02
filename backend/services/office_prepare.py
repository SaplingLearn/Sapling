"""An Office file made ready for LibreOffice (services/office_pdf.py), which runs
this as a script of its own inside the converter's confinement:
``python office_prepare.py <upload> <ready file>``. The patterns below read a
stranger's XML, and some XML makes them slow, so they run where time and memory
are bounded and never in the server. It imports nothing of the app's.

Every file: only an Office file passes, so that one in another format under an
Office name never reaches LibreOffice, and every relationship that points
outside the file is taken out (linked pictures, templates, workbooks, objects),
and so is ``aFChunk``, which hands LibreOffice a second document in another
format. A hyperlink stays: nothing opens it here.

A workbook is also laid out to be read on a screen. Drawn as it would print, a sheet is cut wherever a letter page ends, columns
included. Here every page of the workbook is as wide as its widest sheet needs,
so a row is never cut, and a long sheet goes on over more pages. Each page has
what Excel's window shows around the cells: the column letters, the row numbers
and the gridlines (where the sheet has them on), and the sheet's name on top.

Only the page settings change, in the XML itself: a library that loads and
saves a workbook drops charts and formats it does not know.
"""
from __future__ import annotations

import io
import posixpath
import re
import sys
import zipfile
from xml.etree import ElementTree

# Written back with no prefix, as Office writes it.
ElementTree.register_namespace("", "http://schemas.openxmlformats.org/package/2006/relationships")

#: Points. A narrow sheet keeps a letter page's width, so it is not blown up;
#: past the widest, the sheet is made smaller.
MIN_WIDTH, MAX_WIDTH = 612.0, 4000.0
#: A page's height for its width: a letter page on its side is 0.77.
_SHAPE = 0.77
_MIN_HEIGHT = 792.0
#: The row numbers and both margins, beside the cells.
_AROUND = 90.0
_MM = 25.4 / 72

_TYPES_PART = "[Content_Types].xml"
#: What an OpenDocument file is known by. Its links are not relationships.
_OPEN_DOCUMENT = frozenset({"mimetype", "content.xml", "meta-inf/manifest.xml"})
_SHEET_PART = re.compile(r"^xl/worksheets/[^/]+\.xml$", re.IGNORECASE)
_WORKBOOK_PART = "xl/workbook.xml"


def _element(names: bytes) -> re.Pattern[bytes]:
    """A whole element of one of these names, with or without a prefix."""
    return re.compile(rb"<((?:\w+:)?(?:" + names + rb"))\b[^>]*?(?:/>|>.*?</\1>)", re.DOTALL)


_PAGE_SETTINGS = _element(b"pageMargins|pageSetup|printOptions|headerFooter|rowBreaks|colBreaks|pageSetUpPr")
_PRINT_AREA = re.compile(
    rb'<((?:\w+:)?definedName)\b[^>]*\bname="_xlnm\.Print_Area"[^>]*>.*?</\1>', re.DOTALL)
_ROOT = re.compile(rb"<(\w+:)?worksheet\b[^>]*>")
_SHEET_PR = re.compile(rb"<((?:\w+:)?sheetPr)\b([^>]*?)(/?)>")
_NO_GRID = re.compile(rb'<(?:\w+:)?sheetView\b[^>]*\bshowGridLines="(?:0|false)"')


#: Points a column is wide for each unit of its width, and by default.
_UNIT, _DEFAULT_COLUMN = 5.25, 48.0
_EMU = 12700
_LAST_COLUMN = 16384

_CELL = re.compile(rb'<(?:\w+:)?c\b[^>]*?\br="([A-Z]{1,3})\d+"[^>]*[^/]>')
_COLUMNS = re.compile(rb"<(?:\w+:)?col\b[^>]*>")
_DRAWING = re.compile(rb'Target="([^"]*/drawings/[^"/]+\.xml)"')
_TO = re.compile(rb"<(?:\w+:)?to>\s*<(?:\w+:)?col>(\d+)<")
_PLACED = re.compile(
    rb"<(?:\w+:)?oneCellAnchor\b.*?<(?:\w+:)?col>(\d+)<.*?<(?:\w+:)?ext\b[^>]*?\bcx=\"(\d+)\"", re.DOTALL)


class NotOffice(ValueError):
    """The file is not the Office file its name says."""


def _points_outside(rel: ElementTree.Element) -> bool:
    kind = rel.get("Type", "").rsplit("/", 1)[-1].lower()
    external = rel.get("TargetMode", "").lower() == "external"
    return kind == "afchunk" or (external and kind != "hyperlink")


def _inward_rels(rels: bytes) -> bytes | None:
    """A ``.rels`` part without what points outside; None when nothing does."""
    root = ElementTree.fromstring(rels)  # check_office_xml refused a DTD
    inward = [rel for rel in root if not _points_outside(rel)]
    if len(inward) == len(root):
        return None
    root[:] = inward
    return ElementTree.tostring(root, encoding="UTF-8", xml_declaration=True)


def without_outside_links(data: bytes) -> bytes:
    """The file with no relationship to anything outside it. The same bytes
    when it had none. Raises NotOffice."""
    with zipfile.ZipFile(io.BytesIO(data)) as source:
        names = source.namelist()
        if _TYPES_PART not in names or _OPEN_DOCUMENT & {n.lower() for n in names}:
            raise NotOffice("not an Office file")
        changed: dict[str, bytes] = {}
        for name in names:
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


def _attribute(tag: bytes, name: bytes) -> bytes | None:
    found = re.search(rb"\b" + name + rb'="([^"]*)"', tag)
    return found.group(1) if found else None


def _column_number(letters: bytes) -> int:
    n = 0
    for letter in letters:
        n = n * 26 + letter - 64
    return n


class _Columns:
    """Where a sheet's columns end, from the widths it states."""

    def __init__(self, xml: bytes) -> None:
        self.stated: list[tuple[int, int, float]] = []
        for tag in _COLUMNS.findall(xml):
            try:
                first, last = int(_attribute(tag, b"min") or 0), int(_attribute(tag, b"max") or 0)
                width = float(_attribute(tag, b"width") or _DEFAULT_COLUMN / _UNIT)
            except ValueError:
                continue
            hidden = _attribute(tag, b"hidden") in (b"1", b"true")
            self.stated.append((first, last, 0.0 if hidden else width * _UNIT))

    def end(self, column: int) -> float:
        """The right edge of this column, from 1."""
        column = min(column, _LAST_COLUMN)
        total, covered = 0.0, 0
        for first, last, width in self.stated:
            count = max(0, min(last, column) - first + 1)
            total += count * width
            covered += count
        return total + max(0, column - covered) * _DEFAULT_COLUMN


def _sheet_width(source: zipfile.ZipFile, names: set[str], part: str) -> float:
    """How far right a sheet's cells and drawings reach, in points."""
    xml = source.read(part)
    columns = _Columns(xml)
    used = max((_column_number(c) for c in set(_CELL.findall(xml))), default=0)
    width = columns.end(used)
    folder, name = posixpath.split(part)
    rels = f"{folder}/_rels/{name}.rels"
    if rels not in names:
        return width
    for target in set(_DRAWING.findall(source.read(rels))):
        path = target.decode("utf-8", "replace")
        drawing = posixpath.normpath(posixpath.join(folder, path)).lstrip("/")
        if path.startswith("/"):
            drawing = path.lstrip("/")
        if drawing not in names:
            continue
        placed = source.read(drawing)
        furthest = max((int(c) + 1 for c in _TO.findall(placed)), default=0)
        reach: dict[int, int] = {}  # the widest picture placed at each column
        for column, size in _PLACED.findall(placed):
            at = min(int(column), _LAST_COLUMN)
            reach[at] = max(reach.get(at, 0), int(size))
        width = max([width, columns.end(furthest),
                     *(columns.end(at) + size / _EMU for at, size in reach.items())])
    return width


def sheet_widths(data: bytes) -> list[float]:
    with zipfile.ZipFile(io.BytesIO(data)) as source:
        names = set(source.namelist())
        return [_sheet_width(source, names, n) for n in names if _SHEET_PART.match(n)]


def page_size(widths: list[float]) -> tuple[float, float]:
    """The page, in points, for sheets this wide."""
    width = min(MAX_WIDTH, max([MIN_WIDTH, *(w + _AROUND for w in widths)]))
    return width, max(_MIN_HEIGHT, width * _SHAPE)


def _paged_sheet(xml: bytes, width: float, height: float) -> bytes:
    root = _ROOT.search(xml)
    if root is None:  # not UTF-8, or not a worksheet: left as it is
        return xml
    p = root.group(1) or b""
    close = b"</" + p + b"worksheet>"
    grid = b"" if _NO_GRID.search(xml) else b' gridLines="1"'
    xml = _PAGE_SETTINGS.sub(b"", xml)
    fit = b"<" + p + b'pageSetUpPr fitToPage="1"/>'

    sheet_pr = _SHEET_PR.search(xml)
    if sheet_pr is None:
        xml = _ROOT.sub(lambda m: m.group() + b"<" + p + b"sheetPr>" + fit + b"</" + p + b"sheetPr>",
                        xml, count=1)
    elif sheet_pr.group(3):
        name, attributes = sheet_pr.group(1), sheet_pr.group(2)
        xml = xml.replace(sheet_pr.group(),
                          b"<" + name + attributes + b">" + fit + b"</" + name + b">", 1)
    else:
        end = b"</" + sheet_pr.group(1) + b">"
        xml = xml.replace(end, fit + end, 1)

    settings = (
        b'<%sprintOptions headings="1"%s/>'
        b'<%spageMargins left="0.25" right="0.25" top="0.5" bottom="0.25" header="0.2" footer="0"/>'
        b'<%spageSetup paperWidth="%.1fmm" paperHeight="%.1fmm" orientation="portrait"'
        b' fitToWidth="1" fitToHeight="0"/>'
        b"<%sheaderFooter><%soddHeader>&amp;L&amp;A</%soddHeader></%sheaderFooter>"
        % (p, grid, p, p, width * _MM, height * _MM, p, p, p, p)
    )
    head, found, tail = xml.rpartition(close)
    return head + settings + found + tail if found else xml


def paged(data: bytes) -> bytes:
    """The workbook with every sheet set to print on pages it fits across."""
    width, height = page_size(sheet_widths(data))
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as source, \
            zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as copy:
        for info in source.infolist():
            part = source.read(info)
            if _SHEET_PART.match(info.filename):
                part = _paged_sheet(part, width, height)
            elif info.filename.lower() == _WORKBOOK_PART:
                part = _PRINT_AREA.sub(b"", part)
            copy.writestr(info.filename, part)
    return out.getvalue()


def main(source: str, target: str) -> None:
    with open(source, "rb") as upload:
        ready = without_outside_links(upload.read())
    if target.endswith(".xlsx"):
        ready = paged(ready)
    with open(target, "wb") as out:
        out.write(ready)


if __name__ == "__main__":
    main(*sys.argv[1:])
