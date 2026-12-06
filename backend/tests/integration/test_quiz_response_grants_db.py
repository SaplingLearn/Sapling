"""A recorded answer's grade is the server's, against a real database.

The real-DB half of `20261206172843_quiz_responses_server_graded.sql`, and the
pin that keeps the grant and `services/quiz/attempts.py` from drifting apart
(the same job `test_the_attempt_insert_grant_is_the_list_the_code_checks` does
for `quiz_attempts`).

The migration revokes INSERT, UPDATE and DELETE on `quiz_responses` from
`authenticated` and drops the three write policies, because `is_correct` is
BOOLEAN NOT NULL and the server decides it: there is no column subset a
student's token could insert. SELECT and `quiz_responses_select_own` stay, so
a student still reads their own answers.

NOTE on the deploy-order guard: the revoke is skipped where the stored
`db_user_scope` configuration can resolve to `enforce` (see the migration's
DEPLOY ORDER). A stack configured that way makes these tests xfail rather than
fail — the migration deliberately changed nothing there.
"""
import json

import psycopg
import pytest

pytestmark = pytest.mark.integration

A, B = "qrg-user-a", "qrg-user-b"

_SEED = [
    "INSERT INTO schools (id, name, slug) VALUES ('qrg-school', 'QRG', 'qrg-school')",
    "INSERT INTO courses (id, school_id, course_code, course_name) "
    "VALUES ('qrg-course', 'qrg-school', 'QRG101', 'QRG probe')",
    f"INSERT INTO users (id, email) VALUES ('{A}', 'qrg-a@example.com'), ('{B}', 'qrg-b@example.com')",
    f"INSERT INTO graph_nodes (id, user_id, course_id, concept_name, mastery_score) VALUES "
    f"('qrg-node-a', '{A}', 'qrg-course', 'limits', 0.5), "
    f"('qrg-node-b', '{B}', 'qrg-course', 'limits', 0.5)",
    f"INSERT INTO quiz_attempts (id, user_id, concept_node_id, difficulty) VALUES "
    f"('qrg-quiz-a', '{A}', 'qrg-node-a', 'medium'), "
    f"('qrg-quiz-b', '{B}', 'qrg-node-b', 'medium')",
    # One answer already recorded, as the server would have written it.
    "INSERT INTO quiz_responses (id, attempt_id, question_index, selected_index, is_correct) "
    "VALUES ('qrg-resp-a', 'qrg-quiz-a', 0, 1, false)",
]


def _enforce_configured(conn) -> bool:
    row = conn.execute(
        """
        SELECT (EXISTS (SELECT 1 FROM public.feature_flags f
                         WHERE f.key = 'db_user_scope'
                           AND (f.default_variant = 'enforce'
                                OR (f.rollout_percent > 0 AND f.rollout_variant = 'enforce')))
             OR EXISTS (SELECT 1 FROM public.feature_flag_targets t
                         WHERE t.flag_key = 'db_user_scope' AND t.variant = 'enforce')) AS yes
        """
    ).fetchone()
    return bool(row and row["yes"])


@pytest.fixture
def world(db_conn):
    if "authenticated" not in {r["rolname"] for r in db_conn.execute(
            "SELECT rolname FROM pg_roles WHERE rolname = 'authenticated'").fetchall()}:
        pytest.fail("no authenticated role; is this Supabase?")
    if _enforce_configured(db_conn):
        pytest.xfail("db_user_scope can resolve to enforce: the revoke was skipped "
                     "(see DEPLOY ORDER in 20261206172843)")
    with db_conn.transaction() as tx:
        for stmt in _SEED:
            db_conn.execute(stmt)
        yield db_conn
        raise psycopg.Rollback(tx)


def _as(conn, sub: str) -> None:
    conn.execute("SET LOCAL ROLE authenticated")
    conn.execute("SELECT set_config('request.jwt.claims', %s, true)", (json.dumps(
        {"iss": "sapling-api", "sub": sub, "role": "authenticated", "aud": "authenticated"}),))


def _as_service(conn) -> None:
    conn.execute("RESET ROLE")
    conn.execute("SELECT set_config('request.jwt.claims', '', true)")


def _try(conn, sql: str) -> tuple[list, str | None]:
    try:
        with conn.transaction():
            cur = conn.execute(sql)
            rows = cur.fetchall() if cur.description else []
    except psycopg.Error as e:
        return [], e.sqlstate
    return rows, None


DENIED = "42501"


def test_a_student_cannot_record_an_answer_at_all(world):
    # Before 20261206172843 the owner's token could INSERT its own responses,
    # is_correct included: a student could record their answers as correct and
    # the score, mastery and XP computed from them would follow.
    _as(world, A)
    for row in (
        # Their own attempt, graded correct.
        "(id, attempt_id, question_index, selected_index, is_correct) "
        "VALUES ('qrg-x1', 'qrg-quiz-a', 1, 0, true)",
        # Their own attempt, honestly graded: still refused — the grade is not
        # theirs to write, so no row is.
        "(id, attempt_id, question_index, selected_index, is_correct) "
        "VALUES ('qrg-x2', 'qrg-quiz-a', 2, 0, false)",
        # A classmate's attempt.
        "(id, attempt_id, question_index, selected_index, is_correct) "
        "VALUES ('qrg-x3', 'qrg-quiz-b', 0, 0, true)",
    ):
        _, err = _try(world, f"INSERT INTO quiz_responses {row}")
        assert err == DENIED, row


