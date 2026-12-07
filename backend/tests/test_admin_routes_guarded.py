"""Every admin route ends in an admin check (security review P1-05).

The admin routers are mounted in `main.py` with `admin_service_route`, which
now checks `require_admin` on every request whatever the `db_user_scope`
variant. Each admin handler ALSO calls `require_admin` / `require_admin_recent`
itself today, but until P1-05 the dependency checked nothing under `off` (the
default), so a new handler that forgot the call was open to any student and
nothing in CI said so. This module is that CI check, over the REAL app:

* structural: every route under `/api/admin` (and the admin LLM probe
  `/api/gemini-test`, while main still has it) carries `admin_service_route`
  in its dependency tree;
* behavioural: every one of those route-methods, called with a valid session
  for an approved student who is NOT an admin, answers 403 "Admin access
  required"; called with no session at all, 401. The session, the account
  read and the role read are the real guard's (`mint_session`, the real
  `_decode_session` / `get_session_user_id` / `require_admin`) over a fake
  PostgREST wire, with `no_sync_db_on_loop` on so a guard read that blocked
  an `async def` handler's event loop would fail here.

The last two tests prove the checks bite: a throwaway admin route with no
dependency and a handler that lets anyone in, mounted on a copy of the app,
is reported by both.

FastAPI 0.138 keeps an included router as a lazy `_IncludedRouter`, so the
walk asks each one for its `effective_route_contexts()` (path, methods,
endpoint and the dependant with the include's own `dependencies=`).
"""
from __future__ import annotations

import re
import sys
from collections.abc import Iterator
from unittest.mock import MagicMock

import pytest
from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.testclient import TestClient

import config
import db.async_connection as adb
import db.connection as dbconn
from db.scope import admin_service_route
from services import auth_guard
from services.session_tokens import mint_session

ADMIN_PREFIX = "/api/admin"
# Admin-only routes that live outside /api/admin. PR #959 deletes the probe;
# the test then simply stops finding it.
EXTRA_ADMIN_PATHS = {"/api/gemini-test"}

STUDENT_ID = "user_p105_student"
SECRET = "p1-05-admin-guard-test-session-secret-0123456789"
GUARD_NAMES = (
    "_decode_session",
    "get_session_user_id",
    "require_self",
    "require_admin",
    "require_admin_recent",
    "require_role",
)
_PATH_PARAM = re.compile(r"\{([^}:]+)(?::[^}]*)?\}")


# ── The walk ─────────────────────────────────────────────────────────────────


def _route_contexts(routes) -> Iterator:
    for route in routes:
        if hasattr(route, "effective_route_contexts"):
            yield from route.effective_route_contexts()
        else:
            yield route


def _is_admin_path(path: str) -> bool:
    return path == ADMIN_PREFIX or path.startswith(ADMIN_PREFIX + "/") or path in EXTRA_ADMIN_PATHS


def _admin_routes(app: FastAPI) -> list:
    return [c for c in _route_contexts(app.routes) if _is_admin_path(getattr(c, "path", "") or "")]


def _dependency_calls(dependant) -> Iterator:
    for sub in getattr(dependant, "dependencies", None) or ():
        yield sub.call
        yield from _dependency_calls(sub)


def _route_methods(ctx) -> list[str]:
    return sorted(m for m in (getattr(ctx, "methods", None) or ()) if m not in ("HEAD", "OPTIONS"))


def _unguarded(app: FastAPI) -> list[str]:
    """Admin routes whose dependency tree lacks `admin_service_route`."""
    missing = []
    for ctx in _admin_routes(app):
        dependant = getattr(ctx, "dependant", None)
        if dependant is None or admin_service_route not in set(_dependency_calls(dependant)):
            missing.append(f"{','.join(_route_methods(ctx)) or '?'} {ctx.path}")
    return missing


def _concrete(path: str) -> str:
    # Any value does: the dependency answers before a path param is validated.
    return _PATH_PARAM.sub("1", path)


def _sweep(app: FastAPI, cookies: dict | None) -> dict[str, tuple[int, object]]:
    """(status, detail) for every admin route-method, called with `cookies`.
    No body and no query: the guard answers before either is validated."""
    client = TestClient(app, raise_server_exceptions=False, cookies=cookies or {})
    answers = {}
    for ctx in _admin_routes(app):
        for method in _route_methods(ctx):
            resp = client.request(method, _concrete(ctx.path))
            try:
                detail = resp.json().get("detail")
            except (ValueError, AttributeError):  # not a JSON object
                detail = resp.text[:200]
            answers[f"{method} {ctx.path}"] = (resp.status_code, detail)
    return answers


def _student_leaks(app: FastAPI) -> dict[str, tuple[int, object]]:
    """Route-methods that did NOT refuse a signed-in, approved non-admin with
    the guard's own 403 (a CSRF or feature 403 has a different detail)."""
    answers = _sweep(app, {"sapling_session": mint_session(STUDENT_ID, secret=SECRET)})
    return {k: v for k, v in answers.items() if v != (403, "Admin access required")}


def _anonymous_leaks(app: FastAPI) -> dict[str, tuple[int, object]]:
    answers = _sweep(app, None)
    return {k: v for k, v in answers.items() if v != (401, "Not authenticated")}


# ── Fixtures ─────────────────────────────────────────────────────────────────


