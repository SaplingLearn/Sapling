"""The one entry point that indexes a document into course_chunks (#482).

Indexing used to be a fire-and-forget post-roll on the streaming upload route
only: a closure over request state, wrapped in a catch-all. A failure left a
healthy-looking `documents` row whose content was absent from retrieval
forever, `/upload/sync` never indexed at all, and nothing could re-drive a
document because there was nothing to re-drive it FROM.

`index_document(doc_id)` reads everything it needs off the stored row, so four
callers share it — the streaming post-roll, `/upload/sync`, the sweeper
(`services/index_sweeper.py`) and the admin re-index endpoint — and a re-drive
three days later does the identical work. It owns every `index_status`
transition; no caller writes that column.

Durability comes from the status column, not DBOS. ADR 0011 keeps
DBOS_ENABLED off in every deployed environment, so a DBOS workflow would buy
nothing in production. The states are the constants below (PENDING ... EXHAUSTED);
the columns are 20260921063714_document_index_status.sql's.
"""
from __future__ import annotations

import logging
import os
import time
from datetime import datetime, timedelta, timezone
from typing import NamedTuple

import httpx

from db.connection import table
from db.scope import runs_as_service
from services.academics import offering_course_id
from services.chunk_visibility import (
    PRIVATE,
    decide_visibility,
    record_sources,
    withdraw_document_chunks,
    withdraw_moved_document_chunks,
)
from services.chunker import chunk_for_category
from services.custom_courses import PARTITION_COLUMNS, chunk_partition
from services import jobs
from services.encryption import bind, decrypt, decrypt_if_present
from services.events_service import log_event
from services.feature_flags import flag_on
from services.rag_service import (
    course_relevance,
    embedding_blocked,
    index_document_chunks_detailed,
)
from services.share_screen import screen_from_stored

logger = logging.getLogger(__name__)

PENDING = "pending"
INDEXING = "indexing"
INDEXED = "indexed"
PARTIAL = "partial"
FAILED = "failed"
SKIPPED = "skipped"
#: Terminal: the sweeper has given up on this row (#758). STORED, never
#: derived from `index_attempts >= INDEX_MAX_ATTEMPTS`: that comparison reads
#: an env var, so changing it used to flip which rows counted as terminal.
#: Written when an attempt that spends the last of the budget fails, when the
#: failure is one no retry can fix (TERMINAL_ERRORS), and by the SQL claim's
#: reaper for a row whose final attempt died holding its lease. Only a forced
#: re-index (the admin endpoint) takes a row out of it.
EXHAUSTED = "exhausted"

#: Statuses a claim may take a row from. `indexing` is deliberately absent: it
#: is only reclaimable once its lease has expired, which the SQL claim and the
#: forced claim each check against the lease itself.
_RECLAIMABLE = (PENDING, PARTIAL, FAILED)

INDEX_MAX_ATTEMPTS = int(os.getenv("INDEX_MAX_ATTEMPTS", "3"))
INDEX_LEASE_SECONDS = int(os.getenv("INDEX_LEASE_SECONDS", "600"))

#: Passes over rag_service within ONE attempt, with a sleep before each retry.
#: Kept short: this runs in a background thread and the sweeper re-drives
#: whatever is still short after it, bounded by INDEX_MAX_ATTEMPTS.
_INLINE_TRIES = 3
_EMBED_FAILED = "embed_failed"  # the error of a try that landed short with no reason given
_SCORE_DECIMALS = 4  # decimals a relevance score is reported to
_DEFAULT_CATEGORY = "other"  # the chunking category of a row with none
_TABLE = "documents"
_BACKOFF_SECONDS = (1, 4)

#: Failures no retry can fix. Recorded EXHAUSTED at once, so they stay
#: visible on the admin list and the sweeper never claims them again.
_NO_TEXT = "no_extracted_text"
_NO_CHUNKS = "no_chunks"
NO_COURSE = "no_course"  # public: a move re-files such a row (services/documents/library.py)
_NO_COURSE = NO_COURSE
TERMINAL_ERRORS = frozenset({_NO_TEXT, _NO_CHUNKS, _NO_COURSE})

#: Spec §13 A128: the attempt found the embeddings breaker already open, so it
#: made no embed call. The PROCESS's outage, not the document's failure: the
#: row is put back as the attempt found it (no attempt spent, nothing
#: terminal) and the sweeper re-drives it once the breaker closes. An attempt
#: whose OWN calls failed and opened the breaker is spent as usual — so a
#: document whose content makes the service fail still runs out of attempts,
#: UNLESS the failure was an outage of the account (auth or billing, Trov #162:
#: a 402 from depleted Gemini Prepay credits). That says nothing about the
#: document, so it defers the same way, the half-open trial's failure included.
EMBEDDINGS_UNAVAILABLE = "embeddings_unavailable"


