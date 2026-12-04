"""A quiz attempt's state and score are decided by the server (audit L6).

After `20261203*_schema_hardening_permission_narrowings.sql` a student's
database token cannot UPDATE `quiz_attempts` at all, and can INSERT only the
columns generation writes (never a score, a completion stamp or answers). So:

* every UPDATE the quiz routes make (the submit claim and its release, the
  score, the mastery snapshot, the discard, the abandon sweep) runs as the
  service role, and is pinned to the attempt's owner in its filters, because
  no row-level policy stands behind a service-role write;
* reads, and the generation INSERT, stay the student's own.
"""
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from db import scope as db_scope
from main import app
from services.quiz import attempts as quiz_attempts
from services.quiz import submission as quiz_submission
from tests.db_fakes import add_async_twins
from tests.split_patches import patch_quiz

from test_quiz_lifecycle_d import _attempt_row

pytestmark = pytest.mark.usefixtures("no_sync_db_on_loop")

client = TestClient(app, raise_server_exceptions=False)

OWNER = _attempt_row()["user_id"]
NODE = {"id": "node1", "concept_name": "Loops", "mastery_score": 0.5, "course_id": "course1"}


class _Recorder:
    """`table(...)` for the quiz modules: every call is recorded with whether
    the service scope was active when it was made."""

    def __init__(self, attempt: dict | None = None, stale_ids: list[str] | None = None):
        self.attempt = attempt if attempt is not None else _attempt_row()
        self.stale_ids = stale_ids
        self.calls: list[dict] = []

    def _note(self, **call):
        call["service"] = db_scope.in_service_scope()
        self.calls.append(call)

    def __call__(self, name: str):
        mock = MagicMock()

        def select(columns="*", filters=None, **kw):
            self._note(op="select", table=name, filters=filters)
            if name == "quiz_attempts":
                if self.stale_ids is not None:
                    return [{"id": i} for i in self.stale_ids]
                return [dict(self.attempt)]
            if name == "graph_nodes":
                return [dict(NODE)]
            return []

        def update(data, filters=None, **kw):
            self._note(op="update", table=name, data=data, filters=filters, kwargs=kw)
            return [{**self.attempt, **data}]

        def insert(row, **kw):
            self._note(op="insert", table=name, row=row)
            return [row]

        mock.select.side_effect = select
        mock.update.side_effect = update
        mock.insert.side_effect = insert
        return add_async_twins(mock)

    def updates(self) -> list[dict]:
        return [c for c in self.calls if c["op"] == "update" and c["table"] == "quiz_attempts"]


def _submit_patches():
    return (
        patch_quiz("get_quiz_context", return_value={}),
        patch(
            "services.quiz.submission.quiz_context_agent.run",
            new=AsyncMock(return_value=SimpleNamespace(output=SimpleNamespace(model_dump=lambda: {}))),
        ),
        patch_quiz("save_quiz_context"),
        patch_quiz("apply_graph_update", return_value=[{"concept": "Loops", "before": 0.5, "after": 0.6}]),
    )


def test_submit_writes_the_claim_the_score_and_the_snapshot_as_the_service_role():
    rec = _Recorder()
    a, b, c, d = _submit_patches()
    with patch_quiz("table", side_effect=rec), a, b, c, d:
        r = client.post("/api/quiz/submit", json={
            "quiz_id": "quiz1", "answers": [{"question_id": 1, "selected_label": "B"}],
        })
    assert r.status_code == 200, r.text

    updates = rec.updates()
    assert [sorted(u["data"]) for u in updates] == [
        ["completed_at"],
        ["answers_json", "score", "total"],
        ["mastery_after", "mastery_before"],
    ]
    for u in updates:
        assert u["service"] is True, u["data"]
        # No policy stands behind a service-role write: the owner is in the filter.
        assert u["filters"]["id"] == "eq.quiz1"
        assert u["filters"]["user_id"] == f"eq.{OWNER}"
    # The claim is still conditional on the row being open.
    assert updates[0]["filters"]["completed_at"] == "is.null"
    assert updates[0]["filters"]["abandoned_at"] == "is.null"

    # Reads stay the student's own.
    reads = [c for c in rec.calls if c["op"] == "select"]
    assert reads and all(c["service"] is False for c in reads)


def test_releasing_a_failed_submit_claim_is_a_service_role_write():
    rec = _Recorder()
    with patch.object(quiz_submission, "table", rec):
        quiz_submission._release_submit_claim("quiz1", "2026-12-03T00:00:00+00:00", OWNER)
    (release,) = rec.updates()
    assert release["service"] is True
    assert release["data"] == {"completed_at": None}
    assert release["filters"] == {
        "id": "eq.quiz1",
        "user_id": f"eq.{OWNER}",
        "completed_at": "eq.2026-12-03T00:00:00+00:00",
        "score": "is.null",
    }


def test_discarding_an_attempt_is_a_service_role_write_pinned_to_its_owner():
    rec = _Recorder()
    with patch_quiz("table", side_effect=rec):
        r = client.post("/api/quiz/attempts/quiz1/abandon")
    assert r.status_code == 200, r.text
    (discard,) = rec.updates()
    assert discard["service"] is True
    assert sorted(discard["data"]) == ["abandoned_at"]
    assert discard["filters"] == {
        "id": "eq.quiz1", "user_id": f"eq.{OWNER}",
        "completed_at": "is.null", "abandoned_at": "is.null",
    }
    reads = [c for c in rec.calls if c["op"] == "select"]
    assert reads and all(c["service"] is False for c in reads)


def test_the_abandon_sweep_stamps_as_the_service_role_and_reads_as_the_student():
    rec = _Recorder(stale_ids=["old1", "old2"])
    with patch.object(quiz_attempts, "table", rec), \
            patch.object(quiz_attempts, "_recent_activity", return_value={}):
        quiz_attempts._sweep_abandoned(OWNER)
    (sweep,) = rec.updates()
    assert sweep["service"] is True
    assert sorted(sweep["data"]) == ["abandoned_at"]
    assert sweep["filters"]["user_id"] == f"eq.{OWNER}"
    assert sweep["filters"]["id"] == "in.(old1,old2)"
    (read,) = [c for c in rec.calls if c["op"] == "select"]
    assert read["service"] is False


def test_creating_an_attempt_writes_only_what_generation_decides():
    # The INSERT stays the student's own write (its policy also checks that
    # the concept node is theirs), so it must never name a column the token
    # cannot insert: PostgREST refuses the whole row for one such key.
    rec = _Recorder()
    row = {
        "id": "quiz1", "user_id": OWNER, "concept_node_id": "node1",
        "difficulty": "medium", "questions_json": "enc2:0:x", "exam_days_away": 3,
    }
    with patch.object(quiz_attempts, "table", rec):
        quiz_attempts._insert_attempt(dict(row))
    (insert,) = [c for c in rec.calls if c["op"] == "insert"]
    assert insert["service"] is False
    assert set(insert["row"]) <= quiz_attempts.ATTEMPT_INSERT_COLUMNS
    assert not quiz_attempts.ATTEMPT_INSERT_COLUMNS & {
        "score", "total", "completed_at", "abandoned_at", "answers_json",
        "mastery_before", "mastery_after",
    }


def test_an_attempt_row_naming_a_server_column_is_refused_before_the_insert():
    rec = _Recorder()
    with patch.object(quiz_attempts, "table", rec), pytest.raises(ValueError, match="score"):
        quiz_attempts._insert_attempt({"id": "q", "user_id": OWNER, "score": 5})
    assert rec.calls == []
