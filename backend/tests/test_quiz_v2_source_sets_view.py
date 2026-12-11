"""The set as the screen holds it (spec §6.8): flat, with concepts named.

`create_source_set` once answered with `questions` as a COUNT and the reads
answered `{set, questions}`, so the screen never held the shape its own type
declares. These pin the one shape every source-set read now answers in.
"""
from __future__ import annotations

import asyncio

from services.quiz_v2 import sources, store, wire

SET_ROW = {"id": "s1", "user_id": "u", "course_id": "c1", "kind": "exam",
           "document_ids": ["d1"], "status": "ready", "created_at": "2026-11-24"}
ROWS = [
    {"id": "b1", "set_id": "s1", "position": 0, "type": "mc",
     "concept_node_id": "n1", "points": 4, "skill": "identify", "stem_summary": "a",
     "include": True},
    {"id": "b2", "set_id": "s1", "position": 1, "type": "calc",
     "concept_node_id": None, "points": None, "skill": "solve", "stem_summary": "b",
     "include": False},
]


def test_the_view_is_flat_and_names_each_concept(monkeypatch):
    monkeypatch.setattr(sources, "read_set",
                        lambda set_id, user_id: {"set": SET_ROW, "questions": ROWS})
    monkeypatch.setattr(wire, "_named_concepts",
                        lambda user_id, ids: [{"concept_id": "n1", "name": "Meiosis"}])
    monkeypatch.setattr(store, "source_set_context",
                        lambda user_id, sets, with_practice=True:
                        {"s1": {"titles": ["Midterm 1"], "practice": []}})
    view = asyncio.run(wire.get_source_set("s1", user_id="u"))
    assert (view["id"], view["kind"], view["status"]) == ("s1", "exam", "ready")
    assert view["titles"] == ["Midterm 1"]
    first, second = view["questions"]
    assert first["concept"] == "Meiosis" and first["set_id"] == "s1"
    assert second["concept"] is None and second["include"] is False


def test_a_graph_that_cannot_be_read_still_opens_the_set(monkeypatch):
    monkeypatch.setattr(sources, "read_set",
                        lambda set_id, user_id: {"set": SET_ROW, "questions": ROWS})

    def boom(*a):
        raise RuntimeError("graph down")

    monkeypatch.setattr(wire, "_named_concepts", boom)
    monkeypatch.setattr(store, "source_set_context",
                        lambda *a, **k: {"s1": {"titles": [], "practice": []}})
    view = asyncio.run(wire.get_source_set("s1", user_id="u"))
    assert [q["concept"] for q in view["questions"]] == [None, None]


def test_a_concept_name_becomes_a_node_on_the_students_graph(monkeypatch):
    import services.graph_service as graph

    monkeypatch.setattr(graph, "get_graph", lambda user_id: {"nodes": [
        {"id": "n1", "concept_name": "Meiosis"}]})
    out = wire._with_concept_ids("u", [
        {"concept": " meiosis "}, {"concept": "Osmosis"}, {"concept": None}])
    assert [q["concept_node_id"] for q in out] == ["n1", None, None]


def test_an_unreadable_graph_leaves_the_questions_as_they_were(monkeypatch):
    import services.graph_service as graph

    def boom(user_id):
        raise RuntimeError("down")

    monkeypatch.setattr(graph, "get_graph", boom)
    questions = [{"concept": "Meiosis"}]
    assert wire._with_concept_ids("u", questions) == questions
