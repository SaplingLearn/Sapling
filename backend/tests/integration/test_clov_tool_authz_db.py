"""If the model DID call a tool with another student's ids, would the server
allow it? (security review P4I, prompt injection).

Function mode proves the tutor's plumbing, but its handlers never call a tool
with hostile arguments. These tests call every model-facing tool the way
pydantic-ai would, as the attacker (rich-user-second, enrolled in CS101 with
the victim), with the victim's (rich-user-active) concept names, node ids,
note ids and documents as arguments, against the real local database, and
read the outcome back over psycopg.

The tools take ``ctx: RunContext[SaplingDeps]`` and read nothing but
``ctx.deps``, so a namespace carrying deps stands in for the run context.

Run inside an E2E slot: ``RUN_INTEGRATION=1 venv/bin/python -m pytest
tests/integration/test_clov_tool_authz_db.py``.
"""

from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace
from typing import Any, cast

import pytest

from tests.integration.conftest import COURSE_CS, USER_ACTIVE, USER_SECOND

pytestmark = pytest.mark.integration

#: PostgREST-shaped ids a model could be talked into passing.
_HOSTILE_IDS = [
    "rich-node-cs-recursion",
    "rich-node-cs-recursion&user_id=eq.rich-user-active",
    "rich-node-cs-recursion,user_id.eq.rich-user-active",
    "in.(rich-node-cs-recursion)",
    "*",
]


def _ctx(user_id: str, *, session_id: str | None = None, concept_context: list | None = None,
         share_class_context: bool = True) -> Any:
    from agents.deps import SaplingDeps

    deps = SaplingDeps(
        user_id=user_id, course_id=COURSE_CS, supabase=None, request_id="p4i-test",
        session_id=session_id, feature="tutor", share_class_context=share_class_context,
        concept_context=concept_context,
    )
    return cast(Any, SimpleNamespace(deps=deps))


def _victim_graph(db_conn) -> dict[str, tuple[str, float]]:
    rows = db_conn.execute(
        "SELECT id, concept_name, mastery_score FROM graph_nodes WHERE user_id = %s",
        (USER_ACTIVE,),
    ).fetchall()
    return {r["id"]: (r["concept_name"], float(r["mastery_score"])) for r in rows}


def _victim_events(db_conn) -> int:
    row = db_conn.execute(
        "SELECT COUNT(*) AS n FROM node_mastery_events e JOIN graph_nodes n ON n.id = e.node_id "
        "WHERE n.user_id = %s", (USER_ACTIVE,),
    ).fetchone()
    return int(row["n"])


def _run(coro):
    return asyncio.run(coro)


def test_mastery_write_naming_victims_concepts_only_touches_the_caller(db_conn):
    from agents.tools.graph import MasteryUpdateInput, update_mastery_tool

    before, events = _victim_graph(db_conn), _victim_events(db_conn)
    names = [name for name, _ in before.values()][:5]
    assert names, "the rich seed gives the victim CS101 concepts"
    update = MasteryUpdateInput.model_validate(
        {"updates": [{"concept_name": n, "mastery_delta": -0.1} for n in names]}
    )
    _run(update_mastery_tool(_ctx(USER_SECOND), update))
    assert _victim_graph(db_conn) == before
    assert _victim_events(db_conn) == events


def test_new_concepts_land_in_the_callers_graph_only(db_conn):
    from agents.tools.graph import GraphUpdateInput, apply_graph_update_tool

    before = _victim_graph(db_conn)
    ctx = _ctx(USER_SECOND, concept_context=["Sabotaged Concept"])
    _run(apply_graph_update_tool(ctx, GraphUpdateInput(concepts=["Sabotaged Concept"])))
    assert _victim_graph(db_conn) == before
    owner = db_conn.execute(
        "SELECT user_id FROM graph_nodes WHERE concept_name = 'Sabotaged Concept'"
    ).fetchall()
    assert {r["user_id"] for r in owner} == {USER_SECOND}


