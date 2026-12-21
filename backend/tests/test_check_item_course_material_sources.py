"""Check items draft from course material only, under the CURRENT rule, and
behind a flag a key needs two independent course-material sources (Trov #174).

1. Draft time: a shared chunk is content-addressed, so it can carry the text
   of several documents. One shared before the authorship rule may be a
   classmate's notes; every live source of every chunk is re-checked
   (`_course_material_now`) and a chunk with one that is not course material
   now is skipped. Consent is not asked: it says nothing about who wrote it.
2. `check_item_corroborated_keys` (default off): a VERIFIED row keeps its
   verification only when its cited passages come from two course-material
   documents by different uploaders; otherwise it is stored held
   (`key_uncorroborated`). Off, rows are written exactly as before.
"""
from __future__ import annotations

import pytest

from learning.checks import KEY_HOLD_FLAGS, KEY_UNCORROBORATED, held_flags
from services import check_item_service as svc
from services.encryption import encrypt_if_present


class _Tables:
    def __init__(self, rows: dict[str, list[dict]], *, fail: set[str] = frozenset()):
        self.rows, self.fail, self.reads = rows, set(fail), []

    def table(self, name):
        tables = self

        class _Handle:
            def __init__(self):
                self.name = name

            def select(self, columns="*", *, filters=None, **_):
                return tables._read(name, filters or {})

        return _Handle()

    def page_all(self, handle, columns, *, filters=None, order=None):
        return iter(self._read(handle.name, filters or {}))

    def _read(self, name, filters):
        self.reads.append(name)
        if name in self.fail:
            import httpx

            raise httpx.ConnectError("down")
        rows = self.rows.get(name, [])
        for column, op in filters.items():
            if op.startswith("in.("):
                wanted = {v.strip('"') for v in op[4:-1].split(",")}
                rows = [r for r in rows if str(r.get(column)) in wanted]
            elif op == "is.null":
                rows = [r for r in rows if r.get(column) is None]
        return [dict(r) for r in rows]


@pytest.fixture
def tables(monkeypatch):
    def install(rows, **kw):
        fake = _Tables(rows, **kw)
        monkeypatch.setattr(svc, "table", fake.table)
        monkeypatch.setattr(svc, "page_all", fake.page_all)
        return fake
    return install


def _doc(doc_id, user, **over):
    return {"id": doc_id, "user_id": user, "shareability": "course_material",
            "shareability_confidence": 0.9, "share_block_reason": None,
            "extracted_text": encrypt_if_present("Lecture 9: dynamic programming."),
            "index_status": "indexed", "deleted_at": None, **over}


def _chunk(cid):
    return {"id": cid, "chunk_index": 0, "chunk_text": "text", "visibility": "shared", "doc_id": "d-self"}


# ── 1. the draft-time re-check ──────────────────────────────────────────────


def test_a_chunk_also_from_a_students_notes_is_skipped(tables):
    tables({
        "course_chunk_sources": [
            {"chunk_id": "c-ok", "doc_id": "d-self"}, {"chunk_id": "c-ok", "doc_id": "d-slides"},
            {"chunk_id": "c-notes", "doc_id": "d-self"}, {"chunk_id": "c-notes", "doc_id": "d-notes"},
            {"chunk_id": "c-said", "doc_id": "d-said"},
            {"chunk_id": "c-gone", "doc_id": "d-gone"},
        ],
        "documents": [
            _doc("d-slides", "u2"),
            # stored before the rule as course_material; its text says otherwise
            _doc("d-notes", "u3", extracted_text=encrypt_if_present("my notes from lecture 9\nDP!")),
            _doc("d-said", "u4", shareability="personal_notes"),
            _doc("d-gone", "u5", shareability="personal_notes", deleted_at="2026-12-01"),
        ],
    })
    rows = [_chunk(c) for c in ("c-ok", "c-notes", "c-said", "c-gone", "c-alone")]
    kept = svc._course_material_now(rows, "d-self")
    # a deleted source holds nothing up; a chunk only this document produced stays
    assert [r["id"] for r in kept] == ["c-ok", "c-gone", "c-alone"]


def test_a_failed_read_skips_every_chunk(tables):
    tables({}, fail={"course_chunk_sources"})
    assert svc._course_material_now([_chunk("c1")], "d-self") == []


