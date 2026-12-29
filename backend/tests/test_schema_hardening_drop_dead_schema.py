"""The promotion preflight sees the drop-dead-schema migration as destructive.

It is the one destructive file of the schema-hardening work, and its drops sit
inside `EXECUTE format(...)` in a DO block: the only real file that asks the
scanner to see a DROP COLUMN there.

What the file DOES to a real database is in
tests/integration/test_schema_hardening_followup_db.py; that the account copy
never moves a column it drops is tests/test_account_bundle_retired_columns.py.
"""
import pathlib

from promotion.preflight import scan_destructive

MIG_DIR = pathlib.Path(__file__).resolve().parents[1] / "db" / "migrations"


def _path() -> pathlib.Path:
    hits = sorted(MIG_DIR.glob("*_schema_hardening_drop_dead_schema.sql"))
    assert len(hits) == 1, hits
    return hits[0]


def test_the_promotion_preflight_stops_on_it():
    """Migrations apply BEFORE the code merges. This file is safe in that
    window (the previous release names none of these), but dropping is a
    decision, so the runner must ask for --allow-destructive."""
    kinds = {finding.kind for finding in scan_destructive([_path()])}
    assert kinds == {"DROP COLUMN"}
