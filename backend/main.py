import logging
import os
from contextlib import AsyncExitStack, asynccontextmanager
from pathlib import Path

import logfire
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.routing import Route

from config import APP_ENV, FRONTEND_URL, MAX_AVATAR_SIZE, PORT, STORAGE_BUCKET, validate_config
from services.cors_origins import allowed_origins as cors_allowed_origins

# App-wide log format. Per-request log lines (with request_id, duration,
# status) are emitted from RequestIDMiddleware; this just sets the
# baseline so any other module's logger inherits a consistent shape.
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)

# Uvicorn's access log (stdout -> Railway logs) keeps the path, never the query
# string: query parameters can carry student text. services/observability/access_log.py.
from services.observability import access_log  # noqa: E402

access_log.install()
# httpx logs each outbound URL at INFO (PostgREST query strings carry emails),
# and validation tracebacks carry model output: services/observability/log_privacy.py.
from services.observability import log_privacy  # noqa: E402

log_privacy.install()

from routes import graph, learn, learn_loop, learn_plans, quiz, quiz_v2, calendar, social, extract, auth, documents, flashcards, study_guide, feedback, careers, onboarding, gradebook, gradescope, notes, academics, gamification
from routes import promo_card
from routes.profile import router as profile_router
from routes.tutor_artifacts import router as tutor_artifacts_router
from routes.auth_handoff import router as auth_handoff_router
from routes.auth_local_seed import router as auth_local_seed_router
from routes.auth_passkeys import router as auth_passkeys_router
from routes.admin_flags import router as admin_flags_router
from routes.flags import router as flags_router
from routes.admin import router as admin_router
from routes.admin_analytics import router as admin_analytics_router
from routes.admin_documents import router as admin_documents_router
from routes.document_originals import router as document_originals_router
from routes.admin_check_items import router as admin_check_items_router
from routes.admin_passkeys import router as admin_passkeys_router
from routes.admin_llm import router as admin_llm_router
from routes.admin_promos import router as admin_promos_router
from routes.admin_journal import router as admin_journal_router
from routes.admin_email import router as admin_email_router
from routes.admin_accounts import router as admin_accounts_router
from routes.admin_account_sync import router as admin_account_sync_router
from routes.internal_account_sync import router as internal_account_sync_router
from routes.email import router as email_router
from routes.newsletter import router as newsletter_router
from routes.journal import router as journal_router
from routes.internal_metrics import router as internal_metrics_router
from routes.topic_checklist import router as topic_checklist_router
from routes.study import router as study_router
from routes.mcp import router as mcp_router
from routes.mcp_oauth import router as mcp_oauth_router
from routes.mcp_server import McpEndpoint
from services import ai_budget
from services.quiz import config as quiz_config, errors as quiz_errors
from services.feature_flags import nav_feature_gate, nav_feature_path_gate
from services.llm_budget import LLMBudgetExceeded
from services.documents.errors import OriginalBlocked
from db.scope import (
    ScopeUnavailable,
    ScopedAccessDenied,
    UnscopedQueryError,
    admin_service_route,
    service_route,
)
from services.observability.logfire_scrubber import (
    ALL_PATTERNS,
    PYDANTIC_AI_INSTRUMENTATION,
    QueryStringStripProcessor,
    scrub_value,
    strip_query_request_hook,
)
from services.observability.ops_logging import install_accounting_logfire_bridge
from services.observability.ai_trace_privacy import content_free_tracer_provider
from services.crisis import support as crisis_support
from services.observability import otel_fastapi_compat
from services.request_context import (
    RequestIDMiddleware,
    current_request_id,
    privacy_signal_in,
)
from services.body_limit import BodySizeLimitMiddleware
from services.csrf_origin import CsrfOriginMiddleware
from services.encryption_canary import verify_encryption_key
from services.learning_schema_check import acheck_learning_schema
from services.storage_service import (
    ALLOWED_CONTENT_TYPES,
    ICON_CONTENT_TYPES,
    TUTOR_SCREENSHOT_BUCKET,
    ensure_bucket_exists,
)
from services import tutor_screenshots
from services.check_item_service import shutdown_draft_pool
from services.quiz_v2_chunk_profiles import shutdown_profile_pool
from services.index_sweeper import start_sweeper, stop_sweeper
from services.spend_alerts import start_spend_alerts, stop_spend_alerts
from services.account_purge_sweeper import start_purge_sweeper, stop_purge_sweeper
from services.tutor_screenshot_sweeper import (
    start_screenshot_sweeper,
    stop_screenshot_sweeper,
)
from services.local_seed_watcher import (
    start_watcher as start_local_seed_watcher,
    stop_watcher as stop_local_seed_watcher,
)
from services import typesafe_client
from services.observability import posthog_client

