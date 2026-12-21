"""The daily account purge (owner decision 2026-11-14), as a lifespan task.

Once a day each API process runs one pass (`run_pass`). It first removes the
credentials any soft-deleted account still holds (`sweep_leftover_credentials`:
the self-delete removes them at once, so a row is left only when that delete
and its after-response retries failed); that runs whatever `account_purge`
says, since the credentials were due at the delete itself, behind its own
`credential_sweep` flag (seeded on; SAPLING_FLAG_CREDENTIAL_SWEEP=off is the
kill switch), on one replica at a time (a `services/pg_lease.py` lease, under
`stateless_locks`). It then reconciles the PostHog erasures of the accounts
deleted in the last `POSTHOG_ERASURE_WINDOW_DAYS` days
(`reconcile_posthog_erasures`, #685), the same shape: its own flag
(`posthog_erasure_sweep`, seeded on; SAPLING_FLAG_POSTHOG_ERASURE_SWEEP=off is
the kill switch) and its own lease. Then, when the
`account_purge` flag is
on (resolved globally, at the start of every pass, so turning it off stops
the next pass without a restart) it claims accounts deleted more than
`account_purge.GRACE_DAYS` ago through `claim_accounts_for_purge` — an atomic
`UPDATE ... RETURNING` over `FOR UPDATE SKIP LOCKED` with a lease
(20261114192918_account_purge.sql) — and purges each one
(`services/account_purge.py::purge_account`). Several workers or replicas
can run passes at once: the claim hands each account to one of them, and the
purge itself is idempotent, so a pass that dies mid-account leaves it to be
claimed again once the lease runs out.

Last, the uploaded-originals GC (#1087,
`services/documents/blob_gc.py::run_pass`): the R2 objects no document links
any more (a hard delete, the wipe and the purge above release them), past a
24 h grace. The same shape again: its own flag (`document_blob_gc`, default
off; SAPLING_FLAG_DOCUMENT_BLOB_GC=off is the kill switch) and its own lease.

The first pass runs `FIRST_PASS_DELAY_SECONDS` after boot (not a day later:
deploys restart every process, and a 24 h first sleep could postpone the
purge indefinitely), then every `PASS_INTERVAL_SECONDS`.

Like services/index_sweeper.py it is never started under pytest or outside
real model mode (the E2E/function-mode stacks), and a pass never raises.
Each purge is recorded as an `account.purge` audit event with counts only —
no account id, no content.
"""
from __future__ import annotations

import asyncio
import contextlib
import logging
import sys
import threading
from datetime import datetime, timedelta, timezone

from db.connection import rpc, table
from services import account_credentials, account_purge, events_service, pg_lease
from services.observability import posthog_client
from services.feature_flags import flag_on

logger = logging.getLogger(__name__)

FLAG_KEY = "account_purge"
#: The leftover-credential sweep's own switch (seeded "on" by
#: 20261115005314_credential_sweep_flag.sql): it deletes rows and revokes tokens
#: at Google every pass, so it can be stopped without a deploy.
CREDENTIAL_SWEEP_FLAG = "credential_sweep"
CLAIM_RPC = "claim_accounts_for_purge"
FIRST_PASS_DELAY_SECONDS = 15 * 60
PASS_INTERVAL_SECONDS = 24 * 60 * 60
#: A claim outlives a crashed pass by this long before another may take it.
LEASE_SECONDS = 60 * 60
#: Most accounts one pass purges (one claim each, so a lease starts when its
#: account's purge does).
BATCH_SIZE = 50
#: The cross-replica lease one credential sweep holds (services/pg_lease.py),
#: renewed while it runs and released when it ends: another replica's pass
#: that starts meanwhile skips its sweep.
CREDENTIAL_SWEEP_LEASE_KEY = "account_purge:credential_sweep"
CREDENTIAL_SWEEP_LEASE_SECONDS = 10 * 60

