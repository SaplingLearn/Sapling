"""Whether material covers a topic (services/grounding/coverage.py, #1032)."""
from __future__ import annotations

import pytest

from services import grounding


@pytest.mark.parametrize(("topic", "text", "similarity", "expected"), [
    # the text names the topic: enough over any similarity
    ("Recursion", "A recursive call needs a base case.", 0.56, True),
    ("Two's Complement", "In two's complement, flip the bits and add one.", 0.6, True),
    ("Binary Search Trees", "Deleting from a binary search tree.", None, True),
    # it clears retrieval's 0.55 floor and is about something else
    ("Quantum Computing", "Recursion needs a base case.", 0.62, False),
    ("Binary Trees", "Binary numbers use two digits.", 0.66, False),  # one word of two is not the topic
    # the same idea in other words: only a strong similarity says so
    ("Big O Notation", "Asymptotic running time ignores constants.", 0.71, True),
    ("Big O Notation", "Asymptotic running time ignores constants.", 0.69, False),
    # a topic with no word to look for is judged by similarity alone
    ("\u4e8c\u53c9\u6811", "Binary trees.", 0.6, False),
    ("AND, OR, NOT", "Logic gates.", 0.6, False),
    # the class or an exam names no subject: anything of the class's covers it
    ("Midterm 2", "Recursion needs a base case.", 0.56, True),
    ("Recursion", "", 0.9, False),
])
def test_covers(topic, text, similarity, expected):
    assert grounding.covers(topic, [(text, similarity)]) is expected


def test_no_material_covers_nothing_and_one_text_that_does_is_enough():
    assert not grounding.covers("Recursion", []) and not grounding.covers("Midterm 2", [])
    assert grounding.covers("Recursion", [("Arrays.", 0.6), ("Recursion.", 0.58)])
    # the words must meet in one text, not across several
    assert not grounding.covers("Merge Sort", [("Merge two branches.", 0.6), ("Sort the mail.", 0.6)])


def test_only_the_class_or_an_assessment_names_the_class():
    assert all(grounding.names_class(t) for t in ("the final exam", "Midterm 2", "everything", "whole course"))
    assert not any(grounding.names_class(t) for t in ("", "Recursion", "Midterm Recursion", "Classes", "2"))
