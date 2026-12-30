"""Document processing pipeline.

Coordinates classification, summary, concept extraction, and (when
applicable) syllabus extraction, then merges results into the user's
course graph via `_step_apply_graph`, which calls `apply_concepts_to_graph`.

Spec §13 A118: concepts are extracted with the prerequisite variant (and the
course's existing concepts as context), then `_step_apply_prereqs` writes the
relations as edges.

There is no orchestrator agent here: the graph merge is a deterministic
function call with concept names already produced by the workers, so
we save a Gemini round-trip by skipping the agent wrapper entirely.

Concurrency model:
- Workers (summary, concepts, syllabus) run in parallel via
  asyncio.gather.
- Classification runs first because it gates whether syllabus
  extraction runs at all.
- The graph update (`_step_apply_graph`, then `_step_apply_prereqs`) runs
  after the workers complete.

Failure contract (ADR 0024 — this pipeline is the ONLY upload pipeline;
ADR 0001's legacy fallback was retired in #151b):
- If a worker fails inside _run_workers, the exception propagates up to
  process_document and then to the route.
- routes/documents.py maps failures to the client: /upload/sync raises a
  retry-friendly 502 (guardrail trips log at WARNING, anything else logs
  the full exception); the streaming route emits a terminal
  error:failed + status:done SSE pair.
- UsageLimitExceeded and UnexpectedModelBehavior are the expected
  guardrail failures, not bugs — routes must keep them distinguishable
  from bare exceptions in logs.

One pipeline (#835): `run_document_agents` is the ONLY sequence of agent
calls an upload makes. It yields a `PipelineStep` at each phase boundary
(classify, classified, extracted, merged, done) so each caller reports
progress its own way: the streaming route turns the steps into SSE events
(services/document_pipeline.py::step_events), and
`process_document` (the `/upload/sync` path) just waits for `done`.

Internal API: the `_step_*` functions below are called ONLY by
`run_document_agents`. Don't import them from routes or other modules.
"""

from __future__ import annotations

import asyncio
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from typing import AsyncGenerator, Awaitable, Callable, Iterator

from pydantic import BaseModel, Field, SerializeAsAny

from agents import WORKER_LIMITS
from agents.deps import SaplingDeps
from agents.classifier import classifier_agent, DocumentClassification
from agents.summary import summary_agent, Summary
from agents.concept_extraction import (
    BaseConceptList,
    concept_extraction_agent,
    extraction_run_args,
)
from agents.syllabus_extraction import syllabus_extraction_agent, SyllabusAssignments
from agents.tools.graph import apply_concepts_to_graph
from agents.usage import record_agent_usage
from services.concept_dedupe import MAX_NEW_CONCEPTS_PER_DOCUMENT, course_concept_names_all, plan_concepts
from services.concept_prereqs import course_concept_names, write_document_prerequisites
from services.prompt_safety import wrap_document_input


class ConceptsCapped(BaseModel):
    """An upload's note to the student: `kept` new concepts of the `found`
    it named were added (`limit` is the most one upload adds); `similar`
    names matched concepts the course already had."""

    kept: int
    found: int
    limit: int
    similar: int = 0


class DocumentProcessingResult(BaseModel):
    """The pipeline's final output (composed deterministically)."""

    classification: DocumentClassification
    summary: Summary
    # A118: the extraction returns a ConceptList with `prerequisites`
    # (SerializeAsAny dumps the subclass it holds, relations included).
    concepts: SerializeAsAny[BaseConceptList]
    syllabus: SyllabusAssignments | None = Field(
        default=None,
        description="Populated only when classification.is_syllabus is True.",
    )
    graph_updated: bool = Field(
        default=False,
        description="True if any concepts were merged into the graph.",
    )
    concepts_capped: ConceptsCapped | None = Field(
        default=None,
        description="Set when the per-upload cap left new concepts out (services/concept_dedupe.py).",
    )


#: PipelineStep names, in the order `run_document_agents` yields them.
CLASSIFY = "classify"        # about to classify
CLASSIFIED = "classified"    # classification known (category, is_syllabus)
EXTRACTED = "extracted"      # summary/concepts(/syllabus) done (concept_count, concepts)
MERGED = "merged"            # concepts merged into the graph (merged)
DONE = "done"                # the composed result (result, merged)


