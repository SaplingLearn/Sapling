"""Trov #172: retrieval says where each passage came from, and only course
material writes keys that count.

Pins two things without a database:

1. `services/grounding/provenance.py`, the pure rule every reader shares
   (`source_kind`, `document_is_course_material`, `key_source`).
2. That the SQL rule in the migration that makes `match_course_chunks` return
   the provenance (20261212234119) and the Python rule agree on what course
   material is, down to the share floor of `chunk_visibility`.

What the function returns, to whom, and its definer rights, settings and
grants are checked against a migrated database in
`tests/integration/test_permission_narrowings_db.py`,
`tests/integration/test_rls_policies_db.py` and
`tests/integration/test_rls_lockdown_db.py`.
"""
from __future__ import annotations

import re
from pathlib import Path

import pytest

from services.chunk_visibility import MIN_SHARE_CONFIDENCE
from services.grounding import provenance as p

MIGRATIONS = Path(__file__).resolve().parents[1] / "db" / "migrations"
MIGRATION = MIGRATIONS / "20261212234119_match_course_chunks_provenance.sql"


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
