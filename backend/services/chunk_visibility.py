"""Who may retrieve a `course_chunks` row (#629).

`user_settings.share_class_context` (migration 0037) is the persisted Class
Intel opt-out. It was enforced at exactly one write chokepoint — the
class-aggregate rollup in `course_context_service` — and nowhere in RAG, so an
opted-out student's upload still landed in the shared course pool and still
surfaced in a classmate's tutor.

Three pieces close that, and they are here rather than in `rag_service`
because `rag_service` is the embed/persist layer: it should be told what
visibility to write, not work it out.

**The contributor ledger is the load-bearing part.** Chunk ids are
content-addressed per course (`rag_service.chunk_id`), so identical text from
two uploaders is ONE row and `uploader_id` names only whoever uploaded last.
Without a ledger, "make my chunks private" is unanswerable: the column cannot
say whether a student contributed a row they are not the last writer of.
`course_chunk_contributors` records every uploader of a shared row, and a
shared row stays shared while at least one contributor is still opted in.

**Private rows deliberately have no contributor row.** An opted-out upload is
hashed into a private id namespace keyed on its uploader, so exactly one user
can ever own it and `uploader_id` is exact for those rows. Keeping them out of
the ledger is also what makes the resync below safe: it walks contributor rows,
so it only ever reconsiders SHARED-namespace ids. Flipping a private-namespace
row to `shared` would be wrong — its id can never merge with the shared row
for the same text, so the pool would hold two rows for one passage.

The consequence, recorded deliberately: a student who uploads while opted out
and later opts back in does NOT retroactively share those uploads. Re-sharing
them means re-indexing under the shared id (`scripts/backfill_document_chunks.py
--doc <id>`), not a metadata flip. That asymmetry fails in the safe direction — private
stays private — which is the right default for a privacy control.

Two known costs of that remedy, unfixed here rather than unnoticed:

* Re-indexing does not delete the private row, so for its owner BOTH rows then
  match — the new one as `shared`, the old one through `uploader_id` — and
  `retrieve_chunks_detailed` does not dedupe on text. That student spends two
  retrieval slots on one passage until the private row is cleaned up. Dropping
  duplicate text at retrieval belongs with #634's ranking work, not here (and
  #484 encrypts `chunk_text`, which changes how such a comparison has to be
  written).
* Nothing re-drives an INDEXED document on its own: the indexing sweeper
  (#482) only takes documents that have not finished, and these finished fine
  under the private namespace. So the remedy is an operator action —
  `scripts/backfill_document_chunks.py --doc <id>` or
  `POST /api/admin/documents/{id}/reindex`, both of which force — not a
  background repair.
* That remedy only re-shares a document whose classifier confidence was
  STORED: uploads from #482 on, and rows `scripts/backfill_document_shareability.py`
  classifies from #482 on. A row whose `shareability_confidence` is NULL
  re-indexes PRIVATE, because a missing confidence is an unknown answer and
  `decide_visibility` resolves every unknown to private — the confidence is
  never assumed. Re-sharing one of those needs a fresh classification.
"""
import logging
from collections.abc import Collection, Iterable

from db.connection import page_all, pg_quote_value, table
from db.scope import runs_as_service
from services.events_service import log_event
from services.share_screen import ShareScreen

logger = logging.getLogger(__name__)

#: `course_chunks.visibility`. Mirrors the CHECK constraint in the migration.
#: Defined beside the table's row-id scheme (db/chunk_ids.py), so the rich
#: seed can write chunk rows without importing services.
from db.chunk_ids import PRIVATE, SHARED  # noqa: E402,F401

#: `documents.shareability` / the classifier's `shareability` field (#630).
#: Whose document this is, which is a different question from whether its owner
#: consents to sharing — completed homework must stay private even from a
#: student who has consented, because it was never the course's material to
#: share. Mirrored by a Literal in `agents/classifier.py`; the two are pinned
#: together by `tests/test_chunk_visibility.py`.
COURSE_MATERIAL = "course_material"
PERSONAL_NOTES = "personal_notes"
COMPLETED_WORK = "completed_work"
SHAREABILITY_VALUES = (COURSE_MATERIAL, PERSONAL_NOTES, COMPLETED_WORK)

