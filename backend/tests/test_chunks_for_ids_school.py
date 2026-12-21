"""`rag_service.chunks_for_ids` runs as the service role (#1105), so the
`course_chunks` SELECT policy's school half (`app_auth.chunk_in_reader_school`)
no longer applies on its own: `chunk_visibility.shared_in_reader_school`
applies it in code. A student reads someone else's SHARED chunk only when one
of its live source documents is at a school they are enrolled at (NULL school
matching only NULL); their own rows stay theirs. No DB: table()/page_all are
faked over one in-memory catalog."""

from __future__ import annotations

import re
from unittest.mock import MagicMock

import pytest

_QUOTED = re.compile(r'"((?:[^"\\]|\\.)*)"|([^,]+)')


def _matches(row: dict, filters: dict) -> bool:
    for col, op in (filters or {}).items():
        val = row.get(col)
        if op.startswith("eq."):
            if str(val) != op[3:]:
                return False
        elif op.startswith("in.(") and op.endswith(")"):
            wanted = {
                (q.replace('\\"', '"').replace("\\\\", "\\") if q else b)
                for q, b in _QUOTED.findall(op[4:-1])
            }
            if val not in wanted:
                return False
        else:  # pragma: no cover - a filter this fake does not know
            raise AssertionError(f"unexpected filter {col}={op}")
    return True


@pytest.fixture
def db(monkeypatch):
    import services.academics as academics
    import services.chunk_visibility as cv
    import services.rag_service as rag

    tables: dict[str, list[dict]] = {
        "courses": [
            {"id": "BU-CS111", "school_id": "bu"},
            {"id": "BU-CS112", "school_id": "bu"},
            {"id": "NEU-CS111", "school_id": "neu"},
            {"id": "OPEN-101", "school_id": None},
        ],
        "course_offerings": [
            {"id": "o-bu111", "course_id": "BU-CS111"},
            {"id": "o-bu112", "course_id": "BU-CS112"},
            {"id": "o-neu111", "course_id": "NEU-CS111"},
            {"id": "o-open", "course_id": "OPEN-101"},
        ],
        "enrollments": [],
        "documents": [],
        "course_chunk_sources": [],
        "course_chunk_contributors": [],
        "course_chunks": [],
    }
    calls: list[str] = []

    def factory(name):
        handle = MagicMock(name=name)

        def select(columns="*", filters=None, **kw):
            calls.append(name)
            return [dict(r) for r in tables[name] if _matches(r, filters)]

        handle.select.side_effect = select
        return handle

    def fake_page_all(handle, columns="*", *, filters=None, order, **kw):
        yield from handle.select(columns, filters=filters)

    for mod in (rag, cv, academics):
        monkeypatch.setattr(mod, "table", factory)
    monkeypatch.setattr(cv, "page_all", fake_page_all)
    monkeypatch.setattr(rag, "decrypt_if_present", lambda s, **_: s)
    return tables, calls


def _chunk(cid, *, visibility="shared", uploader="u-other"):
    return {"id": cid, "course_id": "CS111", "chunk_text": f"t-{cid}",
            "visibility": visibility, "uploader_id": uploader}


def _source(tables, cid, doc, offering, *, deleted=False):
    tables["course_chunk_sources"].append({"chunk_id": cid, "doc_id": doc})
    tables["documents"].append(
        {"id": doc, "offering_id": offering, "deleted_at": "2026-12-01T00:00:00Z" if deleted else None}
    )


def _read(ids, reader="u1"):
    from services.rag_service import chunks_for_ids

    return [r["id"] for r in chunks_for_ids(ids, user_id=reader)]


def test_a_shared_chunk_from_the_readers_school_is_kept(db):
    tables, _ = db
    tables["enrollments"].append({"id": "e1", "user_id": "u1", "offering_id": "o-bu111"})
    tables["course_chunks"].append(_chunk("same"))
    _source(tables, "same", "d1", "o-bu112")  # another course, the same school
    assert _read(["same"]) == ["same"]


