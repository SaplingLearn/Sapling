"""
Unit tests for services/extraction_backends/*.

Coverage:
  - docling_backend — DocumentConverter is mocked; validates markdown parsing,
    frontmatter stripping, and fallback-page signal logic.
  - got_ocr_backend — native Transformers loaders are mocked to simulate both
    success and GotOcrUnavailableError paths.
  - tesseract_backend — relocated logic still works identically.
"""
import contextlib
import io
import os
import sys
import types
from unittest.mock import MagicMock, patch

import pytest

from services.extraction_backends import docling_backend, tesseract_backend
from services.extraction_backends.docling_backend import (
    DoclingUnavailableError,
    _detect_math_without_latex,
    _get_converter,
    _strip_frontmatter,
    _strip_image_placeholders,
    converter_retry_in,
    extract_pdf_with_docling,
    probe_converter,
    reset_converter_cache,
)


@pytest.fixture(autouse=True)
def _reset_docling_converter_cache():
    reset_converter_cache()
    yield
    reset_converter_cache()


class _InputFormat:
    PDF = "pdf"


@contextlib.contextmanager
def fake_docling(converter, *, pipeline_options=True):
    """Install a minimal `docling` package in sys.modules for the duration.

    The real Docling is worker-image-only (requirements-worker.txt; CI and the
    `api` image install requirements.lock, which deliberately leaves it out),
    so `patch("docling.document_converter.DocumentConverter")` cannot resolve
    its target there — it raises ModuleNotFoundError and the test can only ever
    run inside a worker image. Production reaches Docling through these four
    import sites and nothing else, so a fake providing exactly them exercises
    the same code paths everywhere.

    `pipeline_options=False` drops `docling.datamodel.pipeline_options`, which
    is the older-Docling path in `_build_converter`.
    """
    pkg = types.ModuleType("docling")
    pkg.__path__ = []  # a package, so submodule imports resolve
    datamodel = types.ModuleType("docling.datamodel")
    datamodel.__path__ = []
    base_models = types.ModuleType("docling.datamodel.base_models")
    base_models.InputFormat = _InputFormat
    base_models.DocumentStream = lambda name, stream: MagicMock()
    document_converter = types.ModuleType("docling.document_converter")
    document_converter.DocumentConverter = MagicMock(return_value=converter)
    document_converter.PdfFormatOption = MagicMock()
    modules = {
        "docling": pkg,
        "docling.datamodel": datamodel,
        "docling.datamodel.base_models": base_models,
        "docling.document_converter": document_converter,
    }
    if pipeline_options:
        opts = types.ModuleType("docling.datamodel.pipeline_options")
        opts.PdfPipelineOptions = MagicMock()
        modules["docling.datamodel.pipeline_options"] = opts
    with patch.dict(sys.modules, modules):
        yield document_converter.DocumentConverter
from services.extraction_backends.got_ocr_backend import (
    GotOcrUnavailableError,
    extract_page_with_got_ocr,
    reset_model_cache,
)


# ── Docling backend ──────────────────────────────────────────────────────────

class TestDoclingStripFrontmatter:
    def test_strips_yaml_frontmatter(self):
        md = "---\ntitle: x\n---\n# Heading"
        assert _strip_frontmatter(md) == "# Heading"

    def test_no_frontmatter_unchanged(self):
        assert _strip_frontmatter("# Heading") == "# Heading"

    def test_empty_string(self):
        assert _strip_frontmatter("") == ""


class TestDoclingImagePlaceholders:
    def test_strips_single_placeholder(self):
        assert _strip_image_placeholders("<!-- image -->") == ""

    def test_strips_placeholder_with_surrounding_text(self):
        result = _strip_image_placeholders("before\n\n<!-- image -->\n\nafter")
        assert "<!-- image -->" not in result
        assert "before" in result
        assert "after" in result

    def test_handles_no_placeholders(self):
        assert _strip_image_placeholders("plain text") == "plain text"


class TestDoclingMathDetection:
    @pytest.mark.parametrize("text,has_math", [
        pytest.param("x ≥ 0 and y ≠ 1", True, id="detects_unicode_math"),
        pytest.param("E = mc^2 for c_{0}", True, id="detects_superscript"),
        pytest.param("\\frac{a}{b}", False, id="latex_present_skips_fallback"),
        pytest.param("Hello world", False, id="plain_text_no_math"),
    ])
    def test_detects_math_without_latex(self, text, has_math):
        assert _detect_math_without_latex(text) is has_math


