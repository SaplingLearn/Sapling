"""The OCR engine is probed at boot and reported on health (#704).

Before this, whether OCR could actually run was discovered by the first
unlucky upload: `docling_available()` only imports the package, so #700's
broken image (an installed Docling whose `torchvision::nms` did not exist)
passed startup and every health check and showed up solely as WARNING lines in
upload logs.

The two rules the probe must never break:
  * it never stops a process from serving — an OCR stack is optional, unlike
    the encryption canary's key;
  * "absent" is a normal answer. The `api` image has no Docling at all
    (Dockerfile, tests/test_api_image_imports.py), so it reports that state
    rather than treating it as a failure.
"""
import subprocess
import sys
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

import main
from services import extraction_service as ex
from services.extraction_backends import docling_backend


@pytest.fixture(autouse=True)
def _forget_the_probe():
    """The verdict is process-global; reset_docling_fallback_state clears it
    (and the converter cache behind it) around every test."""
    ex.reset_docling_fallback_state()
    yield
    ex.reset_docling_fallback_state()


@pytest.fixture
def installed(monkeypatch):
    """Pretend this image carries the OCR stack."""
    monkeypatch.setattr(ex, "_docling_package_installed", lambda: True)
    monkeypatch.setattr(ex, "docling_available", lambda: (True, "2.57.0"))


# ── The probe's verdicts ─────────────────────────────────────────────────────

def test_unknown_before_any_probe_runs():
    status = ex.ocr_engine_status()
    assert status["state"] == ex.OCR_UNKNOWN
    assert status["detail"] is None


def test_an_image_without_docling_reports_absent(monkeypatch):
    monkeypatch.setattr(ex, "_docling_package_installed", lambda: False)
    with patch.object(ex, "probe_docling_in_child") as probe:
        assert ex.probe_ocr_engine()["state"] == ex.OCR_ABSENT
    # Nothing is built: there is nothing to build.
    probe.assert_not_called()


def test_absent_is_not_logged_as_an_error(monkeypatch, caplog):
    """The api image is supposed to look like this, so it must not page
    anyone."""
    monkeypatch.setattr(ex, "_docling_package_installed", lambda: False)
    with caplog.at_level("INFO", logger=ex.logger.name):
        ex.probe_ocr_engine()
    assert not [r for r in caplog.records if r.levelname in ("ERROR", "WARNING")]


def test_a_working_engine_reports_ok(installed):
    with patch.object(ex, "probe_docling_in_child") as probe:
        status = ex.probe_ocr_engine()
    probe.assert_called_once()
    assert status["state"] == ex.OCR_OK
    assert status["docling_version"] == "2.57.0"


def test_an_installed_but_unusable_engine_reports_degraded(installed, caplog):
    """The #700 case, and the one state worth alerting on: uploads keep
    working, but every one of them silently drops to tesseract."""
    boom = RuntimeError("operator torchvision::nms does not exist")
    with patch.object(ex, "probe_docling_in_child", side_effect=boom):
        with caplog.at_level("ERROR", logger=ex.logger.name):
            status = ex.probe_ocr_engine()
    assert status["state"] == ex.OCR_DEGRADED
    assert "torchvision::nms" in status["detail"]
    assert [r for r in caplog.records if r.levelname == "ERROR"]


def test_the_probe_never_raises(installed):
    """Not even for an error nobody anticipated: a probe that raised in the
    lifespan would stop the process serving."""
    with patch.object(ex, "probe_docling_in_child", side_effect=BaseException("surprise")):
        with pytest.raises(BaseException, match="surprise"):
            ex.probe_ocr_engine()  # BaseException is deliberately not caught...
    with patch.object(ex, "probe_docling_in_child", side_effect=MemoryError("oom")):
        assert ex.probe_ocr_engine()["state"] == ex.OCR_DEGRADED


def test_a_probe_that_times_out_is_unknown_not_degraded(installed):
    slow = docling_backend.DoclingProbeTimeout("no answer within 90s")
    with patch.object(ex, "probe_docling_in_child", side_effect=slow):
        status = ex.probe_ocr_engine()
    assert status["state"] == ex.OCR_UNKNOWN
    assert "no answer within 90s" in status["detail"]


