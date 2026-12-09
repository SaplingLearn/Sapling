import io
import re
from typing import List, Tuple

from pypdf import PdfReader

from services.archive_limits import MAX_PPTX_MARKUP, MAX_XLSX_MARKUP, check_office_xml
from services.image_safety import open_image
from services.pdf_sandbox import SandboxedPdf


#: One Tesseract language code ("eng", "chi_sim"); a request may join a few
#: with "+". The code names a traineddata file, so it is never passed on
#: unless Tesseract reports it installed.
_LANG_CODE = re.compile(r"^[A-Za-z][A-Za-z0-9_]{1,31}$")
MAX_OCR_LANGS = 3
_installed_langs: frozenset[str] | None = None


def reset_language_cache() -> None:
    """Forget the installed-language list (tests)."""
    global _installed_langs
    _installed_langs = None


def installed_languages() -> frozenset[str]:
    """The languages this Tesseract has (read once per process: installing a
    language pack means a new image, so a restart). When Tesseract cannot be
    asked, only ``eng`` (nothing is cached, so a later call asks again)."""
    global _installed_langs
    if _installed_langs is None:
        try:
            import pytesseract

            langs = frozenset(pytesseract.get_languages(config="")) - {"osd"}
        except Exception:
            return frozenset({"eng"})
        _installed_langs = langs or frozenset({"eng"})
    return _installed_langs


def validate_lang(lang: str) -> str:
    """``lang`` when every "+"-joined code is a well-formed, installed
    Tesseract language (at most MAX_OCR_LANGS); else ValueError."""
    parts = (lang or "").split("+")
    if len(parts) > MAX_OCR_LANGS or not all(_LANG_CODE.match(p) for p in parts):
        raise ValueError("unsupported OCR language")
    installed = installed_languages()
    if any(p not in installed for p in parts):
        raise ValueError("unsupported OCR language")
    return lang


def _clean_text(value: str) -> str:
    return "\n".join(line.rstrip() for line in value.splitlines()).strip()


def _preprocess_for_ocr(image):
    from PIL import ImageOps
    gray = ImageOps.grayscale(image)
    return ImageOps.autocontrast(gray)


def extract_text_from_image_bytes_impl(image_bytes: bytes, lang: str = "eng") -> str:
    try:
        import pytesseract
    except ImportError as e:
        raise RuntimeError(f"OCR library not installed: {e}") from e

    image = open_image(image_bytes)
    image = _preprocess_for_ocr(image)
    text = pytesseract.image_to_string(image, lang=lang, config="--psm 6")
    return _clean_text(text)


def extract_text_from_pdf_native_impl(pdf_bytes: bytes, max_pages: int = 50) -> Tuple[str, int]:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    page_count = min(len(reader.pages), max_pages)
    chunks: List[str] = []
    for i in range(page_count):
        chunks.append(reader.pages[i].extract_text() or "")
    return _clean_text("\n\n".join(chunks)), page_count


def extract_text_from_pdf_ocr_impl(
    pdf_bytes: bytes, max_pages: int = 20, lang: str = "eng"
) -> Tuple[str, int]:
    try:
        import pytesseract
    except ImportError as e:
        raise RuntimeError(f"OCR library not installed: {e}") from e

    # pdfium renders in a memory-capped child (P6-U2): a page that needs more
    # than a scan may use ends that process, not this one, as ImageTooLarge.
    with SandboxedPdf(pdf_bytes) as pdf:
        page_count = min(len(pdf), max_pages)
        chunks: List[str] = []
        for i in range(page_count):
            processed = _preprocess_for_ocr(pdf.render(i, scale=2))
            chunks.append(pytesseract.image_to_string(processed, lang=lang, config="--psm 6"))
    return _clean_text("\n\n".join(chunks)), page_count


def extract_text_from_docx_impl(file_bytes: bytes) -> str:
    import mammoth

    check_office_xml(file_bytes)  # a DOCX is a zip of XML: refuse a bomb before mammoth parses it
    result = mammoth.extract_raw_text(io.BytesIO(file_bytes))
    return _clean_text(result.value)


