"""One upload pipeline (#835): agents.document.run_document_agents.

The streaming route and the `/upload/sync` twin (process_document) run the
same steps; the route relays them as SSE progress events
(services/document_pipeline.py is the one vocabulary).
"""
from __future__ import annotations

import asyncio
from contextlib import ExitStack
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from agents import document as doc_agents
from services import document_pipeline as dp


def _agent_patches(*, is_syllabus=False):
    """The four document agents and the graph merge, stubbed: one lecture-notes
    classification, a summary, one concept (`Backprop`), one merged concept.
    Shared with the upload tests that drive the real pipeline."""
    from agents.classifier import DocumentClassification
    from agents.concept_extraction import Concept, ConceptList
    from agents.summary import Summary

    cls = DocumentClassification(category="lecture_notes", is_syllabus=is_syllabus,
                                 confidence=0.9, rationale="t")
    summary = Summary(headline="h", abstract="abstract.", key_points=["a", "b", "c"])
    concepts = ConceptList(concepts=[Concept(name="Backprop", description="d", importance=0.9)])
    return (
        patch("agents.classifier.classifier_agent.run",
              AsyncMock(return_value=SimpleNamespace(output=cls))),
        patch("agents.summary.summary_agent.run",
              AsyncMock(return_value=SimpleNamespace(output=summary))),
        patch("agents.concept_extraction.concept_extraction_agent.run",
              AsyncMock(return_value=SimpleNamespace(output=concepts))),
        patch("agents.document.apply_concepts_to_graph", AsyncMock(return_value=1)),
        patch("agents.document.record_agent_usage", side_effect=lambda r, **kw: r),
    )


def _steps(text="some text", *, is_syllabus=False):
    from agents.deps import SaplingDeps

    deps = SaplingDeps(user_id="u1", course_id="c1", supabase=None, request_id="rid-1")

    async def _collect():
        return [s async for s in dp.run_document_agents(text, deps)]

    patches = list(_agent_patches(is_syllabus=is_syllabus))
    if is_syllabus:
        from agents.syllabus_extraction import SyllabusAssignments

        patches.append(patch(
            "agents.syllabus_extraction.syllabus_extraction_agent.run",
            AsyncMock(return_value=SimpleNamespace(output=SyllabusAssignments(
                course_title="T", assignments=[], grading_categories=[]))),
        ))
    with ExitStack() as stack:
        mocks = [stack.enter_context(p) for p in patches]
        return asyncio.run(_collect()), mocks


@pytest.mark.parametrize("is_syllabus", [False, True])
def test_the_pipeline_yields_every_boundary_in_order(is_syllabus):
    steps, _ = _steps(is_syllabus=is_syllabus)
    assert [s.name for s in steps] == [dp.CLASSIFY, dp.CLASSIFIED, dp.EXTRACTED, dp.MERGED,
                                       dp.DONE]
    assert steps[1].category == "lecture_notes" and steps[1].is_syllabus is is_syllabus
    assert steps[2].concepts == ("Backprop",)
    assert steps[2].concept_count == 1 and steps[3].merged == 1
    result = steps[-1].result
    assert result.graph_updated is True and steps[-1].merged == 1
    assert (result.syllabus is not None) is is_syllabus


def test_usage_is_recorded_with_the_deps_user_and_request():
    _, mocks = _steps()
    record = mocks[4]
    tasks = sorted(c.kwargs["task"] for c in record.call_args_list)
    assert tasks == ["classifier", "concepts", "summary"]
    for c in record.call_args_list:
        assert c.kwargs["user_id"] == "u1" and c.kwargs["request_id"] == "rid-1"


def test_process_document_returns_the_pipelines_result():
    from agents.deps import SaplingDeps

    deps = SaplingDeps(user_id="u1", course_id="c1", supabase=None, request_id="rid-1")
    with ExitStack() as stack:
        for p in _agent_patches():
            stack.enter_context(p)
        result = asyncio.run(doc_agents.process_document("some text", deps))
    assert result.classification.category == "lecture_notes"
    assert [c.name for c in result.concepts.concepts] == ["Backprop"]


def _dump(events):
    return [(e.type, e.step, e.message, e.data) for e in events]


def test_extraction_has_its_own_pair_of_events():
    assert _dump([dp.extracting_text_event(), dp.extracted_text_event(9)]) == [
        ("progress", "extracting_text", "Extracting text from document...", None),
        ("progress", "extracted_text", "Extracted 9 chars.", None),
    ]


def test_the_extracted_event_names_the_concepts_in_server_order():
    step = dp.PipelineStep(dp.EXTRACTED, concept_count=2, concepts=("Tree", "Heap"))
    assert _dump(dp.step_events(step))[0] == (
        "progress", "extracted", "Extracted 2 concept(s).", {"concepts": ["Tree", "Heap"]})


def test_done_has_no_progress_events():
    assert dp.step_events(dp.PipelineStep(dp.DONE)) == []
