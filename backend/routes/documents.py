"""
backend/routes/documents.py

Document upload, AI processing, and library storage.
"""
from __future__ import annotations

import asyncio
import logging
import os
import uuid

# Feature flag — when true, the streaming /upload route runs OCR off the
# request critical path via asyncio.to_thread, so the SSE stream opens
# immediately and the user sees a `progress:extracting_text` event while
# OCR runs in a thread instead of blocking the route.
#
# This is the lightweight version of ADR 0010's two-phase upload — it
# moves OCR off the synchronous request path WITHOUT requiring a queue
# or a separate worker tier. Crash recovery still depends on DBOS
# (services/durable.py) being enabled.
#
# Default off until validated under production load. Flip via env var:
#   OCR_ASYNC_ENABLED=true
OCR_ASYNC_ENABLED = os.getenv("OCR_ASYNC_ENABLED", "false").lower() == "true"

from fastapi import (
    APIRouter, BackgroundTasks, Body, File, Form, HTTPException, Request, UploadFile,
)
from sse_starlette.sse import EventSourceResponse
from pydantic_ai.exceptions import UsageLimitExceeded, UnexpectedModelBehavior

from db.connection import table
from services import events_service
from services.academics import require_course_enrollment
from services.auth_guard import get_session_user_id, require_self, guard_off_loop
# Still re-exported here even though `_extract_text_or_422` moved to
# `services/documents/upload.py`: `tests/split_patches.py::patch_documents`
# patches a name across every documents module, and the moved helper looks
# it up in its new home (#118).
from services.extraction_service import extract_text_from_file  # noqa: F401  (re-export, #118)
from services.agent_events import SSE_CACHE_CONTROL
from services.request_context import current_request_id
from services import abuse_limits
from services.request_limits import aenforce_abuse_limit, enforce_abuse_limit, read_within_limit
from services.upload_validation import DOCX, PDF, PPTX, XLSX, extension_of, matching_type, too_large_detail
from models import ScanConceptsBody, UpdateDocumentBody
from services.durable import workflow_id
from services import document_jobs
from services.llm_budget import LLMBudgetExceeded
from services.documents.errors import ConceptScanFailed
# The upload's persistence, post-roll side effects, concept scan and SSE event
# stream live in services/documents/ (#118); every moved name stays importable
# (and patchable, via tests/split_patches.py) here.
from services.documents.upload import (  # noqa: F401  (re-export, #118)
    MIN_EXTRACTED_CHARS,
    UNREADABLE_DOCUMENT_DETAIL,
    UPLOAD_FAILED_DETAIL,
    _budget_failed_frames,
    _extract_text_or_422,
    _has_usable_text,
)
from services.documents.persistence import (  # noqa: F401  (re-export, #118)
    DocumentSave,
    UploadNotSaved,
    UploadSuperseded,
    _DROPPABLE_COLUMNS,
    _MISSING_COLUMN_MARKERS,
    _existing_doc_by_request_id,
    _graph_backstop,
    _grading_categories_from,
    _missing_column,
    _persist_document,
    _replay_result_payload,
    _save_orchestrator_syllabus,
    _stored_confidence,
)
from services.documents.post_roll import (  # noqa: F401  (re-export, #118)
    POST_ROLL_DRAIN_TIMEOUT_S,
    _POST_ROLL_TASKS,
    _check_upload_achievements,
    _index_then_check_items,
    _index_then_draft,
    _log_post_roll_exc,
    _refresh_course_context,
    _spawn_post_roll,
    _stream_index_steps,
    drain_post_roll,
    hold_task,
)
from services.documents.scan import (  # noqa: F401  (re-export, #118)
    _course_label,
    scan_for_document,
    _extend_concepts,
    _extend_via_agent,
    _scan_concepts_for_course,
    _scan_user_message,
)
from services.documents.library import (  # noqa: F401  (re-export, #118)
    _courses_for_offerings, hard_delete_document, list_trashed_documents,
    list_user_documents, restore_document, soft_delete_document, update_document_row,
)
from services.documents import blank, folders as folders_service, library_api, notes_api
from services.documents.page_count import page_count_of
from services.documents.stream import abandon_upload, spawn_upload_post_roll, upload_event_stream

from agents._providers import model_mode
from agents.deps import SaplingDeps
from agents.document import merge_gate, process_document, DocumentProcessingResult

logger = logging.getLogger(__name__)

router = APIRouter()

