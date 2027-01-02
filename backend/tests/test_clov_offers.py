"""What Clov offers besides its words (services/clov/offers.py)."""
import pytest

from services.clov import offers
from services.clov.sources import Source

TEXT = "Hashing\nLate work loses 10 percent “a day”.\nA hash table has  buckets."


def notes(text=TEXT, *, editable=True, document_id="d1"):
    return Source(view="notes", name="Lab 2.pdf", document_id=document_id, text=text, whole=text, editable=editable)


def original():
    return Source(view="original", name="Lab 2.pdf", document_id="d1", text=TEXT, whole=TEXT)


def take(reply, *sources):
    return offers.take(reply, list(sources) or [notes()])


def test_a_change_is_about_a_line_that_is_in_the_notes():
    words, edits, blocks = take(
        'I corrected the rate.\n<<<change\n- Late work loses 10 percent "a day".\n===\n- Late work loses 5 percent a day.\n>>>\n'
        "<<<change\nThis line is nowhere.\n===\nx\n>>>\n<<<change\nHashing\n===\nHashing\n>>>")
    assert words == "I corrected the rate." and blocks == []
    assert edits == [{
        "document_id": "d1", "old": 'Late work loses 10 percent "a day".',
        "new": "Late work loses 5 percent a day.", "add": False,
    }]


def test_a_line_can_be_deleted_and_changed_only_once():
    _, edits, _ = take("Done.\n<<<change\nHashing\n===\n>>>\n<<<change\nHashing\n===\nHash tables\n>>>")
    assert [(e["old"], e["new"]) for e in edits] == [("Hashing", "")]


def test_something_new_goes_after_a_line_or_at_the_end():
    _, edits, _ = take(
        "Added.\n<<<add\nA hash table has buckets.\n===\n## Collisions\n- Two keys, **one** bucket\n>>>\n"
        "<<<add\nnowhere\n===\nAt the end\n>>>")
    assert [(e["old"], e["new"], e["add"]) for e in edits] == [
        ("A hash table has buckets.", "## Collisions\n- Two keys, one bucket", True), ("", "At the end", True)]


@pytest.mark.parametrize("source", [original(), notes(editable=False)])
def test_nothing_is_changed_where_there_are_no_notes_to_change(source):
    reply = "Done.\n<<<change\nHashing\n===\nHash tables\n>>>\n<<<add\nHashing\n===\nx\n>>>"
    assert take(reply, source) == ("Done.", [], [])
    assert "<<<change" not in offers.instructions([source], rewrite=False)


def test_the_right_notes_are_changed_when_two_are_open():
    _, edits, _ = take("Done.\n<<<change\nTrees\n===\nBinary trees\n>>>", notes(), notes("Trees", document_id="d2"))
    assert edits[0]["document_id"] == "d2"


def test_the_blocks():
    words, _, blocks = take("""Here is all of it.
<<<cards
Hash | A key's **bucket**
no back
>>>
<<<table
Term | Meaning | Use
--- | --- | ---
Hash | Bucket
>>>
<<<chart pie | Grading
Homework | 40%
Final | about 1,035.5 points
nothing | here
>>>""")
    assert words == "Here is all of it."
    assert blocks == [
        {"kind": "cards", "cards": [{"front": "Hash", "back": "A key's bucket"}]},
        {"kind": "table", "rows": [["Term", "Meaning", "Use"], ["Hash", "Bucket", ""]]},
        {"kind": "chart", "chart": "pie", "title": "Grading",
         "points": [{"label": "Homework", "value": 40.0}, {"label": "Final", "value": 1035.5}]},
    ]
    assert take("<<<question\nWhat is a hash?\n===\nA number\n>>>")[::2] == (
        "Here you go.", [{"kind": "question", "question": "What is a hash?", "answer": "A number"}])


def test_what_is_broken_or_cut_short_is_not_shown():
    for broken in ("<<<cards\nHash | A", "<<<chart bar\nonly | 1\n>>>", "<<<spell\nx\n>>>", "<<<question\nq\n>>>"):
        assert take(f"Sure.\n{broken}") == ("Sure.", [], [])
    assert "Try asking" in take("<<<table\n>>>")[0]


def test_a_rewrite_can_hold_nothing_else():
    assert offers.instructions([notes()], rewrite=True) == ""
    assert "<<<change" in offers.instructions([notes()], rewrite=False)
    assert "<<<change" not in offers.instructions([notes("")], rewrite=False)