#: Classifier self-reported confidence below which a document is not shared.
#:
#: A FLOOR AGAINST DRIFT, not a discriminator, and the measurement says so: over
#: the 29 documents in tests/evals/cassettes/document_classification the minimum
#: recorded confidence is 0.80 and nothing falls under 0.6, so on real input this
#: gate does not fire. It is here to catch a future prompt or model change that
#: starts producing hedged classifications, not to sort today's uploads.
#:
#: Know what it measures, because it is not quite the right thing: `confidence`
#: is the model's certainty about the classification as a whole, not about
#: `shareability` specifically. A document it is sure is course material but torn
#: between `slides` and `lecture_notes` reports a middling number and is withheld
#: (at INFO). Giving shareability its own confidence costs an output-schema slot
#: (#153's budget), so the mismatch is accepted and recorded; #641 owns turning
#: this into a measured decision-seam parameter.
MIN_SHARE_CONFIDENCE = 0.6

#: What kind of text is being indexed (`decide_visibility(origin=)`), which is
#: a different question from what the classifier says it looks like. Only an
#: uploaded document can ever be shared. A note is the student's own writing:
#: "student notes from a lecture" reads to the classifier as course material,
#: and the share screen looks for steering, not authorship, so neither gate
#: would hold it (grounding audit F6; issue #483 would index notes). Any other
#: value is an unknown answer, so PRIVATE.
ORIGIN_DOCUMENT = "document"
ORIGIN_NOTE = "note"

#: `documents.source` / `notes.source` (the provenance column of
#: 20261212223706_mcp_connect.sql, NOT NULL DEFAULT 'app'): `app` for
#: everything made in the app, `mcp` for what a student's AI assistant wrote
#: through the MCP connector. An agent-written recap is exactly the shape the
#: classifier calls course material, and the MCP spec promises those stay
#: private until the student opts in, so `mcp` is PRIVATE whatever the other
#: gates say. `None` means the caller read no such column (a row read without
#: it) and keeps the pre-provenance decision. Any other value is unknown, so
#: PRIVATE.
SOURCE_APP = "app"
SOURCE_MCP = "mcp"

#: Ids per `in.(…)` filter. PostgREST takes the filter in the query string, so
#: an unbounded list becomes an unbounded URL and a student with thousands of
#: chunks would get a 414 instead of a paged read. 50 because these are quoted
#: 64-char sha256 ids: 50 of them is ~3.4 KB of query string, comfortably under
#: the 8 KB request-line default that usually sits in front of PostgREST, and it
#: matches the repo's existing precedent for hex-id `in.()` reads
#: (`scripts/dedupe_course_chunks.py`). 200 would have been ~13 KB.
_ID_BATCH = 50


def shares_class_context(user_id: str) -> bool:
    """The uploader's STORED opt-in, as RAG indexing must read it.

    A missing `user_settings` row counts as opted IN, matching 0037's
    ``DEFAULT true`` and the class-aggregate filter — only an explicit
    ``false`` opts a student out.

    A read FAILURE counts as opted out. That is deliberately not the column
    default: falling back to "opted in" would publish an opted-out student's
    upload to their whole class because PostgREST blipped for one request, and
    a content-addressed shared row cannot be un-published by re-running the
    upload.

    Be clear about the cost, because it is not self-repairing. A blip here
    indexes that upload into the PRIVATE id namespace with no ledger row, and
    `resync_user_chunk_visibility` walks the ledger — so no later toggle flip
    can ever bring those chunks back into the class pool. The only remedy is a
    re-index under the shared id (`scripts/backfill_document_chunks.py`, which
    resolves the flag again). That is still the right trade: one student's
    document is missing from the shared corpus until an operator re-indexes,
    versus another student's document published to a class that was told it
    would not be.
    """
    try:
        rows = table("user_settings").select(
            "share_class_context",
            filters={"user_id": f"eq.{user_id}"},
            limit=1,
        )
    except Exception:
        logger.warning(
            "[RAG] share_class_context read failed for user %s — indexing "
            "this upload as PRIVATE (fail closed, #629)",
            user_id, exc_info=True,
        )
        return False
    if not rows:
        return True
    return rows[0].get("share_class_context") is not False


def visibility_for(user_id: str) -> str:
    """`SHARED` or `PRIVATE` for a new upload by `user_id`."""
    return SHARED if shares_class_context(user_id) else PRIVATE