try:
    from recost.frameworks.fastapi import RecostMiddleware
except ImportError:
    RecostMiddleware = None  # optional; tests/CI without recost package

load_dotenv(Path(__file__).with_name(".env"))

RECOST_PROJECT_ID = "eaf22d10-840d-494f-8513-2dcef769ace1"
recost_api_key = os.getenv("RECOST_API_KEY")

# Logfire sends externally only if LOGFIRE_TOKEN is set. Operator acceptance
# still requires reviewed capture settings, destination and delivery checks.
#
# No student content leaves the process (services/observability/logfire_scrubber.py has the
# full story). Agent spans are instrumented WITHOUT content (prompts, outputs,
# system instructions, tool arguments/results, exception messages), because
# Logfire's scrubber exempts the standard GenAI message attributes; the
# callback then replaces any other content-bearing attribute it is routed
# with a length + sha256 fingerprint (no preview) and strips query strings
# from URL attributes. ``ALL_PATTERNS`` makes Logfire route those attribute
# names to the callback in addition to its built-in set (password, secret, ...).
# URL attributes keep the path only (QueryStringStripProcessor). The agent
# spans also go through the learning loop's content-free tracer provider
# (services/observability/ai_trace_privacy.py), which drops content the SDK still routes.
logfire.configure(
    send_to_logfire="if-token-present",
    service_name="sapling-backend",
    scrubbing=logfire.ScrubbingOptions(
        callback=scrub_value,
        extra_patterns=list(ALL_PATTERNS),
    ),
    # Strips query strings from URL attributes at span START, before Logfire
    # snapshots the pending span (whose message would spell the query out).
    additional_span_processors=[QueryStringStripProcessor()],
)
logfire.instrument_pydantic_ai(
    **PYDANTIC_AI_INSTRUMENTATION, tracer_provider=content_free_tracer_provider(),
)
install_accounting_logfire_bridge()

# ── App lifespan: self-bootstrap external resources ─────────────────────────
#
# The avatars + cosmetics storage bucket is required by
# routes/profile.py::upload_user_avatar (and the cosmetic admin path).
# Issue #75 / PRs #84-#87 chased the symptom (uploads fail) before the
# real cause (the bucket never existed) surfaced in a Supabase audit.
# Creating it on startup makes new environments self-bootstrap and
# protects against the same class of "code expects a Supabase resource
# that no migration ever made" bugs.
#
# OPERATOR NOTE: ensure_bucket_exists treats a 409 (bucket already exists) as
# success and deliberately DOES NOT overwrite settings, so widening the MIME
# list below only takes effect on buckets this code creates. Environments whose
# bucket predates the change (staging/prod) need a one-off bucket update to add
# image/svg+xml before SVG icon uploads will work there.
#
# Lifecycle shape (#771): every started resource registers its teardown on an
# AsyncExitStack the moment it starts, so a startup failure part-way through
# still tears down what already started, and shutdown unwinds in REVERSE start
# order. Sinks (PostHog, the events worker) start first so they stop LAST —
# after every producer that can still log_event (the seed watcher, the
# sweeper, upload post-roll work) has
# stopped or drained. Add a new resource by starting it AND registering its
# teardown on the next line, at the position that keeps that order.
@asynccontextmanager
async def _lifespan(_app: FastAPI):
    # #771: the model mode is fixed for the life of the process from here on,
    # so the import-time agents and every per-call gate agree on it.
    from agents._providers import check_slot_guards, freeze_model_mode
    freeze_model_mode()
    # #174: fail loudly at startup if required secrets are missing, before
    # serving any request, rather than booting and failing opaquely later.
    validate_config()
    # Spec §13 A128: an evidence-producing model slot flipped (by env) to a
    # model outside its evaluated set warns, and a second opinion or key solve
    # resolved to its partner's model logs an ERROR — once each, with one event
    # (queued; the events worker below drains it). Warn only: never blocks boot.
    check_slot_guards()
    # APP_ENV=local may boot without ANTHROPIC_API_KEY; say so once, up front,
    # rather than leaving a developer to find it in a request's 502 traceback.
    from agents._providers import warn_if_anthropic_key_missing
    warn_if_anthropic_key_missing()
    # Refuse to boot with an ENCRYPTION_KEY that isn't this database's: the
    # read helpers fail soft, so a mismatch otherwise surfaces as garbage reads
    # and writes the real environment can never decrypt.
    verify_encryption_key()
    # #704: find out NOW whether this image's OCR engine can actually run,
    # instead of letting the first unlucky upload discover it. Reported by
    # /api/health and /api/extract/health as ocr_engine. Never raises and never
    # refuses the boot: the `api` image has no OCR stack by design, which the
    # probe reports as "absent". Skipped under pytest; off with
    # OCR_BOOT_PROBE=false. Nothing to tear down, so it starts nothing on the
    # exit stack below.
    from services.extraction_service import probe_ocr_engine_at_boot
    probe_ocr_engine_at_boot()
    # Learning-loop spec §13 A138 review: one ERROR when the wave-4 learning
    # schema is behind the code. Warn only: its readers read no rows meanwhile.
    # Its reads are sync PostgREST calls, so they run off the event loop.
    await acheck_learning_schema()
    async with AsyncExitStack() as stack:
        await _start(stack)
        yield


