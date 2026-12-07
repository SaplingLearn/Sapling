"""Import smoke tests for chat_tutor agents. Live-Gemini behavior is
covered by the eval set in tests/evals/chat_tutor.py."""

from agents.chat_tutor import (
    _PROMPT_HASHES,
    agent_for_mode,
    expository_agent,
    socratic_agent,
    teachback_agent,
)


def test_three_mode_agents_exist():
    assert socratic_agent is not None
    assert expository_agent is not None
    assert teachback_agent is not None


def test_each_mode_has_distinct_prompt_hash():
    """Mode prompts differ; their hashes must too."""
    hashes = list(_PROMPT_HASHES.values())
    assert len(set(hashes)) == 3


def test_agent_for_mode_dispatches_correctly():
    assert agent_for_mode("socratic") is socratic_agent
    assert agent_for_mode("expository") is expository_agent
    assert agent_for_mode("teachback") is teachback_agent


def test_unknown_mode_falls_back_to_socratic():
    assert agent_for_mode("nonsense") is socratic_agent
    assert agent_for_mode("") is socratic_agent
    assert agent_for_mode(None) is socratic_agent


def test_all_tools_registered():
    """Chat tutor: three context tools + two graph writers + the two #149
    graph readers (neighborhood expansion + weakest-first concept list)."""
    expected = {
        "search_course_materials",
        "read_session_history_tool",
        "read_user_progress_tool",
        "apply_graph_update_tool",
        "update_mastery_tool",
        "read_graph_neighborhood",
        "read_concepts_for_user",
    }
    # Pydantic AI 1.89's tool registry is at agent._function_toolset.tools
    # (dict keyed by tool name) — see commit a850d31 for the gotcha.
    tool_names = set(socratic_agent._function_toolset.tools.keys())
    assert expected == tool_names


def test_graph_mode_tools_registered():
    """Graph Mode ("Clov") runs the same tutor read-only: the five read tools
    and the whole-map reader, and NEITHER graph writer, in every mode. A write
    tool appearing here lets a turn asked from the map change mastery."""
    expected = {
        "search_course_materials",
        "read_session_history_tool",
        "read_user_progress_tool",
        "read_graph_neighborhood",
        "read_concepts_for_user",
        "read_graph_mode_context",
    }
    for mode in ("socratic", "expository", "teachback"):
        agent = agent_for_mode(mode, graph_mode=True)
        assert set(agent._function_toolset.tools.keys()) == expected, mode
        # The map reader exists on the Graph Mode run only.
        assert "read_graph_mode_context" not in agent_for_mode(mode)._function_toolset.tools
