"""Admin passkeys (services/admin_passkeys/): the admin console's second factor.

* The proof cookie: signed with its own derived key, so it never verifies as a
  session (nor a session as it); expiry, tampering, a date ahead.
* The guard behind `auth_guard.require_admin` with the `admin_passkeys` flag
  on: no passkey -> 401 `passkey_setup_required`; no fresh proof -> 401
  `passkey_required` (7 days; 30 minutes for destructive routes); a proof for
  another admin, for a removed passkey or older than a sign-out never counts.
  Flag off: the Google step-up exactly as before.
* The ceremonies end to end over HTTP, through py_webauthn's real
  verification (tests/webauthn_soft.py answers like a browser): the first
  passkey needs a recent Google sign-in, every later one a recent passkey
  check; a challenge answers once; another origin, another relying party or
  no user verification is refused.

The suite-wide `_bypass_session_auth` stub replaces the guard; these tests
reach the real one through the `_real_*` handles conftest keeps.
"""
from __future__ import annotations

import time
import uuid
from typing import Any
from unittest.mock import MagicMock

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import config
from routes import admin_passkeys as admin_routes
from routes import auth_passkeys as auth_routes
from services import auth_guard, feature_flags, session_tokens
from services.admin_passkeys import flows, guard, store
from services.admin_passkeys import proof as proof_cookie
from tests.webauthn_soft import SoftAuthenticator

SECRET = "admin-passkeys-session-secret-at-least-32-bytes"
ADMIN = "user_ada"
OTHER = "user_bob"
WEEK = 7 * 24 * 3600
HALF_HOUR = 30 * 60


# ── An in-memory PostgREST table for the store ───────────────────────────────


def _matches(row: dict[str, Any], filters: dict[str, str]) -> bool:
    for column, expr in filters.items():
        if column == "order":
            continue
        op, _, value = expr.partition(".")
        cell = row.get(column)
        if op == "eq" and str(cell) != value:
            return False
        if op == "in" and str(cell) not in value.strip("()").split(","):
            return False
        if op == "gt" and not (cell is not None and str(cell) > value):
            return False
        if op == "lt" and not (cell is not None and str(cell) < value):
            return False
    return True


class FakeTable:
    def __init__(self, rows: list[dict[str, Any]], unique: tuple[str, ...] = ()):
        self.rows = rows
        self.unique = unique

    def select(self, columns: str, filters: dict[str, str] | None = None) -> list[dict[str, Any]]:
        wanted = [c.strip() for c in columns.split(",")]
        return [{c: r.get(c) for c in wanted} for r in self.rows if _matches(r, filters or {})]

    def insert(self, data: dict[str, Any]) -> list[dict[str, Any]]:
        for column in self.unique:
            if any(r.get(column) == data.get(column) for r in self.rows):
                raise UniqueViolation()
        row = {"id": str(uuid.uuid4()), "created_at": "2026-12-11T00:00:00+00:00", **data}
        self.rows.append(row)
        return [dict(row)]

    def update(self, data: dict[str, Any], filters: dict[str, str], **_kw) -> list[dict[str, Any]]:
        hit = [r for r in self.rows if _matches(r, filters)]
        for r in hit:
            r.update(data)
        return hit

    def delete(self, filters: dict[str, str]) -> list[dict[str, Any]]:
        gone = [r for r in self.rows if _matches(r, filters)]
        self.rows[:] = [r for r in self.rows if r not in gone]
        return gone


class UniqueViolation(Exception):
    pass


@pytest.fixture
def db(monkeypatch):
    tables = {
        store.PASSKEYS: FakeTable([], unique=("credential_id",)),
        store.CHALLENGES: FakeTable([]),
        "users": FakeTable([{"id": ADMIN, "email": "ada@example.edu"}, {"id": OTHER, "email": "bob@example.edu"}]),
        "user_roles": FakeTable([
            {"user_id": ADMIN, "roles.slug": "admin"}, {"user_id": OTHER, "roles.slug": "admin"},
        ]),
    }
    monkeypatch.setattr(store, "table", lambda name: tables[name])
    monkeypatch.setattr(flows, "is_unique_violation", lambda exc: isinstance(exc, UniqueViolation))
    return tables


