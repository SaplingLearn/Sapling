"""
backend/services/documents/persistence.py

Saving an upload's outcome (#118, moved from routes/documents.py): the
idempotent-replay lookup and payload, the documents insert, the save an
inline upload makes before its graph merge (`DocumentSave`), and the
syllabus / graph post-steps.
"""
from __future__ import annotations

import asyncio
import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Callable

from agents.document import DocumentProcessingResult
from db.connection import is_unique_violation, table
from db.scope import service_scope
from services import events_service
from services.calendar_service import save_assignments_to_db
from services.concept_dedupe import MAX_NEW_CONCEPTS_PER_DOCUMENT, canonical_concepts, course_concept_names_all
from services.custom_courses import fill_code_from_syllabus
from services.documents_read import decrypt_document_row
from services.encryption import bind, encrypt_if_present, encrypt_json
from services.graph_service import apply_graph_update
from services.share_screen import screen_for_sharing
from services.xp_service import award_xp_safe

logger = logging.getLogger(__name__)


def _existing_doc_by_request_id(user_id: str, request_id: str) -> dict | None:
    """Return an existing documents row for this user + request_id, if any.

    The request_id column may not exist in older schemas — catch that and
    return None so deployments can ship the code before the migration runs.
    Defensive against non-list return shapes (mocked DBs, partial errors)
    so a misbehaving Supabase response can't masquerade as a cache hit.
    """
    try:
        rows = table("documents").select(
            "id,user_id,offering_id,file_name,category,summary,concept_notes,created_at,processed_at",
            filters={
                "user_id": f"eq.{user_id}",
                "request_id": f"eq.{request_id}",
                "deleted_at": "is.null",
            },
            limit=1,
        )
    except Exception:
        return None
    if not isinstance(rows, list) or not rows:
        return None
    first = rows[0]
    if not isinstance(first, dict):
        return None
    return decrypt_document_row(first)


def _replay_result_payload(row: dict) -> dict:
    """The idempotent-replay `result.data`, shaped like a fresh run's (#759).

    A fresh stream sends `DocumentProcessingResult.model_dump()`; the replay
    used to send the raw documents row under the same `result` event —
    `summary` a string instead of `{abstract}`, `concept_notes` instead of
    `concepts.concepts`, a top-level `category`. One event type now carries
    one shape. Only what the row persists can be reproduced: `headline`,
    `key_points`, confidence and rationale are absent, never invented.
    `id` and `replayed` are additions on top of the fresh keys; the
    document id is also on the trailing `status:done`, as on a fresh run.
    """
    category = row.get("category") or "other"
    notes = row.get("concept_notes")
    concepts = [
        {"name": n["name"], "description": n.get("description") or ""}
        for n in (notes if isinstance(notes, list) else [])
        if isinstance(n, dict) and n.get("name")
    ]
    return {
        "classification": {"category": category, "is_syllabus": category == "syllabus"},
        "summary": {"abstract": row.get("summary") or ""},
        "concepts": {"concepts": concepts},
        "syllabus": None,
        "graph_updated": False,
        "id": row.get("id"),
        "replayed": True,
    }


#: PostgREST's code for "column not found in the schema cache", plus the
#: Postgres wording it wraps. Either shape means a column is genuinely absent
#: rather than the row being bad.
_MISSING_COLUMN_MARKERS = ("PGRST204", "does not exist", "Could not find the")

#: The one column `_persist_document` still ships ahead of: `page_count`
#: (20261125062932_library_folders.sql), the Library's display-only Pages
#: column, whose migration is newer than the last production promotion
#: (2026-11-17). Anything else reported absent is schema drift and must
#: surface: `request_id` (0018), `shareability` (20260920080526),
#: `index_status` / `index_attempts` / `shareability_confidence`
#: (20260921063714) and `share_block_reason` (20261114192924) are on every
#: environment, and a retry that dropped one of them is how a real loss of
#: the column would have stayed quiet. The Library's read tolerates the same
#: migration (`library._UNPROMOTED_COLS`). The two go together: delete this,
#: the retry below and that fallback once 20261125062932 is on production.
_DROPPABLE_COLUMNS = ("page_count",)


