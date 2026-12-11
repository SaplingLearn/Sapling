"""The Tutor's activity trail (docs/design/tutor-activity-trail.md): the rows
built from the fixed per-tool table, the stream's `tool` events from a real
pydantic-ai run, the loop turn's persist (encrypted, bound to its message) and
the JSON path's rows."""
from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from pydantic_ai import Agent, Tool
from pydantic_ai.messages import (
    ModelRequest,
    ModelResponse,
    TextPart,
    ThinkingPart,
    ToolCallPart,
    ToolReturnPart,
    UserPromptPart,
)
from pydantic_ai.models.function import DeltaThinkingPart, DeltaToolCall, FunctionModel

from agents.tools.chat_context import CourseMaterial
from agents.tools.graph_read import ConceptNode, GraphNeighborhood
from services import encryption, tutor_activity
from services.chat_stream import stream_structured_turn
from services.tutor.messages import _message_row, message_activity
from services.tutor_activity import TurnActivity
from tests import test_learn_loop_routes as _routes
from tests.agent_run_fakes import FakeRunResult
from tests.split_patches import patch_loop

gate_on, no_rate_limit, seams = _routes.gate_on, _routes.no_rate_limit, _routes.seams

_MATERIALS = [
    CourseMaterial(document_id="d1", file_name="Lecture 3.pdf"),
    CourseMaterial(document_id="d2", file_name="Recursion notes.md"),
]


# ── rows from the fixed table ──────────────────────────────────────────────


def test_a_tool_call_runs_then_finishes_with_its_fixed_label_and_count():
    started = tutor_activity.tool_started("c1", "search_course_materials")
    assert started == {"id": "tool-c1", "kind": "files", "status": "running",
                       "label": "Searching your course files", "count": None, "detail": None, "items": []}
    done = tutor_activity.tool_finished("c1", "search_course_materials", _MATERIALS)
    assert done["id"] == "tool-c1" and done["status"] == "done"
    assert done["label"] == "Searched your course files" and done["detail"] == "2 files"
    assert done["items"] == [
        {"kind": "material", "id": "d1", "name": "Lecture 3.pdf", "detail": None},
        {"kind": "material", "id": "d2", "name": "Recursion notes.md", "detail": None},
    ]


def test_the_related_concepts_read_counts_and_lists_them_with_mastery():
    done = tutor_activity.tool_finished("c2", "read_graph_neighborhood",
                                        GraphNeighborhood(concepts=[], edges=[]))
    assert done["label"] == "Looked up related concepts"
    assert done["count"] == 0 and done["detail"] == "No results" and done["items"] == []
    found = tutor_activity.tool_finished("c3", "read_graph_neighborhood", GraphNeighborhood(concepts=[
        ConceptNode(concept_name="Recursion", mastery=0.42, mastery_tier="learning"),
        ConceptNode(concept_name="Stacks", mastery=0.0, mastery_tier="unexplored"),
    ], edges=[]))
    assert found["detail"] == "2 concepts"
    assert found["items"] == [{"kind": "concept", "name": "Recursion", "detail": "Developing"},
                              {"kind": "concept", "name": "Stacks", "detail": "Not started"}]


@pytest.mark.parametrize(("mastery", "tier", "word"), [
    (0.0, "unexplored", "Not started"),
    (0.12, "struggling", "Getting started"),
    (0.29, "struggling", "Getting started"),
    (0.30, "learning", "Developing"),
    (0.79, "learning", "Developing"),
    (0.80, "learning", "Proficient"),
    (1.0, "mastered", "Proficient"),
    ("0.5", "learning", "Developing"),  # a stored number as text
    (1.4, "mastered", "Proficient"),  # a stored score past the range reads at its edge
])
def test_a_concepts_mastery_reads_in_the_level_words_never_a_percent(mastery, tier, word):
    """The trail speaks the Tutor's levels (learning.bkt.band's cuts, the
    frontend's lib/levels.ts), never "42%"."""
    assert tutor_activity.mastery_word(mastery, tier) == word


def test_a_concept_whose_mastery_is_unknown_says_nothing_about_it():
    # a missing number is not "Not started": only the unexplored tier is
    assert tutor_activity.mastery_word(None, "learning") is None
    assert tutor_activity.concept_item("Heaps", None, None)["detail"] is None
    assert tutor_activity.mastery_word(0.0, "unexplored") == "Not started"
    assert tutor_activity.mastery_word(float("nan"), "learning") is None


