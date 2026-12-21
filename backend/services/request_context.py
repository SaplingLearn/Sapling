"""Request correlation IDs + structured duration logging.

Pattern: a starlette middleware reads/generates `X-Request-ID` on every
request, stashes it on `request.state.request_id`, and attaches it to a
contextvar so downstream code (loggers, agents, error handlers) can read
it without threading it through every signature.

Clients may set the header themselves to correlate retries; we trust
caller-supplied IDs but cap their length and character set. Otherwise
we generate a fresh uuid4.

Each request also gets a single structured log line at completion with
the request_id, method, path, status code, and duration. (This absorbs
the old RequestLogMiddleware so we don't run two middlewares writing to
the same `request.state.request_id`.)
"""

from __future__ import annotations

import contextlib
import contextvars
import logging
import re
import time
import uuid
from typing import Awaitable, Callable

from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware


_REQUEST_ID_CTX: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "sapling_request_id", default=None,
)

# A per-request key the SERVER mints, never read from a header: the X-Request-ID above is
# caller-controllable (a client may re-send one id on every request), so anything keyed per
# request for correctness rather than correlation — services/ai_budget.py's usage cache (owner
# decision A38, HANDOFF-06b (g)) — keys on this instead.
_REQUEST_KEY_CTX: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "sapling_request_key", default=None,
)

# Defensive: only accept caller-supplied IDs that are 8–128 chars of
# hex/uuid-ish characters. Anything else, ignore and generate fresh.
_SAFE_ID = re.compile(r"^[A-Za-z0-9_\-]{8,128}$")

_log = logging.getLogger("sapling.request")


#: ADR 0028: the request carried a browser privacy signal — Global Privacy
#: Control (`Sec-GPC: 1`) or Do Not Track (`DNT: 1`). Third-party analytics
#: (the PostHog queue) sends nothing captured during such a request.
#: Our own `events` table is first-party observability and is unaffected.
#: False outside a request (the sweeper, scripts).
_PRIVACY_SIGNAL_CTX: contextvars.ContextVar[bool] = contextvars.ContextVar(
    "sapling_privacy_signal", default=False,
)


@contextlib.contextmanager
def bound_to_request_state(state: dict, *, method: str | None = None, request_id: str | None = None):
    """Run the block as part of the request whose shared ``scope["state"]``
    is `state`, in a task that did not inherit the request's context.

    The MCP SDK runs a tool handler in its session manager's task group, not
    in the HTTP request's task, so the RequestView RequestIDMiddleware set is
    not in its context. Binding the same state dict back gives the tool what
    every request handler has: the db subject and the db_user_scope mode
    (db/scope.py), the session user for attribution, the request id. Reset on
    exit; the view never keeps an ASGI scope alive."""
    view = RequestView({"state": state, "method": method})
    view.detach()
    view_token = _REQUEST_CTX.set(view)
    rid_token = _REQUEST_ID_CTX.set(request_id) if request_id else None
    try:
        yield
    finally:
        if rid_token is not None:
            _REQUEST_ID_CTX.reset(rid_token)
        _REQUEST_CTX.reset(view_token)


def current_request_id() -> str | None:
    """Return the current request's ID, or None if outside a request scope."""
    return _REQUEST_ID_CTX.get()


def current_request_key() -> str | None:
    """The current request's server-minted key (never client-supplied), or None outside a
    request scope. Use it to key per-request state; use current_request_id() for correlation."""
    return _REQUEST_KEY_CTX.get()


def new_request_key() -> str:
    """Mint a fresh server-side request key. Module-level so tests can monkeypatch."""
    return uuid.uuid4().hex


def privacy_signal_in(headers) -> bool:
    """Whether a header mapping carries `Sec-GPC: 1` or `DNT: 1`."""
    return (
        (headers.get("sec-gpc") or "").strip() == "1"
        or (headers.get("dnt") or "").strip() == "1"
    )


def request_has_privacy_signal() -> bool:
    """True when the current request sent `Sec-GPC: 1` or `DNT: 1`."""
    return _PRIVACY_SIGNAL_CTX.get()