MAX_FILE_SIZE = 100 * 1024 * 1024  # 100 MB

ALLOWED_EXTENSIONS = {".pdf", ".docx", ".pptx", ".xlsx"}
ALLOWED_CONTENT_TYPES = {PDF, DOCX, PPTX, XLSX}
MISMATCHED_FILE_DETAIL = (
    "This file doesn't look like the PDF, DOCX, PPTX or XLSX its name says it is. "
    "Please upload a different file."
)

#: Re-exported (#118): the validation moved to `services/documents/library_api.py`.
VALID_CATEGORIES = library_api.VALID_CATEGORIES


async def _validate_user(user_id: str) -> None:
    """Verify that the user_id corresponds to an existing user (#117: async)."""
    rows = await table("users").aselect("id", filters={"id": f"eq.{user_id}"}, limit=1)
    if not rows:
        raise HTTPException(status_code=403, detail="Invalid user.")


def _validate_user_sync(user_id: str) -> None:
    """`_validate_user` for the plain-`def` scan handlers (threadpool)."""
    rows = table("users").select("id", filters={"id": f"eq.{user_id}"}, limit=1)
    if not rows:
        raise HTTPException(status_code=403, detail="Invalid user.")


@router.get("/user/{user_id}")
async def list_documents(user_id: str, request: Request):
    await guard_off_loop(require_self, user_id, request)
    await _validate_user(user_id)
    return {"documents": await list_user_documents(user_id)}


async def _session_or_self(user_id: str | None, request: Request) -> str:
    """The acting user: `user_id` (the session's own, existing) or the session's."""
    if user_id:
        await guard_off_loop(require_self, user_id, request)
        await _validate_user(user_id)
        return user_id
    return await guard_off_loop(get_session_user_id, request)


async def _require_owned_document(document_id: str, user_id: str) -> None:
    """404 unless the document is this user's and not soft-deleted."""
    docs = await table("documents").aselect(
        "id",
        filters={"id": f"eq.{document_id}", "user_id": f"eq.{user_id}", "deleted_at": "is.null"},
        limit=1,
    )
    if not docs:
        raise HTTPException(status_code=404, detail="Document not found.")


@router.delete("/doc/{document_id}")
async def delete_document(
    document_id: str, request: Request, user_id: str | None = None, hard: int = 0,
):
    """Move a document to the Trash, or - with ``hard=1`` - delete it forever.

    ``hard=1`` only ever applies to a document already in the Trash, so the
    Library's own delete can never skip the grace period.
    """
    user_id = await _session_or_self(user_id, request)
    return await library_api.delete(
        document_id, user_id, hard=bool(hard), owned_check=_require_owned_document)


@router.get("/user/{user_id}/trash")
async def list_trash(user_id: str, request: Request):
    """The user's soft-deleted documents - the Library's Trash view."""
    await guard_off_loop(require_self, user_id, request)
    await _validate_user(user_id)
    return {"documents": await list_trashed_documents(user_id)}


@router.post("/doc/{document_id}/restore")
async def restore_trashed_document(
    document_id: str, request: Request, body: dict = Body(default={}),
):
    """Take a document back out of the Trash and re-index it."""
    user_id = await _session_or_self(body.get("user_id"), request)
    await aenforce_abuse_limit(abuse_limits.DOCUMENT_RESTORE, user_id)
    return await library_api.restore(document_id, user_id)


@router.patch("/doc/{document_id}")
async def update_document(document_id: str, request: Request, body: UpdateDocumentBody):
    """Update the mutable fields on a document: its category, its name, the
    course it belongs to, and the folder it is filed in.

    A body that asks for nothing is a bad request whoever sent it, so it is
    refused before the ownership read. The model bounds every field, so an
    overlong one is a 422 before this runs at all; `model_fields_set` keeps the
    difference between "sent as null" (clear it) and "absent" (leave it).
    """
    sent = {k: getattr(body, k) for k in body.model_fields_set}
    updates = library_api.validate_fields(sent)
    user_id = await _session_or_self(body.user_id, request)
    await _require_owned_document(document_id, user_id)
    updates.update(await library_api.resolve_filing(user_id, sent))
    return await update_document_row(document_id, user_id, updates)


def _upload_request_id(request: Request) -> str:
    """The middleware-stamped request id, so agent traces, Logfire spans and
    client-facing error payloads share one correlation key."""
    return (
        getattr(request.state, "request_id", None)
        or current_request_id()
        or str(uuid.uuid4())  # ultimate fallback if middleware somehow didn't run
    )