def decide_visibility(
    user_id: str,
    *,
    shareability: str | None,
    confidence: float | None,
    screen: ShareScreen | None,
    private_course: bool = False,
    origin: str = ORIGIN_DOCUMENT,
    source: str | None = None,
) -> str:
    """Whether a new upload may join the shared course pool.

    Provenance comes first and is not a gate the classifier can argue with:
    note-derived text (`origin=ORIGIN_NOTE`) and anything the MCP connector
    wrote (`source=SOURCE_MCP`) are PRIVATE, whatever the share setting, the
    classifier or the screen would say (grounding audit F6). The defaults are
    an uploaded document of unknown provenance.

    ``private_course``: the document is filed under a course a student typed
    themselves (services/custom_courses.py). Such a course has no class and
    no pool, so its chunks are PRIVATE whatever the gates below say.

    Then three independent gates, and ALL must pass (#630 on top of #629):

    1. Is this document the course's to share? Only `course_material` is —
       `completed_work` is the student's own answers, and serving those to a
       classmate is an academic-integrity failure, not merely a privacy one.
       `personal_notes` is private by default.
    2. Does the text pass the deterministic share screen
       (`services/share_screen.py`)? Gate 1 is the classifier's answer, and
       the classifier reads the document — so a document can argue for its
       own sharing. The screen is code, not a model: text that addresses an
       AI, steers the classifier or carries graded-work markers is never
       shared, whatever the classifier said. ``screen`` is required and
       ``None`` (never screened) is an unknown answer, so PRIVATE.
    3. Does its uploader consent? That is `shares_class_context`.

    Every unknown answer resolves to PRIVATE: a missing `shareability` (what
    the output schema falls back to when the model omits the field), a missing
    or low `confidence`, a value from outside `SHAREABILITY_VALUES` — an
    enum widened upstream must not arrive here as shareable by default — or
    a missing screen.

    The asymmetry is the point. A wrongly-private chunk costs its owner some
    corpus reach and is repaired by a re-index; a wrongly-shared one has
    already been served to the class and cannot be recalled.
    """
    if origin != ORIGIN_DOCUMENT:
        # Notes, and any origin this module does not know: the student's own
        # writing is never class material.
        logger.info(
            "[RAG] %s content by %s is never shared — indexing PRIVATE (F6)",
            "note" if origin == ORIGIN_NOTE else "unknown-origin", user_id,
        )
        return PRIVATE
    if source is not None and source != SOURCE_APP:
        # `mcp`, and any provenance value outside the column's CHECK.
        logger.info(
            "[RAG] %s-sourced upload by %s is never shared — indexing "
            "PRIVATE (F6)",
            "mcp" if source == SOURCE_MCP else "unknown", user_id,
        )
        return PRIVATE
    if private_course:
        return PRIVATE
    if screen is None:
        logger.warning(
            "[RAG] upload by %s reached decide_visibility unscreened — "
            "indexing PRIVATE", user_id,
        )
        return PRIVATE
    if shareability is None:
        logger.warning(
            "[RAG] classifier returned no shareability for an upload by %s — "
            "indexing PRIVATE (#630)", user_id,
        )
        return PRIVATE
    if shareability not in SHAREABILITY_VALUES:
        logger.warning(
            "[RAG] unknown shareability %r for an upload by %s — indexing "
            "PRIVATE (#630)", shareability, user_id,
        )
        return PRIVATE
    if shareability != COURSE_MATERIAL:
        return PRIVATE
    if confidence is None or confidence < MIN_SHARE_CONFIDENCE:
        logger.info(
            "[RAG] course_material at confidence %s is below the %s share "
            "floor — indexing PRIVATE (#630)", confidence, MIN_SHARE_CONFIDENCE,
        )
        return PRIVATE
    if screen.blocked:
        # The rule name only: the text is the uploader's and is never logged.
        logger.info(
            "[RAG] classifier said course_material but the share screen held "
            "an upload by %s (%s) — indexing PRIVATE", user_id, screen.reason,
        )
        return PRIVATE
    return visibility_for(user_id)


@runs_as_service  # #115: course_chunk_contributors is service-written (jointly owned shared rows)
def record_contributors(chunk_ids: Iterable[str], user_id: str) -> None:
    """Record `user_id` as a contributor of each SHARED chunk id.

    Best-effort: the chunks themselves are already upserted by the time this
    runs, and losing a ledger row must not undo that. The cost of a lost row
    is that this student's later opt-out will not flip that chunk private —
    which is why the failure is logged rather than swallowed.
    """
    ids = [c for c in dict.fromkeys(chunk_ids) if c]
    if not ids:
        return
    rows = [{"chunk_id": cid, "user_id": user_id} for cid in ids]
    try:
        for i in range(0, len(rows), _ID_BATCH):
            table("course_chunk_contributors").upsert(
                rows[i : i + _ID_BATCH], on_conflict="chunk_id,user_id"
            )
    except Exception:
        logger.warning(
            "[RAG] could not record %s contributor row(s) for user %s — a "
            "later opt-out will not flip those chunks private (#629)",
            len(rows), user_id, exc_info=True,
        )


