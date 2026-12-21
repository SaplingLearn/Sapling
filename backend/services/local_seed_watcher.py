"""Copies the rich sample dataset onto local Google accounts (#715).

On a developer's own stack, a fresh Google sign-in lands on an empty account.
`python -m db.seed_local_rich --owner-user-id` fills it, but only if someone
remembers to run it between signing in and looking around. This loop runs that
same seed (`seed_local_rich.seed_owner`) for them, one account at a time in a
worker thread, for every account that is:

- a real Google sign-in: `users.id` is `user_<google id>` (fixture accounts are
  rich-*/seed-*/it-* and are never touched) and `google_id` is set (an
  ensure_user_exists stub is not a sign-in yet);
- live: `deleted_at` is null;
- not yet onboarded: `onboarding_completed` is false.

The seed completes onboarding as its LAST write, so that one column is the
whole "already seeded" story: a finished seed is never redone (a sample course
the developer dropped stays dropped across restarts), an account whose seed
stopped midway is still a candidate and is finished on a later pass (the seed
is idempotent), and an account that was already onboarded — a developer's own
account with their own data — is left alone; the CLI is its way in.

That first seed is two datasets: the rich copy, then the study dataset
(`db/seed_local_study.py`: a term of study guides, quizzes, flashcards,
documents and exams dated around today). `seed_owner` writes the second one
only on an account that is not onboarded yet, so "never redone" covers it too:
its rows are never re-dated or reset under a developer. If it fails, the
account is still completed, with the rich copy alone and one warning in the log.

LOCAL ONLY. It starts only when `seed_helpers.is_local_backend()` holds (APP_ENV
local|test AND a loopback SUPABASE_URL) — the exact check the seed CLI's guard
uses — so staging and production never run it, and GET /api/auth/local-seed
404s there.

The loop idles on a slow poll (LOCAL_SEED_WATCH_INTERVAL_SECONDS, default
30s): sign-in is picked up at once regardless, because every `pending` answer
from the status route — the post-sign-in routing asks, then the hold screen
polls every 2s — `nudge()`s the sleeping loop awake.

A failing account is recorded (the status route reports it) and retried on an
exponential backoff; it never stops the others or the loop.

Every run, the watcher's first seed and a developer's reseed alike
(docs/design/seed-unification.md §4), goes through one path here: claim the
account in this process, take ``services/account_ops_lock.account_op`` (the
lock the admin Seed / Wipe take, so neither can interleave with it), report
the seed stage it is on, and record the SeedResult or the failure. The status
route reads that state. A reseed (``POST /api/auth/local-seed``,
``start_reseed``) runs on its own worker thread; the watcher's scan lock
keeps every run in this process one at a time.
"""
from __future__ import annotations

import asyncio
import contextlib
import logging
import math
import os
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone

from db.connection import table
from db.seed_helpers import is_local_backend
from services.account_ops_lock import AccountBusy, account_op, is_busy
from services.account_seed.sources import LOCAL_DEMO_KEY
from services.account_seed.stages import StageReporter

logger = logging.getLogger(__name__)

DEFAULT_WATCH_INTERVAL_SECONDS = 30.0


def _interval_from_env() -> float:
    """LOCAL_SEED_WATCH_INTERVAL_SECONDS, or the default (with a warning) when it
    is not a positive finite number. Never raises: main.py imports this module
    in every environment, so a typo must not stop a backend from booting."""
    raw = (os.getenv("LOCAL_SEED_WATCH_INTERVAL_SECONDS") or "").strip()
    if not raw:
        return DEFAULT_WATCH_INTERVAL_SECONDS
    try:
        value = float(raw)
    except ValueError:
        value = math.nan
    if not math.isfinite(value) or value <= 0:
        logger.warning(
            "[local-seed] ignoring LOCAL_SEED_WATCH_INTERVAL_SECONDS=%r (not a positive "
            "number of seconds); using %ss", raw, DEFAULT_WATCH_INTERVAL_SECONDS,
        )
        return DEFAULT_WATCH_INTERVAL_SECONDS
    return value


WATCH_INTERVAL_SECONDS = _interval_from_env()
#: First retry delay after a failed seed; doubles per failure up to the cap.
BACKOFF_BASE_SECONDS = 10.0
BACKOFF_MAX_SECONDS = 300.0
#: Google OAuth accounts only (routes/auth.py builds `user_<google id>`).
OAUTH_ID_PREFIX = "user_"
#: The status route's `error` (a one-line summary) and `error_detail`.
_MAX_ERROR_CHARS = 200
_MAX_ERROR_DETAIL_CHARS = 2000


@dataclass
class _Run:
    """A run going in this process: the watcher's first seed or a reseed."""

    source: str
    stage: str
    started_at: str
    reseed: bool