async def _read_upload(file: UploadFile) -> tuple[str, bytes, str]:
    """(filename, bytes, content type) of an accepted upload: 400 on a type or
    size the routes refuse.

    The extension AND the bytes decide the type; the client's declared
    Content-Type is ignored (it is free text). The returned type is the one
    the signature names, and is what extraction and storage see. The size cap
    is enforced while reading, so an oversize upload is never held whole.
    """
    filename = file.filename or ""
    ext = extension_of(filename)
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext or file.content_type}'. Only PDF, DOCX, PPTX, and XLSX are accepted.",
        )
    file_bytes = await read_within_limit(
        file, MAX_FILE_SIZE, status_code=400, detail=too_large_detail(MAX_FILE_SIZE),
    )
    content_type = matching_type(filename, file_bytes, ALLOWED_CONTENT_TYPES)
    if content_type is None:
        raise HTTPException(status_code=400, detail=MISMATCHED_FILE_DETAIL)
    return filename, file_bytes, content_type


async def _process_and_save(
    save: DocumentSave, text: str, deps: SaplingDeps,
) -> DocumentProcessingResult:
    """`/upload/sync`'s work from the first model call to the last write that
    belongs to the document: the pipeline, the save, the syllabus dates and
    the graph backstop. Run in a held task (`hold_task`), because once the
    document is saved a retry only replays it, so these steps must not be
    lost with the request.

    The document is saved inside the pipeline, before its graph merge
    (`merge_gate` + `DocumentSave`). Raises what the pipeline or the save
    raised when nothing was saved; once the row exists it returns, whatever
    the merge did.

    The DBOS workflow id is scoped to user_id + request_id, not request_id
    alone: X-Request-ID is client-supplied, so an unscoped id would let one
    user's replay attach to another user's in-flight/completed workflow
    (state poisoning). No-op (nullcontext) when DBOS is off."""
    try:
        with workflow_id(f"doc:{save.user_id}:{save.request_id}"), merge_gate(save.before_merge):
            result = await process_document(text, deps)
        # A pipeline that ran without the gate (DBOS active: its workflow id
        # is what makes two attempts one merge) is saved here, after it.
        await save.ensure_saved(result)
    except Exception:
        if save.doc_id is None or save.result is None:
            raise
        # The document is saved, so this is the graph merge failing after it:
        # answer with the saved row (a 502 would report a document that sits
        # in the library as lost) and let the backstop retry the merge once.
        logger.exception("Graph merge failed for '%s' after document %s was saved",
                         save.filename, save.doc_id)
        save.merge_failed = True
        result = save.result

    # Synchronous PostgREST round-trips, kept off the event loop, same as the
    # SSE generator's post-roll (#132 item 22).
    await asyncio.to_thread(
        _save_orchestrator_syllabus, user_id=save.user_id, course_id=save.course_id,
        filename=save.filename, result=result,
    )
    await asyncio.to_thread(
        _graph_backstop, user_id=save.user_id, course_id=save.course_id,
        filename=save.filename, result=result, any_category=save.merge_failed,
    )
    if save.abandoned:  # no response will be sent, so no BackgroundTasks run
        spawn_upload_post_roll(save)
    return result


def _replay_response(saved: dict) -> dict:
    """`/upload/sync`'s answer for a document that is already saved: an
    idempotent replay, or the row a duplicate of this request saved first."""
    response = dict(saved)
    response.setdefault("categories", [])
    return response


