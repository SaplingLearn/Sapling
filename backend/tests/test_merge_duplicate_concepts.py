"""scripts/merge_duplicate_concepts.py: plans near-duplicate merges per course,
writes nothing without --apply, and moves every reference to the survivor."""
from __future__ import annotations

from scripts import merge_duplicate_concepts as script
from services import graph_service
from services.encryption import bind, decrypt_json, encrypt_json
from tests.db_fakes import match_filters


class _Mem:
    """An in-memory PostgREST table: select/update/delete over match_filters."""

    def __init__(self, rows=None):
        self.rows = [dict(r) for r in rows or []]
        self.writes = 0

    def select(self, _cols="*", filters=None, order=None, limit=None):
        out = [dict(r) for r in self.rows if match_filters(r, filters)]
        return out[:limit] if limit else out

    def update(self, data, filters):
        self.writes += 1
        hit = [r for r in self.rows if match_filters(r, filters)]
        for r in hit:
            r.update(data)
        return hit

    def delete(self, filters):
        self.writes += 1
        gone = [r for r in self.rows if match_filters(r, filters)]
        self.rows = [r for r in self.rows if not match_filters(r, filters)]
        return gone


class _DB:
    def __init__(self, **tables):
        self.tables = {k: _Mem(v) for k, v in tables.items()}

    def __call__(self, name):
        return self.tables.setdefault(name, _Mem())

    def page_all(self, handle, _cols, filters=None, order=None):
        return handle.select("*", filters=filters)

    def writes(self):
        return sum(t.writes for t in self.tables.values())


def _node(i, name, *, studied=0, created="2026-01-01", course="c1", user="u1", **extra):
    return {"id": i, "user_id": user, "course_id": course, "concept_name": name,
            "times_studied": studied, "mastery_score": 0.0, "created_at": created, **extra}


def _db():
    sealed = encrypt_json({"seen": 3}, bind=bind("quiz_context", "context_json",
                                                 {"user_id": "u1", "concept_node_id": "n2"}))
    return _DB(
        graph_nodes=[
            _node("n1", "Binary Search Tree", studied=4),
            _node("n2", "Binary Search Trees", created="2025-12-01"),
            _node("n3", "Hash Tables"),
            _node("n4", "Data"),
            _node("n5", "Data Structures"),
            _node("root", "CS 112", mastery_tier="subject_root"),
        ],
        users=[{"id": "u1"}],
        courses=[{"id": "c1", "course_code": "CS 112", "course_name": "Data Structures"}],
        node_mastery_events=[{"id": "e2", "node_id": "n1"}],
        graph_edges=[
            {"id": "g1", "user_id": "u1", "source_node_id": "n2", "target_node_id": "n3", "relationship_type": "related"},
            {"id": "g2", "user_id": "u1", "source_node_id": "n1", "target_node_id": "n3", "relationship_type": "related"},
            {"id": "g3", "user_id": "u1", "source_node_id": "n1", "target_node_id": "n2", "relationship_type": "prerequisite"},
            {"id": "g4", "user_id": "u1", "source_node_id": "n5", "target_node_id": "n2", "relationship_type": "prerequisite"},
        ],
        learner_state=[{"user_id": "u1", "node_id": "n1", "p_known": 0.8}],
        note_concepts=[{"note_id": "note1", "concept_node_id": "n2"}],
        quiz_context=[{"user_id": "u1", "concept_node_id": "n2", "context_json": sealed}],
        quiz_attempts=[{"id": "qa1", "user_id": "u1", "concept_node_id": "n2"}],
        plans=[{"id": "p1", "user_id": "u1", "course_id": "c1", "concept_ids": ["n2", "n1", "n3"],
                "prerequisite_ids": ["n2"], "readiness_start": {"n2": 0.2, "n3": 0.5}, "readiness_end": None}],
        plan_sessions=[{"plan_id": "p1", "idx": 1, "concept_ids": ["n2", "n3"]}],
        quiz_v2_sessions=[{"id": "s1", "user_id": "u1"}],
        quiz_v2_items=[{"id": "i1", "session_id": "s1", "concept_node_id": "n3", "secondary_concept_ids": ["n2", "n1"]}],
    )


