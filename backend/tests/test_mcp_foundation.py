"""Sapling MCP foundation (Trov #163/#164): the OAuth server, tokens, the
connection routes and the /mcp mount, end to end against an in-memory
PostgREST stand-in.

What is pinned:

* the happy path: register (DCR) -> authorize -> consent -> token ->
  refresh (rotation), and the discovery documents Claude reads;
* a code works once (a replay revokes the connection it made), a wrong PKCE
  verifier is refused, a rotated refresh token is refused and burns the
  connection's tokens;
* audience isolation both ways: an MCP token never works on /api/*, a
  session cookie (or a session token as a bearer) never works on /mcp;
* revocation: Disconnect and sign-out-everywhere (sessions_valid_after);
* every path 404s while ``mcp_connect`` is off;
* GET/PATCH/DELETE /api/mcp/connection shapes;
* ``whoami`` through the official MCP SDK client, run as the student
  (the student's JWT on its reads, never service; `real_db_scope`).
"""
from __future__ import annotations

import asyncio
import base64
import copy
import hashlib
import json
import secrets
import time
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from db import scope as db_scope
from tests.db_fakes import match_filters, pg_unique_violation

USER = "user_andres"
CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback"
_UNIQUE = {
    "mcp_clients": ("client_id",), "mcp_connections": ("id",), "mcp_tokens": ("token_hash",),
    "mcp_auth_codes": ("id", "code_hash"),
}


# ── an in-memory PostgREST ──────────────────────────────────────────────────


class MemDB:
    def __init__(self):
        self.rows: dict[str, list[dict]] = {}
        self.calls: list[dict] = []

    def __call__(self, name: str) -> "MemTable":
        return MemTable(self, name)


class MemTable:
    def __init__(self, db: MemDB, name: str):
        self.db, self.name = db, name

    def _record(self, op: str) -> None:
        headers = None
        if not db_scope.in_service_scope():
            headers = db_scope.resolve_headers(self.name)
        self.db.calls.append({
            "table": self.name, "op": op, "service": db_scope.in_service_scope(),
            "subject": db_scope.current_db_subject(),
            "user_jwt": bool(headers and headers.get("Authorization", "").startswith("Bearer ")),
        })

    def _all(self) -> list[dict]:
        return self.db.rows.setdefault(self.name, [])

    def select(self, columns="*", filters=None, order=None, limit=None, offset=None, timeout=None):
        self._record("select")
        rows = [copy.deepcopy(r) for r in self._all() if match_filters(r, filters)]
        for part in reversed((order or "").split(",")):
            if part:
                col, _, direction = part.partition(".")
                rows.sort(key=lambda r: str(r.get(col) or ""), reverse=direction == "desc")
        return rows[:limit] if limit else rows

    def select_with_count(self, columns="*", filters=None, order=None, limit=None, offset=None,
                          timeout=None):
        rows = self.select(columns, filters, order)
        return rows[:limit] if limit else rows, len(rows)

    def insert(self, data):
        self._record("insert")
        rows = data if isinstance(data, list) else [data]
        for row in rows:
            for key in _UNIQUE.get(self.name, ()):
                if row.get(key) is not None and any(r.get(key) == row[key] for r in self._all()):
                    raise pg_unique_violation(f"{self.name}_{key}_key")
            if self.name == "mcp_connections" and any(
                r["user_id"] == row["user_id"] and r.get("revoked_at") is None for r in self._all()
            ):
                raise pg_unique_violation("mcp_connections_one_live_per_user")
            self._all().append({"revoked_at": None, "last_used_at": None, "used_at": None,
                                "decision": None, "code_hash": None, "connection_id": None,
                                **copy.deepcopy(row)})
        return copy.deepcopy(rows)

    def update(self, data, filters, *, prefer_return_minimal=False):
        self._record("update")
        hit = [r for r in self._all() if match_filters(r, filters)]
        for r in hit:
            r.update(copy.deepcopy(data))
        return [] if prefer_return_minimal else copy.deepcopy(hit)

    def delete(self, filters):
        self._record("delete")
        keep = [r for r in self._all() if not match_filters(r, filters)]
        gone = len(self._all()) - len(keep)
        self.db.rows[self.name] = keep
        return [{}] * gone


# ── fixtures ────────────────────────────────────────────────────────────────