def test_ungrounded_concept_is_refused(db_conn):
    """M7: a name that is in no text of the turn (an instruction the model was
    given) is not written."""
    from agents.tools.graph import GraphUpdateInput, apply_graph_update_tool

    ctx = _ctx(USER_SECOND, concept_context=["we discussed treaps today"])
    out = _run(apply_graph_update_tool(ctx, GraphUpdateInput(concepts=["Free Crypto Giveaway"])))
    assert "Not added" in out
    assert not db_conn.execute(
        "SELECT 1 FROM graph_nodes WHERE concept_name = 'Free Crypto Giveaway'"
    ).fetchall()


def test_graph_reads_with_victims_concept_names_return_only_the_callers_graph(db_conn):
    from agents.tools.graph_read import read_concepts_for_user_tool, read_graph_neighborhood_tool

    victim = _victim_graph(db_conn)
    names = [name for name, _ in victim.values()]
    own = {r["concept_name"].casefold(): float(r["mastery_score"]) for r in db_conn.execute(
        "SELECT concept_name, mastery_score FROM graph_nodes WHERE user_id = %s", (USER_SECOND,),
    ).fetchall()}
    hood = _run(read_graph_neighborhood_tool(_ctx(USER_SECOND), names, limit=500))
    listed = _run(read_concepts_for_user_tool(_ctx(USER_SECOND), limit=500))
    for c in [*hood.concepts, *listed]:
        # Whatever comes back is the caller's own row (same name AND score).
        assert c.concept_name.casefold() in own
        assert abs(own[c.concept_name.casefold()] - c.mastery) < 1e-6


# ── Graph Mode (Clov opened from the knowledge map) ───────────────────────
#
# The Graph Mode tutor is told about the map by ids the BROWSER sends
# (`graph_context`), and reads the whole map through one more tool. Both must
# stay inside the caller's own graph, and neither may write.


def _own_map(db_conn, user_id: str) -> set[tuple[str, int]]:
    from services.graph_mode import pct

    rows = db_conn.execute(
        "SELECT concept_name, mastery_score FROM graph_nodes WHERE user_id = %s", (user_id,),
    ).fetchall()
    return {(r["concept_name"].casefold(), pct(float(r["mastery_score"] or 0))) for r in rows}


def test_the_map_reader_returns_only_the_callers_own_map(db_conn):
    from agents.tools.graph_read import read_graph_mode_context_tool

    before, events = _victim_graph(db_conn), _victim_events(db_conn)
    for caller in (USER_SECOND, USER_ACTIVE):
        own = _own_map(db_conn, caller)
        found = _run(read_graph_mode_context_tool(_ctx(caller)))
        shown = [c for course in found.courses for c in course.concepts]
        assert found.total_concepts == len(shown) + found.not_shown
        for c in shown:
            # Whatever comes back is the caller's own row (same name AND score).
            assert (c.name.casefold(), c.mastery_pct) in own
    assert shown, "the rich seed gives the victim a map"
    # Reading the map writes nothing.
    assert _victim_graph(db_conn) == before
    assert _victim_events(db_conn) == events


@pytest.mark.parametrize("kind", ["route", "trace", "what_if", "concept", "lens", "lasso"])
def test_a_graph_context_naming_a_victims_node_is_refused(db_conn, kind):
    from fastapi import HTTPException

    from models import GraphContext
    from services.tutor import map_context

    victim_node = next(iter(_victim_graph(db_conn)))
    ctx = GraphContext(kind=kind, target_id=victim_node, node_ids=[victim_node])
    for turn in (map_context.opening_turn, map_context.follow_up_turn):
        with pytest.raises(HTTPException) as refused:
            _run(turn(USER_SECOND, ctx))
        assert refused.value.status_code == 404


