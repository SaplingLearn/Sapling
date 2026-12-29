"""Audit 12-03, phase 5: uploads and parsers.

Each strict xfail asserts the SAFE behaviour for one confirmed finding and
flips to XPASS (a CI failure) the moment the code is fixed; remove the marker
then. The findings, their range captures and the browser check are in
``docs/security/audit-1203/phase-5-uploads-parsers.md``.

The SVG cases are pure-function tests of ``services.storage_service``. Every
payload below was also sent through ``POST /api/admin/achievements/{id}/icon``
on the security range and, where the range's bucket took it, opened in
Chromium: the ones marked "runs" executed script on the Storage origin when
the object URL was opened directly, and did nothing inside ``<img>``.
"""
import codecs

import pytest
from fastapi import HTTPException

SVG_OPEN = (b'<svg xmlns="http://www.w3.org/2000/svg" '
            b'xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64">')
SVG_CLOSE = b"</svg>"
XHTML = b'xmlns:h="http://www.w3.org/1999/xhtml"'
SCRIPT_DOC = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
              "<script>alert(document.domain)</script></svg>")


def _svg(inner: bytes) -> bytes:
    return SVG_OPEN + inner + SVG_CLOSE


def _refused(svg: bytes) -> bool:
    from services.storage_service import validate_icon
    try:
        validate_icon(svg, "image/svg+xml")
    except HTTPException as exc:
        assert exc.status_code == 400
        return True
    return False


# ── controls: what the filter does refuse today (these pass) ────────────────


@pytest.mark.parametrize("svg", [
    SCRIPT_DOC.encode(),
    _svg(b'<foreignObject><body xmlns="http://www.w3.org/1999/xhtml"/></foreignObject>'),
    SVG_OPEN[:-1] + b' onload="alert(1)">' + SVG_CLOSE,
    _svg(b'<a href="java&Tab;script:alert(1)"><rect/></a>'),
    b'<?xml-stylesheet type="text/xsl" href="https://x.example/a.xsl"?>' + _svg(b""),
    b'<!DOCTYPE svg [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;&a;">]>' + _svg(b"<text>&b;</text>"),
    _svg(b'<xi:include xmlns:xi="http://www.w3.org/2001/XInclude" href="file:///etc/passwd"/>'),
])
def test_control_the_plain_forms_are_refused(svg):
    assert _refused(svg)


def test_control_an_ordinary_icon_is_accepted():
    assert not _refused(_svg(b'<style>.a{fill:url(#g)}</style><rect class="a" width="64" height="64"/>'))


# ── AUD-P5-01: script the tag-name pattern does not see ─────────────────────


@pytest.mark.parametrize("svg", [
    # runs: the prefix is bound to the SVG namespace, so this IS an SVG <script>
    b'<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg" '
    b'viewBox="0 0 64 64"><s:script>alert(document.domain)</s:script></svg>',
    # runs: an XHTML <script> inside an SVG document
    _svg(b"<h:script " + XHTML + b">alert(document.domain)</h:script>"),
    # runs: a srcdoc frame is same-origin with the document that holds it
    _svg(b"<h:iframe " + XHTML + b' srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;"/>'),
    # runs: the browser drops the escape sequence while decoding, leaving <script>
    b'<?xml version="1.0" encoding="ISO-2022-JP"?>'
    + _svg(b"<scr\x1b(Bipt>alert(document.domain)</scr\x1b(Bipt>"),
], ids=["svg-prefix-script", "xhtml-prefix-script", "xhtml-iframe-srcdoc", "iso-2022-jp-escape"])
def test_aud_p5_01_an_svg_icon_with_hidden_script_is_refused(svg):
    assert _refused(svg)


@pytest.mark.parametrize("inner", [
    # redirects the tab on direct navigation (confirmed in Chromium)
    b"<h:meta " + XHTML + b' http-equiv="refresh" content="0;url=https://x.example/phish"/>',
    b"<h:form " + XHTML + b' action="https://x.example/c"><h:input name="password"/></h:form>',
    b"<h:embed " + XHTML + b' src="https://x.example/e"/>',
    b"<h:object " + XHTML + b' data="https://x.example/o"/>',
], ids=["meta-refresh", "form", "embed", "object"])
def test_aud_p5_01_an_svg_icon_with_embedded_html_is_refused(inner):
    assert _refused(_svg(inner))


# ── AUD-P5-02: UTF-16 / UTF-32 never reach the active-content patterns ──────