async def _start(stack: AsyncExitStack) -> None:
    """Start everything, registering each teardown as it starts (#771)."""
    # ADR 0028: optional; builds nothing (no threads, no network) when the
    # token is unset, under pytest/APP_ENV=test, or in function mode.
    # Drained, then its SDK flushed, LAST: every sink-feeding producer below
    # has stopped by then.
    posthog_client.initialize_posthog()
    stack.callback(posthog_client.shutdown_posthog)
    await ensure_bucket_exists(
        STORAGE_BUCKET,
        public=True,  # required for unauthenticated <img src> reads
        file_size_limit=MAX_AVATAR_SIZE,
        # The bucket holds BOTH avatars/cosmetics (ALLOWED_CONTENT_TYPES) and
        # admin-uploaded achievement icons (ICON_CONTENT_TYPES, which adds
        # image/svg+xml). Supabase Storage enforces the bucket's MIME list even
        # for service-role writes, so a bootstrap list missing svg+xml means
        # storage_service.validate_icon passes and the PUT then 400s — the
        # admin sees "502 Icon upload failed (Supabase 400)". Union both.
        allowed_mime_types=sorted(ALLOWED_CONTENT_TYPES | ICON_CONTENT_TYPES),
    )
    # The screenshots students attach to tutor messages
    # (services/tutor_screenshots.py). PRIVATE: these are a student's own
    # coursework, read back only through the backend, which checks the row's
    # owner first — there is no <img src> straight at the bucket. Bootstrapped
    # here like the avatar bucket so a new environment needs no manual step.
    await ensure_bucket_exists(
        TUTOR_SCREENSHOT_BUCKET,
        public=False,
        file_size_limit=tutor_screenshots.MAX_UPLOAD_BYTES,
        # Everything is re-encoded to WebP on the way in, but the list is the
        # four an image block may be, so a later format change needs no
        # migration of the bucket's settings.
        allowed_mime_types=sorted(tutor_screenshots.MEDIA_TYPES),
    )
    # #116/#118: start the fire-and-forget observability drain thread so LLM
    # usage + event rows flush off the request path. Stopped (and the queue
    # flushed) after every producer below, just before PostHog.
    from services import events_service
    events_service.start_worker()
    stack.callback(events_service.shutdown)
    # The decision seam's pooled Jev client (#642) for this loop: closed after
    # the tutor-router drain below, whose decisions still use it.
    stack.push_async_callback(typesafe_client.aclose_clients)
    # #117: the async DB seam's per-loop httpx.AsyncClient (built lazily on
    # first use); closed after every request-path
    # producer below has drained.
    from db import async_connection
    stack.push_async_callback(async_connection.aclose_clients)
    # #759: let in-flight upload post-roll tasks (indexing, course context)
    # finish — bounded by drain_post_roll's own timeout. They log events, so
    # they drain before the events worker stops.
    from routes.documents import drain_post_roll
    stack.push_async_callback(drain_post_roll)
    # #482: drain the document indexing queue. Without this, a document whose
    # upload-time index attempt failed — or died with the process — would stay
    # out of retrieval for good. No-op outside real model mode.
    start_sweeper()
    stack.push_async_callback(stop_sweeper)
    # Hourly AI-spend / auth / 5xx alert emails to admins (never under pytest,
    # APP_ENV=test or a non-real model mode; the `spend_alerts` flag is the
    # kill switch).
    start_spend_alerts()
    stack.push_async_callback(stop_spend_alerts)
    # Owner decision 2026-11-14: the daily purge of accounts their student
    # deleted more than 30 days ago (flag `account_purge`, default off).
    # Not started under pytest or outside real model mode.
    start_purge_sweeper()
    stack.push_async_callback(stop_purge_sweeper)
    # The composer's eager upload leaves a row and an object behind whenever a
    # student pastes a screenshot and does not send it; this forgets those
    # (services/tutor_screenshot_sweeper.py). Flag-gated and leased, like the
    # sweeps above, and it can only reach uploads no turn ever carried.
    start_screenshot_sweeper()
    stack.push_async_callback(stop_screenshot_sweeper)
    # #715: on a developer's LOCAL stack only, copy the rich sample dataset
    # onto each Google account that signs in. Not started anywhere else.
    start_local_seed_watcher()
    stack.push_async_callback(stop_local_seed_watcher)
    # PKG-15 (review minor 7): let in-flight Jev decision shadows finish (bounded)
    # so their decision.shadow + llm_usage rows reach the event drain, then close
    # the Jev clients. Registered after the events worker, so they run before
    # it stops. No-ops when Jev never ran
    # (function mode, or no TYPESAFE_API_KEY).
    from agents import _jev
    from services import learning_decisions
    stack.push_async_callback(_jev.aclose_clients)
    stack.push_async_callback(learning_decisions.shutdown_shadows)
    # Quiz v2 chunk profiles (one model call per chunk an upload indexed) run
    # on their own small pool: drop the queued ones at shutdown, for the same
    # reason as the drafting below. Runs after it (registered before it).
    stack.callback(shutdown_profile_pool)
    # A38 low-severity 4: drop queued check-item drafting (non-daemon workers,
    # each run up to FLEX_TIMEOUT_S) so a deploy's SIGTERM does not wait on it.
    # Registered LAST so it runs FIRST (A38 fix round, m8): before the event
    # drain stops, so no drafting starts after it; the stack still runs every
    # later teardown if an earlier one raises.
    stack.callback(shutdown_draft_pool)


