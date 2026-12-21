"""The token endpoint (RFC 6749 §3.2, form-encoded): the authorization-code
grant with PKCE S256, and the refresh-token grant with rotation.

Redeeming a code CREATES the connection (the consent decision only drafts
it): a student who allows and then abandons the flow leaves no connection.
At most one live connection per student, so a new one replaces the old one;
its Settings choices (switches, courses) carry over.

Errors are RFC 6749 §5.2 codes: ``invalid_grant`` for anything wrong with a
code or refresh token (Claude's docs ask for exactly that), ``invalid_client``
(401) for an unknown client so Claude re-registers, ``invalid_request`` /
``unsupported_grant_type`` / ``invalid_target`` otherwise.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import re

import httpx

from db.connection import is_unique_violation
from services import feature_flags
from services.mcp import clock, events, store, tokens
from services.mcp.consent import FLAG, canonical_resource
from services.mcp.errors import NotFound, OAuthError
from services.mcp.urls import SCOPES, resource_url

_VERIFIER_RE = re.compile(r"^[A-Za-z0-9._~-]{43,128}$")
CONNECTION_PREFIX = "mcpc_"


def _gate(user_id: str) -> None:
    if not feature_flags.flag_on(FLAG, user_id):
        raise NotFound()


def pkce_matches(verifier: str, challenge: str) -> bool:
    """RFC 7636 §4.6, S256 only."""
    if not _VERIFIER_RE.match(verifier or ""):
        return False
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    computed = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return hmac.compare_digest(computed, challenge or "")


def _check_client(form: dict) -> str:
    client_id = form.get("client_id") or ""
    if not client_id or not store.get_client(client_id):
        raise OAuthError("invalid_client", "Unknown client.", status=401)
    return client_id


def _check_resource(form: dict) -> None:
    resource = form.get("resource")
    if resource and canonical_resource(resource) != canonical_resource(resource_url()):
        raise OAuthError("invalid_target", "Tokens here are only for this server's MCP endpoint.")


def _code_row(code: str, client_id: str, form: dict) -> dict:
    """The decided request behind `code`, every check but single use done.
    A code presented again after it was redeemed revokes the connection it
    made (RFC 6749 §4.1.2: a replayed code means it leaked)."""
    bad = OAuthError("invalid_grant", "The authorization code is invalid, expired or used.")
    row = store.get_code(tokens.hash_secret(code)) if code else None
    if not row:
        raise bad
    if row.get("used_at") is not None:
        if row.get("connection_id"):
            conn = store.get_connection(row["connection_id"])
            if conn and store.revoke_connection(conn["id"], clock.iso(clock.now())):
                events.disconnected(conn["user_id"], conn["id"], "code_reuse")
        raise bad
    expires = clock.parse(row.get("expires_at"))
    if expires is None or expires <= clock.now() or row.get("decision") != "allowed":
        raise bad
    if row.get("client_id") != client_id or row.get("redirect_uri") != form.get("redirect_uri"):
        raise bad
    if not pkce_matches(form.get("code_verifier") or "", row.get("code_challenge") or ""):
        raise bad
    if not row.get("user_id"):
        raise bad
    return row


def _replace_live(user_id: str, now: str) -> tuple[dict | None, list[str], list[str] | None]:
    """Revoke the student's live connection(s); (the newest, its scopes, its courses)."""
    live = store.live_connections(user_id)
    for conn in live:
        if store.revoke_connection(conn["id"], now):
            events.disconnected(user_id, conn["id"], "replaced")
    newest = live[0] if live else None
    if newest and tokens.connection_is_live(newest):
        return newest, list(newest.get("scopes") or []), newest.get("course_ids")
    return newest, list(SCOPES), None


def _create_connection(row: dict) -> tuple[dict, bool]:
    user_id = row["user_id"]
    now = clock.iso(clock.now())
    replaced, scopes, course_ids = _replace_live(user_id, now)
    client = store.get_client(row["client_id"]) or {}
    conn = {
        "id": CONNECTION_PREFIX + tokens.new_secret(),
        "user_id": user_id,
        "client_id": row["client_id"],
        "client_name": client.get("client_name") or "MCP client",
        "scopes": scopes,
        "course_ids": course_ids,
        "created_at": now,
    }
    try:
        store.insert_connection(conn)
    except httpx.HTTPStatusError as exc:
        # Another redemption for the same student won the one-live slot
        # between our revoke and insert: revoke it too, and take the slot.
        if not is_unique_violation(exc):
            raise
        _replace_live(user_id, now)
        store.insert_connection(conn)
    store.set_request_connection(row["id"], conn["id"])
    return conn, replaced is not None


def _authorization_code(form: dict) -> dict:
    client_id = _check_client(form)
    _check_resource(form)
    code = form.get("code") or ""
    row = _code_row(code, client_id, form)
    _gate(row["user_id"])
    if not tokens.account_allows(row["user_id"], clock.iso(clock.now())):
        raise OAuthError("invalid_grant", "The account cannot connect.")
    if not store.redeem_code(tokens.hash_secret(code), clock.iso(clock.now())):
        raise OAuthError("invalid_grant", "The authorization code is invalid, expired or used.")
    conn, replaced = _create_connection(row)
    body = tokens.issue_pair(conn["id"])
    events.connected(conn["user_id"], conn["id"], client_id, replaced=replaced)
    return body


def _refresh(form: dict) -> dict:
    client_id = _check_client(form)
    _check_resource(form)
    body, _conn = tokens.rotate_refresh(form.get("refresh_token") or "", client_id, _gate)
    return body


def exchange(form: dict) -> dict:
    """The token endpoint's JSON body for one form-encoded request."""
    grant = form.get("grant_type")
    if grant == "authorization_code":
        return _authorization_code(form)
    if grant == "refresh_token":
        return _refresh(form)
    if not grant:
        raise OAuthError("invalid_request", "grant_type is required.")
    raise OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.")