@pytest.mark.parametrize("svg", [
    codecs.BOM_UTF16_LE + SCRIPT_DOC.encode("utf-16-le"),
    codecs.BOM_UTF16_BE + SCRIPT_DOC.encode("utf-16-be"),
    ('<?xml version="1.0" encoding="UTF-16LE"?>' + SCRIPT_DOC).encode("utf-16-le"),
    ('<?xml version="1.0" encoding="UTF-16BE"?>' + SCRIPT_DOC).encode("utf-16-be"),
    codecs.BOM_UTF32_LE + SCRIPT_DOC.encode("utf-32-le"),
], ids=["utf16le-bom", "utf16be-bom", "utf16le-decl", "utf16be-decl", "utf32le-bom"])
def test_aud_p5_02_the_active_content_check_itself_sees_utf16_script(svg):
    """Today these uploads are refused only because the square-viewBox check
    cannot find ``<svg`` in the bytes. The check that exists to find script
    must find it, whatever the document's encoding."""
    from services.storage_service import _svg_has_active_content
    assert _svg_has_active_content(svg)


def test_aud_p5_02_utf16_is_refused_by_the_active_content_check_not_by_accident():
    """Before the fix only the square-viewBox check refused this file, because
    it could not find ``<svg`` in UTF-16 bytes. Now the decoded document is
    read, and the refusal names the script element it found."""
    from services.storage_service import validate_icon
    svg = codecs.BOM_UTF16_LE + SCRIPT_DOC.encode("utf-16-le")
    with pytest.raises(HTTPException) as exc:
        validate_icon(svg, "image/svg+xml")
    assert "<script>" in exc.value.detail


def test_aud_p5_02_a_clean_utf16_icon_is_still_refused_as_not_utf8():
    """Decoding UTF-16/32 lets the check see into the file; storing it is
    another matter. A browser and Python may not agree on anything but UTF-8
    (Blink has no UTF-32 decoder at all), so only UTF-8 is kept."""
    clean = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
             '<rect width="64" height="64"/></svg>')
    for svg in (codecs.BOM_UTF16_LE + clean.encode("utf-16-le"),
                codecs.BOM_UTF32_BE + clean.encode("utf-32-be")):
        from services.storage_service import _svg_has_active_content
        assert not _svg_has_active_content(svg)
        assert _refused(svg)


# ── AUD-P5-03: CSS url() reaches other hosts ────────────────────────────────


@pytest.mark.parametrize("inner", [
    b'<style>@import url("https://x.example/a.css");</style>',
    b'<style>@import "https://x.example/a.css";</style>',
    b'<rect width="64" height="64" style="fill:url(https://x.example/p.svg#g)"/>',
    b'<rect width="64" height="64" filter="url(https://x.example/f.svg#f)"/>',
    b'<rect width="64" height="64" fill="url(https://x.example/p.svg#g)"/>',
    b"<style>svg{background:url(https://x.example/track.png)}</style>",
    b"<style>@font-face{font-family:x;src:url(https://x.example/f.woff)}</style>",
], ids=["import-url", "import-string", "style-attr", "filter-attr", "fill-attr",
        "background", "font-face"])
def test_aud_p5_03_an_svg_icon_that_fetches_through_css_is_refused(inner):
    assert _refused(_svg(inner))


# ── AUD-P5-04: the icon is stored before the achievement is looked up ───────


def test_aud_p5_04_an_icon_for_no_achievement_writes_nothing(monkeypatch):
    """``achievement_id`` is a free-text path parameter that becomes the
    object name (``achievement-icons/<id>.svg``, upsert). On the range a
    made-up id stored the object and THEN answered 500 from the row update."""
    from models import AchievementIconBody
    from services.admin import achievements
    from services.admin.errors import AdminError

    written = []
    monkeypatch.setattr(achievements, "upload_achievement_icon",
                        lambda aid, data, ctype: written.append(aid) or "http://storage/x")

    class _NoSuchRow:
        def select(self, *a, **k):
            return []

        def update(self, *a, **k):
            return []

    monkeypatch.setattr(achievements, "table", lambda name: _NoSuchRow())
    monkeypatch.setattr(achievements, "log_admin_action", lambda **k: None)
    import base64
    body = AchievementIconBody(
        file_base64=base64.b64encode(_svg(b"")).decode(), content_type="image/svg+xml")
    with pytest.raises(AdminError):
        achievements.upload_icon("not-an-achievement", body, actor="admin")
    assert written == []


