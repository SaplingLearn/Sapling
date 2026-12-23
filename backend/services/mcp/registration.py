"""OAuth 2.0 Dynamic Client Registration (RFC 7591) for MCP clients.

Claude registers itself here on every fresh connection (its docs: DCR is
supported by default and used when no Client ID Metadata Document is
advertised). Clients are PUBLIC: no secret, PKCE on every authorization,
``token_endpoint_auth_method`` "none". A client asking for a secret-based
method is registered as public anyway and told so in the response, which RFC
7591 §3.2.1 allows (the server returns the metadata it actually used).
"""
from __future__ import annotations

import re

from services.mcp import clock, redirects, store
from services.mcp.errors import OAuthError
from services.mcp.tokens import new_secret

CLIENT_ID_PREFIX = "smcp_client_"
MAX_REDIRECT_URIS = 10
MAX_CLIENT_NAME = 100
DEFAULT_CLIENT_NAME = "MCP client"
_GRANT_TYPES = frozenset({"authorization_code", "refresh_token"})
_CONTROL = re.compile(r"[\x00-\x1f\x7f]+")


def _client_name(raw) -> str:
    if not isinstance(raw, str):
        return DEFAULT_CLIENT_NAME
    name = _CONTROL.sub(" ", raw).strip()[:MAX_CLIENT_NAME].strip()
    return name or DEFAULT_CLIENT_NAME


def _redirect_uris(raw) -> list[str]:
    if not isinstance(raw, list) or not raw:
        raise OAuthError("invalid_redirect_uri", "redirect_uris must be a non-empty list.")
    if len(raw) > MAX_REDIRECT_URIS:
        raise OAuthError("invalid_redirect_uri", f"At most {MAX_REDIRECT_URIS} redirect_uris.")
    bad = [u for u in raw if not redirects.acceptable_registration(u)]
    if bad:
        raise OAuthError(
            "invalid_redirect_uri",
            "Redirect URIs must be Claude's callback or a loopback http URI.",
        )
    return list(dict.fromkeys(raw))


def _check_grants(body: dict) -> None:
    grants = body.get("grant_types")
    if grants is not None and (not isinstance(grants, list) or not set(grants) <= _GRANT_TYPES):
        raise OAuthError("invalid_client_metadata",
                         "grant_types may only be authorization_code and refresh_token.")
    responses = body.get("response_types")
    if responses is not None and responses != ["code"]:
        raise OAuthError("invalid_client_metadata", 'response_types must be ["code"].')


def register_client(body) -> dict:
    """Register one public client; the RFC 7591 §3.2.1 response body."""
    if not isinstance(body, dict):
        raise OAuthError("invalid_client_metadata", "The body must be a JSON object.")
    uris = _redirect_uris(body.get("redirect_uris"))
    _check_grants(body)
    start = clock.now()
    row = {
        "client_id": CLIENT_ID_PREFIX + new_secret(),
        "client_name": _client_name(body.get("client_name")),
        "redirect_uris": uris,
        "created_at": clock.iso(start),
    }
    store.insert_client(row)
    return {
        "client_id": row["client_id"],
        "client_id_issued_at": int(start.timestamp()),
        "client_name": row["client_name"],
        "redirect_uris": uris,
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none",
    }
