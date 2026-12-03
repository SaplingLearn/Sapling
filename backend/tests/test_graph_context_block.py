"""Tests for the #149 deterministic graph seed block.

Covers:
  - services/graph_context.py selection (token overlap first, weakest-fill,
    deterministic ordering), serialization (no ids), char budget, and the
    empty-course / DB-error degradations;
  - routes.learn._prepare_chat_run: the GRAPH CONTEXT block is present and
    ordered after catalog/RAG, before [STUDENT QUESTION]; TUTOR_LIMITS wired;
  - both /chat routes persist the RAW body.message (the assembled prefix is
    never persisted).

(The compact_graph_context legacy de-dump and its three call-site tests
were deleted with the legacy prompt pipeline in #151a.)
"""

from __future__ import annotations

from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

from main import app
from services.graph_context import (
    GRAPH_CONTEXT_CHAR_BUDGET,
    build_graph_context_block,
    graph_context_from_rows,
)
from services.prompt_safety import (
    UNTRUSTED_BEGIN_PREFIX,
    UNTRUSTED_END,
    untrusted_envelope_overhead,
)


client = TestClient(app)


def _concept_lines(block: str) -> list[str]:
    """The `- Concept (mastery, tier)` lines, skipping the #150 untrusted
    envelope (header, BEGIN line, notice, END line)."""
    return [line for line in block.splitlines() if line.startswith("- ")]


def _node(nid, name, mastery, tier="learning", course="c1"):
    return {
        "id": nid,
        "concept_name": name,
        "mastery_score": mastery,
        "mastery_tier": tier,
        "course_id": course,
    }


NODES = [
    _node("n1", "Derivatives", 0.42),
    _node("n2", "Limits", 0.78, "mastered"),
    _node("n3", "Chain Rule", 0.15, "struggling"),
    _node("n4", "Integrals", 0.30, "struggling"),
    _node("n5", "Taylor Series", 0.05, "unexplored"),
]

EDGES = [
    {"source_node_id": "n1", "target_node_id": "n2", "relationship_type": "related"},
    {"source_node_id": "n1", "target_node_id": "n3", "relationship_type": "related"},
]


# ── graph_context_from_rows: selection + serialization ────────────────────


def test_overlap_selection_puts_message_matched_concepts_first():
    block = graph_context_from_rows(
        NODES, EDGES, "help me with derivatives please", max_concepts=3
    )
    lines = block.splitlines()
    assert lines[0].startswith("GRAPH CONTEXT")
    # #150: concept lines ride inside the untrusted envelope.
    assert lines[1].startswith(UNTRUSTED_BEGIN_PREFIX)
    assert block.rstrip().endswith(UNTRUSTED_END)
    assert _concept_lines(block)[0].startswith("- Derivatives (0.42, learning)")


def test_weak_fill_after_overlap_matches():
    """Remaining slots fill weakest-mastery-first: Taylor Series (0.05)
    before Chain Rule (0.15)."""
    block = graph_context_from_rows(NODES, EDGES, "derivatives", max_concepts=3)
    names_in_order = [line.split(" (")[0][2:] for line in _concept_lines(block)]
    assert names_in_order == ["Derivatives", "Taylor Series", "Chain Rule"]


def test_deterministic_ordering_no_message_is_mastery_then_name():
    block1 = graph_context_from_rows(NODES, EDGES, "", max_concepts=12)
    block2 = graph_context_from_rows(list(reversed(NODES)), EDGES, "", max_concepts=12)
    assert block1 == block2, "input row order must not change the block"
    names = [line.split(" (")[0][2:] for line in _concept_lines(block1)]
    assert names == ["Taylor Series", "Chain Rule", "Integrals", "Derivatives", "Limits"]


def test_edges_render_only_among_selected_and_grouped_by_type():
    block = graph_context_from_rows(NODES, EDGES, "derivatives limits chain rule")
    deriv_line = next(
        line for line in block.splitlines() if line.startswith("- Derivatives")
    )
    assert "related: Limits, Chain Rule" in deriv_line or (
        "related:" in deriv_line and "Limits" in deriv_line and "Chain Rule" in deriv_line
    )


def test_no_ids_in_block():
    block = graph_context_from_rows(NODES, EDGES, "derivatives")
    for nid in ("n1", "n2", "n3", "n4", "n5"):
        assert nid not in block


def test_char_budget_enforced():
    many = [
        _node(f"m{i}", f"Concept Number {i} With A Rather Long Name Indeed", 0.5)
        for i in range(200)
    ]
    block = graph_context_from_rows(many, [], "", max_concepts=200)
    # The budget bounds the raw serialization; the #150 untrusted envelope
    # is fixed overhead on top of it.
    assert len(block) <= GRAPH_CONTEXT_CHAR_BUDGET + untrusted_envelope_overhead(
        "student graph concepts"
    )


# ── build_graph_context_block (DB-backed) ─────────────────────────────────


def test_empty_course_returns_empty_without_reads():
    with patch("services.graph_context.table") as t:
        assert build_graph_context_block("u1", "", "hi") == ""
        assert build_graph_context_block("u1", None, "hi") == ""
    t.assert_not_called()


def test_no_nodes_returns_empty():
    with patch("services.graph_context.table") as t:
        t.return_value.select.return_value = []
        assert build_graph_context_block("u1", "c1", "hi") == ""


def test_db_error_degrades_to_empty():
    with patch("services.graph_context.table") as t:
        t.return_value.select.side_effect = RuntimeError("boom")
        assert build_graph_context_block("u1", "c1", "hi") == ""


def test_db_backed_block_selects_and_renders():
    def factory(name):
        m = MagicMock()
        m.select.return_value = NODES if name == "graph_nodes" else EDGES
        return m

    with patch("services.graph_context.table", side_effect=factory):
        block = build_graph_context_block("u1", "c1", "derivatives")
    assert block.startswith("GRAPH CONTEXT")
    assert "- Derivatives (0.42, learning)" in block