# ── AUD-P5-07: the Office pre-flight skips a part the parser will read ──────

_W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
_RELS = ('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
         '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"'
         ' Target="{target}"/></Relationships>')
_TYPES = ('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
          '<Default Extension="xml" ContentType="application/xml"/></Types>')


def _docx(main: bytes, target: str) -> bytes:
    """A .docx whose main document part is ``target`` (named by ``_rels/.rels``,
    which is how mammoth finds it). ``word/document.xml`` is a small decoy so
    the upload sniffer still calls the file a DOCX."""
    import io
    import zipfile

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", _TYPES)
        z.writestr("_rels/.rels", _RELS.format(target=target))
        if target != "word/document.xml":
            z.writestr("word/document.xml", f"<w:document {_W}><w:body/></w:document>")
        z.writestr(target, main)
    return buf.getvalue()


def _body(inner: str, prolog: str = "") -> bytes:
    return f'<?xml version="1.0"?>{prolog}<w:document {_W}><w:body>{inner}</w:body></w:document>'.encode()


def test_aud_p5_07_control_the_preflight_refuses_markup_in_the_usual_part():
    from services.archive_limits import MAX_XML_MARKUP, ArchiveTooLarge, check_office_xml
    with pytest.raises(ArchiveTooLarge):
        check_office_xml(_docx(_body("<w:p/>" * (MAX_XML_MARKUP + 10)), "word/document.xml"))


def test_aud_p5_07_control_mammoth_reads_the_part_the_relationship_names():
    """The premise of the finding: a main document under ``word/media/`` is
    read like any other, so "no Office parser reads media as XML" is false."""
    from services.extraction_service import extract_text_from_docx
    from services.upload_validation import DOCX, sniff_type
    data = _docx(_body("<w:p><w:r><w:t>HIDDEN-PART-CANARY</w:t></w:r></w:p>"), "word/media/document.xml")
    assert sniff_type(data) == DOCX
    assert "HIDDEN-PART-CANARY" in extract_text_from_docx(data)


@pytest.mark.parametrize("target", ["word/media/document.xml", "word/document.svg"])
def test_aud_p5_07_the_preflight_counts_the_part_mammoth_will_parse(target):
    from services.archive_limits import MAX_XML_MARKUP, ArchiveTooLarge, check_office_xml
    with pytest.raises(ArchiveTooLarge):
        check_office_xml(_docx(_body("<w:p/>" * (MAX_XML_MARKUP + 10)), target))


def test_aud_p5_07_the_preflight_refuses_a_dtd_in_the_part_mammoth_will_parse():
    from services.archive_limits import ArchiveTooLarge, check_office_xml
    prolog = '<!DOCTYPE d [<!ENTITY a "aaaa">]>'
    with pytest.raises(ArchiveTooLarge):
        check_office_xml(_docx(_body("<w:p><w:r><w:t>&a;</w:t></w:r></w:p>", prolog), "word/media/document.xml"))


# ── AUD-P5-08: /api/extract/* parses on the event loop ──────────────────────


def _on_event_loop() -> bool:
    import asyncio
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return False
    return True


@pytest.mark.parametrize("query", ["", "?force_ocr=true"], ids=["native", "ocr"])
def test_aud_p5_08_extract_pdf_parses_off_the_event_loop(query):
    """One slow PDF must cost one request, not every request the process is
    serving. On the range a 16 MB content stream held ``GET /api/health``
    for the whole parse."""
    from fastapi.testclient import TestClient

    import services.request_limits as request_limits
    from main import app

    seen = []

    def _parse(*args, **kwargs):
        seen.append(_on_event_loop())
        return "x" * 100, 1

    request_limits._rate_state.clear()
    with patch_extract(_parse):
        r = TestClient(app).post(
            f"/api/extract/pdf{query}",
            files={"file": ("doc.pdf", b"%PDF-1.4 hello world", "application/pdf")})
    assert r.status_code == 200
    assert seen == [False]


def test_aud_p5_08_extract_image_parses_off_the_event_loop():
    from unittest.mock import patch

    from fastapi.testclient import TestClient

    import services.request_limits as request_limits
    from main import app

    seen = []

    def _ocr(*args, **kwargs):
        seen.append(_on_event_loop())
        return "text"

    request_limits._rate_state.clear()
    with patch("routes.extract.extract_text_from_image_bytes", _ocr), \
         patch("routes.extract.validate_lang", lambda lang: lang):
        r = TestClient(app).post(
            "/api/extract/image",
            files={"file": ("img.png", b"\x89PNG\r\n\x1a\n payload", "image/png")})
    assert r.status_code == 200
    assert seen == [False]