class _Wire:
    """Fake PostgREST client: the student's `users` row is live and approved,
    `user_roles` has no admin role, every other read is empty. Calls go
    through the real `table()` (so `db.sync_on_loop` sees them)."""

    def __init__(self):
        self.calls: list[str] = []
        self.loop_hits: list[str] = []
        self.client = MagicMock(name="admin_guard_wire")
        for verb in ("get", "post", "patch", "delete"):
            getattr(self.client, verb).side_effect = self._answer

    def _answer(self, *args, **_kwargs):
        url = str(args[0]) if args else ""
        self.calls.append(url)
        if url.endswith("/users"):
            rows = [{"id": STUDENT_ID, "deleted_at": None, "is_approved": True,
                     "open_access_at": None, "sessions_valid_after": None}]
        elif url.endswith("/user_roles"):
            rows = [{"role_id": 7, "roles": {"slug": "student"}}]
        else:
            rows = []
        resp = MagicMock(name="resp")
        resp.status_code = 200
        resp.raise_for_status.return_value = None
        resp.json.return_value = rows
        resp.headers = {}
        return resp


@pytest.fixture
def real_guard(monkeypatch, no_sync_db_on_loop):
    """Undo conftest's `_bypass_session_auth` stubs: the real guard, wherever a
    module imported a guard name, over the fake wire."""
    real = {name: getattr(auth_guard, f"_real_{name.lstrip('_')}") for name in GUARD_NAMES}
    stubs = {name: getattr(auth_guard, name) for name in GUARD_NAMES}
    for mod in list(sys.modules.values()):
        for name in GUARD_NAMES:
            if mod is not None and getattr(mod, name, None) is stubs[name]:
                monkeypatch.setattr(mod, name, real[name])
    monkeypatch.setattr(config, "SESSION_SECRET", SECRET)
    monkeypatch.setattr(auth_guard, "SESSION_SECRET", SECRET)
    monkeypatch.setenv("SAPLING_FLAG_DB_USER_SCOPE", "off")  # the default the finding is about
    wire = _Wire()
    monkeypatch.setattr(dbconn, "_client", wire.client)

    # The guard turns a failed account read into a 503, which would hide the
    # detector's raise; record every trip so a test can name it.
    detect = adb.note_sync_call

    def spy(target):
        try:
            detect(target)
        except adb.SyncDbOnLoop:
            wire.loop_hits.append(target)
            raise

    monkeypatch.setattr(adb, "note_sync_call", spy)
    auth_guard.clear_account_state_cache()
    yield wire
    auth_guard.clear_account_state_cache()


@pytest.fixture(scope="module")
def app() -> FastAPI:
    from main import app as real_app

    return real_app


# ── The real app ─────────────────────────────────────────────────────────────


def test_the_walk_finds_the_admin_routes(app):
    """Guard against a walk that silently finds nothing (a FastAPI upgrade
    changing how included routers are stored)."""
    paths = {c.path for c in _admin_routes(app)}
    assert len(paths) > 40, sorted(paths)
    assert {"/api/admin/flags", "/api/admin/jobs", "/api/admin/accounts/meta"} <= paths


def test_every_admin_route_depends_on_admin_service_route(app):
    assert _unguarded(app) == [], (
        "admin routes without admin_service_route — mount the router in main.py "
        "with dependencies=_ADMIN_SVC (P1-05)"
    )


def test_a_non_admin_student_is_refused_by_every_admin_route(app, real_guard):
    assert _student_leaks(app) == {}
    # The refusal came from the real role read, not from a stub, and no
    # guard read ran on the event loop.
    assert any(url.endswith("/user_roles") for url in real_guard.calls)
    assert real_guard.loop_hits == []


def test_an_anonymous_caller_gets_401_from_every_admin_route(app, real_guard):
    assert _anonymous_leaks(app) == {}
    assert real_guard.loop_hits == []


def test_the_loop_detector_is_live(real_guard):
    """Positive control for the `no_sync_db_on_loop` claim above: the same
    real guard called INLINE from an `async def` handler does trip it, so the
    sweeps (which assert no trip) mean the dependency's reads ran in the
    threadpool, where FastAPI runs a sync `def` dependency."""
    probe = FastAPI()

    @probe.get("/api/admin/zz-p105/inline")
    async def inline(request: Request):
        auth_guard.require_admin(request)
        return {"ok": True}

    client = TestClient(probe, raise_server_exceptions=False,
                        cookies={"sapling_session": mint_session(STUDENT_ID, secret=SECRET)})
    assert client.get("/api/admin/zz-p105/inline").status_code != 403
    assert real_guard.loop_hits, "the inline guard read should have tripped the detector"


# ── The checks bite ──────────────────────────────────────────────────────────


def _app_with(real_app: FastAPI, *, dependencies: list) -> FastAPI:
    """A copy of the real app's routes plus a throwaway admin router whose
    handlers let anyone in (no require_admin of their own)."""
    bad = APIRouter()

    @bad.get("/open/{user_id}")
    def open_read(user_id: str):
        return {"user_id": user_id}

    @bad.post("/open")
    async def open_write():
        return {"ok": True}

    probe = FastAPI()
    probe.include_router(real_app.router)
    probe.include_router(bad, prefix="/api/admin/zz-p105", dependencies=dependencies)
    return probe


def test_the_checks_catch_an_admin_route_without_the_dependency(app, real_guard):
    probe = _app_with(app, dependencies=[])
    bad = {"GET /api/admin/zz-p105/open/{user_id}", "POST /api/admin/zz-p105/open"}

    assert set(_unguarded(probe)) == bad
    leaks = _student_leaks(probe)
    assert set(leaks) == bad
    assert all(status == 200 for status, _ in leaks.values())
    assert set(_anonymous_leaks(probe)) == bad


def test_the_same_route_passes_once_mounted_with_the_dependency(app, real_guard):
    probe = _app_with(app, dependencies=[Depends(admin_service_route)])

    assert _unguarded(probe) == []
    assert _student_leaks(probe) == {}
    assert _anonymous_leaks(probe) == {}
