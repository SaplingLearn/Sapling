"""The PostHog seam: one gate, one queue, one worker (ADR 0028).

PostHog runs ALONGSIDE the in-house ``events`` / ``llm_usage`` tables
(``services/events_service.py``), not instead of them — admin analytics and
the Canopy metrics stay on ours. Everything PostHog-shaped in the backend goes
through this module, and every send goes through ONE path:

    request path (_submit)               worker thread (one, daemon)
    ──────────────────────               ───────────────────────────
    mirror_event / capture_ai_generation
    / capture_exception
      → drop if there is no client (the
        gate is decided ONCE, at boot),
        DNT/GPC, or error.4xx
      → resolve the ACTOR: the item's own
        user id, or — only when it is None —
        the request's session user; no
        actor, or a malformed id → DROP
      → build properties (route template,
        no foreign ids, event_category;
        an exception as a plain frame
        summary — no file I/O)
      → enqueue ─────────────────────────→ drain a BATCH (<= _BATCH_MAX);
        (bounded; drop-oldest)               product_analytics flag (bounded
                                             read, failures cached briefly);
                                             one consent read for the whole
                                             batch (warm_consent_cache), then
                                             consent_for(actor) per item (may
                                             block: it is this thread's job);
                                             build the $exception_list →
                                             capture, or drop

The request path does no consent work and no I/O, so no event-loop thread
ever waits on the database, and a cold consent cache DELAYS an event on the
worker instead of dropping it. A FAILED consent lookup (timeout, PostgREST
error) is different: it fails closed, caching DENIED for
``analytics_consent._FAILURE_TTL_S``, so that user's events in that window are
dropped, not delayed — privacy over completeness, deliberately.

Uses:

* **Events** — ``mirror_event``, called only from ``events_service.log_event``:
  same #117 names and payloads, same ``EVENTS_LOGGING_ENABLED`` kill switch,
  no second taxonomy. Routes never call PostHog directly.
* **LLM analytics** — ``capture_ai_generation``, called only from
  ``agents/usage.py::record_agent_usage`` (the chokepoint every agent run
  already reports through) and, for the topic checklist's receipt (a row its
  reconcile writes itself), ``events_service.note_written_llm_usage``: a
  ``$ai_generation`` with model, provider, tokens, cost and trace id — never
  ``$ai_input`` / ``$ai_output``.
* **Exceptions** — ``capture_exception`` from main.py's 500 handler. No
  local variables, and ``_scrub_event`` redacts exception messages before
  the SDK queues anything.
* **Account deletion** — ``delete_person`` (best-effort REST call, twice).

Privacy: **every PostHog event is attributed to a consenting student, or it
is not sent** — there are no personless events. ``distinct_id`` is always a
real ``users.id`` (``user_<google id>`` — opaque TEXT, not UUIDs) that
``analytics_consent.consent_for`` said ALLOWED for. Work with no actor (the
sweeper, DBOS workflows, the document pipeline outside a request) sends
nothing, so an opted-out student's out-of-request work can never leak as an
anonymous event. Nothing is sent for a student who opted out
(``user_settings.analytics_opt_out``), a soft-deleted account, an unknown id,
an unreadable answer, or a request carrying ``Sec-GPC: 1`` / ``DNT: 1``.

Gating (``disabled_reason``): unset token, pytest, ``APP_ENV=test``, or any
non-``real`` seam mode (the E2E and explore lanes, which also blank the
token) mean NO client is constructed at boot — decided once, in
``initialize_posthog``; with no client nothing is ever enqueued. The runtime
switch is the ``product_analytics`` feature flag (ADR 0029: per student,
editable from /admin without a deploy; ``SAPLING_FLAG_PRODUCT_ANALYTICS=off``
is its env kill switch), checked on the worker before every send. Local dev
with a token set does send.
"""

from __future__ import annotations

import logging
import os
import queue
import sys
import threading
import time
from datetime import datetime, timezone
from typing import Any, Callable, Mapping, NamedTuple

import config

logger = logging.getLogger("sapling.posthog")

_client: Any = None
_client_lock = threading.Lock()

_NO_TOKEN = "POSTHOG_PROJECT_TOKEN is unset"

#: Values of the deprecated POSTHOG_DISABLED that still mean "off".
_LEGACY_TRUTHY = frozenset({"1", "true", "yes", "on"})


# ── Gate ────────────────────────────────────────────────────────────────────


def _disabled_reason_for(
    env: Mapping[str, str], *, under_pytest: bool, model_mode: str, for_erasure: bool = False,
) -> str | None:
    """Pure form of the gate, so tests can exercise every branch without
    un-importing pytest. Returns why PostHog is off, or None when it may run.

    ``model_mode`` is the ALREADY-NORMALIZED seam mode
    (``agents._providers.model_mode()``) — never re-parsed here, so the
    PostHog gate and the LLM seam cannot disagree about which lane this is.

    ``for_erasure``: the gate for an account-deletion ``bulk_delete``. An
    unset token (and the product_analytics flag) stop CAPTURE, not erasure —
    a person sent before either changed still exists — so only the
    test/deterministic-lane reasons apply.

    Order matters only for the log line; any one reason is sufficient.
    """
    if under_pytest:
        return "running under pytest"
    if (env.get("APP_ENV") or "").strip().lower() == "test":
        return "APP_ENV=test"
    if model_mode != "real":
        return f"SAPLING_MODEL_MODE={model_mode} (deterministic lane)"
    if not for_erasure and not (env.get("POSTHOG_PROJECT_TOKEN") or "").strip():
        return _NO_TOKEN
    return None


