"""20261203100843_schema_hardening_keys_and_aggregates.sql: its invariants.

The file adds two unique keys to tables that may already hold duplicates in
production, and one function the award path calls. What it must never do is
pinned here, so a later edit cannot drop a guard silently:

* one transaction (db/migrate.py), so no CONCURRENTLY, and a lock_timeout
  before anything else;
* a key is built only after a duplicate count under a lock; duplicates leave a
  WARNING and no index. No statement deletes or rewrites a row;
* the documents key carries exactly the predicate the replay lookup reads by
  (`_existing_doc_by_request_id`: this user, this request id, not in Trash),
  so "the insert was refused" and "the lookup finds the winner" are the same
  set of rows;
* `xp_ledger_total()` runs as its caller, pins its search_path, and is
  EXECUTE-able by service_role only.

What the file DOES to a real database (clean replay, duplicates present, the
function as service_role and as a student token) was run against a scratch
copy; `tests/integration/test_rls_lockdown_db.py` holds the grants.
"""
import pathlib
import re

from promotion.preflight import scan_destructive

MIGRATION = (pathlib.Path(__file__).resolve().parents[1] / "db" / "migrations"
             / "20261203100843_schema_hardening_keys_and_aggregates.sql")


def _sql() -> str:
    """The executable SQL: `--` comments removed, whitespace collapsed. The
    file holds no `--` inside a string literal, so a line-wise strip is exact."""
    lines = [line.split("--", 1)[0] for line in MIGRATION.read_text(encoding="utf-8").splitlines()]
    return " ".join(" ".join(lines).split())


def _block(index: str) -> str:
    """The DO block that builds `index`."""
    blocks = [b for b in re.findall(r"DO \$\$.*?END \$\$;", _sql()) if f"INDEX IF NOT EXISTS {index} " in b]
    assert len(blocks) == 1, f"expected one guarded block creating {index}"
    return blocks[0]


def test_lock_waits_are_bounded_before_anything_else():
    assert _sql().startswith("SET LOCAL lock_timeout = '5s';")


def test_nothing_runs_concurrently_and_nothing_is_destructive():
    sql = _sql().upper()
    assert "CONCURRENTLY" not in sql
    for verb in ("DELETE FROM", "UPDATE PUBLIC", "TRUNCATE", "DROP INDEX", "DROP TABLE"):
        assert verb not in sql, verb
    assert scan_destructive([MIGRATION]) == []


def test_the_documents_key_matches_the_replay_lookup():
    block = _block("documents_user_request_key")
    assert ("CREATE UNIQUE INDEX IF NOT EXISTS documents_user_request_key "
            "ON public.documents (user_id, request_id) "
            "WHERE request_id IS NOT NULL AND deleted_at IS NULL;") in block

    # The lookup the losing request adopts the winner through.
    import inspect

    from services.documents import persistence
    lookup = inspect.getsource(persistence._existing_doc_by_request_id)
    for needle in ('"user_id": f"eq.{user_id}"', '"request_id": f"eq.{request_id}"', '"deleted_at": "is.null"'):
        assert needle in lookup, needle


def test_the_gradescope_key_is_one_link_per_enrollment():
    assert ("CREATE UNIQUE INDEX IF NOT EXISTS gradescope_course_links_enrollment_key "
            "ON public.gradescope_course_links (enrollment_id);") in _block("gradescope_course_links_enrollment_key")


def test_each_key_is_built_only_after_a_locked_duplicate_count():
    for index, table in (("documents_user_request_key", "public.documents"),
                         ("gradescope_course_links_enrollment_key", "public.gradescope_course_links")):
        block = _block(index)
        present = block.index(f"to_regclass('public.{index}') IS NOT NULL THEN RETURN;")
        lock = block.index(f"LOCK TABLE {table} IN SHARE MODE;")
        count = block.index("HAVING pg_catalog.count(*) > 1")
        warn = block.index("RAISE WARNING")
        skip = block.index("RETURN;", warn)
        create = block.index("CREATE UNIQUE INDEX")
        assert present < lock < count < warn < skip < create, index
        assert "RAISE EXCEPTION" not in block  # duplicates never fail the deploy


def test_the_duplicate_count_reads_the_same_rows_the_key_covers():
    block = _block("documents_user_request_key")
    assert ("WHERE request_id IS NOT NULL AND deleted_at IS NULL "
            "GROUP BY user_id, request_id HAVING") in block


def test_the_ledger_total_runs_as_its_caller_with_a_pinned_search_path():
    sql = _sql()
    signature = "CREATE OR REPLACE FUNCTION public.xp_ledger_total(p_user_id TEXT) RETURNS BIGINT"
    assert signature in sql
    header = sql[sql.index(signature):sql.index("AS $$", sql.index(signature))]
    assert "STABLE" in header and "SECURITY INVOKER" in header and "SET search_path = ''" in header
    assert "SECURITY DEFINER" not in sql
    # 0, never NULL, for a student with no ledger rows: the caller caches it.
    assert "COALESCE(pg_catalog.sum(e.amount), 0)::BIGINT" in sql
    assert "WHERE e.user_id = p_user_id" in sql


def test_only_the_service_role_may_execute_the_ledger_total():
    sql = _sql()
    assert re.search(r"REVOKE ALL ON FUNCTION public\.xp_ledger_total\(TEXT\) FROM PUBLIC", sql)
    grants = re.findall(r"GRANT (.*?) ON FUNCTION public\.xp_ledger_total\(TEXT\) TO ([a-z_, ]+)", sql)
    assert [(what, who.strip()) for what, who in grants] == [("EXECUTE", "service_role")]
    # anon and authenticated are revoked by name too (Supabase's default
    # privileges grant new functions to both), each only where the role exists.
    assert ("FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP "
            "IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN "
            "EXECUTE format('REVOKE ALL ON FUNCTION public.xp_ledger_total(TEXT) FROM %I', r);") in sql
