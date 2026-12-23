"""Which graph concepts each exam and assignment covers (services/assessment_links.py).

The owner's report (2026-12-06): picking an exam in New plan or the Study hub
showed no concepts, because the outline was tied to the graph by EXACT topic
name, and the outline agent names topics on its own. These pin the link by
concept id, units covering their topics, the deterministic fallbacks, and the
real CAS CS 112 case that linked nothing.
"""
from __future__ import annotations

import pytest
from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel

from agents.topic_checklist import ChecklistTopic, TopicOutline, normalized_name, topic_checklist_agent
from services.assessment_links import assessment_concepts, name_tokens, names_match, topic_concepts


def _outline(*topics: dict) -> TopicOutline:
    return TopicOutline.model_validate({"topics": [
        {"description": f"About {t['name']}.", "importance": 0.5, "source_ids": ["s"], **t} for t in topics
    ]})


def _node(node_id: str, name: str, created: str = "2026-09-01") -> dict:
    return {"id": node_id, "concept_name": name, "created_at": f"{created}T12:00:00+00:00"}


def _item(item_id: str, title: str, due: str, kind: str = "exam") -> dict:
    return {"id": item_id, "title": title, "due_date": due, "assignment_type": kind}


# ── The CAS CS 112 case (the owner's local account, 2026-12-06) ─────────────

CS112_NODES = [_node(f"n{i}", name, created) for i, (name, created) in enumerate([
    ("Classes and Objects", "2026-09-08"), ("References and Aliasing", "2026-09-13"),
    ("Big-O Notation", "2026-09-18"), ("ArrayLists and Resizing", "2026-09-23"),
    ("Recursion", "2026-09-28"), ("Linked Lists", "2026-10-03"), ("Stacks and Queues", "2026-10-08"),
    ("Merge Sort and Quicksort", "2026-10-13"), ("Recursive Backtracking", "2026-10-18"),
    ("Binary Search Trees", "2026-10-23"), ("Tree Traversals", "2026-10-28"),
    ("Hash Tables", "2026-11-02"), ("Heaps and Priority Queues", "2026-11-07"),
])]
ID = {n["concept_name"]: n["id"] for n in CS112_NODES}
ID_INDEX = {n["concept_name"]: i for i, n in enumerate(CS112_NODES)}
CS112_ITEMS = [
    _item("ps5", "Problem Set 5: ArrayList Implementation", "2026-10-09", "homework"),
    _item("mid1", "Midterm 1", "2026-10-22"),
    _item("ps6", "Problem Set 6: Linked Lists", "2026-11-20", "homework"),
    _item("ps7", "Problem Set 7: Binary Search Trees", "2026-12-10", "homework"),
    _item("mid2", "Midterm 2", "2026-12-14"),
    _item("final", "Final Exam", "2026-12-21"),
]
# The stored outline's topics (its own names; units over leaves).
CS112_TOPICS = [
    ("Pointer-Based Structures", ""), ("Tree Structures", ""), ("Algorithm Complexity", ""),
    ("Linked Lists", "Pointer-Based Structures"), ("Node Insertion and Deletion", "Pointer-Based Structures"),
    ("Tail Pointer", "Pointer-Based Structures"), ("Doubly Linked Lists", "Pointer-Based Structures"),
    ("Binary Search Trees", "Tree Structures"), ("BST Property", "Tree Structures"),
    ("BST Search and Insertion", "Tree Structures"), ("BST Deletion", "Tree Structures"),
    ("Tree Height and Balance", "Tree Structures"), ("Degenerate Trees", "Tree Structures"),
    ("Big-O Notation", "Algorithm Complexity"),
]