def disabled_reason(*, for_erasure: bool = False) -> str | None:
    """Why PostHog is off in this process right now, or None if it is on."""
    # Lazy: this module is imported by events_service (imported nearly
    # everywhere), and _providers pulls in pydantic-ai.
    from agents._providers import model_mode

    return _disabled_reason_for(
        os.environ,
        under_pytest="pytest" in sys.modules,
        model_mode=model_mode(),
        for_erasure=for_erasure,
    )


# ── Event scrubbing (before_send) ───────────────────────────────────────────

_REDACTED = "[redacted]"


def _scrub_event(msg: dict) -> dict | None:
    """Last line of defence before the SDK queues an event.

    ``$exception``: keep the type, module, mechanism and code-location frames
    (what issue grouping keys on), but drop the exception message and any
    frame locals. ``capture_exception_code_variables`` is already False; the
    ``vars`` strip is belt-and-braces so a future SDK default flip, or a
    context that enables it, still cannot ship locals.

    A scrub that fails drops the event (returns None) rather than letting an
    unscrubbed one through.
    """
    try:
        props = msg.get("properties") or {}
        for exc in props.get("$exception_list") or []:
            if not isinstance(exc, dict):
                continue
            if exc.get("value"):
                exc["value"] = _REDACTED
            frames = (exc.get("stacktrace") or {}).get("frames") or []
            for frame in frames:
                if isinstance(frame, dict):
                    frame.pop("vars", None)
                    frame.pop("code_variables", None)
        props.pop("$exception_message", None)
        return msg
    except Exception:
        logger.debug("posthog before_send scrub failed; dropping event", exc_info=True)
        return None


# ── Lifecycle ───────────────────────────────────────────────────────────────


def initialize_posthog() -> bool:
    """Construct the client once for this process, if the gate allows.

    Called from main.py's lifespan. Idempotent. Returns whether PostHog is on
    — never the client itself: nothing outside this module sends directly.
    """
    global _client
    if (os.getenv("POSTHOG_DISABLED") or "").strip().lower() in _LEGACY_TRUTHY:
        # Deprecated, but a deployment that still sets it meant "off": honour
        # that (no client, no capture) rather than silently start sending.
        logger.warning(
            "POSTHOG_DISABLED is deprecated: PostHog stays off for this process, but "
            "use SAPLING_FLAG_PRODUCT_ANALYTICS=off (or the product_analytics flag in "
            "/admin, or an unset POSTHOG_PROJECT_TOKEN) instead",
        )
        return False
    reason = disabled_reason()
    if reason is not None:
        logger.info("PostHog disabled: %s", reason)
        return False
    with _client_lock:
        _set_stopped(False)  # a new lifespan accepts again (#771)
        if _client is not None:
            return True
        try:
            from posthog import Posthog

            _client = Posthog(
                project_api_key=config.posthog_project_token(),
                host=config.posthog_host(),
                # Explicit, not defaults: these are privacy properties.
                capture_exception_code_variables=False,
                # Exceptions are captured at ONE site (main.py's 500 handler)
                # with the user attached; autocapture would add a second,
                # anonymous path through the sys/threading excepthooks.
                enable_exception_autocapture=False,
                disable_geoip=True,
                privacy_mode=True,
                before_send=_scrub_event,
            )
            logger.info("PostHog enabled (host=%s)", config.posthog_host())
        except Exception:
            logger.warning("PostHog client init failed; analytics off", exc_info=True)
            _client = None
    return _client is not None


def shutdown_posthog() -> None:
    """Stop accepting, drain our queue, then flush and stop posthog's
    consumers (lifespan shutdown). Bounded; never raises.

    The order closes the gap #771 found: accepting stops FIRST (under the
    queue lock, so an item is either counted before the flush snapshots its
    target or refused), the flush then delivers every accepted item while the
    client is still live, and only then is the client dropped. The STOPPED
    state also keeps ``_ensure_worker`` from lazily resurrecting the worker
    after shutdown; ``initialize_posthog`` clears it."""
    global _client
    _set_stopped(True)
    if not flush_queue(timeout_seconds=5.0):
        logger.warning("PostHog shutdown: queue not drained in 5s; the rest is dropped")
    with _client_lock:
        client, _client = _client, None
    _stop_worker()
    if client is None:
        return
    try:
        client.shutdown()
    except Exception:
        logger.warning("PostHog shutdown failed", exc_info=True)


def set_client_for_tests(client: Any) -> None:
    """Install a fake client (or None), accepting again. Test-only."""
    global _client
    _set_stopped(False)
    _client = client


# ── The queue and its worker ────────────────────────────────────────────────


class _Item(NamedTuple):
    name: str                 # event name ("$exception" for exceptions)
    properties: dict          # plain data only — never an exception or frame
    actor: str                # the user it is FOR; consent is checked for them
    captured_at: float        # epoch seconds, so a delayed send keeps its time


_QUEUE_MAX_DEFAULT = 10_000


def _queue_max_from_env(env: Mapping[str, str] | None = None) -> int:
    """``POSTHOG_QUEUE_MAX``, defensively: a bad, empty or non-positive value
    falls back to the default with a warning. Never raises (it runs at
    import), and never returns <= 0 (``queue.Queue(0)`` is UNBOUNDED)."""
    raw = ((os.environ if env is None else env).get("POSTHOG_QUEUE_MAX") or "").strip()
    if not raw:
        return _QUEUE_MAX_DEFAULT
    try:
        value = int(raw)
    except ValueError:
        logger.warning(
            "POSTHOG_QUEUE_MAX=%r is not an integer; using %d", raw, _QUEUE_MAX_DEFAULT,
        )
        return _QUEUE_MAX_DEFAULT
    if value <= 0:
        logger.warning(
            "POSTHOG_QUEUE_MAX=%d would make the queue unbounded; using %d",
            value, _QUEUE_MAX_DEFAULT,
        )
        return _QUEUE_MAX_DEFAULT
    return value


