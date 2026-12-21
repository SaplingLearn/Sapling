"""MCP tokens: minted here, stored only as their sha256, checked on every use.

A token is an opaque random string with a fixed prefix (``smcp_at_`` access,
``smcp_rt_`` refresh), never a JWT and never the session format, so neither
credential can be mistaken for the other: the session decoder
(services/auth_guard.py) refuses anything that is not its own HMAC shape, and
:func:`verify_access` only knows rows in ``mcp_tokens`` minted for the
``sapling-mcp`` audience.

A token is valid while ALL of these hold, checked on every request:

* its row exists, has the right kind and audience, is not revoked or expired;
* its connection is not revoked (Settings > Disconnect revokes it, and every
  token of it, at once);
* the account is live (not deleted, still approved) and the connection was
  made AFTER ``users.sessions_valid_after``: "sign out everywhere" revokes
  every session issued before it, and every MCP grant made before it too;
* (in the gate) the ``mcp_connect`` flag is on for the student.
"""
from __future__ import annotations

import hashlib
import logging
import re
import secrets
from collections.abc import Callable
from dataclasses import dataclass

import httpx

from services import auth_guard
from services.mcp import clock, store
from services.mcp.errors import OAuthError
from services.mcp.urls import ACCESS_TTL_S, AUDIENCE, OAUTH_SCOPES, REFRESH_TTL_S

logger = logging.getLogger(__name__)

ACCESS_PREFIX = "smcp_at_"
REFRESH_PREFIX = "smcp_rt_"
_TOKEN_RE = re.compile(r"^smcp_(?:at|rt)_[A-Za-z0-9_-]{43}$")

#: last_used_at is written at most this often per connection, not per call.
TOUCH_EVERY_S = 300


@dataclass(frozen=True)
class Principal:
    """Who an MCP request acts for, resolved from its access token."""

    user_id: str
    connection_id: str
    client_id: str
    scopes: tuple[str, ...]
    course_ids: tuple[str, ...] | None


def hash_secret(value: str) -> str:
    """sha256 hex: how tokens, codes and request ids are stored and looked up."""
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def new_secret() -> str:
    """256 random bits, URL-safe (43 characters)."""
    return secrets.token_urlsafe(32)


def _token_response(access: str, refresh: str) -> dict:
    return {
        "access_token": access,
        "token_type": "Bearer",
        "expires_in": ACCESS_TTL_S,
        "refresh_token": refresh,
        "scope": " ".join(OAUTH_SCOPES),
    }


def issue_pair(connection_id: str) -> dict:
    """A fresh access + refresh token for `connection_id`, as the token
    endpoint's JSON body. Only their hashes are stored."""
    start = clock.now()
    access = ACCESS_PREFIX + new_secret()
    refresh = REFRESH_PREFIX + new_secret()
    created = clock.iso(start)
    store.insert_tokens([
        {"token_hash": hash_secret(access), "connection_id": connection_id, "kind": "access",
         "audience": AUDIENCE, "created_at": created, "expires_at": clock.later(ACCESS_TTL_S, start)},
        {"token_hash": hash_secret(refresh), "connection_id": connection_id, "kind": "refresh",
         "audience": AUDIENCE, "created_at": created, "expires_at": clock.later(REFRESH_TTL_S, start)},
    ])
    try:
        store.delete_expired_tokens(connection_id, created)
    except httpx.HTTPError:  # housekeeping only: never fails an issue
        logger.warning("mcp: could not delete expired tokens", exc_info=True)
    return _token_response(access, refresh)


def account_allows(user_id: str, granted_at) -> bool:
    """The account is live and has not signed out everywhere since the grant.
    Raises (an HTTPException 503) when the account cannot be read: a grant is
    never honoured blind."""
    record = auth_guard.account_record(user_id)
    if record.state != auth_guard.ACCOUNT_ACTIVE:
        return False
    cut_off = record.sessions_valid_after
    granted = clock.parse(granted_at)
    if cut_off is not None and (granted is None or granted.timestamp() <= cut_off):
        return False
    return True


def connection_is_live(conn: dict | None) -> bool:
    return bool(conn) and conn.get("revoked_at") is None and account_allows(
        conn["user_id"], conn.get("created_at"),
    )


def principal_for(conn: dict) -> Principal:
    course_ids = conn.get("course_ids")
    return Principal(
        user_id=conn["user_id"],
        connection_id=conn["id"],
        client_id=conn["client_id"],
        scopes=tuple(s for s in (conn.get("scopes") or []) if isinstance(s, str)),
        course_ids=None if course_ids is None else tuple(course_ids),
    )


def _usable(row: dict | None, kind: str) -> bool:
    if not row or row.get("kind") != kind or row.get("audience") != AUDIENCE:
        return False
    if row.get("revoked_at") is not None:
        return False
    expires = clock.parse(row.get("expires_at"))
    return expires is not None and expires > clock.now()


def verify_access(token: str | None) -> Principal | None:
    """The principal an access token acts for, or None (unknown, malformed,
    expired, revoked, the wrong kind, a dead connection or account)."""
    if not token or not _TOKEN_RE.match(token) or not token.startswith(ACCESS_PREFIX):
        return None
    row = store.get_token(hash_secret(token))
    if not _usable(row, "access"):
        return None
    assert row is not None
    conn = store.get_connection(row["connection_id"])
    if not connection_is_live(conn):
        return None
    assert conn is not None
    last = clock.parse(conn.get("last_used_at"))
    if last is None or (clock.now() - last).total_seconds() > TOUCH_EVERY_S:
        try:
            store.touch_connection(conn["id"], clock.iso(clock.now()))
        except httpx.HTTPError:  # bookkeeping only
            logger.warning("mcp: could not record connection use", exc_info=True)
    return principal_for(conn)


def rotate_refresh(token: str, client_id: str, gate: Callable[[str], None]) -> tuple[dict, dict]:
    """(new token body, the connection) for a valid refresh token. The old
    refresh token is revoked by the same call (compare-and-set, so two
    concurrent refreshes cannot both succeed). A refresh token presented
    AFTER it was rotated is a replay: every token of its connection is
    revoked, and the client must sign in again. `gate(user_id)` raises when
    the student may not use the MCP at all (the flag), before anything moves."""
    bad = OAuthError("invalid_grant", "The refresh token is invalid, expired or revoked.")
    if not token or not _TOKEN_RE.match(token) or not token.startswith(REFRESH_PREFIX):
        raise bad
    token_hash = hash_secret(token)
    row = store.get_token(token_hash)
    if not row or row.get("kind") != "refresh" or row.get("audience") != AUDIENCE:
        raise bad
    now = clock.iso(clock.now())
    if row.get("revoked_at") is not None:
        store.revoke_connection_tokens(row["connection_id"], now)
        raise bad
    if not _usable(row, "refresh"):
        raise bad
    conn = store.get_connection(row["connection_id"])
    if not conn or conn.get("client_id") != client_id:
        raise bad
    gate(conn["user_id"])
    if not connection_is_live(conn):
        store.revoke_connection(conn["id"], now)
        raise bad
    if not store.revoke_token(token_hash, now):
        raise bad  # lost the race to a concurrent refresh
    return issue_pair(conn["id"]), conn
