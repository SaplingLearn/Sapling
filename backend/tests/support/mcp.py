"""Shared by the MCP server tests: the in-memory database and a client (#927)."""

from __future__ import annotations

import base64
import copy
import hashlib
import secrets
from urllib.parse import parse_qs, urlsplit

from db import scope as db_scope
from tests.db_fakes import match_filters, pg_unique_violation


USER = "user_andres"
CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback"
_UNIQUE = {
    "mcp_clients": ("client_id",), "mcp_connections": ("id",), "mcp_tokens": ("token_hash",),
    "mcp_auth_codes": ("id", "code_hash"),
}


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
