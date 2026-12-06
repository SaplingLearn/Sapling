"""A recorded answer's GRADE is the server's (audit L6, follow-up).

`20261206172843_quiz_responses_server_graded.sql` revokes INSERT, UPDATE and
DELETE on `quiz_responses` from `authenticated` and drops the three write
policies, keeping SELECT and `quiz_responses_select_own`. The reason it is a
revoke and not a column grant — the shape the `quiz_attempts` half of L6 took
— is that `is_correct` is BOOLEAN NOT NULL with no default: every INSERT must
carry the verdict, so no column subset a student's token could insert exists.

So:

* the one request-path write (`POST /api/quiz/attempts/{id}/answer`) runs as
  the service role, on an attempt the route has already loaded as the student;
* reads stay the student's own;
* the migration keeps SELECT, and takes nothing away that a seeder, the
  account copy or the local seeds need (they are service role already).

The behaviour against a real database is pinned in
tests/integration/test_quiz_responses_db.py and the grant in
tests/integration/test_rls_lockdown_db.py; this file holds what can be checked
without one.
"""
from __future__ import annotations

import asyncio
import re
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from db import scope as db_scope
from promotion import preflight
from services.quiz import attempts as quiz_attempts
from tests.db_fakes import add_async_twins

BACKEND = Path(__file__).resolve().parents[1]
NAME = "20261206172843_quiz_responses_server_graded.sql"
PATH = BACKEND / "db" / "migrations" / NAME
SQL = PATH.read_text(encoding="utf-8")
CODE = preflight._strip_comments(SQL)       # statements only: the header names many things

BODY_BEGIN = "BEGIN quiz_responses write revoke body"
BODY_END = "END quiz_responses write revoke body"


# ── the code side ───────────────────────────────────────────────────────────


class _Recorder:
    """`table(...)` that records each call with the scope it was made in."""

    def __init__(self):
        self.calls: list[dict] = []

    def _note(self, **call):
        call["service"] = db_scope.in_service_scope()
        self.calls.append(call)

    def __call__(self, name: str):
        mock = MagicMock()

        def insert(row, **kw):
            self._note(op="insert", table=name, row=row)
            return [row]

        def select(columns="*", filters=None, **kw):
            self._note(op="select", table=name, filters=filters)
            return []

        mock.insert.side_effect = insert
        mock.select.side_effect = select
        return add_async_twins(mock)


def _row(**over) -> dict:
    row = {
        "attempt_id": "quiz1", "question_index": 0, "selected_index": 1,
        "is_correct": True, "time_ms": 4200, "confidence": None,
    }
    row.update(over)
    return row


def test_recording_an_answer_is_a_service_role_write():
    rec = _Recorder()
    with patch.object(quiz_attempts, "table", rec):
        asyncio.run(quiz_attempts._ainsert_response(_row()))
    (insert,) = [c for c in rec.calls if c["op"] == "insert"]
    assert insert["table"] == "quiz_responses"
    assert insert["service"] is True, "is_correct is the server's grade"
    assert insert["row"]["is_correct"] is True


def test_the_scope_is_released_again():
    # service_scope() is a ContextVar set and reset inside one `with`: a leak
    # would silently widen every later call of the same request.
    rec = _Recorder()
    with patch.object(quiz_attempts, "table", rec):
        asyncio.run(quiz_attempts._ainsert_response(_row()))
    assert db_scope.in_service_scope() is False


def test_a_written_answer_is_recorded_the_same_way():
    rec = _Recorder()
    row = _row(selected_index=None, answer_text="enc2:0:x")
    with patch.object(quiz_attempts, "table", rec):
        asyncio.run(quiz_attempts._ainsert_response(row))
    (insert,) = [c for c in rec.calls if c["op"] == "insert"]
    assert insert["service"] is True
    assert insert["row"]["answer_text"] == "enc2:0:x"


def test_a_row_naming_an_unknown_column_is_refused_before_the_insert():
    rec = _Recorder()
    with patch.object(quiz_attempts, "table", rec), \
            pytest.raises(ValueError, match="attempt_user_id"):
        asyncio.run(quiz_attempts._ainsert_response(_row(attempt_user_id="someone")))
    assert rec.calls == []


def test_the_server_decided_column_is_named_and_inside_the_insert_list():
    assert quiz_attempts.RESPONSE_SERVER_COLUMNS == {"is_correct"}
    assert quiz_attempts.RESPONSE_SERVER_COLUMNS <= quiz_attempts.RESPONSE_INSERT_COLUMNS
    # The student's own input, which the handler validates against the stored
    # question before this is reached.
    assert quiz_attempts.RESPONSE_INSERT_COLUMNS - quiz_attempts.RESPONSE_SERVER_COLUMNS == {
        "attempt_id", "question_index", "selected_index", "answer_text",
        "time_ms", "confidence",
    }


def test_the_insert_list_covers_the_row_the_handler_builds():
    # The row literal in answer_question, read off the source: a key added
    # there without being listed would be refused only at runtime.
    src = (BACKEND / "services" / "quiz" / "attempts.py").read_text(encoding="utf-8")
    body = src[src.index("async def answer_question("):]
    body = body[:body.index("await _ainsert_response(")]
    built = set(re.findall(r'^\s{12}"(\w+)":', body, re.M))
    built |= set(re.findall(r'^\s{12}row\["(\w+)"\]', body, re.M))
    assert "is_correct" in built, "the handler no longer writes the grade here"
    assert built <= quiz_attempts.RESPONSE_INSERT_COLUMNS, sorted(
        built - quiz_attempts.RESPONSE_INSERT_COLUMNS)


