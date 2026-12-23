"""
Launch promo cards (/card, services/promo_cards).

- A code is URL-safe and only its sha256 reaches the database.
- /api/auth/google seals a well-formed `card` into the signed OAuth cookie;
  the callback hands it to the sign-in.
- A live card lets a NEW account in without the waitlist (approved), and
  approves an open-gate account; an account an admin removed stays out.
- An approved sign-in with a card claims it; a sign-in without one, or with a
  dead card, claims nothing.
- POST /api/card/preview is public; POST /api/card/claim needs a session,
  404s on a dead card and is idempotent through the SQL claim.
"""
# The `callback`-style fixtures are named as test parameters, which ruff
# reads as a redefinition (the repo's usual F811).
# ruff: noqa: F811
import hashlib
import secrets
from unittest.mock import MagicMock
from urllib.parse import urlparse

import httpx
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import config
import routes.auth as auth_module
import routes.promo_card as card_routes
import services.achievement_service as ach_module
import services.auth.signin as signin_module
import services.promo_cards.cards as cards_module
import services.promo_cards.claims as claims_module
from services import promo_cards
from tests.split_patches import set_auth_session_secret
from tests.test_auth_waitlist_approval import APPROVED_AT, FRONTEND, _tables

CODE = "Lc7mQ2vXk9TzR4bN"
CODE_HASH = hashlib.sha256(CODE.encode()).hexdigest()

_auth_app = FastAPI()
_auth_app.include_router(auth_module.router, prefix="/api/auth")
_card_app = FastAPI()
_card_app.include_router(card_routes.router, prefix="/api/card")


# ── codes ────────────────────────────────────────────────────────────────────


class TestCodes:
    @pytest.mark.parametrize("raw,clean", [
        (CODE, CODE), (f"  {CODE} ", CODE), ("abc-DEF_123", "abc-DEF_123"),
        ("short", None), ("has space inside", None), ("a" * 65, None),
        ("bad/char123", None), ("", None), (None, None), (123, None),
    ])
    def test_clean_code(self, raw, clean):
        assert promo_cards.clean_code(raw) == clean

    def test_hash_is_sha256_hex(self):
        assert promo_cards.code_hash(CODE) == CODE_HASH

    def test_cookie_fields_and_back(self):
        assert promo_cards.card_cookie_fields(CODE) == {"card": CODE}
        assert promo_cards.card_cookie_fields("no good!") == {}
        assert promo_cards.card_cookie_fields(None) == {}
        assert promo_cards.card_code_from({"card": CODE}) == CODE
        assert promo_cards.card_code_from({"card": "x"}) is None
        assert promo_cards.card_code_from({}) is None
        assert promo_cards.card_code_from(None) is None


# ── preview / claim over the SQL functions ───────────────────────────────────


class _Users:
    """The `users` PATCH a claim makes (the open-gate approval)."""

    def __init__(self, rows):
        self.rows = rows

    def update(self, data, filters, **_):
        from tests.db_fakes import match_filters

        hit = [r for r in self.rows if match_filters(r, filters)]
        for r in hit:
            r.update(data)
        return hit


def _rpc(monkeypatch, answers: dict, users: list | None = None):
    calls: list = []
    store = _Users(users if users is not None else [])
    monkeypatch.setattr(claims_module, "table", lambda name: store)
    monkeypatch.setattr(claims_module, "clear_account_state_cache", lambda uid=None: calls.append(("cache", uid)))

    def fake(fn, params, **_):
        calls.append((fn, params))
        answer = answers[fn]
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(cards_module, "rpc", fake)
    monkeypatch.setattr(claims_module, "rpc", fake)
    return calls


