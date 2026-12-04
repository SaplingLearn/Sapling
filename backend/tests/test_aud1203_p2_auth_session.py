"""Audit 12-03, phase 2 (auth and session): the open findings, as tests.

Each test asserts the SAFE behaviour and is a strict xfail, so CI stays where
it is and the test flips the moment the finding is fixed. The write-up is
docs/security/audit-1203/phase-2-auth-session.md.

AUD-P2-01 (medium). The local APP_ENVs arm two credentials that need nothing
from the caller: ``POST /api/auth/test-login`` (a session for any user id) and
the SESSION_SECRET committed to the repository (anyone can sign a session with
it). ``config.validate_config`` refuses those modes on a process that "looks
deployed", but that test reads the FRONTEND_URL / OAuth redirect / platform
variables only. It never asks where the DATA lives, so a backend started with
``APP_ENV=local`` against a hosted Supabase project (what backend/.env.example
describes: its SUPABASE_URL is ``https://<ref>.supabase.co`` and it says "set
APP_ENV=local" to run it on your own machine) boots with both armed, listening
on 0.0.0.0 (``python main.py``, the Dockerfile, docker-compose's 5000:5000).
Anyone who can reach the port holds every account in that database. The seed
CLI and the local seed watcher already refuse this shape through
``db.seed_helpers.is_local_backend`` (a local APP_ENV AND a loopback Supabase).

AUD-P2-02 (low). The calendar-connect state cookie is the only thing that
ties Google's callback to the student who started the connect, and it is a
plain-named cookie: a page on any sibling ``*.saplinglearn.com`` host can set
one for the whole domain (cookie tossing), which is the threat sec2 M1 moved
the session and sign-in nonce cookies to ``__Host-`` names for.
"""
from unittest.mock import MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import config
import routes.auth as auth_module
import routes.calendar_connect as cal
from services import auth_guard
from tests.split_patches import set_auth_session_secret

HOSTED_SUPABASE_URL = "https://abcdefghijklmnopqrst.supabase.co"
STRONG_SECRET = "aud1203-p2-session-secret-0123456789abcdef"
DEMO_SECRET = "sapling-local-dev-session-secret-change-only-if-you-know-why"


def _local_process(monkeypatch, *, app_env: str, **overrides) -> None:
    """A process in a local APP_ENV with nothing that `real_deployment_markers`
    reads: loopback FRONTEND_URL and OAuth redirect, no SECURE_COOKIES, no
    hosting-platform variable (the shape of
    tests/test_config_validation_failclosed.py::_set_required)."""
    base = {
        "SUPABASE_URL": "http://127.0.0.1:54321",
        "SUPABASE_SERVICE_KEY": "service-key",
        "GEMINI_API_KEY": "gemini-key",
        "ANTHROPIC_API_KEY": "anthropic-key",
        "SESSION_SECRET": STRONG_SECRET,
        "APP_ENV": app_env,
        "IS_LOCAL": True,
        "FRONTEND_URL": "http://localhost:3000",
        "GOOGLE_AUTH_REDIRECT_URI": "http://localhost:5000/api/auth/google/callback",
        "SECURE_COOKIES": False,
        "SECURE_COOKIES_EXPLICIT": False,
    }
    base.update(overrides)
    monkeypatch.setenv("ENCRYPTION_KEY", "ab" * 32)
    for name in config._PLATFORM_MARKERS:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.delenv("SAPLING_MODEL_MODE", raising=False)
    for key, value in base.items():
        monkeypatch.setattr(config, key, value)
    monkeypatch.setattr(auth_guard, "SESSION_SECRET", base["SESSION_SECRET"])


def _boot_refused() -> bool:
    try:
        config.validate_config()
    except RuntimeError:
        return True
    return False


@pytest.fixture
def auth_client() -> TestClient:
    app = FastAPI()
    app.include_router(auth_module.router, prefix="/api/auth")
    return TestClient(app)


# ── AUD-P2-01 ────────────────────────────────────────────────────────────────