@runs_as_service  # #115: course_chunk_sources is service-written
def record_sources(chunk_ids: Iterable[str], doc_id: str) -> None:
    """Record `doc_id` as a source document of each chunk id (#758).

    Every chunk a real `documents` row produced, shared AND private: this is
    the ledger `withdraw_document_chunks` reads to find a document's rows, and
    `match_course_chunks` refuses a chunk whose every source is deleted. Only
    `services/document_indexing.py` calls it — a fixture `doc_id` that names no
    document must stay unsourced, or retrieval would read it as deleted.

    Best-effort, like `record_contributors`: the chunks are already upserted.
    A lost row leaves that chunk findable only through `course_chunks.doc_id`
    (its last writer) when the document is deleted, and outside the
    retrieval-side check — logged, not swallowed.
    """
    ids = [c for c in dict.fromkeys(chunk_ids) if c]
    if not ids or not doc_id:
        return
    rows = [{"chunk_id": cid, "doc_id": doc_id} for cid in ids]
    try:
        for i in range(0, len(rows), _ID_BATCH):
            table("course_chunk_sources").upsert(
                rows[i : i + _ID_BATCH], on_conflict="chunk_id,doc_id"
            )
    except Exception:
        logger.warning(
            "[RAG] could not record %s source row(s) for doc %s — deleting it "
            "may leave those chunks in retrieval (#758)",
            len(rows), doc_id, exc_info=True,
        )


@runs_as_service  # #115: rewrites shared course_chunks + both ledgers
def withdraw_document_chunks(doc_id: str, user_id: str) -> dict:
    """Take a deleted document's contributions out of `course_chunks` (#758).

    Called when a document is deleted, and by the indexer when it finds the
    document was deleted while it ran. For each chunk the document produced:

    * the uploader's contributor row goes, unless another of their LIVE
      documents still produces the same text;
    * the chunk itself goes once nobody holds it — no contributor left and no
      live source document. That covers every private-namespace row (they never
      have contributors, see the module docstring) and a shared row whose last
      contributor this was;
    * a shared row that survives is re-judged by the #629 rule, since the
      contributor that kept it shared may have been the one who just left.

    Idempotent and never raises: it runs after the delete is already recorded,
    so an exception would fail a request whose effect has happened. A failure
    is logged at ERROR; `match_course_chunks` already refuses chunks whose
    every source document is deleted, and re-running (or
    `scripts/backfill_course_chunk_sources.py`) finishes the job.
    """
    try:
        return _withdraw_document_chunks(doc_id, user_id)
    except Exception:
        logger.error(
            "[RAG] withdrawing the chunks of deleted doc %s FAILED — retrieval "
            "still excludes them through their sources; re-run to clean up (#758)",
            doc_id, exc_info=True,
        )
        return {"considered": 0, "chunks_deleted": 0, "contributors_removed": 0,
                "to_private": 0, "failed": True}


def _batched_rows(name: str, columns: str, key: str, ids: list[str], order: str):
    for i in range(0, len(ids), _ID_BATCH):
        yield from page_all(
            table(name), columns,
            filters={key: _in_list(ids[i : i + _ID_BATCH])}, order=order,
        )


@runs_as_service  # #115: rewrites shared course_chunks + both ledgers
def withdraw_moved_document_chunks(doc_id: str, user_id: str, partition: str | None = None) -> dict:
    """Take a LIVE document's contributions out of the course partition it is
    leaving (a move to another course, services/documents/library.py),
    exactly as its deletion would: its chunks nobody else holds go, the
    uploader's contributor row goes unless another of their live documents
    still produces the text, and a shared row that survives is re-judged.
    Unlike a deletion the document stays live, so its own source-ledger rows
    on the surviving chunks (and `doc_id` on a pre-ledger row) are removed
    too — else it would keep counting as a live holder of them forever.

    ``partition``: only the chunks in that `course_chunks.course_id` (the
    course partition being left) — never the document's chunks in its new
    course, which an index may be writing meanwhile. None: all of them.

    RAISES on failure (no error boundary): the caller withdraws before the
    move is written and refuses the move when this fails, so a retry does it
    again (it is idempotent: every surviving chunk is re-judged on every
    call, so a retry after a failure part-way still makes a chunk private
    whose remaining contributors all opted out)."""
    return _withdraw_document_chunks(doc_id, user_id, moved=True, partition=partition)