class TestPreview:
    def test_live_card(self, monkeypatch):
        calls = _rpc(monkeypatch, {"promo_card_preview": {
            "valid": True, "tier": "pro", "tier_name": "Pro", "slots_left": 37}})
        assert promo_cards.preview(CODE) == {
            "valid": True, "tier": "pro", "tier_name": "Pro", "slots_left": 37}
        assert calls == [("promo_card_preview", {"p_code_hash": CODE_HASH})]

    def test_list_wrapped_answer(self, monkeypatch):
        _rpc(monkeypatch, {"promo_card_preview": [{"promo_card_preview": {
            "valid": True, "tier": "plus", "tier_name": "Plus", "slots_left": 0}}]})
        assert promo_cards.preview(CODE)["slots_left"] == 0

    def test_dead_card_says_nothing_else(self, monkeypatch):
        _rpc(monkeypatch, {"promo_card_preview": {"valid": False}})
        assert promo_cards.preview(CODE) == {"valid": False}

    def test_malformed_code_never_reaches_the_database(self, monkeypatch):
        calls = _rpc(monkeypatch, {})
        assert promo_cards.preview("nope") == {"valid": False}
        assert calls == []

    def test_grants_access_fails_closed(self, monkeypatch):
        _rpc(monkeypatch, {"promo_card_preview": RuntimeError("db down")})
        assert promo_cards.grants_access(CODE) is False
        assert promo_cards.grants_access(None) is False


class TestClaim:
    def test_claimed_with_premium_clears_the_budget_cache_and_logs(self, monkeypatch):
        calls = _rpc(monkeypatch, {"promo_card_claim": {
            "status": "claimed", "premium": True, "tier": "pro", "slots_left": 99}})
        cleared, events = [], []
        monkeypatch.setattr(claims_module.llm_budget, "clear_llm_budget_cache",
                            lambda uid=None: cleared.append(uid))
        monkeypatch.setattr(claims_module.events_service, "log_event",
                            lambda *a, **k: events.append((a, k)))
        result = promo_cards.claim("user_1", CODE)
        assert result.as_json() == {"status": "claimed", "premium": True,
                                    "tier": "pro", "slots_left": 99}
        assert calls[0] == ("promo_card_claim", {"p_code_hash": CODE_HASH, "p_user_id": "user_1"})
        assert cleared == ["user_1"]
        assert events[0][0] == ("promo_card.claimed",)
        assert events[0][1]["payload"] == {"premium": True, "tier": "pro"}

    def test_a_claim_approves_an_open_gate_account_but_never_a_removed_one(self, monkeypatch):
        users = [
            {"id": "user_open", "is_approved": False, "open_access_at": "2026-11-16T12:00:00+00:00"},
            {"id": "user_removed", "is_approved": False, "open_access_at": None},
        ]
        answer = {"status": "claimed", "premium": False, "tier": None, "slots_left": 0}
        calls = _rpc(monkeypatch, {"promo_card_claim": answer}, users)
        monkeypatch.setattr(claims_module.events_service, "log_event", lambda *a, **k: None)
        promo_cards.claim("user_open", CODE)
        promo_cards.claim("user_removed", CODE)
        assert users[0]["is_approved"] is True
        assert users[1]["is_approved"] is False
        assert ("cache", "user_open") in calls and ("cache", "user_removed") not in calls

    def test_already_claimed_logs_nothing(self, monkeypatch):
        _rpc(monkeypatch, {"promo_card_claim": {
            "status": "already", "premium": False, "tier": "pro", "slots_left": 0}})
        events = []
        monkeypatch.setattr(claims_module.events_service, "log_event",
                            lambda *a, **k: events.append(a))
        assert promo_cards.claim("user_1", CODE).status == "already"
        assert events == []

    def test_unexpected_answer_raises(self, monkeypatch):
        _rpc(monkeypatch, {"promo_card_claim": {"status": "weird"}})
        with pytest.raises(ValueError):
            promo_cards.claim("user_1", CODE)

    def test_bad_code_is_invalid_without_a_call(self, monkeypatch):
        calls = _rpc(monkeypatch, {})
        assert promo_cards.claim("user_1", "??").status == "invalid"
        assert calls == []

    def test_claim_after_sign_in_never_raises(self, monkeypatch):
        _rpc(monkeypatch, {"promo_card_claim": RuntimeError("db down")})
        promo_cards.claim_after_sign_in("user_1", CODE)  # logged, not raised


