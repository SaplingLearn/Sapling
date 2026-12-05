"""The passage a question was written from (spec §9.2's study-guide drawer).

The drawer is help, not the quiz, and almost every test here is about what
it must NOT do: show a passage for a question that was not written from
one, show a chunk the item does not name, or take the quiz down when the
look-up fails.
"""
from __future__ import annotations

import pytest

from services.quiz_v2 import passages


class _Table:
    """One `course_chunks` read, recorded."""

    def __init__(self, rows, *, raises=False):
        self._rows = rows
        self._raises = raises
        self.filters = None

    def select(self, _cols, *, filters=None, **_kw):
        self.filters = filters
        if self._raises:
            raise RuntimeError("PostgREST is down")
        return self._rows


@pytest.fixture
def chunks(monkeypatch):
    """Patch `table` where passages LOOKS IT UP, and hand back plaintext."""
    held = {}

    def install(rows, *, raises=False):
        held["t"] = _Table(rows, raises=raises)
        monkeypatch.setattr(passages, "table", lambda _name: held["t"])
        return held["t"]

    # The drawer reads a 🔒 column; the binding is covered by the encryption
    # suite, so here the cell just opens to what was put in it.
    monkeypatch.setattr(passages, "decrypt_if_present", lambda v, **_k: v)
    monkeypatch.setattr(passages, "bind", lambda *_a, **_k: "bind")
    return install


def _item(**over):
    base = {
        "id": "qi_1",
        "concept_node_id": "node_mitosis",
        "source_json": {
            "kind": "material",
            "doc_title": "Lecture 7",
            "locator": "slide 14",
            "chunk_ids": ["c2", "c1"],
        },
    }
    base.update(over)
    return base


def test_reads_the_chunks_the_item_names(chunks):
    chunks([
        {"id": "c1", "chunk_text": "Cohesin holds them together."},
        {"id": "c2", "chunk_text": "The stages run in a fixed order."},
    ])
    out = passages.passages_for_item(_item())
    # In the ITEM's order, not the database's: the writer quoted them in an
    # order, and re-sorting them would make the drawer read as a different
    # passage from the one the question came out of.
    assert [p["chunk_id"] for p in out] == ["c2", "c1"]
    assert out[0]["text"] == "The stages run in a fixed order."


def test_shows_nothing_for_a_question_not_written_from_material():
    # A `catalog` or `general` question was not written from a passage, and
    # inventing one would cite the student to something nobody read.
    for kind in ("catalog", "general"):
        item = _item(source_json={"kind": kind, "chunk_ids": ["c1"]})
        assert passages.passages_for_item(item) == []


def test_shows_nothing_when_the_item_names_no_chunk():
    assert passages.passages_for_item(_item(source_json={"kind": "material"})) == []


def test_asks_only_for_the_ids_on_the_item(chunks):
    # The ids come off the item, never off the request: a student must not
    # be able to ask for a passage by id and be shown one that was never
    # theirs.
    t = chunks([])
    passages.passages_for_item(_item())
    assert t.filters == {"id": "in.(c2,c1)"}


def test_caps_a_runaway_chunk_list(chunks):
    t = chunks([])
    many = [f"c{i}" for i in range(50)]
    passages.passages_for_item(_item(source_json={"kind": "material", "chunk_ids": many}))
    asked = t.filters["id"].removeprefix("in.(").removesuffix(")").split(",")
    assert len(asked) == passages.MAX_CHUNKS


def test_a_failed_lookup_is_an_empty_drawer_not_a_failed_question(chunks):
    # The drawer is help. An outage in it must not take down the question.
    chunks([], raises=True)
    assert passages.passages_for_item(_item()) == []


def test_drops_a_chunk_that_will_not_open(chunks, monkeypatch):
    # A cell bound to a different row reads as None (M13) rather than
    # raising; an empty passage is nothing to show, which is true.
    chunks([{"id": "c1", "chunk_text": None}, {"id": "c2", "chunk_text": "Kept."}])
    out = passages.passages_for_item(_item())
    assert [p["chunk_id"] for p in out] == ["c2"]


def test_drops_a_chunk_the_database_does_not_have(chunks):
    chunks([{"id": "c1", "chunk_text": "Only this one survived."}])
    assert [p["chunk_id"] for p in passages.passages_for_item(_item())] == ["c1"]


def test_the_drawer_and_the_source_chip_cannot_disagree(chunks):
    chunks([{"id": "c1", "chunk_text": "a"}, {"id": "c2", "chunk_text": "b"}])
    out = passages.drawer_for(_item(), concept="Mitosis")
    assert out["concept"] == "Mitosis"
    assert out["kind"] == "material"
    # Both built from the item's own source_json, so the drawer's heading
    # and the chip above the question always name the same document.
    assert out["source"] == "Lecture 7, slide 14"
    assert out["title"] == "Lecture 7"
    assert out["paragraphs"] == ["b", "a"]


def test_a_general_question_still_answers_the_drawer():
    # Not a 404: the student pressed G and deserves an answer, which is
    # "there is nothing behind this one".
    out = passages.drawer_for(_item(source_json={"kind": "general"}), concept="Mitosis")
    assert out["kind"] == "general"
    assert out["paragraphs"] == []
    assert out["title"] == "Mitosis"
