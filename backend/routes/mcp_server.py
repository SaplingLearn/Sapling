"""``/mcp``: the student MCP server (streamable HTTP), Trov #163/#164.

A raw ASGI endpoint (main.py adds it as the exact path ``/mcp``, so the
``/mcp/oauth/*`` routes beside it stay FastAPI's). Each request:

1. drops any db subject a session cookie gave it (a cookie is no credential
   here, ``gate.forget_cookie_subject``);
2. runs ``gate.admit`` off the event loop: flag, bearer token, the flag for
   the student, the connection's rate limit. A refusal is answered here, so
   Claude sees the real 401 / 404 / 429 (never a 200 tool error);
3. stamps the request as the student's (``gate.stamp``) and hands it to the
   MCP SDK (``services.mcp.server.handle``).
"""
from __future__ import annotations

import asyncio

from starlette.datastructures import Headers
from starlette.responses import JSONResponse

from services import mcp


class McpEndpoint:
    """The ASGI app behind ``/mcp``."""

    async def __call__(self, scope, receive, send) -> None:
        state = scope.setdefault("state", {})
        mcp.gate.forget_cookie_subject(state)
        authorization = Headers(scope=scope).get("authorization")
        admission = await asyncio.to_thread(mcp.gate.admit, authorization)
        if admission.principal is None:
            response = JSONResponse(
                admission.body, status_code=admission.status,
                headers={**admission.headers, "Cache-Control": "no-store"},
            )
            await response(scope, receive, send)
            return
        mcp.gate.stamp(state, admission.principal)
        await mcp.server.handle(scope, receive, send)
