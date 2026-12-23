"""20261203100843_schema_hardening_keys_and_aggregates.sql: what no database test holds.

No integration test names either unique key or reads `xp_ledger_total()`'s
definition, so these three stay until one does:

* the documents key carries exactly the predicate the replay lookup reads by
  (`_existing_doc_by_request_id`: this user, this request id, not in Trash),
  so "the insert was refused" and "the lookup finds the winner" are the same
  set of rows;
* one Gradescope link per enrollment;
* `xp_ledger_total()` runs as its caller, pins its search_path and answers 0
  for a student with no rows.

`tests/integration/test_rls_lockdown_db.py` holds the function's grants.
"""
import pathlib
import re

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
