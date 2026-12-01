"""
Unit tests for routes/auth.py OAuth state hardening.

Covers:
- HMAC cookie round-trip (encode -> decode)
- Tampered cookie rejection (MAC and payload)
- _clean_popup_id charset/length validation
- _decode_state happy path
- Callback rejects when state nonce doesn't match cookie nonce
- Callback handles missing/malformed cookie via popup-aware error redirect
"""
import json
import base64

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import routes.auth as auth_module
from tests.split_patches import set_auth_session_secret

# Build a minimal app that mounts ONLY the auth router so these tests don't
# pull in main.py (which imports logfire and the full router stack).
_app = FastAPI()
_app.include_router(auth_module.router, prefix="/api/auth")
client = TestClient(_app)


# ── HMAC cookie round-trip ────────────────────────────────────────────────────


class TestOAuthCookieRoundTrip:
    def test_round_trip_returns_same_payload(self, monkeypatch):
        set_auth_session_secret(monkeypatch, "test-secret-key")
        payload = {"n": "abc123", "cv": "verifier", "popup_id": "popup-1"}
        cookie = auth_module._encode_oauth_cookie(payload)
        decoded = auth_module._decode_oauth_cookie(cookie)
        assert decoded == payload

    def test_tampered_mac_rejected(self, monkeypatch):
        set_auth_session_secret(monkeypatch, "test-secret-key")
        cookie = auth_module._encode_oauth_cookie(
            {"n": "abc123", "cv": "verifier", "popup_id": None}
        )
        payload_b64, sig_b64 = cookie.rsplit(".", 1)
        # flip a character in the signature
        bad_sig = ("A" if sig_b64[0] != "A" else "B") + sig_b64[1:]
        tampered = f"{payload_b64}.{bad_sig}"
        assert auth_module._decode_oauth_cookie(tampered) is None

    def test_tampered_payload_rejected(self, monkeypatch):
        set_auth_session_secret(monkeypatch, "test-secret-key")
        cookie = auth_module._encode_oauth_cookie(
            {"n": "abc123", "cv": "verifier", "popup_id": None}
        )
        _, sig_b64 = cookie.rsplit(".", 1)
        bogus_payload = base64.urlsafe_b64encode(
            json.dumps({"n": "evil", "cv": "x", "popup_id": None}).encode()
        ).decode().rstrip("=")
        tampered = f"{bogus_payload}.{sig_b64}"
        assert auth_module._decode_oauth_cookie(tampered) is None

    def test_missing_cookie_returns_none(self, monkeypatch):
        set_auth_session_secret(monkeypatch, "test-secret-key")
        assert auth_module._decode_oauth_cookie(None) is None
        assert auth_module._decode_oauth_cookie("") is None

    def test_malformed_cookie_returns_none(self, monkeypatch):
        set_auth_session_secret(monkeypatch, "test-secret-key")
        assert auth_module._decode_oauth_cookie("not-a-valid-cookie") is None
        assert auth_module._decode_oauth_cookie("only_payload_no_dot") is None

    def test_fallback_in_memory_store_round_trip(self, monkeypatch):
        # Without SESSION_SECRET, encode stashes the payload in an in-memory
        # dict keyed by nonce. Decode retrieves it. #174: this unsigned
        # fallback is local-dev only, so the test must declare local mode.
        set_auth_session_secret(monkeypatch, "")
        monkeypatch.setattr("services.auth.oauth_state.IS_LOCAL", True)
        auth_module._OAUTH_FALLBACK_STORE.clear()
        payload = {"n": "fallback-nonce", "cv": "verifier", "popup_id": "p"}
        cookie = auth_module._encode_oauth_cookie(payload)
        decoded = auth_module._decode_oauth_cookie(cookie)
        assert decoded == payload

    def test_fallback_unknown_nonce_returns_none(self, monkeypatch):
        set_auth_session_secret(monkeypatch, "")
        monkeypatch.setattr("services.auth.oauth_state.IS_LOCAL", True)
        auth_module._OAUTH_FALLBACK_STORE.clear()
        # Build a cookie payload whose nonce was never registered
        bogus = base64.urlsafe_b64encode(
            json.dumps({"n": "ghost", "cv": "x", "popup_id": None}).encode()
        ).decode().rstrip("=")
        assert auth_module._decode_oauth_cookie(bogus) is None