def _missing_column(exc: Exception) -> str | None:
    """Which droppable column a PostgREST error says is absent, or None.

    Reads the RESPONSE BODY, not `str(exc)`. `db/connection.py` raises through
    httpx's `raise_for_status()`, whose message is only `Client error '400 Bad
    Request' for url …` plus a link to MDN — the PGRST204 payload naming the
    column never appears in it. A guard written against the exception string
    therefore never fires, which is exactly how the first version of this
    escape hatch shipped as dead code and left every upload failing in the one
    window it existed to cover.

    Returns the column NAME rather than a bool so the retry drops only that
    one, and only when it is in `_DROPPABLE_COLUMNS`.
    """
    body = ""
    response = getattr(exc, "response", None)
    if response is not None:
        try:
            body = response.text or ""
        except Exception:
            body = ""
    if not body:
        body = str(exc)
    if not any(m in body for m in _MISSING_COLUMN_MARKERS):
        return None
    for col in _DROPPABLE_COLUMNS:
        if f"'{col}'" in body or f'"{col}"' in body:
            return col
    return None


def _written_despite(exc: Exception, doc_id: str, user_id: str) -> dict | None:
    """The row a failed insert call left behind, or None when it left none.

    An insert can be written and still raise: the answer is lost to a read
    timeout or a reset connection (the row carries the sealed text, so it is
    the largest write the upload makes). The row is then this attempt's own
    save, and the upload has to carry on from it: read as a failure, or as
    another attempt's document, nothing would ever run the merge, the
    syllabus save or the indexing for it.

    A 4xx is PostgREST answering that the insert was refused, so nothing was
    written and nothing is read. The id is minted by the caller, so a row
    under it can only be the one this call sent. A row that is written after
    this read (the insert still running server-side when the client gave up)
    is not seen: the upload reports a failure and the row stays as a saved
    document nothing finished.
    """
    status = getattr(getattr(exc, "response", None), "status_code", None)
    if isinstance(status, int) and 400 <= status < 500:
        return None
    try:
        rows = table("documents").select(
            "*", filters={"id": f"eq.{doc_id}", "user_id": f"eq.{user_id}"}, limit=1)
    except Exception:
        # Not known either way; the insert's own error is what gets raised.
        logger.exception("Could not check whether document %s was written", doc_id)
        return None
    if isinstance(rows, list) and rows and isinstance(rows[0], dict) and rows[0].get("id") == doc_id:
        return rows[0]
    return None


def _stored_confidence(classification) -> float | None:
    """The classifier's confidence as the row can hold it, or None.

    Only a real number in [0, 1] is stored — anything else would be rejected by
    `documents_shareability_confidence_check` and fail the whole insert. None
    reads as private at index time (#630), the safe direction.
    """
    value = getattr(classification, "confidence", None)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value) if 0.0 <= value <= 1.0 else None


