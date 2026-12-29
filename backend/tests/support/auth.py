"""Shared by the sign-in and session tests (#927)."""

from unittest.mock import MagicMock
from urllib.parse import urlparse

import httpx
import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

import config
import routes.auth as auth_module
import services.achievement_service as ach_module
from services import auth_guard, session_tokens
from tests.split_patches import set_auth_session_secret, set_auth_table


SECRET = "issue-756-session-secret-at-least-32-bytes-long"


def _request(token: str | None = None, *, query: str = "") -> Request:
    headers = []
    if token is not None:
        headers.append((b"cookie", f"sapling_session={token}".encode()))
    return Request({
        "type": "http", "method": "GET", "path": "/probe",
        "headers": headers, "query_string": query.encode(),
    })


@pytest.fixture(name="real_guard")
def _real_guard(monkeypatch):
    """Point the real decoder + guard at SECRET, with the users read mocked."""
    monkeypatch.setattr(auth_guard, "SESSION_SECRET", SECRET)
    monkeypatch.setattr(auth_guard, "_decode_session", auth_guard._real_decode_session)
    users = MagicMock(name="table:users")
    users.select.return_value = []
    roles = MagicMock(name="table:user_roles")
    roles.select.return_value = []

    def factory(name):
        return {"users": users, "user_roles": roles}[name]

    monkeypatch.setattr(auth_guard, "table", factory)
    return users


def _token(user_id="user_alice", typ="session", ttl=3600):
    return session_tokens.mint_session(user_id, ttl=ttl, secret=SECRET, typ=typ)


def _row(**overrides):
    return [{"id": "user_alice", "deleted_at": None, "is_approved": True, **overrides}]


FRONTEND = "https://sapling.example"


@pytest.fixture(name="callback")
def _callback(monkeypatch):
    """Drive the real /google/callback past the Google network hops."""
    monkeypatch.setattr(config, "APP_ENV", "production")
    monkeypatch.setattr(auth_module, "_LOCAL_AUTO_APPROVE", False)
    monkeypatch.setattr(auth_module, "FRONTEND_URL", FRONTEND)
    set_auth_session_secret(monkeypatch, SECRET)
    monkeypatch.setattr(auth_module, "GOOGLE_AVAILABLE", True)
    monkeypatch.setattr("services.auth.signin._welcome_due", lambda *_a, **_k: False)
    monkeypatch.setattr(ach_module, "check_achievements", lambda *a, **k: None)

    creds = MagicMock(token="access-tok", refresh_token="refresh-tok", expiry=None)
    flow = MagicMock(credentials=creds)
    flow_cls = MagicMock()
    flow_cls.from_client_config.return_value = flow
    monkeypatch.setattr(auth_module, "Flow", flow_cls, raising=False)

    userinfo = MagicMock()
    userinfo.raise_for_status.return_value = None
    userinfo.json.return_value = {
        "id": "112233", "email": "student@bu.edu",
        "name": "Ada Lovelace", "picture": "https://example.com/a.png", "verified_email": True,
    }
    monkeypatch.setattr(httpx, "get", lambda *a, **k: userinfo)

    tables: dict = {}

    def factory(name):
        if name not in tables:
            m = MagicMock(name=f"table:{name}")
            for op in ("select", "insert", "update", "upsert"):
                getattr(m, op).return_value = []
            tables[name] = m
        return tables[name]

    set_auth_table(monkeypatch, factory)

    def _drive(nonce="n1"):
        cookie = auth_module._encode_oauth_cookie({"n": nonce, "cv": "verifier", "popup_id": None})
        state = auth_module._encode_state({"action": "signin", "n": nonce})
        client = TestClient(FastAPI())
        client.app.include_router(auth_module.router, prefix="/api/auth")
        client.cookies.set(auth_module.OAUTH_STATE_COOKIE, cookie)
        resp = client.get(f"/api/auth/google/callback?code=c&state={state}", follow_redirects=False)
        assert resp.status_code in (302, 307)
        return urlparse(resp.headers["location"])

    return _drive, factory, flow


def _token_at(iat: float, user_id: str = "user_alice", ttl: int = config.SESSION_MAX_AGE_SECONDS) -> str:
    """A session token issued at `iat` (unix seconds)."""
    original = session_tokens._now
    session_tokens._now = lambda: iat
    try:
        return session_tokens.mint_session(user_id, ttl=ttl, secret=SECRET)
    finally:
        session_tokens._now = original


@pytest.fixture
def admin_guard(real_guard, monkeypatch):
    """The real admin guard over an approved account with the admin role."""
    real_guard.select.return_value = _row()
    roles = auth_guard.table("user_roles")
    roles.select.return_value = [{"role_id": 1, "roles": {"slug": "admin"}}]
    monkeypatch.setattr(auth_guard, "get_session_user_id", auth_guard._real_get_session_user_id)
    monkeypatch.setattr(auth_guard, "require_admin", auth_guard._real_require_admin)
    return roles


#: A non-demo HS256 signing JWK (>= 32 bytes).
FRESH_JWK = '{"kty":"oct","k":"' + "eA" * 22 + '"}'


def _set_required(monkeypatch, **overrides):
    base = {
        "SUPABASE_URL": "https://x.supabase.co",
        "SUPABASE_SERVICE_KEY": "service-key",
        "GEMINI_API_KEY": "gemini-key",
        "ANTHROPIC_API_KEY": "anthropic-key",
        "SESSION_SECRET": "x" * 40,  # >= 32 bytes (strong)
        "IS_LOCAL": False,
        "APP_ENV": "production",
        "FRONTEND_URL": "http://localhost:3000",
        "GOOGLE_AUTH_REDIRECT_URI": "http://localhost:5000/api/auth/google/callback",
        "SECURE_COOKIES_EXPLICIT": False,
    }
    base.update(overrides)
    # A fresh key, not conftest's committed all-zero test key (refused outside
    # local, see TestCommittedDemoSecrets).
    monkeypatch.setenv("ENCRYPTION_KEY", base.pop("ENCRYPTION_KEY", "ab" * 32))
    # The user-scoped credential every request runs under (db/scope.py):
    # required outside local (TestUserScopeKeys). A fresh key, not the demo.
    for env, value in (("SUPABASE_JWT_SIGNING_KEY", base.pop("SUPABASE_JWT_SIGNING_KEY", FRESH_JWK)),
                       ("SUPABASE_ANON_KEY", base.pop("SUPABASE_ANON_KEY", "anon-key"))):
        if value is None:
            monkeypatch.delenv(env, raising=False)
        else:
            monkeypatch.setenv(env, value)
    for name in config._PLATFORM_MARKERS:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.delenv("SAPLING_MODEL_MODE", raising=False)
    for k, v in base.items():
        monkeypatch.setattr(config, k, v)