class RequestView:
    """The two things the PostHog seam needs from the current request, and
    nothing else — NOT the ASGI scope (headers, cookies, query string) for
    any longer than the request itself.

    * ``state`` — the request's ``scope["state"]`` dict. Starlette's
      ``request.state`` is a view over it, so ``auth_guard``'s
      ``request.state.user_id`` lands here, and the handler, a threadpool
      ``Depends`` and the request's BackgroundTasks all share it.
    * ``route_template()`` — the matched route template. Routing stamps
      ``scope["route"]`` after this view is made, so while the request is
      in flight the view reads it from the scope; :meth:`detach` (called by
      the middleware when the request ends) resolves the template once and
      drops the scope. A context copied into a task or thread during the
      request therefore never keeps the scope — its headers and session
      cookie — alive after the response.
    * ``method`` — the HTTP method (a plain string, safe to keep after the
      request ends); db/scope.py's shadow report (#115) names it.
    """

    __slots__ = ("state", "method", "_scope", "_template")

    def __init__(self, scope: dict) -> None:
        self.state: dict = scope.setdefault("state", {})
        self.method: str | None = scope.get("method")
        self._scope: dict | None = scope
        self._template: str | None = None

    def route_template(self) -> str | None:
        scope = self._scope
        return self._template if scope is None else route_template_of(scope)

    def detach(self) -> None:
        """Resolve the template one last time and let go of the scope."""
        if self._scope is not None:
            self._template = route_template_of(self._scope)
            self._scope = None


#: The current request's RequestView (ADR 0028). None outside a request.
_REQUEST_CTX: contextvars.ContextVar[RequestView | None] = contextvars.ContextVar(
    "sapling_request_view", default=None,
)


def route_template_of(scope: dict | None) -> str | None:
    """The matched route's FULL mounted template (`/api/profile/{user_id}`)
    for a scope.

    ``scope["route"]`` is not enough on its own across FastAPI versions.
    Before 0.138, ``include_router(prefix=...)`` copied every route with the
    prefix baked in, so its ``path_format`` was the full template. From 0.138
    (``_IncludedRouter``) the scope carries the ORIGINAL route, whose
    ``path_format`` is relative to its router (`/{user_id}/settings`), and the
    prefix lives only in FastAPI's private scope state.

    So the prefix is recovered from the request path instead, using only the
    route's public pattern: the split of the path whose remainder the route
    fully matches WITH the parameter values routing bound
    (``scope["path_params"]``). That is exactly the router's (literal) mount
    prefix on 0.138, and the empty string before it, where the pattern
    already covers the whole path. Everything the route templates stays
    templated, so no path parameter value — e.g. another user's id — lands
    in the result. Without an agreeing split, the shortest matching prefix
    is used (it only ever shortens the literal part); with no match at all,
    the route's own template is returned unchanged.
    """
    route = (scope or {}).get("route")
    template = getattr(route, "path_format", None)
    if not isinstance(template, str):
        template = getattr(route, "path", None)
    if not isinstance(template, str):
        return None
    pattern = getattr(route, "path_regex", None)
    path = (scope or {}).get("path")
    if pattern is not None and isinstance(path, str):
        root = (scope or {}).get("root_path") or ""
        if root and path.startswith(root):
            path = path[len(root):]
        # Every "/" boundary, plus the end (a route declared as "" under its
        # router's prefix matches an empty remainder).
        splits = [*(j for j, ch in enumerate(path) if ch == "/"), len(path)]
        matches = [(i, m) for i in splits if (m := pattern.fullmatch(path[i:]))]
        # Prefer the split whose captured parameters are the ones routing
        # actually bound (a `{rest:path}` parameter matches at several
        # splits; only the real one agrees with scope["path_params"]).
        bound = (scope or {}).get("path_params") or {}
        convertors = getattr(route, "param_convertors", None) or {}
        for i, m in matches:
            if _agrees(m.groupdict(), bound, convertors):
                return (path[:i] + template) or None
        if matches:
            return (path[:matches[0][0]] + template) or None
    return template or None


def _agrees(captured: dict, bound: dict, convertors: dict) -> bool:
    for key, raw in captured.items():
        if key not in bound:
            continue
        try:
            value = convertors[key].convert(raw) if key in convertors else raw
        except Exception:
            return False
        if value != bound[key]:
            return False
    return True


def current_route_template() -> str | None:
    """The current request's matched route template, or None (no request, or
    nothing matched yet)."""
    view = _REQUEST_CTX.get()
    return view.route_template() if view is not None else None


def current_method() -> str | None:
    """The current request's HTTP method, or None outside a request."""
    view = _REQUEST_CTX.get()
    return view.method if view is not None else None


def current_session_user() -> str | None:
    """The current request's authenticated user, as auth_guard stamped it on
    ``request.state.user_id``.

    Read from the request's ``scope["state"]`` dict (Starlette's
    ``request.state`` is a view over it), not from a contextvar a handler
    sets: that dict is the one object every part of the request shares — the
    handler, a threadpool ``Depends``, and the request's BackgroundTasks —
    so a stamp made anywhere is visible everywhere. None outside a request.
    """
    view = _REQUEST_CTX.get()
    state = view.state if view is not None else None
    user = state.get("user_id") if isinstance(state, dict) else None
    return user if isinstance(user, str) and user else None