class IndexOutcome(NamedTuple):
    status: str
    chunk_count: int = 0
    #: An error CLASS (e.g. 'TypeError') or a fixed code ('no_extracted_text').
    #: Never an exception message: this is stored in plaintext and shown on an
    #: admin list, and a message can quote the document.
    error: str | None = None


@runs_as_service  # #115: owns the documents.index_* lease columns and writes shared course_chunks
def index_document(
    doc_id: str, *, force: bool = False, claimed: bool = False
) -> IndexOutcome:
    """Index one stored document, recording the outcome on its row.

    `claimed=True` means the caller already claimed the row through
    `claim_documents_for_indexing` (the sweeper), which set it `indexing` and
    spent an attempt. Every other caller leaves it False and this function
    claims the row itself — so every attempt is exactly one claim and one
    increment whoever drove it, which is what bounds a document that crashes
    the worker to INDEX_MAX_ATTEMPTS instead of retrying it forever.

    `force=True` (the admin endpoint) re-drives a row whatever its status,
    including `indexed`, and resets its budget — but never takes a row whose
    lease is still live, since that row is being indexed right now.
    """
    row = _load(doc_id)
    if row is None:
        return IndexOutcome(FAILED, error="no_such_document")

    # Code can ship ahead of its migration. Without the status columns this
    # indexes exactly as it did before #482, rather than silently not indexing
    # — which is what #629's code-ahead-of-migration window did to retrieval.
    tracking = "index_status" in row
    # The row as it stood before this call touched it (a sweeper-claimed row
    # is already past its claim). Needed to undo a re-drive that did nothing.
    prior = {
        col: row.get(col)
        for col in ("index_status", "index_attempts", "index_error",
                    "index_chunk_count", "index_leased_at")
    }
    first_attempt = (
        not claimed and not force
        and prior["index_status"] == PENDING and not prior["index_attempts"]
    )

    # The lease this attempt holds. Every write that records its outcome is
    # conditional on it, so an attempt that outlived its lease — and whose row
    # another attempt has since claimed — cannot overwrite the newer result.
    lease = row.get("index_leased_at") if claimed else None

    if tracking and not claimed:
        status = row.get("index_status")
        if not force:
            if status in (INDEXED, SKIPPED):
                return IndexOutcome(status, row.get("index_chunk_count") or 0)
            if status == EXHAUSTED:
                return IndexOutcome(status, row.get("index_chunk_count") or 0,
                                    row.get("index_error"))
            if (row.get("index_attempts") or 0) >= INDEX_MAX_ATTEMPTS:
                return IndexOutcome(status, error=row.get("index_error"))
        lease = _claim_one(row, force=force)
        if lease is None:
            return IndexOutcome(INDEXING)

    was_recovery = claimed or row.get("index_status") in (PARTIAL, FAILED, EXHAUSTED)
    try:
        outcome = _run(row)
    except Exception as exc:
        # The claim has already spent this attempt and set a lease. Anything
        # that escaped here would skip _finish and _report, leaving the row in
        # 'indexing' with no error class — and, once the budget was spent,
        # there for good. So every failure is recorded, whatever raised it.
        logger.exception("[RAG] indexing doc %s failed", doc_id)
        outcome = IndexOutcome(FAILED, error=type(exc).__name__)

    # Spec §13 A128: no embed call went out — the breaker was already open.
    deferred = outcome.error == EMBEDDINGS_UNAVAILABLE

    # `_load` refused a deleted row, but only at the start: a delete that
    # lands while this attempt embeds still sees its chunks arrive after the
    # delete path withdrew what was there (#758). The sources this attempt
    # wrote are already in the ledger, so whichever of the two runs second
    # sees the other's effect — the same ordering argument as rag_service's
    # post-index consent reconcile. A deferred attempt wrote nothing, unless an
    # account outage (Trov #162) stopped it after some batches had landed.
    wrote = not deferred or outcome.chunk_count > 0
    gone = (outcome.status != SKIPPED and wrote
            and _deleted_since_load(doc_id, row.get("offering_id")))
    if gone == MOVED:
        # A move while this attempt indexed: it wrote to the course the
        # document LEFT. Fence those writes — withdraw that partition only
        # (the new course's index may be writing its own meanwhile).
        logger.info("[RAG] doc %s moved while it indexed — withdrawing the old course's chunks", doc_id)
        _withdraw_moved(doc_id, row["user_id"], row.get("offering_id"))
    elif gone:
        logger.info(
            "[RAG] doc %s was deleted while it indexed — withdrawing its chunks",
            doc_id,
        )
        withdraw_document_chunks(doc_id, row["user_id"])

    # What the row records: the attempt's own result, unless that spent the
    # last of the budget or can never succeed — then the terminal state. The
    # event below keeps reporting the attempt's result (failed | partial).
    stored = (
        outcome if deferred
        else _terminal_if_spent(outcome, _attempt_number(row, claimed=claimed, force=force))
    )

    if tracking:
        if (outcome.status == SKIPPED and not first_attempt) or deferred:
            # `skipped` describes this PROCESS (embedding is off here), not the
            # document. Recorded on a re-drive it would be terminal: the row
            # would leave the sweeper's queue, the admin list and the backfill's
            # default targets — so a backfill run from a shell still holding the
            # E2E function-mode export would move every unfinished document out
            # of every recovery path. Only a never-attempted upload records it.
            # A deferred attempt (A128) describes the process too — its outage —
            # and is put back on EVERY attempt, a first one included: recorded,
            # it would spend the document's budget on an outage it never met.
            _restore(doc_id, prior, claimed=claimed, lease=lease)
        else:
            _finish(doc_id, stored, lease=lease)
    if deferred:
        # The breaker reported the outage once (its own event); one
        # rag.index_failed per deferred upload or sweep would only repeat it.
        logger.info(
            "[RAG] doc %s not indexed: the embeddings breaker is open — left "
            "as it was for the sweeper (no attempt spent)", doc_id,
        )
    else:
        _report(row, outcome, was_recovery=was_recovery, tracking=tracking,
                claimed=claimed, force=force)
    return stored if tracking else outcome