def patch_extract(fn):
    from contextlib import ExitStack
    from unittest.mock import patch

    stack = ExitStack()
    stack.enter_context(patch("routes.extract.extract_text_from_pdf_native", fn))
    stack.enter_context(patch("routes.extract.extract_text_from_pdf_ocr", fn))
    # the box running the tests may have no Tesseract language pack
    stack.enter_context(patch("routes.extract.validate_lang", lambda lang: lang))
    return stack


# ── AUD-P5-09: PDF text extraction walks any content stream in the calling process ──

_PDF_LINE = b"BT /F1 12 Tf 72 720 Td (Recursion is when a function calls itself until it reaches a base case.) Tj ET\n"


def _pdf_with_content(content: bytes) -> bytes:
    """A one-page PDF whose page content is ``content``, Flate-compressed."""
    import zlib

    z = zlib.compress(content, 9)
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
        b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length %d /Filter /FlateDecode >>\nstream\n" % len(z) + z + b"\nendstream",
    ]
    out, offsets = b"%PDF-1.4\n", []
    for i, obj in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + obj + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    out += b"".join(b"%010d 00000 n \n" % o for o in offsets)
    return out + b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)


def _text_walks_in_this_process(pdf: bytes, monkeypatch) -> int:
    """How many times pypdf's page text walk ran in THIS process for ``pdf``.

    The walk itself is replaced by a counter, so the test never pays for it:
    on the range 16 MB of decoded operators took 74 s.
    """
    from pypdf import PageObject

    from services import extraction_service

    walks = []

    def _walk(self, *args, **kwargs):
        walks.append(1)
        return "Recursion is when a function calls itself until it reaches a base case. " * 3

    monkeypatch.setattr(PageObject, "extract_text", _walk)
    try:
        extraction_service.extract_text_from_file(pdf, "notes.pdf", "application/pdf")
    except Exception:  # noqa: BLE001 - a refusal is the outcome the fix produces
        pass
    return len(walks)


def test_aud_p5_09_control_an_ordinary_pdf_is_walked(monkeypatch):
    assert _text_walks_in_this_process(_pdf_with_content(_PDF_LINE * 3), monkeypatch) == 1


