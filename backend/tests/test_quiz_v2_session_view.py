"""Naming a session's concepts (`GET /sessions/{id}`; spec §7, §9.1).

An item row carries a concept NODE ID and nothing else — §3.2 keeps text out
of those rows on purpose — so the preview screen would otherwise have to ask
a student to confirm a quiz about `rich-node-cs-recursion`. These names are
read from the graph beside the session rather than stored on it.

Two rules do the work here, and both are about not inventing things:

- a concept the student's graph no longer holds is DROPPED, not named from
  the session, because there is no mastery to report next to it;
- a graph read that fails costs the preview its focus list and nothing else.
  A quiz with no focus section still asks its questions, and 500-ing a
  built session over a decorative list would throw away work the student
  already waited for.
"""
from __future__ import annotations

import asyncio

import pytest

from services.quiz_v2 import wire


def run(coro):
    return asyncio.run(coro)


def items(*pairs):
    return [
        {"id": f"qi_{i}", "position": i, "type": "mc", "concept_node_id": node_id}
        for i, node_id in enumerate(pairs)
    ]


@pytest.fixture
def graph(monkeypatch):
    """A student with two concepts on their graph, at known mastery."""
    nodes = [
        {"id": "n1", "concept_name": "Recursion"},
        {"id": "n2", "concept_name": "Control Flow"},
    ]
    monkeypatch.setattr("services.graph_service.get_graph",
                        lambda user_id: {"nodes": nodes})
    monkeypatch.setattr("learning.learner_state.read_states",
                        lambda user_id, ids: {i: {"p_known": 0.4} for i in ids})
    monkeypatch.setattr("learning.shown_mastery.shown_mastery",
                        lambda state: 0.4 if state else 0.0)
    return nodes


@pytest.fixture
def rendered(monkeypatch):
    """`sessions.render` stubbed, so these tests are about the names only."""
    box: dict = {}

    def render(session_id, *, user_id):
        return {"session": {"id": session_id}, "items": box.get("items", []),
                "resume_position": None}

    monkeypatch.setattr(wire.session_service, "render", render)
    return box


# ── the names a preview needs ───────────────────────────────────────────────


def test_a_session_carries_its_concepts(graph, rendered):
    rendered["items"] = items("n1", "n2")
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert [c["name"] for c in view["concepts"]] == ["Recursion", "Control Flow"]


def test_each_concept_carries_the_number_the_graph_shows(graph, rendered):
    """Shown mastery (Q10), not `p_known`: the preview sits next to the
    knowledge map, and two different numbers for one concept is a bug a
    student notices before we do."""
    rendered["items"] = items("n1")
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert view["concepts"][0]["mastery"] == 0.4


def test_a_concept_is_named_once_however_many_items_ask_about_it(graph, rendered):
    rendered["items"] = items("n1", "n1", "n2", "n1")
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert [c["concept_id"] for c in view["concepts"]] == ["n1", "n2"]


def test_the_order_is_the_order_the_quiz_asks_in(graph, rendered):
    """Read out loud on the preview. A student who chose Control Flow first
    should see it first, not wherever the alphabet puts it."""
    rendered["items"] = items("n2", "n1")
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert [c["concept_id"] for c in view["concepts"]] == ["n2", "n1"]


def test_a_concept_the_graph_no_longer_holds_is_dropped(graph, rendered):
    """Not named from the session row: a deleted course's node has no
    mastery to report, and a row with an invented number beside it would be
    worse than no row."""
    rendered["items"] = items("n1", "gone")
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert [c["concept_id"] for c in view["concepts"]] == ["n1"]


def test_an_item_with_no_concept_adds_nothing(graph, rendered):
    rendered["items"] = [{"id": "qi_0", "position": 0, "type": "mc",
                          "concept_node_id": None}]
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert view["concepts"] == []


# ── the names never cost the session ────────────────────────────────────────


def test_the_items_and_resume_position_are_untouched(graph, rendered):
    """Additive: the payload the session screen already reads is the same
    payload, with one more key."""
    rendered["items"] = items("n1")
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert view["items"] == rendered["items"]
    assert view["resume_position"] is None
    assert view["session"]["id"] == "qs_1"


def test_a_failed_graph_read_costs_the_list_not_the_session(monkeypatch, rendered):
    """A quiz with no focus section still asks its questions. Failing the
    whole request would throw away a generation the student waited ten
    seconds for."""
    def explode(user_id):
        raise RuntimeError("graph down")

    monkeypatch.setattr("services.graph_service.get_graph", explode)
    rendered["items"] = items("n1")
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert view["concepts"] == []
    assert view["items"] == rendered["items"]


def test_no_graph_is_read_when_no_item_names_a_concept(monkeypatch, rendered):
    """The read is a graph fetch plus a state read. A session that cannot
    use them should not pay for them."""
    calls = []
    monkeypatch.setattr("services.graph_service.get_graph",
                        lambda user_id: calls.append(user_id) or {"nodes": []})
    rendered["items"] = []
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert view["concepts"] == []
    assert calls == []