def _make_doc_mock(pages: dict, tables=None, page_markdowns: dict | None = None):
    """Build a mock Docling doc.

    pages: {page_no: placeholder} — drives the iteration order.
    page_markdowns: {page_no: md_str} returned by export_to_markdown(page_no=...).
    """
    doc = MagicMock()
    doc.pages = pages
    doc.tables = tables or []

    def export_to_markdown(page_no=None, **kwargs):
        if page_no is not None and page_markdowns and page_no in page_markdowns:
            return page_markdowns[page_no]
        if page_markdowns:
            return "\n\n".join(page_markdowns.values())
        return ""

    doc.export_to_markdown = MagicMock(side_effect=export_to_markdown)
    return doc


class TestExtractPdfWithDocling:
    def test_raises_when_docling_missing(self, monkeypatch):
        import sys
        monkeypatch.setitem(sys.modules, "docling.document_converter", None)
        with pytest.raises(DoclingUnavailableError):
            extract_pdf_with_docling(b"fake pdf")

    def test_returns_merged_markdown_and_metadata(self):
        page_mds = {1: "# Intro\n\nHello world " * 3, 2: "Short"}
        doc = _make_doc_mock(pages={1: object(), 2: object()}, page_markdowns=page_mds)
        result = MagicMock()
        result.document = doc

        converter = MagicMock()
        converter.convert = MagicMock(return_value=result)

        with fake_docling(converter):
            markdown, page_count, metadata = extract_pdf_with_docling(b"fake pdf")

        assert "Intro" in markdown
        assert page_count == 2
        assert len(metadata["per_page_markdown"]) == 2
        assert len(metadata["per_page_char_counts"]) == 2
        # Page 2 ("Short") has 5 chars < 40 threshold → fallback flagged
        assert 1 in metadata["fallback_pages"]

    def test_flags_math_page_for_fallback(self):
        page_mds = {1: "Integrate x² where x ≥ 0. " * 5}
        doc = _make_doc_mock(pages={1: object()}, page_markdowns=page_mds)
        result = MagicMock()
        result.document = doc
        converter = MagicMock()
        converter.convert = MagicMock(return_value=result)

        with fake_docling(converter):
            _, _, metadata = extract_pdf_with_docling(b"fake pdf")

        assert metadata["per_page_math_flags"][0] is True
        assert 0 in metadata["fallback_pages"]


# ── Converter cache: successes AND failures (#704) ───────────────────────────

