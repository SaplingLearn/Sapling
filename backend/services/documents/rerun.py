"""
backend/services/documents/rerun.py

A student reads their own document again: the body of
``POST /api/documents/doc/{id}/rerun`` (routes/document_rerun.py).

The upload's one pipeline (``agents.document.run_document_agents``) runs again
over the kept original, with this module's save (:class:`RerunSave`) as its
step before the graph merge.

:func:`open_rerun` answers before the stream opens: the document is the
student's and live, in a course they are enrolled in (404 otherwise), with an
original still stored (409), not being read already (409), within the hourly
limit (429). The slot it takes is held until the run ends.

What a run writes
-----------------
* ONE conditional update: ``summary`` and ``concept_notes`` (this run's
  concepts, then the earlier ones it did not find), plus, only when the text
  came out different, ``extracted_text`` and the row's index claim. It applies
  only while the document is live, in the same offering, linked to the same
  original and (new text) not being indexed. Before it nothing is written.
* The graph merge: nodes and prerequisite edges, through
  ``apply_graph_update``. Nothing is removed and no mastery moves.
* New text only: the old text's chunks are withdrawn and the document indexed
  again, after the stream. The update itself takes the index lease, so the
  sweeper cannot index the new text before the old chunks are withdrawn; a
  process that dies there leaves a lease that expires, and the sweeper
  finishes it.

Never written: ``category``, ``shareability``, assignments, XP. The merge
dispatches no achievement (``achievements=False``), so none pays XP.
``share_block_reason`` is only ever set where it was empty.
"""
from __future__ import annotations

import asyncio
import logging
import threading
from collections.abc import Iterator
from contextlib import AbstractContextManager, aclosing, contextmanager
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from pydantic_ai.exceptions import UnexpectedModelBehavior, UsageLimitExceeded

from agents.deps import SaplingDeps
from agents.document import ConceptsCapped, DocumentProcessingResult
from agents.tools.graph import apply_concepts_to_graph
from db.connection import table
from db.scope import service_scope
from services import abuse_limits, document_pipeline, events_service, pg_lease
from services.academics import offering_course_id, require_course_enrollment
from services.agent_events import SaplingEvent, sapling_event_to_sse
from services.chunk_visibility import withdraw_moved_document_chunks
from services.concept_dedupe import (
    MAX_NEW_CONCEPTS_PER_DOCUMENT,
    ConceptPlan,
    course_concept_names_all,
    plan_concepts,
    same_concept,
)
from services.document_indexing import INDEX_LEASE_SECONDS, INDEXING, index_document
from services.documents import originals
from services.documents.errors import (
    DocumentError,
    OriginalNotFound,
    OriginalUnavailable,
    RerunConflict,
)
from services.documents.library import read_owned_document
from services.documents.post_roll import _spawn_post_roll, hold_task
from services.documents.stream import _failed_frames, _held_frames
from services.documents.upload import _budget_failed_frames, _has_usable_text
from services.encryption import (
    bind,
    decrypt_if_present,
    decrypt_json,
    encrypt_if_present,
    encrypt_json,
)
from services.extraction_service import extract_text_from_file
from services.llm_budget import LLMBudgetExceeded
from services.request_limits import aenforce_abuse_limit
from services.share_screen import screen_for_sharing
from services.upload_validation import name_for_type

logger = logging.getLogger(__name__)

NOT_FOUND = "Document not found."
NO_ORIGINAL = "This document has no saved file to read again."
NO_COURSE = "This document isn't in a course. Move it into one, then read it again."
ALREADY_RUNNING = "This document is already being read. Wait for that to finish."

FAILED = "Reading this document again failed. Nothing was changed. Please try again."
UNREADABLE = "No text could be read from the saved file. Nothing was changed."
CHANGED = (
    "This document was changed or is being indexed right now, so nothing was saved. "
    "Try again in a few minutes."
)
MERGE_FAILED = (
    "The summary and key concepts were updated, but the concepts could not be added to "
    "your tree. Read the document again to add them."
)
MERGE_FAILED_CODE = "graph_merge_failed"


class RerunFailed(DocumentError):
    """The run ended before its save: the document is as it was. ``detail``
    is the stream's error message."""


# ── one run per document ────────────────────────────────────────────────────

