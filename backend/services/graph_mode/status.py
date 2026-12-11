"""A concept's stage in Graph Mode, built on the Study page's own concept
states so it reads the same on both screens.

The four base statuses ARE the Study page's ``Status``, read off the learner
model's skill (``skill.py``) and named in the one ladder's words (Getting
started under 30%, Developing, Proficient from 80%, Not started); three more
are derived from data the Study page already reads, by its rules:

    ready    Not started, and everything it rests on is Proficient.
    fading   Studied, and not seen for ``REVIEW_AFTER_DAYS`` (7) — the stale
             rule of Quick Reviews and the topic checklist's Needs review.
             Staleness only: there is no retention model behind it.
    growing  Up ``GROWING_WEEK`` (8) or more points this week.

Priority, first match wins:
Getting started > Fading > Growing > Proficient > Developing > Ready > Not started.

``REVIEW_AFTER_DAYS`` and ``GROWING_WEEK`` are the single source for both
sides: they go out in the map payload so the TS and the Study page stop
hard-coding 7 and 0.08.

Ported from ``frontend/src/lib/graphMode/status.ts``.
"""

from __future__ import annotations

from typing import Literal

from learning.bkt import LEVEL_WORDS
from learning.params import BAND_DEVELOP_MAX, BAND_NOVICE_MAX
from services.topic_checklist_service import REVIEW_AFTER_DAYS

from .model import Concept

#: A week's gain at or above this (0..1 units) counts as growing.
GROWING_WEEK = 0.08

Stage = Literal["mastered", "progress", "review", "new", "ready", "fading", "growing"]

#: The stages that get a tile on the map, then the base statuses, in key order.
ON_MAP: tuple[Stage, ...] = ("review", "fading", "growing", "ready")
KEY_ORDER: tuple[Stage, ...] = (*ON_MAP, "mastered", "progress", "new")

#: What the key calls each stage. The four base names are the one skill
#: ladder's words (``learning.bkt.LEVEL_WORDS``, the Study page's
#: ``stLabel(st, true)``): "Mastered" is a badge there, never a level.
STAGE_NAME: dict[Stage, str] = {
    "review": LEVEL_WORDS["novice"],
    "fading": "Fading",
    "growing": "Growing",
    "ready": "Ready",
    "mastered": LEVEL_WORDS["profic"],
    "progress": LEVEL_WORDS["develop"],
    "new": LEVEL_WORDS["not_started"],
}


#: The ladder's two cuts as whole percents, for the sentences below.
_LOW = round(BAND_NOVICE_MAX * 100)
_HIGH = round(BAND_DEVELOP_MAX * 100)


def is_on_map(stage: Stage) -> bool:
    return stage in ON_MAP


def is_fading(concept: Concept) -> bool:
    """Studied and unseen for ``REVIEW_AFTER_DAYS``: due a review.

    Pure staleness, off ``last_studied_at``. A concept that was never started
    (``ago is None``) is not fading — it has nothing to lose yet.
    """
    return concept.st != "new" and concept.ago is not None and concept.ago >= REVIEW_AFTER_DAYS


def stage_of(concept: Concept, exam_risk: bool = False) -> Stage:
    """A concept's stage.

    ``exam_risk`` is the By-exam-day lens overriding the clock: the concept
    slips before the exam the student picked, so it is shown fading whatever
    its own staleness says. It is passed in by the lens, never computed here,
    so the base rule stays "stale".
    """
    if concept.st == "review":
        return "review"
    if exam_risk or is_fading(concept):
        return "fading"
    if concept.st != "new" and concept.week_delta >= GROWING_WEEK:
        return "growing"
    if concept.st != "new":
        return concept.st
    return "ready" if concept.ready else "new"


def stage_reason(concept: Concept, stage: Stage) -> str:
    """One sentence on why this concept wears this stage.

    Said of a single concept — the map's tiles and the card both show it for
    one concept at a time.
    """
    if stage == "review":
        return f"Studied, but still under {_LOW}%. Focus on it to improve."
    if stage == "fading":
        return (
            f"Not studied in {REVIEW_AFTER_DAYS}+ days, so recall is slipping. "
            "A quick review resets the clock."
        )
    if stage == "growing":
        return (
            f"Up {round(GROWING_WEEK * 100)} or more points this week. "
            "Keep going while it is fresh."
        )
    if stage == "ready":
        return (
            "Not started, and you're proficient in everything it builds on. "
            "A good place to begin."
        )
    if stage == "mastered":
        return f"{_HIGH}% or more."
    if stage == "progress":
        return f"Started, between {_LOW}% and {_HIGH}%."
    return "Not started, and it builds on concepts you're not proficient in yet."
