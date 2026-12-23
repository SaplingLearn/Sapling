"""The learning system's server-only columns, at the database level.

Pins the 20261206190000_learning_system_server_only_columns unit of
20261206174653_learning_system.sql the way PostgREST runs a student's request
under `db_user_scope=enforce`: `SET LOCAL ROLE authenticated` plus the
backend-minted claims. A student's token can no longer INSERT or UPDATE
`sessions.loop_state`/`loop_state_rev`/`close_json`/`close_phase`/
`loop_brief`/`plan_id`, `messages.activity_json` or
`documents.check_items_status`/`check_items_at`, even on its own rows; what it
still writes (a session's start, rename and end, a message without a trail)
works; and the service role writes the locked columns.

Every test seeds its own `soc-*` rows as `postgres` inside one transaction
that is always rolled back.
"""
import psycopg
import pytest

from tests.integration.test_rls_policies_db import DENIED, _api, _as, _as_owner, _as_service, _try

pytestmark = pytest.mark.integration

A = "soc-user-a"

_SEED = [
    "INSERT INTO schools (id, name, slug) VALUES ('soc-school', 'server columns probe', 'soc-school')",
    "INSERT INTO courses (id, school_id, course_code, course_name) "
    "VALUES ('soc-course', 'soc-school', 'SOC101', 'server columns probe')",
    "INSERT INTO terms (id, term, year, label, start_date, end_date, sort_key) "
    "VALUES ('soc-term', 'Fall', 2098, 'soc Fall 2098', '2098-09-01', '2098-12-20', 2098999)",
    "INSERT INTO course_offerings (id, course_id, term_id, section) "
    "VALUES ('soc-off', 'soc-course', 'soc-term', 'soc-1')",
    f"INSERT INTO users (id, email) VALUES ('{A}', 'soc-a@example.com')",
    f"INSERT INTO enrollments (id, user_id, offering_id) VALUES ('soc-enr-a', '{A}', 'soc-off')",
    f"INSERT INTO sessions (id, user_id, mode, topic) VALUES ('soc-sess-a', '{A}', 'socratic', 'loops')",
    "INSERT INTO messages (id, session_id, role, content) "
    "VALUES ('00000000-0000-4000-8000-00000000c0a1', 'soc-sess-a', 'assistant', 'sealed')",
    f"INSERT INTO documents (id, user_id, offering_id, file_name, category) "
    f"VALUES ('soc-doc-a', '{A}', 'soc-off', 'a.pdf', 'other')",
]
MSG = "00000000-0000-4000-8000-00000000c0a1"


@pytest.fixture
def world(db_conn):
    if not db_conn.execute("SELECT 1 FROM pg_roles WHERE rolname = 'authenticated'").fetchone():
        pytest.fail("no authenticated role; is this Supabase?")
    with db_conn.transaction() as tx:
        for stmt in _SEED:
            db_conn.execute(stmt)
        yield db_conn
        raise psycopg.Rollback(tx)


LOCKED_UPDATES = [
    "UPDATE sessions SET loop_state = '{\"phase\": \"close\"}'::jsonb WHERE id = 'soc-sess-a'",
    "UPDATE sessions SET loop_state_rev = loop_state_rev + 1 WHERE id = 'soc-sess-a'",
    "UPDATE sessions SET close_json = 'forged', close_phase = 'close' WHERE id = 'soc-sess-a'",
    "UPDATE sessions SET loop_brief = 'forged' WHERE id = 'soc-sess-a'",
    "UPDATE sessions SET plan_id = NULL WHERE id = 'soc-sess-a'",
    f"UPDATE messages SET activity_json = 'forged' WHERE id = '{MSG}'",
    f"UPDATE messages SET image_ids = ARRAY['a-classmates'] WHERE id = '{MSG}'",
    "UPDATE documents SET check_items_status = 'done', check_items_at = now() WHERE id = 'soc-doc-a'",
]

LOCKED_INSERTS = [
    f"INSERT INTO sessions (id, user_id, mode, topic, loop_state) "
    f"VALUES ('soc-sess-new', '{A}', 'socratic', 't', '{{}}'::jsonb)",
    f"INSERT INTO sessions (id, user_id, mode, topic, close_json) VALUES ('soc-sess-new', '{A}', 'socratic', 't', 'x')",
    "INSERT INTO messages (session_id, role, content, activity_json) "
    "VALUES ('soc-sess-a', 'assistant', 'x', 'forged')",
    "INSERT INTO messages (session_id, role, content, image_ids) "
    "VALUES ('soc-sess-a', 'user', 'x', ARRAY['a-classmates'])",
    f"INSERT INTO documents (id, user_id, offering_id, file_name, category, check_items_status) "
    f"VALUES ('soc-doc-new', '{A}', 'soc-off', 'b.pdf', 'other', 'done')",
]


@pytest.mark.parametrize("sql", LOCKED_UPDATES)
def test_the_students_token_cannot_update_a_server_column_of_its_own_row(world, sql):
    _as(world, _api(A))
    assert _try(world, sql)[1] == DENIED


@pytest.mark.parametrize("sql", LOCKED_INSERTS)
def test_the_students_token_cannot_insert_a_server_column(world, sql):
    _as(world, _api(A))
    assert _try(world, sql)[1] == DENIED


def test_what_the_student_still_writes_works(world):
    _as(world, _api(A))
    rows, err = _try(world, "UPDATE sessions SET topic = 'renamed', ended_at = now(), summary_json = 's' "
                            "WHERE id = 'soc-sess-a' RETURNING id")
    assert (err, len(rows)) == (None, 1)
    rows, err = _try(world, f"INSERT INTO sessions (id, user_id, mode, topic, offering_id) "
                            f"VALUES ('soc-sess-b', '{A}', 'socratic', 't', NULL) RETURNING id")
    assert (err, len(rows)) == (None, 1)
    rows, err = _try(world, "INSERT INTO messages (session_id, role, content, graph_update_json, document_ids) "
                            "VALUES ('soc-sess-a', 'user', 'x', NULL, ARRAY['soc-doc-a']) RETURNING id")
    assert (err, len(rows)) == (None, 1)
    rows, err = _try(world, "UPDATE documents SET file_name = 'b.pdf' WHERE id = 'soc-doc-a' RETURNING id")
    assert (err, len(rows)) == (None, 1)


def test_the_service_role_writes_the_server_columns(world):
    _as_service(world)
    for sql in LOCKED_UPDATES:
        assert _try(world, sql)[1] is None, sql
    _as_owner(world)
    row = world.execute("SELECT loop_state_rev, loop_brief FROM sessions WHERE id = 'soc-sess-a'").fetchone()
    assert row["loop_state_rev"] == 1 and row["loop_brief"] == "forged"