#: How long the lease outlives a process that stopped renewing it.
RUN_LEASE_TTL_S = 120

_guard = threading.Lock()
_running: set[str] = set()


@contextmanager
def _run_slot(document_id: str) -> Iterator[None]:
    """The document's one run: this process's set first, then the
    cross-replica lease (services/pg_lease.py; with the database unable to
    answer, the set is the whole guard)."""
    with _guard:
        if document_id in _running:
            raise RerunConflict(ALREADY_RUNNING)
        _running.add(document_id)
    try:
        with pg_lease.lease(f"document_rerun:{document_id}", RUN_LEASE_TTL_S) as held:
            if not held:
                raise RerunConflict(ALREADY_RUNNING)
            yield
    finally:
        with _guard:
            _running.discard(document_id)


class _Slot:
    """`_run_slot` held across an async run: entered and left on worker
    threads (the lease is a sync round trip), released exactly once."""

    def __init__(self, document_id: str):
        self._cm: AbstractContextManager[None] = _run_slot(document_id)
        self._held = False

    def _enter(self) -> None:
        self._cm.__enter__()
        self._held = True

    def _leave(self) -> None:
        held, self._held = self._held, False
        if held:
            self._cm.__exit__(None, None, None)

    async def take(self) -> None:
        # Shielded: a request cancelled while the claim is on its way must
        # still give back what the claim then gets.
        claim = hold_task(asyncio.to_thread(self._enter), "rerun_slot", log_failure=False)
        try:
            await asyncio.shield(claim)
        except asyncio.CancelledError:
            claim.add_done_callback(lambda _t: self.release_soon())
            raise

    async def release(self) -> None:
        await asyncio.to_thread(self._leave)

    def release_soon(self) -> None:
        """:meth:`release` for a caller that cannot await (it was cancelled)."""
        if self._held:
            hold_task(asyncio.to_thread(self._leave), "rerun_slot")


# ── before the stream ───────────────────────────────────────────────────────


@dataclass
class Rerun:
    """One admitted run. ``slot`` is held from here on."""

    document_id: str
    user_id: str
    course_id: str
    offering_id: str
    blob_sha256: str
    request_id: str
    slot: _Slot
    #: The stream's body has begun, so it releases the slot itself.
    begun: bool = False

    def settle(self) -> None:
        """Give the slot back when the stream's body never ran (the client
        was gone first). The response calls it once it has ended."""
        if not self.begun:
            self.slot.release_soon()


def _still_stored(sha256: str) -> bool:
    try:
        return originals.enabled() and bool(originals.blob_rows([sha256]))
    except Exception as exc:  # noqa: BLE001  (any failure is the fixed 503; logged by type)
        logger.error("rerun: could not tell whether an original is stored (%s)",
                     type(exc).__name__)
        raise OriginalUnavailable(OriginalUnavailable.DETAIL) from None


async def open_rerun(document_id: str, user_id: str, request_id: str) -> Rerun:
    """Admit a run (module docstring). Raises OriginalNotFound (404),
    RerunConflict (409), OriginalUnavailable (503) and the HTTP errors of the
    enrollment gate (404) and the hourly limit (429)."""
    doc = await read_owned_document(
        document_id, user_id, columns="id,offering_id,blob_sha256")
    if doc is None:
        raise OriginalNotFound(NOT_FOUND)
    sha256 = doc.get("blob_sha256")
    if not sha256 or not await asyncio.to_thread(_still_stored, sha256):
        raise RerunConflict(NO_ORIGINAL)
    offering_id = doc.get("offering_id")
    course_id = await asyncio.to_thread(offering_course_id, offering_id) if offering_id else None
    if not offering_id or not course_id:
        raise RerunConflict(NO_COURSE)
    # #115, as the concept scan: a dropped course's document is readable, but
    # nothing more is written to that course's graph from it.
    await asyncio.to_thread(require_course_enrollment, user_id, course_id)

    slot = _Slot(document_id)
    await slot.take()
    try:
        await aenforce_abuse_limit(abuse_limits.DOCUMENT_RERUN, user_id)
    except BaseException:
        slot.release_soon()
        raise
    return Rerun(document_id=document_id, user_id=user_id, course_id=course_id,
                 offering_id=offering_id, blob_sha256=sha256, request_id=request_id, slot=slot)


# ── what changed ────────────────────────────────────────────────────────────


