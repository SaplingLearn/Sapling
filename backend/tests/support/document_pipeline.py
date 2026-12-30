"""Shared by the document pipeline tests (#927)."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch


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