@pytest.fixture
def audits(monkeypatch):
    seen: list[tuple] = []
    monkeypatch.setattr(flows, "log_admin_action", lambda *a, **k: seen.append(a))
    return seen


@pytest.fixture
def flag(monkeypatch):
    state = {"on": True}
    real = feature_flags.last_known_flag_on

    def fake(key, user_id):
        return state["on"] if key == guard.FLAG else real(key, user_id)

    monkeypatch.setattr(feature_flags, "last_known_flag_on", fake)
    return state


@pytest.fixture
def env(monkeypatch, db, audits, flag):
    """The real guard over an approved admin, a local relying party, and the
    in-memory passkey tables."""
    monkeypatch.setattr(config, "SESSION_SECRET", SECRET)
    monkeypatch.setattr(auth_guard, "SESSION_SECRET", SECRET)
    monkeypatch.setattr(config, "SECURE_COOKIES", False)
    monkeypatch.setattr(config, "FRONTEND_URL", "http://localhost:3000")
    monkeypatch.setattr(config, "APP_ENV", "test")
    monkeypatch.setattr(config, "WEBAUTHN_RP_ID", "localhost")
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    monkeypatch.setattr(flows, "check_rate_limit", lambda *a, **k: None)
    monkeypatch.setattr(auth_guard, "_decode_session", auth_guard._real_decode_session)
    monkeypatch.setattr(auth_guard, "get_session_user_id", auth_guard._real_get_session_user_id)
    monkeypatch.setattr(auth_guard, "require_admin", auth_guard._real_require_admin)
    monkeypatch.setattr(auth_guard, "require_admin_recent", auth_guard._real_require_admin_recent)
    auth_guard.clear_account_state_cache()

    users = MagicMock(name="table:users")
    users.select.side_effect = lambda *_a, **kw: [{
        "id": kw["filters"]["id"].removeprefix("eq."), "deleted_at": None, "is_approved": True,
        "sessions_valid_after": state["valid_after"],
    }]
    roles = MagicMock(name="table:user_roles")
    roles.select.side_effect = lambda *_a, **kw: (
        [{"role_id": 1, "roles": {"slug": "admin"}}]
        if kw["filters"]["user_id"].removeprefix("eq.") in state["admins"] else []
    )
    monkeypatch.setattr(auth_guard, "table", lambda name: {"users": users, "user_roles": roles}[name])
    state: dict[str, Any] = {"valid_after": None, "admins": {ADMIN, OTHER}}
    yield state
    auth_guard.clear_account_state_cache()


def _session(user_id: str = ADMIN, *, signed_in_ago: float = 60) -> str:
    original = session_tokens._now
    session_tokens._now = lambda: time.time() - signed_in_ago
    try:
        return session_tokens.mint_session(user_id, ttl=config.SESSION_MAX_AGE_SECONDS, secret=SECRET)
    finally:
        session_tokens._now = original


def _request(session: str | None = None, proof: str | None = None):
    from starlette.requests import Request

    cookies = []
    if session:
        cookies.append(f"sapling_session={session}")
    if proof:
        cookies.append(f"{proof_cookie.PLAIN_COOKIE_NAME}={proof}")
    headers = [(b"cookie", "; ".join(cookies).encode())] if cookies else []
    return Request({"type": "http", "method": "GET", "path": "/probe", "headers": headers, "query_string": b""})


def _code(exc: pytest.ExceptionInfo) -> str | None:
    detail = exc.value.detail
    return detail.get("code") if isinstance(detail, dict) else None


def _add_passkey(db, user_id: str = ADMIN) -> str:
    row = db[store.PASSKEYS].insert({
        "user_id": user_id, "credential_id": uuid.uuid4().hex, "public_key": "x",
        "sign_count": 0, "transports": [], "name": "Laptop",
    })[0]
    return row["id"]


# ── The proof cookie ─────────────────────────────────────────────────────────


