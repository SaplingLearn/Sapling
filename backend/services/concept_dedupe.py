"""Fewer, broader concepts: what a document or scan may add to a course graph.

Courses were collecting well over 40 concepts each: every upload could add up
to 30 (the extraction schema's bound), and the only dedupe was an exact
normalised name, so "Binary Search Tree" and "Binary Search Trees" or "The
Call Stack" and "Call Stack" became two nodes. That floods every screen that
lists a course's concepts (the graph, the Study roadmap, New plan's picker).

Two rules, applied where concepts come in from a document, a note or a scan
(never to the tutor's own tool, which is grounded and capped per turn, nor to
the account seeder):

1. A name that is the same concept as one the course already has, or as one
   earlier in the same batch, becomes that concept's name (`same_concept`).
   Writing an existing name is a no-op in ``apply_graph_update``, and a caller
   that links the names afterwards (a note) links the existing node.
2. At most ``MAX_NEW_CONCEPTS_PER_DOCUMENT`` NEW concepts per document, the
   first in the caller's order (an upload's list is importance-descending,
   ``ConceptList._order_by_importance``). Names that resolve to existing
   concepts do not count.

Pure apart from ``course_concept_names_all``, the one read.
"""
from __future__ import annotations

import logging
import re
from collections.abc import Iterable
from dataclasses import dataclass

from agents.topic_checklist import normalized_name
from db.connection import table
from services.assessment_links import name_tokens, names_match

logger = logging.getLogger(__name__)

#: The most new concepts one document (an upload, a note, a concept scan) adds
#: to a course. The extraction prompt asks for 4-12 per lecture; the head of
#: its importance-ordered list is the broad ones.
MAX_NEW_CONCEPTS_PER_DOCUMENT = 6

#: Bounds the course read; far above any course this module lets grow.
_MAX_COURSE_CONCEPTS_READ = 1000


def _markers(name: str) -> frozenset[str]:
    """The short words and numbers ``name_tokens`` drops or keeps without
    weight ("I"/"II", "A"/"B", "1", "2D"): two names that differ in one are
    different concepts ("Type I Error", "Type II Error")."""
    words = re.split(r"[^0-9a-z]+", normalized_name(name))
    return frozenset(w for w in words if w and (len(w) <= 2 or any(ch.isdigit() for ch in w)) and w not in _SHORT_STOP)


#: Short words that never tell two concepts apart.
_SHORT_STOP = frozenset({"a", "an", "at", "in", "of", "on", "or", "to", "vs"})


def same_concept(a: str, b: str) -> bool:
    """Whether two names are one concept: ``names_match`` (equal once
    normalised, or one's words all among the other's), except that a
    ONE-word name only matches a name with exactly its words. Without that
    guard "Data" would swallow "Data Structures" and "Trees" would swallow
    "Binary Search Trees"; with it, "Tree" ~ "Trees" and "Binary Search Tree"
    ~ "Binary Search Trees Insertion" still merge. Names that differ in a
    short word or number ("Type I Error", "Type II Error") never merge."""
    if not names_match(a, b) or _markers(a) != _markers(b):
        return False
    ta, tb = name_tokens(a), name_tokens(b)
    if ta == tb:
        return True
    return min(len(ta), len(tb)) >= 2


@dataclass(frozen=True)
class ConceptPlan:
    """What a batch of concept names comes to against a course."""

    #: The names to write, in order: existing concepts the batch repeats, and
    #: at most ``limit`` new ones.
    names: list[str]
    #: Distinct new concepts the batch named, before the cap.
    found: int
    #: Of those, how many are written.
    kept: int
    #: Names that resolved to a concept the course already has.
    similar: int
    limit: int | None

    def capped(self) -> dict | None:
        """The student-facing note's numbers when the cap left concepts
        out (``concepts_capped`` on an upload, note or scan answer), else None."""
        if self.limit is None or self.found <= self.kept:
            return None
        return {"kept": self.kept, "found": self.found, "limit": self.limit, "similar": self.similar}

    def note(self) -> dict:
        """``{"concepts_capped": ...}`` for an answer when the cap left
        concepts out, else ``{}``."""
        capped = self.capped()
        return {"concepts_capped": capped} if capped else {}


def plan_concepts(
    names: Iterable[str], existing: Iterable[str], *, limit: int | None = None,
) -> ConceptPlan:
    """``names`` with each near-duplicate replaced by the concept it repeats
    (an ``existing`` one first, else an earlier name of the batch), blanks and
    repeats dropped, in order; then at most ``limit`` names that are NOT
    existing concepts (existing ones always pass: they add nothing)."""
    known = [n for n in (" ".join(str(e or "").split()) for e in existing) if n]
    out: list[str] = []
    dropped: list[str] = []
    fresh = similar = 0
    for raw in names:
        name = " ".join(str(raw or "").split())
        if not name:
            continue
        match = next((k for k in known if same_concept(name, k)), None)
        if match is not None:
            similar += 1
            if match not in out:
                out.append(match)
            continue
        if any(same_concept(name, o) for o in (*out, *dropped)):
            continue
        if limit is not None and fresh >= limit:
            dropped.append(name)
            continue
        out.append(name)
        fresh += 1
    if dropped:
        logger.info("concept_dedupe: %d new concept(s) over the per-document cap of %s left out",
                    len(dropped), limit)
    return ConceptPlan(names=out, found=fresh + len(dropped), kept=fresh, similar=similar, limit=limit)


def canonical_concepts(
    names: Iterable[str], existing: Iterable[str], *, limit: int | None = None,
) -> list[str]:
    """``plan_concepts(...).names``: the names to write."""
    return plan_concepts(names, existing, limit=limit).names


def course_concept_names_all(user_id: str, course_id: str | None) -> list[str]:
    """Every concept name of the student's course graph (subject roots
    excluded). A failed read is logged and reads as none: the dedupe is
    advisory, never a failed upload."""
    if not user_id or not course_id:
        return []
    try:
        rows = table("graph_nodes").select(
            "concept_name",
            filters={
                "user_id": f"eq.{user_id}",
                "course_id": f"eq.{course_id}",
                "mastery_tier": "neq.subject_root",
            },
            order="created_at.asc,id.asc",
            limit=_MAX_COURSE_CONCEPTS_READ,
        )
    except Exception:  # noqa: BLE001 - the dedupe is advisory; the merge goes on without it
        logger.warning("concept_dedupe: course concepts unreadable for course=%s", course_id, exc_info=True)
        return []
    return [r["concept_name"] for r in rows or [] if isinstance(r, dict) and r.get("concept_name")]
