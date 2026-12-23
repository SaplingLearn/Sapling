"""P1-09: an issue report stores only the caller's own uploaded screenshot paths.

`POST /api/issue-reports` stored any client string (up to the URL max) in
`issue_reports.screenshot_urls`. The admin UI shows only a count today, but a
view that rendered them would be handed `javascript:` links, off-site URLs or
other students' objects. Now the model accepts only the path shape the upload
route returns (`<user id>/<uuid4>.<ext>`), at most 5 of them, and the route
requires the user id segment to be the session user's: anything else is a 422
and nothing is written.
"""
import uuid
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from main import app
from models import MAX_ISSUE_SCREENSHOTS
from tests.test_issue_screenshot_auth import _png, _storage

client = TestClient(app)

ME = "user_andres"  # conftest's stub session user
U = "0b7c1a52-4f2e-4c1d-9a3b-5e6f7a8b9c0d"  # a uuid4, fixed so test ids are stable


def _shot(owner=ME, ext="png"):
    return f"{owner}/{uuid.uuid4()}.{ext}"


def _submit(paths):
    db = MagicMock(name="table")
    with patch("services.issue_reports.table", db):
        r = client.post("/api/issue-reports", json={
            "user_id": ME, "topic": "Bug", "description": "it broke",
            "screenshot_urls": paths,
        })
    return r, db


def _stored(db):
    db.return_value.insert.assert_called_once()
    return db.return_value.insert.call_args.args[0]["screenshot_urls"]


class TestAccepted:
    def test_a_path_the_upload_route_returned(self):
        """Round trip through the real upload route and storage helper."""
        with _storage():
            up = client.post("/api/issue-reports/screenshot", files=_png())
        assert up.status_code == 200
        path = up.json()["path"]
        r, db = _submit([path])
        assert r.status_code == 200
        assert _stored(db) == [path]

    @pytest.mark.parametrize("ext", ["png", "jpg", "gif", "webp"])
    def test_every_extension_the_upload_writes(self, ext):
        path = _shot(ext=ext)
        r, db = _submit([path])
        assert r.status_code == 200
        assert _stored(db) == [path]

    def test_no_screenshots(self):
        r, db = _submit([])
        assert r.status_code == 200
        assert _stored(db) == []

    def test_up_to_the_cap(self):
        paths = [_shot() for _ in range(MAX_ISSUE_SCREENSHOTS)]
        r, db = _submit(paths)
        assert r.status_code == 200
        assert _stored(db) == paths


class TestRejected:
    @pytest.mark.parametrize("bad", [
        f"user_someone_else/{U}.png",  # another user's upload
        f"javascript:alert(1)/{U}.png",  # scheme as the owner segment
        "javascript:alert(document.cookie)",
        "https://evil.example/x.png",
        f"https://evil.example/{ME}/{U}.png",
        f"//evil.example/{ME}/{U}.png",
        "https://dummy.supabase.co/storage/v1/object/public/issues-media-files/"
        f"{ME}/{U}.png",  # an absolute storage URL
        f"/{ME}/{U}.png",  # absolute path
        f"../{ME}/{U}.png",
        f"{ME}/../{U}.png",
        f"../{U}.png",
        f"{ME}/a.png",  # not an upload's name
        f"{ME}/{U}.html",  # not an upload's type
        f"{ME}/{U}.png?x=1",
        f"{ME}/{U}.png\n",
        f"{ME}/{U.upper()}.png",
        "",
    ])
    def test_anything_but_an_own_upload_path_is_422(self, bad):
        r, db = _submit([_shot(), bad])
        assert r.status_code == 422, bad
        db.return_value.insert.assert_not_called()

    def test_another_users_path_names_the_reason(self):
        r, db = _submit([_shot(owner="user_someone_else")])
        assert r.status_code == 422
        assert r.json()["detail"] == "A screenshot must be one you uploaded with this report."

    def test_too_many(self):
        r, db = _submit([_shot() for _ in range(MAX_ISSUE_SCREENSHOTS + 1)])
        assert r.status_code == 422
        db.return_value.insert.assert_not_called()


def test_the_purge_still_finds_an_accepted_path():
    """account_purge deletes a student's screenshots by reading these paths
    back: an accepted path is one it recognises as the student's own."""
    from services.account_purge import ISSUE_BUCKET, _storage_path

    path = _shot()
    assert _storage_path(path, ISSUE_BUCKET) == path
    assert path.startswith(f"{ME}/")
