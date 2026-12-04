"""The schema-hardening follow-up migrations, against real Postgres.

Two files: the drop of the dead columns and `canopy_active_users()`, and the
enrollment school rule with the leftover CHECKs and NOT NULLs. Their hermetic
twins (tests/test_schema_hardening_drop_dead_schema.py,
tests/test_schema_hardening_enrollment_school.py) pin the guards in the files'
text; this proves what they do to a database.

The database under test has both applied already, so a test first puts the
schema back to its earlier shape, all inside one rolled-back transaction:
nothing persists.
"""
import json
import pathlib

import pytest

pytestmark = pytest.mark.integration

_MIG_DIR = pathlib.Path(__file__).resolve().parents[2] / "db" / "migrations"
DROPS = next(_MIG_DIR.glob("*_schema_hardening_drop_dead_schema.sql"))
SCHOOL = next(_MIG_DIR.glob("*_schema_hardening_enrollment_school.sql"))

DENIED = "42501"

_DEAD_COLUMNS = (
    ("course_offerings", "syllabus_url", "text"),
    ("documents", "flashcards", "jsonb"),
    ("offering_concept_stats", "effective_explanations", "text[] NOT NULL DEFAULT '{}'"),
)

# (table, column) the second file makes NOT NULL.
_NOT_NULL = (
    ("users", "created_at"), ("rooms", "created_at"), ("rooms", "updated_at"),
    ("room_messages", "created_at"), ("room_members", "joined_at"),
    ("user_roles", "granted_at"), ("user_cosmetics", "unlocked_at"),
    ("achievements", "created_at"),
    ("achievement_triggers", "achievement_id"), ("cosmetics", "created_at"),
    ("cosmetics", "type"), ("course_offerings", "created_at"),
    ("course_chunks", "created_at"), ("email_sends", "created_at"),
    ("email_broadcasts", "created_at"), ("email_suppressions", "created_at"),
    ("email_alert_suppressions", "created_at"),
)
_CHECKS = (
    ("offering_concept_stats", "offering_concept_stats_counts_check"),
    ("offering_summary", "offering_summary_student_count_check"),
)


# ── helpers ─────────────────────────────────────────────────────────────────


class _Warnings:
    """The WARNINGs a block of SQL raised, as db.migrate would print them."""

    def __init__(self, conn):
        self._conn, self.messages = conn, []

    def _on_notice(self, diagnostic):
        if (diagnostic.severity_nonlocalized or "").upper() == "WARNING":
            self.messages.append(diagnostic.message_primary or "")

    def __enter__(self):
        self._conn.add_notice_handler(self._on_notice)
        return self

    def __exit__(self, *exc):
        self._conn.remove_notice_handler(self._on_notice)


def _apply(conn, path) -> list[str]:
    with _Warnings(conn) as warnings:
        conn.execute(path.read_text(encoding="utf-8"))
    return warnings.messages


def _about(messages: list[str], *fragments: str) -> bool:
    return any(all(f in m for f in fragments) for m in messages)


def _has_column(conn, table: str, column: str) -> bool:
    return conn.execute(
        "SELECT 1 AS x FROM information_schema.columns WHERE table_schema = 'public'"
        " AND table_name = %s AND column_name = %s", (table, column)).fetchone() is not None


def _has_function(conn) -> bool:
    return conn.execute(
        "SELECT to_regprocedure('public.canopy_active_users()') AS f").fetchone()["f"] is not None


def _not_null(conn, table: str, column: str) -> bool:
    return conn.execute(
        "SELECT attnotnull FROM pg_attribute WHERE attrelid = %s::regclass AND attname = %s",
        (f"public.{table}", column)).fetchone()["attnotnull"]


def _constraints(conn, table: str) -> dict[str, bool]:
    rows = conn.execute(
        "SELECT conname, convalidated FROM pg_constraint WHERE conrelid = %s::regclass",
        (f"public.{table}",)).fetchall()
    return {r["conname"]: r["convalidated"] for r in rows}