def _distinct(names: list[str]) -> list[str]:
    out: list[str] = []
    for name in names:
        if not any(same_concept(name, seen) for seen in out):
            out.append(name)
    return out


def compare_concepts(
    found: list[str], earlier: list[str], plan: ConceptPlan,
) -> dict[str, list[str]]:
    """This run's concepts against the document's earlier ones.

    ``added``: found now, not among the earlier ones, and on the tree once
    ``plan`` (the merge's own) is written. A new concept the per-document cap
    leaves out is in none of the lists: the student would look for a leaf that
    is not there. ``concepts_capped`` on the result counts those."""
    def among(name: str, others: list[str]) -> bool:
        return any(same_concept(name, other) for other in others)

    return {
        "added": _distinct([n for n in found if not among(n, earlier) and among(n, plan.names)]),
        "kept": _distinct([n for n in found if among(n, earlier)]),
        "not_found": [n for n in earlier if not among(n, found)],
    }


# ── the save ────────────────────────────────────────────────────────────────


@dataclass
class _Stored:
    """The document as the run found it, opened."""

    file_name: str
    text: str | None
    notes: list[dict]
    share_block_reason: str | None


def _earlier_notes(document_id: str, raw) -> list[dict]:
    """The stored concept notes. Raises when they do not open: saving over
    concepts that could not be read would lose them."""
    if isinstance(raw, str):
        raw = decrypt_json(raw, bind=bind("documents", "concept_notes", document_id))
    return [n for n in raw if isinstance(n, dict) and n.get("name")] if isinstance(raw, list) else []


def _read_stored(run: Rerun) -> _Stored:
    """Read once the slot is held, so no other run can write between this
    and the save."""
    rows = table("documents").select(
        "id,file_name,extracted_text,concept_notes,share_block_reason",
        filters={"id": f"eq.{run.document_id}", "user_id": f"eq.{run.user_id}",
                 "deleted_at": "is.null"},
        limit=1)
    if not rows:
        raise RerunFailed(CHANGED)
    row = rows[0]
    return _Stored(
        file_name=row.get("file_name") or "",
        text=decrypt_if_present(
            row.get("extracted_text"), bind=bind("documents", "extracted_text", run.document_id)),
        notes=_earlier_notes(run.document_id, row.get("concept_notes")),
        share_block_reason=row.get("share_block_reason"),
    )


def _read_original(run: Rerun, file_name: str) -> str:
    """The text of the kept original, extracted again."""
    try:
        scope = originals.school_scope(originals.school_scope_for_offering(run.offering_id))
    except LookupError:
        scope = None  # any scope that holds the bytes will do
    found = originals.find_original_sync(run.blob_sha256, prefer_scope=scope)
    if found is None:
        raise RerunFailed(NO_ORIGINAL)
    return extract_text_from_file(
        found.data, name_for_type(file_name, found.mime_type), found.mime_type)