class TestConverterCache:
    def test_a_successful_build_happens_once(self):
        converter = MagicMock()
        with fake_docling(converter) as DocumentConverter:
            assert _get_converter() is converter
            assert _get_converter() is converter
        assert DocumentConverter.call_count == 1

    def test_a_failing_build_is_not_retried_on_the_next_call(self):
        """#704: the whole point. A broken Docling used to be reconstructed —
        a full model init — on every single upload."""
        with fake_docling(MagicMock()) as DocumentConverter:
            DocumentConverter.side_effect = RuntimeError("operator torchvision::nms does not exist")
            with pytest.raises(DoclingUnavailableError):
                _get_converter()
            with pytest.raises(DoclingUnavailableError):
                _get_converter()
            assert DocumentConverter.call_count == 1

    def test_a_construction_failure_is_wrapped_as_the_docstring_promises(self):
        """DoclingUnavailableError, not the raw exception: callers switch on the
        type. The original is kept in the message and chained."""
        boom = RuntimeError("operator torchvision::nms does not exist")
        with fake_docling(MagicMock()) as DocumentConverter:
            DocumentConverter.side_effect = boom
            with pytest.raises(DoclingUnavailableError) as exc:
                _get_converter()
        assert "torchvision::nms" in str(exc.value)
        assert exc.value.__cause__ is boom

    def test_the_cached_failure_is_a_backoff_not_a_permanent_latch(self):
        """A transient failure must not strand a worker that would recover, so
        the backoff expires and one more call pays for one more attempt."""
        with fake_docling(MagicMock()) as DocumentConverter:
            DocumentConverter.side_effect = RuntimeError("cold model cache")
            with pytest.raises(DoclingUnavailableError):
                _get_converter()
            assert converter_retry_in() > 0

            # The backoff is wall-clock; wind it back instead of sleeping.
            docling_backend._CONVERTER_RETRY_AT = 0.0
            assert converter_retry_in() == 0.0
            converter = MagicMock()
            DocumentConverter.side_effect = None
            DocumentConverter.return_value = converter
            assert _get_converter() is converter
            assert DocumentConverter.call_count == 2
            # A recovery clears the failure state outright.
            assert converter_retry_in() == 0.0

    def test_the_backoff_grows_and_is_capped(self):
        with fake_docling(MagicMock()) as DocumentConverter:
            DocumentConverter.side_effect = RuntimeError("nope")
            waits = []
            for _ in range(12):
                docling_backend._CONVERTER_RETRY_AT = 0.0
                with pytest.raises(DoclingUnavailableError):
                    _get_converter()
                waits.append(converter_retry_in())
        assert waits[1] > waits[0]
        assert max(waits) <= docling_backend._RETRY_MAX_S
        assert waits[-1] == pytest.approx(docling_backend._RETRY_MAX_S, abs=1.0)

    def test_reset_clears_the_cached_failure(self):
        with fake_docling(MagicMock()) as DocumentConverter:
            DocumentConverter.side_effect = RuntimeError("nope")
            with pytest.raises(DoclingUnavailableError):
                _get_converter()
            reset_converter_cache()
            assert converter_retry_in() == 0.0
            converter = MagicMock()
            DocumentConverter.side_effect = None
            DocumentConverter.return_value = converter
            assert _get_converter() is converter

    def test_a_missing_package_raises_docling_unavailable(self):
        with patch.dict(sys.modules, {"docling.document_converter": None}):
            with pytest.raises(DoclingUnavailableError):
                _get_converter()


# ── The boot/health probe (#704 part 2) ──────────────────────────────────────

class TestProbeConverter:
    def test_loads_the_pdf_pipeline(self):
        """#700's `torchvision::nms` only appears when the pipeline's layout
        model loads, which plain construction does not do — so the probe asks
        for the pipeline, which also warms it for the first upload."""
        converter = MagicMock()
        with fake_docling(converter):
            probe_converter()
        converter.initialize_pipeline.assert_called_once_with(_InputFormat.PDF)

    def test_a_pipeline_failure_is_reported_as_unavailable(self):
        converter = MagicMock()
        converter.initialize_pipeline.side_effect = RuntimeError(
            "operator torchvision::nms does not exist"
        )
        with fake_docling(converter):
            with pytest.raises(DoclingUnavailableError) as exc:
                probe_converter()
        assert "torchvision::nms" in str(exc.value)

    def test_a_pipeline_failure_does_not_latch_the_converter(self):
        """The converter itself built fine, and convert() is still worth
        trying per document (it falls back to tesseract on its own)."""
        converter = MagicMock()
        converter.initialize_pipeline.side_effect = RuntimeError("boom")
        with fake_docling(converter):
            with pytest.raises(DoclingUnavailableError):
                probe_converter()
            assert converter_retry_in() == 0.0
            assert _get_converter() is converter

    def test_an_older_docling_falls_back_to_the_torchvision_check(self):
        """No initialize_pipeline: run the nms call that is #700's tell on its
        own (the same check `scripts/lock_constraints.py cpu-torch` makes)."""
        converter = MagicMock(spec=["convert"])
        with fake_docling(converter):
            with patch.object(docling_backend, "_probe_torchvision_ops") as ops:
                probe_converter()
        ops.assert_called_once()

    def test_a_broken_torch_stack_is_reported_as_unavailable(self):
        """The torchvision import raises, the same shape as #700's `operator
        torchvision::nms does not exist`. Forced with a None entry in
        sys.modules, so it holds where the OCR stack IS installed
        (ocr-tests.yml), not only where torchvision is missing."""
        with patch.dict(sys.modules, {"torchvision": None, "torchvision.ops": None}), \
             pytest.raises(DoclingUnavailableError) as exc:
            docling_backend._probe_torchvision_ops()
        assert "torch stack is broken" in str(exc.value)

    def test_a_construction_failure_still_latches_through_the_probe(self):
        with fake_docling(MagicMock()) as DocumentConverter:
            DocumentConverter.side_effect = RuntimeError("nope")
            with pytest.raises(DoclingUnavailableError):
                probe_converter()
            assert converter_retry_in() > 0


