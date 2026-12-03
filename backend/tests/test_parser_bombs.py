"""sec2 M5: the OCR / Office / PDF paths are bounded before they parse.

Every bomb is small and built in-test: a PNG whose header declares 50 M
pixels, an Office zip whose members declare more than 200 MB, a PDF page
that would render to hundreds of megapixels, a Docling call that must not
convert the whole document, and Tesseract language codes that are not
installed. P6 adds a ~3 MB PDF whose content stream inflates to 3 GiB (every
filter chain that can hide one), pages that only a memory-capped renderer can
survive, and Office files whose XML stays under the byte cap but not the
parsers' (a few KB naming 600k tags, a lying directory size).
"""
from __future__ import annotations

import base64
import io
import struct
import subprocess
import sys
import types
import zipfile
import zlib
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from services import image_safety, pdf_safety
from services.archive_limits import (
    MAX_ENTRIES,
    MAX_PPTX_MARKUP,
    MAX_UNCOMPRESSED_BYTES,
    ArchiveTooLarge,
)
from services.extraction_backends import docling_backend, tesseract_backend
from services.image_safety import ImageTooLarge
from services.pdf_sandbox import PdfUnreadable, SandboxedPdf


# ── images ───────────────────────────────────────────────────────────────────


def _png(width: int, height: int) -> bytes:
    buf = io.BytesIO()
    Image.new("1", (width, height)).save(buf, format="PNG")  # 1-bit: tiny in memory
    return buf.getvalue()


def test_pil_is_configured_process_wide():
    assert Image.MAX_IMAGE_PIXELS == image_safety.MAX_IMAGE_PIXELS == 64_000_000


def test_a_decompression_bomb_is_refused_at_open():
    bomb = _png(10_000, 7_000)  # 70 M pixels, a few KB on the wire
    assert len(bomb) < 200_000
    with pytest.raises(ImageTooLarge):
        image_safety.open_image(bomb)


def test_an_ordinary_image_opens():
    assert image_safety.open_image(_png(800, 600)).size == (800, 600)


def test_a_full_resolution_48mp_phone_photo_opens():
    assert image_safety.open_image(_png(8064, 6048)).size == (8064, 6048)


@pytest.mark.parametrize("engine", ["tesseract", "docling"])
def test_every_image_ocr_path_refuses_the_bomb(engine, monkeypatch):
    from services import extraction_service

    monkeypatch.setenv("OCR_ENGINE", engine)
    with patch("services.extraction_service.extract_pdf_with_docling") as docling, \
         patch("pytesseract.image_to_string") as tess:
        with pytest.raises(ImageTooLarge):
            extraction_service.extract_text_from_image_bytes(_png(10_000, 7_000))
    docling.assert_not_called()
    tess.assert_not_called()


def test_the_image_route_answers_413_for_a_bomb():
    from main import app

    client = TestClient(app)
    with patch("routes.extract.validate_lang", side_effect=lambda lang: lang):
        r = client.post("/api/extract/image",
                        files={"file": ("x.png", _png(10_000, 7_000), "image/png")})
    assert r.status_code == 413, r.text


# ── PDF page rendering ───────────────────────────────────────────────────────


def test_a_letter_page_renders_at_the_requested_scale():
    assert image_safety.safe_render_scale(612, 792, 2.0) == 2.0


def test_a_huge_page_is_rendered_under_the_pixel_budget():
    scale = image_safety.safe_render_scale(14_400, 14_400, 2.0)  # PDF's largest page
    assert scale < 2.0
    assert (14_400 * scale) * (14_400 * scale) <= image_safety.MAX_RENDER_PIXELS + 1


@pytest.mark.parametrize("w,h", [(0, 792), (612, -1), (float("inf"), 1), (10**9, 10**9)])
def test_degenerate_or_absurd_pages_are_refused(w, h):
    with pytest.raises(ImageTooLarge):
        image_safety.safe_render_scale(w, h)


def test_render_pdf_page_passes_the_clamped_scale():
    page = MagicMock()
    page.get_size.return_value = (14_400.0, 14_400.0)
    image_safety.render_pdf_page(page, scale=2)
    used = page.render.call_args.kwargs["scale"]
    assert used == image_safety.safe_render_scale(14_400, 14_400, 2)


def test_tesseract_pdf_ocr_renders_through_the_clamp():
    """A real 200 x 200 inch page through the real (sandboxed) renderer."""
    seen = []
    with patch("pytesseract.image_to_string", side_effect=lambda img, **kw: seen.append(img.size) or "t"):
        tesseract_backend.extract_text_from_pdf_ocr_impl(_pdf(*_page(b"", box=14_400)), max_pages=1)
    (w, h), = seen
    assert w * h <= image_safety.MAX_RENDER_PIXELS + 2 * w + 2 * h
    assert w < 14_400 * 2


