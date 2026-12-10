"""
Regression tests for #182: /api/extract/pdf and /api/extract/image were
unauthenticated, unbounded, unthrottled OCR endpoints. They now require an
authenticated session (401), cap upload size (413), and rate-limit per user
(429).

Each negative test fails on pre-fix code (no auth, no size cap, no limiter).
"""
from unittest.mock import patch

from fastapi.testclient import TestClient

from main import app
import services.request_limits as request_limits

client = TestClient(app)


def _pdf_files():
    # Fresh dict per request — the upload stream is consumed on read.
    return {"file": ("doc.pdf", b"%PDF-1.4 hello world", "application/pdf")}


def _png_files():
    return {"file": ("img.png", b"\x89PNG\r\n\x1a\n payload", "image/png")}


class TestExtractRequiresAuth:
    def test_pdf_unauthenticated_returns_401(self):
        from services import auth_guard

        with patch("routes.extract.get_session_user_id", auth_guard._real_get_session_user_id), \
             patch.object(auth_guard, "_decode_session", auth_guard._real_decode_session):
            r = client.post("/api/extract/pdf", files=_pdf_files())
        assert r.status_code == 401

    def test_image_unauthenticated_returns_401(self):
        from services import auth_guard

        with patch("routes.extract.get_session_user_id", auth_guard._real_get_session_user_id), \
             patch.object(auth_guard, "_decode_session", auth_guard._real_decode_session):
            r = client.post("/api/extract/image", files=_png_files())
        assert r.status_code == 401


class TestExtractSizeBound:
    def test_oversize_pdf_returns_413(self, monkeypatch):
        request_limits._rate_state.clear()
        # Shrink the cap so we don't have to ship 20 MB in a test.
        monkeypatch.setattr("routes.extract.MAX_OCR_BYTES", 100)
        with patch("routes.extract.extract_text_from_pdf_native", return_value=("x" * 100, 1)):
            files = {"file": ("doc.pdf", b"P" * 200, "application/pdf")}
            r = client.post("/api/extract/pdf", files=files)
        assert r.status_code == 413


class TestExtractRateLimit:
    def test_pdf_rate_limited_after_threshold(self, monkeypatch):
        request_limits._rate_state.clear()
        monkeypatch.setattr("routes.extract._OCR_RATE_LIMIT", 2)
        with patch("routes.extract.extract_text_from_pdf_native", return_value=("x" * 100, 1)):
            r1 = client.post("/api/extract/pdf", files=_pdf_files())
            r2 = client.post("/api/extract/pdf", files=_pdf_files())
            r3 = client.post("/api/extract/pdf", files=_pdf_files())
        assert r1.status_code == 200
        assert r2.status_code == 200
        assert r3.status_code == 429
        # Retry budget is conveyed in the detail (the app's global exception
        # handler strips HTTPException headers).
        assert "Retry in" in r3.json()["detail"]