def test_a_shared_chunk_from_another_school_is_dropped(db):
    tables, _ = db
    tables["enrollments"].append({"id": "e1", "user_id": "u1", "offering_id": "o-bu111"})
    tables["course_chunks"].append(_chunk("other"))
    _source(tables, "other", "d2", "o-neu111")
    assert _read(["other"]) == []


def test_one_source_in_the_readers_school_is_enough(db):
    tables, _ = db
    tables["enrollments"].append({"id": "e1", "user_id": "u1", "offering_id": "o-bu111"})
    tables["course_chunks"].append(_chunk("both"))
    _source(tables, "both", "d2", "o-neu111")
    _source(tables, "both", "d3", "o-bu111")
    assert _read(["both"]) == ["both"]


def test_a_source_in_trash_does_not_count(db):
    tables, _ = db
    tables["enrollments"].append({"id": "e1", "user_id": "u1", "offering_id": "o-bu111"})
    tables["course_chunks"].append(_chunk("trashed"))
    _source(tables, "trashed", "d4", "o-bu111", deleted=True)
    assert _read(["trashed"]) == []


def test_a_schoolless_course_reads_only_the_schoolless_pool(db):
    tables, _ = db
    tables["enrollments"].append({"id": "e1", "user_id": "u1", "offering_id": "o-open"})
    tables["course_chunks"] += [_chunk("open"), _chunk("bu")]
    _source(tables, "open", "d5", "o-open")
    _source(tables, "bu", "d6", "o-bu111")
    assert _read(["open", "bu"]) == ["open"]


def test_a_school_reader_does_not_read_the_schoolless_pool(db):
    tables, _ = db
    tables["enrollments"].append({"id": "e1", "user_id": "u1", "offering_id": "o-bu111"})
    tables["course_chunks"].append(_chunk("open"))
    _source(tables, "open", "d5", "o-open")
    assert _read(["open"]) == []


def test_a_reader_with_no_enrollment_reads_only_unsourced_shared_rows(db):
    tables, _ = db
    tables["course_chunks"] += [_chunk("sourced"), _chunk("unsourced")]
    _source(tables, "sourced", "d1", "o-bu111")
    assert _read(["sourced", "unsourced"]) == ["unsourced"]


def test_an_unsourced_shared_chunk_passes_as_in_sql(db):
    tables, calls = db
    tables["enrollments"].append({"id": "e1", "user_id": "u1", "offering_id": "o-bu111"})
    tables["course_chunks"].append(_chunk("bare"))
    assert _read(["bare"]) == ["bare"]
    assert "documents" not in calls and "enrollments" not in calls, "no source, nothing more to read"


def test_own_private_and_contributed_chunks_are_kept_whatever_the_school(db):
    tables, _ = db
    tables["enrollments"].append({"id": "e1", "user_id": "u1", "offering_id": "o-bu111"})
    tables["course_chunks"] += [
        _chunk("mine-private", visibility="private", uploader="u1"),
        _chunk("mine-shared", uploader="u1"),
        _chunk("contributed", uploader="u-other"),
        _chunk("someone-private", visibility="private", uploader="u-other"),
    ]
    for cid, doc in (("mine-private", "d7"), ("mine-shared", "d8"), ("contributed", "d9")):
        _source(tables, cid, doc, "o-neu111")
    tables["course_chunk_contributors"].append({"chunk_id": "contributed", "user_id": "u1"})
    got = _read(["mine-private", "mine-shared", "contributed", "someone-private"])
    assert got == ["mine-private", "mine-shared", "contributed"]


def test_the_school_rule_reads_once_per_call_not_per_chunk(db):
    tables, calls = db
    tables["enrollments"].append({"id": "e1", "user_id": "u1", "offering_id": "o-bu111"})
    for i in range(20):
        tables["course_chunks"].append(_chunk(f"c{i}"))
        _source(tables, f"c{i}", f"d{i}", "o-bu111" if i % 2 else "o-neu111")
    got = _read([f"c{i}" for i in range(20)])
    assert got == [f"c{i}" for i in range(20) if i % 2]
    for name in ("course_chunk_sources", "documents", "enrollments", "course_offerings", "courses"):
        assert calls.count(name) == 1, (name, calls)
