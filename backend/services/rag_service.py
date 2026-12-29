"""
RAG retrieval service.

Embeds queries and documents with gemini-embedding-001 using the correct
task types (RETRIEVAL_QUERY for queries, RETRIEVAL_DOCUMENT for indexing),
then calls the match_course_chunks Supabase RPC for ANN retrieval. Every
embed call goes through one per-process circuit breaker (spec §13 A128,
`_EmbeddingBreaker`): an outage is reported as a failure, without calling.
"""
import json
import logging
import math
import os
import threading
import time
from typing import NamedTuple

from google import genai
from google.genai import types as genai_types

from agents._providers import model_mode
from db.connection import pg_quote_value, rpc, table
from db.scope import runs_as_service
from services import embedding_cache
from services.chunk_origin import UNKNOWN_ORIGIN, ChunkOrigin
from services.chunk_visibility import SHARED, record_contributors, shared_in_reader_school
from services.encryption import bind, decrypt_if_present, encrypt_if_present
from services.events_service import log_event
from services.rag_context import (  # noqa: F401  (re-export: callers and tests import these from here)
    RAG_CONTEXT_ATTRIBUTION,
    RAG_CONTEXT_SOURCE,
    format_rag_context,
)

logger = logging.getLogger(__name__)

# Bound embedding requests so a stalled Gemini call can't hang quiz/tutor
# grounding indefinitely — retrieve_chunks() runs inline on the request path.
_HTTP_TIMEOUT_MS = 60_000
_EMBED_BATCH = 50  # chunks per embed call (the embeddings API's limit)
_DEFAULT_K = 5  # chunks a retrieval returns by default
_DEFAULT_MIN_SIMILARITY = 0.55  # a retrieved chunk's default similarity floor
_OWNER_READ_TRIES = 2  # tries of the per-uploader cap's owner read before it degrades
_CHUNKS_TABLE = "course_chunks"
_CATALOG_CATEGORY = "catalog"  # the BU course-catalog partition (scripts/ingest_catalog.py)
_EMBED_MODEL = "gemini-embedding-001"
_DOCUMENT_TASK = "RETRIEVAL_DOCUMENT"  # the task type every indexed chunk is embedded under
# The id and dimension live in db/chunk_ids (no SDK import) so the rich
# seed can build chunk rows without importing google-genai; re-exported here —
# `rag_service.chunk_id` stays the name every caller uses.
from db.chunk_ids import EMBED_OUTPUT_DIM as _OUTPUT_DIM  # noqa: E402
from db.chunk_ids import chunk_id  # noqa: E402,F401

# `genai.Client(api_key="")` raises ValueError at construction, so a missing
# GEMINI_API_KEY would break `import main` (routes/quiz.py and routes/learn.py
# both pull this module in) if built eagerly. #439 goes further: the client is
# now built lazily, on first REAL-mode use. `_get_client()` is only ever
# reached from inside an `_embed_*` function AFTER its `model_mode() != "real"`
# gate below, so a non-real run (SAPLING_MODEL_MODE=function — the hermetic
# E2E default, ADR 0019) never constructs a genai.Client and never touches the
# network, instead of constructing one that then degrades by an accidental
# swallowed exception.
#
# #771: a missing GEMINI_API_KEY is NOT latched. It used to build (and keep, for
# the life of the process) a client on "dummy-key-for-import", so a key set
# after the first call was never used and every embed failed upstream. Now a
# keyless call raises `_EmbeddingDisabled` (the same degrade path as non-real
# mode) and builds nothing; the next call reads the key again.
_client: genai.Client | None = None
_client_lock = threading.Lock()


def _get_client() -> genai.Client:
    global _client
    if _client is not None:
        return _client
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not api_key:
        raise _EmbeddingDisabled("embedding skipped: GEMINI_API_KEY is unset")
    with _client_lock:
        if _client is None:
            _client = genai.Client(
                api_key=api_key,
                http_options=genai_types.HttpOptions(timeout=_HTTP_TIMEOUT_MS),
            )
    return _client


def query_embedding_enabled() -> bool:
    """Whether a retrieval now could embed its query at all: real model mode
    and a key set. False is the #439 mode, not a fault: a caller can skip the
    reads it would make before embedding (`retrieve_*` report it as
    `skipped`). The breaker is not consulted: an open one is an outage, which
    the retrieval itself reports as `failed`."""
    return model_mode() == "real" and bool((os.getenv("GEMINI_API_KEY") or "").strip())


class _EmbeddingDisabled(RuntimeError):
    """Raised by the `_embed_*` helpers when `SAPLING_MODEL_MODE != 'real'`.

    Every caller (`retrieve_chunks`, `index_document_chunks`) already wraps
    its embed call in a broad try/except — originally there to swallow a real
    Gemini failure so retrieval/upload degrade gracefully instead of 500ing.
    Raising here reuses that exact same degrade path, so function-mode
    behavior is byte-for-byte identical to what an unlucky real-mode failure
    already produced — except now it happens by design on every run, not by
    accident of a swallowed exception (#439).
    """


def _require_real_mode() -> None:
    if model_mode() != "real":
        raise _EmbeddingDisabled(
            "embedding skipped: SAPLING_MODEL_MODE != 'real' (below-seam RAG "
            "embed path, #439)"
        )


# ── The embeddings circuit breaker (spec §13 A128) ─────────────────────────
#
# Live, 2026-11-07: the dev GEMINI_API_KEY was invalid, so every embed call
# failed `400 API_KEY_INVALID`. Indexing stored 0 chunks, and every tutor turn
# retried retrieval, paid the round trip, logged the same failure and got
# nothing. One per-process breaker now sits in front of every embed call (the
# query side and the indexing side share it): after EMBED_BREAKER_FAILURES
# consecutive failures of the SERVICE (or one OUTAGE-class failure, auth or
# billing, which no retry can fix) it opens, and for EMBED_BREAKER_COOLDOWN_S
# every embed call raises `EmbeddingUnavailable` without touching the network.
# Callers report that as a FAILED retrieval or index, never an empty one. After
# the cooldown exactly one call goes out as a trial (half-open): an answer
# closes the breaker, a failure re-opens it. Each open is logged once and emits
# one `rag.embedding_breaker_open` event.
#
# Trov #162 (2026-12-08 staging, 2026-12-10 prod): the Gemini Prepay balance
# hit $0 and every embed call failed `402 Payment Required`. 402 counted as an
# ordinary failure, and the half-open trial re-raised the real ClientError, so
# each sweep spent one document's attempt on an outage of the ACCOUNT. Now an
# outage-class failure opens the breaker at once AND is raised to the caller as
# `EmbeddingUnavailable` (the real error chained as its cause), so indexing
# defers through the A128 path instead of spending an attempt.

#: Consecutive service failures that open the breaker. † no measured cut-point:
#: three in a row is past a blip (the indexer itself retries a batch 3 times).
EMBED_BREAKER_FAILURES = 3
#: How long an open breaker refuses embed calls before its one trial. † five
#: minutes — the index sweeper's default interval, so a stuck key costs one
#: trial call (and one event) per sweep instead of a call per turn.
EMBED_BREAKER_COOLDOWN_S = 300.0