# ── the job queue (#116) ────────────────────────────────────────────────────

#: Job type that runs `index_document` on the worker (`python -m worker`).
DOCUMENT_INDEX_JOB = "document.index"


#: A document back in the indexing queue: ``pending``, a fresh attempt
#: budget, no lease, no error (`requeue_document`; a course move writes the
#: same with the move, services/documents/library.py).
REQUEUE_COLUMNS = {
    "index_status": PENDING,
    "index_attempts": 0,
    "index_leased_at": None,
    "index_error": None,
}


@runs_as_service  # #115: index_* are this module's columns, not granted to `authenticated`
async def requeue_document(doc_id: str, user_id: str) -> None:
    """Put one of ``user_id``'s documents back in the indexing queue:
    ``pending``, a fresh attempt budget, no lease, no error.

    For a document coming back out of the Trash (``library.restore_document``),
    whose chunks the delete withdrew. The caller has already checked that the
    student owns the row; the ``user_id`` filter keeps this to that row anyway.
    """
    await table("documents").aupdate(
        dict(REQUEUE_COLUMNS),
        filters={"id": f"eq.{doc_id}", "user_id": f"eq.{user_id}"},
        prefer_return_minimal=True,
    )


def schedule_document_index(doc_id: str, user_id: str | None = None) -> None:
    """The upload paths' first indexing attempt for a freshly stored document.

    `jobs_queue` off for `user_id` (the uploader; the default): calls
    ``index_document(doc_id)`` right here, exactly as the upload post-rolls
    did before #116.

    On: enqueues a ``document.index`` job (dedupe key per document) and
    returns. The worker's handler calls the same ``index_document``, which
    claims the row itself, so the job and the lifespan sweeper
    (services/index_sweeper.py, which still drains every uploader's
    unfinished rows) can never index one document twice: whichever claims
    the row first runs, the other sees it held (``indexing``) or finished
    and does nothing, and every attempt either one makes spends the same
    INDEX_MAX_ATTEMPTS budget — an ``exhausted`` row stays exhausted. If the
    enqueue fails (the jobs migration not applied, PostgREST down) the
    attempt runs inline instead, so turning the flag on never skips one.
    """
    if flag_on(jobs.JOBS_QUEUE_FLAG, user_id):
        try:
            jobs.enqueue(
                DOCUMENT_INDEX_JOB,
                {"doc_id": doc_id},
                dedupe_key=f"{DOCUMENT_INDEX_JOB}:{doc_id}",
            )
            return
        except Exception:
            logger.warning(
                "[RAG] enqueue failed for doc %s; indexing inline", doc_id, exc_info=True,
            )
    index_document(doc_id)