def _persist_document(
    *,
    user_id: str,
    offering_id: str,
    filename: str,
    result: DocumentProcessingResult,
    request_id: str | None = None,
    course_id: str | None = None,
    char_count: int | None = None,
    extracted_text: str | None = None,
    page_count: int | None = None,
    blob_sha256: str | None = None,
) -> tuple[str, dict]:
    """Insert a documents row from an orchestrator result.

    Shared by both upload_document_sync and the streaming upload_document.
    The document keys on the OFFERING (0025), not the abstract course.
    summary + concept_notes are encrypted at the insert boundary; the
    returned row carries the plaintext shape so callers can pass it
    straight back to the client without an extra decrypt step.
    ``request_id`` (when provided) is stored verbatim for idempotent
    replay detection. ``course_id``/``char_count`` only feed the
    document.processed observability event (#117); they are not persisted
    on the row.

    ``blob_sha256`` IS persisted when given: the sha256 of the uploaded
    original kept for the document's school (#1087,
    services/documents/intake.py). Server-decided like the share columns, so
    it is only ever written here, as the service role; None (flag off, store
    not configured, any failure) leaves the column out of the insert.

    ``page_count`` IS persisted (the Library's Pages column); it is counted
    from the uploaded bytes by `services/documents/page_count.py` and is None
    whenever that cannot be known.

    ``extracted_text`` IS persisted, encrypted, and the row is enqueued for
    indexing (#482). The indexer used to write the text, which made the
    recovery path depend on the thing that failed: a document whose indexer
    never ran had nothing for a re-drive to work from. It is stripped from the
    returned row — `/upload/sync` hands that row to the client verbatim.
    Returns (document_id, full_row).

    One live document holds a (user_id, request_id) key
    (``documents_user_request_key``, 20261203100843). `_existing_doc_by_request_id`
    is check-then-act, so two attempts of one request can both miss it; the
    second insert is then refused (409, SQLSTATE 23505:
    ``db.connection.is_unique_violation``). That error is raised from here
    unchanged, once: it is not a missing column, so it is not retried, and
    nothing after the insert (the XP award, `document.processed`) runs. The
    caller reads the saved row back with `_existing_doc_by_request_id` and
    answers as the replay does. The inline routes make this insert BEFORE the
    graph merge (`DocumentSave`), so the attempt that loses merges nothing.

    An exception from here means this call's row is NOT in the table. A call
    that raised after its row was written (`_written_despite`) returns as a
    save does.

    The insert runs as the service role whatever `db_user_scope` says: the
    row carries what the server decided about the document (`shareability`,
    its confidence, the share screen's `share_block_reason`, its place in the
    indexing queue), and those columns are not the student's to write
    (20261203211425_schema_hardening_document_server_columns.sql holds a
    student's own token to their defaults). `user_id` is the caller's: both
    routes pass `require_self` first, and the worker reads it off the staged
    upload row.
    """
    now = datetime.now(timezone.utc).isoformat()
    concept_notes = [
        {"name": c.name, "description": c.description}
        for c in result.concepts.concepts
    ]
    summary = result.summary.abstract or None
    # Minted here (not by Postgres) so the 🔒 columns can be bound to it.
    doc_id = str(uuid.uuid4())
    row = {
        "id": doc_id,
        "user_id": user_id,
        "offering_id": offering_id,
        "file_name": filename,
        "category": result.classification.category,
        # #630: stored, not just acted on. Without a stored value, a re-index or
        # a backfill has nothing to reproduce the sharing decision from, and
        # `decide_visibility(None)` privatises everything — which is the same
        # shape of silent corpus loss as #628.
        "shareability": getattr(result.classification, "shareability", None),
        # #482: the confidence the sharing decision was made at. A re-drive
        # reads it back, because decide_visibility treats a missing confidence
        # as private — without it, recovering a correctly shared document
        # would silently privatise it.
        "shareability_confidence": _stored_confidence(result.classification),
        # The deterministic share screen's verdict on the uploaded text
        # (services/share_screen.py): NULL when nothing fired, else the rule
        # that holds this document out of the class pool whatever the
        # classifier answered. Stored so a re-index reproduces it; the indexer
        # also re-screens. No text here means nothing to screen yet: NULL, and
        # the indexer screens whatever it indexes.
        "share_block_reason": (
            screen_for_sharing(extracted_text).reason
            if extracted_text is not None else None
        ),
        "extracted_text": encrypt_if_present(
            extracted_text, bind=bind("documents", "extracted_text", doc_id)),
        # The Library's Pages column; None when the format has no fixed
        # pagination or the file would not parse (services/documents/page_count.py).
        "page_count": page_count,
        "index_status": "pending",
        "index_attempts": 0,
        "summary": encrypt_if_present(summary, bind=bind("documents", "summary", doc_id)),
        "concept_notes": (
            encrypt_json(concept_notes, bind=bind("documents", "concept_notes", doc_id))
            if concept_notes is not None else None
        ),
        "created_at": now,
        "processed_at": now,
    }
    if request_id:
        row["request_id"] = request_id
    if blob_sha256:
        row["blob_sha256"] = blob_sha256
    # `page_count` is the one column this insert may still be ahead of
    # (`_DROPPABLE_COLUMNS`): when PostgREST says it is absent, retry once
    # without it. Gated on the error BODY naming that column (`_missing_column`),
    # so any other failure, a different absent column included, is raised as
    # itself on the first attempt.
    for _ in range(len(_DROPPABLE_COLUMNS) + 1):
        try:
            with service_scope():
                inserted = table("documents").insert(row)
            break
        except Exception as exc:
            column = _missing_column(exc)
            if column is not None and column in row:
                logger.warning(
                    "documents insert rejected %r as absent — retrying without it. "
                    "The migration that adds it has not run in this environment.",
                    column,
                )
                row.pop(column)
                continue
            # The call raised, but did the row go in? See `_written_despite`.
            with service_scope():
                written = _written_despite(exc, doc_id, user_id)
            if written is None:
                raise
            logger.warning(
                "documents insert for %s raised (%s) after the row was written; "
                "carrying on with the saved row", doc_id, type(exc).__name__,
            )
            inserted = [written]
            break
    else:  # pragma: no cover — unreachable: each pass removes a column or raises
        raise RuntimeError("documents insert kept naming absent columns")
    full_row = dict(inserted[0] if inserted else row)
    full_row.pop("extracted_text", None)
    full_row["summary"] = summary
    full_row["concept_notes"] = concept_notes
    # The documents row above is the single shared insert point for both
    # upload_document_sync and the streaming upload_document (see docstring);
    # each calls this helper exactly once per logical upload, so awarding
    # here — keyed on the freshly-inserted document id — pays out exactly
    # once per upload and is a clean idempotent no-op on any retry.
    award_xp_safe(
        user_id, "document_uploaded",
        source_type="document", source_id=full_row["id"],
    )
    # #117: one document.processed per persisted document, covering both the
    # sync and the streaming agent path. Ids/counts only — never the text,
    # summary, or concept notes.
    events_service.log_event(
        "document.processed",
        category="usage",
        user_id=user_id,
        request_id=request_id,
        payload={
            "document_id": full_row["id"],
            "category": result.classification.category,
            "course_id": course_id,
            "char_count": char_count,
        },
    )
    return full_row["id"], full_row


