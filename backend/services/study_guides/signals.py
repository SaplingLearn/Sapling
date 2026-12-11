"""What the student knows: mastery per concept, and the mistakes their quiz
history recorded. A study guide's view of the grounding base's learner
reader (`services/grounding`, the ``study_guide`` profile): the reads, the
A160 skill rule and the `tool_signals` reports (``study_guide_mastery``,
``study_guide_mistakes``) live there.

The knowledge graph is keyed on the abstract course id, not the offering.
"""
from __future__ import annotations

from learning.mastery import ladder_tier
from models.study_guide import Tier
from services import grounding
from services.concept_edges import normalize as concept_key

__all__ = [
    "FEATURE",
    "MAX_MISTAKES",
    "MAX_MISTAKES_PER_CONCEPT",
    "QuizMistake",
    "aconcept_node",
    "amistakes",
    "askills",
    "concept_key",
    "tiers",
]

FEATURE = grounding.profiles.STUDY_GUIDE
MAX_MISTAKES_PER_CONCEPT = grounding.profiles.STUDY_GUIDE_LEARNER.max_mistakes_per_concept
MAX_MISTAKES = grounding.profiles.STUDY_GUIDE_LEARNER.max_mistakes

#: One recorded mistake. ``id`` (``m1``, ``m2``, ...) is what the writer
#: cites; ``concept`` is the name in the student's tree.
QuizMistake = grounding.Mistake


async def askills(user_id: str, course_id: str) -> dict[str, float | None]:
    """Spec §13 A160: each of the course's concepts, per name, with its skill
    as every screen shows it: the decayed belief once it has a graded answer
    of its own, else None (Not started). The plan, the writer and the reader
    all read this, so a guide's tiers are the ones the rest of the app shows."""
    found = await grounding.askills(user_id, course_id, feature=FEATURE)
    return {concept.name: concept.skill for concept in found}


async def aconcept_node(user_id: str, course_id: str, concept: str) -> dict | None:
    """The student's node for ``concept`` in the course, matched the way the
    tree spells it (``concept_key``): its ``id``, ``concept_name`` and
    ``mastery_score``. None when the tree does not have it."""
    return await grounding.aconcept_node(user_id, course_id, concept)


def tiers(skills: dict[str, float | None]) -> dict[str, Tier]:
    """Tier per concept name, cut by the one ladder (`ladder_tier`): Not
    started is "unexplored", and "mastered" is the ladder's top level,
    Proficient (the Mastered badge is never a tier)."""
    return {name: ladder_tier(skill) for name, skill in skills.items()}


async def amistakes(user_id: str, course_id: str, concepts: list[str]) -> list[QuizMistake]:
    """The student's recorded quiz mistakes for those concepts, in the order
    the concepts are given: at most three per concept and twelve in all."""
    read = grounding.profiles.study_guide_learner(concepts)
    return list(await grounding.amistakes(user_id, course_id, read, feature=FEATURE))
