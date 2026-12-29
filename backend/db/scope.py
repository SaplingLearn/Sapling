"""Which identity a PostgREST call runs as: the service role or the student (#115).

docs/security/rls-step2-plan.md §4 and docs/design/async-db-client.md §2.4.
``db/connection.py::_scope_headers`` asks :func:`resolve_headers` before every
request; the answer is ``None`` (the client's own service-role headers) or a
user-scoped ``{"apikey": <anon key>, "Authorization": "Bearer <minted JWT>"}``.

There is one mode (owner decision 2026-12-20, Trov #199: the ``db_user_scope``
flag and its off/shadow modes are gone). Resolution, first match wins:

1. A :func:`service_scope` block or :func:`runs_as_service` function is
   active (a ContextVar) -> service.
2. The request was marked service at router/endpoint level
   (``scope["state"]["db_scope"] == "service"``, :func:`service_route` /
   :func:`admin_service_route`) -> service.
3. Inside a request with a session subject -> the minted user JWT, RLS
   applied. The credential cannot be built -> :class:`ScopeUnavailable`
   (503, fail closed, never the service role).
4. Inside a request with no subject (no valid session) ->
   :class:`UnscopedQueryError` (500, fail closed): an unmarked public route.
5. Outside any request (lifespan workers, the sweeper, scripts, seeds,
   threads that escaped the request context) -> service.

Per-request facts (the subject, the router mark) live on the request's
``scope["state"]`` dict, which ``services/request_context``'s ``RequestView``
shares with threadpool ``Depends``, ``asyncio.to_thread``, BackgroundTasks and
post-roll tasks. The subject is stamped by ``RequestIDMiddleware`` (it calls
:func:`stamp_subject`) from the session token's HMAC + expiry alone —
``auth_guard._decode_session``, no DB read — so "load, then require_self"
handlers are scoped before their first read.

Binding rules from docs/design/async-db-client.md §2.4:

* Never set an identity ContextVar from a SYNC dependency (the copy is
  one-way). The only ContextVar here is the service-scope flag, set and reset
  inside one ``with`` block or one wrapped call.
* ``@runs_as_service`` on an ``async def`` sets the var inside the coroutine.
* Never hold :func:`service_scope` across a ``yield``: the decorator refuses
  generator functions; wrap the inner DB call instead.
"""
from __future__ import annotations

import contextvars
import functools
import inspect
import logging
from contextlib import contextmanager
from typing import Any, Callable, Iterator, Optional, TypeVar

import httpx
from starlette.requests import Request

from db import scope_report, user_jwt
from services import request_context

logger = logging.getLogger("sapling.db_scope")

#: Keys on the request's ``scope["state"]`` dict.
SUBJECT_KEY = "db_subject"
SCOPE_KEY = "db_scope"
SERVICE = "service"

F = TypeVar("F", bound=Callable[..., Any])

_SERVICE_SCOPE: contextvars.ContextVar[bool] = contextvars.ContextVar(
    "sapling_db_service_scope", default=False,
)


# ── Errors (mapped to responses in main.py) ─────────────────────────────────


class UnscopedQueryError(RuntimeError):
    """A request with no verified subject reached PostgREST from a path not
    marked service. 500 — fail closed, never service role."""


class ScopeUnavailable(RuntimeError):
    """The user-scoped credential could not be built (signing or anon key
    missing/bad) or PostgREST rejected it (401). 503 — never a fallback to
    the service role. A deployed backend refuses to boot without the keys
    (config.py::_require_user_scope_keys), so this is a rotation problem."""


class ScopedAccessDenied(httpx.HTTPStatusError):
    """PostgREST refused a user-scoped call (403 / 42501: an RLS
    ``WITH CHECK`` violation or a missing grant). Subclasses HTTPStatusError so
    an existing ``except httpx.HTTPStatusError`` around a write keeps seeing a
    403 status; when it propagates, main.py answers 404 (a row the policy
    hides already reads as "not found")."""


# ── Service-scope opt-outs ──────────────────────────────────────────────────


@contextmanager
def service_scope() -> Iterator[None]:
    """Run the block's PostgREST calls as the service role.
    Each use must be justified (tests/test_service_scope_allowlist.py)."""
    token = _SERVICE_SCOPE.set(True)
    try:
        yield
    finally:
        _SERVICE_SCOPE.reset(token)


def in_service_scope() -> bool:
    return _SERVICE_SCOPE.get()


def runs_as_service(fn: F) -> F:
    """Decorator form of :func:`service_scope`, sync or async. Refuses
    generator functions: a scope held across a ``yield`` resets in another
    context (and raises) or silently leaks into the caller's next step."""
    if inspect.isgeneratorfunction(fn) or inspect.isasyncgenfunction(fn):
        raise TypeError(
            f"runs_as_service cannot wrap generator {fn.__qualname__}: wrap the "
            "DB call inside it with service_scope() instead"
        )
    if inspect.iscoroutinefunction(fn):
        @functools.wraps(fn)
        async def _async(*args, **kwargs):
            token = _SERVICE_SCOPE.set(True)
            try:
                return await fn(*args, **kwargs)
            finally:
                _SERVICE_SCOPE.reset(token)
        return _async  # type: ignore[return-value]

    @functools.wraps(fn)
    def _sync(*args, **kwargs):
        token = _SERVICE_SCOPE.set(True)
        try:
            return fn(*args, **kwargs)
        finally:
            _SERVICE_SCOPE.reset(token)
    return _sync  # type: ignore[return-value]


# ── Request state ───────────────────────────────────────────────────────────


def current_state() -> Optional[dict]:
    """The current request's shared state dict, or None outside a request."""
    view = request_context._REQUEST_CTX.get()
    state = view.state if view is not None else None
    return state if isinstance(state, dict) else None