@router.post("/upload/sync")
@document_jobs.records_inline_outcome  # #116: a queued upload taken back records its outcome
async def upload_document_sync(
    background_tasks: BackgroundTasks,
    request: Request,
    file: UploadFile = File(...),
    course_id: str = Form(...),
    user_id: str = Form(...),
):
    """Non-streaming JSON upload. Original behavior preserved here so any
    frontend that hasn't migrated to the SSE /upload route keeps working."""
    await guard_off_loop(require_self, user_id, request)
    await _validate_user(user_id)

    request_id = _upload_request_id(request)

    # Idempotency: if the client retries with the same X-Request-ID,
    # short-circuit to the previously persisted document instead of
    # re-running the orchestrator. BEFORE the enrollment gate (#115 review):
    # a retry of an upload that already completed returns the stored row
    # even if the course was dropped since. Threaded: a sync PostgREST trip.
    existing = await asyncio.to_thread(_existing_doc_by_request_id, user_id, request_id)
    if existing:
        return _replay_response(existing)

    # A replay above is free; a new upload is charged (/upload shares it).
    await aenforce_abuse_limit(abuse_limits.DOCUMENT_UPLOAD, user_id)

    # #115: only into a course the uploader is enrolled in (else 404). The
    # upload form sends the ABSTRACT course id; documents key on the
    # OFFERING — the uploader's own enrolled one, which the gate returns (so
    # the check and the write agree on the term). The abstract course_id
    # stays the key for the graph + course-context + calendar side effects.
    offering_id = await asyncio.to_thread(require_course_enrollment, user_id, course_id)

    filename, file_bytes, content_type = await _read_upload(file)

    # #116: with `jobs_queue` on for the uploader, extraction runs on the
    # worker (document_jobs); off, it runs here exactly as before.
    queued = await asyncio.to_thread(document_jobs.should_queue, user_id, len(file_bytes))
    extracted_text = None if queued else await asyncio.to_thread(  # #117: OCR off the loop
        _extract_text_or_422, file_bytes, filename, content_type,
    )

    # ── AI: orchestrator (parallel workers + tool-driven graph update) ────────
    # #117: one document.upload per accepted upload attempt — AFTER the
    # idempotency short-circuit (PR #465 review), so an X-Request-ID retry of
    # an already-persisted upload doesn't inflate the count. Counts only —
    # the extracted text itself never enters a payload.
    events_service.log_event(
        "document.upload",
        category="usage",
        user_id=user_id,
        request_id=request_id,
        payload={
            "course_id": course_id,
            "offering_id": offering_id,
            "char_count": len(extracted_text) if extracted_text is not None else None,
        },
    )

    if queued:
        # Same JSON / HTTP errors as below, computed by the worker. None: the
        # queue could not take it (enqueue failed, no worker picked it up),
        # so it runs here after all.
        response = await document_jobs.sync_via_queue(
            user_id=user_id, offering_id=offering_id, course_id=course_id,
            request_id=request_id, filename=filename,
            content_type=content_type, file_bytes=file_bytes,
        )
        if response is not None:
            return response
    if extracted_text is None:  # queued, and the queue handed it back
        extracted_text = await asyncio.to_thread(
            _extract_text_or_422, file_bytes, filename, content_type,
        )

    deps = SaplingDeps(
        user_id=user_id,
        course_id=course_id,
        supabase=None,
        request_id=request_id,
    )
    # Failure mapping (#151b): the agent pipeline is the ONLY pipeline — the
    # ADR-0001 legacy fallback is gone (ADR 0024). Nothing has been persisted
    # at this point and the client mints a fresh X-Request-ID per attempt, so
    # both branches surface a retry-friendly 502: guardrail trips (budget /
    # degenerate output) log at WARNING, anything else is a bug and logs the
    # full exception.
    # The pipeline, the save and the steps after it run in a task this request
    # does not own (`_process_and_save`): a duplicate of this request that
    # saved first ends it with `UploadSuperseded`, answered as the replay at
    # the top would have been; a client that goes away after the save began
    # does not take the merge and the syllabus save with it (`abandon_upload`).
    save = DocumentSave(
        user_id=user_id, offering_id=offering_id, filename=filename,
        request_id=request_id, course_id=course_id, extracted_text=extracted_text,
        page_count=lambda: page_count_of(file_bytes, filename, file.content_type or ""),
    )
    work = hold_task(_process_and_save(save, extracted_text, deps), "upload_sync", log_failure=False)
    try:
        result: DocumentProcessingResult = await asyncio.shield(work)
    except asyncio.CancelledError:
        abandon_upload(save, work)
        raise
    except UploadSuperseded as lost:
        return _replay_response(lost.winner)
    except UploadNotSaved as e:
        raise (e.__cause__ or e) from None  # the insert's own error, as before (a 500)
    except LLMBudgetExceeded:
        raise  # #119: the 429 itself, not "upload failed" (services/llm_budget.py)
    except (UsageLimitExceeded, UnexpectedModelBehavior) as e:
        logger.warning(
            "Agent guardrails tripped for '%s'; returning 502",
            filename, exc_info=e,
        )
        raise HTTPException(status_code=502, detail=UPLOAD_FAILED_DETAIL) from e
    except Exception as e:
        logger.exception(
            "Unexpected agent failure for '%s'; returning 502",
            filename,
        )
        raise HTTPException(status_code=502, detail=UPLOAD_FAILED_DETAIL) from e
    doc_id, full_row = save.saved()

    # update_course_context aggregates an OFFERING's enrollments (#759: the
    # abstract course id matched none, so it only cleared the cache).
    background_tasks.add_task(_refresh_course_context, offering_id, user_id)
    background_tasks.add_task(_check_upload_achievements, user_id)
    # #482: gradebook syllabus uploads come through here, so it indexes too, as
    # the streaming route does. PKG-04: check items cite the chunks indexing
    # writes, so indexing and drafting are ONE task; the E2E lane (function
    # mode) runs it inline, as post-response handlers are unregistered there.
    index = (_index_then_check_items, doc_id, user_id, course_id,
             [c.name for c in result.concepts.concepts])
    if model_mode() == "function":
        await asyncio.to_thread(*index)
    else:
        background_tasks.add_task(*index)

    response = dict(full_row)
    response["categories"] = _grading_categories_from(result)
    return response


