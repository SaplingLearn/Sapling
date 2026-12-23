"""The orphan sweep for tutor screenshots, as a lifespan task.

The upload is eager (`services/tutor_screenshots.py`): the composer uploads
while the student is still typing, so the record's model call lands off the
turn they are waiting on. The price of that is that an upload is not evidence
a message was ever sent — a student who pastes an image and then removes the
thumbnail, or never sends the message, leaves a row and an object behind, and
without a sweep that storage only grows.

`used_at` is what tells the two apart: a turn stamps it on every screenshot it
carries (`tutor_screenshots.mark_used`), so a row still NULL after
`UNUSED_GRACE_HOURS` was never sent. The read is the partial index the table
was created with (`tutor_screenshots_unused_idx`).

One pass an hour per process, each behind the `screenshot_sweep` flag (read at
the start of every pass, so turning it off stops the next one without a
restart) and one replica at a time (a `services/pg_lease.py` lease, under
`stateless_locks`; with that flag off every replica sweeps, which costs
duplicate work and nothing else — forgetting a screenshot twice is forgetting
it once).

Like `services/index_sweeper.py` it is never started under pytest or outside
real model mode, and a pass never raises.

What it deletes is bounded on purpose: only uploads NO TURN EVER CARRIED. A
screenshot a student actually sent is part of a transcript and is deleted by
the account wipe, never by this.
"""
from __future__ import annotations

import asyncio
import contextlib
import logging
import sys
import threading

from services import pg_lease, tutor_screenshots
from services.feature_flags import flag_on

logger = logging.getLogger(__name__)

FLAG_KEY = "screenshot_sweep"
#: The first pass runs soon after boot rather than an hour later: deploys
#: restart every process, and a frequent one would otherwise postpone the
#: sweep indefinitely.
FIRST_PASS_DELAY_SECONDS = 5 * 60
PASS_INTERVAL_SECONDS = 60 * 60
#: The cross-replica lease one pass holds; comfortably longer than a pass of
#: `SWEEP_BATCH` rows, so a crashed pass blocks the others only briefly.
LEASE_KEY = "tutor_screenshots:orphan_sweep"
LEASE_SECONDS = 10 * 60

#: The retention pass, on the same hourly tick and its own flag — OFF by
#: default. It is the only thing that makes the store SHRINK on its own:
#: a screenshot a student sent is transcript, so otherwise the only
#: reductions are a deleted session and a closed account, and
#: `sent_bytes` only ever climbs. Off rather than on because
#: `SENT_RETENTION_DAYS` is a product decision; this is the machinery
#: waiting for it, and `/api/admin/analytics/screenshot-storage` is the
#: number that says when.
RETENTION_FLAG_KEY = "screenshot_retention"
RETENTION_LEASE_KEY = "tutor_screenshots:retention_sweep"

_task: asyncio.Task | None = None
_stop: threading.Event | None = None


def sweeper_enabled() -> bool:
    """Whether this process runs passes at all (the flag is read per pass)."""
    if "pytest" in sys.modules:
        return False
    from agents._providers import model_mode  # lazy: pulls in pydantic-ai

    return model_mode() == "real"


