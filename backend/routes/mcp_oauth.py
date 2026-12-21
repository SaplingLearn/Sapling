"""The public half of the Sapling MCP's OAuth 2.1 server (Trov #163/#164).

No session: Claude's servers call these. Mounted at the root in main.py,
service role (the mcp_* tables are service-only), and 404 while
``mcp_connect`` is on for nobody. Each answers within a few database reads:
Claude gives discovery, registration and the token endpoint 10 seconds.

* ``GET /.well-known/oauth-protected-resource[/mcp]`` (RFC 9728)
* ``GET /.well-known/oauth-authorization-server`` (RFC 8414)
* ``POST /mcp/oauth/register`` (RFC 7591, JSON body)
* ``POST /mcp/oauth/token`` (RFC 6749 §3.2, form body)
* ``GET /mcp/oauth/authorize``: the contract's path, a 302 to the real
  authorization endpoint on the frontend origin (routes/mcp.py says why).
"""
from __future__ import annotations

import asyncio
import json
from urllib.parse import urlencode

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse

from services import feature_flags, mcp
from services.abuse_limits import MCP_OAUTH_PUBLIC, MCP_OAUTH_PUBLIC_SHARED
from services.request_limits import aenforce_abuse_limit, public_route_limit

router = APIRouter()

_NO_STORE = {"Cache-Control": "no-store", "Pragma": "no-cache"}
#: A registration body is a few hundred bytes; ten URIs of 2 KB fit easily.
MAX_REGISTRATION_BYTES = 32 * 1024


async def _gate(request: Request) -> None:
    """404 unless the flag is on for someone; then the public flood ceiling."""
    if not await asyncio.to_thread(feature_flags.flag_on_for_anyone, mcp.FLAG):
        raise HTTPException(status_code=404, detail="Not found")
    limit, key = public_route_limit(request, MCP_OAUTH_PUBLIC, MCP_OAUTH_PUBLIC_SHARED)
    await aenforce_abuse_limit(limit, key)


def _oauth_error(exc: mcp.OAuthError) -> JSONResponse:
    body = {"error": exc.error}
    if exc.description:
        body["error_description"] = exc.description
    return JSONResponse(body, status_code=exc.status, headers=_NO_STORE)


@router.get("/.well-known/oauth-protected-resource")
@router.get("/.well-known/oauth-protected-resource/mcp")
async def protected_resource_metadata(request: Request):
    await _gate(request)
    return JSONResponse(mcp.metadata.protected_resource())


@router.get("/.well-known/oauth-authorization-server")
async def authorization_server_metadata(request: Request):
    await _gate(request)
    return JSONResponse(mcp.metadata.authorization_server())


@router.post("/mcp/oauth/register")
async def register(request: Request):
    await _gate(request)
    raw = await request.body()
    if len(raw) > MAX_REGISTRATION_BYTES:
        return _oauth_error(mcp.OAuthError("invalid_client_metadata", "The body is too large."))
    try:
        body = json.loads(raw or b"null")
    except ValueError:
        return _oauth_error(mcp.OAuthError("invalid_client_metadata", "The body must be JSON."))
    try:
        out = await asyncio.to_thread(mcp.registration.register_client, body)
    except mcp.OAuthError as exc:
        return _oauth_error(exc)
    return JSONResponse(out, status_code=201, headers=_NO_STORE)


@router.post("/mcp/oauth/token")
async def token(request: Request):
    await _gate(request)
    content_type = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
    if content_type != "application/x-www-form-urlencoded":
        return _oauth_error(mcp.OAuthError(
            "invalid_request", "Send the token request as application/x-www-form-urlencoded."))
    form = {k: v for k, v in (await request.form()).items() if isinstance(v, str)}
    try:
        out = await asyncio.to_thread(mcp.grants.exchange, form)
    except mcp.OAuthError as exc:
        return _oauth_error(exc)
    except mcp.McpError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.detail) from exc
    return JSONResponse(out, headers=_NO_STORE)


@router.get("/mcp/oauth/authorize")
async def authorize_alias(request: Request):
    await _gate(request)
    query = urlencode(list(request.query_params.multi_items()))
    return RedirectResponse(f"{mcp.urls.authorization_endpoint()}?{query}", status_code=302,
                            headers=_NO_STORE)