@jobs.job_handler(DOCUMENT_INDEX_JOB)
def _run_document_index_job(payload: dict) -> None:
    """Worker side of ``schedule_document_index``: the upload's FIRST attempt,
    moved off the request. ``index_document`` claims the row through the same
    compare-and-swap every non-sweeper caller uses (``claimed=False``: this job
    did not go through ``claim_documents_for_indexing``, which hands out ANY
    due row, not this one), and records the outcome on the row itself.

    The job completes whatever that outcome is. A ``failed``/``partial`` row
    is re-driven by the sweeper, exactly as after an inline first attempt: its
    claim waits INDEX_LEASE_SECONDS between attempts, where a queue retry
    (30 s, 60 s, ...) would spend the row's whole INDEX_MAX_ATTEMPTS budget on
    one brief embedding outage. An ``indexing`` answer means another caller
    (the sweeper, an admin force) holds the row and will record it. Only an
    exception — the row unreadable, PostgREST down — fails the job, and the
    queue retries that.
    """
    doc_id = (payload or {}).get("doc_id")
    if not isinstance(doc_id, str) or not doc_id:
        raise jobs.PermanentJobError("document.index: payload has no doc_id")
    outcome = index_document(doc_id)
    logger.info("[RAG] document.index job for doc %s: %s", doc_id, outcome.status)


# ── reading the row ─────────────────────────────────────────────────────────


def _load(doc_id: str) -> dict | None:
    # `*`, not a column list: a named column that the migration has not added
    # yet would 400 the read, and the whole point of `tracking` above is that
    # an environment without those columns keeps indexing.
    rows = table(_TABLE).select(
        "*", filters={"id": f"eq.{doc_id}", "deleted_at": "is.null"}, limit=1,
    )
    return rows[0] if rows else None


def _deleted_since_load(doc_id: str, offering_id: str | None = None) -> bool | str:
    """Whether the row is gone or soft-deleted now: True. Or, when the row is
    live but filed under another course than ``offering_id`` (a move while
    this attempt indexed, services/documents/library.py): MOVED. Else False.
    A failed read says False: retrieval refuses chunks whose every source is
    deleted anyway, and the move withdraws the old partition again after its
    own write."""
    try:
        rows = table(_TABLE).select(
            "deleted_at,offering_id", filters={"id": f"eq.{doc_id}"}, limit=1,
        )
    except Exception:
        logger.warning("[RAG] could not re-check doc %s for deletion", doc_id,
                       exc_info=True)
        return False
    if not rows or rows[0].get("deleted_at") is not None:
        return True
    if "offering_id" in rows[0] and rows[0].get("offering_id") != offering_id:
        return MOVED
    return False


#: `_deleted_since_load`'s answer for a document moved while it indexed.
MOVED = "moved"


def _withdraw_moved(doc_id: str, user_id: str, offering_id: str | None) -> None:
    """The moved document's chunks in the partition of ``offering_id`` (the
    course it left), when that is not the partition it is in now (the same
    rule as the move's, `library._refile_plan`). Never raises: logged; the move re-withdraws after its
    write, and a later index of the document repeats this fence."""
    try:
        old = _course_partition(offering_id)
        if not old[0] or old == _course_partition(_current_offering(doc_id)):
            # The same partition (another term of the course, or a course
            # sharing its code): the chunks are where the document is now.
            return
        withdraw_moved_document_chunks(doc_id, user_id, old[0])
    except Exception:
        logger.error("[RAG] withdrawing moved doc %s's old chunks FAILED", doc_id, exc_info=True)


def _current_offering(doc_id: str) -> str | None:
    """The document's offering now (raises on a failed read)."""
    rows = table(_TABLE).select("offering_id", filters={"id": f"eq.{doc_id}"}, limit=1) or []
    return rows[0].get("offering_id") if rows else None


def partition_for_offering(offering_id: str | None) -> tuple[str | None, bool]:
    """(the chunk partition a document filed under ``offering_id`` indexes
    into, whether that course is a student's typed one): what decides whether
    moving a document between courses needs its chunks moved too
    (services/documents/library.py)."""
    return _course_partition(offering_id)


def _course_partition(offering_id: str | None) -> tuple[str | None, bool]:
    """(the partition chunks are indexed under, whether the course is a
    student's owned one), via the offering. The partition is
    `custom_courses.chunk_partition`'s: the course code, or ``custom:<id>``
    for an owned course; the course id when a catalog row has no code."""
    course_id = offering_course_id(offering_id) if offering_id else None
    if not course_id:
        return None, False
    rows = table("courses").select(
        PARTITION_COLUMNS, filters={"id": f"eq.{course_id}"}, limit=1,
    )
    if not rows:
        return course_id, False
    return (chunk_partition(rows[0]) or course_id), bool(rows[0].get("owner_user_id"))


