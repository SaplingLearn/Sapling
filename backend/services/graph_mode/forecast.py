"""How much of a concept a student will still recall D days from now if they
study nothing: a power-law forgetting curve whose stability grows with mastery
and with practice.

This is an ESTIMATE from two numbers every graph node already carries (mastery,
last studied). There is no review history and no FSRS in this codebase, so the
copy says "about" and "slips", never a precise recall figure.

Ported from ``frontend/src/lib/graphMode/forecast.ts``.
"""

from __future__ import annotations

from learning.bkt import band, stored_score

from .model import Concept
from .skill import LEVEL_TIER

#: Below this mastery a concept is not tracked for fading: little to lose.
TRACK_MIN = 0.2
#: A drop this large is worth a review even inside one tier.
NOTABLE_DROP = 0.1

def tier_for(p: float) -> str:
    """Which colour tier a skill lands in: the one ladder's cuts
    (``learning.bkt.band``: Developing from 30%, Proficient from 80%) in the
    ``mastery_tier`` vocabulary a map node carries, so a forecast and a node
    compare directly. A forecast that crosses a cut is what "drops a tier"
    means. Only a studied concept is forecast, so nothing here is
    ``unexplored``."""
    return LEVEL_TIER[band(stored_score(p))]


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
