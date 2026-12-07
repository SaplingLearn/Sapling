"""
backend/services/documents/stream.py

The streaming upload's event stream (#118, moved from routes/documents.py's
upload_document): idempotent replay, the queued relay (#116), async-OCR
extraction, the one agent pipeline with the save made before its graph merge
(`DocumentSave`), and the post-roll side effects.
"""
from __future__ import annotations

import asyncio
import logging
from contextlib import aclosing

from pydantic_ai.exceptions import UsageLimitExceeded, UnexpectedModelBehavior

from agents.deps import SaplingDeps
from agents.document import DocumentProcessingResult
from services import document_jobs, document_pipeline, events_service
from services.agent_events import SaplingEvent, sapling_event_to_sse
from services.documents.page_count import page_count_of
from services.documents.persistence import (
    DocumentSave,
    UploadNotSaved,
    UploadSuperseded,
    _graph_backstop,
    _replay_result_payload,
    _save_orchestrator_syllabus,
)
from services.documents.post_roll import (
    _check_upload_achievements,
    _refresh_concept_bridges,
    _index_then_check_items,
    _refresh_course_context,
    _spawn_post_roll,
    _stream_index_steps,
    hold_task,
)
from services.documents.upload import (
    UNREADABLE_DOCUMENT_DETAIL,
    _budget_failed_frames,
    _has_usable_text,
)
from services.extraction_service import extract_text_from_file
from services.llm_budget import LLMBudgetExceeded

logger = logging.getLogger(__name__)


def _replay_frames(saved: dict, request_id: str | None) -> list[dict]:
    """The result + done pair for a document that is already saved: an
    idempotent replay, or the row another attempt of this request saved
    first. The result is in the fresh run's shape (#759)."""
    return [
        sapling_event_to_sse(SaplingEvent(
            type="result", step="finalize",
            message="Already processed (idempotent replay).",
            data=_replay_result_payload(saved),
        )),
        sapling_event_to_sse(SaplingEvent(
            type="status", step="done",
            message="Saved.",
            data={"document_id": saved.get("id"), "request_id": request_id},
        )),
    ]


def _failed_frames(message: str, request_id: str | None) -> list[dict]:
    """The terminal error:failed + status:done pair."""
    return [
        sapling_event_to_sse(SaplingEvent(
            type="error", step="failed", message=message,
            data={"request_id": request_id} if request_id else None,
        )),
        sapling_event_to_sse(SaplingEvent(type="status", step="done", message="Failed.")),
    ]


PROCESSING_FAILED = "Document processing failed. Please try again."
NOT_SAVED = ("The document was processed but could not be saved. "
             "Please try uploading it again.")


async def _pipeline_frames(save: DocumentSave, deps: SaplingDeps):
    """Phases 1-3, the one pipeline (agents.document): classify ->
    summary/concepts(/syllabus) in parallel -> SAVE -> graph merge, each
    boundary relayed as its progress events (#835: the same steps and events
    a queued upload's worker records), then the `result` frame.

    The save is the pipeline's step before the merge (`DocumentSave`): the
    unique (user_id, request_id) key picks one attempt of a request, and the
    one that loses stops there, before it has merged anything, and answers
    with the saved document.

    Ends in exactly one of two ways: the `result` frame, with `save.final`
    set (the caller goes on to the post-roll), or a terminal pair with
    `save.final` left None (the caller is done)."""
    filename, request_id = save.filename, save.request_id
    final_output: DocumentProcessingResult | None = None
    try:
        async with aclosing(document_pipeline.run_document_agents(
                save.extracted_text, deps, before_merge=save.before_merge)) as steps:
            async for step in steps:
                for ev in document_pipeline.step_events(step):
                    yield sapling_event_to_sse(ev)
                if step.name == document_pipeline.DONE:
                    final_output = step.result
    except UploadSuperseded as lost:
        # #759: another attempt of this X-Request-ID saved the document
        # first. Nothing of this attempt was merged or saved; the answer is
        # the replay's.
        for frame in _replay_frames(lost.winner, request_id):
            yield frame
        return
    except UploadNotSaved:
        logger.exception("Could not save '%s'; nothing was merged", filename)
        for frame in _failed_frames(NOT_SAVED, request_id):
            yield frame
        return
    except LLMBudgetExceeded as e:
        # #119: the per-user LLM budget refused the pipeline before any
        # model call; nothing was persisted. Same terminal tail, with the
        # budget's own message instead of "please try again".
        for frame in _budget_failed_frames(e, request_id):
            yield frame
        return
    except (UsageLimitExceeded, UnexpectedModelBehavior) as e:
        # Terminal (#151b): `step="fallback"` left the SSE vocabulary
        # with the legacy pipeline (ADR 0024). Emit the exact
        # error:failed + status:done tail the deleted fallback used on
        # double-failure, so clients need no new case. Retry is safe —
        # nothing was persisted, so a retry (the modal reuses the same
        # X-Request-ID for the same file, #759) finds no row to replay
        # and re-runs the pipeline.
        logger.warning(
            "Agent guardrails tripped during stream for '%s'; failing",
            filename, exc_info=e,
        )
        for frame in _failed_frames(PROCESSING_FAILED, request_id):
            yield frame
        return
    except Exception:
        if save.doc_id is None:
            # Same terminal tail; a bare exception is a bug, so keep the
            # full exception log where the guardrail branch logs a WARNING.
            logger.exception("Unexpected streaming failure for '%s'", filename)
            for frame in _failed_frames(PROCESSING_FAILED, request_id):
                yield frame
            return
        # The document is saved, so this is the graph merge failing after
        # it. The row is in the library: the stream must not say "failed"
        # (#759). Report what was saved; the backstop retries the merge once.
        logger.exception("Graph merge failed for '%s' after document %s was saved",
                         filename, save.doc_id)
        save.merge_failed = True
        final_output = save.result

    # At most one `result` per stream, and only for a pipeline that ran to
    # its end (or whose document is saved): every failure above returned.
    save.final = final_output
    yield sapling_event_to_sse(SaplingEvent(
        type="result", step="finalize",
        message="Processing complete.",
        data=final_output.model_dump(mode="json"),
    ))