def _run(db, monkeypatch, **kw):
    """script.run over the fake DB, the graph writer's edge re-point included."""
    monkeypatch.setattr(graph_service, "table", db)
    delete_node, deleted = _deleter(db)
    lines: list[str] = []
    args = {"user": None, "course": None, "apply": True, **kw}
    n = script.run(db, db.page_all, delete_node=delete_node, repoint_edges=graph_service.repoint_node_edges,
                   out=lines.append, **args)
    return n, deleted, lines


def _deleter(db):
    deleted = []

    def delete_node(user_id, node_id):
        deleted.append(node_id)
        db("graph_nodes").delete(filters={"id": f"eq.{node_id}", "user_id": f"eq.{user_id}"})
        return {"deleted": True}
    return delete_node, deleted


def test_plan_picks_the_most_studied_survivor_and_never_merges_one_word_into_longer():
    merges = script.plan_merges(_db().tables["graph_nodes"].rows)
    assert [(s["id"], [d["id"] for d in dups]) for s, dups in merges] == [("n1", ["n2"])]


def test_dry_run_prints_and_writes_nothing(monkeypatch):
    db = _db()
    n, deleted, lines = _run(db, monkeypatch, apply=False)
    assert n == 1 and deleted == [] and db.writes() == 0
    assert lines == ["u1 · CS 112 — Data Structures: 5 concepts -> 4, merges: Binary Search Tree <- Binary Search Trees"]


def test_apply_moves_every_reference_to_the_survivor(monkeypatch):
    db = _db()
    _, deleted, _ = _run(db, monkeypatch, user="u1", course="c1")
    t = db.tables
    assert deleted == ["n2"]
    assert {e["node_id"] for e in t["node_mastery_events"].rows} == {"n1"}
    # g1 re-pointed would repeat g2; g3 would be a self-loop; g4 moves
    assert sorted((e["source_node_id"], e["target_node_id"]) for e in t["graph_edges"].rows) == [("n1", "n3"), ("n5", "n1")]
    assert t["learner_state"].rows == [{"user_id": "u1", "node_id": "n1", "p_known": 0.8}]
    assert t["note_concepts"].rows == [{"note_id": "note1", "concept_node_id": "n1"}]
    assert t["quiz_attempts"].rows[0]["concept_node_id"] == "n1"
    plan = t["plans"].rows[0]
    assert plan["concept_ids"] == ["n1", "n3"] and plan["prerequisite_ids"] == ["n1"]
    assert plan["readiness_start"] == {"n3": 0.5, "n1": 0.2}
    assert t["plan_sessions"].rows[0]["concept_ids"] == ["n1", "n3"]
    assert t["quiz_v2_items"].rows[0]["secondary_concept_ids"] == ["n1"]


def test_a_sealed_row_is_resealed_for_its_new_node(monkeypatch):
    db = _db()
    _run(db, monkeypatch)
    row = db.tables["quiz_context"].rows[0]
    assert row["concept_node_id"] == "n1"
    assert decrypt_json(row["context_json"], bind=bind("quiz_context", "context_json", row)) == {"seen": 3}


def test_a_keyed_row_the_survivor_already_has_is_dropped(monkeypatch):
    db = _db()
    db.tables["quiz_context"].rows.append({"user_id": "u1", "concept_node_id": "n1", "context_json": "x"})
    _run(db, monkeypatch)
    assert db.tables["quiz_context"].rows == [{"user_id": "u1", "concept_node_id": "n1", "context_json": "x"}]


def test_a_duplicate_with_evidence_of_its_own_is_never_merged(monkeypatch):
    # Evidence reaches a concept only through the graph writer (inv_01): a
    # studied duplicate is listed, not merged, and nothing of it moves.
    for evidence in ({"node_mastery_events": {"id": "e1", "node_id": "n2"}},
                     {"learner_state": {"user_id": "u1", "node_id": "n2", "p_known": 0.2}}):
        db = _db()
        for name, row in evidence.items():
            db.tables[name].rows.append(row)
        n, deleted, lines = _run(db, monkeypatch)
        assert n == 0 and deleted == [] and db.writes() == 0
        assert lines == ["u1 · CS 112 — Data Structures: 5 concepts -> 5, merges: none; "
                         "kept (studied on its own): Binary Search Trees"]
