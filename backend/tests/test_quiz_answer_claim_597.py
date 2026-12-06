"""#597: /answer cannot record a response on an attempt discarded mid-request.

`answer_question` used to read the attempt, refuse a completed or abandoned
one from what it read, and then INSERT into `quiz_responses`. Between those
two steps the attempt can close — and since #537 G4 made Discard a BUTTON,
that interleaving is reachable from the UI in seconds (the quiz open in one
tab, Discard pressed in another or on a phone), not just via the 24h sweep.

The fix is the `insert_quiz_response_if_attempt_open` claim function
(migration 20261206125000), which does the check and the INSERT as one locked
sequence: PostgREST has no atomic form for an INSERT into one table
conditioned on another table's state.

These tests pin the behaviour that the pre-read ALONE cannot give:

* the pre-read says open, the claim says closed → 409, and NOTHING is written;
* which refusal the student sees is the same one the pre-read raises;
* the owner travels to the function and is checked there too;
* a UNIQUE violation is still a lost race, and only a UNIQUE violation is.

The autouse `_quiz_answer_claim_follows_the_quiz_table` fixture (conftest)
reimplements the function over the `table` fake for every OTHER answer test;
these tests patch `services.quiz.attempts.arpc` directly, which is what lets
a mid-request close be expressed at all — the fixture's read-then-insert
cannot close a row between its own two steps.
"""
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from main import app
from services.quiz import attempts as quiz_attempts
from tests.db_fakes import pg_unique_violation, with_async_twins
from tests.split_patches import patch_quiz

pytestmark = pytest.mark.usefixtures("no_sync_db_on_loop")

client = TestClient(app)

QUESTIONS = [
    {
        "id": 1,
        "question": "Q1?",
        "options": [
            {"label": "A", "text": "a1", "correct": False},
            {"label": "B", "text": "b1", "correct": True},
        ],
        "explanation": "B is right.",
        "concept_tested": "Loops",
        "difficulty": "medium",
    },
]


def _factory(responses, *, attempt=None):
    """`table` over an OPEN attempt — the state the pre-read sees."""
    row = {
        "id": "quiz1",
        "user_id": "user_andres",
        "concept_node_id": "node1",
        "difficulty": "medium",
        "questions_json": QUESTIONS,
        "completed_at": None,
        "abandoned_at": None,
        **(attempt or {}),
    }

    def factory(name):
        mock = MagicMock()
        if name == "quiz_attempts":
            mock.select.return_value = [row]
        elif name == "quiz_responses":
            mock.select.return_value = []
            mock.insert.side_effect = responses.append
        elif name == "graph_nodes":
            mock.select.return_value = [{
                "mastery_score": 0.5, "concept_name": "Loops", "course_id": "c1",
            }]
        else:
            mock.select.return_value = []
        return mock

    return factory


def _answer(outcome, responses, *, attempt=None, claim=None):
    """POST one answer with the claim function returning `outcome`."""
    arpc = claim or AsyncMock(return_value=outcome)
    with (
        patch_quiz("table", side_effect=with_async_twins(_factory(responses, attempt=attempt))),
        patch.object(quiz_attempts, "arpc", arpc),
    ):
        r = client.post("/api/quiz/attempts/quiz1/answer", json={
            "question_index": 0, "selected_index": 1,
        })
    return r, arpc


