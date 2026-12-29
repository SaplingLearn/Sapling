"""Shared by the waitlist approval tests (#927)."""

import secrets
from unittest.mock import MagicMock
from urllib.parse import urlparse

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import config
import routes.auth as auth_module
import services.achievement_service as ach_module
from tests.split_patches import set_auth_session_secret, set_auth_table


_app = FastAPI()
_app.include_router(auth_module.router, prefix="/api/auth")

FRONTEND = "https://sapling.example"
EMAIL = "student@bu.edu"
APPROVED_AT = "2026-10-20T12:00:00+00:00"


def _tables(monkeypatch, *, users_rows, waitlist_rows=None, waitlist_error=None):
    tables: dict = {}

    def factory(name):
        if name not in tables:
            m = MagicMock(name=f"table:{name}")
            m.select.return_value = []
            m.insert.return_value = []
            m.update.return_value = []
            m.upsert.return_value = []
            tables[name] = m
        return tables[name]

    factory("users").select.return_value = users_rows
    if waitlist_error is not None:
        factory("newsletter_emails").select.side_effect = waitlist_error
    else:
        factory("newsletter_emails").select.return_value = waitlist_rows or []
    set_auth_table(monkeypatch, factory)
    return tables


@pytest.fixture
def callback(monkeypatch):
    """Drive the real /google/callback past the Google network hops."""
    monkeypatch.setattr(config, "APP_ENV", "production")
    monkeypatch.setattr(auth_module, "_LOCAL_AUTO_APPROVE", False)
    monkeypatch.setattr(auth_module, "FRONTEND_URL", FRONTEND)
    set_auth_session_secret(monkeypatch, "test-secret-key")
    monkeypatch.setattr(auth_module, "GOOGLE_AVAILABLE", True)

    creds = MagicMock(token="access-tok", refresh_token="refresh-tok", expiry=None)
    flow_cls = MagicMock()
    flow_cls.from_client_config.return_value = MagicMock(credentials=creds)
    monkeypatch.setattr(auth_module, "Flow", flow_cls, raising=False)
    monkeypatch.setattr(ach_module, "check_achievements", lambda *a, **k: None)

    def _drive(*, email=EMAIL, popup_id=None, full=False):
        userinfo = MagicMock()
        userinfo.raise_for_status.return_value = None
        userinfo.json.return_value = {
            "id": "112233", "email": email,
            "name": "Ada Lovelace", "picture": "https://example.com/a.png", "verified_email": True,
        }
        monkeypatch.setattr(httpx, "get", lambda *a, **k: userinfo)

        # Each drive is a fresh sign-in: a new nonce, since the callback now
        # honours an OAuth state nonce only once (#756).
        nonce = secrets.token_urlsafe(8)
        cookie = auth_module._encode_oauth_cookie(
            {"n": nonce, "cv": "verifier", "popup_id": popup_id}
        )
        state = auth_module._encode_state({"action": "signin", "n": nonce})
        client = TestClient(_app)
        client.cookies.set(auth_module.OAUTH_STATE_COOKIE, cookie)
        resp = client.get(
            f"/api/auth/google/callback?code=c&state={state}", follow_redirects=False,
        )
        assert resp.status_code in (302, 307)
        location = resp.headers["location"]
        return location if full else urlparse(location).path

    return _drive