# ── Per-purpose derived keys (P1-10) ──────────────────────────────────────────

_KEY_SECRET = "p1-10-state-secret-at-least-32-bytes-long"


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _sign(key: bytes, payload: dict) -> str:
    """A cookie in the state format, signed with `key` (an independent
    re-implementation: no code under test)."""
    import hashlib
    import hmac

    payload_b64 = _b64(json.dumps(payload, separators=(",", ":")).encode())
    return f"{payload_b64}.{_b64(hmac.new(key, payload_b64.encode(), hashlib.sha256).digest())}"


def _session_request(token: str):
    from fastapi import Request

    return Request({
        "type": "http", "method": "GET", "path": "/probe",
        "headers": [(b"cookie", f"sapling_session={token}".encode())], "query_string": b"",
    })


class TestOAuthCookieDerivedKey:
    """The state cookie is signed with a key derived from SESSION_SECRET, not
    the raw secret that signs sessions, so neither verifies as the other."""

    STATE = {"n": "abc123", "cv": "verifier", "popup_id": None, "rt": None, "bh": None}

    @pytest.fixture(autouse=True)
    def _secret(self, monkeypatch):
        set_auth_session_secret(monkeypatch, _KEY_SECRET)

    def test_a_new_cookie_is_signed_with_the_derived_key(self):
        from services.auth.oauth_state import OAUTH_STATE_KEY_LABEL
        from services.session_tokens import derived_key

        cookie = auth_module._encode_oauth_cookie(self.STATE)
        assert cookie == _sign(derived_key(OAUTH_STATE_KEY_LABEL, secret=_KEY_SECRET), self.STATE)
        assert cookie != _sign(_KEY_SECRET.encode(), self.STATE)

    def test_a_cookie_signed_the_old_way_verifies_during_the_transition(self):
        legacy = _sign(_KEY_SECRET.encode(), self.STATE)
        assert auth_module._decode_oauth_cookie(legacy) == self.STATE

    def test_the_old_signature_is_refused_once_the_transition_ends(self, monkeypatch):
        monkeypatch.setattr("services.auth.oauth_state._LEGACY_STATE_SIG_ACCEPT_UNTIL", 0)
        assert auth_module._decode_oauth_cookie(_sign(_KEY_SECRET.encode(), self.STATE)) is None
        # The derived signature is unaffected.
        assert auth_module._decode_oauth_cookie(
            auth_module._encode_oauth_cookie(self.STATE)
        ) == self.STATE

    def test_a_tampered_legacy_cookie_is_refused(self):
        legacy = _sign(_KEY_SECRET.encode(), self.STATE)
        payload_b64, sig_b64 = legacy.rsplit(".", 1)
        evil_b64 = _b64(json.dumps({**self.STATE, "n": "evil"}, separators=(",", ":")).encode())
        assert auth_module._decode_oauth_cookie(f"{evil_b64}.{sig_b64}") is None
        bad_sig = ("A" if sig_b64[0] != "A" else "B") + sig_b64[1:]
        assert auth_module._decode_oauth_cookie(f"{payload_b64}.{bad_sig}") is None

    def test_a_cookie_signed_with_another_secret_is_refused(self):
        from services.auth.oauth_state import OAUTH_STATE_KEY_LABEL
        from services.session_tokens import derived_key

        other = "a-completely-different-secret-of-32-bytes"
        assert auth_module._decode_oauth_cookie(_sign(other.encode(), self.STATE)) is None
        assert auth_module._decode_oauth_cookie(
            _sign(derived_key(OAUTH_STATE_KEY_LABEL, secret=other), self.STATE)
        ) is None

    def test_a_session_token_is_not_a_state_cookie(self):
        """Even inside the transition, where the raw-secret signature is still
        accepted: a session's fields mark it as a session, not a state."""
        from services.session_tokens import mint_session

        assert auth_module._decode_oauth_cookie(mint_session("user_alice", secret=_KEY_SECRET)) is None
        legacy_session = _sign(_KEY_SECRET.encode(), {"user_id": "user_alice", "exp": 2**31})
        assert auth_module._decode_oauth_cookie(legacy_session) is None

    def test_a_state_cookie_is_not_a_session_even_with_session_fields(self, monkeypatch):
        """The P1-10 scenario: a state cookie that one day carries user_id /
        exp / typ still fails the session's signature check."""
        import time

        from fastapi import HTTPException

        from services import auth_guard

        monkeypatch.setattr(auth_guard, "SESSION_SECRET", _KEY_SECRET)
        now = time.time()
        session_shaped = {
            "user_id": "user_alice", "exp": int(now) + 600, "typ": "session",
            "iat": now, "iat_precision": "ms", "n": "abc123",
        }
        cookie = auth_module._encode_oauth_cookie(session_shaped)
        assert auth_module._decode_oauth_cookie(cookie) == session_shaped  # a valid state cookie
        with pytest.raises(HTTPException) as exc:
            auth_guard._real_decode_session(_session_request(cookie))
        assert exc.value.status_code == 401
        # Control: the same payload signed with the raw secret IS a session.
        raw = _sign(_KEY_SECRET.encode(), session_shaped)
        assert auth_guard._real_decode_session(_session_request(raw))["user_id"] == "user_alice"

    def test_a_state_cookie_is_not_a_handoff(self):
        from services.auth.handoff import HandoffRefused, verify_handoff

        cookie = auth_module._encode_oauth_cookie({
            "user_id": "user_alice", "exp": 2**31, "typ": "handoff",
            "jti": "j" * 24, "bh": "b" * 43,
        })
        with pytest.raises(HandoffRefused):
            verify_handoff(cookie, secret=_KEY_SECRET)

    def test_sign_in_and_calendar_cookies_do_not_cross(self):
        from services.auth.oauth_state import CALENDAR_OAUTH_STATE_KEY_LABEL

        calendar = auth_module._encode_oauth_cookie(
            {"n": "n1", "cv": "v", "uid": "user_alice"}, key_label=CALENDAR_OAUTH_STATE_KEY_LABEL,
        )
        signin = auth_module._encode_oauth_cookie(self.STATE)
        assert auth_module._decode_oauth_cookie(calendar) is None
        assert auth_module._decode_oauth_cookie(
            signin, key_label=CALENDAR_OAUTH_STATE_KEY_LABEL,
        ) is None
        assert auth_module._decode_oauth_cookie(
            calendar, key_label=CALENDAR_OAUTH_STATE_KEY_LABEL,
        )["uid"] == "user_alice"

    def test_every_derived_key_label_is_distinct(self):
        from services import email_service
        from services.auth import oauth_state, pending

        labels = [
            pending.PENDING_KEY_LABEL,
            email_service._HASH_LABEL,
            email_service._UNSUB_LABEL,
            oauth_state.OAUTH_STATE_KEY_LABEL,
            oauth_state.CALENDAR_OAUTH_STATE_KEY_LABEL,
        ]
        assert len(set(labels)) == len(labels)

    def test_the_existing_derived_keys_did_not_change(self):
        """Routing pending/email through derived_key must not rotate them:
        sent unsubscribe links and live pending tokens must keep verifying."""
        import hashlib
        import hmac

        from services.auth import pending

        assert pending._pending_token_key() == hmac.new(
            _KEY_SECRET.encode(), b"sapling-pending-v1", hashlib.sha256
        ).hexdigest()