# ── /api/auth/google seals the card ──────────────────────────────────────────


def test_google_login_seals_a_well_formed_card_in_the_state_cookie(monkeypatch):
    set_auth_session_secret(monkeypatch, "test-secret-key")
    monkeypatch.setattr(auth_module, "GOOGLE_AVAILABLE", True)
    monkeypatch.setattr(auth_module, "GOOGLE_CLIENT_ID", "client-id")
    flow = MagicMock()
    flow.authorization_url.return_value = ("https://accounts.google.com/o/oauth2/auth", None)
    flow_cls = MagicMock()
    flow_cls.from_client_config.return_value = flow
    monkeypatch.setattr(auth_module, "Flow", flow_cls, raising=False)
    client = TestClient(_auth_app)

    resp = client.get(f"/api/auth/google?card={CODE}", follow_redirects=False)
    payload = auth_module._decode_oauth_cookie(resp.cookies.get(auth_module.OAUTH_STATE_COOKIE))
    assert payload["card"] == CODE

    resp = client.get("/api/auth/google?card=%3Cscript%3E", follow_redirects=False)
    payload = auth_module._decode_oauth_cookie(resp.cookies.get(auth_module.OAUTH_STATE_COOKIE))
    assert "card" not in payload


# ── the callback ─────────────────────────────────────────────────────────────


@pytest.fixture
def card_callback(monkeypatch):
    """Drive the real /google/callback with a card sealed in the OAuth cookie
    (as tests/test_auth_waitlist_approval.py's `callback` does without one)."""
    monkeypatch.setattr(config, "APP_ENV", "production")
    monkeypatch.setattr(auth_module, "_LOCAL_AUTO_APPROVE", False)
    monkeypatch.setattr(auth_module, "FRONTEND_URL", FRONTEND)
    set_auth_session_secret(monkeypatch, "test-secret-key")
    monkeypatch.setattr(auth_module, "GOOGLE_AVAILABLE", True)
    monkeypatch.setattr(signin_module, "gate_open", lambda: False)
    creds = MagicMock(token="access-tok", refresh_token="refresh-tok", expiry=None)
    flow_cls = MagicMock()
    flow_cls.from_client_config.return_value = MagicMock(credentials=creds)
    monkeypatch.setattr(auth_module, "Flow", flow_cls, raising=False)
    monkeypatch.setattr(ach_module, "check_achievements", lambda *a, **k: None)

    state = {"live": True, "claims": []}
    monkeypatch.setattr(signin_module, "grants_access",
                        lambda code: bool(code) and code == CODE and state["live"])
    monkeypatch.setattr(signin_module, "claim_after_sign_in",
                        lambda uid, code: state["claims"].append((uid, code)))

    def _drive(*, card=CODE, email="someone@gmail.com"):
        userinfo = MagicMock()
        userinfo.raise_for_status.return_value = None
        userinfo.json.return_value = {
            "id": "112233", "email": email, "name": "Ada Lovelace",
            "picture": "https://example.com/a.png", "verified_email": True,
        }
        monkeypatch.setattr(httpx, "get", lambda *a, **k: userinfo)
        nonce = secrets.token_urlsafe(8)
        cookie = auth_module._encode_oauth_cookie(
            {"n": nonce, "cv": "verifier", "popup_id": None, **({"card": card} if card else {})})
        st = auth_module._encode_state({"action": "signin", "n": nonce})
        client = TestClient(_auth_app)
        client.cookies.set(auth_module.OAUTH_STATE_COOKIE, cookie)
        resp = client.get(f"/api/auth/google/callback?code=c&state={st}", follow_redirects=False)
        return urlparse(resp.headers["location"]).path

    _drive.state = state
    return _drive