def test_a_failed_call_reads_as_no_results_and_an_unknown_tool_has_no_row():
    assert tutor_activity.tool_finished("c3", "search_course_materials", None)["detail"] == "No results"
    assert tutor_activity.tool_started("c4", "final_result") is None
    assert tutor_activity.tool_finished("c4", "some_other_tool", []) is None


def test_the_passages_row_names_only_the_students_own_documents(monkeypatch):
    reads: list[tuple] = []

    def _table(name):
        handle = MagicMock()

        def _select(cols, filters=None, **_):
            reads.append((name, cols, filters))
            if name == "course_chunks":
                return [{"id": "k1", "doc_id": "mine"}, {"id": "k2", "doc_id": "mine"},
                        {"id": "k3", "doc_id": "classmate"}, {"id": "k4", "doc_id": None}]
            return [{"id": "mine", "file_name": "Lecture 3.pdf"}]
        handle.select = _select
        return handle

    monkeypatch.setattr(tutor_activity, "table", _table)
    row = tutor_activity.passages_row([{"id": k} for k in ("k1", "k2", "k3", "k4")], "u1")
    assert row["label"] == "Read your course files" and row["detail"] == "4 passages"
    assert row["items"] == [
        {"kind": "material", "id": "mine", "name": "Lecture 3.pdf", "detail": "2 passages"},
        {"kind": "source", "name": "Class material", "detail": "2 passages"},
    ]
    documents = [f for n, _c, f in reads if n == "documents"][0]
    assert documents["user_id"] == "eq.u1" and documents["deleted_at"] == "is.null"


def test_no_passages_reads_no_results_and_a_failed_read_names_none(monkeypatch):
    assert tutor_activity.passages_row([], "u1")["detail"] == "No results"
    monkeypatch.setattr(tutor_activity, "table", MagicMock(side_effect=RuntimeError("down")))
    row = tutor_activity.passages_row([{"id": "k1"}], "u1")
    assert row["items"] == [{"kind": "source", "name": "Class material", "detail": "1 passage"}]


def test_an_artifact_row_names_what_was_made_and_links_it():
    assert tutor_activity.artifact_started({"kind": "sheet", "label": "Cheat sheet"})["label"] == "Making a cheat sheet"
    made = tutor_activity.artifact_finished(
        {"status": "made", "kind": "flashcards", "label": "Flashcards", "id": "a1", "title": "Recursion"})
    assert made["label"] == "Made a flashcard deck"
    assert made["items"] == [{"kind": "artifact", "id": "a1", "artifact_kind": "flashcards", "name": "Recursion"}]
    failed = tutor_activity.artifact_finished({"status": "failed", "kind": "diagram"})
    assert failed["label"] == "Couldn't make a diagram" and failed["items"] == []
    assert tutor_activity.artifact_finished({"status": "ask", "choices": []}) is None


def test_reasoning_that_would_state_an_answer_keeps_only_its_duration():
    activity = TurnActivity(shown=lambda text: "42" not in text)
    activity.thought(3.6, "The answer is 42.")
    activity.thought(0.2, "Start from the base case.")
    rows = activity.rows()
    assert [(r["id"], r["label"], r["text"]) for r in rows] == [
        ("thinking-1", "Thought for 4s", ""),
        ("thinking-2", "Thought for 1s", "Start from the base case."),
    ]


def test_a_row_found_before_the_run_waits_to_be_sent_and_running_rows_are_not_kept():
    activity = TurnActivity()
    activity.add(tutor_activity.passages_row([], "u1"))
    events = activity.drain()
    assert [e.type for e in events] == ["tool"] and events[0].step == "activity"
    assert activity.drain() == []
    activity.call("c1", "search_course_materials")
    assert [r["id"] for r in activity.rows()] == ["passages"]  # running: not part of the trail


def test_the_json_path_builds_the_same_rows_from_the_runs_messages():
    activity = TurnActivity()
    activity.from_messages([
        ModelRequest(parts=[UserPromptPart(content="why?")]),
        ModelResponse(parts=[ThinkingPart(content="Look it up."),
                             ToolCallPart(tool_name="search_course_materials", args={"query": "x"}, tool_call_id="c1")]),
        ModelRequest(parts=[ToolReturnPart(tool_name="search_course_materials", content=_MATERIALS, tool_call_id="c1")]),
        ModelResponse(parts=[TextPart(content="{}")]),
    ])
    rows = activity.rows()
    assert [(r["kind"], r["label"], r.get("detail")) for r in rows] == [
        ("thinking", "Thought", None), ("files", "Searched your course files", "2 files"),
    ]