class TestTheClaimArbitrates:
    def test_a_discard_between_the_pre_read_and_the_insert_is_a_409(self):
        """The race the issue is about. The attempt the route READ is open, so
        the pre-read refusals pass; the claim finds `abandoned_at` set under
        the lock. Before #597 this request wrote a graded response against a
        closed attempt."""
        written: list[dict] = []
        r, _ = _answer("abandoned", written)

        assert r.status_code == 409
        assert r.json()["error"]["code"] == "QUIZ_ATTEMPT_ABANDONED"
        # The orphan row the issue describes: there isn't one.
        assert written == []

    def test_the_refusal_is_the_same_one_the_pre_read_raises(self):
        """Which side of the race the student lost on is not something the
        client should have to tell apart: the copy for this code
        (`lib/quiz/errors.ts::QUIZ_ERROR_COPY`) already covers both ways an
        attempt closes."""
        closed, _ = _answer("inserted", [], attempt={"abandoned_at": "2026-01-01T00:00:00Z"})
        raced, _ = _answer("abandoned", [])

        assert closed.status_code == raced.status_code == 409
        assert closed.json()["error"]["code"] == raced.json()["error"]["code"]

    def test_a_submit_that_won_the_race_is_the_completed_409(self):
        written: list[dict] = []
        r, _ = _answer("completed", written)

        assert r.status_code == 409
        assert r.json()["error"]["code"] == "QUIZ_ATTEMPT_ALREADY_COMPLETED"
        assert written == []

    def test_an_attempt_deleted_under_the_request_is_a_404(self):
        written: list[dict] = []
        r, _ = _answer("not_found", written)

        assert r.status_code == 404
        assert written == []

    def test_an_unknown_outcome_refuses_rather_than_reporting_success(self):
        """A value this code does not know (a function newer than it) must not
        fall through to "recorded": the whole point is that only 'inserted'
        means a row exists."""
        written: list[dict] = []
        r, _ = _answer("something_new", written)

        assert r.status_code == 404
        assert written == []

    def test_the_happy_path_still_records_and_grades(self):
        written: list[dict] = []
        r, _ = _answer("inserted", written)

        assert r.status_code == 200
        body = r.json()
        assert body["recorded"] is True
        assert body["is_correct"] is True


class TestWhatTheClaimIsGiven:
    def test_it_is_called_with_the_owner_and_the_whole_row(self):
        """The function re-checks the owner, so the owner has to travel: it
        runs as `service_role` with RLS behind it, and a guard that only
        exists in the route is one a second caller will not have."""
        _r, arpc = _answer("inserted", [])

        name, params = arpc.await_args.args
        assert name == quiz_attempts.RESPONSE_CLAIM_FN
        assert params["p_attempt_id"] == "quiz1"
        assert params["p_user_id"] == "user_andres"
        assert params["p_question_index"] == 0
        assert params["p_selected_index"] == 1
        assert params["p_is_correct"] is True
        # A choice answer carries no written text; the column CHECK is
        # "exactly one of selected_index / answer_text".
        assert params["p_answer_text"] is None

    def test_a_written_answer_arrives_sealed_not_in_plaintext(self):
        """`quiz_responses.answer_text` is 🔒 and bound to
        (attempt_id, question_index). Python seals it and the function inserts
        the ciphertext as a parameter, so SQL never moves a sealed value
        between rows — and the student's words are not an RPC argument in the
        clear."""
        from services.encryption import bind, decrypt_json

        written_question = [{
            **QUESTIONS[0], "type": "short_answer", "options": [],
            "correct_answer": "a closure captures its environment",
        }]
        arpc = AsyncMock(return_value="inserted")
        factory = _factory([], attempt={"questions_json": written_question})
        with (
            patch_quiz("table", side_effect=with_async_twins(factory)),
            patch.object(quiz_attempts, "arpc", arpc),
        ):
            r = client.post("/api/quiz/attempts/quiz1/answer", json={
                "question_index": 0,
                "answer_text": "a closure captures its environment",
            })

        assert r.status_code == 200
        params = arpc.await_args.args[1]
        sealed = params["p_answer_text"]
        assert sealed and "closure" not in sealed
        assert params["p_selected_index"] is None
        assert decrypt_json(sealed, bind=bind("quiz_responses", "answer_text", {
            "attempt_id": "quiz1", "question_index": 0,
        })) == {"text": "a closure captures its environment"}

    def test_the_claim_runs_as_the_service_role(self):
        """The function is granted to `service_role` alone: PostgREST exposes
        every public-schema function and the frontend ships the anon key."""
        from db import scope

        seen = []

        async def _claim(_name, _params):
            seen.append(scope.in_service_scope())
            return "inserted"

        _r, _ = _answer(None, [], claim=AsyncMock(side_effect=_claim))
        assert seen == [True]


