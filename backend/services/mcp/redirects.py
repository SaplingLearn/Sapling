"""Redirect URI rules for MCP clients (RFC 6749 §3.1.2, RFC 8252 §7.3).

Registration: an https redirect must be one of Claude's callbacks
(urls.ALLOWED_HTTPS_REDIRECTS); anything else must be a loopback http URI.
Authorization: the requested redirect must equal a registered one exactly,
except that a loopback redirect matches whatever its PORT (Claude Code and
other native clients bind an ephemeral port per session; Claude's docs ask
for this for both 127.0.0.1 and localhost).
"""
from __future__ import annotations

from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from services.mcp.urls import ALLOWED_HTTPS_REDIRECTS

LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
MAX_URI_CHARS = 2048


def _parts(uri: str):
    try:
        parts = urlsplit(uri)
        _ = parts.port  # raises on a malformed port
    except ValueError:
        return None
    return parts


def is_loopback(uri: str) -> bool:
    parts = _parts(uri)
    return bool(parts) and parts.scheme == "http" and (parts.hostname or "") in LOOPBACK_HOSTS


def acceptable_registration(uri: str) -> bool:
    """Whether a client may register `uri` as a redirect URI."""
    if not isinstance(uri, str) or not uri or len(uri) > MAX_URI_CHARS:
        return False
    parts = _parts(uri)
    if parts is None or parts.fragment or parts.username or parts.password:
        return False
    if parts.scheme == "https":
        return uri in ALLOWED_HTTPS_REDIRECTS
    return is_loopback(uri)


def matches(requested: str, registered: list[str]) -> bool:
    """Whether `requested` is one of the client's `registered` redirects."""
    if not isinstance(requested, str) or not requested:
        return False
    if requested in registered:
        return True
    if not is_loopback(requested):
        return False
    want = _parts(requested)
    assert want is not None
    for uri in registered:
        have = _parts(uri)
        if (have is not None and is_loopback(uri) and have.hostname == want.hostname
                and have.path == want.path and have.query == want.query):
            return True
    return False


def with_params(uri: str, params: dict) -> str:
    """`uri` with `params` added to its query (None values left out)."""
    parts = urlsplit(uri)
    query = parse_qsl(parts.query, keep_blank_values=True)
    query += [(k, v) for k, v in params.items() if v is not None]
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))


def host_of(uri: str) -> str:
    parts = _parts(uri)
    return (parts.hostname or "") if parts else ""