def _drop_request_arguments(_request, _attributes):
    """request_attributes_mapper for instrument_fastapi: never log endpoint args.

    FastAPI instrumentation otherwise records the parsed endpoint arguments —
    the request body and query/path params — on the request span under
    ``fastapi.arguments.values``. In Sapling those carry student content: chat
    messages, note bodies, quiz answers, uploaded document text. That path is
    NOT covered by the ``scrub_value`` callback (Logfire routes only a subset of
    attributes through scrubbing, and a body field named e.g. ``body`` matches
    no risky pattern), so the only safe move is to drop the arguments entirely.
    Returning ``None`` tells Logfire to record no argument attributes at all.

    We keep the method, route template, status, and latency — which is what the
    request trace is actually for. The URL attributes keep only the path:
    ``strip_query_request_hook`` drops the query string (search terms can be
    student text).
    """
    return None


def api_docs_urls(app_env: str) -> dict:
    """FastAPI's docs/redoc/openapi URLs for `app_env`. The interactive docs
    and the schema map every route and body shape, which is reconnaissance for
    anyone probing a deployed API, so they are served only to a developer's
    machine, CI and the local E2E stack (APP_ENV local/test)."""
    serve = app_env in {"local", "test"}
    return {
        "docs_url": "/docs" if serve else None,
        "redoc_url": "/redoc" if serve else None,
        "openapi_url": "/openapi.json" if serve else None,
    }


app = FastAPI(title="Sapling API", version="1.0.0", lifespan=_lifespan, **api_docs_urls(APP_ENV))

# Emit a span per HTTP request (method, route, status, latency) so request
# traces and errors show up in Logfire alongside the Pydantic AI agent spans.
# Like configure()/instrument_pydantic_ai() above, this is always on but inert
# without LOGFIRE_TOKEN (send_to_logfire="if-token-present").
#
# Egress safety (layered): request bodies/params are dropped via
# _drop_request_arguments; request/response headers are not captured
# (capture_headers=False); and the separate arguments/endpoint spans are off
# (extra_spans=False). No student content leaves the process on request spans.
# Must run BEFORE instrument_fastapi: on FastAPI >= 0.138 the otel route
# resolver raises AttributeError on any wrong-method request, turning every
# 405 into a 500. See services/observability/otel_fastapi_compat.py for the full analysis.
otel_fastapi_compat.install_route_details_guard()

logfire.instrument_fastapi(
    app,
    capture_headers=False,
    extra_spans=False,
    request_attributes_mapper=_drop_request_arguments,
    # The request span's URL attributes (and the span message Logfire builds
    # from http.target) carry the raw query string; Logfire treats them as
    # safe keys, so they are rewritten to the path here.
    server_request_hook=strip_query_request_hook,
)

# The crisis card beside a note action's error answer (services/
# crisis_support.py::alongside leaves it on request.state and re-raises):
# added on the way out by a layer outside the WHOLE stack, so the generic
# 500 that ServerErrorMiddleware produces carries it like every handled
# error does. After instrument_fastapi, which expects ServerErrorMiddleware
# on top of the stack it wraps.
crisis_support.install_error_card(app)

if recost_api_key and RecostMiddleware is not None:
    app.add_middleware(
        RecostMiddleware,
        api_key=recost_api_key,
        project_id=RECOST_PROJECT_ID,
    )

# Localhost dev origins only on a local/test backend (services/cors_origins.py).
_allowed_origins = cors_allowed_origins(
    FRONTEND_URL,
    APP_ENV,
    [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()],
)