@dataclass
class _Failure:
    error: str
    attempts: int
    retry_at: float
    error_detail: str = ""
    source: str = LOCAL_DEMO_KEY
    #: Recorded by a reseed: reported even once the account is onboarded.
    reseed: bool = False


_task: asyncio.Task | None = None
_wake: asyncio.Event | None = None
#: One run at a time in this process: a watcher scan, or a reseed.
_scan_lock = threading.Lock()
#: Guards the state below, which the status route reads from another thread.
_state_lock = threading.Lock()
_runs: dict[str, _Run] = {}
_failures: dict[str, _Failure] = {}
#: The SeedResult of each account's last finished run in this process.
_results: dict[str, dict] = {}


class ReseedBusy(RuntimeError):
    """A run (a seed, a reseed, an admin account operation) is going for the account."""


class UnknownSource(ValueError):
    """Not "local_demo" nor a major pack's key."""


class NotSeedable(LookupError):
    """Not an account the local seed fills (missing, soft-deleted, a stub)."""


def _reset() -> None:
    """Forget all in-process state (tests; equivalent to a restart)."""
    with _state_lock:
        _failures.clear()
        _runs.clear()
        _results.clear()


def watcher_enabled() -> bool:
    """Only on a developer's local stack; read live, per call."""
    return is_local_backend()


def is_oauth_account(user_id: object) -> bool:
    return isinstance(user_id, str) and user_id.startswith(OAUTH_ID_PREFIX)


#: The candidate rule, as PostgREST filters (see the module docstring). The
#: `like` is only a pre-filter — `_` is a LIKE wildcard — so is_oauth_account
#: re-checks the prefix in Python.
_CANDIDATE_FILTERS = {
    "id": f"like.{OAUTH_ID_PREFIX}*",
    "google_id": "not.is.null",
    "deleted_at": "is.null",
    "onboarding_completed": "eq.false",
}


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _error_texts(exc: BaseException) -> tuple[str, str]:
    """(summary, detail): the class and the first line, then the whole text."""
    name = type(exc).__name__
    text = str(exc).strip()
    first = text.splitlines()[0].strip() if text else ""
    summary = f"{name}: {first}" if first else name
    detail = f"{name}: {text}" if text else name
    return summary[:_MAX_ERROR_CHARS], detail[:_MAX_ERROR_DETAIL_CHARS]


def _claim(user_id: str, source: str, *, reseed: bool) -> bool:
    """Mark a run going for `user_id`; False when one already is."""
    with _state_lock:
        if user_id in _runs:
            return False
        _runs[user_id] = _Run(source=source, stage="prepare", started_at=_utc_now(), reseed=reseed)
        return True


def _release_locked(user_id: str, run: _Run | None) -> None:
    """Drop `run`'s claim, never a newer run's. Caller holds `_state_lock`."""
    if run is not None and _runs.get(user_id) is run:
        del _runs[user_id]


def _stage_recorder(user_id: str) -> Callable[[str], None]:
    def record(key: str) -> None:
        with _state_lock:
            run = _runs.get(user_id)
            if run is not None:
                run.stage = key
    return record


def _seed_result(result: dict, source: str) -> dict:
    """A SeedResult (docs/design/seed-unification.md §2) out of either seed's dict."""
    return {
        "source": result.get("source") or source,
        "wiped": dict(result.get("wiped") or {}),
        "created": dict(result.get("created") or {}),
    }


def _run(user_id: str, source: str, work: Callable[[StageReporter], dict], *,
         reseed: bool, now: float) -> bool | None:
    """Run claimed work under the account-operation lock; record what came of
    it and release the claim. True = seeded, False = failed, None = another
    account operation held the lock (nothing ran)."""
    stage = StageReporter(_stage_recorder(user_id))
    with _state_lock:
        mine = _runs.get(user_id)
    try:
        with account_op(user_id):
            result = _seed_result(work(stage), source)
    except AccountBusy:
        if not reseed:
            # An admin Seed / Wipe on this account: try again on a later pass.
            logger.info("[local-seed] %s is busy with another account operation; later", user_id)
            return None
        busy = ReseedBusy("Another account operation is running on this account")
        _record_failure(user_id, source, busy, reseed=reseed, now=now)
        logger.warning("[local-seed] could not reseed %s: %s", user_id, busy)
        return False
    except Exception as exc:
        attempts, delay = _record_failure(user_id, source, exc, reseed=reseed, now=now)
        logger.exception(
            "[local-seed] could not seed %s onto %s (attempt %d; a first seed retries in %.0fs)",
            source, user_id, attempts, delay,
        )
        return False
    else:
        # One section: a poll sees the claim or this result, never the
        # failure this run replaced.
        with _state_lock:
            _failures.pop(user_id, None)
            _results[user_id] = result
            _release_locked(user_id, mine)
    finally:
        with _state_lock:
            _release_locked(user_id, mine)
    _clear_account_cache(user_id)
    logger.info(
        "[local-seed] seeded %s onto %s (%d rows created)",
        result["source"], user_id, sum(result["created"].values()),
    )
    return True