@router.post("/upload")
async def upload_document(
    request: Request,
    file: UploadFile = File(...),
    course_id: str = Form(...),
    user_id: str = Form(...),
):
    """Streaming SSE upload. Emits status/progress/result/error events
    while the orchestrator pipeline runs, then a final 'done' status with
    the persisted document_id once side-effects complete.

    Validation/extraction errors fail with normal HTTP 4xx before the
    stream opens. Errors during the stream surface as type='error' SSE
    events; the client should NOT auto-retry against this route.
    """
    await guard_off_loop(require_self, user_id, request)
    await _validate_user(user_id)

    request_id = _upload_request_id(request)
    # Idempotency: a client retry with the same X-Request-ID should not
    # re-run the orchestrator; the stream replays the persisted row instead.
    # Looked up BEFORE the enrollment gate (#115 review), so a retry of an
    # upload that already completed still gets its document. Threaded: a
    # sync PostgREST round trip on the loop stalls every other open stream.
    existing = await asyncio.to_thread(_existing_doc_by_request_id, user_id, request_id)
    if not existing:  # a replay is free; a new upload is charged (/upload/sync shares it)
        await aenforce_abuse_limit(abuse_limits.DOCUMENT_UPLOAD, user_id)
    # #115: only into a course the uploader is enrolled in (else 404).
    # Documents key on the offering (0025) — the uploader's own enrolled one,
    # which the gate returns so the check and the write agree on the term;
    # the graph + course-context key on the abstract course id (kept in
    # SaplingDeps for the agent's graph tools).
    offering_id = (
        None if existing
        else await asyncio.to_thread(require_course_enrollment, user_id, course_id)
    )

    filename, file_bytes, content_type = await _read_upload(file)

    deps = SaplingDeps(
        user_id=user_id,
        course_id=course_id,
        supabase=None,
        request_id=request_id,
    )

    # OCR strategy: with OCR_ASYNC_ENABLED, run extraction inside the SSE
    # context so the stream opens immediately and the user sees a
    # progress:extracting_text event while OCR runs in a thread. Default
    # behavior is unchanged (synchronous extraction before stream opens)
    # so existing tests and clients keep working.
    # #116: `jobs_queue` on for the uploader moves extraction and the agents
    # to the worker; the stream below watches the job instead. If the queue
    # cannot take it, the in-stream extraction (Phase 0) runs it here.
    # A replayed upload (same X-Request-ID, already saved) never queues.
    queued = False if existing else await asyncio.to_thread(
        document_jobs.should_queue, user_id, len(file_bytes))
    extracted_text: str | None = (
        None if OCR_ASYNC_ENABLED or existing or queued
        else await asyncio.to_thread(  # #117: OCR off the event loop
            _extract_text_or_422, file_bytes, filename, content_type,
        )
    )

    return EventSourceResponse(
        # #116: a queued upload this request took back records its outcome.
        document_jobs.record_inline_outcome(upload_event_stream(
            existing=existing, user_id=user_id, course_id=course_id,
            offering_id=offering_id, request_id=request_id, filename=filename,
            content_type=content_type, file_bytes=file_bytes, deps=deps,
            queued=queued, extracted_text=extracted_text,
        )),
        headers={"Cache-Control": SSE_CACHE_CONTROL},
    )


