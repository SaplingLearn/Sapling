"""`insert_quiz_response_if_attempt_open` against a real database (#597).

The hermetic suite cannot test a row lock: it mocks PostgREST, and a lock
conflict is a property of two concurrent Postgres sessions. The hermetic test
for this function asserted the lock MODE by regex over the migration file,
which is both the anti-pattern commit e75667c removes elsewhere on this branch
and — as an independent review of the branch found — blessed the wrong mode.
FOR KEY SHARE conflicts with FOR UPDATE *only*, while both closers of an
attempt (`/abandon`, `/submit`) issue a plain UPDATE of a non-key column and so
take FOR NO KEY UPDATE. The text test passed while the race stayed open.

So the mode is tested here, by its behaviour: a closer must BLOCK while the
claim holds the row, and a closer that got there first must win.
"""
from __future__ import annotations

import os

import psycopg
import pytest
from psycopg.rows import dict_row

from services.quiz.attempts import RESPONSE_CLAIM_FN

USER = "user_claim_597"
ATTEMPT = "claim-597-attempt"

SEED = [
    f"INSERT INTO users (id, email) VALUES ('{USER}', 'claim597@example.com')",
    f"INSERT INTO quiz_attempts (id, user_id, concept_node_id, difficulty, questions_json) "
    f"VALUES ('{ATTEMPT}', '{USER}', 'claim-597-node', 'medium', '\"sealed\"')",
]


@pytest.fixture
def attempt(db_conn):
    for stmt in SEED:
        db_conn.execute(stmt)
    yield ATTEMPT


@pytest.fixture
def other_conn(db_conn):
    """A second, independent session. Depends on db_conn, whose fixture has
    already refused a non-local SUPABASE_DB_URL."""
    conn = psycopg.connect(os.environ["SUPABASE_DB_URL"], autocommit=True,
                           row_factory=dict_row)
    try:
        yield conn
    finally:
        conn.close()


def _claim(conn, attempt_id: str, index: int = 0) -> str:
    row = conn.execute(
        f"SELECT public.{RESPONSE_CLAIM_FN}"
        "(%s, %s, %s, %s, %s, %s, %s, %s) AS outcome",
        (attempt_id, USER, index, 1, True, 1200, 0.5, None),
    ).fetchone()
    return row["outcome"]


def test_an_open_attempt_records_the_response(db_conn, attempt):
    assert _claim(db_conn, attempt) == "inserted"
    assert db_conn.execute(
        "SELECT count(*) AS n FROM quiz_responses WHERE attempt_id = %s", (attempt,),
    ).fetchone()["n"] == 1


def test_a_closer_blocks_while_the_claim_holds_the_row(db_conn, other_conn, attempt):
    """The lock mode's whole job, and what FOR KEY SHARE did NOT do.

    While the claim's transaction is open, `/abandon`'s UPDATE must wait. Under
    FOR KEY SHARE it sailed through, the claim never re-read the row, and the
    INSERT recorded a response on an attempt that was closed in between — the
    exact orphan #597 is about.
    """
    other_conn.execute("SET lock_timeout = '1s'")  # fail fast rather than hang
    with db_conn.transaction():
        assert _claim(db_conn, attempt) == "inserted"
        with pytest.raises(psycopg.errors.LockNotAvailable):
            other_conn.execute(
                "UPDATE quiz_attempts SET abandoned_at = now() WHERE id = %s", (attempt,),
            )


def test_a_closer_that_got_there_first_wins(db_conn, other_conn, attempt):
    """READ COMMITTED re-reads the committed row version (EvalPlanQual), so the
    stamps the function tests are the winner's and the refusal is correct."""
    other_conn.execute(
        "UPDATE quiz_attempts SET abandoned_at = now() WHERE id = %s", (attempt,),
    )
    assert _claim(db_conn, attempt) == "abandoned"
    assert db_conn.execute(
        "SELECT count(*) AS n FROM quiz_responses WHERE attempt_id = %s", (attempt,),
    ).fetchone()["n"] == 0


def test_a_completed_attempt_is_refused(db_conn, attempt):
    db_conn.execute(
        "UPDATE quiz_attempts SET completed_at = now() WHERE id = %s", (attempt,),
    )
    assert _claim(db_conn, attempt) == "completed"


def test_another_owner_is_refused_inside_the_function(db_conn, attempt):
    row = db_conn.execute(
        f"SELECT public.{RESPONSE_CLAIM_FN}"
        "(%s, %s, %s, %s, %s, %s, %s, %s) AS outcome",
        (attempt, "user_someone_else", 0, 1, True, 1200, 0.5, None),
    ).fetchone()
    assert row["outcome"] == "not_owner"


def test_a_missing_attempt_is_not_found(db_conn):
    assert _claim(db_conn, "claim-597-no-such-attempt") == "not_found"