def _sqlstate(conn, sql: str) -> str | None:
    """Run one statement in a savepoint: None on success, else its SQLSTATE."""
    import psycopg

    try:
        with conn.transaction():
            conn.execute(sql)
    except psycopg.Error as e:
        return e.sqlstate
    return None


def _as(conn, user_id: str) -> None:
    """Become `authenticated` with the backend's per-user token claims."""
    conn.execute("SET LOCAL ROLE authenticated")
    conn.execute(
        "SELECT set_config('request.jwt.claims', %s, true)",
        (json.dumps({"sub": user_id, "role": "authenticated", "iss": "sapling-api"}),))


def _as_owner(conn) -> None:
    conn.execute("RESET ROLE")
    conn.execute("SELECT set_config('request.jwt.claims', '', true)")


def _restore_dead_schema(conn) -> None:
    """The three columns and the function, back as they were before the drop."""
    for table, column, kind in _DEAD_COLUMNS:
        conn.execute(f"ALTER TABLE public.{table} ADD COLUMN IF NOT EXISTS {column} {kind}")
    conn.execute(
        "CREATE OR REPLACE FUNCTION public.canopy_active_users() RETURNS jsonb"
        " LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT '{}'::jsonb $$")


def _world(conn) -> None:
    """Three schools and two courses with none; five students; nobody enrolled."""
    for statement in (
        "INSERT INTO schools (id, name, slug) VALUES ('sfu-a', 'sfu A', 'sfu-a'),"
        " ('sfu-b', 'sfu B', 'sfu-b'), ('sfu-c', 'sfu C', 'sfu-c')",
        "INSERT INTO terms (id, term, year, label, start_date, end_date, sort_key)"
        " VALUES ('sfu-term', 'Winter', 2095, 'sfu Winter 2095', '2095-01-05', '2095-03-20', 2095001)",
        "INSERT INTO courses (id, school_id, course_code, course_name) VALUES"
        " ('sfu-ca1', 'sfu-a', 'SFUA1', 'a1'), ('sfu-ca2', 'sfu-a', 'SFUA2', 'a2'),"
        " ('sfu-cb1', 'sfu-b', 'SFUB1', 'b1'), ('sfu-cc1', 'sfu-c', 'SFUC1', 'c1'),"
        " ('sfu-cn1', NULL, 'SFUN1', 'n1'), ('sfu-cn2', NULL, 'SFUN2', 'n2')",
        "INSERT INTO course_offerings (id, course_id, term_id, section) VALUES"
        " ('sfu-oa1', 'sfu-ca1', 'sfu-term', 'sfu'), ('sfu-oa2', 'sfu-ca2', 'sfu-term', 'sfu'),"
        " ('sfu-ob1', 'sfu-cb1', 'sfu-term', 'sfu'), ('sfu-oc1', 'sfu-cc1', 'sfu-term', 'sfu'),"
        " ('sfu-on1', 'sfu-cn1', 'sfu-term', 'sfu'), ('sfu-on2', 'sfu-cn2', 'sfu-term', 'sfu')",
        "INSERT INTO users (id, email) VALUES ('sfu-u1', 'sfu-u1@example.com'),"
        " ('sfu-u2', 'sfu-u2@example.com'), ('sfu-u3', 'sfu-u3@example.com'),"
        " ('sfu-u4', 'sfu-u4@example.com'), ('sfu-u5', 'sfu-u5@example.com')",
    ):
        conn.execute(statement)


def _enroll(enrollment_id: str, user_id: str, offering_id: str) -> str:
    return ("INSERT INTO enrollments (id, user_id, offering_id)"
            f" VALUES ('{enrollment_id}', '{user_id}', '{offering_id}')")


# ── the drop ────────────────────────────────────────────────────────────────