class TestExtractParseCap:
    """AUD-P5-08: parses run on worker threads, and only so many at once."""

    def _hold_every_slot(self):
        import routes.extract as extract

        held = 0
        while extract._parse_slots.acquire(blocking=False):
            held += 1
        return held

    def _free(self, n):
        import routes.extract as extract

        for _ in range(n):
            extract._parse_slots.release()

    def _ocr_calls_charged(self):
        return sum(len(v) for k, v in request_limits._rate_state.items() if k.startswith("ocr:"))

    def test_one_student_holds_one_slot_and_leaves_the_rest_to_others(self):
        import routes.extract as extract

        assert extract._take_slot("student-a") is None
        try:
            again = extract._take_slot("student-a")
            assert again is not None and again.status_code == 429
            assert again.headers["Retry-After"] == str(extract.PARSE_BUSY_RETRY_SECONDS)
            # the refusal took nothing: another student still gets a slot
            assert extract._take_slot("student-b") is None
            extract._give_slot_back("student-b")
        finally:
            extract._give_slot_back("student-a")
        assert extract._user_parses == {}
        held = self._hold_every_slot()
        self._free(held)
        assert held == extract.MAX_CONCURRENT_PARSES

    def test_a_student_already_scanning_is_429_and_nothing_is_parsed_or_charged(self, monkeypatch):
        request_limits._rate_state.clear()
        monkeypatch.setattr("routes.extract.MAX_PARSES_PER_USER", 0)  # as if one were running
        with patch("routes.extract.extract_text_from_pdf_native") as parse, \
             patch("routes.extract.validate_lang", lambda lang: lang):
            r = client.post("/api/extract/pdf", files=_pdf_files())
        assert r.status_code == 429
        assert r.json()["detail"] == "You already have a scan running. Try again when it finishes."
        parse.assert_not_called()
        assert self._ocr_calls_charged() == 0

    def test_pdf_past_the_cap_is_503_and_nothing_is_parsed(self):
        import routes.extract as extract

        request_limits._rate_state.clear()
        held = self._hold_every_slot()
        try:
            assert held == extract.MAX_CONCURRENT_PARSES
            with patch("routes.extract.extract_text_from_pdf_native") as parse, \
                 patch("routes.extract.validate_lang", lambda lang: lang):
                r = client.post("/api/extract/pdf", files=_pdf_files())
            assert r.status_code == 503
            assert r.headers["Retry-After"] == str(extract.PARSE_BUSY_RETRY_SECONDS)
            parse.assert_not_called()
            # Nothing was scanned, so the call is not charged to the student.
            assert self._ocr_calls_charged() == 0
        finally:
            self._free(held)

    def test_image_past_the_cap_is_503_and_nothing_is_parsed(self):
        request_limits._rate_state.clear()
        held = self._hold_every_slot()
        try:
            with patch("routes.extract.extract_text_from_image_bytes") as ocr, \
                 patch("routes.extract.validate_lang", lambda lang: lang):
                r = client.post("/api/extract/image", files=_png_files())
            assert r.status_code == 503
            ocr.assert_not_called()
        finally:
            self._free(held)

    def test_a_slot_comes_back_after_a_parse_and_after_a_failed_one(self):
        import routes.extract as extract

        request_limits._rate_state.clear()
        monkey = [("x" * 100, 1), ValueError("broken pdf"), RuntimeError("no engine")]
        with patch("routes.extract.extract_text_from_pdf_native", side_effect=monkey), \
             patch("routes.extract.extract_text_from_pdf_ocr", side_effect=RuntimeError("no engine")), \
             patch("routes.extract.validate_lang", lambda lang: lang):
            assert client.post("/api/extract/pdf", files=_pdf_files()).status_code == 200
            assert client.post("/api/extract/pdf", files=_pdf_files()).status_code == 503  # OCR unavailable
        held = self._hold_every_slot()
        self._free(held)
        assert held == extract.MAX_CONCURRENT_PARSES

    def test_a_request_cancelled_before_its_thread_starts_gives_the_slot_back(self):
        import asyncio
        import contextlib

        import routes.extract as extract

        ran = []

        async def never_starts(fn, *args, **kwargs):
            # The work is queued behind a full executor: its thread never starts.
            await asyncio.Event().wait()

        async def scenario():
            with patch("routes.extract.asyncio.to_thread", never_starts):
                task = asyncio.ensure_future(
                    extract._parse_off_loop(extract._OcrCaller("student-c"), ran.append, 1))
                await asyncio.sleep(0)  # it takes its slot and reaches the executor
                assert extract._user_parses.get("student-c") == 1
                task.cancel()
                # The cancellation is the point of the test, not a failure.
                with contextlib.suppress(asyncio.CancelledError):
                    await task

        asyncio.run(scenario())
        assert ran == []
        assert "student-c" not in extract._user_parses
        held = self._hold_every_slot()
        self._free(held)
        assert held == extract.MAX_CONCURRENT_PARSES


def test_the_backend_image_pins_its_python_patch_release():
    """AUD-P5-10: `python:3.13-slim` floats, and the PDF pre-flight's exit once
    depended on the patch release it resolved to."""
    import pathlib
    import re

    dockerfile = (pathlib.Path(__file__).resolve().parents[1] / "Dockerfile").read_text()
    bases = re.findall(r"^FROM (python:\S+)", dockerfile, flags=re.M)
    assert bases, "no python base image found"
    for base in bases:
        assert re.fullmatch(r"python:3\.\d+\.\d+-slim", base), base