@router.post("/doc/{document_id}/scan-concepts")
def scan_document_concepts(document_id: str, request: Request, body: ScanConceptsBody):
    """Extend the course's concept graph using one document's stored
    summary + takeaways as the seed signal."""
    user_id = body.user_id
    if not user_id:
        raise HTTPException(status_code=400, detail="user_id is required.")
    require_self(user_id, request)
    enforce_abuse_limit(abuse_limits.CONCEPT_SCAN, user_id)
    _validate_user_sync(user_id)
    try:
        return scan_for_document(user_id, document_id)
    except ConceptScanFailed as e:
        raise HTTPException(status_code=500, detail=e.detail) from e


@router.post("/course/{course_id}/scan-concepts")
def scan_course_concepts(course_id: str, request: Request, body: ScanConceptsBody):
    """Extend the course's concept graph from the course label alone
    (and whatever is already in the graph)."""
    user_id = body.user_id
    if not user_id:
        raise HTTPException(status_code=400, detail="user_id is required.")
    require_self(user_id, request)
    enforce_abuse_limit(abuse_limits.CONCEPT_SCAN, user_id)
    _validate_user_sync(user_id)
    require_course_enrollment(user_id, course_id)  # #115
    try:
        return _scan_concepts_for_course(user_id, course_id)
    except ConceptScanFailed as e:
        raise HTTPException(status_code=500, detail=e.detail) from e


@router.post("/blank")
async def create_blank_document(request: Request, body: dict = Body(...)):
    """Make an empty document to write notes in ("New Document")."""
    user_id = await _session_or_self(body.get("user_id"), request)
    return await blank.create_for_request(user_id, body)


# -- folders ----------------------------------------------------------------


@router.get("/folders")
async def list_document_folders(request: Request, user_id: str | None = None):
    """Every folder the user has, across all of their courses."""
    user_id = await _session_or_self(user_id, request)
    return {"folders": await folders_service.list_folders(user_id)}


@router.post("/folders")
async def create_document_folder(request: Request, body: dict = Body(...)):
    """Make a folder. A blank name is the Library's normal first state, not an
    error: it creates the folder and renames it in place."""
    user_id = await _session_or_self(body.get("user_id"), request)
    return await folders_service.create_for_request(
        user_id, body.get("name"), body.get("course_id") or None)


@router.patch("/folders/{folder_id}")
async def rename_document_folder(folder_id: str, request: Request, body: dict = Body(...)):
    user_id = await _session_or_self(body.get("user_id"), request)
    return await folders_service.rename_for_request(folder_id, user_id, body.get("name"))


@router.delete("/folders/{folder_id}")
async def delete_document_folder(
    folder_id: str, request: Request, user_id: str | None = None,
):
    """Delete a folder. Its documents stay in the Library, unfiled —
    `documents.folder_id` is ON DELETE SET NULL."""
    user_id = await _session_or_self(user_id, request)
    await folders_service.delete_for_request(folder_id, user_id)
    return {"deleted": True}


# -- the document's editable notes page (/library/{id}/notes) ----------------
#
# The bodies live in services/documents/notes_api.py (#118): the agent runs,
# the prompts and the generate-once rule are that module's business.


@router.get("/doc/{document_id}/notes")
async def get_document_notes(
    document_id: str, request: Request, user_id: str | None = None,
):
    """The notes for a document, generated on the first read."""
    user_id = await _session_or_self(user_id, request)
    await _require_owned_document(document_id, user_id)
    return await notes_api.read(document_id, user_id, _upload_request_id(request))


@router.put("/doc/{document_id}/notes")
async def save_document_notes(document_id: str, request: Request, body: dict = Body(...)):
    """Save the notes. Called on the editor's autosave debounce."""
    user_id = await _session_or_self(body.get("user_id"), request)
    await _require_owned_document(document_id, user_id)
    return await notes_api.save(document_id, user_id, body)


@router.post("/doc/{document_id}/notes/regenerate")
async def regenerate_document_notes(
    document_id: str, request: Request, body: dict = Body(default={}),
):
    """Rebuild the notes from the source document, replacing the edits."""
    user_id = await _session_or_self(body.get("user_id"), request)
    await _require_owned_document(document_id, user_id)
    return await notes_api.regenerate(document_id, user_id, _upload_request_id(request))


@router.post("/doc/{document_id}/notes/ask")
async def ask_document_notes(document_id: str, request: Request, body: dict = Body(...)):
    """Ask Clov one question about the notes on screen."""
    user_id = await _session_or_self(body.get("user_id"), request)
    await _require_owned_document(document_id, user_id)
    return await notes_api.ask(document_id, user_id, body, _upload_request_id(request))
