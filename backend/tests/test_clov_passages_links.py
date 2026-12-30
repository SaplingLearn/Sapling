"""What Clov reads of a long document, and the quotes its answers rest on."""
import pytest

from services.clov import links, passages
from services.clov.sources import Source

LONG = "\n\n".join(
    ["Cell Biology, week 4. This lecture covers energy."]
    + [f"Filler paragraph number {i}. " + "Nothing of interest is said here. " * 30 for i in range(40)]
    + ["The mitochondria makes ATP by oxidative phosphorylation across the inner membrane. " * 3]
    + [f"More filler {i}. " + "Still nothing of interest. " * 30 for i in range(40)]
)


def test_a_question_finds_its_passage_deep_in_a_long_document():
    found = passages.best(LONG, "How do mitochondria make ATP?", 6_000)
    assert found.startswith("Cell Biology, week 4.")
    assert "oxidative phosphorylation" in found
    assert "[...]" in found and len(found) <= 6_000


def test_the_parts_keep_the_documents_order_and_all_of_its_text():
    assert "".join(passages.split(LONG)) == LONG
    found = passages.best(LONG, "filler number 3, filler number 30", 8_000)
    assert found.index("number 3.") < found.index("number 30.")


def test_a_question_with_no_word_of_the_document_finds_nothing():
    assert passages.best(LONG, "Summarize the main points of this document", 6_000) is None
    assert passages.best(LONG, "", 6_000) is None


def test_one_paragraph_longer_than_a_part_is_cut_between_words():
    text = "word " * 2_000
    assert all(len(p) <= 1_500 for p in passages.split(text))
    assert "".join(passages.split(text)) == text


DOC = Source(view="original", name="Lab 2.pdf", document_id="d1", text="",
             whole="**Late work** loses 10 percent a day,\nup to three days.\n\nThe pho-\ntosynthesis lab is graded.")
NOTES = Source(view="notes", name="Lab 2.pdf", document_id="d1", text="", whole="late work loses 10 percent a day")


def test_quoted_words_become_a_link_and_leave_the_reply():
    reply, found = links.take(
        "You lose a tenth a day. [[1: Late work loses 10 percent a day]] Hand it in early.", [DOC])
    assert reply == "You lose a tenth a day. Hand it in early."
    assert found == [{"document_id": "d1", "name": "Lab 2.pdf", "quote": "Late work loses 10 percent a day"}]


@pytest.mark.parametrize("mark", [
    "[[1: late work loses 50 percent a day]]",  # not what it says
    "[[2: late work loses 10 percent a day]]",  # the student's notes
    "[[7: late work loses 10 percent a day]]",  # no such document
    "[[1: lab]]",                               # says nothing about where
])
def test_words_that_are_not_there_are_no_link_and_never_shown(mark):
    assert links.take(f"An answer. {mark}", [DOC, NOTES]) == ("An answer.", [])


def test_layout_does_not_hide_the_words():
    _, found = links.take("A [[1: loses 10 percent a day, up to three days]] B [[1: The photosynthesis lab is graded]]", [DOC])
    assert len(found) == 2


def test_a_mark_cut_short_is_not_shown_and_a_link_is_not_repeated():
    mark = "[[1: Late work loses 10 percent a day]]"
    reply, found = links.take(f"One. {mark} Two. {mark} Three. [[1: The pho", [DOC])
    assert reply == "One. Two. Three."
    assert len(found) == 1
