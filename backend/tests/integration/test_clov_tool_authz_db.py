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
# (`graph_context`); the server builds the block it reads. That block must
# stay inside the caller's own graph, and building it writes nothing.


@pytest.fixture
def graph_mode_on(monkeypatch):
    """`map_block` honours the `graph_mode` flag (off = the router's 404), so
    these tests turn it on: a refusal below must come from the ownership
    check, not from the flag."""
    monkeypatch.setenv("SAPLING_FLAG_GRAPH_MODE", "on")


@pytest.mark.parametrize("kind", ["route", "trace", "what_if", "concept", "lens", "lasso"])
def test_a_graph_context_naming_a_victims_node_is_refused(db_conn, graph_mode_on, kind):
    from fastapi import HTTPException

    from models import GraphContext
    from services.tutor import map_context

    victim_node = next(iter(_victim_graph(db_conn)))
    ctx = GraphContext(kind=kind, target_id=victim_node, node_ids=[victim_node])
    with pytest.raises(HTTPException) as refused:
        _run(map_context.map_block(USER_SECOND, ctx))
    assert refused.value.status_code == 404


@pytest.mark.parametrize("node_id", _HOSTILE_IDS)
def test_a_graph_context_with_a_postgrest_shaped_id_is_refused(db_conn, graph_mode_on, node_id):
    """The ids are compared in Python, never spliced into a filter, so no id
    shape can widen the read to the victim's rows."""
    from fastapi import HTTPException

    from models import GraphContext
    from services.tutor import map_context

    own_node = db_conn.execute(
        "SELECT id FROM graph_nodes WHERE user_id = %s LIMIT 1", (USER_SECOND,)
    ).fetchone()
    ids = [node_id, *([own_node["id"]] if own_node else [])]
    with pytest.raises(HTTPException) as refused:
        _run(map_context.map_block(USER_SECOND, GraphContext(kind="lasso", node_ids=ids)))
    assert refused.value.status_code == 404


def test_a_graph_context_of_the_callers_own_node_is_told_from_their_rows(db_conn, graph_mode_on):
    from models import GraphContext
    from services import graph_mode
    from services.graph_mode import pct
    from services.tutor import map_context

    before, events = _victim_graph(db_conn), _victim_events(db_conn)
    node_id = "rich-node-cs-pointers"
    name, _stored = before[node_id]
    # The block states the concept's mastery as the map draws it: on the
    # learner model's skill (services/graph_mode/skill.py), which is not the
    # stored graph_nodes.mastery_score once the concept has graded evidence.
    # So the expected percent comes from the student's own map read.
    shown = next(
        n for n in _run(graph_mode.get_map(USER_ACTIVE))["nodes"] if n.get("id") == node_id
    )
    ctx = GraphContext(kind="concept", target_id=node_id)
    block = _run(map_context.map_block(USER_ACTIVE, ctx))
    assert f"Concept: {name}" in block
    assert f"Mastery: {pct(shown['mastery_score'])}%" in block
    # Being told about the map writes nothing.
    assert _victim_graph(db_conn) == before
    assert _victim_events(db_conn) == events


def test_the_graph_mode_tutor_has_no_write_tool_and_no_identity_argument():
    """Clov is a just-ask chat on the loop tutor: the same two read tools as
    every tutor turn, and nothing that names whose data to read."""
    from agents.loop_tutor import loop_tutor_agent

    banned = {"user_id", "course_id", "session_id", "note_id", "offering_id", "document_id",
              "node_id", "node_ids", "target_id"}
    tools = loop_tutor_agent._function_toolset.tools  # noqa: SLF001
    assert set(tools) == {"search_course_materials", "read_graph_neighborhood"}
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


def test_parallel_tool_calls_hold_the_turn_cap(db_conn):
    """pydantic-ai runs one response's tool calls concurrently; the new-concept
    cap must hold for calls issued in parallel, not only one after another
    (P4I: a real Sonnet turn added 15 concepts against the cap of 10 this way).
    No tutor tool moves mastery (PKG-14b), so the concept cap is the one left."""
    from agents.tools.graph import (
        MAX_NEW_CONCEPTS_PER_TURN, GraphUpdateInput, apply_graph_update_tool,
    )

    ctx = _ctx(USER_ACTIVE)

    async def turn():
        await asyncio.gather(*[
            apply_graph_update_tool(ctx, GraphUpdateInput(concepts=[f"Par {j} {i}" for i in range(5)]))
            for j in range(3)
        ])

    _run(turn())
    added = db_conn.execute(
        "SELECT COUNT(*) AS n FROM graph_nodes WHERE user_id = %s AND concept_name ILIKE 'par %%'",
        (USER_ACTIVE,),
    ).fetchone()["n"]
    assert added == MAX_NEW_CONCEPTS_PER_TURN


def test_tool_schemas_expose_no_identity_argument():
    """No model-facing tool takes a user, course, session or note id."""
    from agents.loop_tutor import loop_tutor_agent
    from agents.note_chat import note_chat_agent
    from agents.quiz import quiz_agent

    banned = {"user_id", "course_id", "session_id", "note_id", "offering_id", "document_id"}
    for agent in (loop_tutor_agent, note_chat_agent, quiz_agent):
        for tool in agent._function_toolset.tools.values():  # noqa: SLF001
            schema = json.dumps(tool.function_schema.json_schema)
            assert not any(f'"{b}"' in schema for b in banned), (tool.name, schema)