class TestLocalModeAgainstAHostedDatabase:
    @pytest.mark.parametrize("app_env", ["local", "test"])
    def test_control_test_login_works_on_a_loopback_database(self, monkeypatch, auth_client, app_env):
        """The developer's real local stack keeps working: this is the shape
        the E2E slots, CI and the security range run."""
        _local_process(monkeypatch, app_env=app_env)
        assert not _boot_refused()
        resp = auth_client.post("/api/auth/test-login", json={"user_id": "user_alice"})
        assert resp.status_code == 200

    @pytest.mark.xfail(
        strict=True,
        reason="AUD-P2-01: test-login is armed on a local APP_ENV whatever database the process uses",
    )
    @pytest.mark.parametrize("app_env", ["local", "test"])
    def test_test_login_is_not_armed_against_a_hosted_database(self, monkeypatch, auth_client, app_env):
        _local_process(monkeypatch, app_env=app_env, SUPABASE_URL=HOSTED_SUPABASE_URL)

        refused = _boot_refused()
        resp = auth_client.post("/api/auth/test-login", json={"user_id": "user_alice"})

        assert refused or resp.status_code == 404, (
            f"APP_ENV={app_env!r} with a hosted SUPABASE_URL booted and minted a session "
            "for an arbitrary user id with no credential"
        )

    @pytest.mark.xfail(
        strict=True,
        reason="AUD-P2-01: the committed demo SESSION_SECRET is accepted on a local APP_ENV with a hosted database",
    )
    @pytest.mark.parametrize("app_env", ["local", "test", "dev", "development"])
    def test_the_committed_session_secret_is_refused_against_a_hosted_database(self, monkeypatch, app_env):
        """`dev` / `development` do not arm test-login, but they accept the
        published secret, and a session signed with it is as good."""
        assert DEMO_SECRET in config.KNOWN_DEMO_SESSION_SECRETS
        _local_process(
            monkeypatch, app_env=app_env, SUPABASE_URL=HOSTED_SUPABASE_URL, SESSION_SECRET=DEMO_SECRET,
        )
        assert _boot_refused()

    @pytest.mark.xfail(
        strict=True,
        reason="AUD-P2-01: a public hostname over plain http is not a deployment marker",
    )
    def test_a_public_hostname_over_plain_http_is_a_deployment(self, monkeypatch):
        """The marker test needs https. Note for whoever fixes this:
        test_config_validation_failclosed.py pins today's answer for this very
        URL (`test_local_or_plain_http_frontend_is_not_a_marker`)."""
        _local_process(monkeypatch, app_env="local", FRONTEND_URL="http://staging.saplinglearn.com")
        assert _boot_refused()


# ── AUD-P2-02 ────────────────────────────────────────────────────────────────


def _calendar_client(monkeypatch) -> TestClient:
    set_auth_session_secret(monkeypatch, "test-secret-key")
    flow = MagicMock(name="flow")
    flow.authorization_url.return_value = ("https://accounts.google.com/o/oauth2/auth?scope=calendar", "state")
    flow_cls = MagicMock(name="Flow")
    flow_cls.from_client_config.return_value = flow
    monkeypatch.setattr(cal, "Flow", flow_cls, raising=False)
    monkeypatch.setattr(cal, "GOOGLE_AVAILABLE", True, raising=False)
    monkeypatch.setattr(cal, "GOOGLE_CLIENT_ID", "cid", raising=False)
    app = FastAPI()
    app.include_router(cal.router, prefix="/api/calendar")
    return TestClient(app)


def _set_cookie_names(response) -> list[str]:
    return [header.split("=", 1)[0].strip() for header in response.headers.get_list("set-cookie")]


class TestCalendarStateCookieIsHostLocked:
    def test_control_the_state_cookie_is_set(self, monkeypatch):
        client = _calendar_client(monkeypatch)
        resp = client.get("/api/calendar/auth-url?user_id=user_a", follow_redirects=False)
        assert resp.status_code in (302, 307)
        assert _set_cookie_names(resp) == [cal.CALENDAR_OAUTH_STATE_COOKIE]

    @pytest.mark.xfail(
        strict=True,
        reason="AUD-P2-02: the calendar OAuth state cookie has no __Host- prefix, so a sibling subdomain can plant one",
    )
    def test_the_state_cookie_cannot_be_planted_by_a_sibling_subdomain(self, monkeypatch):
        """Over https the cookie that decides WHOSE account receives the Google
        Calendar tokens must be one only the callback's own host can set."""
        client = _calendar_client(monkeypatch)
        monkeypatch.setattr(cal, "SECURE_COOKIES", True)

        resp = client.get("/api/calendar/auth-url?user_id=user_a", follow_redirects=False)

        names = _set_cookie_names(resp)
        assert names, "no state cookie was set"
        assert all(name.startswith("__Host-") for name in names), names
