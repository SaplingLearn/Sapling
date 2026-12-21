"""
Tests for the three regressions fixed in the Pydantic AI graph-tool layer.

Bug #5  (HIGH)   — retired by PKG-14b: update_mastery_tool is gone (only graded
                   evidence moves mastery after the cutover, spec §11.2).
Bug #13 (MEDIUM) — apply_graph_update_tool appends to deps.graph_updates,
                   enabling end_session to derive concepts_covered for
                   agent-path chats.
Bug #14 (MEDIUM) — ORCHESTRATOR_LIMITS is passed as usage_limits to every
                   tool-using agent .run() call in learn.py and quiz.py.
"""
from __future__ import annotations

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch


from agents.deps import SaplingDeps
from tests.split_patches import patch_quiz
from agents.tools.graph import (
    GraphUpdateInput,
    apply_graph_update_tool,
)



def _run(coro):
    return asyncio.run(coro)


def _make_ctx(user_id="u1", course_id="c1", graph_updates=None):
    """Minimal RunContext stand-in: only .deps is read by the tools."""
    deps = SaplingDeps(
        user_id=user_id,
        course_id=course_id,
        supabase=None,
        request_id="req-test",
        session_id="sess-test",
        graph_updates=graph_updates if graph_updates is not None else [],
    )
    return SimpleNamespace(deps=deps)


# ── Bug #13: tools append to deps.graph_updates ──────────────────────────────


class TestGraphUpdatesAccumulation:
    def test_apply_graph_update_tool_appends_new_nodes(self):
        """After a successful tool call, deps.graph_updates must contain
        the new_nodes payload so the route can persist graph_update_json."""
        ctx = _make_ctx()
        update = GraphUpdateInput(concepts=["Binary Search", "Merge Sort"])

        async def fake_to_thread(fn, *args, **kwargs):
            return []

        with patch("agents.tools.graph.asyncio.to_thread", side_effect=fake_to_thread):
            _run(apply_graph_update_tool(ctx, update))

        assert len(ctx.deps.graph_updates) == 1
        payload = ctx.deps.graph_updates[0]
        assert "new_nodes" in payload
        names = [n["concept_name"] for n in payload["new_nodes"]]
        assert "Binary Search" in names
        assert "Merge Sort" in names

    def test_apply_graph_update_tool_does_not_append_when_empty(self):
        """Empty concepts list → no DB call and no accumulation."""
        ctx = _make_ctx()
        update = GraphUpdateInput(concepts=["", "   "])

        with patch("agents.tools.graph.asyncio.to_thread") as mock_tt:
            _run(apply_graph_update_tool(ctx, update))

        mock_tt.assert_not_called()
        assert ctx.deps.graph_updates == []

    def test_multiple_tool_calls_accumulate_independently(self):
        """Two consecutive tool calls (simulating a multi-turn agent run)
        must each append their own payload — not overwrite. (PKG-14b: the
        second writer, update_mastery_tool, is gone; two concept writes.)"""
        ctx = _make_ctx()

        async def fake_to_thread(fn, *args, **kwargs):
            return []

        with patch("agents.tools.graph.asyncio.to_thread", side_effect=fake_to_thread):
            _run(apply_graph_update_tool(ctx, GraphUpdateInput(concepts=["Heaps"])))
            _run(apply_graph_update_tool(ctx, GraphUpdateInput(concepts=["Tries"])))

        assert len(ctx.deps.graph_updates) == 2
        keys = [list(gu.keys())[0] for gu in ctx.deps.graph_updates]
        assert keys == ["new_nodes", "new_nodes"]

    def test_graph_updates_merge_logic(self):
        """Simulate what learn.py does after agent.run(): merge all accumulated
        payloads into a single dict and verify every concept survives."""
        ctx = _make_ctx()

        async def fake_to_thread(fn, *args, **kwargs):
            return []

        with patch("agents.tools.graph.asyncio.to_thread", side_effect=fake_to_thread):
            _run(apply_graph_update_tool(ctx, GraphUpdateInput(concepts=["A", "B"])))
            _run(apply_graph_update_tool(ctx, GraphUpdateInput(concepts=["C"])))

        # Merge as learn.py does
        merged: dict = {}
        for gu in ctx.deps.graph_updates:
            for key, items in gu.items():
                merged.setdefault(key, []).extend(items)

        new_names = [n["concept_name"] for n in merged["new_nodes"]]
        assert set(new_names) == {"A", "B", "C"}
        assert "updated_nodes" not in merged


# ── Bug #14: ORCHESTRATOR_LIMITS wired into .run() calls ─────────────────────


class TestOrchestratorLimitsWired:

    def test_quiz_via_agent_passes_usage_limits(self):
        """_quiz_via_agent must also pass usage_limits to quiz_agent.run()."""
        from agents import ORCHESTRATOR_LIMITS

        mock_quiz_agent = MagicMock()
        quiz_question = MagicMock()
        quiz_question.question_text = "Q?"
        quiz_question.options = ["A", "B", "C", "D"]
        quiz_question.correct_answer = "A"
        quiz_question.explanation = "Because A."
        quiz_result = MagicMock()
        quiz_result.output = MagicMock(questions=[quiz_question])
        mock_quiz_agent.run = AsyncMock(return_value=quiz_result)

        import asyncio as _asyncio

        with (
            patch_quiz("quiz_agent", mock_quiz_agent),
            patch_quiz("_resolve_model_pref", return_value=None),
        ):
            from services.quiz.generation import _quiz_via_agent

            try:
                _asyncio.run(
                    _quiz_via_agent(
                        user_id="u1",
                        course_id="c1",
                        concept_node_id="nid1",
                        concept_name="Recursion",
                        num_questions=3,
                        difficulty="medium",
                        use_shared_context=False,
                        request_id="req-q",
                        model_pref=None,
                    )
                )
            except Exception:
                pass  # We only care that run() was called with the right kwargs

        assert mock_quiz_agent.run.called, "quiz_agent.run() was never called"
        # the first run is the orchestrator's (a dropped question then tops up under TOPUP_LIMITS)
        call_kwargs = mock_quiz_agent.run.call_args_list[0].kwargs
        assert "usage_limits" in call_kwargs, (
            "usage_limits not passed to quiz_agent.run() — ORCHESTRATOR_LIMITS is dead code"
        )
        assert call_kwargs["usage_limits"] is ORCHESTRATOR_LIMITS