# ── the stream ─────────────────────────────────────────────────────────────


def _thinking_tool_model():
    calls = {"n": 0}

    async def _stream(messages, info):
        calls["n"] += 1
        if calls["n"] == 1:
            yield {0: DeltaThinkingPart(content="Their files first.")}
            yield {1: DeltaToolCall(name="search_course_materials", json_args='{"query": "recursion"}',
                                    tool_call_id="c1")}
        else:
            yield "A base case stops it."

    def _json(messages, info):  # never used: the run streams
        raise AssertionError

    return FunctionModel(_json, stream_function=_stream)


def test_a_streamed_run_sends_its_reasoning_and_each_tool_call_as_rows():
    async def search_course_materials(query: str) -> list[CourseMaterial]:
        return _MATERIALS

    agent = Agent(_thinking_tool_model(), tools=[Tool(search_course_materials, name="search_course_materials")])
    activity = TurnActivity()
    deps = SimpleNamespace(graph_updates=[], mastery_changes=[])

    async def run() -> list:
        return [
            ev async for ev in stream_structured_turn(
                agent=agent, user_message="Why recursion?", run_kwargs={}, deps=deps,
                on_complete=lambda reply, merged, mastery: {"activity": activity.rows()},
                render_final=str, render_partial=str, activity=activity,
            )
        ]

    events = asyncio.run(run())
    rows = [(e.data["id"], e.data["status"], e.data["label"]) for e in events if e.type == "tool"]
    assert rows == [
        ("thinking-1", "running", "Thinking…"),
        ("thinking-1", "done", "Thought for 1s"),
        ("tool-c1", "running", "Searching your course files"),
        ("tool-c1", "done", "Searched your course files"),
    ]
    first_token = next(i for i, e in enumerate(events) if e.type == "token")
    assert all(i < first_token for i, e in enumerate(events) if e.type == "tool")  # the rows come first
    done = events[-1]
    assert done.type == "done" and done.data["reply"] == "A base case stops it."
    assert [r["kind"] for r in done.data["activity"]] == ["thinking", "files"]
    assert done.data["activity"][0]["text"] == "Their files first."


# ── the loop turn: sent, answered and persisted ────────────────────────────


def _stream_with_a_tool_call(reply="Key idea: the base case. What input stops it?"):
    async def fake(**kwargs):
        activity = kwargs["activity"]
        for ev in (activity.call("c1", "search_course_materials"),
                   activity.result("c1", "search_course_materials", _MATERIALS)):
            yield ev
        async for ev in _routes._fake_stream(reply)(**kwargs):
            yield ev

    return fake


def test_a_streamed_loop_turn_sends_the_rows_and_saves_the_trail_with_its_reply(gate_on, seams):
    seams.store["doc"] = {"phase": "teach"}
    with patch_loop("stream_structured_turn", _stream_with_a_tool_call()):
        r = _routes.client.post("/api/learn/loop/chat/stream",
                                json={"session_id": "s1", "user_id": "u1", "message": "why?"})
    assert r.status_code == 200, r.text
    events = _routes._sse_events(r.text)
    assert [e["data"]["status"] for e in events if e["type"] == "tool"] == ["running", "done"]
    trail = events[-1]["data"]["activity"]
    assert [row["label"] for row in trail] == ["Searched your course files"]
    reply_saves = [c for c in seams.save_msg.call_args_list if c.args[1] == "assistant"]
    assert reply_saves[-1].kwargs["activity"] == trail


