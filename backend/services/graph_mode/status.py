"""A concept's stage in Graph Mode, built on the Study page's own concept
states so it reads the same on both screens.

The four base statuses ARE the Study page's ``Status``; three more are derived
from data the Study page already reads, by its rules:

    ready    Not started, and everything it rests on is mastered.
    fading   Studied, and not seen for ``REVIEW_AFTER_DAYS`` (7) — the stale
             rule of Quick Reviews and the topic checklist's Needs review.
             Staleness only: there is no retention model behind it.
    growing  Up ``GROWING_WEEK`` (8) or more points this week.

Priority, first match wins:
Struggling > Fading > Growing > Mastered > Learning > Ready > Not Started.

``REVIEW_AFTER_DAYS`` and ``GROWING_WEEK`` are the single source for both
sides: they go out in the map payload so the TS and the Study page stop
hard-coding 7 and 0.08.

Ported from ``frontend/src/lib/graphMode/status.ts``.
"""

from __future__ import annotations

from typing import Literal

from services.topic_checklist_service import REVIEW_AFTER_DAYS

from .model import Concept

#: A week's gain at or above this (0..1 units) counts as growing.
GROWING_WEEK = 0.08

Stage = Literal["mastered", "progress", "review", "new", "ready", "fading", "growing"]

#: The stages that get a tile on the map, then the base statuses, in key order.
ON_MAP: tuple[Stage, ...] = ("review", "fading", "growing", "ready")
KEY_ORDER: tuple[Stage, ...] = (*ON_MAP, "mastered", "progress", "new")

#: What the key calls each stage. The four base names come from the Study
#: page's ``ST_LABEL``; keep the two sides in step.
STAGE_NAME: dict[Stage, str] = {
    "review": "Struggling",
    "fading": "Fading",
    "growing": "Growing",
    "ready": "Ready",
    "mastered": "Mastered",
    "progress": "Learning",
    "new": "Not Started",
}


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
        return "Studied, but still under 45%. Focus on it to improve."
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
            "Not started, and everything it builds on is mastered. "
            "A good place to begin."
        )
    if stage == "mastered":
        return "75% or more."
    if stage == "progress":
        return "Started, between 45% and 75%."
    return "Not started, and it builds on concepts that aren't mastered yet."