class TestProof:
    def test_round_trip(self, env):
        token = proof_cookie.mint_proof(ADMIN, "pk-1")
        found = proof_cookie.parse_proof(token)
        assert found and found.user_id == ADMIN and found.passkey_id == "pk-1"
        assert abs(found.issued_at - time.time()) < 5

    def test_tampered_payload_or_signature_is_refused(self, env):
        token = proof_cookie.mint_proof(ADMIN, "pk-1")
        payload, sig = token.split(".")
        forged = proof_cookie._b64(proof_cookie._unb64(payload).replace(ADMIN.encode(), OTHER.encode()))
        assert proof_cookie.parse_proof(f"{forged}.{sig}") is None
        assert proof_cookie.parse_proof(f"{payload}.{sig[:-2]}AA") is None
        assert proof_cookie.parse_proof("garbage") is None

    def test_expired_or_dated_ahead_is_refused(self, env):
        old = time.time() - WEEK - 60
        assert proof_cookie.parse_proof(proof_cookie.mint_proof(ADMIN, "pk", now=old)) is None
        ahead = time.time() + 3600
        assert proof_cookie.parse_proof(proof_cookie.mint_proof(ADMIN, "pk", now=ahead)) is None

    def test_a_session_is_not_a_proof_and_a_proof_is_not_a_session(self, env):
        assert proof_cookie.parse_proof(_session()) is None
        with pytest.raises(HTTPException) as exc:
            auth_guard._real_decode_session(_request(session=proof_cookie.mint_proof(ADMIN, "pk")))
        assert exc.value.status_code == 401

    def test_cookie_is_httponly_strict_and_host_only_over_https(self, env, monkeypatch):
        from fastapi import Response

        monkeypatch.setattr(config, "SECURE_COOKIES", True)
        response = Response()
        proof_cookie.set_proof_cookie(response, "tok")
        header = response.headers["set-cookie"]
        assert header.startswith(f"{proof_cookie.HOST_COOKIE_NAME}=tok")
        for attribute in ("HttpOnly", "Secure", "SameSite=strict", "Path=/", f"Max-Age={WEEK}"):
            assert attribute.lower() in header.lower()


# ── The guard behind require_admin ───────────────────────────────────────────


class TestGuard:
    def test_an_admin_with_no_passkey_is_asked_to_set_one_up(self, env):
        with pytest.raises(HTTPException) as exc:
            auth_guard.require_admin(_request(_session()))
        assert exc.value.status_code == 401 and _code(exc) == guard.PASSKEY_SETUP_REQUIRED

    def test_no_proof_means_a_passkey_check_for_the_week(self, env, db):
        _add_passkey(db)
        with pytest.raises(HTTPException) as exc:
            auth_guard.require_admin(_request(_session()))
        assert _code(exc) == guard.PASSKEY_REQUIRED
        assert exc.value.detail["max_session_age_seconds"] == WEEK

    def test_a_fresh_proof_passes_even_on_an_old_google_sign_in(self, env, db):
        pk = _add_passkey(db)
        old_session = _session(signed_in_ago=10 * 86400)  # past the Google window
        auth_guard.require_admin(_request(old_session, proof_cookie.mint_proof(ADMIN, pk)))

    def test_a_day_old_proof_passes_reads_but_not_destructive_actions(self, env, db):
        pk = _add_passkey(db)
        req = _request(_session(), proof_cookie.mint_proof(ADMIN, pk, now=time.time() - 86400))
        auth_guard.require_admin(req)
        with pytest.raises(HTTPException) as exc:
            auth_guard.require_admin_recent(req)
        assert _code(exc) == guard.PASSKEY_REQUIRED
        assert exc.value.detail["max_session_age_seconds"] == HALF_HOUR

    def test_another_admins_proof_does_not_count(self, env, db):
        _add_passkey(db)
        bobs = _add_passkey(db, OTHER)
        with pytest.raises(HTTPException) as exc:
            auth_guard.require_admin(_request(_session(), proof_cookie.mint_proof(OTHER, bobs)))
        assert _code(exc) == guard.PASSKEY_REQUIRED

    def test_removing_the_passkey_revokes_its_proof(self, env, db):
        pk = _add_passkey(db)
        _add_passkey(db)
        proof = proof_cookie.mint_proof(ADMIN, pk)
        store.delete_passkey(ADMIN, pk)
        with pytest.raises(HTTPException) as exc:
            auth_guard.require_admin(_request(_session(), proof))
        assert _code(exc) == guard.PASSKEY_REQUIRED

    def test_signing_out_revokes_the_proof(self, env, db):
        pk = _add_passkey(db)
        proof = proof_cookie.mint_proof(ADMIN, pk, now=time.time() - 120)
        # (A sign-out revokes the session too; this checks the proof's own rule.)
        assert guard.has_fresh_proof(_request(_session(), proof), ADMIN, WEEK, {pk})
        env["valid_after"] = _iso(time.time() - 60)  # signed out after the check
        auth_guard.clear_account_state_cache()
        assert not guard.has_fresh_proof(_request(_session(), proof), ADMIN, WEEK, {pk})

    def test_a_non_admin_still_gets_403(self, env, db):
        env["admins"] = set()
        with pytest.raises(HTTPException) as exc:
            auth_guard.require_admin(_request(_session()))
        assert exc.value.status_code == 403

    def test_flag_off_is_the_google_step_up_as_before(self, env, db, flag):
        flag["on"] = False
        pk = _add_passkey(db)
        proof = proof_cookie.mint_proof(ADMIN, pk)
        auth_guard.require_admin(_request(_session(signed_in_ago=3600)))  # no proof needed
        stale = _session(signed_in_ago=config.ADMIN_REAUTH_WINDOW_SECONDS + 60)
        with pytest.raises(HTTPException) as exc:
            auth_guard.require_admin(_request(stale, proof))  # a proof does not replace Google
        assert _code(exc) == auth_guard.REAUTH_REQUIRED