def test_a_student_cannot_regrade_or_erase_a_recorded_answer(world):
    # UPDATE and DELETE had no caller in any role: one response per
    # (attempt, question), no revision. A token holding either is the same
    # finding with more steps.
    _as(world, A)
    for stmt in (
        "UPDATE quiz_responses SET is_correct = true WHERE id = 'qrg-resp-a' RETURNING id",
        "UPDATE quiz_responses SET selected_index = 0 WHERE id = 'qrg-resp-a' RETURNING id",
        "DELETE FROM quiz_responses WHERE id = 'qrg-resp-a' RETURNING id",
    ):
        _, err = _try(world, stmt)
        assert err == DENIED, stmt
    _as_service(world)
    row = world.execute(
        "SELECT is_correct, selected_index FROM quiz_responses WHERE id = 'qrg-resp-a'").fetchone()
    assert (row["is_correct"], row["selected_index"]) == (False, 1)


def test_a_student_still_reads_their_own_answers_and_not_a_classmates(world):
    # quiz_responses_select_own is deliberately untouched: quiz history, the
    # resume payload, the derived-status activity read and submit's
    # recorded-rows read are all this SELECT.
    _as(world, A)
    rows, err = _try(world, "SELECT id FROM quiz_responses")
    assert (err, [r["id"] for r in rows]) == (None, ["qrg-resp-a"])
    _as(world, B)
    rows, err = _try(world, "SELECT id FROM quiz_responses")
    assert (err, rows) == (None, [])


def test_the_service_role_records_the_answer_as_before(world):
    # services/quiz/attempts.py::_ainsert_response, which is where every
    # request-path write of this table now runs.
    _as_service(world)
    rows, err = _try(
        world,
        "INSERT INTO quiz_responses (id, attempt_id, question_index, selected_index, is_correct) "
        "VALUES ('qrg-svc', 'qrg-quiz-a', 3, 1, true) RETURNING id",
    )
    assert (err, len(rows)) == (None, 1)


def test_the_seeders_can_still_record_answers_on_a_completed_attempt(world):
    # The admin seeder, the account copy and the local seeds all insert
    # responses for COMPLETED attempts (which is why #597's open-attempt guard
    # is a function, not a trigger). This file adds no trigger, so that holds.
    _as_service(world)
    world.execute("UPDATE quiz_attempts SET completed_at = now(), score = 1, total = 2 "
                  "WHERE id = 'qrg-quiz-a'")
    rows, err = _try(
        world,
        "INSERT INTO quiz_responses (id, attempt_id, question_index, selected_index, is_correct) "
        "VALUES ('qrg-seed', 'qrg-quiz-a', 4, 1, true) RETURNING id",
    )
    assert (err, len(rows)) == (None, 1)


def test_authenticated_holds_select_alone_on_the_table(world):
    privs = sorted(r["privilege_type"] for r in world.execute(
        "SELECT privilege_type FROM information_schema.role_table_grants "
        "WHERE grantee = 'authenticated' AND table_schema = 'public' "
        "AND table_name = 'quiz_responses'").fetchall())
    assert privs == ["SELECT"], privs
    # REVOKE at table level also clears column-level grants of the privilege.
    cols = [r["attname"] for r in world.execute(
        "SELECT a.attname FROM pg_attribute a WHERE a.attrelid = 'public.quiz_responses'::regclass "
        "AND a.attnum > 0 AND NOT a.attisdropped "
        "AND has_column_privilege('authenticated', a.attrelid, a.attnum, 'INSERT')").fetchall()]
    assert cols == [], cols


def test_only_the_owner_scoped_select_policy_is_left(world):
    policies = sorted((r["policyname"], r["cmd"]) for r in world.execute(
        "SELECT policyname, cmd FROM pg_policies "
        "WHERE schemaname = 'public' AND tablename = 'quiz_responses'").fetchall())
    assert policies == [("quiz_responses_select_own", "SELECT")], policies


def test_the_code_names_the_server_decided_column_the_grant_closed(world):
    # The two halves that must agree: the column the server writes, and the
    # fact that no INSERT privilege is left for it.
    from services.quiz.attempts import RESPONSE_SERVER_COLUMNS

    for col in RESPONSE_SERVER_COLUMNS:
        granted = world.execute(
            "SELECT has_column_privilege('authenticated', 'public.quiz_responses', %s, 'INSERT') "
            "AS yes", (col,)).fetchone()["yes"]
        assert granted is False, f"authenticated may still INSERT {col}"