#: The PostHog erasure reconciliation (#685): its own switch, seeded "on" by
#: 20261206120500_posthog_erasure_sweep_flag.sql, because it issues third-party
#: deletes every pass. SAPLING_FLAG_POSTHOG_ERASURE_SWEEP=off is the kill switch.
POSTHOG_ERASURE_FLAG = "posthog_erasure_sweep"
POSTHOG_ERASURE_LEASE_KEY = "account_purge:posthog_erasure"
POSTHOG_ERASURE_LEASE_SECONDS = 10 * 60
#: How far back one reconciliation pass looks. Passes are daily, so every
#: delete is re-issued several times over, which is what covers an ingestion
#: lag or an SDK retry backoff that outlasted the delete's own two passes. An
#: older account has been reconciled by earlier passes and is hard-purged at
#: `account_purge.GRACE_DAYS`.
POSTHOG_ERASURE_WINDOW_DAYS = 7
#: Most accounts one reconciliation pass reads (PostgREST caps a response at
#: 1000 rows; `posthog_client.reconcile_erasures` batches the deletes itself).
POSTHOG_ERASURE_SCAN_LIMIT = 1000

_task: asyncio.Task | None = None
_stop: threading.Event | None = None


def sweeper_enabled() -> bool:
    """Whether this process runs passes at all (the flag is read per pass)."""
    if "pytest" in sys.modules:
        return False
    from agents._providers import model_mode  # lazy: pulls in pydantic-ai

    return model_mode() == "real"


def _claim_one() -> str | None:
    claimed = rpc(CLAIM_RPC, {
        "grace_days": account_purge.GRACE_DAYS,
        "lease_seconds": LEASE_SECONDS,
        "batch_size": 1,
    })
    return claimed[0]["id"] if claimed else None


def _failed(exc: Exception) -> None:
    logger.error("[account-purge] a purge stopped (%s); it is retried on a later pass",
                 type(exc).__name__, exc_info=True)
    events_service.log_event(
        "account.purge", category="audit",
        payload={"outcome": "incomplete", "error": type(exc).__name__},
    )


def purge_once(stop: threading.Event | None = None) -> int:
    """One pass: purge up to BATCH_SIZE due accounts. Returns how many were
    purged. A no-op while the flag is off. Never raises."""
    try:
        if not flag_on(FLAG_KEY, None):
            return 0
    except Exception:  # noqa: BLE001 — never raises; the pass is skipped
        logger.warning("[account-purge] could not read the %s flag; pass skipped", FLAG_KEY)
        return 0
    purged = 0
    for _ in range(BATCH_SIZE):
        if stop is not None and stop.is_set():
            break
        try:
            user_id = _claim_one()
        except Exception:  # noqa: BLE001 — never raises; logged with the traceback
            logger.warning("[account-purge] could not claim an account", exc_info=True)
            break
        if user_id is None:
            break
        try:
            account_purge.purge_account(user_id)
            purged += 1
        except Exception as exc:  # noqa: BLE001 — PurgeRefused, AccountPurgeIncomplete, anything
            _failed(exc)
    if purged:
        logger.info("[account-purge] pass purged %d account(s)", purged)
    return purged