# ── GOT-OCR backend ──────────────────────────────────────────────────────────

class TestGotOcrBackend:
    def setup_method(self):
        reset_model_cache()

    def teardown_method(self):
        reset_model_cache()

    def test_raises_when_disabled(self, monkeypatch):
        monkeypatch.setenv("GOT_OCR_ENABLED", "false")
        with pytest.raises(GotOcrUnavailableError):
            extract_page_with_got_ocr(b"fake image")

    def test_raises_when_weights_fail(self, monkeypatch):
        monkeypatch.setenv("GOT_OCR_ENABLED", "true")

        def _fail(*args, **kwargs):
            raise OSError("no weights")

        with (
            patch("transformers.AutoConfig.from_pretrained", side_effect=_fail),
        ):
            with pytest.raises(GotOcrUnavailableError):
                extract_page_with_got_ocr(b"fake image")

    def test_disabled_flag_short_circuits_even_with_cached_model(self, monkeypatch):
        """Once loaded, the model cache must not bypass the GOT_OCR_ENABLED gate
        if the flag is later flipped to false. Regression for Apr-2026 review."""
        from services.extraction_backends import got_ocr_backend as g
        # Pretend a model was previously cached in this process
        g._CACHED_MODEL = MagicMock()
        g._CACHED_PROCESSOR = MagicMock()
        monkeypatch.setenv("GOT_OCR_ENABLED", "false")
        with pytest.raises(GotOcrUnavailableError):
            extract_page_with_got_ocr(b"fake image")

    def test_returns_native_generation_output(self, monkeypatch):
        monkeypatch.setenv("GOT_OCR_ENABLED", "true")

        import torch
        mock_model = MagicMock()
        mock_model.eval.return_value = mock_model
        mock_model.device = "cpu"
        mock_model.dtype = torch.float32
        mock_model.generate.return_value = torch.tensor([[1, 2, 3, 4]])
        mock_inputs = {"input_ids": torch.tensor([[1, 2]])}
        mock_processor = MagicMock()
        mock_processor.return_value.to.return_value = mock_inputs
        mock_processor.decode.return_value = "  \\frac{1}{2}  "

        from PIL import Image
        buf = io.BytesIO()
        Image.new("RGB", (10, 10), color="white").save(buf, format="PNG")

        with (
            patch("transformers.AutoConfig.from_pretrained", return_value=MagicMock(model_type="got_ocr2")),
            patch("transformers.AutoProcessor.from_pretrained", return_value=mock_processor),
            patch("transformers.AutoModelForImageTextToText.from_pretrained", return_value=mock_model),
        ):
            result = extract_page_with_got_ocr(buf.getvalue(), ocr_type="format")

        assert result == "\\frac{1}{2}"
        mock_model.generate.assert_called_once()
        mock_processor.return_value.to.assert_called_once_with(device="cpu", dtype=torch.float32)
        assert mock_processor.decode.call_args.args[0].tolist() == [3, 4]


# ── Tesseract backend (relocated) ────────────────────────────────────────────