def test_the_request_path_has_no_other_writer_of_the_table():
    # The revoke is only safe while this is the one place a request writes it.
    writers: list[str] = []
    for folder in ("routes", "services"):
        for path in sorted((BACKEND / folder).rglob("*.py")):
            src = path.read_text(encoding="utf-8")
            for call in re.finditer(r'table\(\s*"quiz_responses"\s*\)\.(\w+)', src):
                if call.group(1) not in ("select", "aselect"):
                    writers.append(f"{path.relative_to(BACKEND).as_posix()}::{call.group(1)}")
    assert writers == ["services/quiz/attempts.py::ainsert"], writers


# ── the migration side ──────────────────────────────────────────────────────


def test_it_sorts_after_the_files_it_builds_on():
    files = sorted(p.name for p in (BACKEND / "db" / "migrations").glob("*.sql"))
    assert NAME in files
    for earlier in ("20260812214402_quiz_responses.sql",
                    "20261108094129_rls_policies.sql",
                    "20261108094130_rls_authenticated_grants.sql",
                    "20261203211919_schema_hardening_permission_narrowings.sql"):
        assert files.index(earlier) < files.index(NAME)


def test_it_follows_the_house_rules_for_a_migration():
    first = next(line for line in SQL.splitlines() if line.strip() and not line.startswith("--"))
    assert first == "SET LOCAL lock_timeout = '5s';"
    assert not re.search(r"\bCONCURRENTLY\b", CODE, re.I)
    assert not re.search(r"^\s*(BEGIN|COMMIT)\s*;", CODE, re.I | re.M)   # the runner's one transaction
    assert preflight.scan_destructive([PATH]) == []
    # It removes privileges only: no new function (so no search_path to pin),
    # no constraint on a populated table (so no NOT VALID to validate), no
    # trigger (the seeders insert responses for COMPLETED attempts).
    for forbidden in ("CREATE FUNCTION", "CREATE OR REPLACE FUNCTION", "CREATE TRIGGER",
                      "ADD CONSTRAINT", "CREATE TABLE", "CREATE INDEX"):
        assert forbidden not in CODE.upper(), forbidden


def test_it_revokes_every_write_and_keeps_the_owner_scoped_read():
    assert CODE.count("REVOKE INSERT, UPDATE, DELETE ON public.quiz_responses FROM authenticated") == 1
    for policy in ("insert_own", "update_own", "delete_own"):
        assert CODE.count(f"DROP POLICY IF EXISTS quiz_responses_{policy} ON public.quiz_responses") == 1
    # A student still reads their own answers: history, resume, submit's read.
    assert "quiz_responses_select_own" not in CODE
    assert not re.search(r"REVOKE[^;]*\bSELECT\b[^;]*quiz_responses", CODE, re.I | re.S)


def test_the_revoke_is_behind_the_deploy_order_guard():
    # The previous release records an answer under the student's token, so the
    # revoke applied first would 404 POST /answer wherever db_user_scope can
    # resolve to enforce. Same guard as section 5 of 20261203211919.
    guard = SQL.index("-- THE GUARD.")
    begin, end = SQL.rindex(BODY_BEGIN), SQL.rindex(BODY_END)
    assert guard < begin < end
    skipped = SQL[SQL.index("IF v_enforce_configured THEN"):begin]
    assert "RAISE WARNING 'quiz_responses write revoke skipped" in skipped
    assert "RETURN;" in skipped
    for stmt in ("REVOKE INSERT, UPDATE, DELETE ON public.quiz_responses FROM authenticated",
                 "DROP POLICY IF EXISTS quiz_responses_insert_own",
                 "DROP POLICY IF EXISTS quiz_responses_update_own",
                 "DROP POLICY IF EXISTS quiz_responses_delete_own"):
        assert SQL.count(stmt) == 1, stmt
        assert begin < SQL.index(stmt) < end, f"{stmt} is outside the guarded body"
    # The body must stay safe to repeat in the operator's follow-up migration.
    body = preflight._strip_comments(SQL[SQL.index("\n", begin):end])
    assert sorted(set(re.findall(r"^\s*(\w+)\b", body, re.M))) == ["DROP", "REVOKE"]


def test_the_guard_reads_every_way_the_flag_can_resolve_to_enforce():
    guard = SQL[SQL.index("-- THE GUARD."):SQL.index("IF v_enforce_configured THEN")]
    for needle in (
        "f.key = 'db_user_scope'",
        "f.default_variant = 'enforce'",
        "f.rollout_percent > 0 AND f.rollout_variant = 'enforce'",
        "t.flag_key = 'db_user_scope' AND t.variant = 'enforce'",
        "to_regclass('public.feature_flags')",        # a bare database has no flag tables
        "to_regclass('public.feature_flag_targets')",
    ):
        assert needle in guard, needle
    from services.feature_flags import REGISTRY

    assert tuple(REGISTRY["db_user_scope"].variants) == ("off", "shadow", "enforce")


def test_it_is_appliable_on_a_bare_postgres():
    head = SQL[SQL.index("DO $$"):SQL.index("-- THE GUARD.") + 4000]
    assert "to_regclass('public.quiz_responses') IS NULL" in head
    assert "FROM pg_roles WHERE rolname = 'authenticated'" in head


def test_the_header_gives_a_preflight_and_a_reverse():
    assert "-- Preflight (read-only" in SQL
    assert "AS revoke_skipped" in SQL
    assert "GRANT INSERT, UPDATE, DELETE ON public.quiz_responses TO authenticated;" in SQL


def test_it_names_the_service_role_writers_it_must_not_break():
    # Each inserts responses for COMPLETED attempts and runs outside any
    # student-scoped request; the file must say so, so a reviewer can check.
    for writer in ("services/account_seed/seeder.py",
                   "services/account_bundle.py",
                   "db/local_study_data/quizzes.py"):
        assert writer in SQL, writer