class UploadSuperseded(Exception):
    """Another attempt of this upload's request saved the document first
    (``documents_user_request_key`` refused this insert). ``winner`` is the
    row it saved, as `_existing_doc_by_request_id` reads it: answer with it,
    as the idempotent replay does, and run nothing else for this attempt."""

    def __init__(self, winner: dict):
        super().__init__(winner)
        self.winner = winner


class UploadNotSaved(Exception):
    """The documents insert failed for a reason other than the unique key
    refusing it (or the key refused it and no saved row can be read back):
    this attempt saved nothing. The insert's own error is ``__cause__``."""


@dataclass
class DocumentSave:
    """One inline upload's save, made BEFORE its graph merge.

    The replay lookup both routes start with is check-then-act: two attempts
    carrying one X-Request-ID can both miss it and both run the pipeline. The
    unique (user_id, request_id) key lets only one insert through, but while
    the insert came last the attempt that lost had already merged its
    concepts into the graph, saved its syllabus dates and run the backstop.
    So the insert is the claim now: `before_merge` is the pipeline's step
    between extraction and the merge (`agents.document.BeforeMerge`), it
    saves the row, and the attempt that loses is stopped there with
    `UploadSuperseded` and answers with the winner's document.

    What that costs: a merge that fails after the save no longer fails the
    upload (the document is in the library; the caller logs it, sets
    `merge_failed` and `_graph_backstop` tries once more), and the steps
    after the save are no longer redone by a retry (the retry replays the
    saved row). So once `started` is set they must not be lost with the
    request: both callers run the upload in a task the request does not own
    (`post_roll.hold_task`), and a request cancelled after the save began
    leaves that task running to its end. Only the process dying between the
    insert and the merge still leaves a saved document whose concepts were
    never merged, where before it left nothing and the retry redid both.

    The queued path does not use this: its worker is alone on the upload row
    (every stage is a compare-and-swap on its owner token) and a re-delivered
    job has to be able to merge again.
    """

    user_id: str
    offering_id: str
    filename: str
    request_id: str | None
    course_id: str
    extracted_text: str
    #: Counted from the uploaded bytes, only when the row is about to be saved.
    page_count: Callable[[], int | None]
    #: The kept original's sha256 (#1087, services/documents/intake.py), or None.
    blob_sha256: str | None = None
    doc_id: str | None = None
    #: The saved row, as `_persist_document` returns it (plaintext shape).
    row: dict | None = None
    #: The result the row was saved from (`graph_updated` False).
    result: DocumentProcessingResult | None = None
    #: The pipeline's last word, set by the caller once it has ended: its
    #: DONE result, or `result` when the merge raised after the save.
    final: DocumentProcessingResult | None = None
    merge_failed: bool = False
    #: True from the moment the insert is about to be sent. From then on a
    #: row may exist, so the upload has to run to its end even if its request
    #: is cancelled (the client closed the modal, the connection dropped):
    #: the callers run it in a held task and, when cancelled, stop that task
    #: only while this is still False.
    started: bool = False
    #: The request went away after `started`; nothing will read the answer.
    abandoned: bool = False
    #: The follow-up work (index, class context, achievements) was handed off.
    post_roll_spawned: bool = False

    async def before_merge(self, result: DocumentProcessingResult) -> None:
        """Save the document, or raise: `UploadSuperseded` when another
        attempt of the request holds the key, `UploadNotSaved` otherwise."""
        self.result = result
        self.started = True
        try:
            self.doc_id, self.row = await asyncio.to_thread(
                _persist_document,
                user_id=self.user_id, offering_id=self.offering_id,
                filename=self.filename, result=result,
                request_id=self.request_id, course_id=self.course_id,
                char_count=len(self.extracted_text),
                extracted_text=self.extracted_text, page_count=self.page_count(),
                blob_sha256=self.blob_sha256,
            )
        except Exception as exc:
            # Superseded only when the unique key refused the insert. Any
            # other failure is this attempt's own (`_persist_document` has
            # already checked that its row was not written), whatever else
            # is stored under the request id.
            winner = (
                await asyncio.to_thread(
                    _existing_doc_by_request_id, self.user_id, self.request_id)
                if self.request_id and is_unique_violation(exc) else None
            )
            if winner and winner.get("id"):
                logger.info("Upload %r lost the request_id race; answering with %s",
                            self.filename, winner["id"])
                raise UploadSuperseded(winner) from exc
            raise UploadNotSaved(self.filename) from exc

    def saved(self) -> tuple[str, dict]:
        """(document id, saved row) once the save has been made."""
        if self.doc_id is None or self.row is None:
            raise UploadNotSaved(self.filename)
        return self.doc_id, self.row

    async def ensure_saved(self, result: DocumentProcessingResult) -> None:
        """Save now if the pipeline never asked (a backstop: every pipeline
        run awaits `before_merge` before its merge). Raises as `before_merge`
        does."""
        if self.doc_id is None:
            await self.before_merge(result)