class TestTesseractBackend:
    def test_docx_impl(self):
        mock_result = MagicMock()
        mock_result.value = "  Hello  "
        with patch("mammoth.extract_raw_text", return_value=mock_result):
            assert tesseract_backend.extract_text_from_docx_impl(b"x") == "Hello"

    def test_pptx_impl_empty(self):
        prs = MagicMock()
        prs.slides = []
        with patch("pptx.Presentation", return_value=prs):
            assert tesseract_backend.extract_text_from_pptx_impl(b"") == ""

    @staticmethod
    def _xlsx(build) -> bytes:
        from openpyxl import Workbook

        wb = Workbook()
        build(wb)
        buf = io.BytesIO()
        wb.save(buf)
        return buf.getvalue()

    def test_xlsx_impl_reads_every_sheet_row_by_row(self):
        def build(wb):
            ws = wb.active
            ws.title = "Grades"
            ws.append(["Name", "HW1", "HW2"])
            ws.append(["Ana", 90, 85.0])
            ws.append([])
            ws.append(["Bo", None, 70.5])
            wb.create_sheet("Blank")
            wb.create_sheet("Notes")["A1"] = "Exam  on\nFriday"

        text = tesseract_backend.extract_text_from_xlsx_impl(self._xlsx(build))
        assert text == (
            "Sheet: Grades\nName | HW1 | HW2\nAna | 90 | 85\nBo |  | 70.5"
            "\n\nSheet: Notes\nExam on Friday"
        )

    def test_xlsx_impl_truncates_past_the_cap_headers_included(self, monkeypatch):
        cap = 60
        monkeypatch.setattr(tesseract_backend, "MAX_XLSX_CHARS", cap)

        def build(wb):
            wb.active.title = "S" * 10
            for i in range(10):
                wb.active.append([f"row {i}"])
            wb.create_sheet("T" * 10).append(["x"])

        text = tesseract_backend.extract_text_from_xlsx_impl(self._xlsx(build))
        assert text.splitlines()[-1] == tesseract_backend.XLSX_TRUNCATED
        assert len(text) <= cap
        assert "row 9" not in text and "Sheet: TTTTTTTTTT" not in text

    @staticmethod
    def _raw_xlsx(sheet_xml: str) -> bytes:
        import zipfile

        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("[Content_Types].xml", (
                '<?xml version="1.0" encoding="UTF-8"?>'
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                '<Default Extension="xml" ContentType="application/xml"/>'
                '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
                '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
                '</Types>'))
            zf.writestr("_rels/.rels", (
                '<?xml version="1.0" encoding="UTF-8"?>'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
                '</Relationships>'))
            zf.writestr("xl/workbook.xml", (
                '<?xml version="1.0" encoding="UTF-8"?>'
                '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                '<sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>'))
            zf.writestr("xl/_rels/workbook.xml.rels", (
                '<?xml version="1.0" encoding="UTF-8"?>'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
                '</Relationships>'))
            zf.writestr("xl/worksheets/sheet1.xml", (
                '<?xml version="1.0" encoding="UTF-8"?>'
                '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                + sheet_xml + '</worksheet>'))
        return buf.getvalue()

    def test_xlsx_impl_ignores_a_huge_declared_dimension(self):
        """A tiny sheet declaring A1:XFD1048576 with one cell on its last row
        must not be padded to 17 billion cells."""
        import time

        data = self._raw_xlsx(
            '<dimension ref="A1:XFD1048576"/><sheetData>'
            '<row r="1048576"><c r="A1048576" t="inlineStr"><is><t>last</t></is></c></row>'
            '</sheetData>')
        t0 = time.monotonic()
        text = tesseract_backend.extract_text_from_xlsx_impl(data)
        assert time.monotonic() - t0 < 10
        assert text == "Sheet: S\nlast"

    def test_xlsx_impl_stops_at_the_scanned_cell_budget(self, monkeypatch):
        monkeypatch.setattr(tesseract_backend, "MAX_XLSX_SCANNED_CELLS", 50_000)
        rows = "".join(
            f'<row r="{i}"><c r="XFD{i}" t="inlineStr"><is><t>x</t></is></c></row>'
            for i in range(1, 11)
        )
        text = tesseract_backend.extract_text_from_xlsx_impl(
            self._raw_xlsx(f"<sheetData>{rows}</sheetData>"))
        assert text.splitlines()[-1] == tesseract_backend.XLSX_TRUNCATED
        assert text.count("x") <= 4

    def test_xlsx_impl_refuses_an_xml_bomb_before_openpyxl(self):
        from services.archive_limits import ArchiveTooLarge

        buf = io.BytesIO()
        import zipfile
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("xl/workbook.xml", "<w/>")
            zf.writestr("xl/worksheets/sheet1.xml", "<c/>" * 1_500_000)
        with patch("openpyxl.load_workbook", side_effect=AssertionError("parsed")):
            with pytest.raises(ArchiveTooLarge):
                tesseract_backend.extract_text_from_xlsx_impl(buf.getvalue())

    def test_tesseract_available_returns_tuple(self):
        ok, ver = tesseract_backend.tesseract_available()
        assert isinstance(ok, bool)
        assert ver is None or isinstance(ver, str)
