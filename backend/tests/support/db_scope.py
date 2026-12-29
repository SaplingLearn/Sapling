"""Shared by the user-scoped database client tests (#927)."""

from __future__ import annotations

import base64
import json
from unittest.mock import MagicMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from db import scope as db_scope
from services.request_context import RequestIDMiddleware


LOCAL_SECRET = b"super-secret-jwt-token-with-at-least-32-characters-long"
OCT_JWK = json.dumps({"kty": "oct", "k": base64.urlsafe_b64encode(LOCAL_SECRET).rstrip(b"=").decode(),
                      "kid": "local-hs"})
ANON = "anon-key-for-tests"


class Wire:
    """A recording stand-in for the shared httpx client. ``rows(method, url,
    headers)`` decides each answer; ``status`` likewise (default 200)."""

    def __init__(self):
        self.calls: list[tuple[str, tuple, dict]] = []
        self.rows = lambda method, url, headers: []
        self.status = lambda method, url, headers: 200
        self.client = MagicMock(name="wire")
        for verb in ("get", "post", "patch", "delete"):
            getattr(self.client, verb).side_effect = self._make(verb)

    def _make(self, verb):
        def _call(*args, **kwargs):
            self.calls.append((verb, args, kwargs))
            url = args[0]
            headers = kwargs.get("headers")
            resp = MagicMock(name="resp")
            resp.status_code = self.status(verb, url, headers)
            resp.json.return_value = self.rows(verb, url, headers)
            resp.headers = {}
            if resp.status_code >= 400:
                import httpx

                req = httpx.Request(verb.upper(), url)
                resp.request = req
                resp.raise_for_status.side_effect = httpx.HTTPStatusError(
                    "err", request=req, response=httpx.Response(resp.status_code, request=req))
            else:
                resp.raise_for_status.return_value = None
            return resp
        return _call

    def scoped(self):
        return [c for c in self.calls if "Bearer " in str((c[2].get("headers") or {}).get("Authorization", ""))]

    def for_table(self, name):
        return [c for c in self.calls if c[1] and str(c[1][0]).endswith(f"/{name}")]


def _cookie(user_id: str) -> dict:
    from services.session_tokens import mint_session

    return {"sapling_session": mint_session(user_id)}


def _app(handler, *, path="/probe", method="get", dependencies=None) -> TestClient:
    app = FastAPI()
    app.add_middleware(RequestIDMiddleware)
    getattr(app, method)(path, dependencies=dependencies or [])(handler)
    for exc, status in ((db_scope.ScopedAccessDenied, 404), (db_scope.ScopeUnavailable, 503),
                        (db_scope.UnscopedQueryError, 500)):
        app.add_exception_handler(exc, lambda r, e, s=status: _json(s))
    return TestClient(app, raise_server_exceptions=False)


def _json(status):
    from fastapi.responses import JSONResponse

    return JSONResponse({"status": status}, status_code=status)
