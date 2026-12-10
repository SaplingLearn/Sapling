"""How a plan's learn sessions are cut and its practice exam sampled, in one
place: at creation, when an edit replans the open sessions (`service.patch`),
and after each session (`sessions.after_session`), so "each session adjusts to
how the last one went" means the same thing on every path.

Pure over its inputs (beliefs and edges are read by the caller); the cut
itself is `learning.plan_split.split`, the sample `plan_split.practice_sample`.
"""
from __future__ import annotations

import logging

from learning import plan_split
from learning.params import PLAN_PRACTICE_CAPACITY, PLAN_SESSION_CAPACITY
from services.plans.beliefs import is_proficient

logger = logging.getLogger(__name__)

Beliefs = dict[str, "float | None"]
Edges = list[tuple[str, str]]


def learn_split(concept_ids: list[str], belief: Beliefs, edges: Edges, learn_count: int) -> list[list[str]]:
    """The concepts of each of `learn_count` learn sessions, in order, each
    filled up to PLAN_SESSION_CAPACITY and PLAN_MAX_CONCEPTS. Never
    an empty session while there is a concept (`plan_split.split` repeats the
    weakest as practice when there are fewer concepts than sessions)."""
    if learn_count < 1 or not concept_ids:
        return [[] for _ in range(max(learn_count, 0))]
    concepts = [plan_split.SplitConcept(node_id=n, belief=belief.get(n)) for n in concept_ids]
    result = plan_split.split(concepts, edges, learn_count, PLAN_SESSION_CAPACITY)
    if result.tight:
        logger.info("plans: a split of %d concepts runs over the session capacity", len(concept_ids))
    sessions = [list(s) for s in result.sessions]
    return sessions + [[] for _ in range(learn_count - len(sessions))]


def replan_split(concept_ids: list[str], belief: Beliefs, edges: Edges, learn_count: int) -> list[list[str]]:
    """The open learn sessions of a running plan: split over the plan's
    concepts still below Proficient, or over all of them once every one is
    (the sessions left then practise the weakest)."""
    still = [n for n in concept_ids if not is_proficient(belief.get(n))] or list(concept_ids)
    return learn_split(still, belief, edges, learn_count)


def exam_sample(concept_ids: list[str], belief: Beliefs, groups: list[list[str]]) -> list[str]:
    """A practice exam's concepts (its `concept_ids`, which its live session
    asks: `services/loop/probe.py` reads the session's goal): the plan's
    weakest, spread across `groups` (the plan's learn sessions), up to
    PLAN_PRACTICE_CAPACITY, so the exam stays the same size however big
    the plan is. In plan order; empty with no concepts."""
    concepts = [plan_split.SplitConcept(node_id=n, belief=belief.get(n)) for n in dict.fromkeys(concept_ids)]
    return plan_split.practice_sample(concepts, groups, PLAN_PRACTICE_CAPACITY)
