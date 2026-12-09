"""The learning system's server-only columns (unit
20261206190000_learning_system_server_only_columns of
db/migrations/20261206174653_learning_system.sql).

A student's database token (`db_user_scope` = enforce) may no longer INSERT or
UPDATE `sessions.loop_state`/`loop_state_rev`/`close_json`/`close_phase`/
`loop_brief`/`plan_id`, `messages.activity_json` or
`documents.check_items_status`/`check_items_at`. So every write of one runs as
the service role, and, because no row-level policy stands behind a
service-role write, is pinned to the student's own row where the writer knows
the student. The SQL half is read as text at the bottom; the database half is
tests/integration/test_learning_server_only_columns_db.py.
"""
from __future__ import annotations

import re
from unittest.mock import MagicMock, patch

import pytest

from db import scope as db_scope
from db.migration_units import unit_sql
from promotion import preflight

UNIT = "20261206190000_learning_system_server_only_columns.sql"


class _Recorder:
    """`table(...)`: every write recorded with whether the service scope was on."""

    def __init__(self, select_rows=None, update_rows=None):
        self.select_rows = select_rows if select_rows is not None else [{"id": "s1"}]
        self.update_rows = update_rows if update_rows is not None else [{"id": "s1"}]
        self.writes: list[dict] = []

    def _write(self, op, name, data, filters=None):
        self.writes.append({"op": op, "table": name, "data": data, "filters": filters or {},
                            "service": db_scope.in_service_scope()})

    def __call__(self, name: str):
        mock = MagicMock()
        mock.select.side_effect = lambda *a, **k: list(self.select_rows)

        def update(data, filters=None, **kw):
            self._write("update", name, data, filters)
            return list(self.update_rows)

        def insert(row, **kw):
            self._write("insert", name, row)
            return [row]

        def upsert(row, **kw):
            self._write("upsert", name, row)
            return [row]

        mock.update.side_effect = update
        mock.insert.side_effect = insert
        mock.upsert.side_effect = upsert
        mock.insert_ignore_duplicates.side_effect = insert
        return mock

    def on(self, table_name: str) -> list[dict]:
        return [w for w in self.writes if w["table"] == table_name]


# ── sessions.loop_state / loop_state_rev ────────────────────────────────────


def test_the_loop_state_save_runs_as_service():
    from learning import loop_state_store
    from learning.policy import LoopState

    rec = _Recorder()
    with patch.object(loop_state_store, "table", rec):
        assert loop_state_store.save_loop_state("s1", LoopState(), expected_rev=2) is loop_state_store.SaveOutcome.SAVED
    [write] = rec.on("sessions")
    assert write["service"] and set(write["data"]) == {"loop_state", "loop_state_rev"}
    assert write["filters"]["loop_state_rev"] == "eq.2"
    assert not db_scope.in_service_scope()  # the scope ends with the write


def test_a_pending_session_materialises_as_service_with_its_owner():
    from services.tutor import pending as pending_mod
    from services.tutor_sessions import PENDING_SESSIONS

    PENDING_SESSIONS["s-pend"] = {"user_id": "u1", "mode": "socratic", "topic": "Loops",
                                  "loop_state": {"phase": "teach"}, "assistant_reply": "",
                                  "graph_update": None}
    rec = _Recorder()
    try:
        with patch.object(pending_mod, "table", rec), patch.object(pending_mod.events_service, "log_event"):
            assert pending_mod._consume_pending("s-pend", "u1") is True
    finally:
        PENDING_SESSIONS.pop("s-pend", None)
    [write] = rec.on("sessions")
    assert write["service"] and write["op"] == "upsert"
    assert write["data"]["user_id"] == "u1" and write["data"]["loop_state"] == {"phase": "teach"}


def test_another_students_pending_session_is_refused_before_any_write():
    from fastapi import HTTPException

    from services.tutor import pending as pending_mod
    from services.tutor_sessions import PENDING_SESSIONS

    PENDING_SESSIONS["s-other"] = {"user_id": "owner", "mode": "socratic", "topic": "x"}
    rec = _Recorder()
    try:
        with patch.object(pending_mod, "table", rec), pytest.raises(HTTPException) as err:
            pending_mod._consume_pending("s-other", "intruder")
    finally:
        PENDING_SESSIONS.pop("s-other", None)
    assert err.value.status_code == 404 and rec.writes == []


# ── sessions.close_json / close_phase, loop_brief ───────────────────────────


def test_the_close_is_stored_as_service_on_the_owners_row():
    from learning import session_close

    record = session_close.CloseRecord(summary="s", self_eval="e", if_then="i", concepts=[],
                                       misconceptions=[], model_written=True)
    rec = _Recorder()
    with patch.object(session_close, "table", rec):
        assert session_close.store_close("s1", "u1", record, "close", row_defaults=None) is True
    [write] = rec.on("sessions")
    assert write["service"] and set(write["data"]) == {"close_json", "close_phase"}
    assert write["filters"] == {"id": "eq.s1", "user_id": "eq.u1", "close_json": "is.null"}


def test_the_session_row_a_close_creates_stays_the_students_insert():
    from learning import session_close

    rec = _Recorder(select_rows=[])
    with patch.object(session_close, "table", rec):
        session_close.ensure_session_row("s1", "u1", {"mode": "socratic", "topic": "t"})
    [write] = rec.on("sessions")
    assert write["op"] == "insert" and not write["service"]
    assert set(write["data"]) == {"id", "user_id", "mode", "topic"}