@dataclass(frozen=True)
class PipelineStep:
    """One phase boundary of the upload pipeline."""

    name: str
    category: str | None = None
    is_syllabus: bool = False
    concept_count: int = 0
    concepts: tuple[str, ...] = ()
    merged: int = 0
    result: DocumentProcessingResult | None = None


#: A caller's step between extraction and the graph merge: it is given the
#: result so far (`graph_updated` False) and returns for the run to go on, or
#: raises to end the run before anything is merged. The inline upload routes
#: save the document here, so two attempts of one request merge once: the
#: unique (user_id, request_id) key refuses the second insert and that
#: attempt stops (services/documents/persistence.py::DocumentSave).
BeforeMerge = Callable[["DocumentProcessingResult"], Awaitable[None]]

#: How `/upload/sync` hands its step to `process_document`: a ContextVar, so
#: `process_document` keeps its (text, deps) signature.
_BEFORE_MERGE: ContextVar[BeforeMerge | None] = ContextVar(
    "sapling_document_before_merge", default=None)


@contextmanager
def merge_gate(before_merge: BeforeMerge) -> Iterator[None]:
    """Run `before_merge` inside any `process_document` awaited in the block.
    Never hold it across a `yield` (a generator passes `before_merge=` to
    `run_document_agents` instead)."""
    token = _BEFORE_MERGE.set(before_merge)
    try:
        yield
    finally:
        _BEFORE_MERGE.reset(token)


# Every worker sees the document inside the untrusted-content envelope
# (`wrap_document_input`): the text is the uploader's, and the classifier's
# answer feeds whether it is shared with the class. The steps take the raw
# text.

async def _step_classify(text: str, deps: SaplingDeps) -> DocumentClassification:
    result = record_agent_usage(
        await classifier_agent.run(wrap_document_input(text), deps=deps, usage_limits=WORKER_LIMITS),
        feature="document", task="classifier", user_id=deps.user_id, request_id=deps.request_id,
    )
    return result.output


async def _step_summary(text: str, deps: SaplingDeps) -> Summary:
    result = record_agent_usage(
        await summary_agent.run(wrap_document_input(text), deps=deps, usage_limits=WORKER_LIMITS),
        feature="document", task="summary", user_id=deps.user_id, request_id=deps.request_id,
    )
    return result.output


async def _step_concepts(
    text: str, deps: SaplingDeps,
) -> BaseConceptList:
    # A118: the course's concepts ride in the message as possible prerequisite
    # endpoints, read inside the step.
    # Module-global names, looked up per call (see _step_apply_graph on why
    # that matters).
    existing = await asyncio.to_thread(course_concept_names, deps.user_id, deps.course_id)
    run_args = extraction_run_args(wrap_document_input(text), existing_concepts=existing)
    result = record_agent_usage(
        # The prompt positionally, as every other worker's (the envelope).
        await concept_extraction_agent.run(
            run_args.pop("user_prompt"), **run_args, deps=deps, usage_limits=WORKER_LIMITS,
        ),
        feature="document", task="concepts", user_id=deps.user_id, request_id=deps.request_id,
    )
    return result.output


async def _step_syllabus(text: str, deps: SaplingDeps) -> SyllabusAssignments:
    result = record_agent_usage(
        await syllabus_extraction_agent.run(wrap_document_input(text), deps=deps, usage_limits=WORKER_LIMITS),
        feature="document", task="syllabus", user_id=deps.user_id, request_id=deps.request_id,
    )
    return result.output


async def _step_cap_report(
    user_id: str, course_id: str | None, concept_names: list[str],
) -> ConceptsCapped | None:
    """Whether the merge will leave new concepts out (the per-upload cap,
    services/concept_dedupe.py), for the student's note. Read before the
    merge, so it does not read a graph the merge already grew."""
    def plan():
        existing = course_concept_names_all(user_id, course_id)
        return plan_concepts(concept_names, existing, limit=MAX_NEW_CONCEPTS_PER_DOCUMENT).capped()
    capped = await asyncio.to_thread(plan)
    return ConceptsCapped(**capped) if capped else None