def test_the_dead_columns_and_the_function_are_gone(db_conn):
    for table, column, _ in _DEAD_COLUMNS:
        assert not _has_column(db_conn, table, column), (table, column)
    assert not _has_function(db_conn)
    # The one left for a later release, with its reason in the file's header.
    assert _has_column(db_conn, "sessions", "name")
    with db_conn.transaction(force_rollback=True):
        assert _apply(db_conn, DROPS) == []          # re-runnable on its own result


def test_empty_columns_are_dropped_and_a_column_grant_does_not_stand_in_the_way(db_conn):
    with db_conn.transaction(force_rollback=True):
        _restore_dead_schema(db_conn)
        # 20261108094129 granted the student's token UPDATE on this column.
        db_conn.execute("GRANT INSERT (flashcards), UPDATE (flashcards) ON public.documents TO authenticated")
        _world(db_conn)
        # "No value" for the jsonb column: NULL, JSON null, [] and {}.
        db_conn.execute(
            "INSERT INTO documents (id, user_id, offering_id, file_name, category, flashcards) VALUES"
            " ('sfu-d1', 'sfu-u1', 'sfu-oa1', 'a.pdf', 'other', NULL),"
            " ('sfu-d2', 'sfu-u1', 'sfu-oa1', 'b.pdf', 'other', 'null'),"
            " ('sfu-d3', 'sfu-u1', 'sfu-oa1', 'c.pdf', 'other', '[]'),"
            " ('sfu-d4', 'sfu-u1', 'sfu-oa1', 'd.pdf', 'other', '{}')")
        db_conn.execute(
            "INSERT INTO offering_concept_stats (offering_id, concept_name) VALUES ('sfu-oa1', 'limits')")

        assert _apply(db_conn, DROPS) == []

        for table, column, _ in _DEAD_COLUMNS:
            assert not _has_column(db_conn, table, column), (table, column)
        assert not _has_function(db_conn)
        # Rows are untouched; only the column went.
        assert db_conn.execute(
            "SELECT count(*) AS n FROM documents WHERE id LIKE 'sfu-d%'").fetchone()["n"] == 4


def test_a_column_that_holds_a_value_or_has_a_dependent_is_kept_with_a_warning(db_conn):
    with db_conn.transaction(force_rollback=True):
        _restore_dead_schema(db_conn)
        _world(db_conn)
        db_conn.execute("UPDATE course_offerings SET syllabus_url = 'https://x.test/s.pdf' WHERE id = 'sfu-oa1'")
        db_conn.execute(
            "INSERT INTO documents (id, user_id, offering_id, file_name, category, flashcards)"
            " VALUES ('sfu-d1', 'sfu-u1', 'sfu-oa1', 'a.pdf', 'other', '[{\"front\": \"f\"}]')")
        # No value anywhere, but an index somebody added by hand depends on it.
        db_conn.execute(
            "CREATE INDEX sfu_expl_idx ON public.offering_concept_stats (effective_explanations)")
        # Something still calls the function.
        db_conn.execute(
            "CREATE FUNCTION public.sfu_caller() RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''"
            " AS $$ SELECT public.canopy_active_users() $$")

        warnings = _apply(db_conn, DROPS)

        assert _about(warnings, "course_offerings.syllabus_url", "NOT dropped", "1 row")
        assert _about(warnings, "documents.flashcards", "NOT dropped", "1 row")
        assert _about(warnings, "offering_concept_stats.effective_explanations", "NOT dropped")
        assert _about(warnings, "canopy_active_users", "NOT dropped", "sfu_caller")
        for table, column, _ in _DEAD_COLUMNS:
            assert _has_column(db_conn, table, column), (table, column)
        assert _has_function(db_conn)
        # Nothing was lost.
        assert db_conn.execute(
            "SELECT syllabus_url FROM course_offerings WHERE id = 'sfu-oa1'"
        ).fetchone()["syllabus_url"] == "https://x.test/s.pdf"

        # Once the values and the dependents are gone, the same file finishes.
        db_conn.execute("UPDATE course_offerings SET syllabus_url = NULL")
        db_conn.execute("UPDATE documents SET flashcards = NULL")
        db_conn.execute("DROP INDEX public.sfu_expl_idx")
        db_conn.execute("DROP FUNCTION public.sfu_caller()")
        assert _apply(db_conn, DROPS) == []
        for table, column, _ in _DEAD_COLUMNS:
            assert not _has_column(db_conn, table, column), (table, column)
        assert not _has_function(db_conn)