def test_a_json_loop_turn_answers_and_saves_the_trail_of_its_run(gate_on, seams):
    seams.store["doc"] = {"phase": "teach"}
    agent, _seen = _routes._json_agent("It stops the recursion.")
    turn = _routes._turn_result("It stops the recursion.")
    run_messages = [
        ModelResponse(parts=[ToolCallPart(tool_name="read_graph_neighborhood", args={"concepts": ["x"]},
                                          tool_call_id="g1")]),
        ModelRequest(parts=[ToolReturnPart(tool_name="read_graph_neighborhood",
                                           content=GraphNeighborhood(concepts=[], edges=[]), tool_call_id="g1")]),
    ]

    async def _run(msg, **kw):
        return FakeRunResult(turn.output, run_messages)

    agent.run = _run
    with patch_loop("loop_tutor_agent", agent):
        r = _routes.client.post("/api/learn/loop/chat", json={"session_id": "s1", "user_id": "u1", "message": "why?"})
    assert r.status_code == 200, r.text
    assert [row["label"] for row in r.json()["activity"]] == ["Looked up related concepts"]
    reply_saves = [c for c in seams.save_msg.call_args_list if c.args[1] == "assistant"]
    assert reply_saves[-1].kwargs["activity"] == r.json()["activity"]


def test_a_turn_that_did_nothing_saves_and_answers_no_trail(gate_on, seams):
    seams.store["doc"] = {"phase": "teach"}
    with patch_loop("stream_structured_turn", _routes._fake_stream()):
        r = _routes.client.post("/api/learn/loop/chat/stream",
                                json={"session_id": "s1", "user_id": "u1", "message": "why?"})
    assert "activity" not in _routes._sse_events(r.text)[-1]["data"]
    reply_saves = [c for c in seams.save_msg.call_args_list if c.args[1] == "assistant"]
    assert reply_saves[-1].kwargs["activity"] is None


# ── persistence: 🔒, bound to its own message ───────────────────────────────

_TRAIL = [tutor_activity.tool_finished("c1", "search_course_materials", _MATERIALS)]


def test_the_trail_is_sealed_with_the_row_and_opens_only_there():
    row = _message_row("s1", "assistant", "reply", None, "m1", _TRAIL)
    sealed = row["activity_json"]
    assert encryption.is_v2(sealed) and "Lecture 3.pdf" not in sealed
    assert message_activity(row) == {"activity": json.loads(json.dumps(_TRAIL))}
    assert message_activity({**row, "id": "m2"}) == {}  # moved to another message: unreadable
    assert message_activity({"id": "m3", "activity_json": None}) == {}


def test_a_row_with_no_trail_writes_no_column():
    assert "activity_json" not in _message_row("s1", "assistant", "reply", None, "m1")
    assert "activity_json" not in _message_row("s1", "assistant", "reply", None, "m1", [])


def test_the_column_is_registered_bound_to_the_message_id():
    spec = encryption.column_spec("messages", "activity_json")
    assert spec.kind == encryption.JSON and spec.key == ("id",)


# ── what the turn read before the model ran ────────────────────────────────


def test_context_rows_follow_the_prompt_and_say_only_what_ran(monkeypatch):
    monkeypatch.setattr(tutor_activity, "table", MagicMock(return_value=MagicMock(select=MagicMock(return_value=[]))))
    assembly = {
        "course": True,
        "passages": [{"id": "k1"}],
        "concepts": [{"concept_name": "Recursion", "mastery": 0.8, "mastery_tier": "mastered"}],
    }
    rows = tutor_activity.context_rows(assembly, "u1", plan="Recursion", mistake=True)
    assert [(r["id"], r["label"], r["detail"]) for r in rows] == [
        ("plan", "Checked today's plan", "Recursion"),
        ("mistake", "Remembered a past mix-up", None),
        ("course", "Read the course description", None),
        ("passages", "Read your course files", "1 passage"),
        ("mastery", "Checked what you've mastered", "1 concept"),
    ]
    assert rows[-1]["items"] == [{"kind": "concept", "name": "Recursion", "detail": "Proficient"}]
    # nothing read, nothing said
    assert tutor_activity.context_rows({}, "u1", plan=None, mistake=False) == []


def test_a_failed_retrieval_is_its_own_row():
    rows = tutor_activity.context_rows({"retrieval": "failed", "passages": []}, "u1", plan=None, mistake=False)
    assert [(r["label"], r["detail"], r["items"]) for r in rows] == [("Couldn't reach your course files", None, [])]


def test_the_graph_block_reports_the_concepts_it_kept():
    from services.graph_context import graph_context_from_rows

    seen: list = []
    nodes = [{"id": "n1", "concept_name": "Recursion", "mastery_score": 0.5, "mastery_tier": "learning"},
             {"id": "n2", "concept_name": "Stacks", "mastery_score": 0.1, "mastery_tier": "learning"}]
    assert graph_context_from_rows(nodes, [], "recursion?", kept=seen)
    assert [c["concept_name"] for c in seen] == ["Recursion", "Stacks"]


