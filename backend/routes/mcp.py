"""/api/mcp: the session routes of the Sapling MCP (Trov #163/#164).

Thin handlers over ``services/mcp``. Session cookie only: an MCP bearer
token is never read here (nothing on /api/* reads one). Every route 404s
while ``mcp_connect`` is off for the caller.

* ``GET/PATCH/DELETE /connection``: Settings > Connected accounts > Claude.
* ``GET /oauth/authorize``: the OAuth authorization endpoint. Advertised as
  ``<frontend>/api/mcp/oauth/authorize`` so the browser reaches it through
  the frontend's same-origin ``/api`` rewrite, carrying the host-only
  session cookie. Signed out is allowed here: the consent page signs the
  student in and comes back.
* ``GET /oauth/request/{id}`` and ``POST /oauth/request/{id}/decision``: the
  consent page's read and its one Allow / Deny.
"""
from __future__ import annotations

import html

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from pydantic import BaseModel, ConfigDict, Field

from services import auth_guard, mcp
from services.abuse_limits import MCP_CONSENT
from services.request_limits import enforce_abuse_limit

router = APIRouter()

_NO_STORE = {"Cache-Control": "no-store"}


class ScopeSwitches(BaseModel):
    model_config = ConfigDict(extra="forbid")
    notes: bool | None = None
    files: bool | None = None
    deadlines: bool | None = None
    bugs: bool | None = None


class ConnectionPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    scopes: ScopeSwitches | None = None
    course_ids: list[str] | None = Field(default=None, max_length=100)


class Decision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    allow: bool


def _http(exc: mcp.McpError) -> HTTPException:
    return HTTPException(status_code=exc.status, detail=exc.detail)


def _optional_session_user(request: Request) -> str | None:
    try:
        return auth_guard.get_session_user_id(request)
    except HTTPException as exc:
        if exc.status_code == 401:
            return None
        raise


@router.get("/connection")
def get_connection(request: Request):
    user_id = auth_guard.get_session_user_id(request)
    try:
        return JSONResponse(mcp.connections.view(user_id), headers=_NO_STORE)
    except mcp.McpError as exc:
        raise _http(exc) from exc


@router.patch("/connection")
def patch_connection(body: ConnectionPatch, request: Request):
    user_id = auth_guard.get_session_user_id(request)
    scopes = body.scopes.model_dump(exclude_none=True) if body.scopes else None
    try:
        out = mcp.connections.update(
            user_id, scopes, "course_ids" in body.model_fields_set, body.course_ids,
        )
    except mcp.McpError as exc:
        raise _http(exc) from exc
    return JSONResponse(out, headers=_NO_STORE)


@router.delete("/connection")
def delete_connection(request: Request):
    user_id = auth_guard.get_session_user_id(request)
    try:
        return mcp.connections.disconnect(user_id)
    except mcp.McpError as exc:
        raise _http(exc) from exc


@router.get("/oauth/authorize")
def authorize(request: Request):
    session_user = _optional_session_user(request)
    try:
        target = mcp.consent.start(dict(request.query_params), session_user)
    except mcp.AuthorizeFatal as exc:
        page = f"<!doctype html><title>Sapling</title><p>{html.escape(exc.description)}</p>"
        return HTMLResponse(page, status_code=400, headers=_NO_STORE)
    except mcp.McpError as exc:
        raise _http(exc) from exc
    return RedirectResponse(target.url, status_code=302, headers=_NO_STORE)


@router.get("/oauth/request/{request_id}")
def read_request(request_id: str, request: Request):
    user_id = auth_guard.get_session_user_id(request)
    try:
        return JSONResponse(mcp.consent.read_request(request_id, user_id), headers=_NO_STORE)
    except mcp.McpError as exc:
        raise _http(exc) from exc


@router.post("/oauth/request/{request_id}/decision")
def decide(request_id: str, body: Decision, request: Request):
    user_id = auth_guard.get_session_user_id(request)
    enforce_abuse_limit(MCP_CONSENT, user_id)
    try:
        return JSONResponse(mcp.consent.decide(request_id, user_id, body.allow), headers=_NO_STORE)
    except mcp.McpError as exc:
        raise _http(exc) from exc