@dataclass
class RerunSave:
    """The run's one write, made by the pipeline before its graph merge."""

    run: Rerun
    stored: _Stored
    text: str
    #: True from the moment the update is about to be sent: from then on the
    #: run finishes whether or not its reader is still there
    #: (`stream._held_frames`), so new notes never go without their merge.
    started: bool = False
    #: The result the row was saved from; None until the save is made.
    result: DocumentProcessingResult | None = None
    plan: ConceptPlan | None = None
    changes: dict[str, list[str]] = field(default_factory=dict)

    @property
    def text_changed(self) -> bool:
        return self.text != self.stored.text

    def _write(self, result: DocumentProcessingResult) -> None:
        names = [c.name for c in result.concepts.concepts]
        # The merge's own plan, read before it: afterwards every concept it
        # wrote is an existing one.
        self.plan = plan_concepts(
            names, course_concept_names_all(self.run.user_id, self.run.course_id),
            limit=MAX_NEW_CONCEPTS_PER_DOCUMENT)
        self.changes = compare_concepts(names, [n["name"] for n in self.stored.notes], self.plan)
        self._update(result)

    def _update(self, result: DocumentProcessingResult) -> None:
        run, doc_id = self.run, self.run.document_id
        missing = set(self.changes["not_found"])
        notes = [{"name": c.name, "description": c.description} for c in result.concepts.concepts]
        notes += [n for n in self.stored.notes if n["name"] in missing]
        sealed_notes = encrypt_json(notes, bind=bind("documents", "concept_notes", doc_id))
        values: dict = {"concept_notes": sealed_notes}
        if result.summary.abstract.strip():
            values["summary"] = encrypt_if_present(
                result.summary.abstract, bind=bind("documents", "summary", doc_id))
        # The original and the course the run worked from: a takedown or a
        # move since it began refuses the write.
        filters = {
            "id": f"eq.{doc_id}", "user_id": f"eq.{run.user_id}", "deleted_at": "is.null",
            "blob_sha256": f"eq.{run.blob_sha256}", "offering_id": f"eq.{run.offering_id}",
        }
        if self.text_changed:
            now = datetime.now(timezone.utc)
            cutoff = (now - timedelta(seconds=INDEX_LEASE_SECONDS)).strftime("%Y-%m-%dT%H:%M:%SZ")
            filters["or"] = f"(index_status.neq.{INDEXING},index_leased_at.lt.{cutoff})"
            values["extracted_text"] = encrypt_if_present(
                self.text, bind=bind("documents", "extracted_text", doc_id))
            # Claimed for `_reindex`, not queued (module docstring).
            values["index_status"] = INDEXING
            values["index_leased_at"] = now.strftime("%Y-%m-%dT%H:%M:%SZ")
            values["index_attempts"] = 1
            values["index_error"] = None
            reason = screen_for_sharing(self.text).reason
            if reason and not self.stored.share_block_reason:
                values["share_block_reason"] = reason
        # The server's columns (index_*, extracted_text, share_block_reason)
        # are not the student's to write; the filters name their own row.
        with service_scope():
            try:
                written = table("documents").update(values, filters=filters)
            except Exception:
                if not self._written_despite(sealed_notes):
                    raise
                logger.warning("rerun: the save of document %s raised after it was written",
                               doc_id, exc_info=True)
                return
        if not written:
            raise RerunFailed(CHANGED)

    def _written_despite(self, sealed_notes: str) -> bool:
        """Whether an update whose answer was lost went in anyway. The sealed
        notes carry a fresh nonce, so finding them means it did."""
        rows = table("documents").select(
            "id,concept_notes", filters={"id": f"eq.{self.run.document_id}"}, limit=1)
        return bool(rows) and rows[0].get("concept_notes") == sealed_notes

    async def before_merge(self, result: DocumentProcessingResult) -> None:
        self.started = True
        await asyncio.to_thread(self._write, result)
        self.result = result


def _reindex(document_id: str, user_id: str) -> None:
    """New text: the old text's chunks out, then the new text's in, on the
    index claim the save took. Old chunks this could not withdraw are the
    index's to finish: it counts as done only once they are gone, and the
    sweeper retries it until then (chunk_visibility.withdraw_stale_chunks)."""
    try:
        withdraw_moved_document_chunks(document_id, user_id)
    except Exception:  # noqa: BLE001  (logged; the index is not done until they are out, below)
        logger.error("rerun: withdrawing the old chunks of doc %s failed", document_id,
                     exc_info=True)
    index_document(document_id, claimed=True)


# ── the stream ──────────────────────────────────────────────────────────────


async def _merge_again(save: RerunSave) -> DocumentProcessingResult | None:
    """The one retry of a graph merge that raised after the save. None when
    it failed too. Writing a concept that is already there is a no-op."""
    run, result, plan = save.run, save.result, save.plan
    if result is None or plan is None:  # pragma: no cover - only called once saved
        return None
    try:
        merged = await apply_concepts_to_graph(
            run.user_id, run.course_id, plan.names, achievements=False)
    except Exception:
        logger.exception("rerun: the graph merge of document %s failed twice", run.document_id)
        return None
    capped = plan.capped()
    return result.model_copy(update={
        "graph_updated": merged > 0,
        "concepts_capped": ConceptsCapped(**capped) if capped else None,
    })