def _chunks_of(doc_id: str) -> list[str]:
    """The ids of every chunk a document produced."""
    # Where to look: the source ledger, plus `doc_id` on the chunk row itself —
    # the only attribution for rows written before the ledger existed, and the
    # fallback when a ledger write was lost. Catalog rows are never a
    # document's (and `doc_id` on them is NULL anyway).
    candidates = dict.fromkeys(
        r["chunk_id"] for r in page_all(
            table("course_chunk_sources"), "chunk_id",
            filters={"doc_id": f"eq.{doc_id}"}, order="chunk_id",
        )
    )
    candidates.update(dict.fromkeys(
        r["id"] for r in page_all(
            table("course_chunks"), "id",
            filters={"doc_id": f"eq.{doc_id}", "category": "neq.catalog"},
            order="id",
        )
    ))
    return [c for c in candidates if c]


@runs_as_service  # #115: rewrites shared course_chunks + both ledgers
def withdraw_stale_chunks(row: dict, partition: str, keep: Collection[str]) -> bool:
    """After a complete index of ``row`` (the ``documents`` row it read) into
    ``partition``: take out what an EARLIER text of the document left there,
    every chunk but ``keep``, the ones just written. False when that failed
    (logged): the index is then unfinished, so the sweeper retries it. Nothing
    is touched once the document's text is no longer ``row``'s: a newer index
    owns its chunks. The ids are listed BEFORE that check, so what a newer text
    saved after it writes is never among them."""
    doc_id = row["id"]
    try:
        stale = [c for c in _chunks_of(doc_id) if c not in set(keep)]
        if not keep or not stale:
            return True
        now = table("documents").select(
            "extracted_text", filters={"id": f"eq.{doc_id}"}, limit=1)
        if now and now[0].get("extracted_text") == row.get("extracted_text"):
            _withdraw_document_chunks(
                doc_id, row["user_id"], moved=True, partition=partition, only=stale)
        return True
    except Exception:
        logger.error("[RAG] withdrawing the earlier chunks of doc %s FAILED", doc_id, exc_info=True)
        return False