def test_aud_p5_09_a_huge_content_stream_is_not_walked_in_the_calling_process(monkeypatch):
    # 100 KB on disk, 32 MB of text operators once inflated.
    pdf = _pdf_with_content(_PDF_LINE * (32 * 1024 * 1024 // len(_PDF_LINE)))
    assert len(pdf) < 200_000
    assert _text_walks_in_this_process(pdf, monkeypatch) == 0


# ── AUD-P5-10: the PDF bomb pre-flight never returns on some CPython 3.13 patches ──
#
# pdf_safety._flate leaves its inner loop only when `unconsumed_tail` is empty.
# Older CPython 3.13 patch releases do not promise that at the end of a
# stream: on 3.13.11 (the uv-built interpreter of the security range and of
# any dev or E2E venv made the same way) a Decompress object that has hit a
# max_length limit once keeps handing back the bytes after the end of the
# zlib data as `unconsumed_tail`, with no output, for ever. Every PDF writer
# puts an end-of-line between the data and `endstream`, so there any Flate
# stream that inflates past 1 MiB (the loop's max_length) is enough.
#
# 3.13.18 (what `python:3.13-slim`, so the deployed image, and CI install
# today) and 3.14 return an empty tail, and the pre-flight returns. The loop
# is still wrong: it depends on the patch release for its exit.

_PDF_PATH_OP = b"0 0 m 600 700 l 10 700 l 600 10 l S\n"


def _runtime_keeps_the_tail_after_the_stream_ends() -> bool:
    """Whether this interpreter's zlib keeps a tail after the end of a stream.

    Seen: yes on CPython 3.13.11, no on 3.13.18 and 3.14.10."""
    import zlib

    d = zlib.decompressobj()
    d.decompress(zlib.compress(b"a" * (3 << 20), 9) + b"\n", 1 << 20)
    for _ in range(8):
        if not d.unconsumed_tail:
            return False
        d.decompress(d.unconsumed_tail, 1 << 20)
    return bool(d.unconsumed_tail)


def test_aud_p5_10_control_a_small_stream_passes_the_preflight():
    from services.pdf_safety import check_pdf_streams

    check_pdf_streams(_pdf_with_content(_PDF_PATH_OP * 100))


def test_aud_p5_10_the_inflate_loop_stops_when_the_stream_has_ended(monkeypatch):
    from services import pdf_safety

    class _EndedWithLeftover:
        """What CPython 3.13.11's Decompress looks like after a stream that
        hit max_length once and is followed by one more byte."""

        eof = True
        unconsumed_tail = b"\n"
        unused_data = b"\n"

        def __init__(self):
            self.calls = 0

        def decompress(self, data, max_length=0):
            self.calls += 1
            if self.calls == 1:
                return b"x" * 16
            assert self.calls < 50, "still calling decompress 50 times after the stream ended"
            return b""

    class _Zlib:
        error = pdf_safety.zlib.error

        @staticmethod
        def decompressobj():
            return _EndedWithLeftover()

    monkeypatch.setattr(pdf_safety, "zlib", _Zlib)
    assert b"".join(pdf_safety._flate(iter([b"compressed"]))) == b"x" * 16


def test_aud_p5_10_the_preflight_returns_for_a_two_megabyte_stream():
    import os
    import subprocess
    import sys

    pdf = _pdf_with_content(_PDF_PATH_OP * (2 * 1024 * 1024 // len(_PDF_PATH_OP)))
    assert len(pdf) < 10_000
    code = ("import sys; from services.pdf_safety import check_pdf_streams; "
            "check_pdf_streams(sys.stdin.buffer.read()); print('returned')")
    backend = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    try:
        done = subprocess.run([sys.executable, "-c", code], input=pdf, capture_output=True,
                              cwd=backend, timeout=8, check=False)
    except subprocess.TimeoutExpired:
        pytest.fail("check_pdf_streams was still running after 8 s")
    assert done.stdout.strip() == b"returned", done.stderr[-300:]


# ── regressions and negatives for the fixes (AUD-P5-01..04, -07, -09) ───────


@pytest.mark.parametrize("svg", [
    # Inkscape: editor namespaces, sodipodi:namedview, RDF metadata
    b'<?xml version="1.0" encoding="UTF-8" standalone="no"?>'
    b'<svg xmlns="http://www.w3.org/2000/svg" xmlns:svg="http://www.w3.org/2000/svg" '
    b'xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" '
    b'xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" '
    b'xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:cc="http://creativecommons.org/ns#" '
    b'xmlns:dc="http://purl.org/dc/elements/1.1/" width="64" height="64" viewBox="0 0 64 64" '
    b'version="1.1" id="svg1" inkscape:version="1.3" sodipodi:docname="badge (2).svg">'
    b'<sodipodi:namedview id="nv" pagecolor="#ffffff" inkscape:zoom="8"/>'
    b'<metadata><rdf:RDF><cc:Work rdf:about=""><dc:format>image/svg+xml</dc:format></cc:Work></rdf:RDF></metadata>'
    b'<g inkscape:label="Layer 1" inkscape:groupmode="layer" id="layer1">'
    b'<path style="fill:#ffcc00;stroke:#000;stroke-width:2" d="M32 4 60 60H4Z" sodipodi:nodetypes="cccc"/>'
    b'</g></svg>',
    # Illustrator: the standard DOCTYPE, xml:space, enable-background, a style sheet
    b'<?xml version="1.0" encoding="utf-8"?>'
    b'<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">'
    b'<svg version="1.1" id="Layer_1" xmlns="http://www.w3.org/2000/svg" '
    b'xmlns:xlink="http://www.w3.org/1999/xlink" x="0px" y="0px" viewBox="0 0 64 64" '
    b'style="enable-background:new 0 0 64 64;" xml:space="preserve">'
    b'<style type="text/css">.st0{fill:#2E7D32;}.st1{fill:url(#SVGID_1_);}</style>'
    b'<linearGradient id="SVGID_1_" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="64" y2="64">'
    b'<stop offset="0" style="stop-color:#FFFFFF"/><stop offset="1" style="stop-color:#000000"/></linearGradient>'
    b'<circle class="st0" cx="32" cy="32" r="30"/><rect class="st1" x="16" y="16" width="32" height="32"/></svg>',
    # Figma: clip paths, filters, a data-name, a transform
    b'<svg width="64" height="64" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">'
    b'<g clip-path="url(#clip0)" filter="url(#f0)" data-name="Badge">'
    b'<rect width="64" height="64" rx="12" fill="#5B5BD6" transform="rotate(45 32 32)"/></g>'
    b'<defs><clipPath id="clip0"><rect width="64" height="64" fill="white"/></clipPath>'
    b'<filter id="f0" x="0" y="0" width="64" height="64" filterUnits="userSpaceOnUse" '
    b'color-interpolation-filters="sRGB"><feFlood flood-opacity="0" result="BackgroundImageFix"/>'
    b'<feGaussianBlur stdDeviation="2"/><feOffset dy="2"/></filter></defs></svg>',
    # an animated badge: SMIL and CSS keyframes, symbols reused through <use>
    b'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64">'
    b'<style>@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}'
    b'.s{animation:spin 2s linear infinite;transform-origin:center}@media (prefers-reduced-motion){.s{animation:none}}</style>'
    b'<symbol id="star" viewBox="0 0 10 10"><polygon points="5,0 6,4 10,4 7,6 8,10 5,7 2,10 3,6 0,4 4,4"/></symbol>'
    b'<use xlink:href="#star" href="#star" class="s" width="64" height="64"/>'
    b'<circle cx="32" cy="32" r="4"><animate attributeName="r" values="4;8;4" dur="1s" repeatCount="indefinite"/></circle>'
    b'<text x="32" y="60" text-anchor="middle" font-family="Inter, sans-serif">Streak &#x2014; 7</text></svg>',
    # a UTF-8 BOM and an inline raster
    codecs.BOM_UTF8 + _svg(b'<image href="data:image/webp;base64,UklGRg==" width="64" height="64"/>'),
], ids=["inkscape", "illustrator", "figma", "animated", "bom-raster"])
def test_ordinary_design_tool_icons_still_pass(svg):
    from services.storage_service import validate_icon
    validate_icon(svg, "image/svg+xml")


@pytest.mark.parametrize("svg", [
    # script hidden inside an editor-namespace element is still script
    _svg(b'<s:x xmlns:s="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"><script>alert(1)</script></s:x>'),
    # MathML, XInclude-free but foreign
    _svg(b'<m:math xmlns:m="http://www.w3.org/1998/Math/MathML"/>'),
    # links, even internal ones: icons do not navigate
    _svg(b'<a href="#x"><rect width="1" height="1"/></a>'),
    # an unknown attribute, xml:base, an xlink:show
    _svg(b'<rect width="1" height="1" formaction="https://x.example"/>'),
    _svg(b'<g xml:base="https://x.example/"><rect width="1" height="1"/></g>'),
    _svg(b'<use xlink:href="#a" xlink:show="new"/>'),
    # CSS that fetches without url(), or hides url() behind an escape
    b"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'>"
    b"<style>svg{background:image-set('https://x.example/a.png' 1x)}</style></svg>",
    _svg(b"<style>svg{background:u\\72l(https://x.example/a.png)}</style>"),
    _svg(b'<rect width="1" height="1" cursor="url(https://x.example/c.cur), auto"/>'),
    _svg(b'<rect width="1" height="1" style="@import url(#a)"/>'),
    # an animation that fetches through its values
    _svg(b'<rect width="1" height="1"><animate attributeName="fill" values="url(https://x.example/p#g)"/></rect>'),
    # a doctype from somewhere else, a stray entity, an unbound prefix, not XML at all
    b'<!DOCTYPE svg SYSTEM "https://x.example/svg.dtd">' + _svg(b""),
    _svg(b"<text>&nbsp;</text>"),
    _svg(b"<x:rect/>"),
    b"<svg viewBox='0 0 64 64'><rect",
    # windows-1252 bytes (an e-acute) with no declaration: not UTF-8
    _svg(b"<title>caf\xe9</title>"),
], ids=["inert-hides-script", "mathml", "link", "unknown-attr", "xml-base", "xlink-show",
        "image-set", "css-escape", "cursor-url", "at-rule-in-style-attr", "animate-values-url",
        "system-doctype", "undeclared-entity", "unbound-prefix", "truncated", "latin1"])
def test_more_svg_forms_that_could_run_fetch_or_mislead_are_refused(svg):
    assert _refused(svg)


def test_the_icon_object_is_named_by_the_canonical_uuid(monkeypatch):
    """AUD-P5-04: the object name is the parsed UUID, not the path text."""
    import base64

    from models import AchievementIconBody
    from services.admin import achievements

    written = []
    monkeypatch.setattr(achievements, "upload_achievement_icon",
                        lambda aid, data, ctype: written.append(aid) or "http://storage/x")

    class _Row:
        def select(self, *a, **k):
            return [{"id": "x"}]

        def update(self, *a, **k):
            return []

    monkeypatch.setattr(achievements, "table", lambda name: _Row())
    monkeypatch.setattr(achievements, "log_admin_action", lambda **k: None)
    body = AchievementIconBody(file_base64=base64.b64encode(_svg(b"")).decode(),
                               content_type="image/svg+xml")
    achievements.upload_icon("{0A0B0C0D-0000-4000-8000-00000000000E}", body, actor="admin")
    assert written == ["0a0b0c0d-0000-4000-8000-00000000000e"]


def _docx_with_rels(doc_rels: str, extra: dict) -> bytes:
    import io
    import zipfile

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", _TYPES)
        z.writestr("_rels/.rels", _RELS.format(target="word/document.xml"))
        z.writestr("word/document.xml", _body("<w:p><w:r><w:t>Lecture 1</w:t></w:r></w:p>"))
        z.writestr("word/_rels/document.xml.rels",
                   '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/'
                   'package/2006/relationships">' + doc_rels + "</Relationships>")
        for name, data in extra.items():
            z.writestr(name, data)
    return buf.getvalue()


_REL = ('<Relationship Id="{id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
        'relationships/{kind}" Target="{target}"/>')


def test_aud_p5_07_a_logo_svg_with_a_doctype_in_media_still_passes():
    """Code review of #980: a design tool's SVG carries a DOCTYPE. Named as an
    image, it is media nobody parses as XML, so it is still not read."""
    from services.archive_limits import check_office_xml
    svg = (b'<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" '
           b'"http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"><svg/>')
    check_office_xml(_docx_with_rels(
        _REL.format(id="rId1", kind="image", target="media/image1.svg")
        + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
          'relationships/hyperlink" Target="https://example.edu/syllabus" TargetMode="External"/>',
        {"word/media/image1.svg": svg, "word/media/image2.png": b"\x89PNG" + b"<" * 600_000}))


@pytest.mark.parametrize("kind", ["styles", "footnotes", "numbering", "comments"])
def test_aud_p5_07_a_part_mammoth_reads_from_media_is_checked(kind):
    """The main document's own relationships name the parts mammoth parses;
    one placed under media/ (or named .svg) is checked like any other."""
    from services.archive_limits import ArchiveTooLarge, check_office_xml
    dtd = b'<?xml version="1.0"?><!DOCTYPE d [<!ENTITY a "aaaa">]><w:styles ' + _W.encode() + b"/>"
    with pytest.raises(ArchiveTooLarge, match="DTD"):
        check_office_xml(_docx_with_rels(
            _REL.format(id="rId1", kind=kind, target="media/../media/part.svg"),
            {"word/media/part.svg": dtd}))


def test_aud_p5_07_a_rels_part_hidden_in_media_is_read_and_counted():
    from services.archive_limits import ArchiveTooLarge, check_office_xml
    data = _docx(_body("<w:p/>" * 10), "word/media/document.xml")
    import io
    import zipfile
    buf = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as src, zipfile.ZipFile(buf, "w") as z:
        for info in src.infolist():
            z.writestr(info, src.read(info))
        z.writestr("word/media/_rels/document.xml.rels",
                   '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "a">]><Relationships/>')
    with pytest.raises(ArchiveTooLarge, match="DTD"):
        check_office_xml(buf.getvalue())


def test_aud_p5_07_real_pptx_and_xlsx_with_pictures_pass():
    import io

    import openpyxl
    from PIL import Image
    from pptx import Presentation
    from pptx.util import Inches

    from services.archive_limits import MAX_PPTX_MARKUP, MAX_XLSX_MARKUP, check_office_xml

    png = io.BytesIO()
    Image.new("RGB", (64, 64), "green").save(png, format="PNG")
    prs = Presentation()
    for n in range(20):
        slide = prs.slides.add_slide(prs.slide_layouts[1])
        slide.shapes.title.text = f"Lecture {n}"
        png.seek(0)
        slide.shapes.add_picture(png, Inches(1), Inches(1))
    deck = io.BytesIO()
    prs.save(deck)
    check_office_xml(deck.getvalue(), max_markup=MAX_PPTX_MARKUP)

    wb = openpyxl.Workbook()
    ws = wb.active
    for r in range(1, 500):
        ws.append([r, f"term {r}", f"definition {r}"])
    book = io.BytesIO()
    wb.save(book)
    check_office_xml(book.getvalue(), max_markup=MAX_XLSX_MARKUP)


def test_aud_p5_09_the_stream_preflight_runs_before_pypdf(monkeypatch):
    """A stream past the pre-flight's cap is refused before pypdf opens the
    file (the cap is lowered here so the test inflates only a few MB)."""
    from services import extraction_service, pdf_text
    from services.image_safety import ImageTooLarge

    opened = []
    monkeypatch.setattr(pdf_text, "_open", lambda data: opened.append(1))
    real = extraction_service.check_pdf_streams
    monkeypatch.setattr(extraction_service, "check_pdf_streams",
                        lambda data: real(data, max_stream=1024 * 1024))
    pdf = _pdf_with_content(_PDF_LINE * (2 * 1024 * 1024 // len(_PDF_LINE)))
    with pytest.raises(ImageTooLarge, match="decodes to more than 1 MB"):
        extraction_service.extract_text_from_pdf_native(pdf)
    assert opened == []


def test_aud_p5_09_mid_sized_content_is_walked_in_a_child_and_still_read(monkeypatch):
    """Past the in-process size, the text still comes back: from the child."""
    from services import extraction_service, pdf_text

    pdf = _pdf_with_content(_PDF_LINE * (300 * 1024 // len(_PDF_LINE)))
    assert _text_walks_in_this_process(pdf, monkeypatch) == 0
    monkeypatch.undo()
    text, pages = extraction_service.extract_text_from_pdf_native(pdf)
    assert pages == 1 and "Recursion is when a function calls itself" in text
    assert pdf_text.IN_PROCESS_WALK_BYTES < 300 * 1024 < pdf_text.MAX_WALK_BYTES


def _pdf_with_form(draws: int) -> bytes:
    """A page whose content draws one small form XObject ``draws`` times."""
    import zlib

    form = zlib.compress(_PDF_LINE * 20, 9)
    page = zlib.compress(b"/Fm0 Do\n" * draws, 9)
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
        b"/Resources << /Font << /F1 4 0 R >> /XObject << /Fm0 6 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length %d /Filter /FlateDecode >>\nstream\n" % len(page) + page + b"\nendstream",
        b"<< /Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> "
        b"/Length %d /Filter /FlateDecode >>\nstream\n" % len(form) + form + b"\nendstream",
    ]
    out, offsets = b"%PDF-1.4\n", []
    for i, obj in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + obj + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    out += b"".join(b"%010d 00000 n \n" % o for o in offsets)
    return out + b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)


def test_aud_p5_09_a_page_that_draws_forms_is_never_walked_in_process(monkeypatch):
    """Each ``Do`` re-walks the form: a few bytes of page content can ask
    for any amount of work (10,000 draws of a 2 KB form took 24 s), so a
    small size says nothing."""
    assert _text_walks_in_this_process(_pdf_with_form(draws=50), monkeypatch) == 0


def test_aud_p5_09_the_child_is_killed_at_the_deadline(monkeypatch):
    from services import extraction_service, pdf_text
    from services.image_safety import ImageTooLarge

    monkeypatch.setattr(pdf_text, "WALK_TIMEOUT_S", 0.5)
    with pytest.raises(ImageTooLarge, match="too long"):
        extraction_service.extract_text_from_pdf_native(_pdf_with_form(draws=20_000))


def test_aud_p5_09_a_refused_pdf_is_a_refusal_not_an_ocr_run(monkeypatch):
    """Scanning a page whose content is past the bound costs as much as
    walking it: the upload is refused, never handed to OCR."""
    from services import extraction_service
    from services.image_safety import ImageTooLarge

    monkeypatch.setattr(extraction_service, "extract_text_from_pdf_ocr",
                        lambda *a, **k: pytest.fail("OCR ran"))
    pdf = _pdf_with_content(_PDF_LINE * (9 * 1024 * 1024 // len(_PDF_LINE)))
    with pytest.raises(ImageTooLarge):
        extraction_service.extract_text_from_file(pdf, "notes.pdf", "application/pdf")


def test_aud_p5_09_an_unreadable_pdf_still_falls_back_to_ocr(monkeypatch):
    from services import extraction_service

    monkeypatch.setattr(extraction_service, "extract_text_from_pdf_ocr",
                        lambda *a, **k: ("scanned text", 1))
    assert extraction_service.extract_text_from_file(
        b"%PDF-1.4 not really", "notes.pdf", "application/pdf") == "scanned text"