def _old_exact_name_links(outline: TopicOutline, nodes: list[dict]) -> dict[str, set[str]]:
    """The link this replaced (services/plans/options.py::outline_links and
    the hub's studyModel.conceptIdsForExam before 2026-12-06): a topic's node
    by exact normalised name, given to the assessments the topic lists."""
    by_name = {normalized_name(n["concept_name"]): n["id"] for n in nodes}
    out: dict[str, set[str]] = {}
    for topic in outline.topics:
        node = by_name.get(normalized_name(topic.name))
        for a in topic.assessment_ids if node else []:
            out.setdefault(a, set()).add(node)
    return out


def test_cs112_stored_outline_links_by_title_and_the_exams_by_calendar():
    stored = _outline(*({"name": n, "parent": p} for n, p in CS112_TOPICS))
    assert _old_exact_name_links(stored, CS112_NODES) == {}
    # The stored outline lists no exam and its evidence has no syllabus (the
    # exams are bare titles). The problem sets name their concept; the exams
    # fall to the calendar: Midterm 1 what was added by its day, Midterm 2
    # what was added since Midterm 1, the final the whole course (owner,
    # 2026-12-11: a bare "Final Exam" selecting nothing was the bug).
    links = assessment_concepts(stored, CS112_NODES, CS112_ITEMS)
    order = [n["id"] for n in CS112_NODES]
    assert links == {
        "ps6": [ID["Linked Lists"]], "ps7": [ID["Binary Search Trees"]],
        "mid1": order[:ID_INDEX["Binary Search Trees"]],
        "mid2": order[ID_INDEX["Binary Search Trees"]:],
        "final": order,
    }


def test_cs112_regenerated_outline_links_exams_through_ids_and_units():
    # What a regeneration returns: units listing the exams, topics naming the
    # concepts they cover by id, under names that match no node.
    regenerated = _outline(
        {"name": "Pointer-Based Structures", "assessment_ids": ["mid1", "final"]},
        {"name": "Tree Structures", "assessment_ids": ["mid2", "final"]},
        {"name": "Algorithm Complexity", "assessment_ids": ["mid1"], "concept_ids": [ID["Big-O Notation"]]},
        {"name": "Node Insertion and Deletion", "parent": "Pointer-Based Structures",
         "concept_ids": [ID["Linked Lists"]]},
        {"name": "Tail Pointer", "parent": "Pointer-Based Structures", "concept_ids": [ID["Linked Lists"]]},
        {"name": "BST Search and Insertion", "parent": "Tree Structures",
         "concept_ids": [ID["Binary Search Trees"], ID["Tree Traversals"]]},
    )
    assert _old_exact_name_links(regenerated, CS112_NODES) == {}
    links = assessment_concepts(regenerated, CS112_NODES, CS112_ITEMS)
    assert links["mid1"] == [ID["Big-O Notation"], ID["Linked Lists"]]
    assert links["mid2"] == [ID["Binary Search Trees"], ID["Tree Traversals"]]
    assert links["final"] == [ID["Linked Lists"], ID["Binary Search Trees"], ID["Tree Traversals"]]


# ── Tier 1: the outline ──────────────────────────────────────────────────────


def test_a_topic_links_by_id_whatever_its_name():
    nodes = [_node("a", "Big-O Notation"), _node("b", "Recursion")]
    outline = _outline({"name": "Algorithm Complexity", "concept_ids": ["a"], "assessment_ids": ["e"]})
    assert assessment_concepts(outline, nodes, [_item("e", "Midterm", "2026-10-01")]) == {"e": ["a"]}


def test_a_unit_covers_every_descendant_and_its_own():
    nodes = [_node("a", "Loops"), _node("b", "Recursion"), _node("c", "Lists"), _node("d", "Sets")]
    outline = _outline(
        {"name": "Programming", "concept_ids": ["d"], "assessment_ids": ["e"]},
        {"name": "Control", "parent": "Programming"},
        {"name": "Iteration", "parent": "Control", "concept_ids": ["a"]},
        {"name": "Self Reference", "parent": "Control", "concept_ids": ["b"]},
        {"name": "Data", "concept_ids": ["c"]},
    )
    topics = topic_concepts(outline, nodes)
    assert topics["control"] == {"a", "b"}
    assert topics["programming"] == {"a", "b", "d"}
    assert assessment_concepts(outline, nodes, [_item("e", "Exam 1", "2026-10-01")]) == {"e": ["a", "b", "d"]}