# ── the claim ───────────────────────────────────────────────────────────────


def _utc(dt: datetime) -> str:
    # 'Z', not '+00:00': this value also travels inside a PostgREST `or=(...)`
    # filter, where an unencoded '+' would read as a space.
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def _claim_one(row: dict, *, force: bool) -> str | None:
    """Take the row for this attempt; the lease it set, or None if another
    caller has the row.

    A compare-and-swap on `index_attempts`: two claimers that both read N
    cannot both win, because the loser's `index_attempts=eq.N` no longer
    matches once the winner has written N+1.
    """
    now = datetime.now(timezone.utc)
    attempts = row.get("index_attempts") or 0
    filters = {"id": f"eq.{row['id']}", "index_attempts": f"eq.{attempts}"}
    if force:
        cutoff = _utc(now - timedelta(seconds=INDEX_LEASE_SECONDS))
        filters["or"] = f"(index_status.neq.{INDEXING},index_leased_at.lt.{cutoff})"
        next_attempts = 1
    else:
        filters["index_status"] = f"in.({','.join(_RECLAIMABLE)})"
        next_attempts = attempts + 1
    lease = _utc(now)
    won = table(_TABLE).update(
        {
            "index_status": INDEXING,
            "index_leased_at": lease,
            "index_attempts": next_attempts,
            "index_error": None,
        },
        filters=filters,
    )
    return lease if won else None


# ── the work ────────────────────────────────────────────────────────────────


def _is_transient(exc: Exception) -> bool:
    """Worth retrying: a transport failure, or PostgREST saying 429 / 5xx.

    Embed failures never reach here — rag_service swallows them per batch and
    reports a short count instead, which `_run` retries on. What does reach
    here is the upsert and the ledger write. Anything else — a TypeError like
    #628, a 400 from a constraint — is a bug, and retrying a bug only burns
    rate limit and delays the error.
    """
    if isinstance(exc, httpx.TransportError):
        return True
    if isinstance(exc, httpx.HTTPStatusError):
        code = exc.response.status_code
        return code == 429 or code >= 500
    return False


class _Prepared(NamedTuple):
    """What `_run` indexes, once the deterministic checks passed."""

    text: str
    category: str
    chunks: list[str]
    course_code: str
    #: A student's owned course (services/custom_courses.py): always private.
    owned: bool = False


def _prepared(row: dict) -> _Prepared | IndexOutcome:
    """The row's text, category, chunks and course code, or the FAILED outcome
    of the first deterministic check it fails (no outage changes these)."""
    doc_id = row["id"]
    stored = row.get("extracted_text")
    if not stored:
        return IndexOutcome(FAILED, error=_NO_TEXT)
    try:
        # STRICT, not decrypt_if_present: that falls back to the raw value, so
        # a process holding the wrong ENCRYPTION_KEY would chunk the base64
        # ciphertext and index it as course material. extracted_text has been
        # encrypted since the column was added (0030); there is no legacy
        # plaintext to tolerate.
        text = decrypt(stored, bind=bind(_TABLE, "extracted_text", doc_id))
    except Exception:
        logger.warning(
            "[RAG] extracted_text for doc %s does not decrypt under this "
            "process's ENCRYPTION_KEY — not indexing it", doc_id,
        )
        return IndexOutcome(FAILED, error="decrypt_failed")
    if not text.strip():
        return IndexOutcome(FAILED, error=_NO_TEXT)

    category = row.get("category") or _DEFAULT_CATEGORY
    chunks = chunk_for_category(text, category)
    if not chunks:
        return IndexOutcome(FAILED, error=_NO_CHUNKS)

    course_code, owned = _course_partition(row.get("offering_id"))
    if course_code is None:
        return IndexOutcome(FAILED, error=_NO_COURSE)
    return _Prepared(text, category, chunks, course_code, owned)


