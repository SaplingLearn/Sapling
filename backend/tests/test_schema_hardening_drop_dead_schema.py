"""The drop-dead-schema migration's guards, pinned in the file's text.

It is the one destructive file of the schema-hardening work, so what makes it
safe is pinned here and a later edit cannot remove a guard silently:

* it drops exactly three columns and one function, and not `sessions.name`
  (the previous release still writes that one);
* a column goes only when no row holds a value in it and nothing depends on
  it; otherwise it stays, with a WARNING;
* no CASCADE, one transaction, a lock_timeout first;
* the promotion preflight sees it as destructive, which is what makes
  `--allow-destructive` a decision somebody takes;
* the account copy never moves a column this file drops.

What the file DOES to a real database is in
tests/integration/test_schema_hardening_followup_db.py.
"""
import pathlib
import re

from db.migrate import is_valid_migration_name
from promotion.preflight import scan_destructive
from services.account_bundle import RETIRED_COLUMNS

MIG_DIR = pathlib.Path(__file__).resolve().parents[1] / "db" / "migrations"
LAST_OF_THE_FIRST_FIVE = "20261203101852_schema_hardening_owned_references.sql"


def _path() -> pathlib.Path:
    hits = sorted(MIG_DIR.glob("*_schema_hardening_drop_dead_schema.sql"))
    assert len(hits) == 1, hits
    return hits[0]


def _raw() -> str:
    return _path().read_text(encoding="utf-8")


def _sql() -> str:
    """Executable SQL only: `--` comments removed, whitespace collapsed. The
    file holds no `--` inside a string literal."""
    lines = [line.split("--", 1)[0] for line in _raw().splitlines()]
    return " ".join(" ".join(lines).split())


DROPPED_COLUMNS = {
    ("course_offerings", "syllabus_url"),
    ("documents", "flashcards"),
    ("offering_concept_stats", "effective_explanations"),
}


def test_the_file_is_a_valid_migration_that_sorts_after_the_first_five():
    name = _path().name
    assert is_valid_migration_name(name)
    assert name > LAST_OF_THE_FIRST_FIVE


def test_it_runs_in_one_transaction_with_a_lock_timeout_first():
    sql = _sql()
    assert sql.startswith("SET LOCAL lock_timeout = '5s';")
    upper = sql.upper()
    for forbidden in ("CONCURRENTLY", "COMMIT", "CASCADE", "TRUNCATE", "DROP TABLE"):
        assert forbidden not in upper, forbidden


def test_it_drops_exactly_the_three_columns_and_the_one_function():
    sql = _sql()
    rows = set(re.findall(r"\(\s*'(\w+)',\s*'(\w+)',\s*(?:'|\$e\$)", sql))
    assert rows == DROPPED_COLUMNS
    # One generic DROP COLUMN, fed by that list; never a hand-written second one.
    assert sql.upper().count("DROP COLUMN") == 1
    assert "DROP COLUMN IF EXISTS %I" in sql
    assert re.findall(r"DROP FUNCTION[^;]*;", sql) == [
        "DROP FUNCTION IF EXISTS public.canopy_active_users();"]


def test_sessions_name_is_not_dropped_yet():
    """The previous release's admin account seeder writes it; PostgREST refuses
    an insert naming a column that is gone."""
    assert "sessions" not in _sql()


def test_a_column_is_kept_when_a_row_holds_a_value_or_something_depends_on_it():
    sql = _sql()
    # The lock comes before the count, so no row gains a value in between.
    lock = sql.index("LOCK TABLE public.%I IN ACCESS EXCLUSIVE MODE")
    count = sql.index("SELECT count(*) FROM public.%I WHERE %s")
    depend = sql.index("FROM pg_depend d")
    drop = sql.index("DROP COLUMN IF EXISTS")
    assert lock < count < depend < drop
    assert sql.count("NOT dropped") == 3  # held values, dependents, the function's callers
    assert sql.count("CONTINUE;") >= 4
    # jsonb: NULL, JSON null, [] and {} are all "no value"; the array: empty.
    assert "flashcards NOT IN ('null'::jsonb, '[]'::jsonb, '{}'::jsonb)" in sql
    assert "cardinality(effective_explanations) > 0" in sql
    # The column's own DEFAULT is the only dependent that may go with it.
    assert "d.classid <> 'pg_attrdef'::regclass" in sql


def test_the_function_is_kept_while_anything_still_names_it():
    sql = _sql()
    guard = sql.index("IF callers IS NOT NULL THEN")
    assert guard < sql.index("DROP FUNCTION IF EXISTS public.canopy_active_users()")
    for source in ("pg_proc p", "pg_policies pol", "pg_views v", "pg_depend d"):
        assert source in sql[:guard], source


def test_the_promotion_preflight_stops_on_it():
    """Migrations apply BEFORE the code merges. This file is safe in that
    window (the previous release names none of these), but dropping is a
    decision, so the runner must ask for --allow-destructive."""
    kinds = {finding.kind for finding in scan_destructive([_path()])}
    assert kinds == {"DROP COLUMN"}


def test_the_account_copy_never_moves_a_column_this_file_drops():
    """A bundle is select=* on one side and an insert on the other, and the
    two can be on different schema versions. Of the three tables, only
    `documents` is one the bundle moves rows of."""
    from services.account_bundle import SPECS

    bundled = {spec.name for spec in SPECS}
    for table, column in DROPPED_COLUMNS:
        if table in bundled:
            assert column in RETIRED_COLUMNS.get(table, ()), (table, column)


def test_every_preflight_query_is_one_line_the_runbook_script_can_pick_up():
    footer = _raw().split("Preflight:", 1)[1]
    queries = [line for line in footer.splitlines() if "SELECT" in line]
    assert len(queries) == 5
    for line in queries:
        assert re.fullmatch(r"--\s{2,}SELECT count\(\*\) FROM .+;", line), line