_queue: "queue.Queue[_Item]" = queue.Queue(maxsize=_queue_max_from_env())
_queue_lock = threading.Lock()
_dropped = 0
# flush_queue's progress counters: items accepted vs items finished (sent,
# dropped by the worker, or evicted as oldest). A flush waits for the
# finished count to reach the accepted count AT CALL TIME, never for the
# queue to be empty — on a busy replica it never is.
_progress = threading.Condition()
_accepted_total = 0
_finished_total = 0
_worker: threading.Thread | None = None
_worker_lock = threading.Lock()
#: Set by shutdown_posthog, cleared by initialize_posthog: once stopped, no
#: item is accepted and no worker is (re)started. Read and written under
#: _queue_lock so it orders against every enqueue (#771).
_stopped = False
_refused_after_stop = 0
#: Put on the queue by shutdown to end the worker; never counted as an item.
_STOP = object()


def _set_stopped(value: bool) -> None:
    global _stopped
    with _queue_lock:
        _stopped = value


def _stop_worker() -> None:
    """End the worker thread (after the drain): it exits on the sentinel."""
    global _worker
    with _worker_lock:
        worker, _worker = _worker, None
    if worker is None or not worker.is_alive():
        return
    try:
        _queue.put_nowait(_STOP)  # type: ignore[arg-type]
    except queue.Full:  # undrained items remain; the daemon dies with the process
        return
    worker.join(timeout=1.0)


def _enqueue(item: _Item) -> None:
    """Non-blocking put; when full, drop the OLDEST item (the newest events
    are the ones anyone is looking at). Warns once, then every 1000th."""
    global _dropped, _accepted_total, _refused_after_stop
    _ensure_worker()
    with _queue_lock:
        if _stopped:  # shut down: refused, visibly — never queued to nothing
            _refused_after_stop += 1
            if _refused_after_stop == 1 or _refused_after_stop % 1000 == 0:
                logger.warning(
                    "PostHog item submitted after shutdown; refused %d so far",
                    _refused_after_stop,
                )
            return
        while True:
            try:
                _queue.put_nowait(item)
                with _progress:
                    _accepted_total += 1
                return
            except queue.Full:
                try:
                    _queue.get_nowait()
                    _mark_finished()
                except queue.Empty:  # pragma: no cover - drained meanwhile
                    continue
                _dropped += 1
                if _dropped == 1 or _dropped % 1000 == 0:
                    logger.warning(
                        "PostHog queue full (max=%d); dropped %d oldest item(s) so far",
                        _queue.maxsize, _dropped,
                    )


def _ensure_worker() -> None:
    global _worker
    if _worker is not None and _worker.is_alive():
        return
    with _worker_lock:
        if _stopped:  # never resurrected after shutdown (#771)
            return
        if _worker is not None and _worker.is_alive():
            return
        _worker = threading.Thread(target=_work, name="posthog-send", daemon=True)
        _worker.start()


#: Items one worker turn drains before it resolves consent for all of them in
#: one read (#685). Bounded: a turn still finishes promptly, so `flush_queue`'s
#: progress counters keep moving and shutdown stays inside its timeout.
_BATCH_MAX = 50


def _drain_batch(first: _Item) -> tuple[list[_Item], bool]:
    """``first`` plus whatever is already queued behind it, up to
    ``_BATCH_MAX``, and whether the stop sentinel was reached (it is consumed
    here, exactly once, like ``_work``'s own read of it)."""
    batch = [first]
    while len(batch) < _BATCH_MAX:
        try:
            nxt = _queue.get_nowait()
        except queue.Empty:
            break
        if nxt is _STOP:
            _queue.task_done()  # the sentinel is not an item: no finished count
            return batch, True
        batch.append(nxt)  # type: ignore[arg-type]
    return batch, False


def _work() -> None:
    while True:
        item = _queue.get()
        if item is _STOP:
            _queue.task_done()
            return
        batch, stopping = _drain_batch(item)
        _prime_consent(batch)
        for queued in batch:
            try:
                _deliver(queued)
            except Exception:  # pragma: no cover - _deliver guards itself
                logger.debug("PostHog worker slipped; item dropped", exc_info=True)
            finally:
                _mark_finished()
        if stopping:
            return


def _prime_consent(batch: list[_Item]) -> None:
    """Resolve the batch's consent in ONE read before delivering any of it
    (#685), so a batch of N students costs one round trip instead of N
    serialized 3 s-bounded ones.

    Only the actors whose ``product_analytics`` flag is on are asked about —
    the others are dropped by ``_deliver`` anyway, and their consent is nobody's
    business. ``_deliver`` still asks ``consent_for`` per item and still drops
    an unknown, unreadable or opted-out student; it now answers from the cache
    this filled. Consent is still read HERE, on the worker. Never raises.
    """
    if _client is None:
        return  # nothing will be delivered: do no reads at all
    if len(batch) < 2:
        return  # one actor: consent_for's own read is the same one round trip
    try:
        from services.analytics_consent import warm_consent_cache

        warm_consent_cache({
            item.actor for item in batch if _product_analytics_on(item.actor)
        })
    except Exception:  # noqa: BLE001 — the worker must survive; per-item reads follow
        logger.debug("PostHog consent warm failed; per-item reads follow", exc_info=True)