# ── _clean_popup_id ───────────────────────────────────────────────────────────


class TestCleanPopupId:
    def test_valid_uuid_returned_as_is(self):
        uid = "550e8400-e29b-41d4-a716-446655440000"
        assert auth_module._clean_popup_id(uid) == uid

    def test_alphanumeric_with_underscore_ok(self):
        assert auth_module._clean_popup_id("popup_abc_123") == "popup_abc_123"

    def test_slash_rejected(self):
        assert auth_module._clean_popup_id("abc/def") is None

    def test_empty_string_rejected(self):
        assert auth_module._clean_popup_id("") is None

    def test_none_returns_none(self):
        assert auth_module._clean_popup_id(None) is None

    def test_overlong_rejected(self):
        assert auth_module._clean_popup_id("a" * 129) is None

    def test_max_length_accepted(self):
        s = "a" * 128
        assert auth_module._clean_popup_id(s) == s

    def test_special_chars_rejected(self):
        assert auth_module._clean_popup_id("abc def") is None
        assert auth_module._clean_popup_id("abc<script>") is None
        assert auth_module._clean_popup_id("abc.def") is None


# ── _decode_state happy path ──────────────────────────────────────────────────


class TestDecodeState:
    def test_round_trip(self):
        original = {"action": "signin", "n": "nonce-value"}
        encoded = auth_module._encode_state(original)
        assert auth_module._decode_state(encoded) == original

    def test_invalid_state_returns_empty(self):
        assert auth_module._decode_state("!!!not-base64!!!") == {}

    def test_empty_state_returns_empty(self):
        assert auth_module._decode_state("") == {}


