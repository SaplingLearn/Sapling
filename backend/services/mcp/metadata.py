"""The two discovery documents Claude reads before it signs a student in.

* Protected resource metadata (RFC 9728) at
  ``/.well-known/oauth-protected-resource/mcp`` (and the bare path): the MCP
  server's URL as ``resource`` (Claude requires it to equal the URL the
  student enters, path included) and our issuer as the ONLY authorization
  server (Claude uses only the first entry).
* Authorization server metadata (RFC 8414) at
  ``/.well-known/oauth-authorization-server``: DCR's registration endpoint,
  PKCE S256, public clients (``none``), both grants, RFC 9207 ``iss``.
  ``offline_access`` is listed so Claude asks for a refresh token; it is not
  in the resource's scopes (the MCP spec says a resource should not list it).

No Client ID Metadata Document support yet: Claude falls back to DCR when
``client_id_metadata_document_supported`` is absent.
"""
from __future__ import annotations

from services.mcp import urls


def protected_resource() -> dict:
    return {
        "resource": urls.resource_url(),
        "authorization_servers": [urls.issuer()],
        "scopes_supported": list(urls.OAUTH_SCOPES),
        "bearer_methods_supported": ["header"],
        "resource_name": "Sapling",
    }


def authorization_server() -> dict:
    return {
        "issuer": urls.issuer(),
        "authorization_endpoint": urls.authorization_endpoint(),
        "token_endpoint": urls.token_endpoint(),
        "registration_endpoint": urls.registration_endpoint(),
        "scopes_supported": [*urls.OAUTH_SCOPES, urls.OFFLINE_ACCESS],
        "response_types_supported": ["code"],
        "response_modes_supported": ["query"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "token_endpoint_auth_methods_supported": ["none"],
        "code_challenge_methods_supported": ["S256"],
        "authorization_response_iss_parameter_supported": True,
    }


def www_authenticate(error: str | None = None, description: str | None = None) -> str:
    """The ``WWW-Authenticate`` value of a /mcp 401 (RFC 6750 §3 + RFC 9728
    §5.1): Claude starts sign-in only on a 401 carrying ``resource_metadata``."""
    parts = []
    if error:
        parts.append(f'error="{error}"')
    if description:
        parts.append(f'error_description="{description}"')
    parts.append(f'resource_metadata="{urls.protected_resource_metadata_url()}"')
    return "Bearer " + ", ".join(parts)