#: HTTP statuses that say the KEY is the problem, not the request.
_AUTH_CODES = frozenset({401, 403})
_AUTH_STATUSES = frozenset({"UNAUTHENTICATED", "PERMISSION_DENIED"})
#: google.rpc.ErrorInfo reasons on a 400 that are about the key, not the input.
_AUTH_REASONS = frozenset({
    "API_KEY_INVALID", "API_KEY_EXPIRED", "API_KEY_SERVICE_BLOCKED",
    "API_KEY_HTTP_REFERRER_BLOCKED", "API_KEY_IP_ADDRESS_BLOCKED",
})
#: Billing: the ACCOUNT cannot pay (Trov #162). Depleted Gemini Prepay credits
#: answer `402` ("Your prepayment credits are depleted."; Google answered 429
#: RESOURCE_EXHAUSTED with the same message before it moved them to 402), and a
#: Cloud project with billing off answers 403 with an ErrorInfo reason. No
#: retry fixes either until someone tops up or re-enables billing.
_BILLING_CODES = frozenset({402})
_BILLING_STATUSES = frozenset({"PAYMENT_REQUIRED", "Payment Required"})
_BILLING_REASONS = frozenset({"BILLING_DISABLED", "BILLING_NOT_ACTIVE"})
_BILLING_MESSAGES = ("prepayment credits are depleted",)
#: Breaker-open reasons that are an outage of the account (the key or its
#: billing), not of the service or of one request: an embed call that fails
#: this way, or is refused while the breaker is open for it, is raised as
#: `EmbeddingUnavailable` with `outage` set, and indexing defers on it.
OUTAGE_REASONS = frozenset({"auth", "billing"})
#: Statuses that are THIS request's own problem (an oversized or malformed
#: input): the service answered, so it is up. One bad document must never open
#: the breaker for every student's retrieval.
_REQUEST_CODES = frozenset({413})
_REQUEST_STATUSES = frozenset({"INVALID_ARGUMENT"})


class EmbeddingUnavailable(RuntimeError):
    """Raised by the embed helpers while the breaker is open (spec §13 A128),
    and in place of an outage-class failure (auth or billing, Trov #162), with
    the real error chained as `__cause__`.

    Not `_EmbeddingDisabled`: that one is a configured mode (function mode, no
    key) and reads as "skipped"; this one is an outage, and every caller
    reports it as a FAILURE — `Retrieval.failed`, `ChunkIndexResult.
    embedding_unavailable` — so nothing downstream mistakes it for an empty
    result.

    `reason` is why the breaker is open (`auth` | `billing` | `failures`, the
    event's values), or None when nothing says. `outage` is True for an
    account outage (OUTAGE_REASONS): indexing defers on it, where a breaker
    opened by this document's own failures still spends the attempt."""

    def __init__(self, message: str, *, reason: str | None = None) -> None:
        super().__init__(message)
        self.reason = reason

    @property
    def outage(self) -> bool:
        return self.reason in OUTAGE_REASONS


def _error_reasons(exc: BaseException) -> set[str]:
    """The google.rpc.ErrorInfo `reason`s of a google-genai APIError (its
    `details` is the response JSON: {"error": {"details": [{"reason": …}]}})."""
    details = getattr(exc, "details", None)
    error = details.get("error", details) if isinstance(details, dict) else None
    entries = error.get("details") if isinstance(error, dict) else None
    return {
        d["reason"] for d in entries or () if isinstance(d, dict) and isinstance(d.get("reason"), str)
    }


def auth_failure(exc: BaseException) -> bool:
    """An auth-class failure: the key is invalid, expired or not allowed. No
    retry can fix it, so it opens the breaker at once."""
    code = getattr(exc, "code", None)
    if code in _AUTH_CODES or getattr(exc, "status", None) in _AUTH_STATUSES:
        return True
    if code == 400 and _error_reasons(exc) & _AUTH_REASONS:
        return True
    # A wrapped error keeps only the message: the reason survives in its text.
    return "API_KEY_INVALID" in str(exc)


def billing_failure(exc: BaseException) -> bool:
    """A billing failure: the account cannot pay (Trov #162). No retry can fix
    it until it is topped up, so it opens the breaker at once."""
    code = getattr(exc, "code", None)
    if code in _BILLING_CODES or getattr(exc, "status", None) in _BILLING_STATUSES:
        return True
    if _error_reasons(exc) & _BILLING_REASONS:
        return True
    # Google's fixed text, never student input; a wrapped error keeps only it.
    text = str(exc).lower()
    return any(m in text for m in _BILLING_MESSAGES)


def outage_reason(exc: BaseException) -> str | None:
    """`billing` | `auth` for an outage-class failure (OUTAGE_REASONS), else
    None. Billing first: a project with billing off answers 403, which would
    otherwise read as the key."""
    if billing_failure(exc):
        return "billing"
    if auth_failure(exc):
        return "auth"
    return None


def _request_failure(exc: BaseException) -> bool:
    """The service refused THIS request's input (and not its key or billing)."""
    if outage_reason(exc):
        return False
    code = getattr(exc, "code", None)
    return code in _REQUEST_CODES or (
        code == 400 and getattr(exc, "status", None) in _REQUEST_STATUSES
    )


class _EmbeddingBreaker:
    """Per-process and thread-safe: request threads, the indexing post-roll
    and the sweeper all embed through it. `clock` is monotonic seconds."""

    def __init__(self, clock=time.monotonic) -> None:
        self._clock = clock
        self._lock = threading.Lock()
        self._failures = 0  # consecutive service failures
        self._open_until: float | None = None  # None = closed
        self._reason: str | None = None  # why it is open: auth | billing | failures
        self._trial = False  # the half-open trial call is in flight

    def before_call(self) -> None:
        """Let a call go out, or raise `EmbeddingUnavailable`. Past the
        cooldown the FIRST caller becomes the trial; the rest wait for it."""
        with self._lock:
            if self._open_until is None:
                return
            if self._trial or self._clock() < self._open_until:
                raise EmbeddingUnavailable(
                    "embedding skipped: the embeddings breaker is open (spec §13 A128)",
                    reason=self._reason,
                )
            self._trial = True

    def succeeded(self) -> None:
        """The service answered: close (a trial that came back closes it)."""
        with self._lock:
            was_open = self._open_until is not None
            self._failures, self._open_until, self._trial = 0, None, False
            self._reason = None
        if was_open:
            logger.info("[RAG] embeddings answered again — the breaker is closed")

    def failed(self, exc: BaseException) -> None:
        """A call failed. A request-specific refusal proves the service is up;
        anything else counts toward the threshold, and an outage-class failure
        (auth or billing) or a failed trial opens the breaker at once."""
        if _request_failure(exc):
            self.succeeded()
            return
        outage = outage_reason(exc)
        with self._lock:
            trial, self._trial = self._trial, False
            if self._open_until is not None and not trial:
                return  # already open: a call that began before it opened
            self._failures += 1
            if not (outage or trial or self._failures >= EMBED_BREAKER_FAILURES):
                return
            self._open_until = self._clock() + EMBED_BREAKER_COOLDOWN_S
            self._reason = reason = outage or "failures"
            failures = self._failures
        self._report_open(exc, reason=reason, trial=trial, failures=failures)

    def blocked(self) -> bool:
        """Whether a call now would be refused: open inside its cooldown, or
        past it with the trial still in flight."""
        with self._lock:
            return self._open_until is not None and (
                self._trial or self._clock() < self._open_until
            )

    def state(self) -> str:
        """closed | open | half_open (the cooldown is over; the next call, or
        the one in flight, is the trial)."""
        with self._lock:
            if self._open_until is None:
                return "closed"
            return "open" if self._clock() < self._open_until else "half_open"

    def reset(self) -> None:
        """Closed, no failures (tests; never called by the app)."""
        with self._lock:
            self._failures, self._open_until, self._trial = 0, None, False
            self._reason = None

    @staticmethod
    def _report_open(exc: BaseException, *, reason: str, trial: bool, failures: int) -> None:
        """Once per open: one WARNING and one event. The class, status and
        ErrorInfo reasons only — never the message, which can quote input."""
        code = getattr(exc, "code", None)
        reasons = sorted(_error_reasons(exc))
        logger.warning(
            "[RAG] embeddings breaker OPEN for %.0fs: %s (%s%s) after %d consecutive "
            "failure(s)%s — retrieval and indexing report failed, without calling, "
            "until a trial call answers",
            EMBED_BREAKER_COOLDOWN_S,
            type(exc).__name__,
            code if code is not None else "no status",
            f", {','.join(reasons)}" if reasons else "",
            failures,
            _OPEN_NOTES.get(reason, ""),
        )
        log_event(
            "rag.embedding_breaker_open",
            category="error",
            payload={
                "reason": reason,
                "trial": trial,
                "error_type": type(exc).__name__,
                "status_code": code if isinstance(code, int) else None,
                "failures": failures,
                "cooldown_s": int(EMBED_BREAKER_COOLDOWN_S),
            },
        )