# ── one school per account ──────────────────────────────────────────────────


def test_a_students_token_cannot_enroll_at_a_second_school(db_conn):
    with db_conn.transaction(force_rollback=True):
        _world(db_conn)
        _as(db_conn, "sfu-u1")
        # The first enrollment fixes the school; the same school is fine.
        assert _sqlstate(db_conn, _enroll("sfu-e1", "sfu-u1", "sfu-oa1")) is None
        assert _sqlstate(db_conn, _enroll("sfu-e2", "sfu-u1", "sfu-oa2")) is None
        # School A, then school B: refused.
        assert _sqlstate(db_conn, _enroll("sfu-e3", "sfu-u1", "sfu-ob1")) == DENIED
        # Moving a held enrollment onto another school's offering: refused.
        assert _sqlstate(
            db_conn, "UPDATE enrollments SET offering_id = 'sfu-ob1' WHERE id = 'sfu-e2'") == DENIED
        # Everything that is not a move across schools still works.
        assert _sqlstate(db_conn, "UPDATE enrollments SET color = '#fff' WHERE id = 'sfu-e2'") is None
        assert _sqlstate(
            db_conn, "UPDATE enrollments SET offering_id = 'sfu-oa2' WHERE id = 'sfu-e2'") is None
        assert _sqlstate(
            db_conn, _enroll("sfu-e9", "sfu-u1", "sfu-oa2")
            + " ON CONFLICT (user_id, offering_id) DO NOTHING") is None
        # An offering that does not exist is the foreign key's to refuse.
        assert _sqlstate(db_conn, _enroll("sfu-e5", "sfu-u1", "sfu-nope")) == "23503"
        _as_owner(db_conn)
        assert db_conn.execute(
            "SELECT array_agg(offering_id ORDER BY offering_id) AS o FROM enrollments"
            " WHERE user_id = 'sfu-u1'").fetchone()["o"] == ["sfu-oa1", "sfu-oa2"]


def test_one_statement_cannot_enroll_a_new_account_at_two_schools(db_conn):
    with db_conn.transaction(force_rollback=True):
        _world(db_conn)
        _as(db_conn, "sfu-u2")
        assert _sqlstate(
            db_conn,
            "INSERT INTO enrollments (id, user_id, offering_id) VALUES"
            " ('sfu-e1', 'sfu-u2', 'sfu-oa1'), ('sfu-e2', 'sfu-u2', 'sfu-ob1')") == DENIED
        # An account's only enrollment at a school may move: it is the first again.
        assert _sqlstate(db_conn, _enroll("sfu-e1", "sfu-u2", "sfu-ob1")) is None
        assert _sqlstate(
            db_conn, "UPDATE enrollments SET offering_id = 'sfu-oa1' WHERE id = 'sfu-e1'") is None