def _concept_names(save: DocumentSave) -> list[str]:
    """The concept names the check-item drafting is seeded with: the
    pipeline's last word, or the result the row was saved from."""
    result = save.final or save.result
    return [c.name for c in result.concepts.concepts] if result is not None else []


def spawn_upload_post_roll(save: DocumentSave, index_steps: list[tuple] | None = None) -> None:
    """Hand a saved document's follow-up work to held tasks, once: the class
    context refresh, the achievement check, the index-then-draft chain and
    Graph Mode's bridges refresh.

    The stream calls it for every upload (its response is the stream, so
    BackgroundTasks would run too late to be of use), passing the index
    step(s) `_stream_index_steps` chose (none when function mode already ran
    the chain inline). `/upload/sync` calls it only for a request that went
    away after the save (`abandon_upload`): BackgroundTasks never run for a
    response that is never sent, and the chain is spawned with the rest."""
    if save.doc_id is None or save.post_roll_spawned:
        return
    save.post_roll_spawned = True
    if index_steps is None:
        # #482: the id only — the indexer reads everything else off the
        # stored row, which is what lets the sweeper re-drive this same work
        # if the attempt dies with the process. PKG-04: indexing then the
        # check-item drafting that cites its chunks, as ONE ordered task.
        index_steps = [(
            "index_then_check_items", _index_then_check_items,
            save.doc_id, save.user_id, save.course_id, _concept_names(save),
        )]
    _spawn_post_roll(
        # update_course_context aggregates an OFFERING (#759).
        ("update_course_context", _refresh_course_context, save.offering_id, save.user_id),
        ("check_upload_achievements", _check_upload_achievements, save.user_id),
        *index_steps,
        # Graph Mode: the document's concepts are on the graph now.
        ("refresh_concept_bridges", _refresh_concept_bridges, save.user_id),
    )


def abandon_upload(save: DocumentSave, work: asyncio.Task) -> None:
    """The request running an upload in the held task ``work`` was cancelled
    (its client went away). Called from the request's own cancellation, so it
    cannot await.

    Nothing saved and no insert on its way: the work is cancelled too, as it
    always was, and a retry starts over. Once the save has started the work
    is left to finish (merge, syllabus, backstop), because a retry of the
    same X-Request-ID will only replay the saved row. It hands off the
    follow-up work itself when it ends (`save.abandoned`); if it has ended
    already, that is done here."""
    if not save.started:
        work.cancel()
        return
    save.abandoned = True
    logger.info("Upload %r: the request ended after the save began; finishing without it",
                save.filename)
    if work.done():
        spawn_upload_post_roll(save)