def current_db_subject() -> Optional[str]:
    state = current_state()
    subject = state.get(SUBJECT_KEY) if state is not None else None
    return subject if isinstance(subject, str) and subject else None


def stamp_subject(request) -> None:
    """Record the request's subject from its session token (HMAC + expiry
    only, via the guard's own decoder; no DB read). Called by
    RequestIDMiddleware before the app runs. Never raises: no or a bad token
    simply leaves no subject (rule 4 above: a refused query)."""
    try:
        from services import auth_guard

        if not auth_guard.presented_session_token(request):
            return
        payload = auth_guard._decode_session(request)
        uid = payload.get("user_id") if isinstance(payload, dict) else None
        if isinstance(uid, str) and uid:
            request.scope.setdefault("state", {})[SUBJECT_KEY] = uid
    except Exception:
        return


def _marked_service(state: dict) -> bool:
    return state.get(SCOPE_KEY) == SERVICE


# ── Router / endpoint opt-outs (plan §4.3) ──────────────────────────────────


def _state_of(request: Request) -> dict:
    return request.scope.setdefault("state", {})


def service_route(request: Request) -> None:
    """``Depends`` for a router or endpoint that runs as the service role
    (public, server-to-server, auth flows, cross-user projections). Sync on
    purpose: it writes the shared state dict, never a ContextVar."""
    _state_of(request)[SCOPE_KEY] = SERVICE


def admin_service_route(request: Request) -> None:
    """``Depends`` for admin routers: marks the request service-scoped, then
    checks admin (``auth_guard.require_admin``) on EVERY request (security
    review P1-05). A handler that forgot its own ``require_admin`` therefore
    never runs for a student: anonymous
    -> 401, signed in but not an admin -> 403, an admin past the reauth
    window -> 401 ``reauth_required``.

    The mark comes first because the check reads ``user_roles`` (under
    ``service_scope``). This is the baseline only: a destructive handler still
    calls ``require_admin_recent`` itself for the shorter window. Sync on
    purpose: FastAPI runs a ``def`` dependency in the threadpool, so the role
    read never blocks the event loop of an ``async def`` handler.
    ``tests/test_admin_routes_guarded.py`` holds every ``/api/admin`` route to
    it."""
    _state_of(request)[SCOPE_KEY] = SERVICE
    from services import auth_guard

    auth_guard.require_admin(request)


# ── Header resolution (called by db/connection.py::_scope_headers) ──────────


def _emit(event: str, *, user_id: Optional[str], payload: dict,
          request_id: Optional[str] = None) -> None:
    try:
        from services import events_service

        events_service.log_event(
            event, category=events_service.SYSTEM_CATEGORY, user_id=user_id,
            request_id=request_id, payload=payload,
        )
    except Exception:  # pragma: no cover - log_event never raises
        logger.debug("db scope event %s not recorded", event, exc_info=True)


def _report_unscoped(target: Optional[str]) -> None:
    """A request with no session subject reached PostgREST from a path not
    marked service: refused (500). Logged, counted and evented every time."""
    route = request_context.current_route_template() or "?"
    tbl = target or "?"
    method = request_context.current_method()
    request_id = request_context.current_request_id()
    scope_report.record(
        event="db.unscoped_query", kind="no_subject", method=method,
        route=route, target=tbl, op=None, request_id=request_id, level=logging.ERROR,
    )
    _emit("db.unscoped_query", user_id=None, request_id=request_id,
          payload={"table": tbl, "route": route, "mode": scope_report.MODE,
                   "kind": "no_subject", "method": method or "?"})


def _user_headers(subject: str) -> dict:
    return {
        "apikey": user_jwt.anon_key(),
        "Authorization": f"Bearer {user_jwt.token_for(subject)}",
    }


def resolve_headers(target: Optional[str] = None) -> Optional[dict]:
    """The headers to override for one PostgREST call, or None for the
    client's service-role defaults (a service opt-out, or outside any
    request). ``target`` (a table or rpc name) is for logging only. Never
    awaits; raises UnscopedQueryError / ScopeUnavailable instead of ever
    answering service role for an unmarked request."""
    if _SERVICE_SCOPE.get():
        return None
    state = current_state()
    if state is None or _marked_service(state):
        return None
    subject = state.get(SUBJECT_KEY)
    if not subject:
        _report_unscoped(target)
        raise UnscopedQueryError(
            f"no session subject for a query on {target or '?'} from a path not marked service"
        )
    try:
        return _user_headers(subject)
    except (user_jwt.SigningKeyError, ValueError) as exc:
        logger.error("db scope: cannot build the user-scoped credential (%s); "
                     "refusing the query rather than running it as service role", exc)
        raise ScopeUnavailable(str(exc)) from exc


def report_denied(target: str, status: int, *, code: Optional[str] = None,
                  op: str = "?") -> None:
    """A user-scoped call PostgREST refused. Logged + counted; the caller
    raises ScopedAccessDenied (-> 404). ``op`` is the operation the CALL SITE
    performed (db/connection.py passes it): the HTTP verb alone cannot tell
    an upsert from an insert."""
    route = request_context.current_route_template() or "?"
    method = request_context.current_method()
    request_id = request_context.current_request_id()
    subject = current_db_subject()
    scope_report.record(
        event="db.rls_denied", kind="denied", method=method, route=route,
        target=target, op=op, status=status, code=code, request_id=request_id, user=subject,
    )
    payload = {"table": target, "route": route, "status": status, "kind": "denied",
               "method": method or "?", "op": op}
    if code:
        payload["code"] = code
    _emit("db.rls_denied", user_id=subject, request_id=request_id, payload=payload)