def sweep_leftover_credentials(stop: threading.Event | None = None) -> int:
    """Remove (and revoke at Google) the credentials of every soft-deleted
    account that still holds some, at any age. Returns how many accounts were
    cleaned. A failure is logged with the account id and retried on the next
    pass. A stop request (shutdown) ends it before the next account. Never
    raises.

    One replica sweeps at a time: the sweep holds the
    CREDENTIAL_SWEEP_LEASE_KEY lease (`stateless_locks`), and a pass that
    finds it held elsewhere skips its sweep. With that flag off, or the lease
    store unreachable, every replica sweeps, as before: the sweep is
    idempotent, so that costs duplicate work, never harm.

    A no-op (nothing read, no lease taken) while the `credential_sweep` flag
    is off, or cannot be read."""
    try:
        if not flag_on(CREDENTIAL_SWEEP_FLAG, None):
            return 0
    except Exception:  # noqa: BLE001 — never raises; the sweep is skipped
        logger.warning("[account-purge] could not read the %s flag; sweep skipped", CREDENTIAL_SWEEP_FLAG)
        return 0
    try:
        with pg_lease.lease(CREDENTIAL_SWEEP_LEASE_KEY, CREDENTIAL_SWEEP_LEASE_SECONDS) as held:
            if not held:
                logger.info("[account-purge] another replica is sweeping leftover credentials; skipped")
                return 0
            return _sweep_leftover_credentials(stop)
    except Exception:  # noqa: BLE001 — the lease's own release is best effort; belt and braces
        logger.warning("[account-purge] the leftover-credential sweep stopped", exc_info=True)
        return 0


def _sweep_leftover_credentials(stop: threading.Event | None) -> int:
    try:
        owners = account_credentials.deleted_accounts_with_credentials()
    except Exception:  # noqa: BLE001 — never raises; logged with the traceback
        logger.warning("[account-purge] could not look for leftover credentials", exc_info=True)
        return 0
    cleaned = 0
    for user_id in owners:
        if stop is not None and stop.is_set():
            break
        try:
            account_credentials.revoke_google_tokens(account_credentials.remove_credentials(user_id))
            cleaned += 1
        except Exception as exc:  # noqa: BLE001 — one account's failure must not stop the sweep
            logger.error("[account-purge] could not remove the leftover credentials of deleted"
                         " account %s (%s); retried on the next pass", user_id, type(exc).__name__)
    if cleaned:
        logger.info("[account-purge] removed the leftover credentials of %d deleted account(s)", cleaned)
    return cleaned


def recently_deleted_accounts(limit: int = POSTHOG_ERASURE_SCAN_LIMIT) -> list[str]:
    """Accounts soft-deleted within the last `POSTHOG_ERASURE_WINDOW_DAYS`,
    oldest delete first. Raises on a database failure.

    `deleted_at >= <cutoff>` already excludes the live accounts (a NULL never
    satisfies a comparison), and each row is re-checked in Python: a filter
    that stopped applying must never hand a LIVE student's id to an erasure.
    """
    cutoff = datetime.now(timezone.utc) - timedelta(days=POSTHOG_ERASURE_WINDOW_DAYS)
    rows = table("users").select(
        "id,deleted_at",
        filters={"deleted_at": f"gte.{cutoff.isoformat()}"},
        # NEWEST first, deliberately. The cap is a cap, not a page: past
        # `limit` deletes inside the window some ids go unsent this pass, and
        # the ones worth having are the recent deletes, whose erasure is most
        # likely to have been undone by ingestion lag or an SDK retry backoff.
        # Ascending meant a burst of deletes starved exactly those — the oldest
        # thousand were re-issued every pass (already long since erased) while
        # a same-day bulk delete's overflow was never reconciled at all.
        order="deleted_at.desc",
        limit=limit,
    ) or []
    return [
        r["id"] for r in rows
        if isinstance(r, dict) and r.get("id") and r.get("deleted_at")
    ]