# ── The probe's child process ────────────────────────────────────────────────
# In the server it kept torch and the layout models loaded for the life of the
# process: about 0.3 GB idle became over 1 GB (2026-12-06).

def _child(code: str):
    """subprocess.run, with the probe module swapped for `code`."""
    real = subprocess.run

    def run(argv, **kwargs):
        assert argv == [sys.executable, "-m", "services.extraction_backends.docling_probe"]
        return real([sys.executable, "-c", code], **kwargs)

    return patch.object(docling_backend.subprocess, "run", side_effect=run)


def test_the_boot_probe_loads_nothing_in_the_server(installed):
    with _child("pass"), \
         patch.object(docling_backend, "probe_converter") as in_process, \
         patch.object(docling_backend, "_get_converter") as build:
        assert ex.probe_ocr_engine()["state"] == ex.OCR_OK
    in_process.assert_not_called()
    build.assert_not_called()


def test_a_broken_child_is_degraded_with_its_own_reason(installed):
    with _child("raise RuntimeError('operator torchvision::nms does not exist')"):
        status = ex.probe_ocr_engine()
    assert status["state"] == ex.OCR_DEGRADED
    assert "torchvision::nms does not exist" in status["detail"]


def test_a_child_killed_outright_is_degraded(installed):
    with _child("import os, signal; os.kill(os.getpid(), signal.SIGKILL)"):
        status = ex.probe_ocr_engine()
    assert status["state"] == ex.OCR_DEGRADED
    assert "probe exited -9" in status["detail"]


def test_a_slow_child_is_stopped_at_the_timeout():
    with _child("import time; time.sleep(30)"), \
         pytest.raises(docling_backend.DoclingProbeTimeout):
        docling_backend.probe_docling_in_child(timeout=0.5)


def test_the_child_module_runs_the_real_probe():
    """Without Docling in this environment it must say so and exit non-zero:
    the `-m` target exists and reaches `probe_converter`."""
    if ex._docling_package_installed():
        pytest.skip("Docling is installed here: the child would load real models")
    with pytest.raises(docling_backend.DoclingUnavailableError, match="Docling not installed"):
        docling_backend.probe_docling_in_child()


def test_tesseract_engine_is_skipped_not_degraded(installed, monkeypatch):
    """OCR_ENGINE=tesseract never touches Docling, so a broken Docling is not
    this deployment's problem."""
    monkeypatch.setenv("OCR_ENGINE", "tesseract")
    with patch.object(ex, "probe_docling_in_child") as probe:
        status = ex.probe_ocr_engine()
    probe.assert_not_called()
    assert status["state"] == ex.OCR_SKIPPED
    assert status["engine"] == "tesseract"


def test_the_kill_switch_skips_the_expensive_half(installed, monkeypatch):
    monkeypatch.setenv("OCR_BOOT_PROBE", "false")
    with patch.object(ex, "probe_docling_in_child") as probe:
        status = ex.probe_ocr_engine()
    probe.assert_not_called()
    assert status["state"] == ex.OCR_UNKNOWN


def test_the_verdict_is_remembered_and_handed_out_as_a_copy(installed):
    with patch.object(ex, "probe_docling_in_child"):
        ex.probe_ocr_engine()
    status = ex.ocr_engine_status()
    assert status["state"] == ex.OCR_OK
    status["state"] = "tampered"
    assert ex.ocr_engine_status()["state"] == ex.OCR_OK


# ── The lifespan hook ────────────────────────────────────────────────────────

def test_the_boot_hook_builds_nothing_under_pytest(installed):
    """The probe loads real models; a lifespan must not do that in the unit
    lane (CLAUDE.md). Gated on `"pytest" in sys.modules`, the way
    `account_purge_sweeper.sweeper_enabled` says it."""
    with patch.object(ex, "probe_docling_in_child") as probe:
        assert ex.probe_ocr_engine_at_boot()["state"] == ex.OCR_UNKNOWN
    probe.assert_not_called()


def test_the_lifespan_probes_the_engine():
    with patch("main.validate_config"), \
         patch("main.verify_encryption_key"), \
         patch("main.ensure_bucket_exists", new=AsyncMock()), \
         patch("main.start_sweeper"), \
         patch.object(ex, "probe_ocr_engine_at_boot") as probe:
        with TestClient(main.app):
            pass
    probe.assert_called_once()