#: The WARNING's note per outage-class open reason.
_OPEN_NOTES = {
    "auth": " (auth-class: no retry can fix it)",
    "billing": " (billing: the account cannot pay; no retry can fix it until it is topped up)",
}

_BREAKER = _EmbeddingBreaker()


def embedding_blocked() -> bool:
    """Whether an embed call now would be refused by the breaker (the index
    sweeper backs off on this instead of claiming documents it cannot index)."""
    return _BREAKER.blocked()


def embedding_breaker_state() -> str:
    """closed | open | half_open."""
    return _BREAKER.state()


def reset_embedding_breaker_for_tests() -> None:
    _BREAKER.reset()


def _embed(contents: list[str], task_type: str):
    """One embed_content call, behind the #439 seam and the A128 breaker."""
    _require_real_mode()
    client = _get_client()  # keyless → _EmbeddingDisabled: a mode, never a failure
    _BREAKER.before_call()
    try:
        resp = client.models.embed_content(
            model=_EMBED_MODEL,
            contents=contents,
            config=genai_types.EmbedContentConfig(
                output_dimensionality=_OUTPUT_DIM,
                task_type=task_type,
            ),
        )
    except Exception as exc:
        _BREAKER.failed(exc)
        # Trov #162: an outage of the account (auth, billing) is the breaker's
        # outage, whether this was the call that opened it or its half-open
        # trial: callers take the open-breaker path (retrieval `failed`,
        # indexing deferred), never the real error's "this call failed" one.
        reason = outage_reason(exc)
        if reason:
            raise EmbeddingUnavailable(
                f"embedding failed: a {reason}-class outage opened the embeddings breaker",
                reason=reason,
            ) from exc
        raise
    _BREAKER.succeeded()
    return resp


def _embed_query(text: str) -> list[float]:
    resp = _embed([text], "RETRIEVAL_QUERY")
    return list(resp.embeddings[0].values)


def _embed_document(text: str) -> list[float]:
    resp = _embed([text], "RETRIEVAL_DOCUMENT")
    return list(resp.embeddings[0].values)


def embed_document_text(text: str) -> list[float]:
    """Embed one document-side text (RETRIEVAL_DOCUMENT, 768-dim).

    The sanctioned entry point for the one below-seam embed consumer outside
    this module: ``course_relevance`` below, behind routes/documents.py's
    observe-only catalog-relevance score (#628). Routing it through here (lazy
    shared client with the dummy-key fallback, request timeout, the #439
    real-mode gate and the A128 breaker) replaced a raw ``genai.Client`` built with an empty-string
    API-key fallback, whose keyless construction ``ValueError`` was swallowed
    into a silent no-index degrade (#413).
    """
    return _embed_document(text)


def parse_vector(value) -> list[float]:
    """A pgvector value as a list of floats, whatever shape it arrived in.

    PostgREST serialises a ``VECTOR`` column as its TEXT form — the JSON
    *string* ``"[0.012,-0.034,…]"``, not a JSON array — so an embedding read
    back through ``table(...).select("embedding")`` is a ``str``. Zipping
    floats against that string pairs each one with a single character, and
    ``float * str`` raises TypeError (#628). Lists pass through, so a freshly
    computed embedding and a stored one can be compared without caring which
    is which.
    """
    if isinstance(value, str):
        return [float(x) for x in json.loads(value)]
    return [float(x) for x in value]


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    norm = math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))
    if not norm:
        return 0.0
    return sum(x * y for x, y in zip(a, b, strict=True)) / norm


def course_relevance(course_code: str, sample_text: str) -> float | None:
    """Cosine similarity of ``sample_text`` to the course's catalog embedding.

    ``None`` when the course has no catalog embedding to compare against (and
    no embed call is spent finding that out). Cosine, not a raw dot product:
    768-d ``gemini-embedding-001`` output is not unit-normalised, and
    ``match_course_chunks`` ranks on cosine (``<=>``), so this score sits on
    the same scale as retrieval's ``similarity``.

    Raises whatever the embed call raises (including ``_EmbeddingDisabled``
    outside real mode) — callers treat the score as advisory and decide what a
    failure means.
    """
    # Newest EMBEDDED row: ingest_catalog.py never deletes a superseded blurb,
    # and on a double embed failure it inserts rows with a NULL embedding.
    rows = table(_CHUNKS_TABLE).select(
        "embedding",
        filters={
            "course_id": f"eq.{course_code}",
            "category": "eq.catalog",
            "embedding": "not.is.null",
        },
        order="created_at.desc,id",
        limit=1,
    )
    if not rows or not rows[0].get("embedding"):
        return None
    catalog_vec = parse_vector(rows[0]["embedding"])
    return _cosine_similarity(embed_document_text(sample_text), catalog_vec)


def _embed_documents_batch(texts: list[str]) -> list[list[float]]:
    resp = _embed(texts, _DOCUMENT_TASK)
    return [list(e.values) for e in resp.embeddings]