def extract_text_from_pptx_impl(file_bytes: bytes) -> str:
    from pptx import Presentation

    # A PPTX is a zip of XML, as above; lxml needs less per tag than mammoth.
    check_office_xml(file_bytes, max_markup=MAX_PPTX_MARKUP)
    prs = Presentation(io.BytesIO(file_bytes))
    chunks = []
    for slide in prs.slides:
        for shape in slide.shapes:
            if shape.has_text_frame:
                for para in shape.text_frame.paragraphs:
                    line = " ".join(run.text for run in para.runs).strip()
                    if line:
                        chunks.append(line)
    return _clean_text("\n".join(chunks))


#: Most text one workbook may yield, marker included. A sheet of raw data can
#: run far past what is worth sending to the document agents; the rest is cut.
MAX_XLSX_CHARS = 1_000_000
#: Most cells (an empty row counts as one) openpyxl may hand back across a
#: workbook. Row tuples are as wide as their last cell's column, so a few KB of
#: XML can name a cell at column XFD on every row; this bounds the work that
#: text never reaches. A real sheet is far under it.
MAX_XLSX_SCANNED_CELLS = 10_000_000
XLSX_TRUNCATED = "[spreadsheet truncated]"


class _XlsxOut:
    """The text lines so far, refusing any that would pass ``MAX_XLSX_CHARS``
    once the truncation marker is allowed for."""

    def __init__(self) -> None:
        self.lines: list[str] = []
        self.size = 0  # len("\n".join(self.lines))

    def fits(self, *new: str) -> bool:
        added = sum(len(x) + 1 for x in new) - (0 if self.lines else 1)
        return self.size + added + len(XLSX_TRUNCATED) + 1 <= MAX_XLSX_CHARS

    def add(self, *new: str) -> None:
        self.size += sum(len(x) + 1 for x in new) - (0 if self.lines else 1)
        self.lines.extend(new)

    def text(self, truncated: bool = False) -> str:
        return _clean_text("\n".join(self.lines + ([XLSX_TRUNCATED] if truncated else [])))


def _cell_text(value) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return " ".join(str(value).split())


def _row_line(row) -> str:
    cells = [_cell_text(v) for v in row]
    while cells and not cells[-1]:
        cells.pop()
    return " | ".join(cells)


def _xlsx_text(wb) -> str:
    out = _XlsxOut()
    scanned = 0
    for ws in wb.worksheets:
        # Ignore the sheet's declared <dimension>: openpyxl pads every row (and
        # every skipped row) to it, so a tiny file declaring A1:XFD1048576
        # would expand to billions of cells. Without it a row is as wide as
        # its own last cell and a skipped row is empty.
        ws.reset_dimensions()
        header = [f"Sheet: {ws.title}"] if not out.lines else ["", f"Sheet: {ws.title}"]
        for row in ws.iter_rows(values_only=True):
            scanned += max(len(row), 1)
            if scanned > MAX_XLSX_SCANNED_CELLS:
                return out.text(truncated=True)
            if not any(v is not None for v in row):
                continue
            line = _row_line(row)
            if not line:
                continue
            new = [*header, line]
            if not out.fits(*new):
                return out.text(truncated=True)
            out.add(*new)
            header = []
    return out.text()


def extract_text_from_xlsx_impl(file_bytes: bytes) -> str:
    """Every sheet's non-empty rows as text: a ``Sheet: <name>`` line, then one
    line per row with its cells joined by `` | ``. Cached formula values are
    read (``data_only``), never the formulas. Past ``MAX_XLSX_CHARS`` of text
    or ``MAX_XLSX_SCANNED_CELLS`` of cells the rest is cut and a marker line
    says so.
    """
    from openpyxl import load_workbook

    # An XLSX is a zip of XML, as above; read-only openpyxl streams the sheets.
    check_office_xml(file_bytes, max_markup=MAX_XLSX_MARKUP)
    wb = load_workbook(io.BytesIO(file_bytes), read_only=True, data_only=True)
    try:
        return _xlsx_text(wb)
    finally:
        wb.close()


def tesseract_available() -> Tuple[bool, str | None]:
    try:
        import pytesseract
        return True, str(pytesseract.get_tesseract_version())
    except Exception:
        return False, None