def _mark_finished() -> None:
    global _finished_total
    _queue.task_done()
    with _progress:
        _finished_total += 1
        _progress.notify_all()


_SKIP = object()


def _distinct_id_for(actor: str) -> Any:
    """The distinct_id to send under, or ``_SKIP``. Runs on the worker; may
    block on the consent read. Fails closed."""
    from services.analytics_consent import Consent, consent_for

    return actor if consent_for(actor) is Consent.ALLOWED else _SKIP


def _product_analytics_on(actor: str) -> bool:
    """The ``product_analytics`` flag for ``actor`` (#620/ADR 0029), on the
    worker. A warm flag cache answers with no I/O; a cold one does one read
    bounded by feature_flags.STORE_TIMEOUT_S, and an unreadable store is
    remembered there for STORE_UNREADABLE_TTL_S — so an outage costs one
    bounded wait per window, never a hung read per queued item (and flush()
    before an erasure stays bounded). Anything but "on" — including ONE
    student's invalid stored variant (fail_closed) — skips that item only.
    Never raises."""
    try:
        from services.feature_flags import explain

        return explain("product_analytics", actor).variant == "on"
    except Exception:  # explain fails closed itself; belt and braces
        logger.debug("product_analytics flag read failed; not sending", exc_info=True)
        return False


def _environment() -> str:
    """The deployment label every event carries: ``APP_ENV`` (staging,
    production, local), read at send time so tests can patch it."""
    return config.APP_ENV or "production"


def _deliver(item: _Item) -> None:
    client = _client
    if client is None:
        return
    try:
        # #620/ADR 0029: the admin switch, per student — the runtime kill
        # switch. Bounded and fail-closed; on the worker, never the request
        # path. Erasure (delete_person) is deliberately not gated.
        if not _product_analytics_on(item.actor):
            return
        distinct_id = _distinct_id_for(item.actor)
        if distinct_id is _SKIP:
            return
        # Staging and production share one PostHog project (the plan allows
        # one), so every event says which deployment sent it.
        properties = {**item.properties, "environment": _environment()}
        if _EXCEPTION_SUMMARY in properties:
            # Built here, off the request path: the SDK shape with source
            # context from linecache (file I/O), then scrubbed.
            properties["$exception_list"] = _exception_list(properties.pop(_EXCEPTION_SUMMARY))
        # One call for every kind; the client's before_send (_scrub_event)
        # still runs on it.
        client.capture(
            item.name,
            distinct_id=distinct_id,
            properties=properties,
            timestamp=datetime.fromtimestamp(item.captured_at, tz=timezone.utc),
        )
    except Exception:
        logger.debug("PostHog send failed for %s; dropped", item.name, exc_info=True)


def flush_queue(timeout_seconds: float = 10.0) -> bool:
    """Block until every item enqueued BEFORE this call has been delivered or
    dropped, or the timeout passes. Returns whether they all finished.

    Items enqueued after the call are not waited for: on a busy replica the
    queue is never empty, and waiting for that would make every account
    deletion (and shutdown) burn its whole timeout."""
    deadline = time.monotonic() + timeout_seconds
    with _progress:
        target = _accepted_total
        while _finished_total < target:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return False
            _progress.wait(remaining)
    return True


# ── Actor + properties (request path: no I/O) ───────────────────────────────


def _actor(user_id: str | None) -> str | None:
    """The user this item is FOR, or None to DROP it.

    * a real id → that id;
    * ``None`` (the caller named nobody) → the request's authenticated user
      (``request.state.user_id``, visible in handlers, threadpool Depends and
      BackgroundTasks), if there is one;
    * anything else — a placeholder (``anonymous``/``backfill``) or a
      malformed id — → None. A caller that names SOMEONE is never silently
      re-attributed to whoever happens to be signed in.
    """
    from services.analytics_consent import is_placeholder
    from services.request_context import current_session_user

    if user_id is None:
        user_id = current_session_user()
        if user_id is None:
            return None
    return None if is_placeholder(user_id) else str(user_id).strip()


def _accepting() -> bool:
    """Cheap pre-check before any work: a client exists. The gate was
    decided once, when ``initialize_posthog`` built (or declined to build)
    it; the per-student runtime switch is the worker's flag check. False
    once shut down (#771)."""
    return _client is not None and not _stopped


def _submit(
    name: str,
    properties: Callable[[], dict],
    user_id: str | None,
    *,
    privacy_signal: bool = False,
) -> None:
    """The one request-path entry: gate, privacy signal, actor, enqueue.

    ``properties`` is a zero-argument builder, called only once the item is
    going to be queued (building an exception list is not free). No I/O, no
    consent read: consent is the worker's job. Never raises.
    """
    try:
        if not _accepting():
            return
        from services.request_context import request_has_privacy_signal

        if privacy_signal or request_has_privacy_signal():
            return
        actor = _actor(user_id)
        if actor is None:
            return  # no consenting student to attribute it to: not sent
        _enqueue(_Item(
            name=name, properties=properties(), actor=actor, captured_at=time.time(),
        ))
    except Exception:
        logger.debug("PostHog submit failed for %s; dropped", name, exc_info=True)