def _iso(seconds: float) -> str:
    from datetime import datetime, timezone

    return datetime.fromtimestamp(seconds, tz=timezone.utc).isoformat()


# ── The ceremonies over HTTP ─────────────────────────────────────────────────


@pytest.fixture
def client(env, monkeypatch):
    # The suite-wide stub replaced the guard names in every routes.* module.
    monkeypatch.setattr(admin_routes, "require_admin", auth_guard._real_require_admin)
    monkeypatch.setattr(admin_routes, "require_admin_recent", auth_guard._real_require_admin_recent)
    monkeypatch.setattr(admin_routes, "get_session_user_id", auth_guard._real_get_session_user_id)
    app = FastAPI()
    app.include_router(auth_routes.router, prefix="/api/auth/passkeys")
    app.include_router(admin_routes.router, prefix="/api/admin/passkeys")
    return TestClient(app, base_url="http://localhost:3000")


def _sign_in(client: TestClient, *, ago: float = 60, user_id: str = ADMIN) -> None:
    client.cookies.set("sapling_session", _session(user_id, signed_in_ago=ago))


def _plant_proof(client: TestClient, token: str) -> None:
    """Replace whatever proof cookie the client holds with `token`."""
    client.cookies.delete(proof_cookie.PLAIN_COOKIE_NAME)
    client.cookies.set(proof_cookie.PLAIN_COOKIE_NAME, token)


def _register(client: TestClient, device: SoftAuthenticator, name: str = "Laptop"):
    started = client.post("/api/auth/passkeys/register/options")
    if started.status_code != 200:
        return started
    body = started.json()
    return client.post("/api/auth/passkeys/register", json={
        "challenge_id": body["challenge_id"], "credential": device.create(body["options"]), "name": name,
    })


def _verify(client: TestClient, device: SoftAuthenticator):
    started = client.post("/api/auth/passkeys/verify/options")
    assert started.status_code == 200, started.text
    body = started.json()
    return client.post("/api/auth/passkeys/verify", json={
        "challenge_id": body["challenge_id"], "credential": device.get(body["options"]),
    })