# ── PDF streams (P6-U2) ──────────────────────────────────────────────────────
#
# A 3 MB PDF whose one content stream inflates to 3 GiB made pdfium abort the
# whole process. Two layers now: services/pdf_safety.py refuses decompression
# bombs before any parser runs, and services/pdf_sandbox.py renders every page
# in a child process capped by RLIMIT_AS, so what bytes cannot predict (dense
# operators, a stream reused as content) ends the child, never the server.

MiB = 1024 * 1024


def _pdf(*objs: bytes) -> bytes:
    """A PDF whose object N is ``objs[N - 1]`` (1 = catalog, 2 = pages)."""
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, obj in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + obj + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    out += b"".join(b"%010d 00000 n \n" % off for off in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
    return bytes(out)


def _page(contents: bytes, *, dict_extra: bytes = b"/Filter /FlateDecode", box: int = 612,
          more: tuple = (), page_extra: bytes = b"") -> tuple:
    """Catalog, pages, one page (object 3) whose /Contents is object 4."""
    return (
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %d %d] /Contents 4 0 R %s>>" % (box, box, page_extra),
        _stream(contents, dict_extra),
        *more,
    )


def _stream(data: bytes, dict_extra: bytes = b"/Filter /FlateDecode") -> bytes:
    return b"<< %s /Length %d >>\nstream\n%s\nendstream" % (dict_extra, len(data), data)


