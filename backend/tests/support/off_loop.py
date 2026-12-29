"""The async-handler seam tests' wire: which thread each database call ran on (#927)."""

from __future__ import annotations

import asyncio

import httpx
import pytest

import db.async_connection as adb
import db.connection as dbconn


class Wire:
    def __init__(self):
        self.calls: list[tuple[str, str, bool]] = []  # sync client: (method, table, on_loop)
        self.native: list[tuple[str, str]] = []  # the native async client's requests
        self.rows: dict[tuple[str, str], object] = {}

    def _answer(self, request: httpx.Request) -> httpx.Response:
        name = request.url.path.rsplit("/", 1)[-1]
        return httpx.Response(200, json=self.rows.get((request.method, name), []),
                              headers={"Content-Range": "0-0/1"})

    def handler(self, request: httpx.Request) -> httpx.Response:
        name = request.url.path.rsplit("/", 1)[-1]
        self.calls.append((request.method, name, asyncio._get_running_loop() is not None))
        return self._answer(request)

    def native_handler(self, request: httpx.Request) -> httpx.Response:
        self.native.append((request.method, request.url.path.rsplit("/", 1)[-1]))
        return self._answer(request)

    def to(self, method: str, name: str) -> list[bool]:
        return [on_loop for m, n, on_loop in self.calls if (m, n) == (method, name)]


@pytest.fixture
def wire(monkeypatch, no_sync_db_on_loop):
    monkeypatch.setattr(dbconn, "REST_URL", "http://supabase.test/rest/v1")
    w = Wire()
    monkeypatch.setattr(dbconn, "_client", httpx.Client(
        transport=httpx.MockTransport(w.handler), headers=dbconn._HEADERS, timeout=30.0))
    native = httpx.MockTransport(w.native_handler)
    monkeypatch.setattr(adb, "_async_client", lambda: httpx.AsyncClient(transport=native))
    yield w
    assert not any(on_loop for _m, _n, on_loop in w.calls), (
        f"sync PostgREST request(s) sent from the event loop: {w.calls}")
