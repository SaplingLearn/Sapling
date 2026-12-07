"""Mastery is decided by the server (schema audit 2026-12, L6).

`graph_nodes.mastery_score` / `mastery_tier` / `times_studied` /
`last_studied_at` and the `node_mastery_events` journal feed class aggregates
classmates read, so a student's database token must not be able to write
them. `20261203*_schema_hardening_permission_narrowings.sql` refuses those
writes under the token; this file pins the code side:

* the mastery move (`apply_mastery_delta`) and its journal row run as the
  service role;
* creating a concept stays the student's own write, and no longer carries a
  mastery value at all (the columns' defaults are the starting state);
* a non-zero starting mastery is a separate, service-role write on the row
  that was just created.
"""
from __future__ import annotations

from unittest.mock import MagicMock

import pytest

from db import scope as db_scope
from services import graph_service

USER = "user_a"
COURSE = "course-1"
SERVER_COLUMNS = {"mastery_score", "mastery_tier", "times_studied", "last_studied_at"}


class _Recorder:
    """One fake for `table(...)` and `rpc(...)` that records every call with
    whether the service scope was active when it was made."""

    def __init__(self, nodes: list[dict] | None = None, upsert_returns_id: str | None = None):
        self.calls: list[dict] = []
        self.nodes = nodes or []
        self.upsert_returns_id = upsert_returns_id

    def _note(self, **call):
        call["service"] = db_scope.in_service_scope()
        self.calls.append(call)

    def table(self, name: str):
        handle = MagicMock()

        def select(*args, **kwargs):
            self._note(op="select", table=name)
            return list(self.nodes) if name == "graph_nodes" else []

        def upsert(row, **kwargs):
            self._note(op="upsert", table=name, row=row, kwargs=kwargs)
            if name == "graph_nodes":
                return [{"id": self.upsert_returns_id or row["id"]}]
            return [row]

        def update(fields, **kwargs):
            self._note(op="update", table=name, fields=fields, filters=kwargs.get("filters"))
            return [fields]

        def insert(row, **kwargs):
            self._note(op="insert", table=name, row=row)
            return [row]

        handle.select.side_effect = select
        handle.upsert.side_effect = upsert
        handle.update.side_effect = update
        handle.insert.side_effect = insert
        return handle

    def rpc(self, name: str, params: dict):
        self._note(op="rpc", table=name, params=params)
        return [{"before_score": 0.2, "after_score": 0.5, "new_tier": "learning"}]

    def of(self, op: str, table: str) -> list[dict]:
        return [c for c in self.calls if c["op"] == op and c["table"] == table]


@pytest.fixture
def quiet(monkeypatch):
    """The side effects apply_graph_update fires after the writes."""
    monkeypatch.setattr(graph_service, "touch_streak_safe", lambda _uid: None)
    monkeypatch.setattr(graph_service, "_dispatch_graph_achievements", lambda _uid: None)
    monkeypatch.setattr(graph_service, "_refresh_touched_course_contexts", lambda *_a: None)


def _install(monkeypatch, rec: _Recorder) -> _Recorder:
    monkeypatch.setattr(graph_service, "table", rec.table)
    monkeypatch.setattr(graph_service, "rpc", rec.rpc)
    return rec


def test_the_mastery_move_and_its_journal_row_run_as_the_service_role(monkeypatch, quiet):
    rec = _install(monkeypatch, _Recorder(nodes=[{
        "id": "n1", "concept_name": "Limits", "mastery_score": 0.2,
        "times_studied": 1, "course_id": COURSE,
    }]))
    changes = graph_service.apply_graph_update(
        USER,
        {"updated_nodes": [{"concept_name": "Limits", "mastery_delta": 0.3, "reason": "quiz"}]},
        course_id=COURSE,
    )
    assert changes == [{"concept": "Limits", "before": 0.2, "after": 0.5}]

    (move,) = rec.of("rpc", "apply_mastery_delta")
    assert move["service"] is True
    assert move["params"]["p_user_id"] == USER and move["params"]["p_node_id"] == "n1"

    (journal,) = rec.of("insert", "node_mastery_events")
    assert journal["service"] is True
    assert journal["row"]["node_id"] == "n1"

    # The student's own reads stay the student's: no service role for them.
    assert all(c["service"] is False for c in rec.of("select", "graph_nodes"))
    assert not db_scope.in_service_scope()


def test_a_new_concept_is_the_students_own_write_and_carries_no_mastery(monkeypatch, quiet):
    rec = _install(monkeypatch, _Recorder())
    graph_service.apply_graph_update(
        USER, {"new_nodes": [{"concept_name": "Series", "initial_mastery": 0.0}]}, course_id=COURSE,
    )
    (created,) = rec.of("upsert", "graph_nodes")
    assert created["service"] is False
    assert not SERVER_COLUMNS & set(created["row"]), created["row"]
    assert created["row"]["user_id"] == USER and created["row"]["concept_name"] == "Series"
    assert created["kwargs"] == {"on_conflict": "user_id,course_id,concept_name"}
    # Nothing else writes the row: the column defaults are the starting state.
    assert rec.of("update", "graph_nodes") == []


def test_a_starting_mastery_is_written_by_the_service_role_on_the_new_row(monkeypatch, quiet):
    rec = _install(monkeypatch, _Recorder())
    graph_service.apply_graph_update(
        USER, {"new_nodes": [{"concept_name": "Series", "initial_mastery": 0.5}]}, course_id=COURSE,
    )
    (created,) = rec.of("upsert", "graph_nodes")
    assert not SERVER_COLUMNS & set(created["row"])

    (seeded,) = rec.of("update", "graph_nodes")
    assert seeded["service"] is True
    assert seeded["fields"] == {"mastery_score": 0.5, "mastery_tier": "learning"}
    # Pinned to the caller's own row, and only while that row is untouched: a
    # starting value can never replace mastery the student earned.
    assert seeded["filters"] == {
        "id": f"eq.{created['row']['id']}", "user_id": f"eq.{USER}",
        "mastery_score": "eq.0", "times_studied": "eq.0",
    }


def test_a_starting_mastery_never_overwrites_a_row_the_upsert_merged_into(monkeypatch, quiet):
    # The upsert answered with ANOTHER id: the concept already existed (a
    # concurrent create won), and its mastery is whatever the student earned.
    rec = _install(monkeypatch, _Recorder(upsert_returns_id="existing-node"))
    graph_service.apply_graph_update(
        USER, {"new_nodes": [{"concept_name": "Series", "initial_mastery": 0.5}]}, course_id=COURSE,
    )
    assert rec.of("update", "graph_nodes") == []


def test_a_journal_row_that_fails_still_never_raises(monkeypatch, quiet):
    rec = _Recorder(nodes=[{
        "id": "n1", "concept_name": "Limits", "mastery_score": 0.2,
        "times_studied": 1, "course_id": COURSE,
    }])
    real_table = rec.table

    def table(name):
        handle = real_table(name)
        if name == "node_mastery_events":
            handle.insert.side_effect = RuntimeError("db down")
        return handle

    monkeypatch.setattr(graph_service, "table", table)
    monkeypatch.setattr(graph_service, "rpc", rec.rpc)
    changes = graph_service.apply_graph_update(
        USER, {"updated_nodes": [{"concept_name": "Limits", "mastery_delta": 0.3}]}, course_id=COURSE,
    )
    assert changes and not db_scope.in_service_scope()