#: Events that stay in our own table only. error.4xx is every 401 from an
#: expired cookie, every 404 probe and every 422: high volume, no product
#: signal, and a raw path per row. flag.changed (#620) is an admin audit
#: event whose `field` names the rule's target — `user:<another student's
#: id>` — in a value no key-based id filter can see. The account.* events are
#: admin account-tools audit rows: no product signal, and the internal
#: export/import rows are attributed to the TARGET student, who did nothing.
#: safety.crisis_support_shown (docs/safety/crisis-support.md) says that a
#: named student wrote something that read as suicidal ideation, self-harm or
#: acute danger: mental-health information about an identifiable person
#: (special-category health data under GDPR Art. 9). It is not product
#: analytics, so it never leaves our own `events` table, where only admins
#: can count it; a third-party analytics processor, its person profiles and
#: everyone with PostHog access would otherwise hold it, consent or not.
#: room.join_failed (security review P1-03) is a brute-force signal for admins,
#: not product analytics.
_NOT_MIRRORED: frozenset[str] = frozenset({
    "error.4xx", "flag.changed",
    "account.seed", "account.wipe", "account.copy_push", "account.copy_pull",
    "account.export", "account.import",
    "safety.crisis_support_shown",
    "room.join_failed",
})

#: Payload keys that carry a request path. Whatever the emitter put there (a
#: raw path like auth.permission_denied's `/api/profile/<another user's id>`,
#: or error.5xx's already-templated route), PostHog gets the MATCHED ROUTE
#: TEMPLATE of the current request (`/api/profile/{user_id}`) or
#: "<unmatched>" — bounded cardinality, and no ids in a path segment.
_PATH_KEYS: frozenset[str] = frozenset({"path", "route"})

#: Payload keys naming a user other than the event's own `distinct_id`. None
#: of today's #117 payloads carry one (audited: the admin role/achievement
#: `user_id`s go to admin_audit_log, not log_event); dropped here so a future
#: payload that adds one cannot leak a second person into PostHog.
_USER_ID_KEYS: frozenset[str] = frozenset({
    "user_id", "target_user_id", "actor_id", "friend_id", "peer_user_id", "owner_id",
})


def _mirrored_properties(
    payload: dict | None, *, category: str, request_id: str | None,
) -> dict[str, Any]:
    from services.request_context import current_route_template

    properties: dict[str, Any] = {
        k: v for k, v in (payload or {}).items() if k not in _USER_ID_KEYS
    }
    if _PATH_KEYS & properties.keys():
        template = current_route_template() or "<unmatched>"
        for key in _PATH_KEYS & properties.keys():
            properties[key] = template
    # The #117 category rides under its own key: several payloads carry a
    # `category` of their own (document.processed's document category,
    # rag.relevance_scored's chunk category) that must survive intact.
    properties["event_category"] = category
    if request_id:
        properties["request_id"] = request_id
    return properties


# ── Uses ────────────────────────────────────────────────────────────────────


def mirror_event(
    event_type: str,
    *,
    category: str,
    user_id: str | None,
    request_id: str | None,
    payload: dict | None,
) -> None:
    """Queue one #117 event for PostHog. Never raises, never blocks, no I/O.

    Called only from ``events_service.log_event``, after its kill-switch
    check. ``content_fp`` is never forwarded (a hash of student text).
    ``_NOT_MIRRORED`` events (``error.4xx``, ``flag.changed``, the account
    audit rows, ``safety.crisis_support_shown``) are not mirrored; ``path``/``route`` become the route
    template; the #117 category is sent as ``event_category``. Consent is
    decided on the worker, at send time.
    """
    if event_type in _NOT_MIRRORED:
        return
    _submit(
        event_type,
        lambda: _mirrored_properties(payload, category=category, request_id=request_id),
        user_id,
    )


def capture_ai_generation(
    *,
    user_id: str | None,
    model: str,
    provider: str | None,
    input_tokens: int,
    output_tokens: int,
    cost_usd: float | None,
    request_id: str | None,
    feature: str,
    task: str | None,
) -> None:
    """Queue a privacy-mode ``$ai_generation`` for PostHog LLM analytics.

    Called only from ``events_service.log_llm_usage`` (which every agent run
    reaches through ``agents/usage.py::record_agent_usage``) and, for a row its
    writer committed itself (the topic checklist's receipt), from
    ``events_service.note_written_llm_usage``, with the same values as the
    ``llm_usage`` row. Carries ONLY model, provider (as
    recorded; derived from the model name only when missing), token counts,
    cost, the request id as trace id, and the feature/task name — never
    ``$ai_input`` / ``$ai_output`` or any other content. Same queue and
    consent path as events. Never raises.
    """
    def build() -> dict[str, Any]:
        properties: dict[str, Any] = {
            "$ai_model": model,
            "$ai_provider": (provider or "").strip() or _provider_of(model),
            "$ai_input_tokens": int(input_tokens),
            "$ai_output_tokens": int(output_tokens),
            "$ai_span_name": task or feature,
            "feature": feature,
        }
        if task:
            properties["task"] = task
        if cost_usd is not None:
            properties["$ai_total_cost_usd"] = float(cost_usd)
        if request_id:
            properties["$ai_trace_id"] = request_id
        return properties

    _submit("$ai_generation", build, user_id)


def _provider_of(model: str) -> str:
    """``provider:model`` → provider; a bare id → the ``llm_usage.provider``
    label (``llm_pricing.usage_provider``: claude-* → anthropic, gemini-* →
    gemini, jev-* → typesafe), so PostHog and the in-house rollups agree."""
    name = (model or "").strip().lower()
    if ":" in name:
        return name.split(":", 1)[0]
    from services.llm_pricing import usage_provider

    return usage_provider(name)


