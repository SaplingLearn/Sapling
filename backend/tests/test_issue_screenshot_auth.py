"""
Regression tests for #231 Phase 2a: POST /api/issue-reports/screenshot.

This endpoint moves issue-report screenshot uploads off the frontend's public
anon-key storage client and onto an auth-gated, service-role backend upload so
the issues-media-files bucket can be made private. The negative tests assert it
requires auth (401) and bounds type (415) / size (413); all fail on pre-fix code
(the endpoint didn't exist → 404).
"""
from unittest.mock import patch

from fastapi.testclient import TestClient

from main import app
from tests.support.issue_screenshots import _png, _storage

client = TestClient(app)


class TestIssueScreenshotUpload:
    def test_unauthenticated_returns_401(self):
        from services import auth_guard

        with patch("routes.feedback.get_session_user_id", auth_guard._real_get_session_user_id), \
             patch.object(auth_guard, "_decode_session", auth_guard._real_decode_session):
            r = client.post("/api/issue-reports/screenshot", files=_png())
        assert r.status_code == 401

    def test_wrong_content_type_returns_415(self):
        with _storage() as put:
            r = client.post(
                "/api/issue-reports/screenshot",
                files={"file": ("notes.txt", b"hello", "text/plain")},
            )
        assert r.status_code == 415
        put.assert_not_called()

    def test_oversize_returns_413(self, monkeypatch):
        monkeypatch.setattr("routes.feedback.MAX_SCREENSHOT_BYTES", 100)
        with _storage() as put:
            r = client.post("/api/issue-reports/screenshot", files=_png(nbytes=200))
        assert r.status_code == 413
        put.assert_not_called()

    def test_valid_upload_returns_path_scoped_to_user(self):
        with _storage() as put:
            r = client.post("/api/issue-reports/screenshot", files=_png())
        assert r.status_code == 200
        path = r.json()["path"]
        # Path is scoped under the authenticated user_id (conftest stub: user_andres).
        assert path.startswith("user_andres/")
        assert path.endswith(".png")
        put.assert_awaited_once()

    def test_extension_comes_from_content_type_not_filename(self):
        # The client's filename used to pick the extension, so a PNG named
        # "x.html" or "a.png/../b" landed under that suffix in the bucket.
        for name in ("evil.html", "a.png/../b", "noext"):
            with _storage() as put:
                r = client.post("/api/issue-reports/screenshot", files=_png(filename=name))
            assert r.status_code == 200, name
            path = r.json()["path"]
            assert path.endswith(".png"), (name, path)
            assert path.count("/") == 1, (name, path)
            assert put.await_args.args[0].endswith(path)

    def test_supabase_failure_returns_502_not_500(self, caplog):
        # When Supabase Storage rejects the upload (e.g. bucket missing /
        # RLS denied), the endpoint maps it to a 502 — never a generic 500
        # (#231 review fix). The upstream status and body go to the server
        # log for debugging; the client gets generic text (#890's rule), so
        # neither Supabase's body, the key nor the upload URL can leak.
        with caplog.at_level("WARNING", logger="services.storage_service"):
            with _storage(404, '{"statusCode":"404","error":"Bucket not found"}') as put:
                r = client.post("/api/issue-reports/screenshot", files=_png())
        assert r.status_code == 502
        detail = r.json()["detail"]
        assert "Bucket not found" not in detail
        assert "Authorization" not in detail
        assert "storage/v1/object" not in detail
        logged = caplog.text
        assert "404" in logged and "Bucket not found" in logged
        put.assert_awaited_once()
