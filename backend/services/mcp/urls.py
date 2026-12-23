"""Where the Sapling MCP lives, and the fixed policy every module shares.

Read live from ``config`` on every call, so a test (or an operator) that
changes ``MCP_PUBLIC_ORIGIN`` / ``FRONTEND_URL`` is honoured without a reload.

Hosts. The MCP server, the OAuth discovery documents, registration and the
token endpoint are on the API origin (``config.MCP_PUBLIC_ORIGIN``, e.g.
https://api.saplinglearn.com). The AUTHORIZATION endpoint is on the
FRONTEND origin, under its same-origin ``/api`` rewrite
(https://saplinglearn.com/api/mcp/oauth/authorize): the session cookie is
host-only on the frontend host (``__Host-sapling_session``), so only there
does the browser send it, and /authorize needs the student's session. RFC
8414 lets the authorization endpoint live on another host than the issuer.
"""
from __future__ import annotations

from urllib.parse import urlencode

import config

#: The token audience. Every MCP token is minted for, and checked against,
#: this resource only: it is never a session and never works on /api/*.
AUDIENCE = "sapling-mcp"

#: The Settings switches (write abilities). "read" is implicit and always on.
SCOPES: tuple[str, ...] = ("notes", "files", "deadlines", "bugs")
#: What a client may ask for at /authorize. The grant is always all of them:
#: one consent, no per-scope toggles at sign-in (the switches live in Settings).
OAUTH_SCOPES: tuple[str, ...] = ("read", *SCOPES)
#: Asked for by clients that want a refresh token (we always issue one).
OFFLINE_ACCESS = "offline_access"

ACCESS_TTL_S = 60 * 60
REFRESH_TTL_S = 30 * 24 * 60 * 60
#: An authorization request and its code each live 10 minutes.
CODE_TTL_S = 10 * 60

#: The only https redirect URIs a registration may name: Claude's hosted
#: callback (claude.ai, and claude.com, which Anthropic says it may move to).
#: Any other client must use a loopback redirect (http://localhost,
#: http://127.0.0.1, http://[::1], any port), which is what Claude Code and
#: the MCP Inspector use. This keeps a code from ever being sent to a web
#: origin we have not named, whoever registers the client.
ALLOWED_HTTPS_REDIRECTS: frozenset[str] = frozenset({
    "https://claude.ai/api/mcp/auth_callback",
    "https://claude.com/api/mcp/auth_callback",
})


def issuer() -> str:
    return config.MCP_PUBLIC_ORIGIN


def resource_url() -> str:
    """The MCP server URL a student adds in Claude, and the token resource."""
    return f"{issuer()}/mcp"


def protected_resource_metadata_url() -> str:
    return f"{issuer()}/.well-known/oauth-protected-resource/mcp"


def registration_endpoint() -> str:
    return f"{issuer()}/mcp/oauth/register"


def token_endpoint() -> str:
    return f"{issuer()}/mcp/oauth/token"


def frontend_origin() -> str:
    return (config.FRONTEND_URL or "").rstrip("/")


def authorization_endpoint() -> str:
    return f"{frontend_origin()}/api/mcp/oauth/authorize"


def consent_url(request_id: str) -> str:
    """The frontend consent page for one pending request."""
    return f"{frontend_origin()}/connect/claude?{urlencode({'request': request_id})}"
