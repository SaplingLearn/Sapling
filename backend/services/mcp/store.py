"""The only reader and writer of the four mcp_* tables.

All four are service-only (RLS on, no policy; 20261212223706_mcp_connect.sql),
so every function here runs as the service role (``@runs_as_service``,
listed in tests/test_service_scope_allowlist.py). Nothing here decides who
may do what: the callers in this package check ownership (the session
subject or the verified token) before they call in.

Every write that must happen once is a compare-and-set: an UPDATE filtered
on the state it moves from, whose returned rows say whether this caller won
(a code is redeemed once, a refresh token rotates once, a pending request is
claimed and decided once), because PostgREST has no transactions.

Timestamps are ISO-8601 UTC strings made in Python.
"""
from __future__ import annotations

from db.connection import table
from db.scope import runs_as_service

CLIENT_COLS = "client_id,client_name,redirect_uris,created_at"
CONNECTION_COLS = "id,user_id,client_id,client_name,scopes,course_ids,created_at,last_used_at,revoked_at"
TOKEN_COLS = "token_hash,connection_id,kind,audience,created_at,expires_at,revoked_at"
REQUEST_COLS = (
    "id,code_hash,user_id,client_id,redirect_uri,code_challenge,scopes,resource,state,"
    "decision,connection_id,created_at,expires_at,decided_at,used_at"
)


def _first(rows) -> dict | None:
    return rows[0] if rows else None


# ── clients ────────────────────────────────────────────────────────────────


@runs_as_service
def insert_client(row: dict) -> None:
    table("mcp_clients").insert(row)


@runs_as_service
def get_client(client_id: str) -> dict | None:
    return _first(table("mcp_clients").select(
        CLIENT_COLS, filters={"client_id": f"eq.{client_id}"}, limit=1,
    ))


# ── authorization requests and codes ───────────────────────────────────────


@runs_as_service
def insert_request(row: dict) -> None:
    table("mcp_auth_codes").insert(row)


@runs_as_service
def get_request(request_hash: str) -> dict | None:
    return _first(table("mcp_auth_codes").select(
        REQUEST_COLS, filters={"id": f"eq.{request_hash}"}, limit=1,
    ))


@runs_as_service
def claim_request(request_hash: str, user_id: str) -> dict | None:
    """Bind an unbound pending request (made while signed out) to the first
    signed-in student who opens it. None when someone else got it first."""
    return _first(table("mcp_auth_codes").update(
        {"user_id": user_id},
        filters={"id": f"eq.{request_hash}", "user_id": "is.null", "decision": "is.null"},
    ))


@runs_as_service
def decide_request(request_hash: str, user_id: str, update: dict) -> dict | None:
    """Record the consent decision once; None when it was already decided."""
    return _first(table("mcp_auth_codes").update(
        update,
        filters={"id": f"eq.{request_hash}", "user_id": f"eq.{user_id}", "decision": "is.null"},
    ))


@runs_as_service
def get_code(code_hash: str) -> dict | None:
    return _first(table("mcp_auth_codes").select(
        REQUEST_COLS, filters={"code_hash": f"eq.{code_hash}"}, limit=1,
    ))


@runs_as_service
def redeem_code(code_hash: str, now: str) -> dict | None:
    """Mark a code used, once. None when it was already used (or expired)."""
    return _first(table("mcp_auth_codes").update(
        {"used_at": now},
        filters={"code_hash": f"eq.{code_hash}", "used_at": "is.null", "expires_at": f"gt.{now}"},
    ))


@runs_as_service
def set_request_connection(request_hash: str, connection_id: str) -> None:
    table("mcp_auth_codes").update(
        {"connection_id": connection_id}, filters={"id": f"eq.{request_hash}"},
        prefer_return_minimal=True,
    )


@runs_as_service
def delete_expired_requests(before: str) -> None:
    """Housekeeping: requests and codes that expired before `before`."""
    table("mcp_auth_codes").delete({"expires_at": f"lt.{before}"})


# ── connections ────────────────────────────────────────────────────────────


@runs_as_service
def live_connections(user_id: str) -> list[dict]:
    return table("mcp_connections").select(
        CONNECTION_COLS,
        filters={"user_id": f"eq.{user_id}", "revoked_at": "is.null"},
        order="created_at.desc",
    ) or []


@runs_as_service
def get_connection(connection_id: str) -> dict | None:
    return _first(table("mcp_connections").select(
        CONNECTION_COLS, filters={"id": f"eq.{connection_id}"}, limit=1,
    ))


@runs_as_service
def insert_connection(row: dict) -> None:
    table("mcp_connections").insert(row)


@runs_as_service
def revoke_connection(connection_id: str, now: str) -> bool:
    """Revoke one connection and every token it holds. True when this call
    revoked it (False: it was already revoked)."""
    rows = table("mcp_connections").update(
        {"revoked_at": now},
        filters={"id": f"eq.{connection_id}", "revoked_at": "is.null"},
    ) or []
    revoke_connection_tokens(connection_id, now)
    return bool(rows)


@runs_as_service
def update_connection(connection_id: str, user_id: str, update: dict) -> dict | None:
    return _first(table("mcp_connections").update(
        update,
        filters={"id": f"eq.{connection_id}", "user_id": f"eq.{user_id}", "revoked_at": "is.null"},
    ))


@runs_as_service
def touch_connection(connection_id: str, now: str) -> None:
    table("mcp_connections").update(
        {"last_used_at": now}, filters={"id": f"eq.{connection_id}"},
        prefer_return_minimal=True,
    )


# ── tokens ─────────────────────────────────────────────────────────────────


@runs_as_service
def insert_tokens(rows: list[dict]) -> None:
    table("mcp_tokens").insert(rows)


@runs_as_service
def get_token(token_hash: str) -> dict | None:
    return _first(table("mcp_tokens").select(
        TOKEN_COLS, filters={"token_hash": f"eq.{token_hash}"}, limit=1,
    ))


@runs_as_service
def revoke_token(token_hash: str, now: str) -> bool:
    """Revoke one token, once: True only for the call that revoked it."""
    rows = table("mcp_tokens").update(
        {"revoked_at": now},
        filters={"token_hash": f"eq.{token_hash}", "revoked_at": "is.null"},
    ) or []
    return bool(rows)


@runs_as_service
def revoke_connection_tokens(connection_id: str, now: str) -> None:
    table("mcp_tokens").update(
        {"revoked_at": now},
        filters={"connection_id": f"eq.{connection_id}", "revoked_at": "is.null"},
        prefer_return_minimal=True,
    )


@runs_as_service
def delete_expired_tokens(connection_id: str, before: str) -> None:
    table("mcp_tokens").delete(
        {"connection_id": f"eq.{connection_id}", "expires_at": f"lt.{before}"},
    )
