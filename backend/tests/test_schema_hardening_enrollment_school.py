"""The enrollment-school migration's guards, pinned in the file's text.

What the file DOES to a real database is in
tests/integration/test_schema_hardening_followup_db.py. This pins what makes
it safe to apply to whatever rows an environment holds, so a later edit
cannot take a guard out silently:

* one transaction, a lock_timeout first, nothing destructive;
* the school rule binds a student's token only, covers a moved enrollment as
  well as a new one, leaves a course with no school out, and serialises per
  account;
* the trigger function is SECURITY DEFINER with an empty search_path;
* a CHECK old rows break is dropped again, a column holding a NULL stays
  nullable, each with a WARNING: the deploy never fails on existing data;
* every rule has a one-line preflight query in the footer.
"""
import pathlib
import re

from db.migrate import is_valid_migration_name
from promotion.preflight import scan_destructive

MIG_DIR = pathlib.Path(__file__).resolve().parents[1] / "db" / "migrations"
DROP_FILE = "_schema_hardening_drop_dead_schema.sql"

NOT_NULL = {
    ("users", "created_at"), ("rooms", "created_at"), ("rooms", "updated_at"),
    ("room_messages", "created_at"), ("room_members", "joined_at"),
    ("user_roles", "granted_at"), ("user_cosmetics", "unlocked_at"),
    ("achievements", "created_at"),
    ("achievement_triggers", "achievement_id"), ("cosmetics", "created_at"),
    ("cosmetics", "type"), ("course_offerings", "created_at"),
    ("course_chunks", "created_at"), ("email_sends", "created_at"),
    ("email_broadcasts", "created_at"), ("email_suppressions", "created_at"),
    ("email_alert_suppressions", "created_at"),
}
CHECKS = {
    ("offering_concept_stats", "offering_concept_stats_counts_check"),
    ("offering_summary", "offering_summary_student_count_check"),
}


def _path() -> pathlib.Path:
    hits = sorted(MIG_DIR.glob("*_schema_hardening_enrollment_school.sql"))
    assert len(hits) == 1, hits
    return hits[0]


def _raw() -> str:
    return _path().read_text(encoding="utf-8")


def _sql() -> str:
    """Executable SQL only: `--` comments removed, whitespace collapsed. The
    file holds no `--` inside a string literal."""
    lines = [line.split("--", 1)[0] for line in _raw().splitlines()]
    return " ".join(" ".join(lines).split())


def test_the_file_is_a_valid_migration_that_sorts_after_the_drop():
    name = _path().name
    assert is_valid_migration_name(name)
    (drop,) = MIG_DIR.glob(f"*{DROP_FILE}")
    assert name > drop.name


def test_it_runs_in_one_transaction_with_a_lock_timeout_first_and_destroys_nothing():
    sql = _sql()
    assert sql.startswith("SET LOCAL lock_timeout = '5s';")
    upper = sql.upper()
    for forbidden in ("CONCURRENTLY", "COMMIT", "CASCADE", "TRUNCATE", "DROP TABLE",
                      "DROP COLUMN", "DELETE FROM", "UPDATE PUBLIC."):
        assert forbidden not in upper, forbidden
    assert scan_destructive([_path()]) == []


def _trigger_body() -> str:
    sql = _sql()
    return sql[sql.index("CREATE OR REPLACE FUNCTION app_auth.check_enrollment_account_school()"):
               sql.index("REVOKE ALL ON FUNCTION app_auth.check_enrollment_account_school() FROM PUBLIC")]


def test_the_school_rule_binds_a_students_token_only():
    body = _trigger_body()
    assert "LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''" in body
    # The exemption is the first thing it decides, before any read or lock.
    exempt = body.index("IF app_auth.uid() IS NULL THEN RETURN NEW;")
    lock = body.index("pg_advisory_xact_lock(")
    refuse = body.index("RAISE EXCEPTION")
    assert exempt < lock < refuse
    assert "USING ERRCODE = '42501'" in body
    # Every relation is schema-qualified: the search_path is empty.
    for relation in ("enrollments", "course_offerings", "courses"):
        assert not re.search(rf"(FROM|JOIN) {relation}\b", body), relation