def test_the_brief_is_stored_as_service_on_the_owners_row():
    from learning import learner_brief

    rec = _Recorder()
    with patch.object(learner_brief, "table", rec), \
            patch.object(learner_brief, "build_brief", return_value="brief"), \
            patch.object(learner_brief, "ensure_session_row", return_value=True):
        assert learner_brief.store_brief("s1", "u1", "c1", ["n1"]) == "brief"
    [write] = rec.on("sessions")
    assert write["service"] and set(write["data"]) == {"loop_brief"}
    assert write["filters"] == {"id": "eq.s1", "user_id": "eq.u1"}


# ── sessions.plan_id ────────────────────────────────────────────────────────


def test_a_plan_session_claim_marks_the_tutor_session_as_service():
    from services.plans import store

    rec = _Recorder()
    with patch.object(store, "table", rec):
        assert store.set_session_started("p1", 0, "s1") == "s1"
    [claim] = rec.on("plan_sessions")
    [mark] = rec.on("sessions")
    assert mark["service"] and mark["data"] == {"plan_id": "p1"}
    assert mark["filters"] == {"id": "eq.s1"}
    assert not claim["service"]  # only the sessions.plan_id write is scoped here (plan_sessions: the plans router's)


def test_a_released_plan_session_start_clears_plan_id_as_service():
    from services.plans import store

    rec = _Recorder()
    with patch.object(store, "table", rec):
        store.release_session_start("p1", 0, "s1")
    [mark] = rec.on("sessions")
    assert mark["service"] and mark["data"] == {"plan_id": None}
    assert mark["filters"] == {"id": "eq.s1", "plan_id": "eq.p1"}


# ── messages.activity_json ──────────────────────────────────────────────────


@pytest.mark.parametrize("message_id", [None, "m-1"])
def test_a_reply_with_an_activity_trail_is_written_as_service(message_id):
    from services.tutor import messages

    rec = _Recorder()
    with patch.object(messages, "table", rec), patch.object(messages, "raise_if_discarded"):
        messages.save_message_sync("s1", "assistant", "reply", message_id=message_id,
                                   activity=[{"kind": "read", "label": "x"}])
    [write] = rec.on("messages")
    assert write["service"] and "activity_json" in write["data"]


def test_a_message_without_a_trail_stays_the_students_write():
    from services.tutor import messages

    rec = _Recorder()
    with patch.object(messages, "table", rec), patch.object(messages, "raise_if_discarded"):
        messages.save_message_sync("s1", "user", "hi", document_ids=["d1"])
    [write] = rec.on("messages")
    assert not write["service"] and "activity_json" not in write["data"]


# ── documents.check_items_status / check_items_at ───────────────────────────


def test_every_drafting_status_write_runs_as_service():
    from services import check_item_service as cis

    rec = _Recorder()
    with patch.object(cis, "table", rec):
        cis.mark_drafting("d1", cis.DRAFTING_PENDING)
        cis.clear_drafting("d1")
        cis.forget_drafting("d1")
    writes = rec.on("documents")
    assert len(writes) == 3 and all(w["service"] for w in writes)


# ── The SQL (the unit, read as text) ────────────────────────────────────────

SQL = unit_sql(UNIT)
CODE = preflight._strip_comments(SQL)
LOCKED = {
    "sessions": {"loop_state", "loop_state_rev", "close_json", "close_phase", "loop_brief", "plan_id"},
    "messages": {"activity_json"},
    "documents": {"check_items_status", "check_items_at"},
}


def test_the_unit_is_the_last_of_the_learning_system():
    """The last unit of the consolidated learning-system migration, not of
    every migration: later ones (quiz v2's, 20261207205241_ai_plans.sql) are
    not its units and must not fail this pin."""
    from db.migration_units import MIGRATIONS_DIR, split_units

    names = [name for name, _ in split_units(MIGRATIONS_DIR / "20261206174653_learning_system.sql")]
    assert names[-1] == UNIT
    assert names.index("20261206180000_learning_system_hardening.sql") == len(names) - 2


def test_the_unit_follows_the_house_rules():
    first = next(line for line in SQL.splitlines() if line.strip() and not line.startswith("--"))
    assert first == "SET LOCAL lock_timeout = '5s';"
    assert not re.search(r"^\s*(BEGIN|COMMIT)\s*;", CODE, re.I | re.M)
    assert "pg_roles WHERE rolname = 'authenticated'" in CODE  # bare Postgres has no such role
    assert not re.search(r"\bCREATE\s+(OR\s+REPLACE\s+)?FUNCTION\b", CODE, re.I)


def _rows() -> dict[tuple[str, str], set[str]]:
    return {(t, p): set(re.findall(r"'(\w+)'", cols))
            for t, p, cols in re.findall(r"\('(\w+)',\s*'(INSERT|UPDATE)',\s*ARRAY\[(.*?)\]\)", CODE)}


def test_each_table_locks_exactly_the_servers_columns_for_insert_and_update():
    assert _rows() == {(t, p): cols for t, cols in LOCKED.items() for p in ("INSERT", "UPDATE")}


def test_a_table_grant_is_traded_for_every_column_but_the_servers():
    # A table-level privilege outlives a column REVOKE: it goes, and the kept
    # columns, read from the catalog less the locked ones, are granted back.
    assert "has_table_privilege('authenticated'" in CODE
    assert "REVOKE %s ON public.%I FROM authenticated" in CODE
    assert "GRANT %s (%s) ON public.%I TO authenticated" in CODE
    assert "c.column_name <> ALL (r.locked)" in CODE
    assert "REVOKE %s (%s) ON public.%I FROM authenticated" in CODE