def _grading_categories_from(result: DocumentProcessingResult) -> list[dict]:
    """Map orchestrator GradingCategory -> legacy {name, weight} shape.

    Returns [] for non-syllabus documents or when the syllabus did not
    state a grading breakdown — matches the legacy pipeline's contract
    so the frontend's category-rendering branch sees the same shape.
    """
    if not (result.classification.is_syllabus and result.syllabus
            and result.syllabus.grading_categories):
        return []
    return [
        {"name": c.name, "weight": float(c.weight)}
        for c in result.syllabus.grading_categories
    ]


def _save_orchestrator_syllabus(*, user_id: str, course_id: str, filename: str,
                                result: DocumentProcessingResult) -> None:
    """Map SyllabusAssignment -> legacy assignments shape and persist.

    Drops entries with due_date=None per the no-invent contract.
    Best-effort: any error is logged and swallowed.

    A syllabus filed under a course the student typed fills its code when
    they left it empty (`custom_courses.fill_code_from_syllabus`).
    """
    if result.classification.is_syllabus and result.syllabus and result.syllabus.course_title:
        fill_code_from_syllabus(user_id, course_id, result.syllabus.course_title)
    if not (result.classification.is_syllabus and result.syllabus
            and result.syllabus.assignments):
        return
    legacy: list[dict] = []
    for a in result.syllabus.assignments:
        if a.due_date is None:
            continue
        legacy.append({
            "title": a.title,
            "due_date": a.due_date.isoformat(),
            "course_id": course_id,
            "course_name": result.syllabus.course_title,
            "assignment_type": "other",
            "notes": a.description,
        })
    if legacy:
        try:
            save_assignments_to_db(user_id, legacy, source="syllabus")
        except Exception:
            logger.exception("Assignment save failed for '%s' (best-effort)", filename)


def _graph_backstop(*, user_id: str, course_id: str, filename: str,
                    result: DocumentProcessingResult, any_category: bool = False) -> None:
    """Apply graph update if the orchestrator skipped its tool call.

    ``any_category``: the merge was attempted and raised after the document
    was saved (`DocumentSave.merge_failed`), so this is its one retry,
    whatever the document's category."""
    if result.graph_updated:
        return
    if not any_category and result.classification.category not in ("syllabus", "assignment"):
        return
    try:
        # Fewer, broader concepts (services/concept_dedupe.py), as the merge step writes them
        names = canonical_concepts(
            [c.name for c in result.concepts.concepts],
            course_concept_names_all(user_id, course_id),
            limit=MAX_NEW_CONCEPTS_PER_DOCUMENT,
        )
        new_nodes = [{"concept_name": name, "initial_mastery": 0.0} for name in names]
        apply_graph_update(user_id, {"new_nodes": new_nodes}, course_id=course_id)
    except Exception:
        logger.exception("Graph backstop failed for '%s' (best-effort)", filename)