# Body ceiling (testathon hardening). Added BEFORE CORSMiddleware so it sits
# INSIDE it: a 413 from here still comes back with the CORS headers a browser
# needs in order to read it. See services/body_limit.py for the two limits.
app.add_middleware(BodySizeLimitMiddleware)

# sec2 M1: an unsafe request carrying the session cookie must come from an
# origin on the same allowlist (services/csrf_origin.py has the full rule and
# its exemptions). Outside the body limit, so a refused request is never read;
# inside CORS and RequestIDMiddleware, so its 403 is logged like any other.
app.add_middleware(CsrfOriginMiddleware, allowed_origins=_allowed_origins)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Add LAST so it's the outermost middleware (runs first on the way in,
# last on the way out — exactly what we want for stamping every request,
# tagging every response, and emitting one structured log line per
# request, including ones that fail inside CORS.
app.add_middleware(RequestIDMiddleware)


# #540 A3: on /api/quiz/* paths, quiz_errors.error_content wraps errors in
# the coded envelope (QuizAPIError raise sites carry precise codes; plain
# HTTPExceptions fall back to a status-derived one); everywhere else it
# returns the legacy {detail, request_id} shape unchanged.


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    rid = getattr(request.state, "request_id", None) or current_request_id()
    content = quiz_errors.error_content(
        request.url.path,
        exc.status_code,
        exc.detail,
        rid,
        code=getattr(exc, "code", None),
        machine_detail=getattr(exc, "machine_detail", None),
        # spec quiz-v2 §7: present only when the raise site states it, so
        # every pre-quiz-v2 error body is byte-identical.
        retryable=getattr(exc, "retryable", None),
    )
    # Preserve headers the raise site set (e.g. Retry-After on a 429) —
    # dropping them would strip the only machine-readable part of a
    # throttling response.
    headers = dict(getattr(exc, "headers", None) or {})
    if rid:
        headers["X-Request-ID"] = rid
    return JSONResponse(
        status_code=exc.status_code,
        content=content,
        headers=headers,
    )


def _scrub_validation_errors(errors: list) -> list:
    """Pydantic's errors without what the client sent.

    Each error carries ``input``: the rejected value, or the WHOLE body when a
    required field is missing, so a 422 on /api/gradescope/credentials echoed
    the password back (and a too-long one verbatim). ``ctx['error']`` is the
    validator's exception, whose text can quote the value too. Both go, on
    every route; ``loc``/``type``/``msg`` (what the frontend reads, via
    lib/errorMessage.ts) and the other ``ctx`` limits stay."""
    out = []
    for err in errors:
        if not isinstance(err, dict):
            out.append(err)
            continue
        err = {k: v for k, v in err.items() if k != "input"}
        ctx = err.get("ctx")
        if isinstance(ctx, dict):
            ctx = {k: v for k, v in ctx.items() if k != "error"}
            if ctx:
                err["ctx"] = ctx
            else:
                err.pop("ctx")
        out.append(err)
    return out


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    rid = getattr(request.state, "request_id", None) or current_request_id()
    # `jsonable_encoder`, exactly as FastAPI's own default handler does it, and
    # for a reason that is invisible until it isn't: a Pydantic field or model
    # validator raising ValueError puts the EXCEPTION OBJECT into the error's
    # `ctx`, which `json.dumps` cannot serialize. Handing the raw list to
    # JSONResponse turns any such 422 into a 500 — the enveloped 4xx contract
    # (#540 A3) failing precisely when a route adds the kind of cross-field
    # rule the envelope exists to report. Encoded ONCE and reused, so the
    # payload and the machine detail can never disagree.
    errors = jsonable_encoder(_scrub_validation_errors(exc.errors()))
    code, message = quiz_errors.validation_error_code(errors)
    if code is quiz_errors.QuizErrorCode.QUIZ_COUNT_OUT_OF_RANGE:
        message = (
            f"Quizzes can have between {quiz_config.QUIZ_MIN_QUESTIONS} "
            f"and {quiz_config.QUIZ_MAX_QUESTIONS} questions."
        )
    content = quiz_errors.error_content(
        request.url.path, 422, errors, rid,
        code=code, message=message, machine_detail=errors,
    )
    return JSONResponse(
        status_code=422,
        content=content,
        headers={"X-Request-ID": rid} if rid else {},
    )


# #115 (RLS step 2, db/scope.py): the user-scoped client's three refusals.
# Every request runs as the student, and none of them ever falls back to the
# service role:
# - a user-scoped write PostgREST refused (RLS WITH CHECK / no grant) reads
#   as "not found", the same answer a row the policy hides already gives;
# - the user-scoped credential could not be built, or PostgREST rejected it
#   (key/kid mismatch after a rotation): 503, the operator's problem;
# - a request with no session subject reached the DB from a path not marked
#   service: 500, an unmarked public route (fail closed).
@app.exception_handler(ScopedAccessDenied)
async def scoped_access_denied_handler(request: Request, exc: ScopedAccessDenied):
    return await http_exception_handler(
        request, StarletteHTTPException(status_code=404, detail="Not found"),
    )