def run_pass(stop: threading.Event | None = None) -> int:
    """One pass: forget up to `SWEEP_BATCH` uploads no turn ever carried.
    Returns how many were forgotten. A no-op (nothing read, no lease taken)
    while the flag is off or cannot be read. Never raises."""
    if stop is not None and stop.is_set():
        return 0
    try:
        if not flag_on(FLAG_KEY, None):
            return 0
    except Exception:  # noqa: BLE001 — never raises; the pass is skipped
        logger.warning("[screenshot-sweep] could not read the %s flag; pass skipped", FLAG_KEY)
        return 0
    try:
        with pg_lease.lease(LEASE_KEY, LEASE_SECONDS) as held:
            if not held:
                logger.info("[screenshot-sweep] another replica is sweeping; skipped")
                return 0
            forgotten = tutor_screenshots.sweep_unused()
    except Exception:  # noqa: BLE001 — a storage or database failure is retried next pass
        logger.warning("[screenshot-sweep] pass stopped; retried on the next one", exc_info=True)
        return 0
    if forgotten >= tutor_screenshots.SWEEP_BATCH:
        # A pass that fills its batch forgot everything it was allowed to,
        # not everything there was: at one pass an hour the sweep's ceiling
        # is `SWEEP_BATCH` * 24 a day, and past that the backlog grows with
        # nothing saying so. The info line below cannot be told apart from a
        # quiet pass, so say it louder here.
        logger.warning(
            "[screenshot-sweep] pass filled its batch (%d); unsent uploads may be "
            "arriving faster than %d/hour can forget them",
            forgotten, tutor_screenshots.SWEEP_BATCH,
        )
    elif forgotten:
        logger.info("[screenshot-sweep] forgot %d upload(s) no turn carried", forgotten)
    return forgotten


def run_retention_pass(stop: threading.Event | None = None) -> int:
    """One pass of the retention sweep: forget up to `SWEEP_BATCH`
    screenshots a turn carried that are older than
    `tutor_screenshots.SENT_RETENTION_DAYS`. Returns how many.

    Its own flag and its own lease, so it can be turned on, watched and
    turned off again without touching the orphan sweep — they reclaim
    different things and only one of them is reversible by the student
    (an orphan was never in a transcript; this was).

    What it costs the student is a thumbnail in an old conversation. The
    tutor's memory of the picture is its text record, which this leaves
    alone, so nothing the tutor can say about that session changes.

    A no-op while the flag is off, which is the default. Never raises.
    """
    if stop is not None and stop.is_set():
        return 0
    try:
        if not flag_on(RETENTION_FLAG_KEY, None):
            return 0
    except Exception:  # noqa: BLE001 — never raises; the pass is skipped
        logger.warning(
            "[screenshot-retention] could not read the %s flag; pass skipped",
            RETENTION_FLAG_KEY,
        )
        return 0
    try:
        with pg_lease.lease(RETENTION_LEASE_KEY, LEASE_SECONDS) as held:
            if not held:
                logger.info("[screenshot-retention] another replica is sweeping; skipped")
                return 0
            forgotten = tutor_screenshots.sweep_retired()
    except Exception:  # noqa: BLE001 — retried on the next pass
        logger.warning(
            "[screenshot-retention] pass stopped; retried on the next one", exc_info=True,
        )
        return 0
    if forgotten:
        logger.info(
            "[screenshot-retention] retired %d screenshot(s) past %d days",
            forgotten, tutor_screenshots.SENT_RETENTION_DAYS,
        )
    return forgotten


async def _loop(stop: threading.Event) -> None:
    delay = FIRST_PASS_DELAY_SECONDS
    while True:
        await asyncio.sleep(delay)
        delay = PASS_INTERVAL_SECONDS
        try:
            await asyncio.to_thread(run_pass, stop)
        except Exception:
            logger.exception("[screenshot-sweep] pass raised; the loop continues")
        try:
            await asyncio.to_thread(run_retention_pass, stop)
        except Exception:
            logger.exception("[screenshot-retention] pass raised; the loop continues")


def start_screenshot_sweeper() -> None:
    """Start the hourly loop on the running event loop (app lifespan)."""
    global _task, _stop
    if not sweeper_enabled():
        logger.info("[screenshot-sweep] sweeper not started (pytest, or not real model mode)")
        return
    if _task is None or _task.done():
        _stop = threading.Event()
        _task = asyncio.get_running_loop().create_task(_loop(_stop), name="screenshot-sweep")
        logger.info("[screenshot-sweep] sweeper started (first pass in %ss, then hourly)",
                    FIRST_PASS_DELAY_SECONDS)


async def stop_screenshot_sweeper() -> None:
    """Stop sweeping, then cancel the loop. Safe when it never started."""
    global _task, _stop
    if _stop is not None:
        _stop.set()
    _stop = None
    task, _task = _task, None
    if task is None:
        return
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task
