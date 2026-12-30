"""
backend/services/documents/blob_gc.py

The uploaded-originals GC (#1087): deletes ``document_blobs`` rows and their
R2 objects that no document links any more.

Trigger. One step of the daily lifespan pass
(services/account_purge_sweeper.py::run_pass, after the purge, which is what
releases most links), so it shares that loop's rules: never under pytest or
outside real model mode, a pass never raises, a stop request (shutdown) ends
it between blobs. Behind its own global flag ``document_blob_gc`` (default
off; SAPLING_FLAG_DOCUMENT_BLOB_GC=off is the kill switch) and on one replica
at a time (the ``documents:blob_gc`` ``pg_lease`` lease; with the lease store
unreachable every replica may run it, which costs duplicate reads, never a
wrong delete: see "Safe under concurrency"). Nothing
is read while no object store is configured (deleting a row whose object
cannot be deleted would orphan the object).

What links a blob. A blob is ``(school_scope, sha256)``. A ``documents`` row
links it when ``documents.blob_sha256`` is the hash: LIVE OR IN THE TRASH (a
document in the Trash still holds its original; only a hard delete, the
Trash's own purge, the account wipe or the account purge removes the row and
so releases the link). The row's scope is its course's school
(``school_scope_for_offering``); a row whose scope cannot be told (moved to
"No course", an offering not in the catalog) is treated as linking every
scope that holds the hash.

* A blob a linked document's scope points at (or an unknown scope) is kept.
* A blob of a hash no document links is released.
* A blob of a hash only OTHER schools' documents link (a document whose
  course moved to another school): released only when some other blob of the
  hash is kept for those documents; the download serves the same bytes from
  any scope (originals.find_original_sync). Otherwise the blob is kept.

Grace. The object is written BEFORE the uploading document's row exists (OCR
and the agents run in between), and a failed upload leaves an object no row
ever links. So only blobs whose ``created_at`` is older than
``GRACE_SECONDS`` are considered, and an upload that reuses a blob renews
``created_at`` (originals._claim_existing), so a blob an upload in flight is
about to link is always inside its grace.

Bounded. One pass reads at most ``SCAN_LIMIT`` old blobs, starting at a
random point of the hash space and wrapping around, so a store with more old
blobs than one pass reads is covered over several passes, and releases at
most ``RELEASE_LIMIT``. Per ``originals.HASH_BATCH`` hashes: one read of the
linking documents (paged), one read of every blob row of those hashes.

Safe under concurrency (at-least-once, idempotent). The row is deleted
FIRST, by compare-and-set on the ``created_at`` the pass read: an upload that
renewed it meanwhile wins and the blob stays; a row already gone (another
pass, a takedown) is skipped. Then the object and its page-one preview
(originals.thumbnail_key; a render that finishes later sees the row gone and
removes its own). If the object delete fails the
row is put back as it was (same ``created_at``, so the next pass retries it),
so "a row means the object exists" holds throughout. One narrow race remains:
an upload of the same bytes in the same school that finds the row gone in
the instant between the row delete and the object delete stores a fresh
object, which the object delete may then remove. It is logged
(``blob_gc.raced_upload``); that document then has no original (the download
404s, ``has_original`` reads false once the row is gone).
"""
from __future__ import annotations

import logging
import secrets
import threading
from datetime import datetime, timedelta, timezone
from typing import Any

from db.connection import page_all, table
from services import blob_store
from services.documents import originals

logger = logging.getLogger(__name__)

FLAG_KEY = "document_blob_gc"
LEASE_KEY = "documents:blob_gc"
LEASE_SECONDS = 10 * 60
#: A blob younger than this is never released (see "Grace").
GRACE_SECONDS = 24 * 60 * 60
#: Most old blobs one pass reads, and most it releases.
SCAN_LIMIT = 1000
RELEASE_LIMIT = 200

_UNKNOWN = object()  # a linked document whose scope cannot be told
_BLOB_COLUMNS = "school_scope,sha256,byte_size,mime_type,storage_key,created_at"


def _old_blobs(cutoff: str, start: str, limit: int) -> list[dict]:
    """Up to ``limit`` blobs created before ``cutoff``: hashes from ``start``
    up, then wrapping round to the ones below it."""
    def read(op: str, n: int) -> list[dict]:
        rows = originals._svc(lambda: table("document_blobs").select(
            _BLOB_COLUMNS,
            filters={"created_at": f"lt.{cutoff}", "sha256": f"{op}.{start}"},
            order="sha256.asc,school_scope.asc", limit=n))
        return [r for r in rows or [] if isinstance(r, dict) and r.get("sha256")]

    first = read("gte", limit)
    if len(first) >= limit:
        return first
    return first + read("lt", limit - len(first))


def _linked_scopes(sha256s: list[str]) -> dict[str, set[Any]]:
    """hash -> the scopes of every document (live or in the Trash) linking
    it; ``_UNKNOWN`` for one whose scope cannot be told. Raises on a
    database failure."""
    by_hash: dict[str, set[Any]] = {}
    scope_of: dict[str | None, Any] = {}
    rows = page_all(
        table("documents"), "id,blob_sha256,offering_id",
        filters={"blob_sha256": f"in.({','.join(sha256s)})"}, order="id")
    for row in rows:
        sha = row.get("blob_sha256")
        if not isinstance(sha, str):
            continue
        offering = row.get("offering_id") or None
        if offering not in scope_of:
            scope_of[offering] = _scope(offering)
        by_hash.setdefault(sha, set()).add(scope_of[offering])
    return by_hash