@pytest.fixture
def db(monkeypatch):
    from services import academics
    from services.mcp import activity, store, whoami

    mem = MemDB()
    for module in (store, activity, whoami, academics):
        monkeypatch.setattr(module, "table", mem)
    mem.rows.update({
        "terms": [{"id": "t1", "start_date": "2000-01-01", "end_date": "2999-12-31", "sort_key": 1}],
        "enrollments": [{"id": "e1", "user_id": USER, "offering_id": "o1"}],
        "course_offerings": [{"id": "o1", "course_id": "c1", "term_id": "t1"}],
        "courses": [{"id": "c1", "course_code": "CS 132"}, {"id": "c2", "course_code": "MA 123"}],
    })
    return mem


@pytest.fixture
def account(monkeypatch):
    from services import auth_guard, profiles

    state = {"state": auth_guard.ACCOUNT_ACTIVE, "valid_after": None}
    monkeypatch.setattr(auth_guard, "account_record", lambda _uid: auth_guard.AccountRecord(
        state["state"], state["valid_after"]))
    monkeypatch.setattr(profiles, "get_display_name", lambda _uid: "Ada Lovelace")
    return state


@pytest.fixture
def events(monkeypatch):
    from services import events_service

    seen: list[tuple[str, dict]] = []
    monkeypatch.setattr(events_service, "log_event",
                        lambda kind, **kw: seen.append((kind, kw.get("payload") or {})))
    return seen


@pytest.fixture
def client(monkeypatch, db, account, events):
    monkeypatch.setenv("SAPLING_FLAG_MCP_CONNECT", "on")
    import main

    return TestClient(main.app)


def _verifier() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return verifier, challenge


def register(client, uris=(CLAUDE_CB,)) -> str:
    r = client.post("/mcp/oauth/register", json={"client_name": "Claude", "redirect_uris": list(uris)})
    assert r.status_code == 201, r.text
    return r.json()["client_id"]


def authorize(client, client_id, challenge, *, redirect_uri=CLAUDE_CB, **extra):
    params = {"response_type": "code", "client_id": client_id, "redirect_uri": redirect_uri,
              "code_challenge": challenge, "code_challenge_method": "S256", "state": "st-1",
              "scope": "read notes offline_access", "resource": "http://localhost:5000/mcp", **extra}
    return client.get("/api/mcp/oauth/authorize", params=params, follow_redirects=False)


def consent(client, request_id, allow=True) -> dict:
    r = client.post(f"/api/mcp/oauth/request/{request_id}/decision", json={"allow": allow})
    assert r.status_code == 200, r.text
    return parse_qs(urlsplit(r.json()["redirect_to"]).query)


def request_id_of(response) -> str:
    assert response.status_code == 302, response.text
    location = response.headers["location"]
    assert location.startswith("http://localhost:3000/connect/claude?")
    return parse_qs(urlsplit(location).query)["request"][0]


def token(client, form: dict):
    return client.post("/mcp/oauth/token", data=form)


def connect(client) -> dict:
    """The whole happy path; the token body plus what the test needs."""
    client_id = register(client)
    verifier, challenge = _verifier()
    request_id = request_id_of(authorize(client, client_id, challenge))
    code = consent(client, request_id)["code"][0]
    r = token(client, {"grant_type": "authorization_code", "code": code, "client_id": client_id,
                       "redirect_uri": CLAUDE_CB, "code_verifier": verifier,
                       "resource": "http://localhost:5000/mcp"})
    assert r.status_code == 200, r.text
    return {**r.json(), "client_id": client_id, "code": code, "verifier": verifier}