async def _step_apply_graph(
    user_id: str, course_id: str | None, concept_names: list[str], achievements: bool = True,
) -> int:
    """Merge extracted concepts into the graph (the pipeline's one
    real-Supabase side effect besides persistence, which happens outside
    process_document entirely — see routes/documents.py).

    Calls `apply_concepts_to_graph` by its bare (module-global) name, looked
    up on every call, so a test that reassigns
    `document_module.apply_concepts_to_graph` is seen here.
    """
    return await apply_concepts_to_graph(
        user_id, course_id, concept_names, achievements=achievements)


async def _step_apply_prereqs(
    user_id: str, course_id: str | None, concepts: BaseConceptList, achievements: bool = True,
) -> int:
    """A118: write the extraction's prerequisite relations as edges, AFTER the
    node merge (`_step_apply_graph`) so the concepts are in scope. Reached
    after the merge (`run_document_agents`); best-effort inside
    `write_document_prerequisites` (never raises). Called by its
    module-global name, so a test can stub it."""
    return await asyncio.to_thread(
        write_document_prerequisites, user_id, course_id, concepts, achievements=achievements)


async def run_document_agents(
    text: str, deps: SaplingDeps, *, before_merge: BeforeMerge | None = None,
    achievements: bool = True,
) -> AsyncGenerator[PipelineStep, None]:
    """The upload pipeline: classify first (it gates syllabus extraction),
    then summary + concepts (+ syllabus) in parallel, then merge the concepts
    into the course graph. Yields a PipelineStep at each boundary, ending
    with DONE carrying the composed DocumentProcessingResult. Any agent
    failure propagates to the caller (see the failure contract above).

    `before_merge` (see `BeforeMerge`) is awaited once, after EXTRACTED and
    before the merge; what it raises ends the run with nothing merged.
    `achievements=False`: the merge awards none (a document read again).

    Usage is recorded per agent run with the deps' user and request id (the
    worker and the SSE generator run outside the request contextvar).

    A118: concepts are extracted with the prerequisite variant and, after the
    merge and before MERGED, the relations are written as edges via
    `_step_apply_prereqs`."""
    yield PipelineStep(CLASSIFY)
    classification = await _step_classify(text, deps)
    yield PipelineStep(CLASSIFIED, category=classification.category,
                       is_syllabus=classification.is_syllabus)

    summary_task = _step_summary(text, deps)
    concepts_task = _step_concepts(text, deps)
    syllabus = None
    if classification.is_syllabus:
        summary, concepts, syllabus = await asyncio.gather(
            summary_task, concepts_task, _step_syllabus(text, deps),
        )
    else:
        summary, concepts = await asyncio.gather(summary_task, concepts_task)
    names = [c.name for c in concepts.concepts]
    yield PipelineStep(EXTRACTED, concept_count=len(names), concepts=tuple(names))

    if before_merge is not None:
        await before_merge(DocumentProcessingResult(
            classification=classification, summary=summary, concepts=concepts,
            syllabus=syllabus, graph_updated=False,
        ))
    # Read before the merge: after it, every kept concept is an existing one.
    capped = await _step_cap_report(deps.user_id, deps.course_id, names)
    merged = await _step_apply_graph(deps.user_id, deps.course_id, names, achievements)
    await _step_apply_prereqs(deps.user_id, deps.course_id, concepts, achievements)
    yield PipelineStep(MERGED, merged=merged)
    yield PipelineStep(DONE, merged=merged, result=DocumentProcessingResult(
        classification=classification,
        summary=summary,
        concepts=concepts,
        syllabus=syllabus,
        graph_updated=merged > 0,
        concepts_capped=capped,
    ))


async def process_document(text: str, deps: SaplingDeps) -> DocumentProcessingResult:
    """`run_document_agents` to its end, for `/upload/sync`.

    The graph merge has no orchestrator agent — no decisions to make beyond
    passing the already-extracted concept names through.
    """
    before_merge = _BEFORE_MERGE.get()
    steps = run_document_agents(text, deps, before_merge=before_merge)
    try:
        async for step in steps:
            if step.name == DONE:
                return step.result
    finally:
        await steps.aclose()
    raise RuntimeError("document pipeline ended without a result")  # pragma: no cover