def capture_exception(
    exc: BaseException,
    *,
    user_id: str | None,
    request_id: str | None,
    privacy_signal: bool = False,
) -> None:
    """Queue an unhandled exception for PostHog error tracking. Never raises.

    Same consent path as events. ``privacy_signal`` (the request sent
    DNT/GPC) is passed explicitly because the 500 handler runs outside
    RequestIDMiddleware, after the per-request contextvar has been reset.

    Called from the async 500 handler, so the request path does no file I/O:
    it takes a plain SUMMARY — each chained exception's type and module and
    its frames' file/line/function/module, read straight off the traceback
    (no linecache, no message, no locals). The worker builds the SDK-shaped
    ``$exception_list`` from it (source context via linecache) and scrubs it.
    The queue never holds the exception, its traceback or its frames — those
    keep every local of every frame alive (decrypted notes, messages,
    documents) for as long as the item waits.
    """
    def build() -> dict[str, Any]:
        properties: dict[str, Any] = {_EXCEPTION_SUMMARY: _exception_summary(exc)}
        if request_id:
            properties["request_id"] = request_id
        return properties

    _submit("$exception", build, user_id, privacy_signal=privacy_signal)


#: Item property carrying an exception summary until the worker turns it into
#: ``$exception_list``. Never sent.
_EXCEPTION_SUMMARY = "_exception_summary"
#: Bounds on the summary, so a pathological chain or recursion depth cannot
#: make the request path (or the queue) do unbounded work.
_MAX_CHAIN = 10
_MAX_FRAMES = 200
#: This backend's directory: frames under it are the app's own (in_app).
_PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
#: Lines of source context either side of a frame's line (the SDK's default).
_CONTEXT_LINES = 5


def _exception_summary(exc: BaseException) -> list[dict]:
    """Plain, cheap data from a live exception: per exception in the chain
    (outermost first, then its ``__cause__`` / ``__context__``), the type
    name, its module, and every frame's file, line, function and module —
    read from the frame objects themselves. No linecache, no message, no
    locals: safe to call on the event loop and to queue."""
    out: list[dict] = []
    seen: set[int] = set()
    cur: BaseException | None = exc
    while cur is not None and id(cur) not in seen and len(out) < _MAX_CHAIN:
        seen.add(id(cur))
        etype = type(cur)
        # The INNERMOST frames are kept on truncation: the raise site (and
        # what led into it) is what grouping and debugging need. Count first,
        # skip the outer excess, and build dicts only for the kept tail.
        depth = 0
        tb = cur.__traceback__
        while tb is not None:
            depth += 1
            tb = tb.tb_next
        tb = cur.__traceback__
        for _ in range(max(0, depth - _MAX_FRAMES)):
            tb = tb.tb_next
        frames = []
        while tb is not None:
            code = tb.tb_frame.f_code
            frames.append({
                "path": code.co_filename,
                "lineno": tb.tb_lineno,
                "function": code.co_name,
                "module": tb.tb_frame.f_globals.get("__name__"),
            })
            tb = tb.tb_next
        module = etype.__module__
        out.append({
            "type": etype.__name__,
            "module": None if module == "builtins" else module,
            "frames": frames,
        })
        if cur.__cause__ is not None:
            cur = cur.__cause__
        elif cur.__context__ is not None and not cur.__suppress_context__:
            cur = cur.__context__
        else:
            cur = None
    return out


def _relative_filename(module: str | None, path: str) -> str:
    """The frame's file relative to its own package — ``services/foo.py``,
    ``fastapi/routing.py`` — derived from the DOTTED MODULE NAME alone
    (``a/b/c.py``, or ``a/b/__init__.py`` for a package) and accepted only if
    the real path ends with it. Anything else is the bare file name, so no
    directory that is not the module's own package path (a server prefix, a
    vendored copy's parents) can ever be sent."""
    base = os.path.basename(path)
    parts = [p for p in (module or "").split(".") if p]
    if not parts:
        return base
    candidate = "/".join(
        [*parts, base] if base == "__init__.py" else [*parts[:-1], base])
    # Both sides compared in POSIX form, and the result emitted that way too.
    # `co_filename` carries the separator of whatever host raised the error,
    # but this string is the frame identity PostHog groups issues on and the
    # one `in_app` is read from — it must not change shape with the OS. The
    # suffix check is unchanged in substance: the real path must still end
    # with the module's own package path, or only the bare name is sent.
    posix = path.replace("\\", "/")
    return candidate if posix.endswith("/" + candidate) else base