def test_a_course_with_no_school_is_outside_the_rule():
    """Joinable by anyone, and it never fixes an account's school: the new
    row is let through before anything else is read, and the account's other
    enrollments count only where their course has a school."""
    body = _trigger_body()
    let_through = body.index("IF NOT FOUND OR v_school IS NULL THEN RETURN NEW;")
    lock = body.index("pg_advisory_xact_lock(")
    assert let_through < lock
    # The account's school is read off its courses that have one...
    assert body.count("c.school_id IS NOT NULL") == 1
    # ...and the new course must match one of those. `=`, not IS NOT DISTINCT
    # FROM: a NULL on either side is never "the same school".
    assert "c.school_id = v_school" in body
    assert "IS NOT DISTINCT FROM v_school" not in body


def test_the_trigger_covers_a_new_enrollment_and_a_moved_one():
    sql = _sql()
    assert ("CREATE TRIGGER trg_enrollments_account_school BEFORE INSERT OR UPDATE OF"
            " offering_id, user_id ON public.enrollments FOR EACH ROW"
            " EXECUTE FUNCTION app_auth.check_enrollment_account_school();") in sql
    assert sql.index("DROP TRIGGER IF EXISTS trg_enrollments_account_school ON public.enrollments;") \
        < sql.index("CREATE TRIGGER trg_enrollments_account_school")
    assert "REVOKE ALL ON FUNCTION app_auth.check_enrollment_account_school() FROM anon;" in sql


def test_existing_rows_are_reported_and_never_changed():
    sql = _sql()
    assert "account(s) are already enrolled at more than one school" in sql
    # Two schools that are both recorded: count(DISTINCT) skips a NULL, which
    # is the rule (a course with no school is not a second school).
    assert "HAVING count(DISTINCT c.school_id) > 1" in sql
    assert "(c.school_id IS NULL)::int" not in sql
    # Courses with no school are said, not warned about: nothing is refused.
    assert "RAISE NOTICE 'schema hardening: % course(s) have no school" in sql


def test_the_checks_are_validated_or_taken_back_off():
    sql = _sql()
    assert set(re.findall(r"\(\s*'(\w+)',\s*'(\w+_check)',", sql)) == CHECKS
    add = sql.index("ADD CONSTRAINT %I CHECK (%s) NOT VALID")
    validate = sql.index("VALIDATE CONSTRAINT %I")
    caught = sql.index("EXCEPTION WHEN check_violation THEN")
    drop = sql.index("DROP CONSTRAINT %I")
    assert add < validate < caught < drop
    assert "NOT added: % existing row(s) violate it" in sql
    # 0..1, not 0..100: the refresh stores fractions.
    assert sql.count("BETWEEN 0 AND 1") == 3


def test_not_null_is_set_only_where_no_row_holds_a_null():
    sql = _sql()
    block = sql[sql.index("('users', 'created_at')"):]
    assert set(re.findall(r"\(\s*'(\w+)',\s*'(\w+)'\s*\)", block)) == NOT_NULL
    set_not_null = block.index("ALTER COLUMN %I SET NOT NULL")
    caught = block.index("EXCEPTION WHEN not_null_violation THEN")
    assert set_not_null < caught
    assert "left nullable: % existing row(s) hold a NULL" in block
    # Tables whose rows travel in an account bundle, or whose column is NULL
    # on purpose (study_guides.generated_at), stay out: the header says why.
    for table in ("study_guides", "enrollments", "user_settings", "user_achievements", "roles"):
        assert f"'{table}'" not in block, table


def test_every_rule_has_a_one_line_preflight_query():
    footer = _raw().split("Preflight:", 1)[1]
    queries = [line for line in footer.splitlines() if "SELECT" in line]
    for line in queries:
        assert re.fullmatch(r"--\s{2,}SELECT count\(\*\) FROM .+;", line), line
    text = "\n".join(queries)
    for table, column in NOT_NULL:
        assert re.search(rf"FROM {table} WHERE [^;]*\b{column} IS NULL", text), (table, column)
    for table, _ in CHECKS:
        assert f"FROM {table} WHERE NOT (" in text, table
    assert "HAVING count(DISTINCT c.school_id) > 1) spanning;" in text
    assert len(queries) == 1 + len(CHECKS) + len({t for t, _ in NOT_NULL})