def test_a_course_with_no_school_is_joinable_from_any_school(db_conn):
    """School A, then a schoolless course: allowed. The mixed catalog (some
    courses with a school, some without) must not refuse a real student."""
    with db_conn.transaction(force_rollback=True):
        _world(db_conn)
        _as(db_conn, "sfu-u1")
        assert _sqlstate(db_conn, _enroll("sfu-e1", "sfu-u1", "sfu-oa1")) is None
        assert _sqlstate(db_conn, _enroll("sfu-e2", "sfu-u1", "sfu-on1")) is None
        assert _sqlstate(db_conn, _enroll("sfu-e3", "sfu-u1", "sfu-on2")) is None
        # A held enrollment may move onto a schoolless offering, and back to
        # the account's school; never to another school.
        assert _sqlstate(db_conn, _enroll("sfu-e4", "sfu-u1", "sfu-oa2")) is None
        _as_owner(db_conn)
        db_conn.execute("DELETE FROM enrollments WHERE id = 'sfu-e3'")
        _as(db_conn, "sfu-u1")
        assert _sqlstate(
            db_conn, "UPDATE enrollments SET offering_id = 'sfu-on2' WHERE id = 'sfu-e4'") is None
        assert _sqlstate(
            db_conn, "UPDATE enrollments SET offering_id = 'sfu-ob1' WHERE id = 'sfu-e4'") == DENIED
        assert _sqlstate(
            db_conn, "UPDATE enrollments SET offering_id = 'sfu-oa2' WHERE id = 'sfu-e4'") is None


def test_a_course_with_no_school_does_not_fix_the_accounts_school(db_conn):
    """Schoolless, then school A: allowed. Schoolless + A, then B: refused."""
    with db_conn.transaction(force_rollback=True):
        _world(db_conn)
        _as(db_conn, "sfu-u3")
        assert _sqlstate(db_conn, _enroll("sfu-e1", "sfu-u3", "sfu-on1")) is None
        assert _sqlstate(db_conn, _enroll("sfu-e2", "sfu-u3", "sfu-on2")) is None
        assert _sqlstate(db_conn, _enroll("sfu-e3", "sfu-u3", "sfu-oa1")) is None   # fixes A
        assert _sqlstate(db_conn, _enroll("sfu-e4", "sfu-u3", "sfu-ob1")) == DENIED
        assert _sqlstate(db_conn, _enroll("sfu-e5", "sfu-u3", "sfu-oa2")) is None
        # The schoolless enrollment cannot be moved onto another school either.
        assert _sqlstate(
            db_conn, "UPDATE enrollments SET offering_id = 'sfu-ob1' WHERE id = 'sfu-e1'") == DENIED


def test_one_statement_may_mix_a_schoolless_course_with_one_school(db_conn):
    with db_conn.transaction(force_rollback=True):
        _world(db_conn)
        _as(db_conn, "sfu-u2")
        assert _sqlstate(
            db_conn,
            "INSERT INTO enrollments (id, user_id, offering_id) VALUES"
            " ('sfu-e1', 'sfu-u2', 'sfu-on1'), ('sfu-e2', 'sfu-u2', 'sfu-oa1'),"
            " ('sfu-e3', 'sfu-u2', 'sfu-on2')") is None
        assert _sqlstate(
            db_conn,
            "INSERT INTO enrollments (id, user_id, offering_id) VALUES"
            " ('sfu-e4', 'sfu-u2', 'sfu-oa2'), ('sfu-e5', 'sfu-u2', 'sfu-ob1')") == DENIED


def test_an_account_that_already_spans_schools_keeps_both_and_gains_no_third(db_conn):
    with db_conn.transaction(force_rollback=True):
        _world(db_conn)
        # Rows from before the rule (written here by the owner, as they were then).
        db_conn.execute(_enroll("sfu-e1", "sfu-u4", "sfu-oa1"))
        db_conn.execute(_enroll("sfu-e2", "sfu-u4", "sfu-ob1"))
        _as(db_conn, "sfu-u4")
        assert _sqlstate(db_conn, _enroll("sfu-e3", "sfu-u4", "sfu-oa2")) is None
        assert _sqlstate(db_conn, "UPDATE enrollments SET nickname = 'x' WHERE id = 'sfu-e2'") is None
        assert _sqlstate(db_conn, _enroll("sfu-e4", "sfu-u4", "sfu-on1")) is None   # no school: anyone
        assert _sqlstate(db_conn, _enroll("sfu-e5", "sfu-u4", "sfu-oc1")) == DENIED  # a third school