@app.exception_handler(ScopeUnavailable)
async def scope_unavailable_handler(request: Request, exc: ScopeUnavailable):
    return await http_exception_handler(
        request,
        StarletteHTTPException(status_code=503, detail="Service temporarily unavailable."),
    )


@app.exception_handler(UnscopedQueryError)
async def unscoped_query_handler(request: Request, exc: UnscopedQueryError):
    logging.getLogger("main").error("unscoped query refused: %s", exc)
    return await http_exception_handler(
        request, StarletteHTTPException(status_code=500, detail="Internal server error."),
    )


# #119: a student past today's AI spend budget (services/llm_budget.py). The
# exception IS a 429 HTTPException (so routes' `except HTTPException: raise`
# pass it through); this only adds `error.reset_at` for clients that want to
# say when it resets. Quiz routes convert it to their own coded 429 first.
@app.exception_handler(LLMBudgetExceeded)
async def llm_budget_exceeded_handler(request: Request, exc: LLMBudgetExceeded):
    rid = getattr(request.state, "request_id", None) or current_request_id()
    content = quiz_errors.error_content(
        request.url.path, exc.status_code, exc.detail, rid, code=exc.code,
    )
    if isinstance(content.get("error"), dict):
        content["error"]["reset_at"] = exc.reset_at_iso
    headers = dict(exc.headers or {})
    if rid:
        headers["X-Request-ID"] = rid
    return JSONResponse(status_code=exc.status_code, content=content, headers=headers)


# #1087: an upload of bytes on the takedown blocklist (document_blob_blocks),
# raised before anything is stored or extracted, by either upload route
# (services/documents/intake.py). 451 Unavailable For Legal Reasons.
class _CodedHTTPException(StarletteHTTPException):
    """An HTTP answer with a typed `error.code` in its body (error_content)."""

    def __init__(self, status_code: int, detail: str, code: str):
        super().__init__(status_code=status_code, detail=detail)
        self.code = code


@app.exception_handler(OriginalBlocked)
async def original_blocked_handler(request: Request, exc: OriginalBlocked):
    return await http_exception_handler(
        request, _CodedHTTPException(OriginalBlocked.STATUS, exc.detail, OriginalBlocked.CODE))


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logging.getLogger("main").exception("Unhandled exception")
    rid = getattr(request.state, "request_id", None) or current_request_id()
    # ADR 0028: PostHog error tracking — queued, consent-checked on the
    # PostHog worker like every event. No-op when PostHog is off; message
    # redacted and no frame locals (posthog_client._scrub_event). The user is
    # whatever auth_guard stamped on request.state (#117 1b) — a users.id or
    # None. This handler runs in ServerErrorMiddleware, OUTSIDE
    # RequestIDMiddleware, whose per-request DNT/GPC contextvar is already
    # reset by now — so the signal is read off the request's own headers.
    posthog_client.capture_exception(
        exc,
        user_id=getattr(request.state, "user_id", None),
        request_id=rid,
        privacy_signal=privacy_signal_in(getattr(request, "headers", None) or {}),
    )
    content = quiz_errors.error_content(
        request.url.path, 500, "Internal server error.", rid,
    )
    return JSONResponse(
        status_code=500,
        content=content,
        headers={"X-Request-ID": rid} if rid else {},
    )

# PKG-06b (spec §3.5, A20): an over-budget model call answers 429 {"detail": "ai budget reached", "reset_at": …}.
app.add_exception_handler(ai_budget.AIBudgetExceeded, ai_budget.budget_exceeded_handler)
# docs/safety/crisis-support.md: a crisis screen dependency ends the request
# with the card, ahead of the rate limit (a 200, not an error).
app.add_exception_handler(crisis_support.CrisisAnswered, crisis_support.answered_handler)