async def _held_frames(save: DocumentSave, frames):
    """Relay ``frames`` from a task this request does not own.

    The document is saved in the middle of the pipeline (`DocumentSave`), and
    a retry of the request then only replays the saved row. So the steps
    after the save must not die with the request: a client that closes the
    upload modal while the graph merge runs would be left with a document
    that has no concepts in the graph, no syllabus dates and no index, and
    nothing would ever redo them. The frames are therefore produced by a
    held task (`hold_task`) and read here through a queue.

    Until the save starts the task moves one frame at a time, only when the
    reader has come back for the next one: the same pace as a generator the
    request drives itself, so a reader that is gone stops the model work as
    it always did. When this generator is cancelled or closed the task is
    stopped only if the save has not started (`abandon_upload`); after that
    it runs to its last frame with nobody reading.

    The reader can also be dropped while it is suspended at a ``yield`` (the
    server failed to send a frame). Nothing runs here then until the
    generator is finalised; the task has either stopped at its next frame
    (save not started) or is finishing on its own (started)."""
    queue: asyncio.Queue = asyncio.Queue()

    async def pump() -> None:
        try:
            async with aclosing(frames) as produced:
                async for frame in produced:
                    queue.put_nowait(frame)
                    if not save.started:
                        await queue.join()  # until the reader asks for the next
        finally:
            queue.put_nowait(None)

    work = hold_task(pump(), "upload_stream")
    ended = False
    try:
        while (frame := await queue.get()) is not None:
            yield frame
            queue.task_done()
        ended = True
    finally:
        if not ended:  # cancelled, or closed, before the last frame was read
            abandon_upload(save, work)
    await work  # ended by itself: what it raised, if anything, is the stream's


async def _upload_frames(save: DocumentSave, deps: SaplingDeps):
    """The pipeline's frames, then the post-roll's, for one upload."""
    async with aclosing(_pipeline_frames(save, deps)) as frames:
        async for frame in frames:
            yield frame
    final = save.final
    if final is None:
        return  # the pipeline ended the stream with its own terminal pair
    async with aclosing(_post_roll_frames(save, final)) as frames:
        async for frame in frames:
            yield frame


async def _post_roll_frames(save: DocumentSave, final: DocumentProcessingResult):
    """What follows the `result` frame (#132 item 11): the side effects of a
    saved document, then `status:done` with its id. A post-result failure
    still ends in the terminal error:failed + status:done pair and NEVER a
    second result: the client already holds the processed document."""
    filename, user_id = save.filename, save.user_id
    # A pipeline that never ran the save step (none does today) still saves
    # here, after the result as before; the same two outcomes apply.
    adopted = False
    try:
        await save.ensure_saved(final)
        doc_id = save.doc_id
    except UploadSuperseded as lost:
        doc_id, adopted = lost.winner["id"], True
    except Exception:
        logger.exception(
            "Post-result persistence failed for '%s' — result already "
            "sent, so no second result", filename,
        )
        for frame in _failed_frames(NOT_SAVED, save.request_id):
            yield frame
        return

    # The row exists from here on, so nothing below may turn this stream
    # into error:failed — the client would show "not saved" for a
    # document sitting in the library (#759). The side effects are
    # best-effort, and they are this attempt's only when it saved the row:
    # the winner of a request_id race runs them for its own.
    #
    # BackgroundTasks runs after response close — useless for SSE since
    # the stream IS the response. _spawn_post_roll holds each task and
    # logs its exception; drain_post_roll waits for them at shutdown.
    if not adopted:
        try:
            # Synchronous PostgREST writes — threaded so they don't block
            # the event loop serving this (and every other) SSE stream
            # (#132 item 22; same pattern as the async-OCR extraction).
            await asyncio.to_thread(
                _save_orchestrator_syllabus,
                user_id=user_id, course_id=save.course_id,
                filename=filename, result=final,
            )
            await asyncio.to_thread(
                _graph_backstop,
                user_id=user_id, course_id=save.course_id,
                filename=filename, result=final,
                any_category=save.merge_failed,
            )
            # Learning loop PKG-04: in function mode the index-then-draft
            # chain runs inline here (no step left to spawn).
            index_steps = await _stream_index_steps(
                save.doc_id, user_id, save.course_id, _concept_names(save),
            )
            spawn_upload_post_roll(save, index_steps)
        except Exception:
            logger.exception("Post-save steps failed for '%s' (document %s saved)",
                             filename, doc_id)

    yield sapling_event_to_sse(SaplingEvent(
        type="status", step="done",
        message="Saved.",
        data={"document_id": doc_id},
    ))