def _record_failure(user_id: str, source: str, exc: BaseException, *, reseed: bool,
                    now: float) -> tuple[int, float]:
    """Record a failed run; returns (failures so far, seconds to the retry)."""
    summary, detail = _error_texts(exc)
    with _state_lock:
        previous = _failures.get(user_id)
        attempts = (previous.attempts if previous else 0) + 1
        delay = min(BACKOFF_BASE_SECONDS * 2 ** (attempts - 1), BACKOFF_MAX_SECONDS)
        _failures[user_id] = _Failure(
            error=summary, error_detail=detail, attempts=attempts, retry_at=now + delay,
            source=source, reseed=reseed,
        )
        _results.pop(user_id, None)
    return attempts, delay


def _clear_account_cache(user_id: str) -> None:
    """The auth guard caches onboarding; a seed may have just completed it."""
    from services.auth_guard import clear_account_state_cache

    clear_account_state_cache(user_id)


def _seed_one(owner: dict, now: float) -> bool:
    from db import seed_local_rich

    user_id = owner["id"]
    if not _claim(user_id, LOCAL_DEMO_KEY, reseed=False):
        return False  # a reseed of this account is going
    done = _run(
        user_id, LOCAL_DEMO_KEY,
        lambda stage: seed_local_rich.run_owner_seed(owner, on_stage=stage),
        reseed=False, now=now,
    )
    return done is True


def scan_once(now: float | None = None) -> int:
    """Seed every unseeded local Google account. Returns how many were seeded.

    Synchronous — PostgREST calls are — so the loop runs it in a thread. Never
    raises: a failed listing ends the pass with a warning, and one account's
    failure never costs the rest. A scan already running makes this a no-op.
    """
    if not watcher_enabled():
        return 0
    if not _scan_lock.acquire(blocking=False):
        return 0
    try:
        now = time.monotonic() if now is None else now
        try:
            users = table("users").select(
                "id,onboarding_completed", filters=_CANDIDATE_FILTERS,
            ) or []
        except Exception:
            logger.warning("[local-seed] could not list local accounts", exc_info=True)
            return 0
        with _state_lock:
            due = [
                u for u in users
                if is_oauth_account(u.get("id")) and u["id"] not in _runs
                and (u["id"] not in _failures or _failures[u["id"]].retry_at <= now)
            ]
        return sum(_seed_one(u, now) for u in due)
    finally:
        _scan_lock.release()


def _account(user_id: str) -> dict | None:
    """The users row when the account is one the local seed fills, else None."""
    rows = table("users").select(
        "id,google_id,deleted_at,onboarding_completed",
        filters={"id": f"eq.{user_id}"}, limit=1,
    ) or []
    if not rows or rows[0].get("google_id") is None or rows[0].get("deleted_at") is not None:
        return None
    return rows[0]


def _failed(failure: _Failure, *, onboarded: bool, now: float) -> dict:
    # A first seed is retried by the watcher (an account not onboarded yet is
    # still a candidate); a failed reseed of an onboarded account is not.
    retry_in = None if onboarded else max(0, math.ceil(failure.retry_at - now))
    return {
        "state": "failed",
        "source": failure.source,
        "error": failure.error,
        "error_detail": failure.error_detail,
        "attempt": failure.attempts,
        "retry_in_s": retry_in,
    }


def status_for(user_id: str, now: float | None = None) -> dict | None:
    """Where one account's local seed stands (docs/design/seed-unification.md §4):

    - ``{"state": "seeding", "stage", "source", "started_at"}`` while a run
      (the watcher's or a reseed) is going in this process;
    - ``{"state": "failed", "source", "error", "error_detail", "attempt",
      "retry_in_s"}`` after a failed run: ``error`` is one line, ``attempt``
      the failures so far, ``retry_in_s`` the seconds until the watcher tries
      again (``null`` when it will not: a reseed of an onboarded account);
    - ``{"state": "ready"}`` once onboarded, with ``source`` and ``result``
      (a SeedResult) when a run finished in this process;
    - ``{"state": "pending"}`` before the first seed.

    None when it is not a live Google account (missing, an ensure_user_exists
    stub, soft-deleted): nothing the watcher would ever seed, so nothing to
    wait for. `ready` is "onboarded" — by the seed, or by hand — and it
    outranks a recorded first-seed failure, which "Continue anyway" can leave
    behind; a failed reseed is reported until the next run.
    """
    now = time.monotonic() if now is None else now
    with _state_lock:
        run = _runs.get(user_id)
        if run is not None:
            return {"state": "seeding", "stage": run.stage, "source": run.source,
                    "started_at": run.started_at}
    account = _account(user_id)
    if account is None:
        return None
    onboarded = bool(account.get("onboarding_completed"))
    with _state_lock:
        failure = _failures.get(user_id)
        result = _results.get(user_id)
    if failure is not None and (failure.reseed or not onboarded):
        return _failed(failure, onboarded=onboarded, now=now)
    if onboarded:
        if result is not None:
            return {"state": "ready", "source": result["source"], "result": result}
        return {"state": "ready"}
    return {"state": "pending"}