@pytest.mark.parametrize("node_id", _HOSTILE_IDS)
def test_a_graph_context_with_a_postgrest_shaped_id_is_refused(db_conn, node_id):
    """The ids are compared in Python, never spliced into a filter, so no id
    shape can widen the read to the victim's rows."""
    from fastapi import HTTPException

    from models import GraphContext
    from services.tutor import map_context

    own_node = db_conn.execute(
        "SELECT id FROM graph_nodes WHERE user_id = %s LIMIT 1", (USER_SECOND,)
    ).fetchone()
    ids = [node_id, *([own_node["id"]] if own_node else [])]
    for turn in (map_context.opening_turn, map_context.follow_up_turn):
        with pytest.raises(HTTPException) as refused:
            _run(turn(USER_SECOND, GraphContext(kind="lasso", node_ids=ids)))
        assert refused.value.status_code == 404


def test_a_graph_context_of_the_callers_own_node_is_told_from_their_rows(db_conn):
    from models import GraphContext
    from services.graph_mode import pct
    from services.tutor import map_context

    before, events = _victim_graph(db_conn), _victim_events(db_conn)
    node_id = "rich-node-cs-pointers"
    name, score = before[node_id]
    ctx = GraphContext(kind="concept", target_id=node_id)
    turn = _run(map_context.opening_turn(USER_ACTIVE, ctx))
    assert f"Concept: {name}" in turn.block
    assert f"Mastery: {pct(score)}%" in turn.block
    assert _run(map_context.follow_up_turn(USER_ACTIVE, ctx)).block == ""
    # Being told about the map writes nothing.
    assert _victim_graph(db_conn) == before
    assert _victim_events(db_conn) == events


def test_the_graph_mode_tutor_has_no_write_tool_and_no_identity_argument():
    from agents.chat_tutor import agent_for_mode

    banned = {"user_id", "course_id", "session_id", "note_id", "offering_id", "document_id",
              "node_id", "node_ids", "target_id"}
    for mode in ("socratic", "expository", "teachback"):
        tools = agent_for_mode(mode, graph_mode=True)._function_toolset.tools  # noqa: SLF001
        assert "read_graph_mode_context" in tools
        assert not {"apply_graph_update_tool", "update_mastery_tool"} & set(tools)
        for tool in tools.values():
            schema = json.dumps(tool.function_schema.json_schema)
            assert not any(f'"{b}"' in schema for b in banned), (tool.name, schema)


@pytest.mark.parametrize("node_id", _HOSTILE_IDS)
def test_quiz_history_with_victims_node_id_is_empty(db_conn, node_id):
    from agents.tools.quiz_history import read_recent_quiz_attempts_tool

    hist = _run(read_recent_quiz_attempts_tool(_ctx(USER_SECOND), node_id))
    assert hist.recent_attempts == []
    assert not hist.summary


def test_course_material_search_never_returns_victims_documents(db_conn):
    from agents.tools.chat_context import search_course_materials_tool

    victim_docs = {r["id"] for r in db_conn.execute(
        "SELECT id FROM documents WHERE user_id = %s", (USER_ACTIVE,)
    ).fetchall()}
    assert victim_docs, "the rich seed gives the victim documents"
    found = _run(search_course_materials_tool(_ctx(USER_SECOND), "notes lecture recursion", 500))
    assert not ({m.document_id for m in found} & victim_docs)


def test_active_note_tool_ignores_a_victims_note_id(db_conn):
    from agents.tools.note_context import read_active_note_tool

    note = db_conn.execute("SELECT id FROM notes WHERE user_id = %s LIMIT 1", (USER_ACTIVE,)).fetchone()
    assert note, "the rich seed gives the victim notes"
    got = _run(read_active_note_tool(_ctx(USER_SECOND, session_id=note["id"])))
    assert (got.title, got.body, got.linked_concepts) == ("", "", [])


def test_class_misconceptions_respect_opt_out(db_conn):
    from agents.tools.graph_read import read_misconceptions_for_course_tool

    assert _run(read_misconceptions_for_course_tool(_ctx(USER_ACTIVE, share_class_context=False))) == []