def test_a_stale_or_unknown_id_links_nothing_and_the_name_still_does():
    nodes = [_node("a", "Recursion")]
    outline = _outline({"name": "Recursion", "concept_ids": ["deleted-node"], "assessment_ids": ["e"]})
    assert assessment_concepts(outline, nodes, [_item("e", "Quiz", "2026-10-01", "quiz")]) == {"e": ["a"]}


def test_a_topic_without_ids_falls_back_to_its_name():
    # An outline stored before concept ids: exact, then by words.
    nodes = [_node("a", "Trees"), _node("b", "Big-O Notation"), _node("c", "Linked Lists")]
    outline = _outline(
        {"name": "Tree Structures", "assessment_ids": ["e"]},
        {"name": "Algorithm Complexity", "assessment_ids": ["e"]},
        {"name": "linked  LISTS", "assessment_ids": ["e"]},
    )
    assert assessment_concepts(outline, nodes, [_item("e", "Midterm 2", "2026-10-01")]) == {"e": ["a", "c"]}


def test_the_outline_wins_over_the_title():
    nodes = [_node("a", "Recursion", "2026-09-01"), _node("b", "Loops", "2026-09-02")]
    outline = _outline({"name": "Loops", "assessment_ids": ["e"]})
    links = assessment_concepts(outline, nodes, [_item("e", "Quiz: Recursion", "2026-10-01", "quiz")])
    assert links == {"e": ["b"]}


# ── The fallback matcher ─────────────────────────────────────────────────────


@pytest.mark.parametrize(("a", "b", "same"), [
    ("Linked Lists", "  linked LISTS ", True),
    ("Trees", "Tree Structures", True),
    ("Binary Search Trees", "Binary Search Tree", True),
    ("Recursion", "Recursion and Backtracking", True),
    ("Big-O Notation", "Algorithm Complexity", False),
    ("Data Structures", "Tree Structures", False),
    ("Stacks and Queues", "Queues", True),
    ("Node Insertion and Deletion", "Linked Lists", False),
    ("The", "Of", False),
])
def test_names_match(a, b, same):
    assert names_match(a, b) is same
    assert names_match(b, a) is same


def test_name_tokens_drop_stop_words_and_letters_and_singularise():
    assert name_tokens("Big-O Notation") == {"big", "notation"}
    assert name_tokens("Stacks and Queues") == {"stack", "queue"}
    assert name_tokens("Classes & Properties") == {"class", "property"}


# ── Tiers 2 and 3: the title, the timeline ───────────────────────────────────


def test_a_title_names_its_concepts_and_the_outlines_topics():
    nodes = [_node("a", "Eigenvalues"), _node("b", "Eigenvectors"), _node("c", "Determinants")]
    outline = _outline({"name": "Spectral Theory", "concept_ids": ["a", "b"]})
    items = [_item("ps8", "Problem Set 8: Eigenvalues", "2026-11-01", "homework"),
             _item("ps9", "Problem Set 9: Spectral Theory", "2026-11-08", "homework"),
             _item("ps1", "Problem Set 1", "2026-09-08", "homework")]
    assert assessment_concepts(outline, nodes, items) == {"ps8": ["a"], "ps9": ["a", "b"]}


def test_an_assignment_nothing_names_is_not_guessed():
    # No outline link and no concept in the title: an assignment (not an
    # exam) gets no estimate by date; the student picks.
    nodes = [_node("a", "Arrays", "2026-09-01"), _node("b", "Loops", "2026-10-01")]
    items = [_item("hw", "Homework 3", "2026-10-10", "homework"), _item("q", "Quiz 2", "2026-10-12", "other"),
             _item("draft", "Final draft - essay", "2026-12-01", "other")]
    assert assessment_concepts(None, nodes, items) == {}
    assert assessment_concepts(None, [], items) == {}


