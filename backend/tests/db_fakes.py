"""Shared fakes for the async DB seam (#117; docs/design/async-db-client.md §4.3).

* :func:`fake_table` -- a ``MagicMock(spec=SupabaseTable)`` whose ``a*`` twins
  delegate to their sync siblings, so existing setups
  (``m.select.return_value = [...]``) and assertions on ``.select`` keep
  working for a router converted to ``await table(...).aselect(...)``.
* :func:`with_async_twins` -- the same, for a test's existing ``factory(name)``
  that builds bare ``MagicMock`` handles (``patch("routes.x.table",
  side_effect=with_async_twins(factory))``).
* :func:`pg_unique_violation` -- the exception a write that loses a UNIQUE
  race really raises, in the shape ``db.connection.is_unique_violation``
  tests for.

The ``no_sync_db_on_loop`` fixture (tests/conftest.py) turns the runtime
``db.sync_on_loop`` warning into a raise; a converted router's test module
opts in, so a sync PostgREST call creeping back onto the loop fails CI.
"""
from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import httpx

from db.connection import SupabaseTable


def pg_unique_violation(constraint: str = "x_key", *, url: str = "http://127.0.0.1:54321/rest/v1/x"):
    """The exception a losing UNIQUE insert actually raises.

    PostgREST answers 409 with SQLSTATE 23505 in the body, and
    ``db.connection.is_unique_violation`` is what callers test with — it looks
    at the status AND the body code, because a foreign-key violation is a 409
    too. A bare ``RuntimeError("23505")`` passes a bare ``except Exception``
    and nothing narrower, so a test that fakes a lost race with one proves
    only that the caller swallows everything.
    """
    request = httpx.Request("POST", url)
    response = httpx.Response(409, request=request, json={
        "code": "23505",
        "message": f'duplicate key value violates unique constraint "{constraint}"',
    })
    return httpx.HTTPStatusError("409", request=request, response=response)

#: (async twin, sync sibling) on the table handle.
TWINS = (
    ("aselect", "select"),
    ("aselect_with_count", "select_with_count"),
    ("ainsert", "insert"),
    ("aupdate", "update"),
    ("aupsert", "upsert"),
    ("adelete", "delete"),
)


def add_async_twins(mock):
    """Point each ``a*`` method of ``mock`` at its sync sibling. Returns it."""
    for twin, sync in TWINS:
        setattr(mock, twin, AsyncMock(
            side_effect=lambda *a, _s=sync, **k: getattr(mock, _s)(*a, **k)))
    return mock


def fake_table() -> MagicMock:
    return add_async_twins(MagicMock(spec=SupabaseTable))


def with_async_twins(factory):
    """Wrap a ``factory(name) -> MagicMock`` so every handle it returns also
    answers the ``a*`` twins (one wrapped handle per call, as before)."""
    def _wrapped(*args, **kwargs):
        return add_async_twins(factory(*args, **kwargs))
    return _wrapped