def _result_frames(save: RerunSave, result: DocumentProcessingResult) -> list[dict]:
    """The `result` + `done` pair, and the run's usage event."""
    run, changes = save.run, save.changes
    events_service.log_event(
        "document.rerun", category="usage", user_id=run.user_id, request_id=run.request_id,
        payload={**{key: len(names) for key, names in changes.items()},
                 "text_changed": save.text_changed},
    )
    data = result.model_dump(mode="json")
    data["syllabus"] = None  # read, never saved: no date of it reached the calendar
    data["rerun"] = changes
    return [
        sapling_event_to_sse(SaplingEvent(
            type="result", step="finalize", message="Processing complete.", data=data)),
        sapling_event_to_sse(SaplingEvent(
            type="status", step="done", message="Saved.",
            data={"document_id": run.document_id})),
    ]


def _merge_failed_frames(run: Rerun) -> list[dict]:
    """The save stands and the tree was not updated: said as such, never as
    "nothing was changed"."""
    return [
        sapling_event_to_sse(SaplingEvent(
            type="error", step="failed", message=MERGE_FAILED,
            data={"request_id": run.request_id, "code": MERGE_FAILED_CODE})),
        sapling_event_to_sse(SaplingEvent(
            type="status", step="done", message="Failed.",
            data={"document_id": run.document_id})),
    ]


class _Relay:
    """What `_held_frames` reads of the upload's `DocumentSave`: whether the
    save has started. The run's save exists only once its text is read."""

    def __init__(self) -> None:
        self.save: RerunSave | None = None

    @property
    def started(self) -> bool:
        return self.save is not None and self.save.started


def _abandon(relay: _Relay, work: asyncio.Task) -> None:
    if not relay.started:
        work.cancel()


async def _work(run: Rerun, relay: _Relay, tail: list[dict]):
    """The run's frames up to its last ones, which go into ``tail``. Raises
    when it ends before the save."""
    yield sapling_event_to_sse(SaplingEvent(
        type="status", step="start", message="Reading the saved file again..."))
    stored = await asyncio.to_thread(_read_stored, run)
    yield sapling_event_to_sse(document_pipeline.extracting_text_event())
    text = await asyncio.to_thread(_read_original, run, stored.file_name)
    yield sapling_event_to_sse(document_pipeline.extracted_text_event(len(text or "")))
    if not _has_usable_text(text):
        raise RerunFailed(UNREADABLE)

    save = relay.save = RerunSave(run=run, stored=stored, text=text)
    deps = SaplingDeps(user_id=run.user_id, course_id=run.course_id, supabase=None,
                       request_id=run.request_id)
    result: DocumentProcessingResult | None = None
    try:
        async with aclosing(document_pipeline.run_document_agents(
                text, deps, before_merge=save.before_merge, achievements=False)) as steps:
            async for step in steps:
                for event in document_pipeline.step_events(step):
                    yield sapling_event_to_sse(event)
                result = step.result or result
    except Exception:
        if save.result is None:
            raise
        logger.exception("rerun: the graph merge of document %s failed after its save",
                         run.document_id)
        result = await _merge_again(save)
    finally:
        # Whatever became of the merge, saved text has to be indexed.
        if save.result is not None and save.text_changed:
            _spawn_post_roll(("rerun_index", _reindex, run.document_id, run.user_id))
    tail.extend(_result_frames(save, result) if result is not None else _merge_failed_frames(run))


async def _frames(run: Rerun, relay: _Relay):
    """`_work`, the slot given back, then the closing frames: a client that
    has read `done` can start another run."""
    run.begun = True
    tail: list[dict] = []
    try:
        async with aclosing(_work(run, relay, tail)) as frames:
            async for frame in frames:
                yield frame
    except RerunFailed as exc:
        tail = _failed_frames(exc.detail, run.request_id)
    except LLMBudgetExceeded as exc:
        tail = _budget_failed_frames(exc, run.request_id)
    except (UsageLimitExceeded, UnexpectedModelBehavior) as exc:
        logger.warning("rerun: agent guardrails tripped for document %s", run.document_id,
                       exc_info=exc)
        tail = _failed_frames(FAILED, run.request_id)
    except Exception:
        logger.exception("rerun: document %s failed", run.document_id)
        tail = _failed_frames(FAILED, run.request_id)
    finally:
        await run.slot.release()
    for frame in tail:
        yield frame


def rerun_event_stream(run: Rerun):
    """The run's SSE frames, from a task the request does not own: a reader
    that goes away stops the run before its save, not after it."""
    relay = _Relay()
    return _held_frames(relay, _frames(run, relay), abandon=_abandon, label="document_rerun")