#: #119: the student a unit of work OUTSIDE a request runs for — draft on
#: enable's drafting and the quiz v2 chunk profiles set it for that student
#: with :func:`acting_for`. A dict, so like a request's ``scope["state"]``
#: it is one shared object every task/thread copied from the scope sees
#: (services/llm_budget.py records its one decision per unit of work on it).
_ACTING_CTX: contextvars.ContextVar[dict | None] = contextvars.ContextVar(
    "sapling_acting_for", default=None,
)


@contextlib.contextmanager
def acting_for(user_id: str | None):
    """Run the block as work done FOR `user_id` off the request (a pool run
    for the student whose upload or session started it). Reset on exit, so
    the pool thread that runs the next one never inherits this one's user. A
    falsy `user_id` is a no-op."""
    if not (isinstance(user_id, str) and user_id):
        yield
        return
    token = _ACTING_CTX.set({"user_id": user_id})
    try:
        yield
    finally:
        _ACTING_CTX.reset(token)


def current_acting_user() -> str | None:
    """Whom the current work is for: the request's authenticated user
    (:func:`current_session_user`), else the :func:`acting_for` user of work
    run off the request, else None. LLM-usage attribution and the per-user LLM budget read
    this. PostHog's actor fallback deliberately does NOT: it stays
    request-only (``current_session_user``)."""
    user = current_session_user()
    if user is not None:
        return user
    acting = _ACTING_CTX.get()
    return acting.get("user_id") if acting is not None else None


def current_work_state() -> dict | None:
    """The dict every part of the current unit of work shares: the request's
    ``scope["state"]``, else the :func:`acting_for` scope's, else None (no
    request, no work run for a student)."""
    view = _REQUEST_CTX.get()
    if view is not None and isinstance(view.state, dict):
        return view.state
    return _ACTING_CTX.get()


def new_request_id() -> str:
    """Mint a fresh request ID. Module-level so tests can monkeypatch."""
    return str(uuid.uuid4())


