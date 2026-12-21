"""Who may reach /mcp: the checks that run BEFORE the MCP SDK sees a request.

Claude starts sign-in only on an HTTP 401 carrying ``WWW-Authenticate:
Bearer resource_metadata=...``; a tool result saying "please sign in" (a 200)
never does. So every refusal is decided here, on the raw request:

1. ``mcp_connect`` off for everyone -> 404 (the surface does not exist).
2. No ``Authorization: Bearer`` -> 401 with the resource metadata pointer.
   A session cookie is never read: it is not a credential here.
3. A bearer that is not a live MCP access token -> 401 ``invalid_token``
   (a session token, a refresh token, an expired or revoked one, a dead
   connection or account all land here).
4. ``mcp_connect`` off for this student -> 404.
5. Over the connection's call budget (abuse_limits.MCP_CALL) -> 429.

Sync: the token lookup, the account read and the flag read are PostgREST
calls, so the /mcp endpoint runs :func:`admit` in a worker thread.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field

from fastapi import HTTPException

from db import scope as db_scope
from services import feature_flags
from services.abuse_limits import MCP_CALL
from services.mcp import metadata, tokens
from services.mcp.consent import FLAG
from services.mcp.server import PRINCIPAL_KEY
from services.request_limits import check_rate_limit

logger = logging.getLogger(__name__)


@dataclass
class Admission:
    """Either a principal to serve, or the HTTP answer to send instead."""

    principal: tokens.Principal | None = None
    status: int = 200
    body: dict = field(default_factory=dict)
    headers: dict = field(default_factory=dict)


def _refuse(status: int, error: str, description: str, *, challenge: bool = False,
            headers: dict | None = None) -> Admission:
    out = dict(headers or {})
    if challenge:
        out["WWW-Authenticate"] = metadata.www_authenticate(
            error if error != "unauthorized" else None,
            description if error != "unauthorized" else None,
        )
    return Admission(status=status, body={"error": error, "error_description": description},
                     headers=out)


def bearer_token(authorization: str | None) -> str | None:
    if not authorization:
        return None
    scheme, _, value = authorization.strip().partition(" ")
    value = value.strip()
    return value if scheme.lower() == "bearer" and value else None


def admit(authorization: str | None) -> Admission:
    if not feature_flags.flag_on_for_anyone(FLAG):
        return Admission(status=404, body={"detail": "Not found"})
    token = bearer_token(authorization)
    if token is None:
        return _refuse(401, "unauthorized", "Sign in to Sapling to use this server.", challenge=True)
    try:
        principal = tokens.verify_access(token)
    except HTTPException as exc:  # the account could not be read (503)
        logger.warning("mcp gate: could not verify a token (%s)", exc.status_code)
        return _refuse(503, "temporarily_unavailable", "Try again in a moment.",
                       headers={"Retry-After": "5"})
    if principal is None:
        return _refuse(401, "invalid_token", "The access token is invalid, expired or revoked.",
                       challenge=True)
    if not feature_flags.flag_on(FLAG, principal.user_id):
        return Admission(status=404, body={"detail": "Not found"})
    retry = check_rate_limit(f"{MCP_CALL.name}:{principal.connection_id}",
                             limit=MCP_CALL.limit, window_sec=MCP_CALL.window_sec)
    if retry is not None:
        return _refuse(429, "rate_limited", MCP_CALL.detail,
                       headers={"Retry-After": str(max(1, int(retry)))})
    return Admission(principal=principal)


def forget_cookie_subject(state: dict) -> None:
    """Drop the db subject RequestIDMiddleware stamped from a session cookie:
    on /mcp a cookie identifies no one, so nothing may run as its student."""
    state.pop(db_scope.SUBJECT_KEY, None)
    state.pop(db_scope.MODE_KEY, None)


def stamp(state: dict, principal: tokens.Principal) -> None:
    """Make the rest of this request the student's: the db subject, the
    ``enforce`` db mode (the student's own token, RLS applied, whatever the
    db_user_scope rollout says for the web app), the attributed user, and
    the principal the tool registry reads."""
    state[db_scope.SUBJECT_KEY] = principal.user_id
    state[db_scope.MODE_KEY] = db_scope.ENFORCE
    state.pop(db_scope.SCOPE_KEY, None)
    state["user_id"] = principal.user_id
    state[PRINCIPAL_KEY] = principal
