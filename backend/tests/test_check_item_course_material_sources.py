"""Check items draft from course material only, under the CURRENT rule (Trov
#174).

1. Draft time: a shared chunk is content-addressed, so it can carry the text
   of several documents. One shared before the authorship rule may be a
   classmate's notes; every live source of every chunk is re-checked
   (`_course_material_now`) and a chunk with one that is not course material
   now is skipped. Consent is not asked: it says nothing about who wrote it.

The second half of #174 (a key held until two independent course-material
sources corroborate it, behind `check_item_corroborated_keys`) was deleted
with its flag, never turned on (Trov 199).
"""
from __future__ import annotations

import pytest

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