def test_a_probe_failure_does_not_stop_the_app_starting():
    """The hook swallows everything. Belt and braces: probe_ocr_engine already
    catches, so this covers a future caller mistake too."""
    with patch("main.validate_config"), \
         patch("main.verify_encryption_key"), \
         patch("main.ensure_bucket_exists", new=AsyncMock()), \
         patch("main.start_sweeper"), \
         patch.object(ex, "probe_ocr_engine", side_effect=RuntimeError("boom")), \
         patch.dict("sys.modules"):
        import sys
        sys.modules.pop("pytest", None)  # make the hook take its real branch
        with TestClient(main.app) as client:
            assert client.get("/api/health").status_code == 200


# ── What health reports ──────────────────────────────────────────────────────

@pytest.fixture
def client():
    # No context manager: the lifespan (and its probe) stays out of it, so
    # these assert what the ROUTES read, not what a boot would have found.
    return TestClient(main.app)


def test_api_health_reports_the_ocr_engine(client, installed):
    with patch.object(ex, "probe_docling_in_child"):
        ex.probe_ocr_engine()
    body = client.get("/api/health").json()
    assert body["ocr_engine"] == ex.OCR_OK
    # Existing keys are untouched.
    assert body["status"] == "ok" and body["service"] == "sapling-backend"


def test_api_health_stays_ok_when_the_engine_is_degraded(client, installed):
    """A degraded OCR engine is not an unhealthy app: uploads still work, with
    worse text. Flipping `status` would take the deployment out of rotation."""
    with patch.object(ex, "probe_docling_in_child", side_effect=RuntimeError("nms")):
        ex.probe_ocr_engine()
    body = client.get("/api/health").json()
    assert body["status"] == "ok"
    assert body["ocr_engine"] == ex.OCR_DEGRADED


def test_api_health_builds_nothing(client, installed):
    """The verdict comes from the boot snapshot; a health poll must never pay
    for a model init."""
    with patch.object(ex, "probe_docling_in_child") as probe:
        body = client.get("/api/health").json()
    probe.assert_not_called()
    assert body["ocr_engine"] == ex.OCR_UNKNOWN


def test_extraction_health_reports_the_probe_state(client, installed):
    with patch.object(ex, "probe_docling_in_child", side_effect=RuntimeError("nms")):
        ex.probe_ocr_engine()
    body = client.get("/api/extract/health").json()
    assert body["ocr_engine"] == ex.OCR_DEGRADED
    # docling_available() still says True — which is exactly why it is not
    # enough on its own (#704).
    assert "docling_available" in body and "active_engine" in body


def test_extraction_health_never_leaks_the_exception_text(client, installed):
    """The route takes no session, and the detail names binaries, paths and
    library internals (routes/extract.py::OCR_UNAVAILABLE_DETAIL)."""
    with patch.object(ex, "probe_docling_in_child", side_effect=RuntimeError("/opt/secret/path")):
        ex.probe_ocr_engine()
    assert "/opt/secret/path" not in client.get("/api/extract/health").text


# ── The per-upload cost the issue is about ───────────────────────────────────

def test_a_latched_failure_skips_the_pre_docling_sandbox_render(monkeypatch):
    """`_probe_before_docling` renders every page in a capped child to guard a
    Docling run. While the converter is in its failure backoff there is no
    Docling run to guard, and rendering each page to find that out is the
    per-upload cost #704 exists to remove."""
    monkeypatch.setattr(ex, "_docling_package_installed", lambda: True)
    monkeypatch.setattr(ex, "converter_retry_in", lambda: 42.0)
    with patch.object(ex, "SandboxedPdf") as sandbox:
        ex._probe_before_docling(b"%PDF-1.4", max_pages=20)
    sandbox.assert_not_called()


def test_the_sandbox_render_still_runs_when_docling_is_usable(monkeypatch):
    monkeypatch.setattr(ex, "_docling_package_installed", lambda: True)
    monkeypatch.setattr(ex, "converter_retry_in", lambda: 0.0)
    with patch.object(ex, "SandboxedPdf") as sandbox:
        sandbox.return_value.__enter__.return_value = MagicMock(__len__=lambda _: 0)
        ex._probe_before_docling(b"%PDF-1.4", max_pages=20)
    sandbox.assert_called_once()
