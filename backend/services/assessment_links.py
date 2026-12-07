"""Which of the student's graph concepts each exam and assignment covers.

THE link between a course's dated work and its concepts. It is computed here
once and read by everyone: the topic checklist serves it as
``assessment_concepts`` (``services/topic_checklist_service.py::present``),
which the Study hub's readiness band, the calendar and the Tutor's milestones
read, and New plan's targets read the same map
(``topic_checklist_service.assessment_concepts`` via
``services/plans/options.py``). Pure: the callers do the reads.

An item's concepts come from the first of two tiers that names any:

1. **The outline.** The course outline's topics that list the item
   (``topic.assessment_ids``), each covering the concepts it names by id
   (``topic.concept_ids``, given by the outline agent from the course's graph
   concepts), else -- an outline stored before ids, or a topic the agent gave
   none -- the concepts its name matches (``names_match``). A topic with
   topics under it (a unit) also covers everything its descendants cover.
2. **The title.** The concepts, and the outline topics' concepts, whose whole
   name appears in the item's title ("Problem Set 6: Linked Lists").

Nothing is guessed past that: an item neither names (a bare "Midterm 2" with
no syllabus behind it) covers no concepts, and New plan asks the student to
pick them (owner, 2026-12-06). Every list is in course order (oldest concept
first, as ``services/plans/beliefs.py::course_concepts`` orders them). An item
no tier names is absent from the map.
"""
from __future__ import annotations

import re
from collections.abc import Iterable

from agents.topic_checklist import TopicOutline, normalized_name

#: Words that never decide whether two names are the same concept.
_STOP_WORDS = frozenset({"a", "an", "and", "at", "for", "in", "of", "on", "or", "the", "to", "vs", "versus", "with"})


def _stem(word: str) -> str:
    """A crude singular, enough that "Trees" and "Tree" are one word."""
    if len(word) > 4 and word.endswith("ies"):
        return word[:-3] + "y"
    if len(word) > 4 and word.endswith(("sses", "xes", "ches", "shes")):
        return word[:-2]
    if len(word) > 3 and word.endswith("s") and not word.endswith(("ss", "us", "is")):
        return word[:-1]
    return word


def name_tokens(name: str) -> frozenset[str]:
    """A name's meaningful words: normalised, split on anything that is not a
    letter or digit, single letters and stop words dropped, singularised."""
    words = re.split(r"[^0-9a-z]+", normalized_name(name))
    return frozenset(_stem(w) for w in words if len(w) > 1 and w not in _STOP_WORDS)


def names_match(a: str, b: str) -> bool:
    """Whether two names are the same concept, deterministically: equal once
    normalised, or one's words are all among the other's ("Trees" ~ "Tree
    Structures"). "Big-O Notation" and "Algorithm Complexity" share no word,
    so they do not match; the outline agent's ids are what link those."""
    if normalized_name(a) == normalized_name(b):
        return True
    ta, tb = name_tokens(a), name_tokens(b)
    return bool(ta and tb) and (ta <= tb or tb <= ta)


def _course_order(nodes: Iterable[dict]) -> list[dict]:
    return sorted(nodes, key=lambda n: (str(n.get("created_at") or ""), n["id"]))


def topic_concepts(outline: TopicOutline | None, nodes: list[dict]) -> dict[str, set[str]]:
    """normalised topic name -> the node ids it covers (tier 1's topics).

    A topic's own: its ``concept_ids`` that are still nodes, plus the node of
    its exact name; with neither, the nodes its name matches. A unit adds its
    descendants' (the outline's hierarchy is acyclic, ``TopicOutline``)."""
    if outline is None:
        return {}
    known = {n["id"] for n in nodes}
    by_exact = {normalized_name(n["concept_name"]): n["id"] for n in nodes}
    own: dict[str, set[str]] = {}
    children: dict[str, list[str]] = {}
    for topic in outline.topics:
        key = normalized_name(topic.name)
        ids = {c for c in topic.concept_ids if c in known}
        if key in by_exact:
            ids.add(by_exact[key])
        if not ids:
            ids = {n["id"] for n in nodes if names_match(topic.name, n["concept_name"])}
        own[key] = ids
        if topic.parent:
            children.setdefault(normalized_name(topic.parent), []).append(key)

    def covered(key: str) -> set[str]:
        out = set(own.get(key, ()))
        for child in children.get(key, []):
            out |= covered(child)
        return out

    return {key: covered(key) for key in own}


def _by_outline(outline: TopicOutline | None, topics: dict[str, set[str]], item_id: str) -> set[str]:
    out: set[str] = set()
    for topic in outline.topics if outline else []:
        if item_id in topic.assessment_ids:
            out |= topics[normalized_name(topic.name)]
    return out


def _by_title(title: str, nodes: list[dict], topics: dict[str, set[str]]) -> set[str]:
    words = name_tokens(title)
    if not words:
        return set()
    out = {n["id"] for n in nodes if (t := name_tokens(n["concept_name"])) and t <= words}
    for name, ids in topics.items():
        if (t := name_tokens(name)) and t <= words:
            out |= ids
    return out


def assessment_concepts(outline: TopicOutline | None, nodes: list[dict], items: list[dict]) -> dict[str, list[str]]:
    """assignment id -> the node ids it covers, in course order, by the first
    tier that names any (module docstring). ``nodes``: the student's concepts
    of the course (``id``, ``concept_name``, ``created_at``); ``items``: the
    enrollment's ``assignments`` rows (``id``, ``title``)."""
    ordered = _course_order(nodes)
    topics = topic_concepts(outline, ordered)
    out: dict[str, list[str]] = {}
    for item in items:
        item_id = item.get("id")
        if not item_id:
            continue
        ids = _by_outline(outline, topics, item_id) or _by_title(item.get("title") or "", ordered, topics)
        if ids:
            out[item_id] = [n["id"] for n in ordered if n["id"] in ids]
    return out