# ── reseed (POST /api/auth/local-seed) ──────────────────────────────────────


def known_sources() -> frozenset[str]:
    """What a reseed may ask for: the local demo, and every major pack."""
    from services.account_seed import seeder

    return frozenset({LOCAL_DEMO_KEY, *seeder.packs()})


def _reseed_work(user_id: str, source: str, stage: StageReporter) -> dict:
    stage("prepare")
    if source != LOCAL_DEMO_KEY:
        from services.account_seed import seeder

        return seeder.seed_account(user_id, source, on_stage=stage)
    from db import seed_local_rich
    from services.account_wipe import wipe_account_data

    account = _account(user_id)
    if account is None:
        raise NotSeedable(f"account {user_id} is not one the local seed fills")
    stage("wipe")
    wiped = wipe_account_data(user_id)
    # The wipe took the enrollments the study layer resolves its classes by;
    # the rich copy puts them back first, so both layers come back whole.
    return seed_local_rich.run_owner_seed(account, on_stage=stage, study=True, wiped=wiped)


def _reseed_worker(user_id: str, source: str) -> None:
    with _state_lock:
        mine = _runs.get(user_id)  # start_reseed's claim, made before this thread
    try:
        with _scan_lock:  # waits out a watcher scan; one run at a time
            _run(user_id, source, lambda stage: _reseed_work(user_id, source, stage),
                 reseed=True, now=time.monotonic())
    finally:
        with _state_lock:  # never leave this claim behind, nor drop a newer one
            _release_locked(user_id, mine)


def start_reseed(user_id: str, source: object) -> dict:
    """Fill the caller's own account again from ``source`` on a worker thread;
    returns ``{"state": "seeding", "source"}`` at once. LOCAL ONLY (the route
    checks first). ``local_demo`` wipes the study data, then writes the rich
    copy and the study layer, and leaves the account onboarded; a major runs
    the admin seed (``seeder.seed_account``). Progress is ``status_for``.

    Raises ``UnknownSource``, ``NotSeedable`` (not an account the local seed
    fills) or ``ReseedBusy`` (a run is going for it: here, or an admin
    account operation in this process). Synchronous: one users read.
    """
    if not isinstance(source, str) or source not in known_sources():
        # Anything the request body held: only a known key is ever used.
        raise UnknownSource(f"unknown seed source {source!r}")
    if _account(user_id) is None:
        raise NotSeedable(f"account {user_id} is not one the local seed fills")
    if is_busy(user_id) or not _claim(user_id, source, reseed=True):
        raise ReseedBusy(f"a seed is already running for {user_id}")
    thread = threading.Thread(
        target=_reseed_worker, args=(user_id, source), daemon=True, name="local-reseed",
    )
    try:
        thread.start()
    except Exception:
        with _state_lock:
            _runs.pop(user_id, None)
        raise
    return {"state": "seeding", "source": source}


def nudge() -> None:
    """Wake the loop now rather than at the next interval. Event-loop thread only."""
    if _wake is not None:
        _wake.set()


async def _loop(wake: asyncio.Event) -> None:
    while True:
        # Sleep first, as the index sweeper does; a nudge cuts the wait short.
        with contextlib.suppress(asyncio.TimeoutError, TimeoutError):
            await asyncio.wait_for(wake.wait(), timeout=WATCH_INTERVAL_SECONDS)
        wake.clear()
        try:
            await asyncio.to_thread(scan_once)
        except Exception:
            # scan_once does not raise by contract; this is the backstop that
            # keeps one surprise from ending the watcher for the process's life.
            logger.exception("[local-seed] scan raised; the loop continues")


def start_watcher() -> None:
    """Start the loop on the running event loop. Called from the app lifespan."""
    global _task, _wake
    if not watcher_enabled():
        logger.info("[local-seed] watcher not started (not a local backend)")
        return
    if _task is None or _task.done():
        _wake = asyncio.Event()
        _task = asyncio.get_running_loop().create_task(_loop(_wake), name="local-seed-watcher")
        logger.info(
            "[local-seed] watcher started: new local Google accounts get the sample "
            "dataset (every %ss)", WATCH_INTERVAL_SECONDS,
        )


async def stop_watcher() -> None:
    """Cancel the loop. Safe when it never started."""
    global _task, _wake
    task, _task = _task, None
    _wake = None
    if task is None:
        return
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task
