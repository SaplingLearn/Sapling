"""Whether material covers a topic, decided in code (issue #1032).

Retrieval returns the best chunks a course has, not chunks about the topic:
its floor (0.55) only leaves out what is not worth reading, and a course that
never mentions the topic still clears it. A generator that must know whether
the course is the right source asks `covers` about what was read, before
any of it reaches a writer. Pure: no model call, no read.

The rule: the material covers the topic when one text is at least `STRONG`
similar to it, or when one text names it (more than half of the topic's
subject words, by their roots). Below `STRONG` a similarity decides nothing:
one measured on this embedding model put a receipt at 0.49 and an on-topic
lecture at 0.60 of the same course (`document_indexing._observe_course_relevance`),
too close to cut between, so the words decide.

Its limits. `STRONG` is chosen, not calibrated. Course material that says a
topic in entirely other words, below `STRONG`, reads as not covering it (the
result is then written without the course and says so); a neighbouring topic
at or over it, or one passing mention of the topic, reads as covering it.
"""
from __future__ import annotations

import re
from collections.abc import Iterable

from services.token_overlap import STOPWORDS

#: Cosine similarity at which one text covers the topic whatever its words.
STRONG = 0.70

#: Words that name the class or its assessments, never a subject.
_CLASS_WORDS = frozenset(
    "all assignment assignments chapter class course entire everything exam exams final finals homework hw "
    "lecture lectures material materials midterm midterms next prep pset psets quiz quizzes review revision "
    "semester term test tests upcoming week whole".split()
)
_WORD = re.compile(r"[^\W\d_]+")
_SUFFIXES = ("ing", "ion", "ive", "ed")
#: A root is never cut shorter than this ("string" keeps its "ing").
_ROOT_MIN = 4


def _words(text: str) -> list[str]:
    return _WORD.findall((text or "").lower())


def _root(word: str) -> str:
    """A crude root, the same on both sides: "sorting" and "sorts" are
    "sort", "recursion" and "recursive" are "recurs"."""
    if len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
        word = word[:-1]
    for suffix in _SUFFIXES:
        if word.endswith(suffix) and len(word) - len(suffix) >= _ROOT_MIN:
            return word[: -len(suffix)]
    return word


def _roots(words: Iterable[str]) -> set[str]:
    return {_root(w) for w in words if len(w) > 1 and w not in STOPWORDS}


def names_class(topic: str) -> bool:
    """Whether `topic` names the class or an assessment and no subject:
    "the final exam", "everything", "Midterm 2"."""
    words = [w for w in _words(topic) if w not in STOPWORDS]
    return bool(words) and all(w in _CLASS_WORDS for w in words)


def covers(topic: str, evidence: Iterable[tuple[str, float | None]]) -> bool:
    """Whether the texts of `evidence`, each with its similarity to the topic
    (None: not measured), cover `topic` (the module docstring has the rule).
    A topic that names only the class is covered by anything of the class's."""
    found = [(text, similarity) for text, similarity in evidence if text]
    if not found:
        return False
    if names_class(topic) or any((similarity or 0.0) >= STRONG for _, similarity in found):
        return True
    wanted = _roots(w for w in _words(topic) if w not in _CLASS_WORDS)
    return bool(wanted) and any(2 * len(wanted & _roots(_words(text))) > len(wanted) for text, _ in found)