class Retrieval(NamedTuple):
    """What one retrieval produced, and whether it actually ran.

    `chunks` alone cannot answer that: [] is what "nothing relevant matched"
    returns AND what a failed or disabled retrieval degrades to. A caller that
    reports on grounding (quiz E8) has to tell those apart, or it ends up
    asserting "this course's material doesn't cover the concept" about a
    query that never reached the index.
    """

    #: The matched chunks, best-first. Empty on failure or when nothing
    #: matched. Deliberately has NO default: a `= []` on a NamedTuple field is
    #: evaluated once at class creation, so every no-arg `Retrieval()` would
    #: hand back the SAME list, and one caller mutating it in place would
    #: poison every future empty retrieval in the process.
    chunks: list[dict]
    #: True when retrieval RAISED, or the embeddings breaker refused the query
    #: (spec §13 A128: an outage, reported without calling). False for a clean
    #: empty result and for the #439 seam skip, which is a deliberate mode
    #: rather than a fault.
    failed: bool = False
    #: True for the #439 seam skip (no embedding outside real model mode): the
    #: query never reached the index, so the empty result says nothing about
    #: the course (the activity trail shows no "Read your course files" row).
    skipped: bool = False


#: At most this many chunks from any ONE classmate's uploads per retrieval
#: (M6). Enrollment is self-service, so without it one student could upload
#: a stack of near-identical documents and own every slot of every
#: classmate's tutor context for the course. The reader's own uploads and
#: rows with no uploader (catalog text) are not capped.
MAX_CHUNKS_PER_UPLOADER = 2
#: How many rows the RPC is asked for, per wanted row, so the cap has others
#: to fill with. Bounded: an ANN scan for 30 rows costs what one for 5 does.
_OVERFETCH_FACTOR = 3
_OVERFETCH_MAX = 30


def _overfetch(k: int) -> int:
    return max(k, min(k * _OVERFETCH_FACTOR, _OVERFETCH_MAX))


@runs_as_service  # attribution only: uploader ids of rows the reader was already served, never text
def _uploaders_of(chunk_ids: list[str]) -> dict[str, str | None]:
    rows = table(_CHUNKS_TABLE).select(
        "id,uploader_id", filters={"id": f"in.({','.join(chunk_ids)})"},
    ) or []
    return {r["id"]: r.get("uploader_id") for r in rows if isinstance(r, dict) and r.get("id")}


def cap_per_uploader(
    rows: list[dict], *, reader_id: str | None, k: int,
    per_uploader: int = MAX_CHUNKS_PER_UPLOADER,
) -> list[dict]:
    """The first ``k`` rows (rank order) with at most ``per_uploader`` from
    any one OTHER student's uploads.

    ``match_course_chunks`` does not return the uploader, so it is read here
    in one query over the ranked ids (retried once). If that read still fails
    the student rows cannot be attributed and the cap fails closed: they all
    count as one uploader's (at most ``per_uploader`` of them), never
    uncapped. Catalog rows (``category='catalog'``) have no uploader by
    construction, so they keep their slots either way.
    """
    if not rows:
        return rows
    ids = [r["id"] for r in rows if isinstance(r.get("id"), str) and r["id"]]
    owners: dict[str, str | None] | None = None
    last_exc: Exception | None = None
    for _attempt in range(_OWNER_READ_TRIES):
        try:
            owners = _uploaders_of(ids) if ids else {}
            break
        except Exception as exc:  # noqa: BLE001 — degrade to the strictest cap, never fail retrieval
            last_exc = exc
    if owners is None:
        logger.warning("[RAG] uploader lookup failed twice (%s); capping student rows to %d",
                       type(last_exc).__name__, per_uploader)
        student = 0
        degraded: list[dict] = []
        for row in rows:
            if row.get("category") != _CATALOG_CATEGORY:
                if student >= per_uploader:
                    continue
                student += 1
            degraded.append(row)
            if len(degraded) >= k:
                break
        return degraded
    taken: dict[str, int] = {}
    out: list[dict] = []
    for row in rows:
        owner = owners.get(row.get("id"))
        if isinstance(owner, str) and owner and owner != reader_id:
            if taken.get(owner, 0) >= per_uploader:
                continue
            taken[owner] = taken.get(owner, 0) + 1
        out.append(row)
        if len(out) >= k:
            break
    return out


#: The affinity read is an extra round trip on every retrieval, so it is
#: bounded well under the client default; past it the order stays as ranked.
TERM_AFFINITY_TIMEOUT_S = 2.0
#: After a failed affinity read (the function not migrated yet, a timeout)
#: retrievals skip it for this long, so an outage costs one bounded wait per
#: window and one WARNING, not one of each per retrieval.
TERM_AFFINITY_BACKOFF_S = 30.0
_term_affinity_down_until = 0.0


def reset_term_affinity_backoff() -> None:
    """Forget a failed affinity read (tests)."""
    global _term_affinity_down_until
    _term_affinity_down_until = 0.0


def _term_affinity(chunk_ids: list[str], reader_id: str) -> dict[str, int]:
    """`chunk_term_affinity()` for these ids: 0 = the reader's term, their own
    material or not term-bound, 1 = an earlier term only, 2 = a later term
    only. NOT `runs_as_service`: under db_user_scope=enforce it runs as the
    student, where the function answers for the JWT's user whatever
    `p_reader` says."""
    rows = rpc(
        "chunk_term_affinity", {"p_chunk_ids": chunk_ids, "p_reader": reader_id},
        timeout=TERM_AFFINITY_TIMEOUT_S,
    ) or []
    out: dict[str, int] = {}
    for r in rows:
        if not isinstance(r, dict) or not isinstance(r.get("chunk_id"), str):
            continue
        value = r.get("affinity")
        if isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 2:
            out[r["chunk_id"]] = value
    return out


def prefer_reader_term(rows: list[dict], *, reader_id: str | None) -> list[dict]:
    """``rows`` (rank order) with the reader's own term first.

    A stable sort on the affinity alone, so rank order holds inside each
    group: same-term, own and catalog rows first, then rows sourced only from
    an earlier term, then only from a later one. An id missing from the
    answer counts as the first group. A preference, not a filter: every
    row is still returned, and the caller's cap and top-k decide what is
    served.

    With no reader this returns ``rows`` untouched and makes no call (the
    `rag_term_preference` rollout flag graduated, Trov ticket 199). Any
    failure logs one WARNING per outage and returns ``rows`` untouched:
    retrieval never fails or reorders on a guess because of it.
    """
    global _term_affinity_down_until
    if not reader_id or len(rows) < 2:
        return rows
    try:
        if time.monotonic() < _term_affinity_down_until:
            return rows
        ids = [r["id"] for r in rows if isinstance(r.get("id"), str) and r["id"]]
        if not ids:
            return rows
        affinity = _term_affinity(ids, reader_id)
    except Exception as exc:  # noqa: BLE001 — a ranking preference must never fail retrieval
        _term_affinity_down_until = time.monotonic() + TERM_AFFINITY_BACKOFF_S
        logger.warning(
            "[RAG] term affinity unavailable (%s); keeping similarity order for %.0f s",
            type(exc).__name__, TERM_AFFINITY_BACKOFF_S,
        )
        return rows
    if not any(affinity.values()):
        return rows
    return sorted(rows, key=lambda r: affinity.get(str(r.get("id")), 0))