def _run(row: dict) -> IndexOutcome:
    doc_id = row["id"]
    prepared = _prepared(row)
    if isinstance(prepared, IndexOutcome):
        return prepared
    text, category, chunks, course_code, owned = prepared

    user_id = row["user_id"]
    # Reproduced from what was stored, never re-decided: re-running the
    # classifier would let a non-deterministic model change a settled privacy
    # decision. A row from before #482 has no stored confidence and passes
    # None, which resolves PRIVATE — CLAUDE.md's rule for every unknown
    # answer. It is never invented as 1.0: `shareability` holds the
    # classifier's raw label, not a gated one, so assuming confidence would
    # publish a document the live upload path kept private.
    #
    # The share screen likewise: the reason stored at upload, OR a fresh
    # screen of the text being indexed (services/share_screen.py). Either
    # one holding the document keeps it private, so neither a loosened rule
    # nor a row from before the column existed can publish it.
    visibility = decide_visibility(
        user_id,
        shareability=row.get("shareability"),
        confidence=row.get("shareability_confidence"),
        screen=screen_from_stored(row.get("share_block_reason"), text),
        private_course=owned,
        # Provenance (grounding audit F6): `_load` reads `*`, so the row
        # carries documents.source (20261212223706_mcp_connect.sql). `mcp`
        # is private.
        source=row.get("source"),
    )
    if visibility == PRIVATE and _feeds_shared_chunks(doc_id):
        # A re-index that now decides PRIVATE (a share-screen rule added since,
        # a stored shareability or confidence that no longer passes) writes its
        # chunks under the private id namespace, which never meets the shared
        # ids an earlier index wrote. Without this the old shared copy stays in
        # every classmate's retrieval, so the tighter decision never applies.
        # Withdraw first, as a deletion does: this uploader's contributions
        # leave the pool, rows nobody else holds are deleted, and a row a
        # classmate also uploaded stays theirs. The index below then writes
        # the private copy back.
        withdraw_document_chunks(doc_id, user_id)

    # Spec §13 A128: the breaker is already open, so every embed call would be
    # refused — the process's outage, never this document's failure. Checked
    # after the deterministic checks above, which no outage changes.
    if embedding_blocked():
        return IndexOutcome(FAILED, error=EMBEDDINGS_UNAVAILABLE)

    tried = _index_with_retries(
        doc_id, course_code, user_id, chunks, visibility=visibility, category=category
    )
    if isinstance(tried, IndexOutcome):
        return tried
    best, error = tried

    landed = best.upserted if best is not None else 0
    if error == EMBEDDINGS_UNAVAILABLE:
        # Trov #162: an account outage (auth, billing) stopped the attempt, so it is
        # deferred like an open breaker, whatever already landed. No relevance
        # score: its embed call would only be refused.
        return IndexOutcome(PARTIAL if landed else FAILED, landed, EMBEDDINGS_UNAVAILABLE)
    if landed:
        _observe_course_relevance(
            doc_id, course_code, user_id, category,
            decrypt_if_present(row.get("summary"), bind=bind(_TABLE, "summary", doc_id)) or "",
            chunks[0],
        )
    if best is not None and error is None and landed >= best.total:
        return IndexOutcome(INDEXED, landed)
    return IndexOutcome(PARTIAL if landed else FAILED, landed, error or _EMBED_FAILED)


def _index_with_retries(
    doc_id: str, course_code: str, user_id: str, chunks: list[str], *, visibility, category: str
):
    """Up to _INLINE_TRIES index attempts: (the best try, its error), or the
    SKIPPED outcome when the seam turned embedding off.

    The best try, not the last: chunk ids are content-addressed, so whatever
    ANY try upserted is in course_chunks now, and the best count is the
    honest lower bound on what retrieval is serving."""
    best = None
    error: str | None = None
    for attempt in range(_INLINE_TRIES):
        if attempt:
            time.sleep(_BACKOFF_SECONDS[min(attempt - 1, len(_BACKOFF_SECONDS) - 1)])
        try:
            result = index_document_chunks_detailed(
                course_code, doc_id, user_id, chunks,
                visibility=visibility, category=category,
            )
        except Exception as exc:
            if _is_transient(exc) and attempt < _INLINE_TRIES - 1:
                logger.warning(
                    "[RAG] transient failure indexing doc %s (try %d/%d): %s",
                    doc_id, attempt + 1, _INLINE_TRIES, type(exc).__name__,
                )
                continue
            # Not `return FAILED` outright: an earlier try may already have
            # landed chunks, and reporting nothing would misstate the row.
            logger.exception("[RAG] indexing doc %s failed", doc_id)
            error = type(exc).__name__
            break

        # Every try, not just the best: ids are content-addressed, so what any
        # try upserted is live now and must be findable when the document is
        # deleted (#758).
        record_sources(getattr(result, "chunk_ids", ()), doc_id)
        _queue_quiz_v2_profiles(getattr(result, "chunk_ids", ()),
                                doc_id=doc_id, user_id=user_id)
        if result.embedding_disabled:
            # #439: the seam turned embedding off (every function-mode run).
            # rag_service owns that rule; this only records it as the designed
            # no-op it is, so no log line has to be allowlisted to keep the
            # E2E logscan oracle quiet.
            return IndexOutcome(SKIPPED)
        if best is None or result.upserted > best.upserted:
            best = result
        if result.upserted >= result.total:
            error = None
            break
        error = result.embed_error or _EMBED_FAILED
        logger.warning(
            "[RAG] doc %s indexed %d/%d chunks (try %d/%d)",
            doc_id, result.upserted, result.total, attempt + 1, _INLINE_TRIES,
        )
        if getattr(result, "embedding_unavailable", False) or embedding_blocked():
            # A128: the breaker opened during this attempt (this document's
            # own calls may have opened it), so another try would only be
            # refused: the attempt ends here, spent, and the sweeper re-drives
            # the document once the breaker closes — no sleep, no hot retry.
            # Trov #162: an account outage (auth, billing) is not the
            # document's doing, so that attempt is deferred, not spent.
            if getattr(result, "embedding_outage", False):
                error = EMBEDDINGS_UNAVAILABLE
            break
    return best, error