def _user_upsert(tables):
    call = tables["users"].upsert.call_args
    return call.args[0] if call else None


class TestSignInWithCard:
    def test_new_person_with_a_live_card_skips_the_waitlist_and_claims(self, card_callback, monkeypatch):
        tables = _tables(monkeypatch, users_rows=[], waitlist_rows=[])
        assert card_callback() == "/auth/callback"
        row = _user_upsert(tables)
        assert row["is_approved"] is True and row["open_access_at"] is None
        assert card_callback.state["claims"] == [("user_112233", CODE)]

    def test_dead_card_is_no_card(self, card_callback, monkeypatch):
        card_callback.state["live"] = False
        tables = _tables(monkeypatch, users_rows=[], waitlist_rows=[])
        assert card_callback() == "/pending"
        assert _user_upsert(tables) is None
        assert card_callback.state["claims"] == []

    def test_no_card_is_the_old_flow(self, card_callback, monkeypatch):
        _tables(monkeypatch, users_rows=[], waitlist_rows=[])
        assert card_callback(card=None) == "/pending"
        assert card_callback.state["claims"] == []

    def test_existing_approved_account_claims(self, card_callback, monkeypatch):
        _tables(monkeypatch, users_rows=[{"id": "user_112233", "is_approved": True,
                                          "open_access_at": None, "deleted_at": None}])
        assert card_callback() == "/auth/callback"
        assert card_callback.state["claims"] == [("user_112233", CODE)]

    def test_open_gate_account_is_approved_by_the_card(self, card_callback, monkeypatch):
        tables = _tables(monkeypatch, users_rows=[{
            "id": "user_112233", "is_approved": False,
            "open_access_at": "2026-11-16T12:00:00+00:00", "deleted_at": None}])
        assert card_callback() == "/auth/callback"
        assert any(c.args and c.args[0] == {"is_approved": True}
                   for c in tables["users"].update.call_args_list)
        assert card_callback.state["claims"] == [("user_112233", CODE)]

    def test_card_never_readmits_an_account_an_admin_removed(self, card_callback, monkeypatch):
        tables = _tables(monkeypatch, users_rows=[{
            "id": "user_112233", "is_approved": False, "open_access_at": None,
            "deleted_at": None}])
        assert card_callback() == "/pending"
        assert not any(c.args and c.args[0] == {"is_approved": True}
                       for c in tables["users"].update.call_args_list)
        assert card_callback.state["claims"] == []

    def test_deleted_account_stays_refused(self, card_callback, monkeypatch):
        _tables(monkeypatch, users_rows=[{"id": "user_112233", "is_approved": True,
                                          "deleted_at": APPROVED_AT}])
        assert card_callback() == "/"
        assert card_callback.state["claims"] == []


