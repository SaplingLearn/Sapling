"""Shared tutor-eval helpers (moved from the retired chat_tutor eval,
2026-11-30): the recorded tool-call shape and the fixture course's GRAPH
CONTEXT block the loop tutor's evals assemble their messages around."""
from __future__ import annotations

from pydantic import BaseModel, Field

from _retrieval_fixture import load_fixture


class ToolCall(BaseModel):
    """One function-tool invocation the model made during the run,
    captured at record time so replay-mode evaluators can score tool
    behavior (which tools, with what args) without re-running the model."""

    tool_name: str
    args: dict = Field(default_factory=dict)


def _assemble_message(user_message: str) -> str:
    """What the agent actually receives for a case's user message.

    The #149 assembly (once the legacy chat tutor's): the deterministic GRAPH CONTEXT seed block (rendered from the fixture
    course by the SAME serializer production feeds from Supabase) is
    prefixed onto the student question. Evals carry no catalog/RAG blocks
    — the fixture course has no BU catalog entry — so the assembled shape
    is `graph block + [STUDENT QUESTION] + message`.

    SAPLING_EVAL_NO_SEED=1 skips the block — used once to record the
    pre-#149 "before" baseline cassettes for the score-delta comparison."""
    import os

    if os.getenv("SAPLING_EVAL_NO_SEED") == "1":
        return user_message
    from services.graph_context import graph_context_from_rows

    fixture = load_fixture()
    nodes = [
        {
            # Fixture rows have no DB ids; the concept name doubles as the
            # row id for edge resolution (names are unique in the fixture).
            "id": c["concept_name"],
            "concept_name": c["concept_name"],
            "mastery_score": c["mastery"],
            "mastery_tier": c["mastery_tier"],
        }
        for c in fixture.get("concepts", [])
    ]
    edge_rows = [
        {
            "source": e["source"],
            "target": e["target"],
            "relationship_type": e.get("relationship_type", "related"),
        }
        for e in fixture.get("edges", [])
    ]
    block = graph_context_from_rows(nodes, edge_rows, user_message)
    if not block:
        return user_message
    return block + "\n\n[STUDENT QUESTION]\n" + user_message


def graph_block(user_message: str) -> str:
    """The fixture course's GRAPH CONTEXT block alone (tests/evals/loop_tutor.py
    assembles its own message around it)."""
    assembled = _assemble_message(user_message)
    tail = "\n\n[STUDENT QUESTION]\n" + user_message
    return assembled[: -len(tail)] if assembled.endswith(tail) else ""