# ── Callback nonce-mismatch / missing cookie via TestClient ───────────────────


class TestCallbackStateValidation:
    def test_missing_cookie_redirects_with_invalid_state(self, monkeypatch):
        set_auth_session_secret(monkeypatch, "test-secret-key")
        monkeypatch.setattr(auth_module, "GOOGLE_AVAILABLE", True)
        state_param = auth_module._encode_state({"action": "signin", "n": "any"})
        r = client.get(
            f"/api/auth/google/callback?code=foo&state={state_param}",
            follow_redirects=False,
        )
        assert r.status_code in (302, 307)
        assert "error=invalid_state" in r.headers["location"]

    def test_nonce_mismatch_redirects_with_invalid_state(self, monkeypatch):
        set_auth_session_secret(monkeypatch, "test-secret-key")
        monkeypatch.setattr(auth_module, "GOOGLE_AVAILABLE", True)
        cookie = auth_module._encode_oauth_cookie(
            {"n": "cookie-nonce", "cv": "verifier", "popup_id": None}
        )
        state_param = auth_module._encode_state(
            {"action": "signin", "n": "different-nonce"}
        )
        c = TestClient(_app)
        c.cookies.set(auth_module.OAUTH_STATE_COOKIE, cookie)
        r = c.get(
            f"/api/auth/google/callback?code=foo&state={state_param}",
            follow_redirects=False,
        )
        assert r.status_code in (302, 307)
        assert "error=invalid_state" in r.headers["location"]

    def test_popup_id_missing_when_cookie_missing(self, monkeypatch):
        # When cookie is missing, popup_id is unknown so failure goes through
        # the non-popup branch (the landing, `/?error=` — #756; the frontend
        # has no /auth page) and doesn't include popup_id.
        set_auth_session_secret(monkeypatch, "test-secret-key")
        monkeypatch.setattr(auth_module, "GOOGLE_AVAILABLE", True)
        state_param = auth_module._encode_state({"action": "signin", "n": "any"})
        r = client.get(
            f"/api/auth/google/callback?code=foo&state={state_param}",
            follow_redirects=False,
        )
        assert "popup_id" not in r.headers["location"]
        assert r.headers["location"].endswith("/?error=invalid_state")

    def test_tampered_cookie_redirects_with_invalid_state(self, monkeypatch):
        set_auth_session_secret(monkeypatch, "test-secret-key")
        monkeypatch.setattr(auth_module, "GOOGLE_AVAILABLE", True)
        state_param = auth_module._encode_state({"action": "signin", "n": "n1"})
        c = TestClient(_app)
        c.cookies.set(auth_module.OAUTH_STATE_COOKIE, "garbage.cookie.value")
        r = c.get(
            f"/api/auth/google/callback?code=foo&state={state_param}",
            follow_redirects=False,
        )
        assert r.status_code in (302, 307)
        assert "error=invalid_state" in r.headers["location"]

    def test_google_not_available_returns_error_redirect(self, monkeypatch):
        monkeypatch.setattr(auth_module, "GOOGLE_AVAILABLE", False)
        r = client.get(
            "/api/auth/google/callback?code=foo&state=bar",
            follow_redirects=False,
        )
        assert r.status_code in (302, 307)
        assert "error=google_not_configured" in r.headers["location"]


from unittest.mock import MagicMock, patch


class TestLastSignInStamp:
    def test_stamp_seam_writes_last_sign_in_at(self):
        from routes import auth as auth_routes

        with patch("services.auth.accounts.table") as t:
            users_table = MagicMock()
            users_table.update = MagicMock(return_value=[{}])
            t.return_value = users_table

            auth_routes._stamp_last_sign_in_for_test("u1")

        users_table.update.assert_called_once()
        update_payload = users_table.update.call_args.args[0]
        assert "last_sign_in_at" in update_payload
        assert update_payload["last_sign_in_at"]
        filters = users_table.update.call_args.args[1] if len(users_table.update.call_args.args) > 1 else users_table.update.call_args.kwargs.get("filters")
        assert filters == {"id": "eq.u1"}