async def upload_event_stream(
    *,
    existing: dict | None,
    user_id: str,
    course_id: str,
    offering_id: str | None,
    request_id: str,
    filename: str,
    content_type: str | None,
    file_bytes: bytes,
    deps: SaplingDeps,
    queued: bool,
    extracted_text: str | None,
):
    """The streaming upload's SSE frames (POST /api/documents/upload; #118:
    was the route's nested ``event_stream``). Emits status/progress/result/
    error events while the pipeline runs, then a final 'done' status with the
    persisted document_id once side-effects complete."""
    try:
        yield sapling_event_to_sse(SaplingEvent(
            type="status", step="start",
            message="Document received. Processing...",
        ))

        # Idempotency (looked up above, before the gate): emit a
        # result+done pair built from the previously persisted row
        # instead — in the fresh result's shape (#759).
        if existing:
            for frame in _replay_frames(existing, request_id):
                yield frame
            return

        # #117: one document.upload per accepted upload attempt — AFTER
        # the idempotent-replay short-circuit (PR #465 review), so an
        # X-Request-ID retry doesn't inflate the count. char_count is
        # unknown (None) when OCR_ASYNC_ENABLED defers extraction below —
        # document.processed carries the real count once extraction ran.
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

        # ── Queued (#116): the worker runs it; relay its progress ─────────
        if queued:
            upload_id = await asyncio.to_thread(
                document_jobs.stage_and_enqueue,
                user_id=user_id, offering_id=offering_id, course_id=course_id,
                request_id=request_id, filename=filename,
                content_type=content_type, file_bytes=file_bytes,
            )
            if upload_id is not None:
                watch = document_jobs.Watch()
                async for ev in document_jobs.stream_events(
                    upload_id, request_id=request_id, outcome=watch,
                ):
                    yield sapling_event_to_sse(ev)
                if watch.kind != document_jobs.INLINE:
                    return

        # ── Phase 0: text extraction (when OCR_ASYNC_ENABLED) ─────────────
        # Failures here can NOT fall through to the legacy fallback —
        # the legacy path uses the same extractor, and would crash on
        # `extracted_text=None`. Emit a terminal error+done pair and
        # return so the client gets a clean failure instead of a
        # double-fault.
        if extracted_text is None:
            yield sapling_event_to_sse(document_pipeline.extracting_text_event())
            try:
                extracted_text = await asyncio.to_thread(
                    extract_text_from_file, file_bytes, filename,
                    content_type or "",
                )
            except LLMBudgetExceeded as e:
                # #119: vision OCR refused by the per-user LLM budget.
                for frame in _budget_failed_frames(e, request_id):
                    yield frame
                return
            except Exception:
                logger.exception(
                    "Async text extraction failed for '%s'", filename,
                )
                yield sapling_event_to_sse(SaplingEvent(
                    type="error", step="failed",
                    message="Could not read this document. Please try a different file.",
                    data={"request_id": request_id},
                ))
                yield sapling_event_to_sse(SaplingEvent(
                    type="status", step="done",
                    message="Failed.",
                ))
                return
            yield sapling_event_to_sse(
                document_pipeline.extracted_text_event(len(extracted_text)))
            # Extraction can succeed and still yield nothing usable -- a
            # rasterized PDF has no text layer, so the except branch above
            # never fires. Stop here rather than asking the model to
            # summarize an empty document, which it answers by inventing
            # one (see MIN_EXTRACTED_CHARS). Same terminal error+done pair
            # as the extraction-failure path, so clients need no new case.
            if not _has_usable_text(extracted_text):
                logger.warning(
                    "Async extraction yielded %d usable chars for '%s' - "
                    "rejecting as unreadable",
                    len((extracted_text or "").strip()), filename,
                )
                yield sapling_event_to_sse(SaplingEvent(
                    type="error", step="failed",
                    message=UNREADABLE_DOCUMENT_DETAIL,
                    data={"request_id": request_id},
                ))
                yield sapling_event_to_sse(SaplingEvent(
                    type="status", step="done",
                    message="Failed.",
                ))
                return

        # ── Phases 1-3 + the save, then the post-roll ─────────────────────
        save = DocumentSave(
            user_id=user_id, offering_id=offering_id, filename=filename,
            request_id=request_id, course_id=course_id, extracted_text=extracted_text,
            page_count=lambda: page_count_of(file_bytes, filename, content_type or ""),
        )
    except LLMBudgetExceeded as e:
        # #119: the per-user LLM budget refused the upload before the
        # pipeline; nothing was persisted.
        for frame in _budget_failed_frames(e, request_id):
            yield frame
        return
    except Exception:
        # A bare exception before the pipeline is a bug: the terminal tail,
        # with the full exception log.
        logger.exception("Unexpected streaming failure for '%s'", filename)
        for frame in _failed_frames(PROCESSING_FAILED, request_id):
            yield frame
        return

    # From here the frames come from a held task: once the document is saved
    # the upload finishes whether or not this request is still there.
    async with aclosing(_held_frames(save, _upload_frames(save, deps))) as frames:
        async for frame in frames:
            yield frame
