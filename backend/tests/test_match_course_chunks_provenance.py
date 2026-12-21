"""Trov #172: retrieval says where each passage came from, and only course
material writes keys that count.

Pins three things without a database:

1. `services/grounding/provenance.py`, the pure rule every reader shares
   (`source_kind`, `document_is_course_material`, `key_source`).
2. The migration that makes `match_course_chunks` return the provenance
   (20261212234119): the same share floor as `chunk_visibility`, the reader
   still resolved from the token, SECURITY DEFINER kept, its function
   settings repeated verbatim from 20261203211919 (DROP + CREATE clears them)
   and its grants restored (authenticated and service_role, never anon).
3. That the SQL rule and the Python rule agree on what course material is.

The migration was also applied to a scratch Postgres 16 with pgvector and
exercised on fixture rows; the integration lane
(`tests/integration/test_rls_lockdown_db.py`,
`tests/integration/test_permission_narrowings_db.py`) pins its settings and
grants against a migrated database.
"""
from __future__ import annotations

import re
from pathlib import Path

import pytest

from services.chunk_visibility import MIN_SHARE_CONFIDENCE
from services.grounding import provenance as p

MIGRATIONS = Path(__file__).resolve().parents[1] / "db" / "migrations"
MIGRATION = MIGRATIONS / "20261212234119_match_course_chunks_provenance.sql"
PREVIOUS = MIGRATIONS / "20261203211919_schema_hardening_permission_narrowings.sql"


def _sql() -> str:
    return MIGRATION.read_text(encoding="utf-8")


# ── the rule ────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("row,kind", [
    ({"category": "catalog"}, p.CATALOG),
    ({"category": "slides", "is_course_material": True, "is_own": False}, p.COURSE_MATERIAL),
    ({"category": "slides", "is_course_material": True, "is_own": True}, p.COURSE_MATERIAL),
    ({"is_course_material": False, "is_own": True, "source_shareability": "personal_notes"}, p.YOUR_NOTES),
    ({"is_course_material": False, "is_own": True, "source_shareability": "completed_work"}, p.YOUR_WORK),
    ({"is_course_material": False, "is_own": True, "source_shareability": None}, p.YOUR_NOTES),
    ({"is_course_material": False, "is_own": False, "source_shareability": "personal_notes"}, p.CLASS_UPLOAD),
    # A database before the migration: no provenance columns. Never counted.
    ({"id": "c1", "chunk_text": "x"}, p.CLASS_UPLOAD),
])
def test_source_kind(row, kind):
    assert p.source_kind(row) == kind


def _doc(**over):
    return {"shareability": "course_material", "shareability_confidence": 0.9,
            "share_block_reason": None, **over}


def test_document_is_course_material():
    assert p.document_is_course_material(_doc())
    assert p.document_is_course_material(_doc(shareability_confidence=MIN_SHARE_CONFIDENCE))
    assert p.document_is_course_material(_doc(share_block_reason="  "))
    assert p.document_is_course_material(_doc(source="app"))
    for bad in (
        _doc(shareability="personal_notes"),
        _doc(shareability="completed_work"),
        _doc(shareability=None),
        _doc(shareability_confidence=MIN_SHARE_CONFIDENCE - 0.01),
        _doc(shareability_confidence=None),
        _doc(shareability_confidence=True),
        _doc(share_block_reason="student_authored:own_notes"),
        _doc(deleted_at="2026-12-01T00:00:00Z"),
        # what the MCP connector wrote is the student's (documents.source)
        _doc(source="mcp"),
        _doc(source="unknown"),
        {},
    ):
        assert not p.document_is_course_material(bad), bad
    assert p.document_source_kind(_doc()) == p.COURSE_MATERIAL
    assert p.document_source_kind(_doc(shareability="completed_work")) == p.YOUR_WORK
    assert p.document_source_kind(_doc(shareability="personal_notes")) == p.YOUR_NOTES
    assert p.document_source_kind(_doc(source="mcp")) == p.YOUR_NOTES


