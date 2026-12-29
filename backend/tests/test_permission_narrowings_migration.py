"""20261203211919_schema_hardening_permission_narrowings.sql against the code.

The behaviour is pinned against a real database in
tests/integration/test_permission_narrowings_db.py. This file holds the two
places where the migration and Python source must agree and no integration
test compares them: the chunk columns a student's token may read against what
the student-scoped readers name, and the deploy-order guard's read of the
(since retired) `db_user_scope` flag's stored rows.
"""
from __future__ import annotations

import re
from pathlib import Path

from promotion import preflight

BACKEND = Path(__file__).resolve().parents[1]
MIG_DIR = BACKEND / "db" / "migrations"
NAME = "20261203211919_schema_hardening_permission_narrowings.sql"
PATH = MIG_DIR / NAME
SQL = PATH.read_text(encoding="utf-8")
CODE = preflight._strip_comments(SQL)       # statements only: the header names many things

GUARD_OPEN = "IF v_enforce_configured THEN"


def _column_list(pattern: str) -> set[str]:
    m = re.search(pattern, CODE, re.S)
    assert m, pattern
    return set(re.findall(r"'(\w+)'", m.group(1)))


def test_the_chunk_columns_a_token_may_read_cover_what_student_scoped_code_reads():
    granted = _column_list(r"table_name = 'course_chunks'\s+AND c\.column_name IN \((.*?)\)")
    assert granted == {"id", "course_id", "chunk_text", "category", "created_at"}
    # Never who uploaded it, which document it came from, or the vector.
    assert not granted & {"uploader_id", "doc_id", "embedding", "visibility", "chunk_hash"}
    # The two student-scoped readers (the tutor's catalog read and the topic
    # checklist): what they select, filter and order on is inside the grant.
    for rel in ("services/tutor/course.py", "services/topic_checklist_service.py"):
        src = (BACKEND / rel).read_text(encoding="utf-8")
        assert src.count('table("course_chunks")') == 1, rel
        call = src[src.index('table("course_chunks")'):]
        call = call[:call.index("limit=5")]             # the end of that one call
        named = set(re.findall(r'"(\w+)":\s*f?"(?:eq|in|is|not)\.', call))
        named |= {c for cols in re.findall(r'"((?:\w+,)*\w+)"(?= if evidence|,\n)', call)
                  for c in cols.split(",")}
        named |= {c.split(".")[0] for o in re.findall(r'order="([\w.,]+)"', call) for c in o.split(",")}
        assert named, rel
        assert named <= granted, f"{rel} names {sorted(named - granted)} outside the SELECT grant"


def test_the_guard_reads_every_way_the_flag_can_resolve_to_enforce():
    guard = SQL[SQL.index("-- THE GUARD."):SQL.index(GUARD_OPEN)]
    for needle in (
        "f.key = 'db_user_scope'",
        "f.default_variant = 'enforce'",
        "f.rollout_percent > 0 AND f.rollout_variant = 'enforce'",
        "t.flag_key = 'db_user_scope' AND t.variant = 'enforce'",
        "to_regclass('public.feature_flags')",        # a bare database has no flag tables
    ):
        assert needle in guard, needle
    # The flag itself is retired (Trov #199): the registry no longer declares
    # it and a later migration deletes its stored rows. The guard ran once,
    # when this file applied; nothing reads those rows any more.
    from services.feature_flags import REGISTRY

    assert "db_user_scope" not in REGISTRY
    retire = list(MIG_DIR.glob("*_retire_db_user_scope_flag.sql"))
    assert len(retire) == 1 and retire[0].name > NAME
    body = retire[0].read_text(encoding="utf-8")
    assert "DELETE FROM public.feature_flag_targets WHERE flag_key = 'db_user_scope'" in body
    assert "DELETE FROM public.feature_flags WHERE key = 'db_user_scope'" in body
