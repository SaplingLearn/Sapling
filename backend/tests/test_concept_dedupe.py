"""services/concept_dedupe.py: near-duplicate concepts merge, and a document
adds at most MAX_NEW_CONCEPTS_PER_DOCUMENT new ones."""
from __future__ import annotations

import asyncio
from unittest.mock import patch

from services.concept_dedupe import (
    MAX_NEW_CONCEPTS_PER_DOCUMENT,
    canonical_concepts,
    same_concept,
)


def test_same_concept_merges_plurals_word_order_and_stop_words():
    assert same_concept("Tree", "Trees")
    assert same_concept("The Call Stack", "Call Stack")
    assert same_concept("Binary Search Tree", "Binary Search Trees")
    assert same_concept("Binary Search Tree", "Binary Search Tree Insertion")


def test_one_word_name_never_swallows_a_longer_one():
    assert not same_concept("Data", "Data Structures")
    assert not same_concept("Trees", "Binary Search Trees")
    assert not same_concept("Recursion", "Tail Recursion")


def test_distinct_concepts_stay_apart():
    assert not same_concept("Type I Error", "Type II Error")
    assert not same_concept("Vitamin A", "Vitamin B")
    assert not same_concept("Newton's 1st Law", "Newton's 2nd Law")
    assert not same_concept("Linear Regression", "Logistic Regression")
    assert not same_concept("Big-O Notation", "Algorithm Complexity")


def test_canonical_replaces_near_duplicates_with_the_existing_name():
    out = canonical_concepts(
        ["Call Stack", "Binary Search Trees", "Hash Tables"],
        ["The Call Stack", "Binary Search Tree"],
    )
    assert out == ["The Call Stack", "Binary Search Tree", "Hash Tables"]


def test_canonical_collapses_duplicates_within_the_batch():
    assert canonical_concepts(["Hash Table", "Hash Tables", "hash table"], []) == ["Hash Table"]


def test_cap_counts_only_new_concepts():
    new = [f"Topic Number {w}" for w in ("Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel")]
    existing = ["Graph Search Basics"]
    out = canonical_concepts(["Graph Search Basics", *new], existing, limit=MAX_NEW_CONCEPTS_PER_DOCUMENT)
    assert out[0] == "Graph Search Basics"
    assert out[1:] == new[:MAX_NEW_CONCEPTS_PER_DOCUMENT]


def test_blank_names_are_dropped():
    assert canonical_concepts(["", "  ", "Sorting"], []) == ["Sorting"]


def test_merge_writes_canonical_names_capped():
    from agents.tools import graph

    writes: list[dict] = []
    words = ("Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliet")
    names = ["Call Stack", *[f"Topic {w}" for w in words]]
    with (
        patch.object(graph, "course_concept_names_all", return_value=["The Call Stack"]),
        patch.object(graph, "apply_graph_update", side_effect=lambda u, p, c, **_: writes.append(p)),
    ):
        out = asyncio.run(graph.merge_concepts_to_graph("u1", "c1", names))
    assert out.names[0] == "The Call Stack"
    assert len(out.names) == 1 + MAX_NEW_CONCEPTS_PER_DOCUMENT
    assert out.capped() == {"kept": 6, "found": 10, "limit": 6, "similar": 1}
    assert [n["concept_name"] for n in writes[0]["new_nodes"]] == out.names


def test_merge_with_nothing_to_write_skips_the_db():
    from agents.tools import graph

    with (
        patch.object(graph, "course_concept_names_all", side_effect=AssertionError("read")),
        patch.object(graph, "apply_graph_update", side_effect=AssertionError("write")),
    ):
        assert asyncio.run(graph.merge_concepts_to_graph("u1", "c1", ["", " "])).names == []


def test_plan_reports_the_cap_only_when_it_left_concepts_out():
    from services.concept_dedupe import plan_concepts

    names = ["The Call Stack", *[f"Topic {w}" for w in ("Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf")]]
    plan = plan_concepts(names, ["Call Stack"], limit=6)
    assert plan.capped() == {"kept": 6, "found": 7, "limit": 6, "similar": 1}
    assert plan_concepts(names[:4], ["Call Stack"], limit=6).capped() is None


def test_upload_cap_report_reads_the_course_before_the_merge():
    from agents import document

    names = [f"Topic {w}" for w in ("Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel")]
    with patch.object(document, "course_concept_names_all", return_value=["Topic Alpha"]):
        capped = asyncio.run(document._step_cap_report("u1", "c1", names))
    assert capped is not None and capped.model_dump() == {"kept": 6, "found": 7, "limit": 6, "similar": 1}
    with patch.object(document, "course_concept_names_all", return_value=[]):
        assert asyncio.run(document._step_cap_report("u1", "c1", names[:3])) is None