def retrieve_chunks(
    query: str,
    course_id: str | None = None,
    k: int = _DEFAULT_K,
    min_similarity: float = _DEFAULT_MIN_SIMILARITY,
    user_id: str | None = None,
    *,
    feature: str | None = None,
) -> list[dict]:
    """Return up to k chunks similar to query, optionally filtered by course_id.

    Each result: {"course_id": str, "chunk_text": str, "similarity": float}

    `user_id` names the READER (#629): the RPC returns shared rows plus the
    rows this reader uploaded or contributed to. Omitting it asks for shared
    rows only — the fail-closed default, so a caller that has not been threaded
    through under-retrieves rather than leaking a classmate's private upload.

    Callers that need to distinguish "nothing matched" from "retrieval broke"
    want `retrieve_chunks_detailed` instead; this stays the shape every
    grounding-is-best-effort caller already expects.
    """
    return retrieve_chunks_detailed(
        query, course_id, k, min_similarity, user_id, feature=feature
    ).chunks


def retrieve_chunks_detailed(
    query: str,
    course_id: str | None = None,
    k: int = _DEFAULT_K,
    min_similarity: float = _DEFAULT_MIN_SIMILARITY,
    user_id: str | None = None,
    *,
    feature: str | None = None,
    own_only: bool = False,
) -> Retrieval:
    """`retrieve_chunks`, plus whether the empty result is a fault or a fact.

    ``feature`` names the product surface this retrieval serves ("tutor",
    "quiz"). It rides on `rag.retrieval_failed` (#636): the event carried
    only `course_id` and `error_type`, so a spike in it could not be
    attributed to a surface — and the tutor and the quiz retrieve on
    completely different cadences.

    ``own_only`` keeps only the reader's OWN rows: ones `user_id` uploaded or
    is a recorded contributor to, never a classmate's shared row (a study
    guide reads nothing but the student's own material). It fails closed: no
    `user_id` returns nothing, and an ownership read that fails is a failed
    retrieval with no rows, never an unfiltered one.
    """
    owner: str | None = None
    if own_only:
        if not user_id:
            return Retrieval(chunks=[])
        owner = user_id
    try:
        embedding = _embed_query(query)
        params: dict = {
            "query_embedding": embedding,
            # Over-fetch so the per-uploader cap below can still fill k from
            # other students' rows (M6): with exactly k, one student's five
            # near-duplicate uploads would leave nothing to fill with. Own
            # rows only: as many as the bound allows, since the RPC ranks the
            # class's rows among them.
            "match_count": _OVERFETCH_MAX if own_only else _overfetch(k),
            "filter_course_id": course_id,
            "filter_user_id": user_id,
        }
        rows = rpc("match_course_chunks", params)
        kept = [r for r in rows if r.get("similarity", 0) >= min_similarity]
        if owner is not None:
            mine = _own_chunk_ids([r["id"] for r in kept if r.get("id")], owner)
            kept = [r for r in kept if r.get("id") in mine]
        # Own term first, BEFORE the cap and the top-k cut, so another term's
        # rows only fill the slots the reader's own term leaves.
        kept = prefer_reader_term(kept, reader_id=user_id)
        kept = cap_per_uploader(kept, reader_id=user_id, k=k)
        # The single decrypt boundary for retrieval (#484). Every consumer —
        # `format_rag_context`, the quiz's catalog de-dup, the benchmarks —
        # reads `chunk_text` off these rows, so decrypting once here keeps them
        # all unchanged rather than spreading the boundary over each of them.
        # Ranking never touched this column (the RPC orders on `embedding`), so
        # encryption costs retrieval nothing but ~k AES-GCM decrypts.
        for row in kept:
            row["chunk_text"] = decrypt_if_present(
                row.get("chunk_text"), bind=bind(_CHUNKS_TABLE, "chunk_text", row))
        return Retrieval(chunks=kept)
    except _EmbeddingDisabled as e:
        # The #439 seam guard, not a failure: below-seam embedding is disabled
        # by design outside real mode, so every function-mode turn lands here.
        # An error event per turn would drown the real signal below in noise.
        logger.info("[RAG] retrieve_chunks skipped: %s", e)
        # NOT `failed`: the seam being off is a configured mode, and marking
        # it as a fault would make every function-mode E2E run report broken
        # retrieval.
        return Retrieval(chunks=[], skipped=True)
    except EmbeddingUnavailable:
        # Spec §13 A128: the breaker is open — an outage, so `failed`, but no
        # call went out and the breaker already logged and counted the open
        # once. An event per refused turn would only repeat it.
        logger.debug("[RAG] retrieve_chunks refused: the embeddings breaker is open")
        return Retrieval(chunks=[], failed=True)
    except Exception as e:
        # Degrading to [] is deliberate (grounding is best-effort), but [] is
        # ALSO what "nothing relevant matched" returns — so without this the
        # caller, the logs and the rollups cannot tell an ungrounded turn from
        # a grounded one. Log on the app path and emit a countable event (#482).
        logger.warning("[RAG] retrieve_chunks failed: %s", e, exc_info=True)
        log_event(
            "rag.retrieval_failed",
            category="error",
            payload={
                "course_id": course_id,
                "error_type": type(e).__name__,
                # #636: which surface was retrieving. None when a caller has
                # not been threaded through — absent, never guessed.
                "feature": feature,
            },
        )
        return Retrieval(chunks=[], failed=True)


@runs_as_service  # ownership of rows the reader was already served: ids only, never text
def _own_chunk_ids(chunk_ids: list[str], user_id: str) -> set[str]:
    """The ids among ``chunk_ids`` that ``user_id`` uploaded or contributed
    to. Raises on a failed read: the caller fails closed."""
    ids = [c for c in dict.fromkeys(chunk_ids) if c]
    if not ids:
        return set()
    in_ids = f"in.({','.join(pg_quote_value(c) for c in ids)})"
    uploaded = {
        r["id"]
        for r in table(_CHUNKS_TABLE).select("id,uploader_id", filters={"id": in_ids}) or []
        if r.get("uploader_id") == user_id
    }
    rest = [c for c in ids if c not in uploaded]
    if not rest:
        return uploaded
    in_rest = f"in.({','.join(pg_quote_value(c) for c in rest)})"
    contributed = {
        r["chunk_id"]
        for r in table("course_chunk_contributors").select(
            "chunk_id", filters={"chunk_id": in_rest, "user_id": f"eq.{user_id}"}
        ) or []
    }
    return uploaded | contributed