def _queue_quiz_v2_profiles(chunk_ids, *, doc_id: str, user_id: str) -> None:
    """Quiz v2 §16.1: one `quiz_v2.profile_chunk` job per chunk just written.

    Here rather than in the quiz, because this is the moment a chunk exists
    and its text is known. The planner's fit rules need to know what each
    chunk can be ASKED about, and asking a model that per quiz would mean
    re-reading the same lecture notes for every student every session.

    Never raises and never blocks the index: a queue that is down must not
    fail a student's upload, and an unprofiled chunk only means its concept
    routes to `general` — a worse quiz, not a broken one. Whatever a run
    leaves behind, `scripts/backfill_chunk_profiles.py` picks up.
    """
    if not chunk_ids:
        return
    try:
        from services.quiz_v2_profile_jobs import enqueue_for_chunks

        # The course is worked out by the job from the chunk's document; here
        # the uploader is what matters, because the profile's llm_usage is
        # attributed to them.
        enqueue_for_chunks([str(c) for c in chunk_ids], user_id=user_id)
    except Exception:  # noqa: BLE001 - never fail an upload for a profile
        logger.warning("[RAG] could not queue chunk profiles for doc %s",
                       doc_id, exc_info=True)


#: Ids per `in.(…)` read, as in services/chunk_visibility.py (quoted sha256 ids).
_ID_BATCH = 50


def _feeds_shared_chunks(doc_id: str) -> bool:
    """Whether any SHARED course_chunks row came from this document: through
    the source ledger (#758), or `doc_id` on the row itself for rows written
    before the ledger. A failed read answers yes, so the caller withdraws: the
    safe direction, since the index right after writes the private copy back."""
    try:
        if table("course_chunks").select(
            "id", filters={"doc_id": f"eq.{doc_id}", "visibility": "eq.shared"}, limit=1,
        ):
            return True
        ids = [
            r["chunk_id"]
            for r in table("course_chunk_sources").select(
                "chunk_id", filters={"doc_id": f"eq.{doc_id}"},
            ) or []
            if r.get("chunk_id")
        ]
        for i in range(0, len(ids), _ID_BATCH):
            if table("course_chunks").select(
                "id",
                filters={
                    "id": f"in.({','.join(ids[i:i + _ID_BATCH])})",
                    "visibility": "eq.shared",
                },
                limit=1,
            ):
                return True
        return False
    except httpx.HTTPError:
        logger.warning(
            "[RAG] could not tell whether doc %s fed shared chunks; withdrawing", doc_id,
            exc_info=True,
        )
        return True


def _observe_course_relevance(
    doc_id: str, course_code: str, user_id: str, category: str,
    doc_summary: str, first_chunk: str,
) -> None:
    """Record how on-topic an indexed upload is for its course. OBSERVE-ONLY (#628).

    This was a gate: below 0.35 the document was dropped from indexing. But it
    never produced a score — it multiplied floats by PostgREST's string form
    of the catalog vector and raised on every catalog course — so 0.35 was
    never calibrated against anything, and it was a raw dot product besides.
    Measured since: cosine against one paragraph of catalog blurb barely
    separates a receipt (0.49) from an on-topic lecture (0.60). So it only
    measures, and it runs AFTER indexing: no outcome here, including a failed
    embed, can keep a document out of retrieval. Whether anything becomes a
    gate again is #641's call, from the `rag.relevance_scored` data.
    """
    sample = "summary" if doc_summary else "first_chunk"
    try:
        score = course_relevance(course_code, doc_summary or first_chunk)
    except Exception:
        logger.warning("[RAG] relevance score failed for doc %s", doc_id, exc_info=True)
        return
    if score is None:
        return
    logger.info("[RAG] doc %s relevance to %s is %.3f (%s)", doc_id, course_code, score, sample)
    log_event(
        "rag.relevance_scored",
        category="usage",
        user_id=user_id,
        payload={
            "doc_id": doc_id,
            "course_id": course_code,
            "category": category,
            # An LLM abstract and a raw first chunk score on different
            # distributions; a threshold needs to know which it is looking at.
            "sample": sample,
            "score": round(score, _SCORE_DECIMALS),
        },
    )