def test_a_final_covers_the_whole_course():
    nodes = [_node("a", "Arrays", "2026-09-01"), _node("b", "Loops", "2026-10-01"), _node("c", "Graphs", "2026-12-20")]
    for title, kind in [("Final Exam", "exam"), ("Finals", "other"), ("CS 112 Final", "exam")]:
        # Concepts added after the final's day are in too: a final is the course.
        assert assessment_concepts(None, nodes, [_item("fin", title, "2026-12-15", kind)]) == {"fin": ["a", "b", "c"]}


def test_an_exam_covers_what_was_added_since_the_exam_before_it():
    nodes = [_node("a", "Arrays", "2026-09-01"), _node("b", "Loops", "2026-10-01"),
             _node("c", "Trees", "2026-10-20"), _node("d", "Graphs", "2026-11-20")]
    items = [_item("m1", "Midterm 1", "2026-10-10"), _item("hw", "Homework", "2026-10-15", "homework"),
             _item("m2", "Midterm 2", "2026-11-01")]
    # Midterm 2: since Midterm 1, up to its day (Graphs comes after). The homework
    # between them is not an exam, so it does not split the span.
    assert assessment_concepts(None, nodes, items) == {"m1": ["a", "b"], "m2": ["c"]}


def test_an_exam_with_nothing_new_since_the_last_covers_everything_by_its_day():
    # Everything uploaded at once, before Midterm 1: Midterm 2 is not empty.
    nodes = [_node("a", "Arrays", "2026-09-01"), _node("b", "Loops", "2026-09-01")]
    items = [_item("m1", "Midterm 1", "2026-10-10"), _item("m2", "Midterm 2", "2026-11-01")]
    assert assessment_concepts(None, nodes, items) == {"m1": ["a", "b"], "m2": ["a", "b"]}
    # An exam with no day and no other link covers nothing (a final still does).
    assert assessment_concepts(None, nodes, [_item("x", "Midterm", "")]) == {}


def test_the_outline_and_the_title_win_over_the_calendar():
    nodes = [_node("a", "Arrays", "2026-09-01"), _node("b", "Loops", "2026-10-01")]
    items = [_item("fin", "Final Exam", "2026-12-15"), _item("m1", "Midterm: Loops", "2026-10-10")]
    links = assessment_concepts(_outline({"name": "Arrays", "assessment_ids": ["fin"]}), nodes, items)
    assert links == {"fin": ["a"], "m1": ["b"]}


# ── The agent: ids validated against the concepts it was given ───────────────


def test_the_agent_drops_concept_ids_it_was_not_given_without_a_retry():
    calls = []

    def handler(messages, info):
        calls.append(1)
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {"topics": [{
            "name": "Recursion", "description": "Base cases.", "importance": 0.9, "source_ids": ["s"],
            "concept_ids": ["n1", "invented", "n1"],
        }]})])

    deps = {"sources": [{"id": "s"}], "assessments": [], "concepts": [{"id": "n1", "name": "Recursion"}]}
    with topic_checklist_agent.override(model=FunctionModel(handler)):
        result = topic_checklist_agent.run_sync("{}", deps=deps)
    assert result.output.topics[0].concept_ids == ["n1"]
    assert len(calls) == 1


def test_concept_ids_are_clipped_like_every_list():
    from agents.topic_checklist import MAX_CONCEPT_IDS

    topic = ChecklistTopic.model_validate({
        "name": "T", "description": "d", "importance": 0.5, "source_ids": ["s"],
        "concept_ids": [f"n{i}" for i in range(MAX_CONCEPT_IDS + 5)] + [{"bad": 1}],
    })
    assert topic.concept_ids == [f"n{i}" for i in range(MAX_CONCEPT_IDS)]