def _withdraw_document_chunks(
    doc_id: str, user_id: str, *, moved: bool = False, partition: str | None = None,
    only: Collection[str] | None = None,
) -> dict:
    """`withdraw_document_chunks` without the error boundary; ``moved``: the
    document stays live (`withdraw_moved_document_chunks`); ``partition``:
    only that partition's chunks; ``only``: these chunk ids of its, not all."""
    ids = _chunks_of(doc_id) if only is None else list(only)
    counts = {"considered": 0, "chunks_deleted": 0, "contributors_removed": 0,
              "to_private": 0}
    if not ids:
        return counts

    present = {
        r["id"]: r for r in _batched_rows(
            "course_chunks", "id,visibility,category,course_id", "id", ids, "id")
        if r.get("category") != "catalog"
        and (partition is None or r.get("course_id") == partition)
    }
    ids = [c for c in ids if c in present]
    counts["considered"] = len(ids)
    if not ids:
        return counts

    sources: dict[str, set[str]] = {}
    for r in _batched_rows("course_chunk_sources", "chunk_id,doc_id", "chunk_id",
                           ids, "chunk_id,doc_id"):
        sources.setdefault(r["chunk_id"], set()).add(r["doc_id"])
    other_docs = sorted({d for docs in sources.values() for d in docs} - {doc_id})
    # Live documents only, and their owners: a source naming a deleted (or
    # vanished) document holds nothing up.
    live_owner: dict[str, str] = {}
    for i in range(0, len(other_docs), _ID_BATCH):
        for r in table("documents").select(
            "id,user_id",
            filters={"id": _in_list(other_docs[i : i + _ID_BATCH]),
                     "deleted_at": "is.null"},
        ) or []:
            live_owner[r["id"]] = r.get("user_id")

    contributors: dict[str, set[str]] = {}
    for r in _batched_rows("course_chunk_contributors", "chunk_id,user_id",
                           "chunk_id", ids, "chunk_id,user_id"):
        contributors.setdefault(r["chunk_id"], set()).add(r["user_id"])

    drop_contributor: list[str] = []
    drop_chunk: list[str] = []
    rejudge: dict[str, set[str]] = {}
    for cid in ids:
        holders = {live_owner[d] for d in sources.get(cid, ()) if d in live_owner}
        users = set(contributors.get(cid, ()))
        if user_id in users and user_id not in holders:
            drop_contributor.append(cid)
            users.discard(user_id)
        if not users and not holders:
            drop_chunk.append(cid)
        elif users:
            # Every survivor, not only the ones this call took a contributor
            # from: a retry after a failure part-way finds the contributor
            # already gone, and must still re-judge what is left.
            rejudge[cid] = users

    for i in range(0, len(drop_contributor), _ID_BATCH):
        table("course_chunk_contributors").delete(filters={
            "chunk_id": _in_list(drop_contributor[i : i + _ID_BATCH]),
            "user_id": f"eq.{user_id}",
        })
    counts["contributors_removed"] = len(drop_contributor)

    # DELETE, not a visibility flip (same reason as
    # scripts/backfill_document_shareability.py): a flipped row stays
    # reachable through `uploader_id` and the contributor clause. The FKs
    # cascade its contributor and source rows.
    for i in range(0, len(drop_chunk), _ID_BATCH):
        table("course_chunks").delete(filters={"id": _in_list(drop_chunk[i : i + _ID_BATCH])})
    counts["chunks_deleted"] = len(drop_chunk)

    counts["to_private"] = _rejudge(rejudge, present)

    if moved:
        _detach_document(doc_id, [c for c in ids if c not in set(drop_chunk)])

    logger.info(
        "[RAG] withdrew deleted doc %s: %s chunk(s) deleted, %s contributor "
        "row(s) removed, %s flipped private (of %s)",
        doc_id, counts["chunks_deleted"], counts["contributors_removed"],
        counts["to_private"], counts["considered"],
    )
    return counts


def _rejudge(rejudge: dict[str, set[str]], present: dict[str, dict]) -> int:
    """Flip to private each surviving shared chunk whose remaining
    contributors (``rejudge``: {chunk id: users}) have all opted out; how
    many flipped."""
    if not rejudge:
        return 0
    flags = _share_flags({u for users in rejudge.values() for u in users})
    to_private = [
        cid for cid, users in rejudge.items()
        if (present[cid].get("visibility") or SHARED) == SHARED
        and not any(flags.get(u, True) for u in users)
    ]
    for i in range(0, len(to_private), _ID_BATCH):
        table("course_chunks").update(
            {"visibility": PRIVATE},
            filters={"id": _in_list(to_private[i : i + _ID_BATCH])},
            prefer_return_minimal=True,
        )
    return len(to_private)


def _detach_document(doc_id: str, chunk_ids: list[str]) -> None:
    """A moved document stops being a source of the chunks it left that
    survive (another student's): its ledger rows go, and `doc_id` on a row
    that still names it (the pre-ledger attribution) is cleared."""
    for i in range(0, len(chunk_ids), _ID_BATCH):
        batch = _in_list(chunk_ids[i : i + _ID_BATCH])
        table("course_chunk_sources").delete(filters={"chunk_id": batch, "doc_id": f"eq.{doc_id}"})
        table("course_chunks").update(
            {"doc_id": None},
            filters={"id": batch, "doc_id": f"eq.{doc_id}"},
            prefer_return_minimal=True,
        )


def _in_list(values: list[str]) -> str:
    """A PostgREST ``in.(…)`` operand list, each value quoted.

    Chunk ids are sha256 hex and safe by construction, but user ids are not
    ours to characterise — inside a logic list a bare value ends at the first
    comma or paren, so one unlucky id would silently reshape the filter into a
    different (wider or narrower) query rather than erroring. `pg_quote_value`
    is the repo's rule for any interpolated value; applied uniformly here so
    the two call sites cannot drift apart.
    """
    return f"in.({','.join(pg_quote_value(v) for v in values)})"


