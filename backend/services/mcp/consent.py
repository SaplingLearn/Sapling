"""The authorization half of the OAuth flow: /authorize, then the consent page.

1. ``GET /api/mcp/oauth/authorize`` (reached through the frontend origin, so
   the session cookie rides along): the request is validated (client,
   redirect URI, PKCE S256, scope, resource), stored as a PENDING request
   (``mcp_auth_codes``, keyed by the sha256 of an opaque id) and the browser
   goes to the consent page ``/connect/claude?request=<id>``. Signed in, the
   request is bound to the student at once. Signed out, it is stored unbound
   and the consent page sends the student through the normal Google sign-in
   and back to itself; the first signed-in read binds it.
2. ``GET /api/mcp/oauth/request/{id}``: the page's read (client name, the
   student's name, the host the code will be sent to).
3. ``POST /api/mcp/oauth/request/{id}/decision``: Allow mints the one-time
   code (stored hashed, 10 minutes); both answers return ``redirect_to``, the
   client's redirect URI with ``code`` or ``error=access_denied``, its
   ``state`` and our ``iss`` (RFC 9207).

Every refusal on 2 and 3 is one 404: the request is unknown, expired,
decided, someone else's, or the flag is off for the student.
"""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx

from services import feature_flags, profiles
from services.mcp import clock, redirects, store
from services.mcp.errors import AuthorizeFatal, NotFound
from services.mcp.tokens import hash_secret, new_secret
from services.mcp.urls import (
    CODE_TTL_S,
    OAUTH_SCOPES,
    OFFLINE_ACCESS,
    consent_url,
    issuer,
    resource_url,
)

logger = logging.getLogger(__name__)

FLAG = "mcp_connect"
_CHALLENGE_RE = re.compile(r"^[A-Za-z0-9_-]{43}$")
_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9_-]{43}$")
MAX_STATE = 512


@dataclass(frozen=True)
class Redirect:
    """Where /authorize sends the browser."""

    url: str


def canonical_resource(value: str) -> str:
    """RFC 8707 resource compared the way the MCP spec asks: scheme and host
    case-insensitive, no trailing slash."""
    parts = urlsplit(value.strip())
    path = parts.path.rstrip("/")
    return f"{parts.scheme.lower()}://{parts.netloc.lower()}{path}"


def _client_error(redirect_uri: str, state: str | None, error: str, description: str) -> Redirect:
    return Redirect(redirects.with_params(redirect_uri, {
        "error": error, "error_description": description, "state": state, "iss": issuer(),
    }))


def _requested_scopes(raw: str | None) -> list[str] | None:
    """The OAuth scopes asked for (without offline_access); None when one is unknown."""
    asked = [s for s in (raw or "").split() if s]
    allowed = set(OAUTH_SCOPES) | {OFFLINE_ACCESS}
    if any(s not in allowed for s in asked):
        return None
    return [s for s in dict.fromkeys(asked) if s != OFFLINE_ACCESS]


def _validated_client(params: dict) -> tuple[dict, str]:
    client_id = params.get("client_id") or ""
    client = store.get_client(client_id) if client_id else None
    if not client:
        raise AuthorizeFatal("Unknown client. Remove the connector in Claude and add it again.")
    redirect_uri = params.get("redirect_uri") or ""
    if not redirects.matches(redirect_uri, client.get("redirect_uris") or []):
        raise AuthorizeFatal("This redirect URI is not registered for the client.")
    return client, redirect_uri


def _request_problem(params: dict) -> tuple[str, str] | None:
    """(error, description) for a request the client must be told about."""
    if params.get("response_type") != "code":
        return "unsupported_response_type", "Only response_type=code is supported."
    if params.get("code_challenge_method") != "S256" or not _CHALLENGE_RE.match(params.get("code_challenge") or ""):
        return "invalid_request", "PKCE with code_challenge_method=S256 is required."
    if _requested_scopes(params.get("scope")) is None:
        return "invalid_scope", "Unknown scope."
    resource = params.get("resource")
    if resource and canonical_resource(resource) != canonical_resource(resource_url()):
        return "invalid_target", "Tokens here are only for this server's MCP endpoint."
    if len(params.get("state") or "") > MAX_STATE:
        return "invalid_request", "state is too long."
    return None


def start(params: dict, session_user: str | None) -> Redirect:
    """Validate an authorization request and send the browser to consent.
    The flag first: off for this student (or, signed out, for everyone), the
    endpoint does not exist."""
    on = (feature_flags.flag_on(FLAG, session_user) if session_user
          else feature_flags.flag_on_for_anyone(FLAG))
    if not on:
        raise NotFound()
    client, redirect_uri = _validated_client(params)
    state = params.get("state")
    problem = _request_problem(params)
    if problem:
        return _client_error(redirect_uri, state, *problem)
    request_id = new_secret()
    now = clock.now()
    store.insert_request({
        "id": hash_secret(request_id),
        "user_id": session_user,
        "client_id": client["client_id"],
        "redirect_uri": redirect_uri,
        "code_challenge": params["code_challenge"],
        "scopes": _requested_scopes(params.get("scope")) or [],
        "resource": params.get("resource") or None,
        "state": state,
        "created_at": clock.iso(now),
        "expires_at": clock.later(CODE_TTL_S, now),
    })
    try:
        store.delete_expired_requests(clock.later(-CODE_TTL_S, now))
    except httpx.HTTPError:  # housekeeping only
        logger.warning("mcp: could not delete expired authorization requests", exc_info=True)
    return Redirect(consent_url(request_id))


def _pending_for(request_id: str, user_id: str) -> dict:
    """The caller's open request (binding an unbound one to them), else 404."""
    if not _REQUEST_ID_RE.match(request_id or "") or not feature_flags.flag_on(FLAG, user_id):
        raise NotFound()
    key = hash_secret(request_id)
    row = store.get_request(key)
    expires = clock.parse(row.get("expires_at")) if row else None
    if not row or row.get("decision") is not None or expires is None or expires <= clock.now():
        raise NotFound()
    if row.get("user_id") is None:
        row = store.claim_request(key, user_id)
        if not row:
            raise NotFound()
    if row.get("user_id") != user_id:
        raise NotFound()
    return row


def read_request(request_id: str, user_id: str) -> dict:
    """What the consent page shows."""
    row = _pending_for(request_id, user_id)
    client = store.get_client(row["client_id"]) or {}
    return {
        "client_name": client.get("client_name") or "MCP client",
        "user_display_name": profiles.get_display_name(user_id),
        # The MCP authorization spec asks the consent screen to show where
        # the code will be sent.
        "redirect_host": redirects.host_of(row["redirect_uri"]),
    }


def decide(request_id: str, user_id: str, allow: bool) -> dict:
    """Record Allow / Deny once; where the page sends the browser next."""
    row = _pending_for(request_id, user_id)
    now = clock.now()
    update: dict = {"decided_at": clock.iso(now)}
    code = None
    if allow:
        code = new_secret()
        update.update(decision="allowed", code_hash=hash_secret(code),
                      expires_at=clock.later(CODE_TTL_S, now))
    else:
        update["decision"] = "denied"
    if not store.decide_request(row["id"], user_id, update):
        raise NotFound()
    params: dict[str, str | None] = {"code": code} if code else {
        "error": "access_denied", "error_description": "The student did not allow access.",
    }
    params.update(state=row.get("state"), iss=issuer())
    return {"redirect_to": redirects.with_params(row["redirect_uri"], params)}