@runs_as_service  # the visibility rule for the ONE named reader is applied here, in code: visibility/uploader_id are not the student's columns
def chunks_for_ids(chunk_ids: list[str], *, user_id: str) -> list[dict]:
    """Resolve check-item `source_chunk_ids` for ONE named reader (spec
    A17/A18, invariant 29) — the by-id twin of `match_course_chunks`' #629
    visibility rule: a row comes back only when `user_id` uploaded it or is a
    recorded contributor, or it is shared AND passes the school rule
    (`chunk_visibility.shared_in_reader_school`, the policy's
    `chunk_in_reader_school`: this read runs as service). A chunk an opt-out
    has since made private to someone else is simply absent, so a stale id
    can never leak a classmate's text. `user_id` is required: every caller
    serves one student (no shared-only default, unlike retrieve_chunks).

    Returns [{"id", "course_id", "chunk_text"}] in `chunk_ids` order,
    de-duplicated, `chunk_text` decrypted here (the decrypt boundary). Ids are
    quoted with `pg_quote_value` (the `chunk_visibility._in_list` rule).
    """
    ids = [c for c in dict.fromkeys(chunk_ids) if c]
    if not ids:
        return []
    in_ids = f"in.({','.join(pg_quote_value(c) for c in ids)})"
    rows = table(_CHUNKS_TABLE).select(
        "id,course_id,chunk_text,visibility,uploader_id", filters={"id": in_ids}
    ) or []
    others = {r["id"]: r.get("visibility") == SHARED for r in rows if r.get("uploader_id") != user_id}
    schooled = shared_in_reader_school([c for c, shared in others.items() if shared], user_id)
    closed = [c for c in others if c not in schooled]
    contributed: set[str] = set()
    if closed:
        in_closed = f"in.({','.join(pg_quote_value(c) for c in closed)})"
        hits = table("course_chunk_contributors").select(
            "chunk_id", filters={"chunk_id": in_closed, "user_id": f"eq.{user_id}"}
        ) or []
        contributed = {r["chunk_id"] for r in hits}
    visible = {
        r["id"]: {
            "id": r["id"],
            "course_id": r.get("course_id"),
            "chunk_text": decrypt_if_present(r.get("chunk_text"), bind=bind(_CHUNKS_TABLE, "chunk_text", r)),
        }
        for r in rows
        if r["id"] in schooled or r.get("uploader_id") == user_id or r["id"] in contributed
    }
    return [visible[c] for c in ids if c in visible]


#: A document's chunks ranked for an attached-file turn, at most this many
#: across the documents (each one's embedding is read back to rank it here).
_DOCUMENT_SCAN_MAX = 400
#: Chunk ids per PostgREST `in.(...)` read (64-char hex ids keep the URL short).
_ID_READ_BATCH = 100


@runs_as_service  # course_chunk_sources is service-only: ids only, for documents the caller proved are the reader's own
def _ledger_rows(document_ids: list[str], limit: int, *, order: str | None = None) -> dict[str, str]:
    in_docs = f"in.({','.join(pg_quote_value(d) for d in document_ids)})"
    rows = table("course_chunk_sources").select(
        "chunk_id,doc_id", filters={"doc_id": in_docs}, order=order, limit=limit,
    ) or []
    return {r["chunk_id"]: r["doc_id"] for r in rows if r.get("chunk_id") and r.get("doc_id")}