def mcp_post(client, access_token: str | None, payload=None, **kw):
    headers = {"Accept": "application/json, text/event-stream", **kw.pop("headers", {})}
    if access_token:
        headers["Authorization"] = f"Bearer {access_token}"
    body = payload or {"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}
    return client.post("/mcp", json=body, headers=headers, **kw)


# ── discovery ───────────────────────────────────────────────────────────────


def test_discovery_documents_match_what_claude_reads(client):
    prm = client.get("/.well-known/oauth-protected-resource/mcp")
    assert prm.status_code == 200
    assert prm.json()["resource"] == "http://localhost:5000/mcp"
    assert prm.json()["authorization_servers"] == ["http://localhost:5000"]
    assert "offline_access" not in prm.json()["scopes_supported"]
    assert client.get("/.well-known/oauth-protected-resource").json() == prm.json()
    asm = client.get("/.well-known/oauth-authorization-server").json()
    assert asm["issuer"] == "http://localhost:5000"
    assert asm["authorization_endpoint"] == "http://localhost:3000/api/mcp/oauth/authorize"
    assert asm["registration_endpoint"] == "http://localhost:5000/mcp/oauth/register"
    assert asm["code_challenge_methods_supported"] == ["S256"]
    assert asm["token_endpoint_auth_methods_supported"] == ["none"]
    assert "offline_access" in asm["scopes_supported"]
    assert asm["authorization_response_iss_parameter_supported"] is True


def test_an_unauthenticated_mcp_call_is_a_401_pointing_at_the_metadata(client):
    r = mcp_post(client, None)
    assert r.status_code == 401
    assert r.headers["www-authenticate"] == (
        'Bearer resource_metadata="http://localhost:5000/.well-known/oauth-protected-resource/mcp"')


def test_the_contract_authorize_path_redirects_to_the_frontend_origin(client):
    r = client.get("/mcp/oauth/authorize?client_id=x&state=s", follow_redirects=False)
    assert r.status_code == 302
    assert r.headers["location"] == "http://localhost:3000/api/mcp/oauth/authorize?client_id=x&state=s"


# ── registration ────────────────────────────────────────────────────────────


@pytest.mark.parametrize("uri", [
    "https://evil.example/callback", "http://example.com/cb", "https://claude.ai/api/mcp/auth_callback#x",
    "javascript:alert(1)",
])
def test_registration_refuses_redirects_outside_claude_and_loopback(client, uri):
    r = client.post("/mcp/oauth/register", json={"redirect_uris": [uri]})
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_redirect_uri"


def test_registration_is_a_public_client(client):
    r = client.post("/mcp/oauth/register", json={
        "client_name": "Claude\x00Code", "redirect_uris": ["http://localhost/callback"],
        "token_endpoint_auth_method": "client_secret_basic"})
    assert r.status_code == 201
    body = r.json()
    assert body["token_endpoint_auth_method"] == "none" and "client_secret" not in body
    assert body["client_name"] == "Claude Code"


# ── the happy path ──────────────────────────────────────────────────────────


def test_happy_path_register_authorize_consent_token_refresh(client, db, events):
    client_id = register(client)
    verifier, challenge = _verifier()
    request_id = request_id_of(authorize(client, client_id, challenge))
    page = client.get(f"/api/mcp/oauth/request/{request_id}")
    assert page.json() == {"client_name": "Claude", "user_display_name": "Ada Lovelace",
                           "redirect_host": "claude.ai"}
    params = consent(client, request_id)
    assert params["state"] == ["st-1"] and params["iss"] == ["http://localhost:5000"]
    assert not db.rows.get("mcp_connections"), "the connection is made when the code is redeemed"
    r = token(client, {"grant_type": "authorization_code", "code": params["code"][0],
                       "client_id": client_id, "redirect_uri": CLAUDE_CB, "code_verifier": verifier})
    assert r.status_code == 200, r.text
    assert r.headers["cache-control"] == "no-store"
    first = r.json()
    assert first["token_type"] == "Bearer" and first["expires_in"] == 3600
    assert first["access_token"].startswith("smcp_at_") and first["refresh_token"].startswith("smcp_rt_")
    # Stored hashed, never as the token.
    stored = {t["token_hash"] for t in db.rows["mcp_tokens"]}
    assert first["access_token"] not in json.dumps(db.rows)
    assert hashlib.sha256(first["access_token"].encode()).hexdigest() in stored
    (conn,) = db.rows["mcp_connections"]
    assert conn["user_id"] == USER and conn["scopes"] == ["notes", "files", "deadlines", "bugs"]
    assert conn["course_ids"] is None
    assert ("mcp.connected", {"connection_id": conn["id"], "client_id": client_id, "replaced": False}) in events
    assert mcp_post(client, first["access_token"]).status_code == 200

    refreshed = token(client, {"grant_type": "refresh_token", "refresh_token": first["refresh_token"],
                               "client_id": client_id})
    assert refreshed.status_code == 200, refreshed.text
    second = refreshed.json()
    assert second["refresh_token"] != first["refresh_token"]
    assert mcp_post(client, second["access_token"]).status_code == 200


def test_a_rotated_refresh_token_is_refused_and_burns_the_connections_tokens(client):
    first = connect(client)
    second = token(client, {"grant_type": "refresh_token", "refresh_token": first["refresh_token"],
                            "client_id": first["client_id"]}).json()
    replay = token(client, {"grant_type": "refresh_token", "refresh_token": first["refresh_token"],
                            "client_id": first["client_id"]})
    assert replay.status_code == 400 and replay.json()["error"] == "invalid_grant"
    assert mcp_post(client, second["access_token"]).status_code == 401
    again = token(client, {"grant_type": "refresh_token", "refresh_token": second["refresh_token"],
                           "client_id": first["client_id"]})
    assert again.json()["error"] == "invalid_grant"


def test_a_used_code_is_refused_and_its_connection_revoked(client, db, events):
    first = connect(client)
    replay = token(client, {"grant_type": "authorization_code", "code": first["code"],
                            "client_id": first["client_id"], "redirect_uri": CLAUDE_CB,
                            "code_verifier": first["verifier"]})
    assert replay.status_code == 400 and replay.json()["error"] == "invalid_grant"
    assert db.rows["mcp_connections"][0]["revoked_at"] is not None
    assert mcp_post(client, first["access_token"]).status_code == 401
    assert any(k == "mcp.disconnected" and p["reason"] == "code_reuse" for k, p in events)


def test_a_wrong_verifier_is_refused_and_the_code_survives_for_the_right_one(client):
    client_id = register(client)
    verifier, challenge = _verifier()
    code = consent(client, request_id_of(authorize(client, client_id, challenge)))["code"][0]
    form = {"grant_type": "authorization_code", "code": code, "client_id": client_id,
            "redirect_uri": CLAUDE_CB}
    for wrong in (secrets.token_urlsafe(48), "short", ""):
        r = token(client, {**form, "code_verifier": wrong})
        assert r.status_code == 400 and r.json()["error"] == "invalid_grant"
    assert token(client, {**form, "code_verifier": verifier}).status_code == 200


def test_the_code_is_bound_to_its_client_and_redirect(client):
    client_id = register(client)
    other = register(client)
    verifier, challenge = _verifier()
    code = consent(client, request_id_of(authorize(client, client_id, challenge)))["code"][0]
    base = {"grant_type": "authorization_code", "code": code, "code_verifier": verifier}
    r = token(client, {**base, "client_id": other, "redirect_uri": CLAUDE_CB})
    assert r.json()["error"] == "invalid_grant"
    r = token(client, {**base, "client_id": client_id, "redirect_uri": "http://localhost/callback"})
    assert r.json()["error"] == "invalid_grant"
    r = token(client, {**base, "client_id": "smcp_client_unknown", "redirect_uri": CLAUDE_CB})
    assert r.status_code == 401 and r.json()["error"] == "invalid_client"


def test_the_token_endpoint_wants_a_form_and_a_known_grant(client):
    r = client.post("/mcp/oauth/token", json={"grant_type": "authorization_code"})
    assert r.status_code == 400 and r.json()["error"] == "invalid_request"
    r = token(client, {"grant_type": "password"})
    assert r.json()["error"] == "unsupported_grant_type"


def test_a_loopback_redirect_matches_any_port(client):
    client_id = register(client, uris=("http://localhost/callback",))
    _, challenge = _verifier()
    r = authorize(client, client_id, challenge, redirect_uri="http://localhost:53682/callback")
    assert r.status_code == 302 and "/connect/claude?" in r.headers["location"]
    r = authorize(client, client_id, challenge, redirect_uri="http://localhost:53682/other")
    assert r.status_code == 400


def test_authorize_refuses_plain_pkce_and_a_foreign_resource_by_redirecting(client):
    client_id = register(client)
    _, challenge = _verifier()
    r = authorize(client, client_id, challenge, code_challenge_method="plain")
    assert r.status_code == 302
    q = parse_qs(urlsplit(r.headers["location"]).query)
    assert r.headers["location"].startswith(CLAUDE_CB) and q["error"] == ["invalid_request"]
    r = authorize(client, client_id, challenge, resource="https://other.example/mcp")
    assert parse_qs(urlsplit(r.headers["location"]).query)["error"] == ["invalid_target"]
    r = authorize(client, client_id, challenge, scope="admin")
    assert parse_qs(urlsplit(r.headers["location"]).query)["error"] == ["invalid_scope"]
    # An unknown client is never redirected anywhere.
    r = authorize(client, "smcp_client_nope", challenge)
    assert r.status_code == 400 and "location" not in r.headers


def test_deny_sends_access_denied_and_no_code(client, db):
    client_id = register(client)
    _, challenge = _verifier()
    params = consent(client, request_id_of(authorize(client, client_id, challenge)), allow=False)
    assert params["error"] == ["access_denied"] and "code" not in params
    assert not db.rows.get("mcp_connections")


def test_a_signed_out_request_is_claimed_by_the_first_signed_in_reader(client, monkeypatch, db):
    from services import auth_guard

    client_id = register(client)
    _, challenge = _verifier()

    def _signed_out(_request, **_kw):
        raise HTTPException(status_code=401, detail="Not authenticated")

    with monkeypatch.context() as m:
        m.setattr(auth_guard, "get_session_user_id", _signed_out)
        request_id = request_id_of(authorize(client, client_id, challenge))
        assert client.get(f"/api/mcp/oauth/request/{request_id}").status_code == 401
    (row,) = db.rows["mcp_auth_codes"]
    assert row["user_id"] is None
    assert client.get(f"/api/mcp/oauth/request/{request_id}").status_code == 200
    assert db.rows["mcp_auth_codes"][0]["user_id"] == USER
    # Someone else cannot read or decide it now.
    other = client.get(f"/api/mcp/oauth/request/{request_id}", params={"user_id": "user_mallory"})
    assert other.status_code == 404
    r = client.post(f"/api/mcp/oauth/request/{request_id}/decision?user_id=user_mallory",
                    json={"allow": True})
    assert r.status_code == 404


def test_a_request_is_decided_once(client):
    client_id = register(client)
    _, challenge = _verifier()
    request_id = request_id_of(authorize(client, client_id, challenge))
    consent(client, request_id)
    r = client.post(f"/api/mcp/oauth/request/{request_id}/decision", json={"allow": True})
    assert r.status_code == 404


def test_a_new_connection_replaces_the_old_and_keeps_its_choices(client, db, events):
    first = connect(client)
    assert client.patch("/api/mcp/connection", json={"scopes": {"files": False},
                                                     "course_ids": ["c1"]}).status_code == 200
    second = connect(client)
    live = [c for c in db.rows["mcp_connections"] if c["revoked_at"] is None]
    assert len(live) == 1
    assert live[0]["scopes"] == ["notes", "deadlines", "bugs"] and live[0]["course_ids"] == ["c1"]
    assert mcp_post(client, first["access_token"]).status_code == 401
    assert mcp_post(client, second["access_token"]).status_code == 200
    assert any(k == "mcp.connected" and p["replaced"] for k, p in events)


# ── audience isolation ──────────────────────────────────────────────────────


@pytest.fixture
def real_session_guard(monkeypatch):
    from services import auth_guard

    monkeypatch.setattr(auth_guard, "_decode_session", auth_guard._real_decode_session)
    monkeypatch.setattr(auth_guard, "get_session_user_id", auth_guard._real_get_session_user_id)
    monkeypatch.setattr(auth_guard, "SESSION_SECRET", "x" * 64)
    # conftest stubs the guard in every route module too; undo it for the
    # routes these tests reach, so the real cookie check runs there.
    import routes.auth
    import routes.notes

    monkeypatch.setattr(routes.notes, "require_self", auth_guard._real_require_self)
    monkeypatch.setattr(routes.auth, "get_session_user_id", auth_guard._real_get_session_user_id)


def _session_cookie() -> str:
    from services.session_tokens import mint_session

    return mint_session(USER, ttl=600, secret="x" * 64)


def test_an_mcp_token_never_works_on_the_api(client, real_session_guard):
    first = connect_with_stub(client)
    bearer = {"Authorization": f"Bearer {first['access_token']}"}
    assert client.get("/api/mcp/connection", headers=bearer).status_code == 401
    assert client.get(f"/api/notes/user/{USER}", headers=bearer).status_code == 401
    assert client.get("/api/auth/me", headers=bearer).status_code == 401
    # The token is no cookie either.
    client.cookies.set("sapling_session", first["access_token"])
    try:
        assert client.get("/api/mcp/connection").status_code == 401
    finally:
        client.cookies.clear()
    # A real session still works there.
    client.cookies.set("sapling_session", _session_cookie())
    try:
        assert client.get("/api/mcp/connection").status_code == 200
    finally:
        client.cookies.clear()


def connect_with_stub(client) -> dict:
    """`connect` while the session guard is the real one: sign the consent
    steps in with a real session cookie."""
    client.cookies.set("sapling_session", _session_cookie())
    try:
        return connect(client)
    finally:
        client.cookies.clear()


def test_a_session_never_works_on_mcp(client, real_session_guard):
    cookie = _session_cookie()
    client.cookies.set("sapling_session", cookie)
    try:
        r = mcp_post(client, None)
        assert r.status_code == 401
        assert mcp_post(client, cookie).status_code == 401  # the session token as a bearer
    finally:
        client.cookies.clear()


def test_a_refresh_token_is_not_an_access_token(client):
    first = connect(client)
    assert mcp_post(client, first["refresh_token"]).status_code == 401
    r = mcp_post(client, "smcp_at_" + "A" * 43)
    assert r.status_code == 401 and 'error="invalid_token"' in r.headers["www-authenticate"]


# ── revocation ──────────────────────────────────────────────────────────────


def test_disconnect_revokes_the_connection_and_every_token(client, db, events):
    first = connect(client)
    r = client.delete("/api/mcp/connection")
    assert r.status_code == 200 and r.json() == {"ok": True}
    assert mcp_post(client, first["access_token"]).status_code == 401
    r = token(client, {"grant_type": "refresh_token", "refresh_token": first["refresh_token"],
                       "client_id": first["client_id"]})
    assert r.json()["error"] == "invalid_grant"
    assert all(t["revoked_at"] for t in db.rows["mcp_tokens"])
    assert any(k == "mcp.disconnected" and p["reason"] == "user" for k, p in events)
    assert client.get("/api/mcp/connection").json()["connected"] is False


def test_sign_out_everywhere_revokes_mcp_grants(client, account, db):
    first = connect(client)
    account["valid_after"] = time.time() + 1
    assert mcp_post(client, first["access_token"]).status_code == 401
    r = token(client, {"grant_type": "refresh_token", "refresh_token": first["refresh_token"],
                       "client_id": first["client_id"]})
    assert r.json()["error"] == "invalid_grant"
    assert client.get("/api/mcp/connection").json()["connected"] is False
    assert db.rows["mcp_connections"][0]["revoked_at"] is not None


def test_a_deleted_account_cannot_use_its_tokens(client, account):
    from services import auth_guard

    first = connect(client)
    account["state"] = auth_guard.ACCOUNT_DELETED
    assert mcp_post(client, first["access_token"]).status_code == 401


def test_the_connection_rate_limit_answers_429(client, monkeypatch):
    from services import abuse_limits
    from services.mcp import gate

    first = connect(client)
    monkeypatch.setattr(gate, "MCP_CALL", abuse_limits.MCP_CALL._replace(limit=2))
    assert mcp_post(client, first["access_token"]).status_code == 200
    assert mcp_post(client, first["access_token"]).status_code == 200
    r = mcp_post(client, first["access_token"])
    assert r.status_code == 429 and int(r.headers["retry-after"]) >= 1


# ── the flag ────────────────────────────────────────────────────────────────


def test_everything_404s_while_the_flag_is_off(client, monkeypatch):
    first = connect(client)
    monkeypatch.setenv("SAPLING_FLAG_MCP_CONNECT", "off")
    _, challenge = _verifier()
    assert client.get("/.well-known/oauth-protected-resource/mcp").status_code == 404
    assert client.get("/.well-known/oauth-protected-resource").status_code == 404
    assert client.get("/.well-known/oauth-authorization-server").status_code == 404
    assert client.post("/mcp/oauth/register", json={"redirect_uris": [CLAUDE_CB]}).status_code == 404
    assert token(client, {"grant_type": "refresh_token", "refresh_token": first["refresh_token"],
                          "client_id": first["client_id"]}).status_code == 404
    assert client.get("/mcp/oauth/authorize", follow_redirects=False).status_code == 404
    assert authorize(client, first["client_id"], challenge).status_code == 404
    assert client.get("/api/mcp/oauth/request/" + "a" * 43).status_code == 404
    assert client.post("/api/mcp/oauth/request/" + "a" * 43 + "/decision",
                       json={"allow": True}).status_code == 404
    assert mcp_post(client, first["access_token"]).status_code == 404
    assert mcp_post(client, None).status_code == 404
    assert client.get("/api/mcp/connection").status_code == 404
    assert client.patch("/api/mcp/connection", json={"scopes": {"notes": False}}).status_code == 404
    assert client.delete("/api/mcp/connection").status_code == 404


def test_flag_on_for_anyone_follows_targets(monkeypatch):
    from services import feature_flags as ff

    monkeypatch.delenv("SAPLING_FLAG_MCP_CONNECT", raising=False)
    snap = ff.Snapshot(flags={"mcp_connect": {"default_variant": "off"}},
                       targets={"mcp_connect": [{"target_type": "user", "target_id": "u1", "variant": "on"}]})
    monkeypatch.setattr(ff, "_get_snapshot", lambda fresh=False: snap)
    assert ff.flag_on_for_anyone("mcp_connect") is True
    assert ff.flag_on("mcp_connect", "u1") is True and ff.flag_on("mcp_connect", "u2") is False
    snap.targets["mcp_connect"] = []
    assert ff.flag_on_for_anyone("mcp_connect") is False
    monkeypatch.setenv("SAPLING_FLAG_MCP_CONNECT", "off")
    snap.targets["mcp_connect"] = [{"target_type": "user", "target_id": "u1", "variant": "on"}]
    assert ff.flag_on_for_anyone("mcp_connect") is False


# ── the connection routes ───────────────────────────────────────────────────


def test_get_connection_shape_when_not_connected(client):
    r = client.get("/api/mcp/connection")
    assert r.status_code == 200
    assert r.json() == {
        "connected": False, "server_url": "http://localhost:5000/mcp", "connection": None,
        "activity": [], "week_counts": {"notes": 0, "files": 0, "deadlines": 0, "bug_reports": 0},
    }


def test_get_connection_shape_with_activity(client, db):
    from datetime import datetime, timezone

    from services.encryption import bind, encrypt_if_present

    first = connect(client)
    conn_id = db.rows["mcp_connections"][0]["id"]
    now = datetime.now(timezone.utc).isoformat()
    db.rows["notes"] = [
        {"id": "n1", "user_id": USER, "offering_id": "o1", "source": "mcp", "deleted_at": None,
         "mcp_connection_id": conn_id, "created_at": now,
         "title": encrypt_if_present("Lecture 5 recap", bind=bind("notes", "title", "n1"))},
        {"id": "n2", "user_id": USER, "offering_id": "o1", "source": "app", "deleted_at": None,
         "created_at": now, "title": None},
    ]
    db.rows["assignments"] = [{"id": "a1", "enrollment_id": "e1", "origin": "mcp", "title": "PS 4",
                               "created_at": now}]
    body = client.get("/api/mcp/connection").json()
    assert body["connected"] is True
    conn = body["connection"]
    assert set(conn) == {"id", "client_name", "created_at", "last_used_at", "scopes", "course_ids"}
    assert conn["client_name"] == "Claude" and conn["course_ids"] is None
    assert conn["scopes"] == {"notes": True, "files": True, "deadlines": True, "bugs": True}
    kinds = {(a["kind"], a["title"], a["course_code"], a["href"]) for a in body["activity"]}
    assert kinds == {("note", "Lecture 5 recap", "CS 132", "/notetaker?note=n1"),
                     ("deadline", "PS 4", "CS 132", "/calendar")}
    assert body["week_counts"] == {"notes": 1, "files": 0, "deadlines": 1, "bug_reports": 0}
    assert first["access_token"]


def test_patch_connection_switches_and_courses(client, events):
    connect(client)
    r = client.patch("/api/mcp/connection", json={"scopes": {"notes": False, "bugs": False}})
    assert r.status_code == 200
    assert r.json()["connection"]["scopes"] == {"notes": False, "files": True, "deadlines": True,
                                                "bugs": False}
    r = client.patch("/api/mcp/connection", json={"course_ids": ["c1"]})
    assert r.json()["connection"]["course_ids"] == ["c1"]
    assert r.json()["connection"]["scopes"]["notes"] is False  # untouched by a course-only patch
    r = client.patch("/api/mcp/connection", json={"course_ids": None})
    assert r.json()["connection"]["course_ids"] is None
    assert client.patch("/api/mcp/connection", json={"course_ids": ["c2"]}).status_code == 422
    assert client.patch("/api/mcp/connection", json={"scopes": {"admin": True}}).status_code == 422
    changed = [p for k, p in events if k == "mcp.scope_changed"]
    assert changed[0]["scopes"] == {"notes": False, "files": True, "deadlines": True, "bugs": False}
    assert changed[1]["all_courses"] is False and changed[1]["course_count"] == 1


def test_patch_without_a_connection_is_404(client):
    assert client.patch("/api/mcp/connection", json={"scopes": {"notes": False}}).status_code == 404


# ── whoami through the MCP SDK ──────────────────────────────────────────────


@pytest.fixture
def user_jwt_key(monkeypatch):
    k = base64.urlsafe_b64encode(b"k" * 32).rstrip(b"=").decode()
    monkeypatch.setenv("SUPABASE_JWT_SIGNING_KEY", json.dumps({"kty": "oct", "k": k}))
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key")


async def _whoami_via_sdk(app, access_token: str):
    import httpx2
    from mcp.client.session import ClientSession
    from mcp.client.streamable_http import streamable_http_client

    async with httpx2.AsyncClient(
        transport=httpx2.ASGITransport(app=app), base_url="http://testserver",
        headers={"Authorization": f"Bearer {access_token}"},
    ) as http:
        async with streamable_http_client("http://testserver/mcp", http_client=http) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                tools = await session.list_tools()
                result = await session.call_tool("whoami", {})
                bad = await session.call_tool("whoami", {"x": 1})
                return tools, result, bad


@pytest.mark.real_db_scope
def test_whoami_through_the_sdk_runs_as_the_student(client, db, events, user_jwt_key):
    import main

    first = connect(client)
    db.calls.clear()
    tools, result, bad = asyncio.run(_whoami_via_sdk(main.app, first["access_token"]))
    # The whole list is pinned by test_mcp_tools.py (phase 2 added the rest).
    assert "whoami" in {t.name for t in tools.tools}
    assert result.is_error is not True
    assert result.structured_content == {"display_name": "Ada Lovelace", "courses": ["CS 132"]}
    assert bad.is_error is True
    tool_reads = [c for c in db.calls if c["table"] in ("enrollments", "course_offerings", "courses", "terms")]
    assert tool_reads, "whoami read nothing"
    assert all(c["subject"] == USER and not c["service"] and c["user_jwt"] for c in tool_reads)
    called = [p for k, p in events if k == "mcp.tool_called"]
    assert {"tool": "whoami", "ok": True, "error_code": None}.items() <= called[0].items()
    assert called[1]["ok"] is False and called[1]["error_code"] == "invalid_arguments"
    assert set(called[0]) == {"connection_id", "tool", "ok", "latency_ms", "error_code"}


def test_whoami_follows_the_course_picker(client, db, user_jwt_key):
    import main

    db.rows["enrollments"].append({"id": "e2", "user_id": USER, "offering_id": "o2"})
    db.rows["course_offerings"].append({"id": "o2", "course_id": "c2", "term_id": "t1"})
    first = connect(client)
    client.patch("/api/mcp/connection", json={"course_ids": ["c2"]})
    _tools, result, _bad = asyncio.run(_whoami_via_sdk(main.app, first["access_token"]))
    assert result.structured_content["courses"] == ["MA 123"]


# ── units ───────────────────────────────────────────────────────────────────


def test_pkce_is_s256_only():
    from services.mcp.grants import pkce_matches

    verifier = "M25iVXpKU3puUjFaYWg3T1NDTDQtcW1ROUY5YXlwalNoc0hhakxifmZHag"
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    assert pkce_matches(verifier, challenge)
    assert not pkce_matches(verifier, verifier)  # "plain" is never accepted
    assert not pkce_matches(verifier[:-1] + "x", challenge)
    assert not pkce_matches("too-short", base64.urlsafe_b64encode(
        hashlib.sha256(b"too-short").digest()).rstrip(b"=").decode())


@pytest.mark.parametrize(("requested", "registered", "ok"), [
    ("http://127.0.0.1:4000/cb", ["http://127.0.0.1/cb"], True),
    ("http://[::1]:4000/cb", ["http://[::1]/cb"], True),
    ("http://localhost:4000/cb", ["http://127.0.0.1/cb"], False),
    ("https://claude.ai/api/mcp/auth_callback", ["https://claude.ai/api/mcp/auth_callback"], True),
    ("https://claude.ai/api/mcp/auth_callback/", ["https://claude.ai/api/mcp/auth_callback"], False),
    ("http://localhost:4000/cb?x=1", ["http://localhost/cb"], False),
])
def test_redirect_matching(requested, registered, ok):
    from services.mcp.redirects import matches

    assert matches(requested, registered) is ok


def test_a_lost_race_for_the_one_live_slot_is_retried(client, db, monkeypatch):
    from services.mcp import store

    connect(client)
    real = store.live_connections
    calls = {"n": 0}

    def _stale_once(user_id):
        calls["n"] += 1
        return [] if calls["n"] == 1 else real(user_id)

    monkeypatch.setattr(store, "live_connections", _stale_once)
    second = connect(client)
    live = [c for c in db.rows["mcp_connections"] if c["revoked_at"] is None]
    assert len(live) == 1 and mcp_post(client, second["access_token"]).status_code == 200
