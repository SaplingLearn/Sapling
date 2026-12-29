"""The document indexing queue's SQL, where no integration test reaches it.

tests/integration/test_document_indexing_db.py runs the claim, the backoff,
the reaper, the CHECK and the default against a real database. What is left
here has no twin there: the confidence range CHECK, and three properties of
the NEWEST definition of `claim_documents_for_indexing` (found by scanning
every migration, so a later one that redefines the claim is held to them).
"""
import pathlib
import re

MIG_DIR = pathlib.Path(__file__).resolve().parents[1] / "db" / "migrations"


def _migration() -> str:
    hits = sorted(MIG_DIR.glob("*_document_index_status.sql"))
    assert len(hits) == 1, f"expected exactly one index-status migration, got {hits}"
    return hits[0].read_text(encoding="utf-8")


def test_confidence_is_range_checked():
    sql = _migration()
    assert "shareability_confidence" in sql
    assert re.search(r"shareability_confidence\s*>=\s*0", sql)
    assert re.search(r"shareability_confidence\s*<=\s*1", sql)


# ── the newest claim ────────────────────────────────────────────────────────


def _terminal_migration() -> str:
    # #772 combined the batch's migrations into one file; the terminal-state
    # DDL is its "#758 indexing: explicit 'exhausted'" section.
    hits = sorted(MIG_DIR.glob("*_state_machines_audit.sql"))
    assert len(hits) == 1, f"expected exactly one state-machines migration, got {hits}"
    return hits[0].read_text(encoding="utf-8")


def _latest_claim() -> str:
    for path in sorted(MIG_DIR.glob("*.sql"), reverse=True):
        sql = path.read_text(encoding="utf-8")
        if "FUNCTION claim_documents_for_indexing(" in sql:
            return sql
    raise AssertionError("no claim_documents_for_indexing definition")


def _reap(sql: str) -> str:
    return sql.split("UPDATE documents r", 1)[1].split(";", 1)[0]


def test_the_claim_function_is_defined_once_in_its_final_form():
    """The combined #772 migration carries exactly one definition of the
    claim, and it is the one with the over-budget `pending` reaper arm."""
    sql = _terminal_migration()
    assert sql.count("CREATE OR REPLACE FUNCTION claim_documents_for_indexing(") == 1
    assert sql == _latest_claim()
    assert re.search(r"r\.index_status = 'pending'", _reap(sql))


def test_the_reaper_leaves_the_lease_so_a_slow_attempt_still_records():
    assert "index_leased_at =" not in _reap(_latest_claim())


def test_the_claim_clears_the_previous_error_and_keeps_its_contract():
    sql = _latest_claim()
    assert re.search(r"index_error\s*=\s*NULL", sql)
    assert "CREATE OR REPLACE FUNCTION claim_documents_for_indexing(" in sql
    assert re.search(r"max_attempts\s+INT,\s*lease_seconds\s+INT,\s*batch_size\s+INT", sql)
    assert "DROP FUNCTION" not in sql
    assert "FOR UPDATE SKIP LOCKED" in sql
    assert re.search(r"index_attempts\s*=\s*d\.index_attempts\s*\+\s*1", sql)
    assert "REVOKE ALL ON FUNCTION claim_documents_for_indexing" in sql
    assert "GRANT EXECUTE ON FUNCTION claim_documents_for_indexing" in sql