class TestTheRaceHandlerIsNarrow:
    def test_a_unique_violation_is_still_a_lost_race(self):
        """Two answers to the SAME index: the UNIQUE arbitrates and the loser
        returns whatever won, `recorded: false`. #597 narrowed the handler but
        must not have closed this path."""
        rows = [{
            "attempt_id": "quiz1", "question_index": 0, "selected_index": 1,
            "is_correct": True, "time_ms": None, "confidence": None,
        }]
        reads = {"n": 0}

        def factory(name):
            mock = MagicMock()
            if name == "quiz_attempts":
                mock.select.return_value = [{
                    "id": "quiz1", "user_id": "user_andres",
                    "concept_node_id": "node1", "difficulty": "medium",
                    "questions_json": QUESTIONS,
                    "completed_at": None, "abandoned_at": None,
                }]
            elif name == "quiz_responses":
                # The idempotency pre-read misses (the winner had not landed
                # yet); the post-violation re-read finds the winning row.
                def _select(*_a, **_k):
                    reads["n"] += 1
                    return [] if reads["n"] == 1 else list(rows)
                mock.select.side_effect = _select
            else:
                mock.select.return_value = []
            return mock

        with (
            patch_quiz("table", side_effect=with_async_twins(factory)),
            patch.object(quiz_attempts, "arpc", AsyncMock(
                side_effect=pg_unique_violation("quiz_responses_attempt_question_key"))),
        ):
            r = client.post("/api/quiz/attempts/quiz1/answer", json={
                "question_index": 0, "selected_index": 1,
            })

        assert r.status_code == 200
        assert r.json()["recorded"] is False
        assert r.json()["is_correct"] is True
        assert reads["n"] == 2

    def test_any_other_failure_is_not_swallowed_as_a_lost_race(self):
        """The old handler was a bare `except Exception` followed by a re-read
        that 404s when it finds nothing, so a refused call, a 500 or a dropped
        connection surfaced as "we couldn't find that quiz". Now only a 23505
        is a race; anything else is the error it is."""
        with (
            patch_quiz("table", side_effect=with_async_twins(_factory([]))),
            patch.object(quiz_attempts, "arpc", AsyncMock(
                side_effect=RuntimeError("PostgREST is down"))),
        ):
            # TestClient re-raises what the handler raised, so the failure
            # reaching here IS the assertion: it is no longer converted into
            # a 404 by the race handler's empty re-read.
            with pytest.raises(RuntimeError, match="PostgREST is down"):
                client.post("/api/quiz/attempts/quiz1/answer", json={
                    "question_index": 0, "selected_index": 1,
                })


class TestTheMigrationShipsTheFunction:
    """The Python side is useless without the SQL side, and the SQL side is
    only reachable by name."""

    def test_the_claim_function_is_created_by_a_migration(self):
        from pathlib import Path

        sql = "\n".join(
            p.read_text(encoding="utf-8")
            for p in Path("db/migrations").glob("*.sql")
        )
        assert f"CREATE OR REPLACE FUNCTION public.{quiz_attempts.RESPONSE_CLAIM_FN}" in sql

    def test_it_is_not_executable_by_the_anon_or_authenticated_roles(self):
        """The frontend ships the anon key and PostgREST exposes every
        public-schema function at /rest/v1/rpc/<name>."""
        from pathlib import Path

        (migration,) = [
            p for p in Path("db/migrations").glob("*.sql")
            if f"CREATE OR REPLACE FUNCTION public.{quiz_attempts.RESPONSE_CLAIM_FN}"
            in p.read_text(encoding="utf-8")
        ]
        sql = migration.read_text(encoding="utf-8")
        assert "REVOKE ALL ON FUNCTION" in sql
        assert "'anon', 'authenticated'" in sql
        assert "GRANT EXECUTE ON FUNCTION" in sql and "service_role" in sql

    def test_the_claim_is_a_single_round_trip_through_the_function(self):
        """The route must not re-read the attempt around the claim: the whole
        point is that one statement decides, inside one transaction.

        The LOCK MODE is not asserted here. It was, by regex over the migration
        file — which is the pattern e75667c removes elsewhere on this branch,
        and it blessed FOR KEY SHARE, a mode that does NOT conflict with the
        plain non-key UPDATE both closers issue. A lock conflict is a property
        of two concurrent sessions, so it is tested where it can be observed:
        tests/integration/test_quiz_response_claim_db.py.
        """
        import inspect

        source = inspect.getsource(quiz_attempts.answer_question)
        assert quiz_attempts.RESPONSE_CLAIM_FN in source
        # No second read of the attempt after the claim returns.
        after = source.split(quiz_attempts.RESPONSE_CLAIM_FN, 1)[1]
        assert 'table("quiz_attempts")' not in after


def test_the_accepted_risk_comment_is_gone():
    """#591 shipped option 4 — accept the orphan — with an accepted-risk
    comment at the insert. The comment outliving the race would be worse than
    the race: the next reader would re-derive a decision that has been made."""
    import inspect

    source = inspect.getsource(quiz_attempts)
    assert "ACCEPTED RISK" not in source