def _exception_list(summary: list[dict]) -> list[dict]:
    """The SDK's ``$exception_list`` shape (what issue grouping keys on) from
    a summary, on the worker: source context from linecache, in-app marking,
    then the same scrub as before_send (message redacted, no locals)."""
    import linecache

    from posthog.exception_utils import handle_in_app

    values: list[dict] = []
    for i, exc in enumerate(summary):
        frames = []
        for f in exc["frames"]:
            path, lineno = f["path"], f["lineno"]
            lines = linecache.getlines(path)
            idx = lineno - 1
            frames.append({
                "platform": "python",
                # The REAL path for now: in_app is decided from it below.
                "filename": path,
                "abs_path": os.path.abspath(path),
                "function": f["function"],
                "module": f["module"],
                "lineno": lineno,
                "pre_context": [ln.rstrip("\n") for ln in lines[max(0, idx - _CONTEXT_LINES):idx]],
                "context_line": lines[idx].rstrip("\n") if 0 <= idx < len(lines) else None,
                "post_context": [ln.rstrip("\n") for ln in lines[idx + 1:idx + 1 + _CONTEXT_LINES]],
            })
        # The only caller is the 500 handler: the exception escaped every
        # route, so it is UNHANDLED. Chain links (outermost first) carry the
        # SDK's exception_id/parent_id so a `raise X from Y` groups as one.
        mechanism: dict[str, Any] = {"type": "generic" if i == 0 else "chained",
                                     "handled": False, "exception_id": i}
        if i > 0:
            mechanism["parent_id"] = i - 1
        values.append({
            "mechanism": mechanism,
            "module": exc["module"],
            "type": exc["type"],
            "value": _REDACTED,
            "stacktrace": {"frames": frames, "type": "raw"},
        })
    # in_app from the real path (site-packages / dist-packages -> False, this
    # project -> True), THEN swap in the module-relative name: never the
    # server's absolute path on the wire.
    values = handle_in_app(
        {"exception": {"values": values}}, project_root=_PROJECT_ROOT,
    )["exception"]["values"]
    for exc in values:
        for frame in exc["stacktrace"]["frames"]:
            frame["in_app"] = bool(frame.get("in_app"))
            rel = _relative_filename(frame.get("module"), frame["filename"])
            frame["filename"] = frame["abs_path"] = rel
    scrubbed = _scrub_event({"properties": {"$exception_list": values}})
    if scrubbed is None:
        raise ValueError("exception scrub failed")  # the worker drops the item
    return scrubbed["properties"]["$exception_list"]


def flush(timeout_seconds: float = 10.0) -> None:
    """Deliver everything queued so far — ours first, then the SDK's
    (bounded). Never raises."""
    flush_queue(timeout_seconds=timeout_seconds)
    client = _client
    if client is None:
        return
    try:
        client.flush(timeout_seconds=timeout_seconds)
    except Exception:
        logger.warning("PostHog flush failed", exc_info=True)


# ── Account deletion ────────────────────────────────────────────────────────

_PERSON_DELETE_TIMEOUT_S = 10.0

#: The second delete waits out every other process's cached "allowed"
#: (analytics_consent._TTL_S) plus a margin for their queues to deliver.
_SECOND_DELETE_MARGIN_S = 30.0


def _second_delete_delay_s() -> float:
    from services.analytics_consent import _TTL_S

    return _TTL_S + _SECOND_DELETE_MARGIN_S


def delete_person(user_id: str) -> None:
    """Best-effort: delete this user's PostHog person and their events —
    now, and once more after every process has stopped sending for them.

    Runs as a post-response BackgroundTask from account deletion, so it never
    adds latency and can never fail the deletion — every path returns None and
    logs. Needs the private REST API (a personal API key with ``person:write``
    plus the project id); without them it WARNs and skips, which leaves a
    manual deletion to do in the PostHog UI.

    Each pass drains OUR queue, then posthog's, then issues ``bulk_delete``,
    so nothing this process captured before the pass arrives after it. Why
    twice: THIS process refuses the user from the moment the route clears
    its cached consent, but another replica may hold a cached "allowed" for
    up to the consent TTL; anything it sends after the first ``bulk_delete``
    would re-create the person. The second pass runs after TTL + margin (a
    daemon timer: lost if this process exits first — logged, and in the ADR).

    Not airtight on its own: PostHog-side ingestion lag, or the SDK's retry
    backoff during an outage, can outlast the second pass, so an event handed
    to the SDK just before the deletion can still re-create an
    (ids/counts-only) person afterwards. The daily reconciliation closes that
    (#685): ``services/account_purge_sweeper.py::reconcile_posthog_erasures``
    re-issues ``bulk_delete`` (through :func:`reconcile_erasures`) for every
    account soft-deleted in the last few days, so a person that came back is
    deleted again instead of surviving the erasure silently.

    Runs whenever the personal key, project id and API host are configured —
    even with no project token or the product_analytics flag off, because
    those stop capture, not erasure. Only pytest / ``APP_ENV=test`` / a non-real seam
    mode block it (logged at WARNING). Unconfigured: WARN where PostHog was
    ever configured (it is a privacy to-do there), silent where it never was.
    """
    if _delete_pass(user_id, label="first"):
        _schedule_second_pass(user_id)


def _schedule_second_pass(user_id: str) -> None:
    try:
        delay = _second_delete_delay_s()
        timer = threading.Timer(delay, _delete_pass, args=(user_id,), kwargs={"label": "second"})
        timer.daemon = True
        timer.start()
        logger.info(
            "PostHog second person delete for %s scheduled in %.0fs (best-effort; "
            "lost if this process stops first)", user_id, delay,
        )
    except Exception as exc:  # pragma: no cover - thread start failure
        logger.warning(
            "PostHog second person delete for %s not scheduled: %s",
            user_id, type(exc).__name__,
        )


def _log_unconfigured_delete(user_id: str, *, key: str, project_id: str) -> None:
    """WARN only where PostHog was ever configured (a project token or a
    personal key is set): there, a skipped delete is a privacy to-do. A
    deployment that never configured PostHog has no person to delete, and
    says nothing."""
    if not (config.posthog_project_token() or key):
        logger.debug("PostHog person delete for %s: PostHog not configured", user_id)
        return
    if not key or not project_id:
        why = "POSTHOG_PERSONAL_API_KEY and POSTHOG_PROJECT_ID must both be set"
    else:
        # Never guess where the personal key goes (config.posthog_api_host).
        why = (
            "POSTHOG_HOST is not a PostHog-cloud ingestion host, so "
            "POSTHOG_API_HOST must be set explicitly"
        )
    logger.warning(
        "PostHog person delete skipped for %s: %s — delete the person manually in PostHog",
        user_id, why,
    )


