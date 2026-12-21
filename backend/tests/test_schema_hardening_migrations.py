"""What the schema-hardening constraints migration relies on, in today's code.

`xp_events` is the one table whose CHECK that migration leaves NOT VALID when
old rows break it, because nothing ever updates the ledger. That stays true
only while the app and the migrations keep it so, which is the one thing here
that can still change.

What the two migrations (indexes, then constraints) DO to a real database is
in tests/integration/test_schema_hardening_db.py. The tests that read their
text went once both files were applied everywhere: an applied migration never
changes.
"""
import pathlib
import re

MIG_DIR = pathlib.Path(__file__).resolve().parents[1] / "db" / "migrations"


def test_nothing_in_the_app_updates_the_xp_ledger():
    """What "insert-only" rests on. An UPDATE of xp_events, from Python or SQL,
    or an encrypted column (the encryption backfills rewrite every one), makes
    its NOT VALID CHECK lock old rows: drop the `true` in the migration's list
    in a new migration before adding either."""
    from services import encryption

    backend = MIG_DIR.parents[1]
    for path in sorted(backend.rglob("*.py")):
        parts = path.relative_to(backend).parts
        if parts[0] in {"venv", ".venv", "tests", "node_modules"}:
            continue
        text = path.read_text(encoding="utf-8")
        assert not re.search(r'table\(\s*"xp_events"\s*\)\s*\.\s*a?(update|upsert)\b', text), path
    for path in sorted(MIG_DIR.glob("*.sql")):
        text = path.read_text(encoding="utf-8")
        assert not re.search(r"\bUPDATE\s+(ONLY\s+)?(public\.)?xp_events\b", text, re.I), path.name
        # A SET NULL / SET DEFAULT key out of the ledger would update it too.
        for key in re.findall(r"CREATE TABLE[^;]*?\bxp_events\b[^;]*;", text, re.I | re.S):
            assert not re.search(r"ON DELETE SET (NULL|DEFAULT)", key, re.I), path.name
    assert "xp_events" not in {spec.table for spec in encryption.ENCRYPTED_COLUMNS}