# #771: a hidden nav feature (`hide_<feature>` "on") 404s on its API too, not
# just in the nav. Which routers each flag gates — and the paths another
# visible surface still needs — is services/feature_flags.py::NAV_FEATURE_API.
#
# #115 (RLS step 2): routers whose DB calls run as the service role, while
# every other request runs under the student's own token
# (docs/security/rls-step2-plan.md §3.2, §4.3). `_SVC` marks the request;
# `_ADMIN_SVC` also checks admin on every request (P1-05;
# tests/test_admin_routes_guarded.py holds every /api/admin route to it).
# Every router mounted below without one of these is user-scoped.
_SVC = [Depends(service_route)]
_ADMIN_SVC = [Depends(admin_service_route)]
app.include_router(graph.router,       prefix="/api/graph")
app.include_router(topic_checklist_router, prefix="/api/topic-checklist")
# Before /api/learn: its `/artifacts/...` paths are this router's (the Tutor's artifacts pane, §13 A154).
app.include_router(tutor_artifacts_router, prefix="/api/learn/artifacts")
app.include_router(learn.router,       prefix="/api/learn")
# Learning loop (the tutor; always on). Service role (#115): the loop's
# tables are service-only (bucket E,
# spec §13 A148) and every handler checks ownership in code (require_self /
# the session's owner), which the cross-user matrix pins.
# #866 Z37: hide_study 404s Study's paths of it (review queue, retention check).
app.include_router(
    learn_loop.router,
    prefix="/api/learn/loop",
    dependencies=nav_feature_path_gate("/api/learn/loop") + _SVC,
)
# Tutor plans (docs/design/tutor-plans-backend.md; always on, like the loop).
# Service role (#115), as the loop router: plans and
# plan_sessions are service-only like the loop's tables, and every handler
# checks ownership in code (require_self; a plan is read by its owner's id).
app.include_router(learn_plans.router, prefix="/api/learn/plans", dependencies=_SVC)
app.include_router(quiz.router,       prefix="/api/quiz", dependencies=nav_feature_gate("/api/quiz"))
# docs/design/quiz-v2.md: the quiz a student takes at /quiz. No flag: it is
# the quiz. /api/quiz above stays mounted because the Tutor's in-chat quiz,
# its practice exam and the chat Practice pane still run on those endpoints.
# The longer prefix is matched first whatever the mount order.
app.include_router(
    quiz_v2.router,
    prefix="/api/quiz/v2",
    dependencies=nav_feature_gate("/api/quiz/v2"),
)
app.include_router(calendar.router,    prefix="/api/calendar", dependencies=nav_feature_gate("/api/calendar"))
# Social stays service role until step 2e: room_messages has no policies or
# grants yet, and invite-code join / owner transfer / room teardown /
# two-sided friendships are cross-user by design (plan §6.3: social last).
app.include_router(social.router,      prefix="/api/social", dependencies=nav_feature_gate("/api/social") + _SVC)
app.include_router(extract.router,     prefix="/api/extract")
# Auth: user-scoped except the endpoints routes/auth.py marks service itself
# (the OAuth callback's user upserts, POST /test-login — every Playwright
# journey signs in through it — /pending/* and /logout). GET /me, /local-seed
# (routes/auth_local_seed.py) and /realtime-token run as the student under `enforce`.
app.include_router(auth.router,        prefix="/api/auth")
# The developer's LOCAL sample data (404 on any other backend): user-scoped too.
app.include_router(auth_local_seed_router, prefix="/api/auth")
# sec2 M2: the BFF's single-use OAuth handoff exchange (server to server, no session).
app.include_router(auth_handoff_router, prefix="/api/auth", dependencies=_SVC)
# Admin passkeys (the admin step-up itself): outside /api/admin, each handler
# checks the admin role; admin_passkeys / admin_passkey_challenges are service-only.
app.include_router(auth_passkeys_router, prefix="/api/auth/passkeys", dependencies=_SVC)
app.include_router(documents.router,   prefix="/api/documents")
# #1087: a student's own uploaded original (documents.py is at its line cap).
app.include_router(document_originals_router, prefix="/api/documents")
app.include_router(flashcards.router,  prefix="/api/flashcards", dependencies=nav_feature_gate("/api/flashcards"))
app.include_router(study_guide.router, prefix="/api/study-guide", dependencies=nav_feature_gate("/api/study-guide"))
app.include_router(study_router,       prefix="/api/study", dependencies=nav_feature_gate("/api/study"))
app.include_router(feedback.router,    prefix="/api")
app.include_router(careers.router,     prefix="/api/careers", dependencies=_SVC)  # public; job_applications is service-only
app.include_router(promo_card.router,  prefix="/api/card", dependencies=_SVC)  # /card launch QR; promo_* are service-only
app.include_router(onboarding.router,  prefix="/api/onboarding")
app.include_router(profile_router,     prefix="/api/profile", dependencies=nav_feature_path_gate("/api/profile"))
# Mounted BEFORE admin_router so its specific /flags paths win over any
# generic admin_router route that could otherwise shadow them.
app.include_router(admin_flags_router, prefix="/api/admin/flags", dependencies=_ADMIN_SVC)
app.include_router(flags_router,       prefix="/api/flags")
# Admin account tools (seed by major / wipe / copy between environments).
# Mounted before the generic admin router so its /accounts paths win.
app.include_router(admin_accounts_router, prefix="/api/admin/accounts", dependencies=_ADMIN_SVC)
app.include_router(admin_account_sync_router, prefix="/api/admin/accounts", dependencies=_ADMIN_SVC)
app.include_router(admin_passkeys_router, prefix="/api/admin/passkeys", dependencies=_ADMIN_SVC)
# #119: per-user LLM budgets + the outage-drill state. Before admin_router.
app.include_router(admin_llm_router,   prefix="/api/admin/llm", dependencies=_ADMIN_SVC)
app.include_router(admin_promos_router, prefix="/api/admin/promos", dependencies=_ADMIN_SVC)  # promo_* are service-only
# The Sapling Journal's admin (articles incl. drafts, upsert, delete). Before admin_router.
app.include_router(admin_journal_router, prefix="/api/admin/journal", dependencies=_ADMIN_SVC)
app.include_router(admin_router,       prefix="/api/admin", dependencies=_ADMIN_SVC)
app.include_router(admin_analytics_router, prefix="/api/admin/analytics", dependencies=_ADMIN_SVC)
app.include_router(admin_documents_router, prefix="/api/admin/documents", dependencies=_ADMIN_SVC)
# Learning-loop check-item review queue (spec §13 A113): flagged/reported items.
app.include_router(admin_check_items_router, prefix="/api/admin/check-items", dependencies=_ADMIN_SVC)
app.include_router(admin_email_router, prefix="/api/admin/email", dependencies=_ADMIN_SVC)
app.include_router(newsletter_router,  prefix="/api/newsletter", dependencies=_SVC)  # public; newsletter_emails is service-only
app.include_router(journal_router,     prefix="/api/journal", dependencies=_SVC)  # public /news; journal_articles is service-only
# Public, no session: the unsubscribe page linked from every email (and the
# RFC 8058 one-click POST). Token-authenticated; see routes/email.py.
app.include_router(email_router,       prefix="/api/email", dependencies=_SVC)
app.include_router(gradebook.router,   prefix="/api/gradebook", dependencies=nav_feature_gate("/api/gradebook"))
app.include_router(gradescope.router,  prefix="/api/gradescope")
app.include_router(notes.router,       prefix="/api/notes", dependencies=nav_feature_gate("/api/notes"))
app.include_router(academics.router,   prefix="/api", tags=["academics"])
app.include_router(gamification.router, prefix="/api/gamification", dependencies=nav_feature_gate("/api/gamification"))
# Server-to-server (Canopy's hourly poll): bearer-token auth of its own, no user
# session, 404 unless CANOPY_METRICS_TOKEN is set. See routes/internal_metrics.py.
app.include_router(internal_metrics_router, prefix="/api/internal", dependencies=_SVC)
# Server-to-server account copy between staging and prod; own bearer token
# (ACCOUNT_SYNC_INBOUND_TOKEN, unset -> 404), never auth_guard.
app.include_router(internal_account_sync_router, prefix="/api/internal/account-sync", dependencies=_SVC)
# Sapling MCP (Trov #163/#164, services/mcp/). /api/mcp: the session routes (Settings' connection card, the OAuth
# authorization endpoint and the consent page's read/decision), user-scoped;
# the mcp_* tables are service-only and services/mcp/store.py runs as service.
app.include_router(mcp_router,         prefix="/api/mcp")
# The public OAuth server Claude calls (discovery, registration, token): no
# session; mcp_* are service-only.
app.include_router(mcp_oauth_router, prefix="", dependencies=_SVC)
# The MCP server itself: bearer MCP tokens only (never a session cookie), the
# tools run as the student (services/mcp/gate.py stamps the db subject).
app.router.routes.append(
    Route("/mcp", endpoint=McpEndpoint(), methods=["GET", "POST", "DELETE"], include_in_schema=False)
)


@app.get("/api/health")
def health():
    # model_mode surfaces the #391 seam state (real | function | cassette) so
    # E2E journeys (#387) can fail fast with a pointed message when the stack
    # was booted in real mode, instead of running agent stages against live
    # Gemini. (The RAG embed path sits below the seam — #439 — so "function"
    # here vouches for the agent stages, not every byte of egress.) Not a
    # secret: it names a mode, not a key.
    from agents._providers import _model_mode
    from config import build_commit
    from services.extraction_service import ocr_engine_status

    return {
        "status": "ok",
        "service": "sapling-backend",
        "model_mode": _model_mode(),
        # #704: the boot probe's verdict on the OCR engine — ok | absent |
        # degraded | skipped | unknown. "degraded" is the alertable one: the
        # stack is installed but unusable, so every upload silently drops to
        # tesseract. "absent" is normal in the api image. Read from the
        # snapshot the lifespan took; this route builds nothing.
        "ocr_engine": ocr_engine_status()["state"],
        # The deployed commit, so a promotion can verify the code it merged is
        # actually the code answering (#516). "unknown" off Railway.
        "commit": build_commit(),
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=PORT, reload=True)