# ── recording the outcome ───────────────────────────────────────────────────


def _held(doc_id: str, lease: str | None) -> dict:
    """Filters that match the row only while this attempt still holds it."""
    return {
        "id": f"eq.{doc_id}",
        "index_leased_at": f"eq.{lease}" if lease is not None else "is.null",
    }


def _write_if_held(doc_id: str, data: dict, lease: str | None, what: str) -> None:
    try:
        written = table(_TABLE).update(data, filters=_held(doc_id, lease))
    except Exception:
        # Only the bookkeeping failed. The row stays 'indexing' until its lease
        # expires, and the sweeper then re-drives it — idempotently, since
        # chunk ids are content-addressed.
        logger.warning("[RAG] could not %s for doc %s", what, doc_id, exc_info=True)
        return
    if not written:
        logger.warning(
            "[RAG] doc %s: this attempt outlived its lease and another attempt "
            "holds the row now — not recording its %s over theirs", doc_id, what,
        )


def _attempt_number(row: dict, *, claimed: bool, force: bool) -> int:
    """The attempt this run is: the sweeper's claim already counted it in the
    row it handed over; an own claim counts it now (a forced one from 1)."""
    before = row.get("index_attempts") or 0
    return before if claimed else (1 if force else before + 1)


def _terminal_if_spent(outcome: IndexOutcome, attempt: int) -> IndexOutcome:
    if outcome.status not in (FAILED, PARTIAL):
        return outcome
    if outcome.error in TERMINAL_ERRORS or attempt >= INDEX_MAX_ATTEMPTS:
        return outcome._replace(status=EXHAUSTED)
    return outcome


def _finish(doc_id: str, outcome: IndexOutcome, *, lease: str | None) -> None:
    # `index_leased_at` is deliberately left as the claim set it. On a
    # finished row it records when the last attempt BEGAN, and the claim
    # function's retry backoff reads it: a failed or partial row waits
    # lease_seconds from then. Clearing it here let `NULLS FIRST` hand a
    # just-failed document straight back to the sweeper in the same pass —
    # three attempts in a few seconds, a whole budget spent on a brief outage.
    data = {
        "index_status": outcome.status,
        "index_chunk_count": outcome.chunk_count,
        "index_error": outcome.error,
    }
    _write_if_held(doc_id, data, lease, f"index outcome {outcome.status!r}")


def _restore(doc_id: str, prior: dict, *, claimed: bool, lease: str | None) -> None:
    """Put the row back as this call found it."""
    if claimed:
        # The SQL claim already overwrote the status and spent an attempt, and
        # neither was real work: back to the queue, attempt refunded.
        # The error goes too: the claim cleared it, and a `pending` row
        # carrying the previous attempt's error class reads as a failure that
        # did not happen (#758).
        data = {
            "index_status": PENDING,
            "index_attempts": max((prior["index_attempts"] or 1) - 1, 0),
            "index_leased_at": None,
            "index_error": None,
        }
    else:
        # Everything as it was, the last real attempt's time included — or the
        # retry backoff would restart from a call that did no work.
        data = {**prior, "index_attempts": prior["index_attempts"] or 0}
    _write_if_held(doc_id, data, lease, "restored index state")


def _report(
    row: dict, outcome: IndexOutcome, *, was_recovery: bool, tracking: bool,
    claimed: bool, force: bool,
) -> None:
    doc_id = row["id"]
    attempts = _attempt_number(row, claimed=claimed, force=force)
    if outcome.status in (FAILED, PARTIAL):
        log_event(
            "rag.index_failed",
            category="error",
            user_id=row.get("user_id"),
            payload={
                "doc_id": doc_id,
                "status": outcome.status,
                "error_type": outcome.error,
                "attempts": attempts,
            },
        )
    elif outcome.status == INDEXED and tracking and was_recovery:
        log_event(
            "rag.index_recovered",
            category="usage",
            user_id=row.get("user_id"),
            payload={
                "doc_id": doc_id,
                "attempts": attempts,
                "chunk_count": outcome.chunk_count,
            },
        )
    logger.info(
        "[RAG] doc %s index outcome: %s (%d chunks%s)",
        doc_id, outcome.status, outcome.chunk_count,
        f", {outcome.error}" if outcome.error else "",
    )