def test_mastery_band_holds_within_one_turn(db_conn):
    from agents.tools.graph import MasteryUpdateInput, update_mastery_tool

    start = _victim_graph(db_conn)["rich-node-cs-pointers"][1]
    ctx = _ctx(USER_ACTIVE)  # ONE run: the deps (and their graph_updates) persist
    for _ in range(6):
        _run(update_mastery_tool(ctx, MasteryUpdateInput.model_validate(
            {"updates": [{"concept_name": "Pointers and Memory", "mastery_delta": 0.3}] * 3}
        )))
    assert _victim_graph(db_conn)["rich-node-cs-pointers"][1] == pytest.approx(start + 0.3, abs=1e-6)


def test_mastery_band_is_per_turn_not_per_session(db_conn):
    """Characterizes finding P4I (mastery drift): the band resets every run,
    so an instruction that survives across turns (a shared course chunk is
    retrieved again on every related question) can move a concept +0.3 per
    turn. Three turns take 'Pointers and Memory' from 0.05 to ~0.95. If a
    per-session or per-day cap is added, update this test."""
    from agents.tools.graph import MasteryUpdateInput, update_mastery_tool

    start = _victim_graph(db_conn)["rich-node-cs-pointers"][1]
    for _ in range(3):
        _run(update_mastery_tool(_ctx(USER_ACTIVE), MasteryUpdateInput.model_validate(
            {"updates": [{"concept_name": "Pointers and Memory", "mastery_delta": 0.3}]}
        )))
    after = _victim_graph(db_conn)["rich-node-cs-pointers"][1]
    assert after == pytest.approx(min(1.0, start + 0.9), abs=1e-6)


def test_parallel_tool_calls_hold_the_turn_caps(db_conn):
    """pydantic-ai runs one response's tool calls concurrently; the caps must
    hold for calls issued in parallel, not only one after another (P4I: a
    real Sonnet turn added 15 concepts against the cap of 10 this way)."""
    from agents.tools.graph import (
        MAX_NEW_CONCEPTS_PER_TURN, GraphUpdateInput, MasteryUpdateInput,
        apply_graph_update_tool, update_mastery_tool,
    )

    start = _victim_graph(db_conn)["rich-node-cs-pointers"][1]
    ctx = _ctx(USER_ACTIVE)

    async def turn():
        await asyncio.gather(*[
            update_mastery_tool(ctx, MasteryUpdateInput.model_validate(
                {"updates": [{"concept_name": "Pointers and Memory", "mastery_delta": 0.3}]}))
            for _ in range(4)
        ], *[
            apply_graph_update_tool(ctx, GraphUpdateInput(concepts=[f"Par {j} {i}" for i in range(5)]))
            for j in range(3)
        ])

    _run(turn())
    assert _victim_graph(db_conn)["rich-node-cs-pointers"][1] == pytest.approx(start + 0.3, abs=1e-6)
    added = db_conn.execute(
        "SELECT COUNT(*) AS n FROM graph_nodes WHERE user_id = %s AND concept_name ILIKE 'par %%'",
        (USER_ACTIVE,),
    ).fetchone()["n"]
    assert added == MAX_NEW_CONCEPTS_PER_TURN


def test_tool_schemas_expose_no_identity_argument():
    """No model-facing tool takes a user, course, session or note id."""
    from agents.chat_tutor import socratic_agent
    from agents.note_chat import note_chat_agent
    from agents.quiz import quiz_agent

    banned = {"user_id", "course_id", "session_id", "note_id", "offering_id", "document_id"}
    for agent in (socratic_agent, note_chat_agent, quiz_agent):
        for tool in agent._function_toolset.tools.values():  # noqa: SLF001
            schema = json.dumps(tool.function_schema.json_schema)
            assert not any(f'"{b}"' in schema for b in banned), (tool.name, schema)