def _share_flags(user_ids: Iterable[str]) -> dict[str, bool]:
    """Stored `share_class_context` per user id, defaulting to opted in.

    Only an explicit ``false`` opts out, so users with no row are simply
    absent from the result and every caller must treat absence as True.
    """
    ids = [u for u in dict.fromkeys(user_ids) if u]
    if not ids:
        return {}
    flags: dict[str, bool] = {}
    for i in range(0, len(ids), _ID_BATCH):
        batch = ids[i : i + _ID_BATCH]
        rows = table("user_settings").select(
            "user_id,share_class_context",
            filters={"user_id": _in_list(batch)},
        )
        for row in rows or []:
            flags[row["user_id"]] = row.get("share_class_context") is not False
    return flags


@runs_as_service  # #115: rewrites shared course_chunks visibility
def resync_user_chunk_visibility(user_id: str) -> dict:
    """Recompute `visibility` on every shared-namespace chunk `user_id` fed.

    Runs when the Class Intel toggle moves (`PATCH /api/profile/{id}/settings`).
    A chunk is `shared` while at least one of its contributors is opted in, and
    `private` once none are — at which point it stays retrievable for its
    contributors through `match_course_chunks`' contributor clause and for
    nobody else.

    Returns a counts dict so the caller can log what moved. Raises nothing:
    every read below raises on a PostgREST error, and this runs as a
    post-response BackgroundTask where an exception would vanish — the student
    would see the toggle succeed while their uploads stayed in classmates'
    retrieval indefinitely. A failure is logged and counted
    (`rag.visibility_resync_failed`) so the gap is visible and an operator can
    re-run it; the function is idempotent, so re-running is always safe.
    """
    try:
        return _resync_user_chunk_visibility(user_id)
    except Exception as e:
        logger.error(
            "[RAG] chunk-visibility resync FAILED for user %s — their Class "
            "Intel setting is not yet reflected in course_chunks (#629)",
            user_id, exc_info=True,
        )
        log_event(
            "rag.visibility_resync_failed",
            category="error",
            user_id=user_id,
            payload={"error_type": type(e).__name__},
        )
        return {"to_private": 0, "to_shared": 0, "considered": 0, "failed": True}


def _resync_user_chunk_visibility(user_id: str) -> dict:
    """`resync_user_chunk_visibility` without the error boundary."""
    contributed = [
        r["chunk_id"]
        for r in page_all(
            table("course_chunk_contributors"),
            "chunk_id",
            filters={"user_id": f"eq.{user_id}"},
            # Total order, as `page_all` requires: the PK is
            # (chunk_id, user_id) and `user_id` is pinned by the filter, so
            # `chunk_id` alone is unique across this result set.
            order="chunk_id",
        )
        if r.get("chunk_id")
    ]
    chunk_ids = list(dict.fromkeys(contributed))
    if not chunk_ids:
        return {"to_private": 0, "to_shared": 0, "considered": 0}

    # Every contributor of those chunks, not just this user: the rule is "any
    # opted-in contributor keeps it shared", so the other uploaders' flags
    # decide the outcome as much as this one's.
    #
    # PAGED, and that is load-bearing rather than tidiness. A popular chunk has
    # one ledger row per uploader, so a class of 60 students who all uploaded
    # the same slide deck puts ~60 rows behind every chunk id in the batch. A
    # plain `select` would hit PostgREST's `max_rows` cap, which answers 206 —
    # a 2xx, so `raise_for_status()` lets it through — and the chunks whose rows
    # fell off the end would look uncontributed. Privatising THOSE is not the
    # safe direction: it withdraws material 59 opted-in students legitimately
    # shared, from the whole class, on the strength of a truncated read.
    contributors: dict[str, set[str]] = {}
    for i in range(0, len(chunk_ids), _ID_BATCH):
        batch = chunk_ids[i : i + _ID_BATCH]
        for row in page_all(
            table("course_chunk_contributors"),
            "chunk_id,user_id",
            filters={"chunk_id": _in_list(batch)},
            # Total order: (chunk_id, user_id) is the primary key.
            order="chunk_id,user_id",
        ):
            contributors.setdefault(row["chunk_id"], set()).add(row["user_id"])

    flags = _share_flags({u for users in contributors.values() for u in users})

    current: dict[str, str] = {}
    for i in range(0, len(chunk_ids), _ID_BATCH):
        batch = chunk_ids[i : i + _ID_BATCH]
        rows = table("course_chunks").select(
            "id,visibility", filters={"id": _in_list(batch)},
        )
        for row in rows or []:
            current[row["id"]] = row.get("visibility") or SHARED

    to_private: list[str] = []
    to_shared: list[str] = []
    for cid in chunk_ids:
        if cid not in current:
            continue
        users = contributors.get(cid)
        if not users:
            # The id came OUT of this user's ledger rows, so a complete read
            # cannot return none for it: their own row was deleted between the
            # two reads. SKIP rather than assume sole ownership — assuming it
            # would privatise a chunk whose co-contributors we simply failed to
            # see, and the chunk is no longer this user's to withdraw anyway.
            logger.info(
                "[RAG] chunk %s lost its contributor rows mid-resync for user "
                "%s — leaving its visibility alone", cid, user_id,
            )
            continue
        desired = SHARED if any(flags.get(u, True) for u in users) else PRIVATE
        if current[cid] == desired:
            continue
        (to_private if desired == PRIVATE else to_shared).append(cid)

    for ids, desired in ((to_private, PRIVATE), (to_shared, SHARED)):
        for i in range(0, len(ids), _ID_BATCH):
            batch = ids[i : i + _ID_BATCH]
            table("course_chunks").update(
                {"visibility": desired},
                filters={"id": _in_list(batch)},
                prefer_return_minimal=True,
            )

    if to_private or to_shared:
        logger.info(
            "[RAG] resynced chunk visibility for user %s: %s -> private, "
            "%s -> shared (of %s contributed)",
            user_id, len(to_private), len(to_shared), len(chunk_ids),
        )
    return {
        "to_private": len(to_private),
        "to_shared": len(to_shared),
        "considered": len(chunk_ids),
    }