def test_the_answer_row_and_the_chooser_rows():
    assert tutor_activity.answer_row()["label"] == "Checked your answer"
    assert tutor_activity.artifact_deciding()["status"] == "running"
    assert tutor_activity.artifact_decided(asked=False)["label"] == "Decided to just answer"
    assert tutor_activity.artifact_decided(asked=True)["label"] == "Asked which one to make"


def test_a_chat_turn_that_might_ask_but_does_not_says_it_just_answered(gate_on, seams):
    seams.store["doc"] = {"phase": "teach"}
    with patch_loop("stream_structured_turn", _routes._fake_stream("Sure.")), \
            patch_loop("decide_artifact", MagicMock(return_value=None)):
        r = _routes.client.post("/api/learn/loop/chat/stream",
                                json={"session_id": "s1", "user_id": "u1", "message": "make sense of recursion"})
    rows = [(e["data"]["status"], e["data"]["label"]) for e in _routes._sse_events(r.text) if e["type"] == "tool"]
    assert rows[:2] == [("running", "Deciding what to make"), ("done", "Decided to just answer")]


def test_a_message_that_cannot_ask_runs_no_chooser_and_has_no_row(gate_on, seams):
    seams.store["doc"] = {"phase": "teach"}
    decide = MagicMock(return_value=None)
    with patch_loop("stream_structured_turn", _routes._fake_stream("Sure.")), patch_loop("decide_artifact", decide):
        r = _routes.client.post("/api/learn/loop/chat/stream",
                                json={"session_id": "s1", "user_id": "u1", "message": "why does it stop?"})
    assert not [e for e in _routes._sse_events(r.text) if e["type"] == "tool"]


# ── live reasoning ─────────────────────────────────────────────────────────


def test_the_running_thought_shows_its_latest_line_unless_it_states_the_answer():
    activity = TurnActivity(shown=lambda text: "42" not in text)
    ev = activity.thinking("They want the base case.\nStart from n == 0.")
    assert ev.data["status"] == "running" and ev.data["label"] == "Thinking…"
    assert ev.data["latest"] == "Start from n == 0."
    assert activity.thinking("Start from n == 0.\nThe answer is 42.").data["latest"] == ""
    assert activity.rows() == []  # a running row is never kept
    done = activity.thought(2.0, "The answer is 42.")
    assert done.data["id"] == "thinking-1" and done.data["text"] == "" and done.data["label"] == "Thought for 2s"
    assert "latest" not in done.data


def test_a_long_latest_line_is_cut_to_one_short_line():
    line = tutor_activity.latest_line("x " * 200)
    assert len(line) == tutor_activity.MAX_LATEST_CHARS and line.endswith("…")


def test_the_stream_sends_the_reasoning_as_it_grows():
    async def _stream(messages, info):
        yield {0: DeltaThinkingPart(content="First, the base case.")}
        yield {0: DeltaThinkingPart(content="\nThen the step.")}
        yield "A base case stops it."

    agent = Agent(FunctionModel(lambda m, i: None, stream_function=_stream))
    activity = TurnActivity()

    async def run() -> list:
        return [ev async for ev in stream_structured_turn(
            agent=agent, user_message="Why?", run_kwargs={}, deps=SimpleNamespace(graph_updates=[], mastery_changes=[]),
            on_complete=lambda reply, merged, mastery: {}, render_final=str, render_partial=str, activity=activity,
        )]

    rows = [e.data for e in asyncio.run(run()) if e.type == "tool"]
    assert rows[0]["status"] == "running" and rows[0]["latest"] == "First, the base case."
    assert rows[-1]["status"] == "done" and rows[-1]["text"] == "First, the base case.\nThen the step."


def test_the_haiku_tutor_slots_ask_for_readable_thinking_and_the_deep_one_does_not():
    from agents._providers import _anthropic_settings_for

    for slot in ("loop_tutor_lite", "loop_tutor"):
        assert _anthropic_settings_for(slot)["anthropic_thinking"] == {"type": "adaptive", "display": "summarized"}
    assert "anthropic_thinking" not in _anthropic_settings_for("loop_tutor_deep")