def test_the_service_role_is_not_held_to_the_school_rule(db_conn):
    """The admin account seeder and the account copy write with the service
    key; they land rows another environment, or a sample school, decided."""
    with db_conn.transaction(force_rollback=True):
        _world(db_conn)
        assert _sqlstate(db_conn, _enroll("sfu-e1", "sfu-u5", "sfu-oa1")) is None
        assert _sqlstate(db_conn, _enroll("sfu-e2", "sfu-u5", "sfu-ob1")) is None
        have = {r["rolname"] for r in db_conn.execute(
            "SELECT rolname FROM pg_roles WHERE rolname = 'service_role'").fetchall()}
        if have:
            db_conn.execute("SET LOCAL ROLE service_role")
            db_conn.execute(
                "SELECT set_config('request.jwt.claims', %s, true)",
                (json.dumps({"role": "service_role", "iss": "supabase"}),))
            assert _sqlstate(db_conn, _enroll("sfu-e3", "sfu-u5", "sfu-on1")) is None
            _as_owner(db_conn)


def test_the_trigger_function_pins_its_search_path_and_anon_cannot_execute_it(db_conn):
    row = db_conn.execute(
        "SELECT p.prosecdef, p.proconfig,"
        " has_function_privilege('anon', p.oid, 'EXECUTE') AS anon"
        " FROM pg_proc p WHERE p.oid = 'app_auth.check_enrollment_account_school()'::regprocedure"
    ).fetchone()
    assert row["prosecdef"] is True
    assert row["proconfig"] == ['search_path=""']
    assert row["anon"] is False
    trigger = db_conn.execute(
        "SELECT pg_get_triggerdef(oid) AS d FROM pg_trigger"
        " WHERE tgname = 'trg_enrollments_account_school'").fetchone()["d"]
    assert "BEFORE INSERT OR UPDATE OF offering_id, user_id ON public.enrollments" in trigger


# ── the second file as a migration ──────────────────────────────────────────


def _undo_second_file(conn) -> None:
    for table, constraint in _CHECKS:
        conn.execute(f"ALTER TABLE public.{table} DROP CONSTRAINT IF EXISTS {constraint}")
    for table, column in _NOT_NULL:
        conn.execute(f"ALTER TABLE public.{table} ALTER COLUMN {column} DROP NOT NULL")
    conn.execute("DROP TRIGGER IF EXISTS trg_enrollments_account_school ON public.enrollments")


def test_a_clean_database_gets_every_rule_and_a_rerun_changes_nothing(db_conn):
    with db_conn.transaction(force_rollback=True):
        _undo_second_file(db_conn)
        # Rows that already span schools, or miss a school, are reported, so a
        # clean run must not have this test's own fixtures in the way.
        before_spanning = _apply(db_conn, SCHOOL)
        assert not _about(before_spanning, "NOT added")
        assert not _about(before_spanning, "left nullable")

        for table, constraint in _CHECKS:
            assert _constraints(db_conn, table).get(constraint) is True, constraint
        for table, column in _NOT_NULL:
            assert _not_null(db_conn, table, column), (table, column)

        from psycopg import errors
        _world(db_conn)
        for bad in (
            "INSERT INTO offering_concept_stats (offering_id, concept_name, student_count)"
            " VALUES ('sfu-oa1', 'x', -1)",
            "INSERT INTO offering_concept_stats (offering_id, concept_name, pct_mastered)"
            " VALUES ('sfu-oa1', 'x', 1.5)",
            "INSERT INTO offering_concept_stats (offering_id, concept_name, pct_struggling)"
            " VALUES ('sfu-oa1', 'x', 50)",
            "INSERT INTO offering_summary (offering_id, student_count) VALUES ('sfu-oa1', -1)",
        ):
            with pytest.raises(errors.CheckViolation):
                with db_conn.transaction():
                    db_conn.execute(bad)
        with pytest.raises(errors.NotNullViolation):
            with db_conn.transaction():
                db_conn.execute(
                    "INSERT INTO rooms (id, name, invite_code, created_by, owner_id, created_at)"
                    " VALUES ('sfu-room', 'r', 'SFU-X1', 'sfu-u1', 'sfu-u1', NULL)")
        # What the class-context refresh writes, and a default taking over.
        db_conn.execute(
            "INSERT INTO offering_concept_stats (offering_id, concept_name, student_count,"
            " avg_mastery_score, pct_mastered, pct_struggling, pct_unexplored)"
            " VALUES ('sfu-oa1', 'limits', 3, 0.5, 1, 0, 0.3333)")
        db_conn.execute("INSERT INTO offering_summary (offering_id, student_count) VALUES ('sfu-oa1', 0)")
        db_conn.execute(
            "INSERT INTO rooms (id, name, invite_code, created_by, owner_id)"
            " VALUES ('sfu-room', 'r', 'SFU-X1', 'sfu-u1', 'sfu-u1')")

        shape = {t: _constraints(db_conn, t) for t, _ in _CHECKS}
        again = _apply(db_conn, SCHOOL)                      # re-runnable on its own result
        assert not _about(again, "NOT added") and not _about(again, "left nullable")
        assert {t: _constraints(db_conn, t) for t, _ in _CHECKS} == shape