def test_key_source():
    cm, notes = p.COURSE_MATERIAL, p.YOUR_NOTES
    assert p.key_source([cm, cm]) == p.KEY_COURSE_MATERIAL
    assert p.key_source([cm, p.CATALOG]) == p.KEY_COURSE_MATERIAL
    assert p.key_source([], has_catalog=True) == p.KEY_COURSE_MATERIAL
    # one passage of the student's own is enough: the model never says which
    # passage it drew the key from
    assert p.key_source([cm, notes], has_catalog=True) == p.KEY_NOT_COURSE_MATERIAL
    assert p.key_source([p.YOUR_WORK]) == p.KEY_NOT_COURSE_MATERIAL
    assert p.key_source([p.CLASS_UPLOAD]) == p.KEY_NOT_COURSE_MATERIAL
    assert p.key_source([None]) == p.KEY_NOT_COURSE_MATERIAL
    assert p.key_source([]) == p.KEY_UNGROUNDED
    assert p.counts_as_evidence(p.KEY_COURSE_MATERIAL)
    for key in (p.KEY_NOT_COURSE_MATERIAL, p.KEY_UNGROUNDED, None, "anything"):
        assert not p.counts_as_evidence(key)


# ── the migration ───────────────────────────────────────────────────────────


def test_the_provenance_column_exists_before_the_function_reads_it():
    """`d.source` is 20261212223706_mcp_connect.sql's column: that file must
    sort (and so apply) before this one."""
    mcp = MIGRATIONS / "20261212223706_mcp_connect.sql"
    assert mcp.exists() and mcp.name < MIGRATION.name
    assert "ALTER TABLE public.documents" in mcp.read_text(encoding="utf-8")


def test_the_sql_uses_the_share_floor():
    floors = re.findall(r"shareability_confidence\s*>=\s*([0-9.]+)", _sql())
    assert floors and {float(f) for f in floors} == {MIN_SHARE_CONFIDENCE}


def test_the_sql_and_python_rules_name_the_same_conditions():
    sql = _sql()
    assert "d.source = 'app'" in sql
    assert "d.shareability = 'course_material'" in sql
    assert "coalesce(btrim(d.share_block_reason), '') = ''" in sql
    assert "d.deleted_at IS NULL" in sql
    assert "WHEN p.completed_work  THEN 'completed_work'" in sql


def test_the_access_rule_is_unchanged():
    """Which rows come back is 20261203211919's rule word for word: only the
    returned columns grew."""
    def where(text: str) -> str:
        body = text[text.index("nearest AS MATERIALIZED"):]
        body = body[body.index("WHERE c.embedding IS NOT NULL"):body.index("LIMIT match_count")]
        return " ".join(body.split())

    assert where(_sql()) == where(PREVIOUS.read_text(encoding="utf-8"))


def test_it_keeps_the_definer_the_reader_and_the_grants():
    sql = _sql()
    assert "LANGUAGE sql STABLE SECURITY DEFINER" in sql
    assert "app_auth.effective_reader(filter_user_id)" in sql
    assert "app_auth.is_token_session()" in sql
    assert "SET LOCAL lock_timeout = '5s';" in sql
    assert ("ALTER FUNCTION public.match_course_chunks(vector, integer, text, text) "
            "SET search_path = public, pg_temp;") in sql
    assert "REVOKE ALL ON FUNCTION public.match_course_chunks(vector, integer, text, text) FROM PUBLIC;" in sql
    assert "FROM anon;" in sql
    assert "ARRAY['authenticated', 'service_role']" in sql
    for column in ("visibility", "is_own", "is_course_material", "source_shareability"):
        assert re.search(rf"^\s+{column}\s+(TEXT|BOOLEAN),?$", sql, re.MULTILINE), column


def test_it_repeats_the_function_settings_block_verbatim():
    """DROP + CREATE clears hnsw.ef_search, hnsw.iterative_scan and the
    pgvector search_path, so the block of 20261203211919 is repeated."""
    def settings_block(text: str) -> str:
        start = text.index("DECLARE\n    f          regprocedure;")
        return text[start:text.index("END $$;", start)]

    ours = settings_block(_sql())
    theirs = settings_block(PREVIOUS.read_text(encoding="utf-8"))
    # identical but for one comment's last words
    strip = lambda s: re.sub(r"--[^\n]*", "", s)  # noqa: E731
    assert strip(ours) == strip(theirs)