class TestCeremonies:
    def test_first_passkey_needs_a_recent_google_sign_in(self, client, db):
        _sign_in(client, ago=2 * 3600)
        res = client.post("/api/auth/passkeys/register/options")
        assert res.status_code == 401 and res.json()["detail"]["code"] == auth_guard.REAUTH_REQUIRED
        assert db[store.PASSKEYS].rows == []

    def test_register_stores_the_key_and_counts_as_a_passkey_check(self, client, db, audits):
        _sign_in(client)
        res = _register(client, SoftAuthenticator())
        assert res.status_code == 200, res.text
        assert res.json()["passkey"]["name"] == "Laptop"
        (row,) = db[store.PASSKEYS].rows
        assert row["user_id"] == ADMIN and row["transports"] == ["internal", "hybrid"]
        assert "public_key" not in res.json()["passkey"]
        assert audits[-1][1] == "passkey.register"
        # The proof cookie came back with it: the admin is verified now.
        assert client.cookies.get(proof_cookie.PLAIN_COOKIE_NAME)
        assert client.get("/api/admin/passkeys/admins").status_code == 200

    def test_registration_options_ask_for_user_verification_and_exclude_known_keys(self, client):
        _sign_in(client)
        device = SoftAuthenticator()
        assert _register(client, device).status_code == 200
        options = client.post("/api/auth/passkeys/register/options").json()["options"]
        assert options["authenticatorSelection"]["userVerification"] == "required"
        assert options["rp"]["id"] == "localhost"
        assert [c["id"] for c in options["excludeCredentials"]] == [device.id]

    def test_verify_sets_a_fresh_proof_and_records_the_sign_count(self, client, db):
        _sign_in(client)
        device = SoftAuthenticator()
        assert _register(client, device).status_code == 200
        client.cookies.delete(proof_cookie.PLAIN_COOKIE_NAME)
        assert client.get("/api/admin/passkeys/admins").json()["detail"]["code"] == guard.PASSKEY_REQUIRED
        res = _verify(client, device)
        assert res.status_code == 200, res.text
        assert db[store.PASSKEYS].rows[0]["sign_count"] == 1
        assert db[store.PASSKEYS].rows[0]["last_used_at"]
        assert client.get("/api/admin/passkeys/admins").status_code == 200

    def test_a_challenge_answers_once(self, client):
        _sign_in(client)
        device = SoftAuthenticator()
        assert _register(client, device).status_code == 200
        body = client.post("/api/auth/passkeys/verify/options").json()
        answer = {"challenge_id": body["challenge_id"], "credential": device.get(body["options"])}
        assert client.post("/api/auth/passkeys/verify", json=answer).status_code == 200
        replay = client.post("/api/auth/passkeys/verify", json=answer)
        assert replay.status_code == 400 and replay.json()["detail"]["code"] == "passkey_challenge_expired"

    @pytest.mark.parametrize("knob", [
        {"origin": "https://evil.example"},
        {"rp_id": "evil.example"},
        {"user_verified": False},
    ])
    def test_a_bad_registration_is_refused(self, client, db, knob):
        _sign_in(client)
        res = _register(client, SoftAuthenticator(**knob))
        assert res.status_code == 400 and res.json()["detail"]["code"] == "passkey_invalid"
        assert db[store.PASSKEYS].rows == []

    def test_a_bad_assertion_is_refused(self, client):
        _sign_in(client)
        device = SoftAuthenticator()
        assert _register(client, device).status_code == 200
        client.cookies.delete(proof_cookie.PLAIN_COOKIE_NAME)
        impostor = SoftAuthenticator(credential_id=device.credential_id)  # same id, other key
        res = _verify(client, impostor)
        assert res.status_code == 400 and res.json()["detail"]["code"] == "passkey_invalid"
        device.user_verified = False
        res = _verify(client, device)
        assert res.status_code == 400 and res.json()["detail"]["code"] == "passkey_invalid"

    def test_another_admins_passkey_cannot_verify_you(self, client):
        _sign_in(client, user_id=OTHER)
        bobs = SoftAuthenticator()
        assert _register(client, bobs).status_code == 200
        client.cookies.clear()
        _sign_in(client)
        assert _register(client, SoftAuthenticator()).status_code == 200
        client.cookies.delete(proof_cookie.PLAIN_COOKIE_NAME)
        res = _verify(client, bobs)
        assert res.status_code == 400 and res.json()["detail"]["code"] == "passkey_unknown"

    def test_a_second_passkey_needs_a_passkey_check_not_google(self, client, db):
        _sign_in(client)
        assert _register(client, SoftAuthenticator()).status_code == 200
        client.cookies.delete(proof_cookie.PLAIN_COOKIE_NAME)
        _sign_in(client, ago=5)  # a brand-new Google sign-in is not enough
        res = client.post("/api/auth/passkeys/register/options")
        assert res.status_code == 401 and res.json()["detail"]["code"] == guard.PASSKEY_REQUIRED
        assert len(db[store.PASSKEYS].rows) == 1

    def test_removing_your_passkey_needs_a_recent_check(self, client, db, audits):
        _sign_in(client)
        device = SoftAuthenticator()
        assert _register(client, device).status_code == 200
        pk = db[store.PASSKEYS].rows[0]["id"]
        _plant_proof(client, proof_cookie.mint_proof(ADMIN, pk, now=time.time() - 3600))
        assert client.delete(f"/api/auth/passkeys/{pk}").status_code == 401
        assert _verify(client, device).status_code == 200
        assert client.delete(f"/api/auth/passkeys/{pk}").status_code == 200
        assert db[store.PASSKEYS].rows == [] and audits[-1][1] == "passkey.remove"

    def test_a_non_admin_cannot_start_any_ceremony(self, client, env):
        env["admins"] = set()
        _sign_in(client)
        for path in ("/register/options", "/verify/options"):
            assert client.post(f"/api/auth/passkeys{path}").status_code == 403
        assert client.get("/api/auth/passkeys").status_code == 403

    def test_list_shows_names_not_keys(self, client):
        _sign_in(client)
        assert _register(client, SoftAuthenticator(), name="Phone").status_code == 200
        body = client.get("/api/auth/passkeys").json()
        assert body["enforced"] is True
        assert [p["name"] for p in body["passkeys"]] == ["Phone"]
        assert set(body["passkeys"][0]) == {"id", "name", "created_at", "last_used_at", "backed_up"}

    def test_rate_limited(self, client, monkeypatch):
        monkeypatch.setattr(flows, "check_rate_limit", lambda *a, **k: 42)
        _sign_in(client)
        res = client.post("/api/auth/passkeys/verify/options")
        assert res.status_code == 429 and res.headers["retry-after"] == "42"