def _scope(offering_id: str | None) -> Any:
    if not offering_id:
        return _UNKNOWN
    try:
        return originals.school_scope(originals.school_scope_for_offering(offering_id))
    except LookupError:
        return _UNKNOWN


def releasable(blob: dict, linked: set[Any], all_blobs: list[dict]) -> bool:
    """Whether no document needs this blob (see the module docstring)."""
    if not linked:
        return True
    anchored = {b.get("school_scope") for b in all_blobs
                if b.get("school_scope") in linked or _UNKNOWN in linked}
    if blob.get("school_scope") in anchored:
        return False
    return bool(anchored)  # another blob of the hash serves those documents


def _release(blob: dict) -> bool:
    """Row (compare-and-set on created_at), then object and preview. True once
    all are gone; False when the row changed or vanished meanwhile. Raises when the
    object could not be deleted (the row is put back first)."""
    scope, sha = blob["school_scope"], blob["sha256"]
    gone = originals._svc(lambda: table("document_blobs").delete({
        "school_scope": f"eq.{scope}", "sha256": f"eq.{sha}",
        "created_at": f"eq.{blob['created_at']}"}))
    if not gone:
        return False
    # The preview first: with the object last, a failure leaves the original
    # whole under the row that is put back, so a later upload may rely on it.
    keys = [originals.thumbnail_key(scope, sha), originals.object_key(scope, sha)]
    try:
        if blob_store.delete(keys) is None:
            raise blob_store.BlobStoreError("no object store configured")
    except Exception:
        originals._svc(lambda: table("document_blobs").insert_ignore_duplicates(
            {k: blob.get(k) for k in _BLOB_COLUMNS.split(",")},
            on_conflict="school_scope,sha256"))
        raise
    if originals.blob_exists(school_id=scope, sha256=sha):
        logger.warning("blob_gc.raced_upload: an upload re-stored a released original "
                       "while its object was deleted")
    return True


def _sweep_batch(batch: list[dict], budget: int, stop: threading.Event | None) -> tuple[int, int]:
    """(released, failed) for one batch of candidate blobs."""
    hashes = list(dict.fromkeys(b["sha256"] for b in batch))
    linked = _linked_scopes(hashes)
    every: dict[str, list[dict]] = {}
    for row in originals.blob_rows(hashes):
        every.setdefault(row["sha256"], []).append(row)
    released = failed = 0
    for blob in batch:
        if released >= budget or (stop is not None and stop.is_set()):
            break
        sha = blob["sha256"]
        if not releasable(blob, linked.get(sha, set()), every.get(sha, [blob])):
            continue
        try:
            if _release(blob):
                released += 1
        except Exception as exc:  # noqa: BLE001  (one blob's failure must not stop the pass)
            failed += 1
            logger.warning("blob_gc: could not release an original (%s); retried on a later "
                           "pass", type(exc).__name__)
    return released, failed


def sweep(stop: threading.Event | None = None, *, now: datetime | None = None,
          start: str | None = None) -> dict[str, int]:
    """One bounded GC pass, no flag or lease (``run_pass`` adds them).
    Returns counts. Raises on a database failure reading the candidates."""
    counts = {"scanned": 0, "released": 0, "failed": 0}
    if not blob_store.configured():
        return counts
    originals.retry_preview_deletes()
    now = now or datetime.now(timezone.utc)
    cutoff = (now - timedelta(seconds=GRACE_SECONDS)).isoformat()
    candidates = _old_blobs(cutoff, start or secrets.token_hex(32), SCAN_LIMIT)
    counts["scanned"] = len(candidates)
    for i in range(0, len(candidates), originals.HASH_BATCH):
        if stop is not None and stop.is_set():
            break
        budget = RELEASE_LIMIT - counts["released"]
        if budget <= 0:
            break
        released, failed = _sweep_batch(candidates[i:i + originals.HASH_BATCH], budget, stop)
        counts["released"] += released
        counts["failed"] += failed
    if counts["released"] or counts["failed"]:
        logger.info("blob_gc: released %d original(s), %d failed, of %d old blob(s) read",
                    counts["released"], counts["failed"], counts["scanned"])
    return counts


def run_pass(stop: threading.Event | None = None) -> int:
    """The daily step: flag, lease, then :func:`sweep`. Returns how many
    originals were released. A no-op while the flag is off or unreadable, or
    while another replica holds the lease. Never raises."""
    if stop is not None and stop.is_set():
        return 0
    from services import pg_lease
    from services.feature_flags import flag_on

    try:
        if not flag_on(FLAG_KEY, None):
            return 0
    except Exception:  # noqa: BLE001  (never raises; the pass is skipped)
        logger.warning("blob_gc: could not read the %s flag; pass skipped", FLAG_KEY)
        return 0
    try:
        with pg_lease.lease(LEASE_KEY, LEASE_SECONDS) as held:
            if not held:
                logger.info("blob_gc: another replica is collecting originals; skipped")
                return 0
            return sweep(stop)["released"]
    except Exception:  # noqa: BLE001  (never raises; retried on the next pass)
        logger.warning("blob_gc: the pass stopped", exc_info=True)
        return 0
