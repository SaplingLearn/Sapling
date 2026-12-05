"""How much of a concept a student will still recall D days from now if they
study nothing: a power-law forgetting curve whose stability grows with mastery
and with practice.

This is an ESTIMATE from two numbers every graph node already carries (mastery,
last studied). There is no review history and no FSRS in this codebase, so the
copy says "about" and "slips", never a precise recall figure.

Ported from ``frontend/src/lib/graphMode/forecast.ts``.
"""

from __future__ import annotations

from .model import Concept

#: Below this mastery a concept is not tracked for fading: little to lose.
TRACK_MIN = 0.2
#: A drop this large is worth a review even inside one tier.
NOTABLE_DROP = 0.1

#: The node-colour tier cuts (``lib/graph/nodeStyle.ts::tierFor``, pinned by
#: the table test beside it). A forecast that crosses one of these is what
#: "drops a tier" means.
MASTERY_MASTERED_MIN = 0.75
MASTERY_LEARNING_MIN = 0.45
MASTERY_STRUGGLING_MIN = 0.1


def tier_for(p: float) -> str:
    """Which colour tier a mastery lands in — the server's ``mastery_tier``
    vocabulary, so a forecast and a stored node compare directly."""
    if p >= MASTERY_MASTERED_MIN:
        return "mastered"
    if p >= MASTERY_LEARNING_MIN:
        return "learning"
    if p >= MASTERY_STRUGGLING_MIN:
        return "struggling"
    return "unexplored"


def project(concept: Concept, days: int, practice: int = 0) -> float:
    """Projected mastery ``days`` from now, studying nothing in between."""
    if concept.ago is None or concept.p <= 0 or days <= 0:
        return concept.p
    stability = 1 + 30 * concept.p**2.5 + practice * 0.6

    def recall(t: float) -> float:
        return (1 + t / (9 * stability)) ** -1.4

    return (concept.p * recall(concept.ago + days)) / recall(concept.ago)


def at_risk(concept: Concept, days: int, practice: int = 0) -> bool:
    """Worth refreshing before then: it drops a tier, or loses 10+ points."""
    if concept.p < TRACK_MIN or days <= 0:
        return False
    projected = project(concept, days, practice)
    return (
        tier_for(projected) != tier_for(concept.p)
        or concept.p - projected >= NOTABLE_DROP
    )