def test_id_less_fallback_passages_are_not_rechecked(tables):
    fake = tables({})
    rows = [{"id": None, "chunk_index": 0, "chunk_text": "x", "doc_id": "d-self"}]
    assert svc._course_material_now(rows, "d-self") == rows
    assert fake.reads == []


def test_a_low_confidence_or_screened_source_is_not_course_material_now():
    assert svc._document_is_course_material_now(_doc("d", "u"))
    assert not svc._document_is_course_material_now(_doc("d", "u", shareability_confidence=0.3))
    assert not svc._document_is_course_material_now(_doc("d", "u", shareability_confidence=None))
    assert not svc._document_is_course_material_now(
        _doc("d", "u", share_block_reason="student_authored:ai_written"))


def test_a_source_the_mcp_connector_wrote_is_not_course_material_now():
    """Grounding audit F6 with Trov #174: a document Claude wrote through the
    MCP is the student's, whatever its label says (documents.source)."""
    assert svc._document_is_course_material_now(_doc("d", "u", source="app"))
    assert not svc._document_is_course_material_now(_doc("d", "u", source="mcp"))
    assert not svc._document_is_course_material_now(_doc("d", "u", source="other"))


# ── 2. the corroboration rule (flag) ────────────────────────────────────────


def _row(cited, *, verified=True):
    return {"id": "i1", "canonical_verified": verified, "source_chunk_ids": list(cited),
            "lint_flags": ["negative_stem"]}


def test_the_flag_is_declared_off_and_server_only():
    from services.feature_flags import REGISTRY

    fd = REGISTRY[svc.CORROBORATION_FLAG]
    assert fd.variants[0] == "off" and fd.client_visible is False
    assert KEY_UNCORROBORATED in KEY_HOLD_FLAGS


def test_two_uploaders_course_material_corroborate_a_key(tables):
    tables({
        "course_chunk_sources": [{"chunk_id": "c1", "doc_id": "d1"}, {"chunk_id": "c2", "doc_id": "d2"}],
        "documents": [_doc("d1", "u1"), _doc("d2", "u2")],
    })
    row = _row(["c1", "c2"])
    svc._hold_uncorroborated([row])
    assert row["canonical_verified"] is True and KEY_UNCORROBORATED not in row["lint_flags"]


@pytest.mark.parametrize("sources,docs", [
    # one uploader, two documents: not independent
    ([("c1", "d1"), ("c2", "d2")], [_doc("d1", "u1"), _doc("d2", "u1")]),
    # the second source is a student's notes
    ([("c1", "d1"), ("c2", "d2")], [_doc("d1", "u1"), _doc("d2", "u2", shareability="personal_notes")]),
    # one source only
    ([("c1", "d1")], [_doc("d1", "u1")]),
])
def test_an_uncorroborated_key_is_held(tables, sources, docs):
    tables({"course_chunk_sources": [{"chunk_id": c, "doc_id": d} for c, d in sources],
            "documents": docs})
    row = _row([c for c, _ in sources])
    svc._hold_uncorroborated([row])
    assert row["canonical_verified"] is False
    assert row["lint_flags"] == ["negative_stem", KEY_UNCORROBORATED]
    assert held_flags(row["lint_flags"], row["canonical_verified"])


def test_a_failed_read_holds_and_a_held_row_is_left_alone(tables):
    tables({}, fail={"course_chunk_sources"})
    verified, already = _row(["c1"]), _row(["c1"], verified=False)
    svc._hold_uncorroborated([verified, already])
    assert verified["canonical_verified"] is False and KEY_UNCORROBORATED in verified["lint_flags"]
    assert already["lint_flags"] == ["negative_stem"]


def test_off_the_rule_is_never_read(monkeypatch):
    """Byte-identical while off: `_store_screened` asks the flag and skips."""
    monkeypatch.setattr("services.feature_flags.flag_on", lambda key, user: False)
    assert svc._corroboration_on() is False
    called = []
    monkeypatch.setattr(svc, "_hold_uncorroborated", lambda rows: called.append(rows))
    monkeypatch.setattr(svc, "review_statuses", lambda *a, **k: {})
    monkeypatch.setattr(svc, "audit_holds", lambda *a, **k: {})
    monkeypatch.setattr(svc, "_stored_ids", lambda ids: set())
    monkeypatch.setattr(svc, "_insert_new", lambda rows: set())
    svc._store_screened("course-1", "dp", None, [])
    assert called == []