def _document_chunk_ids(document_ids: list[str]) -> dict[str, str]:
    """{chunk id: document id} for the chunks the documents produced (the #758
    `course_chunk_sources` ledger), at most `_DOCUMENT_SCAN_MAX`, every
    document its share.

    One read when the documents produced no more than the bound. Past it, one
    read per document of an equal share of the bound: a single capped read is
    unordered, so it would return whichever rows come first (usually the
    oldest documents') and leave whole documents out of the ranking. Within a
    document the share is taken in chunk-id order, and chunk ids are content
    hashes, so it is a stable spread over the document rather than its first
    part.
    """
    first = _ledger_rows(document_ids, _DOCUMENT_SCAN_MAX + 1)
    if len(first) <= _DOCUMENT_SCAN_MAX:
        return first
    share = max(1, _DOCUMENT_SCAN_MAX // len(document_ids))
    out: dict[str, str] = {}
    for doc in document_ids:
        out.update(_ledger_rows([doc], share, order="chunk_id"))
    return out


@runs_as_service  # embedding is not the student's column: vectors only, ranked here, never text
def _chunk_embeddings(chunk_ids: list[str]) -> dict[str, list[float]]:
    out: dict[str, list[float]] = {}
    for i in range(0, len(chunk_ids), _ID_READ_BATCH):
        batch = chunk_ids[i : i + _ID_READ_BATCH]
        in_ids = f"in.({','.join(pg_quote_value(c) for c in batch)})"
        for row in table(_CHUNKS_TABLE).select("id,embedding", filters={"id": in_ids}) or []:
            if row.get("id") and row.get("embedding") is not None:
                out[row["id"]] = parse_vector(row["embedding"])
    return out


def retrieve_document_chunks(
    query: str, document_ids: list[str], *, user_id: str, k_per_document: int = 3,
    own_only: bool = False,
) -> Retrieval:
    """The passages of the named documents most relevant to `query`: up to
    `k_per_document` of each, best first, each row carrying its `doc_id`
    (the files a student attached to a tutor message, services/tutor_attachments.py).

    The caller has already checked the documents are the reader's own; the
    rows still pass `chunks_for_ids`' visibility rule for `user_id` (and its
    decrypt boundary), so a stale ledger row can never serve a classmate's
    private text. No similarity floor: the student chose these files, so their
    best passages come back even for a loose question ("summarise this").
    A document with no indexed chunks simply has none here; the caller falls
    back to its text. `skipped` / `failed` as `retrieve_chunks_detailed`'s.

    ``own_only`` keeps only rows `user_id` uploaded or is a recorded
    contributor to (`retrieve_chunks_detailed`'s rule), checked on the
    passages picked: a picked row that fails it is dropped, not replaced. An
    ownership read that fails is a failed retrieval with no rows.
    """
    ids = [d for d in dict.fromkeys(document_ids) if d]
    if not ids:
        return Retrieval(chunks=[])
    try:
        sources = _document_chunk_ids(ids)
        if not sources:
            return Retrieval(chunks=[])
        wanted = _embed_query(query)
        vectors = _chunk_embeddings(list(sources))
        ranked = sorted(vectors, key=lambda cid: _cosine_similarity(wanted, vectors[cid]), reverse=True)
        picked: list[str] = []
        taken: dict[str, int] = {}
        for cid in ranked:
            doc = sources[cid]
            if taken.get(doc, 0) < k_per_document:
                taken[doc] = taken.get(doc, 0) + 1
                picked.append(cid)
        if own_only:
            mine = _own_chunk_ids(picked, user_id)
            picked = [cid for cid in picked if cid in mine]
        rows = chunks_for_ids(picked, user_id=user_id)
        scores = {cid: _cosine_similarity(wanted, vectors[cid]) for cid in picked}
        return Retrieval(chunks=[
            {**r, "doc_id": sources[r["id"]], "similarity": scores[r["id"]]} for r in rows
        ])
    except _EmbeddingDisabled as e:
        logger.info("[RAG] retrieve_document_chunks skipped: %s", e)
        return Retrieval(chunks=[], skipped=True)
    except EmbeddingUnavailable:
        logger.debug("[RAG] retrieve_document_chunks refused: the embeddings breaker is open")
        return Retrieval(chunks=[], failed=True)
    except Exception as e:  # noqa: BLE001 — best-effort: the caller falls back to the documents' text
        logger.warning("[RAG] retrieve_document_chunks failed: %s", e, exc_info=True)
        return Retrieval(chunks=[], failed=True)


class ChunkIndexResult(NamedTuple):
    """What one indexing pass actually did (#482).

    A bare count cannot answer the questions a re-drive needs. Embed failures
    are swallowed per batch and simply lower the count, so "3" is ambiguous
    between complete and partial without `total`; and a 0 means either "the
    #439 seam turned embedding off" (a designed no-op) or "every embed failed"
    (a failure) — only `embedding_disabled` tells them apart.
    """

    upserted: int
    total: int
    embedding_disabled: bool = False
    #: Class name of the last embed exception swallowed, e.g. 'ServerError'.
    #: The class only — an exception message can quote the chunk text.
    embed_error: str | None = None
    #: Ids of the rows this pass upserted, so the caller can record which
    #: document produced them (`chunk_visibility.record_sources`, #758). This
    #: layer does not record them itself: it is also called with fixture
    #: doc ids that name no `documents` row.
    chunk_ids: tuple[str, ...] = ()
    #: Spec §13 A128: the embeddings breaker refused a batch, so the batches
    #: from there on were not attempted. An outage, not this document's fault:
    #: the indexer stops retrying it (services/document_indexing.py).
    embedding_unavailable: bool = False
    #: Trov #162: that refusal was an outage of the account (auth or billing,
    #: `EmbeddingUnavailable.outage`), so the indexer defers the document
    #: instead of spending its attempt.
    embedding_outage: bool = False


@runs_as_service  # #115: content-addressed shared course_chunks rows: a scoped upsert onto a classmate's row fails
def index_document_chunks(
    course_code: str,
    doc_id: str,
    uploader_id: str,
    chunks: list[str],
    *,
    visibility: str,
    category: str,
) -> int:
    """Embed and upsert document chunks; the number of unique chunks upserted.

    The count-only form, kept for callers that only log it. Anything deciding
    whether a document is DONE needs `index_document_chunks_detailed`, because
    a count alone cannot tell a partial index or a disabled seam from success.
    """
    return index_document_chunks_detailed(
        course_code, doc_id, uploader_id, chunks,
        visibility=visibility, category=category,
    ).upserted


def _chunk_records(
    course_code: str,
    doc_id: str,
    uploader_id: str,
    chunks: list[str],
    *,
    visibility: str,
    category: str,
    origin: ChunkOrigin = UNKNOWN_ORIGIN,
) -> list[dict]:
    """One course_chunks record per unique chunk id, first occurrence kept
    (Postgres rejects an upsert payload that hits the same row twice)."""
    records_by_id: dict[str, dict] = {}
    for i, chunk_text in enumerate(chunks):
        cid = chunk_id(
            course_code, chunk_text, visibility=visibility, uploader_id=uploader_id
        )
        if cid in records_by_id:
            continue
        records_by_id[cid] = {
            "id":          cid,
            "course_id":   course_code,
            "doc_id":      doc_id,
            "uploader_id": uploader_id,
            "chunk_index": i,
            "chunk_text":  chunk_text,
            "chunk_hash":  cid,
            "embedding":   None,
            "category":    category,
            "visibility":  visibility,
            **origin._asdict(),  # semester, school, section_id
        }
    return list(records_by_id.values())


class _EmbedPass(NamedTuple):
    """What `_embed_records` did."""

    embedding_disabled: bool = False
    embedding_unavailable: bool = False
    embedding_outage: bool = False
    #: The last embed error's class; for an outage, the real error's (its cause).
    embed_error: str | None = None


def _embedding_cache_active() -> bool:
    """Whether this indexing pass reads and writes `embedding_cache` (#1087).

    Wherever a real embed call could happen at all (real model mode, key set:
    `query_embedding_enabled`; the `embedding_cache` rollout flag graduated,
    Trov ticket 199). Function mode (#439) never consults the cache: a cache
    hit there would index rows that mode has never indexed, so the E2E lanes
    keep exactly today's "not indexed, embedding disabled" outcome."""
    return query_embedding_enabled()


def _embed_records(records: list[dict], doc_id: str, *, cache_writes: bool = False) -> _EmbedPass:
    """Embed the records in place.

    In real mode the cached vectors are filled in first and only the misses
    are embedded; `cache_writes` then stores what was embedded. Elsewhere
    every record is embedded (or refused by the #439 seam)."""
    if not _embedding_cache_active():
        return _embed_batches(records, doc_id)
    return embedding_cache.embed_through_cache(
        records, doc_id, _embed_batches, writes=cache_writes,
        model=_EMBED_MODEL, output_dim=_OUTPUT_DIM, task_type=_DOCUMENT_TASK,
    )


def _embed_batches(records: list[dict], doc_id: str) -> _EmbedPass:
    """Embed the records in place, _EMBED_BATCH at a time.

    `embedding_disabled` distinguishes "the seam turned embedding off" (#439,
    every function-mode run) from "embedding broke" — only the latter is
    worth an error event."""
    embedding_disabled = False
    embedding_unavailable = False
    embedding_outage = False
    embed_error: str | None = None
    for i in range(0, len(records), _EMBED_BATCH):
        batch = records[i : i + _EMBED_BATCH]
        texts = [r["chunk_text"] for r in batch]
        try:
            vecs = _embed_documents_batch(texts)
            for rec, vec in zip(batch, vecs, strict=True):
                rec["embedding"] = vec
        except _EmbeddingDisabled as e:
            embedding_disabled = True
            logger.info("[RAG] doc %s batch %s not embedded: %s", doc_id, i, e)
        except EmbeddingUnavailable as e:
            # Spec §13 A128: the breaker is open, so every later batch would
            # be refused the same way — stop here. The breaker already logged
            # the outage once; the caller decides what the row records.
            embedding_unavailable = True
            embedding_outage = e.outage
            embed_error = embed_error or type(e.__cause__ or e).__name__
            logger.info(
                "[RAG] doc %s: embeddings breaker open at batch %s (%s); the rest of "
                "the document waits for it", doc_id, i, e.reason or "open",
            )
            break
        except Exception as e:
            embed_error = type(e).__name__
            logger.warning(
                "[RAG] embed failed for doc %s batch %s: %s", doc_id, i, e, exc_info=True
            )
    return _EmbedPass(embedding_disabled, embedding_unavailable, embedding_outage, embed_error)


def _report_dropped(
    doc_id: str,
    uploader_id: str,
    dropped: int,
    total: int,
    *,
    embedding_disabled: bool,
    embedding_unavailable: bool,
) -> None:
    """Say why `dropped` of `total` chunks had no embedding to store."""
    if embedding_disabled:
        logger.info(
            "[RAG] doc %s: %s/%s chunk(s) not indexed — embedding disabled (#439)",
            doc_id, dropped, total,
        )
    elif embedding_unavailable:
        # Spec §13 A128: an outage the breaker reported once (its own event);
        # the row records failed/partial and the sweeper re-drives it once
        # the breaker closes, so this is a wait, not a silent loss.
        logger.info(
            "[RAG] doc %s: %s/%s chunk(s) not indexed — embeddings unavailable "
            "(breaker open)", doc_id, dropped, total,
        )
    else:
        # Silent data loss behind a successful-looking upload: the documents
        # row lands, the user sees success, and these chunks are simply absent
        # from retrieval forever. Countable so a partial-index rate is visible
        # (#482). The caller records the document `partial` and the indexing
        # sweeper re-drives it (services/document_indexing.py).
        logger.warning(
            "[RAG] doc %s: dropped %s/%s chunk(s) with no embedding — "
            "they would be unretrievable",
            doc_id, dropped, total,
        )
        log_event(
            "rag.chunks_dropped",
            category="error",
            user_id=uploader_id,
            payload={"doc_id": doc_id, "dropped": dropped, "total": total},
        )


@runs_as_service  # #115: same as index_document_chunks
def index_document_chunks_detailed(
    course_code: str,
    doc_id: str,
    uploader_id: str,
    chunks: list[str],
    *,
    visibility: str,
    category: str,
    origin: ChunkOrigin = UNKNOWN_ORIGIN,
) -> ChunkIndexResult:
    """Embed and upsert document chunks to course_chunks.

    Returns what landed against what was attempted — see `ChunkIndexResult`. Uses RETRIEVAL_DOCUMENT
    task type for all embeddings. Chunk ids are content-addressed per
    course (see chunk_id), so re-uploads of the same content merge instead
    of duplicating rows. Repeated text within one document is deduped
    before upsert — Postgres rejects an upsert payload that hits the same
    row twice.

    `visibility` is the uploader's stored Class Intel opt-in, resolved by the
    caller through `chunk_visibility.visibility_for` (#629) — this layer
    persists the decision, it does not make it. A SHARED index also records the
    uploader in the contributor ledger, which is what lets a later opt-out
    withdraw a row whose `uploader_id` names somebody else.

    REQUIRED and keyword-only, deliberately. A `= SHARED` default would make
    the write side fail OPEN while retrieval fails closed: the next indexing
    surface (notes, a room upload, a re-index route) that forgot the argument
    would publish to the shared pool and reproduce the original bug verbatim,
    with nothing failing in tests because the default IS the old behaviour. An
    omission has to be a TypeError, not a silent leak.

    `category` is the classifier's category for the document (#630). It was
    hardcoded to the literal "document" here, so every chunk in the store
    claimed to be the same kind of thing even though the classifier's answer
    had already reached the caller and chosen the chunking strategy. Required
    for the same reason `visibility` is, and "catalog" is refused outright:
    that value is the partition `learn._get_catalog_chunk` and the quiz's
    catalog de-dup key on, so a document row claiming it would be served as
    official BU course data.
    """
    if category == _CATALOG_CATEGORY:
        raise ValueError(
            "category='catalog' is the BU course-catalog partition "
            "(scripts/ingest_catalog.py); a document chunk claiming it would "
            "be served to students as official course data"
        )
    if not chunks:
        return ChunkIndexResult(upserted=0, total=0)

    records = _chunk_records(
        course_code, doc_id, uploader_id, chunks, visibility=visibility, category=category, origin=origin
    )
    # #1087: only a SHARED pass writes the embedding cache. The cache has no
    # owner, so the account wipe and purge could never find a vector derived
    # from a private (opted-out, completed-work) chunk; a private pass still
    # reads it.
    embed_pass = _embed_records(records, doc_id, cache_writes=visibility == SHARED)
    embedding_disabled = embed_pass.embedding_disabled
    embedding_unavailable = embed_pass.embedding_unavailable
    embed_error = embed_pass.embed_error

    # Never persist a chunk whose embedding didn't land. match_course_chunks
    # ranks by vector distance, so a NULL-embedding row can never be returned
    # by retrieval — it is dead weight that nonetheless counted toward the
    # "indexed N chunks" the caller logs, which is how a partial embedding
    # failure used to read as a complete success (#482).
    embedded = [r for r in records if r["embedding"] is not None]
    dropped = len(records) - len(embedded)
    if dropped:
        _report_dropped(
            doc_id, uploader_id, dropped, len(records),
            embedding_disabled=embedding_disabled, embedding_unavailable=embedding_unavailable,
        )
    if not embedded:
        return ChunkIndexResult(
            upserted=0, total=len(records),
            embedding_disabled=embedding_disabled, embed_error=embed_error,
            embedding_unavailable=embedding_unavailable,
            embedding_outage=embed_pass.embedding_outage,
        )

    # ADR 0025 / #484: `chunk_text` is the same student text that
    # `documents.extracted_text` has been encrypting since 0030, chunked. One
    # column was treated as PII and the other was not, for no recorded reason.
    #
    # Encrypted HERE, last, and not when the record was built: the embed pass
    # above reads `rec["chunk_text"]`, so encrypting earlier would embed
    # ciphertext — every vector would be noise and retrieval would rank nothing,
    # silently. Ids were computed on the plaintext, which is the other half of
    # the ADR: AES-GCM draws a fresh nonce per call, so identical text encrypts
    # differently every time and ciphertext can never be a dedup key.
    #
    # Bound (AAD, finding M13) to that same content-addressed id: it is known
    # before encryption, and the shared upsert (`on_conflict=id`) keeps it, so
    # a second uploader deduping onto the row re-seals the same text under the
    # same binding and every reader opens it with the id it selected.
    for rec in embedded:
        rec["chunk_text"] = encrypt_if_present(
            rec["chunk_text"], bind=bind(_CHUNKS_TABLE, "chunk_text", rec["id"]))

    table(_CHUNKS_TABLE).upsert(embedded, on_conflict="id")
    if visibility == SHARED:
        # Only shared rows get a ledger entry. A private row's id already
        # encodes its single possible owner, and keeping it out of the ledger
        # is what stops `resync_user_chunk_visibility` from later flipping it
        # shared under an id that could never merge with the shared row for the
        # same text (see services/chunk_visibility.py).
        record_contributors([r["id"] for r in embedded], uploader_id)
        # Indexing is a detached post-roll thread, and the rows above cannot be
        # written before the ledger rows that name them (the ledger has an FK to
        # `course_chunks.id`). So there is a window: a student who flips Class
        # Intel off while their upload is mid-index gets a resync that runs
        # before these ledger rows land, finds nothing, and leaves the freshly
        # shared chunks published — permanently, because nothing sweeps later.
        # Re-reading consent AFTER the ledger write closes it down to the width
        # of one read: whichever order the two interleave, at least one of them
        # sees the other's effect.
        _reconcile_if_consent_changed(uploader_id, [r["id"] for r in embedded])
    return ChunkIndexResult(
        upserted=len(embedded), total=len(records),
        embedding_disabled=embedding_disabled, embed_error=embed_error,
        chunk_ids=tuple(r["id"] for r in embedded),
        embedding_unavailable=embedding_unavailable,
        embedding_outage=embed_pass.embedding_outage,
    )


def _reconcile_if_consent_changed(uploader_id: str, chunk_ids: list[str]) -> None:
    """Privatise a just-shared index if consent flipped while it ran (#629)."""
    from services.chunk_visibility import resync_user_chunk_visibility, shares_class_context

    try:
        if shares_class_context(uploader_id):
            return
        logger.info(
            "[RAG] %s opted out while %s chunk(s) were indexing — resyncing",
            uploader_id, len(chunk_ids),
        )
        resync_user_chunk_visibility(uploader_id)
    except Exception:
        # Best-effort by construction: the chunks and the ledger are already
        # written, so the worst case here is the same window this exists to
        # narrow, not a broken upload.
        logger.warning(
            "[RAG] post-index consent reconcile failed for %s", uploader_id,
            exc_info=True,
        )