@runs_as_service  # the source ledger and other students' documents: ids and school ids only, for ONE named reader
def shared_in_reader_school(chunk_ids: Iterable[str], reader: str) -> set[str]:
    """The ids among `chunk_ids` that `app_auth.chunk_in_reader_school` passes
    for `reader` — the school half of the `course_chunks` SELECT policy, for a
    by-id read that runs as the service role (`rag_service.chunks_for_ids`) and
    so no longer meets the policy. Apply it to SHARED rows that are not the
    reader's own; the reader's own rows are theirs whatever their school.

    The SQL rule, mirrored: a chunk with no recorded source passes; otherwise
    one of its live (not in Trash) source documents must be at a school the
    reader is enrolled at (`enrollments` -> `course_offerings.course_id` ->
    `courses.school_id`, as `academics.require_courses_in_account_school`
    derives it), compared IS NOT DISTINCT FROM, so a schoolless course matches
    only a schoolless course and a reader with no enrollment gets only the
    unsourced rows. Five bounded reads per call at most, never one per chunk.
    """
    from services.academics import user_enrollment_ids

    ids = sorted({c for c in chunk_ids if c})
    if not ids:
        return set()
    docs_of: dict[str, set[str]] = {}
    for r in _batched_rows("course_chunk_sources", "chunk_id,doc_id", "chunk_id", ids, "chunk_id"):
        if r.get("chunk_id") and r.get("doc_id"):
            docs_of.setdefault(r["chunk_id"], set()).add(r["doc_id"])
    passed = {c for c in ids if c not in docs_of}
    if not docs_of or not reader:
        return passed
    reader_offerings = {e["offering_id"] for e in user_enrollment_ids(reader) if e.get("offering_id")}
    if not reader_offerings:
        return passed
    doc_ids = sorted({d for ds in docs_of.values() for d in ds})
    offering_of = {
        r["id"]: r["offering_id"]
        for r in _batched_rows("documents", "id,offering_id,deleted_at", "id", doc_ids, "id")
        if r.get("offering_id") and r.get("deleted_at") is None
    }
    offerings = sorted(reader_offerings | set(offering_of.values()))
    course_of = {
        r["id"]: r["course_id"]
        for r in _batched_rows("course_offerings", "id,course_id", "id", offerings, "id")
        if r.get("course_id")
    }
    courses = sorted(set(course_of.values()))
    school_of = {r["id"]: r.get("school_id") for r in _batched_rows("courses", "id,school_id", "id", courses, "id")}
    # A missing offering/course is a failed JOIN in SQL: it names no school, not the NULL one.
    reader_schools = {school_of[course_of[o]] for o in reader_offerings if course_of.get(o) in school_of}
    for chunk, docs in docs_of.items():
        for d in docs:
            course = course_of.get(offering_of.get(d, ""))
            if course in school_of and school_of[course] in reader_schools:
                passed.add(chunk)
                break
    return passed
