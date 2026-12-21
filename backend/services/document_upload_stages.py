"""A staged upload's vocabulary (#116): the `document_uploads` stages, the
fixed error codes, and the progress events a watcher replays for each stage.

Pure (no I/O). services/document_jobs.py runs the stages and re-exports every
name here, so callers and tests keep reading them as `document_jobs.<NAME>`.
"""
from __future__ import annotations

from services.agent_events import SaplingEvent

QUEUED = "queued"
EXTRACTING = "extracting"
CLASSIFYING = "classifying"
EXTRACTING_CONCEPTS = "extracting_concepts"
MERGING = "merging"
SAVING = "saving"
DONE = "done"
FAILED = "failed"
INLINE = "inline"

#: Stages in the order the worker passes them; the stream emits each one's
#: events once, in this order, however many it skipped between two polls.
_ORDER = (QUEUED, EXTRACTING, CLASSIFYING, EXTRACTING_CONCEPTS, MERGING, SAVING, DONE)
_RANK = {s: i for i, s in enumerate(_ORDER)}
_RUNNING = frozenset({EXTRACTING, CLASSIFYING, EXTRACTING_CONCEPTS, MERGING, SAVING})
#: Stages the WORKER never runs from. For a watcher `inline` is not an end:
#: it means "a request runs it", and that request records done/failed.
TERMINAL = frozenset({DONE, FAILED, INLINE})

#: error_code values (fixed codes; never an exception message — plaintext).
ERR_UNREADABLE = "unreadable"
ERR_EXTRACT = "extract_failed"
ERR_AGENT = "agent_failed"
ERR_PERSIST = "persist_failed"
ERR_WORKER = "worker_failed"
ERR_NO_FILE = "file_missing"
ERR_ABANDONED = "abandoned"
#: #119: the per-user LLM budget refused the upload's model work (agents or
#: vision OCR). The stream says when it resets; /upload/sync answers 429.
ERR_BUDGET = "llm_budget"
#: #1087: the bytes are on the takedown blocklist (document_blob_blocks);
#: /upload/sync answers 451, the stream says why.
ERR_BLOCKED = "blocked"

TIMEOUT_MESSAGE = (
    "This document is taking longer than usual to process. It will appear in "
    "your library when it finishes."
)


def _stage_events(stage: str, progress: dict) -> list[SaplingEvent]:
    """The progress events the inline pipeline emits on entering `stage`:
    the worker records each pipeline step as a stage, and the events come
    from the same vocabulary the streaming route uses (document_pipeline)."""
    from services import document_pipeline as dp

    p = progress or {}
    if stage == EXTRACTING:
        return [dp.extracting_text_event()]
    if stage == CLASSIFYING:
        return [dp.extracted_text_event(int(p.get("char_count") or 0)),
                *dp.step_events(dp.PipelineStep(dp.CLASSIFY))]
    if stage == EXTRACTING_CONCEPTS:
        return dp.step_events(dp.PipelineStep(
            dp.CLASSIFIED, category=p.get("category") or "other",
            is_syllabus=bool(p.get("is_syllabus"))))
    if stage == MERGING:
        return dp.step_events(dp.PipelineStep(
            dp.EXTRACTED, concept_count=int(p.get("concept_count") or 0)))
    if stage == SAVING:
        return dp.step_events(dp.PipelineStep(dp.MERGED, merged=int(p.get("merged_count") or 0)))
    return []


def events_between(prev_rank: int, row: dict) -> tuple[list[SaplingEvent], int]:
    """Every stage's events from just after `prev_rank` up to the row's stage
    (inclusive), and the new rank. Terminal stages emit nothing here, and
    neither does an ADOPTED outcome (a document an earlier attempt or another
    request saved): nothing ran for this watcher to report, so it gets the
    replay's result + done only — as the inline idempotent replay does —
    never "Extracted 0 chars"."""
    stage = row.get("stage") or ""  # a missing stage keeps prev_rank
    rank = _RANK.get(stage, prev_rank)
    progress = row.get("progress") or {}
    if progress.get("adopted"):
        return [], max(prev_rank, rank)
    out: list[SaplingEvent] = []
    for r in range(prev_rank + 1, min(rank, _RANK[SAVING]) + 1):
        out.extend(_stage_events(_ORDER[r], progress))
    return out, max(prev_rank, rank)