class RequestIDMiddleware(BaseHTTPMiddleware):
    """Stamp every request with an ID; surface it as `X-Request-ID` on the
    response; emit one structured log line per request with duration."""

    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        # ADR 0028: held for the WHOLE dispatch — including the error-event
        # emission below, which runs after the request-id var is reset — so
        # the error.5xx mirror honours the same DNT/GPC signal as everything
        # the handler emitted. The downstream task copies both at call_next,
        # so the handler, threadpool Depends and BackgroundTasks see them.
        privacy_token = _PRIVACY_SIGNAL_CTX.set(privacy_signal_in(request.headers))
        view = RequestView(request.scope)
        # #115 (RLS step 2, db/scope.py): stamp the session's subject onto the
        # shared state BEFORE any handler runs — HMAC + expiry only, no DB
        # read — so a handler that reads a row before its own require_self
        # is already user-scoped when the db_user_scope flag is on. Separate
        # key from request.state.user_id, which keeps meaning "the guard
        # fully authenticated this request". Inert while the flag is off.
        from db.scope import stamp_subject
        stamp_subject(request)
        view_token = _REQUEST_CTX.set(view)
        try:
            return await self._dispatch(request, call_next)
        finally:
            # Copies of this context (tasks, threads, BackgroundTasks) keep
            # the view: from here on it holds the template, not the scope.
            view.detach()
            _REQUEST_CTX.reset(view_token)
            _PRIVACY_SIGNAL_CTX.reset(privacy_token)

    async def _dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        incoming = request.headers.get("x-request-id", "").strip()
        rid = incoming if _SAFE_ID.match(incoming) else new_request_id()
        request.state.request_id = rid
        token = _REQUEST_ID_CTX.set(rid)
        key_token = _REQUEST_KEY_CTX.set(new_request_key())
        start = time.perf_counter()
        try:
            response = await call_next(request)
        except Exception:
            # A truly UNHANDLED exception (not a raised HTTPException — those
            # are converted to responses by handlers running INSIDE the app)
            # propagates through this dispatch on its way to Starlette's
            # outermost ServerErrorMiddleware, so no response object ever
            # reaches the >=400 seam below. Emit the error.5xx HERE — with the
            # real duration and request id — then re-raise so the 500 response
            # is still produced normally. Exactly-once: this request never
            # reaches the response-path emission.
            _REQUEST_ID_CTX.reset(token)
            from services import events_service

            crash_payload = {
                "path": request.url.path,
                "method": request.method,
                "status_code": 500,
                "duration_ms": round((time.perf_counter() - start) * 1000, 1),
            }
            crash_template = route_template_of(request.scope)
            if crash_template:
                crash_payload["route"] = crash_template
            events_service.log_event(
                "error.5xx",
                category="error",
                user_id=getattr(request.state, "user_id", None),
                request_id=rid,
                payload=crash_payload,
            )
            raise
        finally:
            # Idempotent under the except-path's early reset (reset of an
            # already-reset token would raise; guard by only resetting when
            # the var still holds this request's id).
            if _REQUEST_ID_CTX.get() == rid:
                _REQUEST_ID_CTX.reset(token)
            _REQUEST_KEY_CTX.reset(key_token)

        # One log line per request, severity tracking the response code.
        dur_ms = (time.perf_counter() - start) * 1000
        level = (
            logging.ERROR if response.status_code >= 500
            else logging.WARNING if response.status_code >= 400
            else logging.INFO
        )
        _log.log(
            level,
            "[%s] %s %s -> %d (%.1fms)",
            rid, request.method, request.url.path, response.status_code, dur_ms,
        )

        # #117: persist 4xx/5xx as observability events (the error rollups in
        # /api/admin/analytics). Errors ONLY — 2xx/3xx traffic would swamp the
        # events table for zero analytical value. Notes:
        # - the request-id contextvar was already reset in the `finally`
        #   above, so `rid` is passed explicitly;
        # - only the PATH is recorded, never the full URL — query strings
        #   carry search terms and other user input;
        # - `route` is the matched FastAPI template (bounded cardinality). The
        #   only rows recorded WITHOUT it are no-route responses other than a
        #   404 — e.g. CORSMiddleware's 400 for a disallowed-Origin preflight,
        #   which answers before routing runs — and a no-route 404 from a
        #   request that presented credentials (below);
        # - user_id comes off request.state, stamped by
        #   auth_guard.get_session_user_id on a successful decode (the shared
        #   ASGI scope is the only channel that propagates back out of
        #   BaseHTTPMiddleware's downstream task).
        # - #690: an ANONYMOUS 404 that matched NO route is not recorded. That
        #   is the internet-scanner traffic (/wp/, /.env, /index.php,
        #   /robots.txt, the bare API root, ...) — ~9.4k anonymous rows a month
        #   on prod, burying every 4xx rollup — and it carries no product
        #   signal: no handler ran. The log line above still records it.
        #   Everything else is kept: any status from a matched route (a
        #   handler's own 404, 401, 403, 422), a 405 (a PARTIAL match — the
        #   path is ours), a no-route non-404 such as a CORS preflight
        #   rejection, and an unrouted 404 from a request that PRESENTS
        #   credentials (a session cookie/`auth_token`, or an Authorization
        #   header): that is one of our own clients — a typo'd frontend URL, a
        #   renamed or unmounted router, Canopy polling a wrong path — and
        #   exactly the regression this rollup exists to surface.
        #
        #   "Matched" is read off scope["route"], which FastAPI's router stamps
        #   on a full or partial match. That is a framework detail, not a public
        #   contract: were an upgrade to stop stamping it, every routed 404
        #   would look unrouted. The credentials rule bounds that failure to
        #   anonymous 404s (signed-in users and Canopy keep their rows), and
        #   test_handler_404_on_real_app_route_emits_under_installed_fastapi
        #   pins the stamping on the real app under the installed FastAPI.
        route = request.scope.get("route")
        anonymous_unrouted_404 = False
        if response.status_code == 404 and route is None:
            from services.auth_guard import presents_credentials

            anonymous_unrouted_404 = not presents_credentials(request)
        if response.status_code >= 400 and not anonymous_unrouted_404:
            # Local import: events_service imports current_request_id from
            # this module at import time, so a top-level import here would be
            # circular.
            from services import events_service

            payload = {
                "path": request.url.path,
                "method": request.method,
                "status_code": response.status_code,
                "duration_ms": round(dur_ms, 1),
            }
            template = route_template_of(request.scope)
            if template:
                payload["route"] = template
            events_service.log_event(
                "error.5xx" if response.status_code >= 500 else "error.4xx",
                category="error",
                user_id=getattr(request.state, "user_id", None),
                request_id=rid,
                payload=payload,
            )

        # Always echo back so clients can capture it from successful responses too.
        response.headers["X-Request-ID"] = rid
        return response