class TestAdminReset:
    def test_resetting_an_admin_removes_every_passkey_and_is_audited(self, client, db, audits):
        _add_passkey(db, OTHER)
        _add_passkey(db, OTHER)
        _sign_in(client)
        assert _register(client, SoftAuthenticator()).status_code == 200  # fresh proof
        res = client.delete(f"/api/admin/passkeys/users/{OTHER}")
        assert res.status_code == 200 and res.json() == {"removed": 2}
        assert [r["user_id"] for r in db[store.PASSKEYS].rows] == [ADMIN]
        assert audits[-1][:4] == (ADMIN, "passkey.reset", "user", OTHER)

    def test_reset_needs_a_recent_passkey_check(self, client, db):
        pk = _add_passkey(db)
        _add_passkey(db, OTHER)
        _sign_in(client)
        _plant_proof(client, proof_cookie.mint_proof(ADMIN, pk, now=time.time() - 3600))
        res = client.delete(f"/api/admin/passkeys/users/{OTHER}")
        assert res.status_code == 401 and res.json()["detail"]["code"] == guard.PASSKEY_REQUIRED
        assert len(db[store.PASSKEYS].rows) == 2

    def test_overview_lists_every_admin_with_counts(self, env, db):
        _add_passkey(db)
        overview = {a["user_id"]: a for a in store.admins_overview()}
        assert overview[ADMIN]["passkeys"] == 1 and overview[OTHER]["passkeys"] == 0
        assert overview[OTHER]["email"] == "bob@example.edu"
