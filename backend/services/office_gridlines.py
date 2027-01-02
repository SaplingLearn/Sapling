"""Gridlines the grey Excel shows them in. LibreOffice only prints them black.

Run by services/office_pdf.py as a script of its own, inside the converter's
confinement: ``python office_gridlines.py <in.pdf> <out.pdf>``. It reads what
LibreOffice wrote from a stranger's file, so it gets no more than LibreOffice
did, and it imports nothing of the app's.

A page's gridlines are the run of plain hairlines that opens its drawing, before
any cell's own border, and the colour is put back after them.
"""
from __future__ import annotations

import re
import sys

GREY = b"0.83 0.83 0.83 RG\n"
_BLACK = b"0 0 0 RG\n"
_GRID = re.compile(
    rb"(?<=\n)0 0 0 RG\n((?:-?[\d.]+ -?[\d.]+ m -?[\d.]+ -?[\d.]+ l S\n)+)")


def greyed(content: bytes) -> bytes:
    """A page's drawing with its gridlines grey."""
    return _GRID.sub(lambda m: GREY + m.group(1) + _BLACK, content, count=1)


def main(source: str, target: str) -> None:
    from pypdf import PdfWriter
    from pypdf.generic import StreamObject

    pdf = PdfWriter(clone_from=source)
    for page in pdf.pages:
        drawing = page["/Contents"].get_object()
        if not isinstance(drawing, StreamObject):  # LibreOffice writes one a page
            continue
        before = drawing.get_data()
        after = greyed(before)
        if after != before:
            drawing.set_data(after)
    pdf.write(target)


if __name__ == "__main__":
    main(*sys.argv[1:])
