"""#560: a document's chunks are stored with its offering's real term and school.

They used to carry the constants "current" and "". The columns are metadata
about the row's last upload, like `doc_id`: the id, and so the dedupe, does not
change with them.
"""
from unittest.mock import patch

import httpx
import pytest

from services import academics, chunk_origin as co, rag_service
from services.chunk_origin import UNKNOWN_ORIGIN, ChunkOrigin, chunk_origin

_ROWS = {
    "course_offerings": [{"id": "off-1", "course_id": "course-1", "term_id": "fall-2026"}],
    "terms": [{"id": "fall-2026", "label": "Fall 2026", "sort_key": 20263}],
    "courses": [{"id": "course-1", "school_id": "school-bu"}],
}


@pytest.fixture
def db(monkeypatch):
    rows = {name: [dict(r) for r in found] for name, found in _ROWS.items()}

    class _Table:
        def __init__(self, name):
            self.name = name

        def select(self, columns="*", filters=None, limit=None, **_):
            wanted = (filters or {})["id"].removeprefix("eq.")
            return [r for r in rows[self.name] if r["id"] == wanted]

    monkeypatch.setattr(academics, "table", _Table)
    monkeypatch.setattr(co, "table", _Table)
    return rows


def test_the_offering_gives_the_term_and_the_school(db):
    # The term is a `terms.id`; the section is unknown, so never claimed.
    assert chunk_origin("off-1") == ChunkOrigin("fall-2026", "school-bu", None)


def test_a_typed_course_has_a_term_and_no_school(db):
    db["courses"][0]["school_id"] = None
    assert chunk_origin("off-1") == ChunkOrigin("fall-2026", None)


@pytest.mark.parametrize("offering_id", [None, "", "gone"])
def test_an_unknown_offering_is_unknown_not_guessed(db, offering_id):
    assert chunk_origin(offering_id) == UNKNOWN_ORIGIN


def test_a_failed_read_never_fails_the_index(monkeypatch):
    def down(name):
        raise httpx.ConnectError("down")

    monkeypatch.setattr(academics, "table", down)
    assert chunk_origin("off-1") == UNKNOWN_ORIGIN


def _index(doc_id, user_id, origin, visibility="shared"):
    with (
        patch.object(rag_service, "_embed_documents_batch", return_value=[[0.1] * 768]),
        patch.object(rag_service, "table") as table,
        patch.object(rag_service, "record_contributors"),
        patch.object(rag_service, "_reconcile_if_consent_changed"),
    ):
        rag_service.index_document_chunks_detailed(
            "CAS CS 330", doc_id, user_id, ["memoization basics"],
            visibility=visibility, category="slides", origin=origin,
        )
        [(args, kwargs)] = table.return_value.upsert.call_args_list
    assert kwargs == {"on_conflict": "id"}
    return args[0][0]


@pytest.mark.parametrize("visibility", ["shared", "private"])
def test_the_row_carries_the_real_term_and_school(visibility):
    row = _index("doc-1", "u1", ChunkOrigin("fall-2026", "school-bu"), visibility)
    assert (row["semester"], row["school"], row["section_id"]) == ("fall-2026", "school-bu", None)


def test_the_same_text_in_two_terms_is_still_one_row():
    """The id leaves the term out, so the later upload's term lands on the same
    row together with its doc_id. Why nothing may filter on the column."""
    fall = _index("doc-fall", "u1", ChunkOrigin("fall-2026", "school-bu"))
    spring = _index("doc-spring", "u2", ChunkOrigin("spring-2027", "school-bu"))
    assert fall["id"] == spring["id"] == rag_service.chunk_id("CAS CS 330", "memoization basics")
    assert (spring["doc_id"], spring["semester"]) == ("doc-spring", "spring-2027")