def reconcile_posthog_erasures(stop: threading.Event | None = None) -> int:
    """Re-issue the PostHog person delete for every recently deleted account
    (#685). Returns how many ids were sent. Never raises.

    The delete's own two passes are best-effort: ingestion lag or the SDK's
    retry backoff during an outage can outlast both, and then an event handed
    to the SDK just before the deletion re-creates the person — an erasure
    that failed silently, which for a GDPR erasure path is not acceptable.
    This pass notices, and `bulk_delete` is idempotent, so re-issuing it for
    an already-erased account costs one 400 ("no person for this id").

    One replica reconciles at a time (the POSTHOG_ERASURE_LEASE_KEY lease,
    under `stateless_locks`); with that flag off, or the lease store
    unreachable, every replica reconciles, which costs duplicate deletes of
    the same already-deleted people and nothing else.

    A no-op (nothing read, no lease taken, no request issued) while the
    `posthog_erasure_sweep` flag is off, or cannot be read. Erasure itself is
    NOT gated by `product_analytics` or the project token — only by the
    personal API key, project id and API host (`posthog_client`).
    """
    if stop is not None and stop.is_set():
        return 0
    try:
        if not flag_on(POSTHOG_ERASURE_FLAG, None):
            return 0
    except Exception:  # noqa: BLE001 — never raises; the reconciliation is skipped
        logger.warning("[account-purge] could not read the %s flag; PostHog erasure "
                       "reconciliation skipped", POSTHOG_ERASURE_FLAG)
        return 0
    try:
        with pg_lease.lease(POSTHOG_ERASURE_LEASE_KEY, POSTHOG_ERASURE_LEASE_SECONDS) as held:
            if not held:
                logger.info("[account-purge] another replica is reconciling PostHog "
                            "erasures; skipped")
                return 0
            return _reconcile_posthog_erasures(stop)
    except Exception:  # noqa: BLE001 — the lease's own release is best effort
        logger.warning("[account-purge] the PostHog erasure reconciliation stopped",
                       exc_info=True)
        return 0


def _reconcile_posthog_erasures(stop: threading.Event | None) -> int:
    try:
        user_ids = recently_deleted_accounts()
    except Exception:  # noqa: BLE001 — never raises; logged with the traceback
        logger.warning("[account-purge] could not list recently deleted accounts for the"
                       " PostHog erasure reconciliation", exc_info=True)
        return 0
    if not user_ids or (stop is not None and stop.is_set()):
        return 0
    sent = posthog_client.reconcile_erasures(user_ids)
    if sent:
        logger.info("[account-purge] re-issued the PostHog person delete for %d deleted"
                    " account(s)", sent)
    return sent


def collect_document_originals(stop: threading.Event | None = None) -> int:
    """The uploaded-originals GC (#1087), after the purge. Never raises."""
    try:
        from services.documents import blob_gc  # lazy: the documents package is heavy

        return blob_gc.run_pass(stop)
    except Exception:  # noqa: BLE001 — never raises; retried on the next pass
        logger.warning("[account-purge] the document originals GC stopped", exc_info=True)
        return 0


def run_pass(stop: threading.Event | None = None) -> int:
    """One daily pass: the leftover credentials, the PostHog erasure
    reconciliation, the purge, then the document originals GC (each
    flag-gated). Returns how many accounts were purged. Stops early on a stop
    request. Never raises."""
    if stop is not None and stop.is_set():
        return 0
    sweep_leftover_credentials(stop)
    reconcile_posthog_erasures(stop)
    purged = purge_once(stop)
    collect_document_originals(stop)
    return purged


async def _loop(stop: threading.Event) -> None:
    delay = FIRST_PASS_DELAY_SECONDS
    while True:
        await asyncio.sleep(delay)
        delay = PASS_INTERVAL_SECONDS
        try:
            await asyncio.to_thread(run_pass, stop)
        except Exception:
            logger.exception("[account-purge] pass raised; the loop continues")


def start_purge_sweeper() -> None:
    """Start the daily loop on the running event loop (app lifespan)."""
    global _task, _stop
    if not sweeper_enabled():
        logger.info("[account-purge] sweeper not started (pytest, or not real model mode)")
        return
    if _task is None or _task.done():
        _stop = threading.Event()
        _task = asyncio.get_running_loop().create_task(_loop(_stop), name="account-purge")
        logger.info("[account-purge] sweeper started (first pass in %ss, then daily)",
                    FIRST_PASS_DELAY_SECONDS)


async def stop_purge_sweeper() -> None:
    """Stop claiming, then cancel the loop. Safe when it never started."""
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