def _flate(inflated: int, unit: bytes = b" ", *, checksum: bool = True) -> bytes:
    """zlib data inflating to ``inflated`` bytes of ``unit``, built in
    milliseconds at any size: one 1 MiB block after a full flush (no
    back-references across it) repeated, so a 3 GiB stream is ~3 MB and
    nothing large is ever allocated building it."""
    plain = (unit * (MiB // len(unit) + 1))[:MiB]
    c = zlib.compressobj(9)
    head = c.compress(plain) + c.flush(zlib.Z_FULL_FLUSH)
    block = c.compress(plain) + c.flush(zlib.Z_FULL_FLUSH)
    n = max(1, inflated // MiB)
    adler = 1
    if checksum:
        for _ in range(n):
            adler = zlib.adler32(plain, adler)
    return head + block * (n - 1) + b"\x03\x00" + struct.pack(">I", adler)


def _bomb(inflated: int = 3 * 1024 * MiB) -> bytes:
    """The P6-U2 file: one page whose content stream is ``inflated`` blanks."""
    return _pdf(*_page(_flate(inflated, checksum=False)))


def test_the_flate_builder_makes_valid_zlib():
    assert zlib.decompress(_flate(3 * MiB, b"ab")) == (b"ab" * (MiB // 2 + 1))[:MiB] * 3


def test_the_3_gib_page_bomb_is_refused_without_inflating_it():
    import tracemalloc

    bomb = _bomb()
    assert len(bomb) < 4 * MiB  # 3 GiB of content in a ~3 MB upload
    tracemalloc.start()
    try:
        with pytest.raises(ImageTooLarge, match="decodes to more than 256 MB"):
            pdf_safety.check_pdf_streams(bomb)
        _, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    assert peak < 16 * MiB  # counted in 1 MiB chunks, never held


@pytest.mark.parametrize("engine", ["tesseract", "docling"])
def test_pdf_ocr_refuses_the_bomb_before_any_parser(engine, monkeypatch):
    from services import extraction_service

    monkeypatch.setenv("OCR_ENGINE", engine)
    with patch("services.extraction_service.extract_pdf_with_docling") as docling, \
         patch("services.extraction_service.SandboxedPdf") as sandbox_main, \
         patch("services.extraction_backends.tesseract_backend.SandboxedPdf") as sandbox_tess:
        with pytest.raises(ImageTooLarge):
            extraction_service.extract_text_from_pdf_ocr(_bomb())
    docling.assert_not_called()
    sandbox_main.assert_not_called()
    sandbox_tess.assert_not_called()


def test_an_upload_of_the_bomb_fails_cleanly():
    """The upload path: no native text, so the OCR fallback runs (and refuses)."""
    from services import extraction_service

    with pytest.raises(ImageTooLarge):
        extraction_service.extract_text_from_file(_bomb(), "notes.pdf", "application/pdf")


def test_the_pdf_route_answers_413_for_the_bomb():
    from main import app

    client = TestClient(app)
    with patch("routes.extract.validate_lang", side_effect=lambda lang: lang), \
         patch("routes.extract.read_within_limit", return_value=_bomb()):
        r = client.post("/api/extract/pdf?force_ocr=true",
                        files={"file": ("x.pdf", b"%PDF-1.4", "application/pdf")})
    assert r.status_code == 413, r.text
    assert r.json()["detail"] == "This file is too large to scan. Try a smaller image or page."


def _check_small(pdf: bytes) -> None:
    """The pre-flight with 1 MiB / 3 MiB caps, so each bomb below stays tiny."""
    pdf_safety.check_pdf_streams(pdf, max_stream=MiB, max_total=3 * MiB)


def _lzw_spaces(n: int) -> bytes:
    from pypdf._codecs._codecs import LzwCodec

    return LzwCodec().encode(b" " * n)


@pytest.mark.parametrize("dict_extra,data", [
    pytest.param(b"/Filter /FlateDecode", _flate(4 * MiB), id="flate"),
    pytest.param(b"/Filter /Fl", _flate(4 * MiB), id="abbreviated-name"),
    pytest.param(b"/Filter /Fl#61teDecode", _flate(4 * MiB), id="name-with-hex-escape"),
    pytest.param(b"/Filter [/FlateDecode /FlateDecode]", zlib.compress(_flate(4 * MiB)), id="flate-flate"),
    pytest.param(b"/Filter [/ASCIIHexDecode /FlateDecode]", _flate(4 * MiB).hex().encode() + b">",
                 id="hex-then-flate"),
    pytest.param(b"/Filter [/ASCII85Decode /FlateDecode]", base64.a85encode(_flate(4 * MiB)) + b"~>",
                 id="a85-then-flate"),
    pytest.param(b"/Filter /LZWDecode", _lzw_spaces(4 * MiB), id="lzw"),
    pytest.param(b"/Filter /RunLengthDecode", bytes([129, 32]) * (2 * MiB // 64) + b"\x80", id="run-length"),
    pytest.param(b"/Filter [/FlateDecode /DCTDecode]", _flate(4 * MiB), id="flate-before-an-image-codec"),
    pytest.param(b"/Filter 9 0 R", _flate(4 * MiB), id="indirect-filter-is-sniffed"),
    pytest.param(b"/Filter 9 0 R", zlib.compress(_flate(4 * MiB)), id="hidden-double-flate"),
])
def test_every_filter_chain_is_measured(dict_extra, data):
    pdf = _pdf(*_page(data, dict_extra=dict_extra))
    assert len(pdf) < MiB
    with pytest.raises(ImageTooLarge):
        _check_small(pdf)


def test_the_same_chains_under_the_cap_pass():
    for dict_extra, data in [
        (b"/Filter [/ASCIIHexDecode /FlateDecode]", zlib.compress(b"x" * 900_000).hex().encode() + b">"),
        (b"/Filter /LZWDecode", _lzw_spaces(900_000)),
        (b"/Filter /DCTDecode", b"\xff\xd8" + b"\0" * 5 * MiB),  # not inflated: already its size
        (b"", b"BT (unfiltered) Tj ET " * 200_000),  # no filter: nothing expands
    ]:
        _check_small(_pdf(*_page(data, dict_extra=dict_extra)))


def test_streams_together_past_the_total_are_refused():
    each = _stream(_flate(MiB))  # 1 MiB: at the per-stream cap, not over it
    pdf = _pdf(*_page(_flate(MiB), more=(each, each, each)))
    with pytest.raises(ImageTooLarge, match="streams decode to more than 3 MB"):
        _check_small(pdf)


def test_an_image_declaring_absurd_dimensions_is_refused_unread():
    image = _stream(b"\xff\xd8\xff", b"/Subtype /Image /Width 20000 /Height 20000 /Filter /DCTDecode")
    with pytest.raises(ImageTooLarge, match="20000x20000"):
        pdf_safety.check_pdf_streams(_pdf(*_page(b"", dict_extra=b"", more=(image,))))


def test_big_real_documents_pass_the_pre_flight():
    """Measured legitimate shapes, at their real sizes: 100 text pages; a
    300 dpi letter RGB page image (25 MB raw); an 8000 x 8000 RGB image (the
    64 MP photo ceiling, 192 MB raw); 30 pages of 25 MB page scans."""
    text = zlib.compress(b"BT /F1 10 Tf 40 700 Td (Lecture 4: the chain rule) Tj ET\n" * 120)
    pages = [_stream(text)] * 100
    pdf_safety.check_pdf_streams(_pdf(*_page(text, more=tuple(pages))))
    scan = b"/Subtype /Image /Width 2550 /Height 3300 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode"
    page_scan = _stream(_flate(2550 * 3300 * 3, b"\xf8\xf8\xf8"), scan)
    pdf_safety.check_pdf_streams(_pdf(*_page(b"", dict_extra=b"", more=(page_scan,) * 30)))
    photo = b"/Subtype /Image /Width 8000 /Height 8000 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode"
    pdf_safety.check_pdf_streams(_pdf(*_page(b"", dict_extra=b"", more=(_stream(_flate(8000 * 8000 * 3, b"\x80"), photo),))))


# The sandbox: real pdfium, in a real child process.


def test_the_sandbox_renders_a_real_page():
    with SandboxedPdf(_pdf(*_page(zlib.compress(b"0 0 1 rg 72 72 200 200 re f")))) as pdf:
        assert len(pdf) == 1
        image = pdf.render(0, scale=2)
    assert image.size == (1224, 1224)
    assert image.getpixel((300, 900)) == (0, 0, 255)  # the blue square, y flipped


def test_a_page_past_the_memory_cap_ends_the_child_not_this_process():
    """200 MiB of blank content: pdfium needs ~400 MB for it (measured), the
    pre-flight admits it, and a 256 MiB child cannot afford it."""
    pdf_bytes = _pdf(*_page(_flate(200 * MiB)))
    pdf_safety.check_pdf_streams(pdf_bytes)  # under the pre-flight's caps
    with SandboxedPdf(pdf_bytes, memory_limit=256 * MiB) as pdf:
        with pytest.raises(ImageTooLarge, match="more memory than a scan may use"):
            pdf.render(0)
        with pytest.raises(ImageTooLarge):
            pdf.render(0)  # the child is gone; every later page says so at once


def test_a_page_that_renders_too_long_is_cut_off():
    paths = _pdf(*_page(_flate(16 * MiB, b"1 1 m 2 2 l S\n")))
    with SandboxedPdf(paths, page_timeout=0.05) as pdf:
        with pytest.raises(ImageTooLarge, match="too long"):
            pdf.render(0)


def test_a_file_pdfium_cannot_open_is_unreadable_not_too_large():
    with pytest.raises(PdfUnreadable):
        SandboxedPdf(b"%PDF-1.4 this is not a pdf")


@pytest.mark.skipif(sys.platform != "linux", reason="RLIMIT_AS semantics")
def test_without_the_sandbox_pdfium_aborts_the_whole_process(tmp_path):
    """Why the sandbox exists: the same page rendered IN a process capped
    like the child kills that process outright (SIGABRT), no exception to
    catch. This is what happened to the server before."""
    path = tmp_path / "bomb.pdf"
    path.write_bytes(_pdf(*_page(_flate(200 * MiB))))
    script = (
        "import resource, sys; resource.setrlimit(resource.RLIMIT_AS, (256 << 20, 256 << 20))\n"
        "import pypdfium2 as pdfium\n"
        "from services.image_safety import render_pdf_page\n"
        f"render_pdf_page(pdfium.PdfDocument(open({str(path)!r}, 'rb').read())[0])\n"
        "print('survived')\n"
    )
    p = subprocess.run([sys.executable, "-c", script], cwd=Path(__file__).resolve().parents[1],
                       capture_output=True, text=True, timeout=60)
    assert "survived" not in p.stdout
    assert p.returncode < 0 or p.returncode > 1, (p.returncode, p.stderr[-300:])


def test_the_rescuers_render_in_the_sandbox():
    from services import extraction_service

    pdf_bytes = _pdf(*_page(zlib.compress(b"0 0 1 rg 72 72 200 200 re f")))
    seen = []
    result = extraction_service._rescue_flagged_pages(
        pdf_bytes, ["", ""], [0, 1], lambda png: seen.append(png[:8]) or "rescued", RuntimeError)
    assert result == (["rescued", ""], {0})  # page 1 does not exist: left alone
    assert seen == [b"\x89PNG\r\n\x1a\n"]


def test_docling_is_probed_in_the_sandbox_first(monkeypatch):
    """Docling renders with pdfium in THIS process: a page that would end
    the sandbox is refused before Docling sees it."""
    from services import extraction_service

    monkeypatch.setenv("OCR_ENGINE", "docling")
    monkeypatch.setattr(extraction_service, "_docling_package_installed", lambda: True)
    monkeypatch.setattr("services.pdf_sandbox.MEMORY_LIMIT_BYTES", 256 * MiB)
    with patch("services.extraction_service.extract_pdf_with_docling") as docling:
        with pytest.raises(ImageTooLarge):
            extraction_service.extract_text_from_pdf_ocr(_pdf(*_page(_flate(200 * MiB))))
    docling.assert_not_called()


# ── Office zips ──────────────────────────────────────────────────────────────


def _office_bomb(member: str) -> bytes:
    """A zip whose one member inflates past MAX_UNCOMPRESSED_BYTES (~200 KB on the wire)."""
    buf = io.BytesIO()
    chunk = b"\0" * (1024 * 1024)
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        with z.open(member, "w", force_zip64=True) as f:
            for _ in range(MAX_UNCOMPRESSED_BYTES // len(chunk) + 1):
                f.write(chunk)
    return buf.getvalue()


def test_a_docx_bomb_is_refused_before_mammoth_runs():
    bomb = _office_bomb("word/document.xml")
    assert len(bomb) < 2 * 1024 * 1024
    with patch("mammoth.extract_raw_text", side_effect=AssertionError("parsed")):
        with pytest.raises(ArchiveTooLarge):
            tesseract_backend.extract_text_from_docx_impl(bomb)


def test_a_pptx_with_too_many_parts_is_refused_before_python_pptx_runs():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("ppt/presentation.xml", b"")
        for i in range(MAX_ENTRIES):
            z.writestr(f"ppt/x{i}", b"")
    with patch("pptx.Presentation", side_effect=AssertionError("parsed")):
        with pytest.raises(ArchiveTooLarge, match="too many parts"):
            tesseract_backend.extract_text_from_pptx_impl(buf.getvalue())


# ── Office XML (P6-U1) ───────────────────────────────────────────────────────
#
# The 200 MB zip cap counts bytes; the parsers' memory follows XML elements.
# Measured: mammoth's minidom ~1 KB per tag (16 MB of `<w:p/>` -> 2.5 GB,
# 32 MB -> MemoryError at 4 GiB), python-pptx's lxml ~0.35 KB per tag.

_W = b'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
_CONTENT_TYPES = (
    b'<?xml version="1.0" encoding="UTF-8"?>'
    b'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    b'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    b'<Default Extension="xml" ContentType="application/xml"/>'
    b'<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-'
    b'officedocument.wordprocessingml.document.main+xml"/></Types>'
)
_RELS = (
    b'<?xml version="1.0" encoding="UTF-8"?>'
    b'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    b'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
    b'relationships/officeDocument" Target="word/document.xml"/></Relationships>'
)
#: One paragraph as Word writes it (run properties, revision ids).
_PARA = (
    b'<w:p w:rsidR="00A1B2C3" w:rsidRDefault="00D4E5F6"><w:pPr><w:spacing w:after="120"/></w:pPr>'
    b'<w:r w:rsidRPr="00112233"><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>'
    b'<w:sz w:val="22"/></w:rPr><w:t xml:space="preserve">The derivative of a function measures '
    b'the rate of change of its output with respect to its input. </w:t></w:r></w:p>'
)


def _docx(body: bytes, *, prolog: bytes = b'<?xml version="1.0" encoding="UTF-8"?>',
          extra: dict | None = None) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", _CONTENT_TYPES)
        z.writestr("_rels/.rels", _RELS)
        z.writestr("word/document.xml", prolog + b"<w:document " + _W + b"><w:body>" + body
                   + b"</w:body></w:document>")
        for name, data in (extra or {}).items():
            z.writestr(name, data)
    return buf.getvalue()


def _docx_bomb() -> bytes:
    """The P6-U1 shape at the smallest size that trips: 600k empty paragraphs
    (3.6 MB of XML, ~0.6 GB in mammoth) in a few KB."""
    return _docx(b"<w:p/>" * 600_000)


def test_a_docx_xml_bomb_passes_the_zip_cap_but_is_refused_before_mammoth():
    from services.archive_limits import check_zip_bounds

    bomb = _docx_bomb()
    assert len(bomb) < 50_000
    check_zip_bounds(bomb)  # the old guard: 3.6 MB is far under 200 MB
    with patch("mammoth.extract_raw_text", side_effect=AssertionError("parsed")):
        with pytest.raises(ArchiveTooLarge, match="too much markup"):
            tesseract_backend.extract_text_from_docx_impl(bomb)


def test_a_pptx_xml_bomb_is_refused_before_python_pptx():
    pptx_bytes = _pptx(slides=1)
    src = zipfile.ZipFile(io.BytesIO(pptx_bytes))
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for info in src.infolist():
            data = src.read(info)
            if info.filename == "ppt/slides/slide1.xml":
                head, sep, tail = data.partition(b"</a:p>")
                data = head + sep + b"<a:p/>" * (MAX_PPTX_MARKUP + 1_000) + tail
            z.writestr(info, data)
    with patch("pptx.Presentation", side_effect=AssertionError("parsed")):
        with pytest.raises(ArchiveTooLarge, match="too much markup"):
            tesseract_backend.extract_text_from_pptx_impl(buf.getvalue())


def test_an_xlsx_xml_bomb_is_refused_before_openpyxl():
    from services.flashcards import importing

    src = zipfile.ZipFile(io.BytesIO(_xlsx(rows=5)))
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for info in src.infolist():
            data = src.read(info)
            if info.filename == "xl/sharedStrings.xml":
                at = data.rindex(b"</sst>")
                data = data[:at] + b"<si><t>x</t></si>" * 200_000 + data[at:]
            z.writestr(info, data)
    with patch("openpyxl.load_workbook", side_effect=AssertionError("parsed")):
        with pytest.raises(ArchiveTooLarge, match="too much markup"):
            importing.parse_xlsx(buf.getvalue())


def _lie_about_size(archive: bytes, member: str, size: int) -> bytes:
    """``archive`` with ``member``'s uncompressed size rewritten to ``size`` in
    its local header AND the central directory (the data and CRC unchanged)."""
    out = bytearray(archive)
    name = member.encode()
    for sig, size_at, name_len_at, name_at in ((b"PK\x03\x04", 22, 26, 30), (b"PK\x01\x02", 24, 28, 46)):
        at = 0
        while (at := out.find(sig, at)) >= 0:
            (n,) = struct.unpack_from("<H", out, at + name_len_at)
            if out[at + name_at:at + name_at + n] == name:
                struct.pack_into("<I", out, at + size_at, size)
            at += 4
    return bytes(out)


def test_a_lying_zipinfo_file_size_is_refused():
    """A directory that says document.xml is 100 bytes, over 4 MB of data:
    the declared total passes the old check, and the streamed read does not."""
    from services.archive_limits import check_office_xml, check_zip_bounds

    honest = _docx(_PARA * 6_000)
    liar = _lie_about_size(honest, "word/document.xml", 100)
    with zipfile.ZipFile(io.BytesIO(liar)) as z:
        assert z.getinfo("word/document.xml").file_size == 100
    check_zip_bounds(liar, max_uncompressed=1000)
    with pytest.raises(ArchiveTooLarge, match="damaged"):
        check_office_xml(liar)


@pytest.mark.parametrize("prolog,body", [
    pytest.param(b'<?xml version="1.0"?><!DOCTYPE w [<!ENTITY p "<w:p/><w:p/>">]>', b"&p;" * 10,
                 id="dtd-entities"),
    pytest.param(b"", b"", id="utf16-bomb"),
    pytest.param(b"", b"", id="ucs4"),
])
def test_xml_tricks_are_refused(prolog, body, request):
    from services.archive_limits import check_office_xml

    case = request.node.callspec.id
    if case == "utf16-bomb":
        xml = ("<w:document><w:body>" + "<w:p/>" * 600_000 + "</w:body></w:document>").encode("utf-16")
        data = _docx(b"", extra={"word/document2.xml": xml})
    elif case == "ucs4":
        data = _docx(b"", extra={"word/document2.xml": "<w:document/>".encode("utf-32-be")})
    else:
        data = _docx(body, prolog=prolog)
    with pytest.raises(ArchiveTooLarge):
        check_office_xml(data)


def _pptx(slides: int) -> bytes:
    from pptx import Presentation

    prs = Presentation()
    for s in range(slides):
        slide = prs.slides.add_slide(prs.slide_layouts[1])
        slide.shapes.title.text = f"Lecture {s}: limits and continuity"
        body = slide.placeholders[1].text_frame
        for b in range(8):
            body.add_paragraph().text = f"Point {b}: a function is continuous where its limit equals its value"
    buf = io.BytesIO()
    prs.save(buf)
    return buf.getvalue()


def _xlsx(rows: int) -> bytes:
    import xlsxwriter

    buf = io.BytesIO()
    wb = xlsxwriter.Workbook(buf, {"in_memory": True})
    ws = wb.active if hasattr(wb, "active") else wb.add_worksheet()
    for r in range(rows):
        ws.write(r, 0, f"What is the derivative of x^{r}?")
        ws.write(r, 1, f"{r} x^{r - 1}, by the power rule {r}")
    wb.close()
    return buf.getvalue()


def test_big_real_office_files_pass_and_parse():
    """Measured legitimate shapes: a 2 MB Word body (~250 pages, 74k tags),
    a 300-slide deck, a 10,000-card sheet (the import's own maximum)."""
    from services.archive_limits import check_office_xml
    from services.flashcards import importing

    docx_bytes = _docx(_PARA * 5_000, extra={"word/media/image1.png": b"\x89PNG" + b"<" * 2_000_000})
    check_office_xml(docx_bytes)  # media is not XML: its '<' bytes do not count
    assert "rate of change" in tesseract_backend.extract_text_from_docx_impl(_docx(_PARA * 200))
    deck = _pptx(slides=300)
    check_office_xml(deck)
    assert "Lecture 299" in tesseract_backend.extract_text_from_pptx_impl(deck)
    assert len(importing.parse_xlsx(_xlsx(rows=10_000))) == 10_000


# ── Docling: bounded input, bounded time ─────────────────────────────────────


class _SignatureConverter:
    """Docling 2.x's ``convert`` signature, recording what it is asked for."""

    def __init__(self):
        self.kwargs = None

    def convert(self, source, headers=None, raises_on_error=True, max_num_pages=None,
                max_file_size=None, page_range=None):
        self.kwargs = {"max_num_pages": max_num_pages, "max_file_size": max_file_size,
                       "page_range": page_range}
        doc = MagicMock()
        doc.pages = {}
        doc.tables = []
        doc.export_to_markdown = MagicMock(return_value="text")
        return types.SimpleNamespace(document=doc)


@pytest.fixture
def fake_docling_stream(monkeypatch):
    base_models = types.ModuleType("docling.datamodel.base_models")
    base_models.DocumentStream = lambda name, stream: MagicMock()
    for name in ("docling", "docling.datamodel"):
        monkeypatch.setitem(sys.modules, name, types.ModuleType(name))
    monkeypatch.setitem(sys.modules, "docling.datamodel.base_models", base_models)


def test_docling_converts_only_the_pages_it_will_use(fake_docling_stream):
    conv = _SignatureConverter()
    with patch.object(docling_backend, "_get_converter", return_value=conv):
        docling_backend.extract_pdf_with_docling(b"%PDF-1.4", max_pages=7)
    assert conv.kwargs == {
        "page_range": (1, 7),
        "max_num_pages": docling_backend.MAX_NUM_PAGES,
        "max_file_size": docling_backend.MAX_FILE_BYTES,
    }


def test_an_older_docling_gets_only_the_bounds_it_knows():
    class Old:
        def convert(self, source, max_num_pages=None):
            pass

    assert docling_backend._convert_kwargs(Old(), 5) == {
        "max_num_pages": docling_backend.MAX_NUM_PAGES,
    }


def test_docling_refuses_an_oversize_pdf_before_converting(fake_docling_stream, monkeypatch):
    monkeypatch.setattr(docling_backend, "MAX_FILE_BYTES", 10)
    with patch.object(docling_backend, "_get_converter") as get:
        with pytest.raises(ValueError):
            docling_backend.extract_pdf_with_docling(b"%PDF-" + b"x" * 20)
    get.assert_not_called()


def test_the_docling_size_bound_never_refuses_a_route_capped_upload():
    from routes.documents import MAX_FILE_SIZE

    assert docling_backend.MAX_FILE_BYTES > MAX_FILE_SIZE


def test_the_converter_is_built_with_a_document_timeout(monkeypatch):
    seen = {}

    class Options:
        document_timeout = None

    class PdfFormatOption:
        def __init__(self, pipeline_options):
            seen["options"] = pipeline_options

    def DocumentConverter(format_options=None):
        seen["format_options"] = format_options
        return "converter"

    mods = {
        "docling": types.ModuleType("docling"),
        "docling.datamodel": types.ModuleType("docling.datamodel"),
        "docling.datamodel.base_models": types.ModuleType("docling.datamodel.base_models"),
        "docling.datamodel.pipeline_options": types.ModuleType("docling.datamodel.pipeline_options"),
        "docling.document_converter": types.ModuleType("docling.document_converter"),
    }
    mods["docling.datamodel.base_models"].InputFormat = types.SimpleNamespace(PDF="pdf")
    mods["docling.datamodel.pipeline_options"].PdfPipelineOptions = Options
    mods["docling.document_converter"].PdfFormatOption = PdfFormatOption
    for name, mod in mods.items():
        monkeypatch.setitem(sys.modules, name, mod)

    assert docling_backend._build_converter(DocumentConverter) == "converter"
    assert seen["options"].document_timeout == docling_backend.DOCUMENT_TIMEOUT_S
    assert list(seen["format_options"]) == ["pdf"]


# ── Tesseract language ───────────────────────────────────────────────────────


@pytest.fixture
def installed(monkeypatch):
    tesseract_backend.reset_language_cache()
    monkeypatch.setattr(tesseract_backend, "_installed_langs", frozenset({"eng", "fra", "chi_sim"}))
    yield
    tesseract_backend.reset_language_cache()


@pytest.mark.usefixtures("installed")
@pytest.mark.parametrize("lang", ["eng", "eng+fra", "chi_sim"])
def test_installed_languages_pass(lang):
    assert tesseract_backend.validate_lang(lang) == lang


@pytest.mark.usefixtures("installed")
@pytest.mark.parametrize("lang", [
    "", "deu", "../../tmp/evil", "eng --oem 0", "eng+fra+chi_sim+eng", "eng+", "e",
])
def test_anything_else_is_refused(lang):
    with pytest.raises(ValueError):
        tesseract_backend.validate_lang(lang)


@pytest.mark.usefixtures("installed")
@pytest.mark.parametrize("path,files", [
    ("/api/extract/pdf", {"file": ("d.pdf", b"%PDF-1.4 hi", "application/pdf")}),
    ("/api/extract/image", {"file": ("i.png", b"\x89PNG\r\n\x1a\n x", "image/png")}),
])
def test_the_routes_refuse_an_uninstalled_language_before_any_ocr(path, files):
    from main import app

    client = TestClient(app)
    with patch("routes.extract.extract_text_from_pdf_native") as native, \
         patch("routes.extract.extract_text_from_image_bytes") as image:
        r = client.post(f"{path}?lang=../../tmp/evil", files=files)
    assert r.status_code == 400
    assert r.json()["detail"] == "Unsupported OCR language."
    native.assert_not_called()
    image.assert_not_called()


# ── code review of #980 ─────────────────────────────────────────────────────


@pytest.mark.parametrize("unit", [b"stream\n", b"stream\nendstream\n",
                                  b"1 0 obj<</Filter/FlateDecode>>stream\nendstream\n"])
def test_the_pdf_stream_scan_is_linear(unit):
    """A few MB of `stream` tokens used to cost minutes to hours of CPU before
    any limit applied (each token re-scanned to the end of the file and back
    through a 64 KB window). One pass now: 4 MB in well under a few seconds."""
    import time
    data = b"%PDF-1.4\n" + unit * (4 * 1024 * 1024 // len(unit))
    started = time.monotonic()
    pdf_safety.check_pdf_streams(data)
    assert time.monotonic() - started < 5


def test_the_sandbox_waits_on_descriptors_past_1024():
    """`select.select` raises for a descriptor >= FD_SETSIZE, which a busy
    server process reaches; then every PDF would fail to open."""
    import os
    import resource
    import selectors
    from services.pdf_sandbox import _ready

    soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
    if hard != resource.RLIM_INFINITY and hard < 1100:
        pytest.skip("cannot open a descriptor past 1024 here")
    resource.setrlimit(resource.RLIMIT_NOFILE, (max(soft, 1100), hard))
    r, w = os.pipe()
    hr, hw = os.dup2(r, 1050), os.dup2(w, 1051)
    try:
        assert _ready(hw, selectors.EVENT_WRITE, 1.0)
        assert not _ready(hr, selectors.EVENT_READ, 0.05)
        os.write(hw, b"x")
        assert _ready(hr, selectors.EVENT_READ, 1.0)
    finally:
        for fd in (r, w, hr, hw):
            os.close(fd)
        resource.setrlimit(resource.RLIMIT_NOFILE, (soft, hard))


def test_an_svg_image_with_a_doctype_does_not_refuse_the_document():
    """Media parts are copied through untouched and never parsed as XML, and
    an SVG from a design tool often carries `<!DOCTYPE svg ...>`."""
    from services.archive_limits import check_office_xml

    svg = (b'<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" '
           b'"http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"><svg/>')
    check_office_xml(_docx(b"<w:p/>", extra={"word/media/image1.svg": svg}))
    # A DTD in a part the parser DOES read is still refused.
    with pytest.raises(ArchiveTooLarge):
        check_office_xml(_docx(b"<w:p/>", extra={"word/footnotes.xml": svg}))