def _erasure_target(log_id: str) -> tuple[str, str, str] | None:
    """The personal key, project id and API host erasure needs, or None (with
    the reason logged) when erasure cannot run in this process.

    Erasure is not capture: an unset token or an off flag stops sending, not
    deleting (a person sent before either changed still exists). Only the test
    / deterministic-lane reasons block it."""
    reason = disabled_reason(for_erasure=True)
    if reason is not None:
        logger.warning("PostHog person delete skipped for %s: %s", log_id, reason)
        return None
    key = config.posthog_personal_api_key()
    project_id = config.posthog_project_id()
    api_host = config.posthog_api_host() if key and project_id else None
    if not (key and project_id and api_host):
        _log_unconfigured_delete(log_id, key=key, project_id=project_id)
        return None
    return key, project_id, api_host


def _bulk_delete(
    distinct_ids: list[str], *, key: str, project_id: str, api_host: str, label: str,
) -> None:
    """One ``bulk_delete`` for one or many distinct ids. Logs the outcome;
    raises only what httpx raises (every caller guards itself)."""
    # The one sanctioned direct httpx call outside db/ (CLAUDE.md): a
    # third-party REST API, not Supabase — like the OAuth exchange.
    import httpx

    url = f"{api_host}/api/projects/{project_id}/persons/bulk_delete/"
    resp = httpx.post(
        url,
        headers={"Authorization": f"Bearer {key}"},
        json={"distinct_ids": distinct_ids, "delete_events": True},
        timeout=_PERSON_DELETE_TIMEOUT_S,
    )
    # Ids only in the log line — never the body, never any property.
    who = distinct_ids[0] if len(distinct_ids) == 1 else f"{len(distinct_ids)} id(s)"
    if resp.status_code < 300:
        logger.info("PostHog person delete (%s pass) queued for %s", label, who)
    elif resp.status_code == 400:
        # With delete_events=True PostHog 400s a distinct id that matches no
        # person — a user who never produced an event (or, on a later pass,
        # the normal case: nothing re-created it).
        logger.warning(
            "PostHog person delete (%s pass) for %s returned 400 (usually: "
            "no person for this id)", label, who,
        )
    else:
        # Status only — never the body.
        logger.warning(
            "PostHog person delete (%s pass) for %s failed: HTTP %s",
            label, who, resp.status_code,
        )


def _delete_pass(user_id: str, *, label: str) -> bool:
    """One drain + ``bulk_delete``. Returns whether the request was ISSUED
    (False = skipped as unconfigured/gated, so no second pass is scheduled).
    Never raises."""
    try:
        target = _erasure_target(user_id)
        if target is None:
            return False
        key, project_id, api_host = target

        # Our queue, then the SDK's — both bounded.
        flush(timeout_seconds=_PERSON_DELETE_TIMEOUT_S)

        _bulk_delete(
            [str(user_id)],
            key=key, project_id=project_id, api_host=api_host, label=label,
        )
        return True
    except Exception as exc:
        logger.warning(
            "PostHog person delete (%s pass) for %s failed: %s",
            label, user_id, type(exc).__name__,
        )
        return True


#: Distinct ids one reconciliation request carries. PostHog's ``bulk_delete``
#: takes a list; a small batch keeps each request quick and makes a failure
#: cost one batch, not the pass.
RECONCILE_BATCH_SIZE = 100


def reconcile_erasures(user_ids: list[str]) -> int:
    """Re-issue ``bulk_delete`` for students whose account is already erased
    (#685), in batches of :data:`RECONCILE_BATCH_SIZE`.

    Returns how many ids were sent (0 when erasure cannot run here). The
    account-deletion passes in :func:`delete_person` are best-effort twice:
    PostHog-side ingestion lag, or the SDK's retry backoff during a ``/batch``
    outage, can outlast both, so an event handed to the SDK just before the
    deletion can re-create the person afterwards. This is the pass that
    notices: ``services/account_purge_sweeper.py`` lists the soft-deleted
    accounts of the last few days once a day and hands them here, so a person
    that came back is deleted again.

    Idempotent: deleting a person that is already gone answers 400 ("no person
    for this id"), which is the normal case and not an error. Not gated by the
    ``product_analytics`` flag or the project token — erasure never is — only
    by the personal key, project id and API host. Our queue and the SDK's are
    drained once before the first request, so nothing this process captured
    before the pass arrives after it. Never raises.
    """
    ids = list(dict.fromkeys(str(uid).strip() for uid in user_ids if str(uid).strip()))
    if not ids:
        return 0
    target = _erasure_target(f"{len(ids)} already-deleted account(s)")
    if target is None:
        return 0
    key, project_id, api_host = target
    flush(timeout_seconds=_PERSON_DELETE_TIMEOUT_S)
    sent = 0
    for start in range(0, len(ids), RECONCILE_BATCH_SIZE):
        batch = ids[start:start + RECONCILE_BATCH_SIZE]
        try:
            _bulk_delete(
                batch, key=key, project_id=project_id, api_host=api_host,
                label="reconcile",
            )
            sent += len(batch)
        except Exception as exc:  # noqa: BLE001 — one batch's failure, retried next pass
            logger.warning(
                "PostHog erasure reconciliation failed for a batch of %d (%s); "
                "retried on the next pass", len(batch), type(exc).__name__,
            )
    return sent
