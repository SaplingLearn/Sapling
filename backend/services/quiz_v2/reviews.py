"""Quick reviews — what is due to be tested again (`Quick Reviews.dc.html`).

A quick review is **not a stored list**. It is the concepts FSRS says are
due, served as an ordinary quiz session. That is already how §9.3 talks
about them: the items a retry round could not fit are not kept anywhere —
"their concepts already carry the wrong observation, so FSRS makes them due
and the review queue serves them" (`wire.retry`). This module is the read
that makes that sentence true for the student.

Nothing here is a new belief. `rollups.is_due` decides due, `fsrs_due_at`
says when the rest come back, and both are the learning system's own —
which is why this sits beside the quiz and needs no §19.4 amendment.

**A quick review behaves exactly like any other quiz** (owner decision,
2026-12-05). The reference frames say "No wager, no XP lost"; that is
overridden. It asks for a wager like any question, XP moves both ways, and
the done screen shows the real signed change. So there is no review
*session mode* and nothing here touches grading: the session it starts is
an ordinary one, entered as `quick_review`.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime

from services.quiz_v2 import rollups

logger = logging.getLogger(__name__)

#: How many questions one quick review asks. The frames say "5 questions ·
#: about 6 minutes", and the number is the point of the feature: a review
#: a student can finish between two lectures is one they will do.
REVIEW_ITEMS = 5

#: Roughly how long one takes, for the card's "about N minutes". The
#: planner's own per-item budget decides the real session clock; this is
#: only what the card promises before anything is built.
MINUTES_PER_ITEM = 1.2

#: How far ahead "Coming up" looks. Beyond a week a due date is a guess —
#: every answer between now and then moves it.
UPCOMING_DAYS = 7


def _days_until(due_at: datetime | None, now: datetime) -> int | None:
    """Whole days from now until `due_at`; negative once it is past."""
    if due_at is None:
        return None
    if due_at.tzinfo is None:
        due_at = due_at.replace(tzinfo=UTC)
    return (due_at - now).days


def plan(concepts: list, states: dict, *, now: datetime | None = None,
         limit: int = REVIEW_ITEMS) -> dict:
    """What is due now, and what is coming (`16-review-card`).

    `concepts` are `planner.ConceptNeed`s — they already carry `stale`,
    which IS `rollups.is_due`, so "due" is not decided twice.

    Ordered by the weakest first rather than the most overdue: a student
    doing five of fifteen should spend them where the mastery is lowest,
    and `fsrs_due_at` on two concepts a day apart is not a real difference.
    """
    now = now or datetime.now(UTC)
    due = sorted((c for c in concepts if getattr(c, "stale", False)),
                 key=lambda c: getattr(c, "mastery", 0.0))

    upcoming = []
    for concept in concepts:
        if getattr(concept, "stale", False):
            continue
        days = _days_until(
            getattr(states.get(concept.node_id), "fsrs_due_at", None), now)
        if days is None or days > UPCOMING_DAYS:
            continue
        # The schedule and the retention target are two different claims,
        # and they can disagree: FSRS's stored date can be behind while
        # `is_due` — which §8.5 makes authoritative, and which decays at
        # READ — still says the concept is fine. This concept is NOT due
        # (that branch is above), so a date in the past is a stale
        # schedule, and printing "today" beside a card saying nothing is
        # due is the screen contradicting itself. `days: None` means
        # "soon", which is all that is actually known.
        upcoming.append({
            "concept_id": concept.node_id,
            "name": concept.name,
            "days": days if days > 0 else None,
        })
    upcoming.sort(key=lambda u: (u["days"] is not None, u["days"] or 0))

    picked = due[:limit]
    return {
        "due": [
            {
                "concept_id": c.node_id,
                "name": c.name,
                "mastery": getattr(c, "mastery", 0.0),
                "misconception": getattr(c, "has_misconception", False),
            }
            for c in picked
        ],
        # The whole backlog, not just what this review will take: "5 of 15"
        # is the number that tells a student whether they are keeping up.
        "due_total": len(due),
        "upcoming": upcoming,
        "questions": len(picked),
        "minutes": round(len(picked) * MINUTES_PER_ITEM) if picked else 0,
    }


def is_due_state(state, *, n_scheduled: int = 0) -> bool:
    """`rollups.is_due`, re-exported so a caller reads one name for it."""
    return rollups.is_due(state, n_scheduled=n_scheduled)