def test_rows_that_break_a_rule_are_reported_and_stay_writable(db_conn):
    with db_conn.transaction(force_rollback=True):
        _undo_second_file(db_conn)
        _world(db_conn)
        db_conn.execute(_enroll("sfu-e1", "sfu-u4", "sfu-oa1"))
        db_conn.execute(_enroll("sfu-e2", "sfu-u4", "sfu-ob1"))
        # One school and a schoolless course is NOT an account that spans schools.
        db_conn.execute(_enroll("sfu-e3", "sfu-u5", "sfu-oa1"))
        db_conn.execute(_enroll("sfu-e4", "sfu-u5", "sfu-on1"))
        db_conn.execute("INSERT INTO offering_summary (offering_id, student_count) VALUES ('sfu-oa1', -1)")
        db_conn.execute(
            "INSERT INTO rooms (id, name, invite_code, created_by, owner_id, created_at)"
            " VALUES ('sfu-room', 'r', 'SFU-X1', 'sfu-u1', 'sfu-u1', NULL)")

        warnings = _apply(db_conn, SCHOOL)

        # The footer's preflight query, and the number the file reports.
        spanning = {r["user_id"] for r in db_conn.execute(
            "SELECT e.user_id FROM enrollments e JOIN course_offerings o ON o.id = e.offering_id"
            " JOIN courses c ON c.id = o.course_id GROUP BY e.user_id"
            " HAVING count(DISTINCT c.school_id) > 1").fetchall()}
        assert "sfu-u4" in spanning and "sfu-u5" not in spanning
        assert _about(
            warnings, f"{len(spanning)} account(s) are already enrolled at more than one school")
        # Courses with no school are not a problem to warn about any more.
        assert not _about(warnings, "have no school")
        assert _about(warnings, "offering_summary_student_count_check", "NOT added", "1 existing row")
        assert _about(warnings, "rooms.created_at left nullable", "1 existing row")
        # The rule a row broke is not there; that row can still be written.
        assert "offering_summary_student_count_check" not in _constraints(db_conn, "offering_summary")
        assert not _not_null(db_conn, "rooms", "created_at")
        db_conn.execute("UPDATE offering_summary SET summary_text = 'x' WHERE offering_id = 'sfu-oa1'")
        db_conn.execute("UPDATE rooms SET name = 'renamed' WHERE id = 'sfu-room'")
        # Every other rule landed.
        assert _constraints(db_conn, "offering_concept_stats")["offering_concept_stats_counts_check"] is True
        assert _not_null(db_conn, "rooms", "updated_at")
        assert _not_null(db_conn, "room_messages", "created_at")
        # The spanning rows are still there, untouched.
        assert db_conn.execute(
            "SELECT count(*) AS n FROM enrollments WHERE user_id = 'sfu-u4'").fetchone()["n"] == 2