class TestSignInWithCardGateOpen:
    """The same sign-ins with `open_access` on (the gate open). A card still
    approves outright and claims, so the account keeps its access when the
    gate closes; only the cardless and dead-card cases change (the gate lets
    them in, marked, and nothing is claimed)."""

    @pytest.fixture(autouse=True)
    def _gate_open(self, card_callback, monkeypatch):
        # After card_callback, which closes the gate for the class above.
        monkeypatch.setattr(signin_module, "gate_open", lambda: True)

    def test_new_person_with_a_live_card_is_approved_not_just_marked(self, card_callback, monkeypatch):
        tables = _tables(monkeypatch, users_rows=[], waitlist_rows=[])
        assert card_callback() == "/auth/callback"
        row = _user_upsert(tables)
        assert row["is_approved"] is True and row["open_access_at"] is None
        assert card_callback.state["claims"] == [("user_112233", CODE)]

    @pytest.mark.parametrize("card", [None, "dead"])
    def test_no_card_or_a_dead_one_comes_in_through_the_gate_and_claims_nothing(
            self, card_callback, monkeypatch, card):
        if card == "dead":
            card_callback.state["live"] = False
        tables = _tables(monkeypatch, users_rows=[], waitlist_rows=[])
        assert card_callback(card=CODE if card else None) == "/auth/callback"
        row = _user_upsert(tables)
        assert row["is_approved"] is False and row["open_access_at"]
        assert card_callback.state["claims"] == []

    def test_open_gate_account_is_approved_by_the_card(self, card_callback, monkeypatch):
        tables = _tables(monkeypatch, users_rows=[{
            "id": "user_112233", "is_approved": False,
            "open_access_at": "2026-11-16T12:00:00+00:00", "deleted_at": None}])
        assert card_callback() == "/auth/callback"
        assert any(c.args and c.args[0] == {"is_approved": True}
                   for c in tables["users"].update.call_args_list)
        assert card_callback.state["claims"] == [("user_112233", CODE)]

    def test_card_never_readmits_an_account_an_admin_removed(self, card_callback, monkeypatch):
        tables = _tables(monkeypatch, users_rows=[{
            "id": "user_112233", "is_approved": False, "open_access_at": None,
            "deleted_at": None}])
        assert card_callback() == "/pending"
        assert not any(c.args and c.args[0] == {"is_approved": True}
                       for c in tables["users"].update.call_args_list)
        assert card_callback.state["claims"] == []


# ── /api/card ────────────────────────────────────────────────────────────────


@pytest.fixture
def card_client(monkeypatch):
    monkeypatch.setattr(card_routes, "enforce_abuse_limit", lambda *a, **k: None)
    return TestClient(_card_app)


class TestCardRoutes:
    def test_preview_is_public(self, card_client, monkeypatch):
        monkeypatch.setattr(card_routes, "preview", lambda code: {
            "valid": True, "tier": "pro", "tier_name": "Pro", "slots_left": 12})
        resp = card_client.post("/api/card/preview", json={"code": CODE})
        assert resp.status_code == 200 and resp.json()["slots_left"] == 12

    def test_preview_store_down_is_503(self, card_client, monkeypatch):
        def boom(code):
            raise RuntimeError("db down")
        monkeypatch.setattr(card_routes, "preview", boom)
        assert card_client.post("/api/card/preview", json={"code": CODE}).status_code == 503

    def test_claim_needs_a_session(self, card_client, monkeypatch):
        def no_session(request):
            raise HTTPException(status_code=401, detail="Not authenticated")
        monkeypatch.setattr(card_routes, "get_session_user_id", no_session)
        assert card_client.post("/api/card/claim", json={"code": CODE}).status_code == 401

    def test_claim_for_the_caller(self, card_client, monkeypatch):
        monkeypatch.setattr(card_routes, "get_session_user_id", lambda request: "user_1")
        seen = []

        def fake_claim(uid, code):
            seen.append((uid, code))
            return promo_cards.ClaimResult("claimed", premium=True, tier="pro", slots_left=3)
        monkeypatch.setattr(card_routes, "claim", fake_claim)
        resp = card_client.post("/api/card/claim", json={"code": CODE})
        assert resp.status_code == 200
        assert resp.json() == {"status": "claimed", "premium": True, "tier": "pro", "slots_left": 3}
        assert seen == [("user_1", CODE)]

    def test_claim_dead_card_is_404(self, card_client, monkeypatch):
        monkeypatch.setattr(card_routes, "get_session_user_id", lambda request: "user_1")
        monkeypatch.setattr(card_routes, "claim", lambda uid, code: promo_cards.ClaimResult("invalid"))
        assert card_client.post("/api/card/claim", json={"code": CODE}).status_code == 404

    def test_body_is_bounded(self, card_client):
        assert card_client.post("/api/card/preview", json={"code": "x" * 500}).status_code == 422

