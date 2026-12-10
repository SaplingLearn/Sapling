"""Which missed questions are worth a second go (spec §9.3).

At most five, and the choice matters more than the number. A retry round that
served every miss would be a second quiz, and the student who got eight wrong
is the one least able to face it. Five is what fits in the attention a
student has left at the end of a session.

What gets picked, in order of what it is worth:

1. **Confident misses first.** A wrong answer the student was SURE of is the
   most valuable thing in the session: they do not know that they do not
   know, and nothing else will tell them. A miss they called a guess is
   already half-corrected.
2. **Weak concepts over strong ones.** A miss on something at 20% has more
   room to move than a miss on something at 85%.
3. **Short types over long ones.** A 210-second passage at the end of a
   session costs four shorter items that would each teach something.

Then a greedy pass spreads them: at most two per concept and distinct types
first, so the round is not four variations of one question.

The rest are NOT a separate list. Their concepts already carry the wrong
observation, so FSRS has already made them due, and the intro says so and
links Due on Study (spec §9.3, §19.2). A quiz-only retry list would be a
second review queue that the learning system could not see.

Retry items are ISOMORPHS — same concept, type and difficulty, a surface the
student has not met (A164/§8.2) — because a re-served revealed item is never
evidence. This module picks WHAT to retry; ``services/quiz_v2/isomorphs.py``
supplies the spare.

Pure: the catalog and arithmetic. No I/O, no model, no database.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from services.quiz_v2.catalog import BY_KEY

#: Spec §9.3: at most five.
MAX_RETRY_ITEMS = 5

#: At most two from any one concept, so the round is not four variations of
#: one question.
MAX_PER_CONCEPT = 2

#: Spec §9.3's score. A confident miss is the most valuable thing in the
#: session; a guessed one is already half-corrected.
WAGER_SCORE: dict[str | None, float] = {
    "certain": 3.0,
    "fairly": 2.0,
    "unsure": 0.0,
    None: 0.0,
}

#: How much the concept's weakness counts.
WEAKNESS_WEIGHT = 1.5

#: Spec §9.3: long types cost more of the attention a student has left.
LONG_TYPE_PENALTY = 1.5


@dataclass(frozen=True)
class Missed:
    """One wrong main-round answer, as the picker needs it."""

    item_id: str
    concept_node_id: str | None
    type_key: str
    #: The student's stated confidence on the miss.
    wager: str | None = None
    #: The concept's shown mastery, 0..1. Lower is more worth retrying.
    mastery: float = 0.5
    #: An isomorph is available for this item. Without one there is nothing
    #: to serve: re-serving the revealed item would be no evidence at all.
    has_isomorph: bool = True


@dataclass(frozen=True)
class RetryPlan:
    """What the retry round serves, and what it hands to the review queue."""

    retry: list[Missed] = field(default_factory=list)
    to_review_queue: list[Missed] = field(default_factory=list)

    @property
    def review_concepts(self) -> list[str]:
        """The distinct concepts the intro's "N more are in your review
        queue" line counts — concepts, not items, because that is what the
        student will meet there."""
        seen: list[str] = []
        for miss in self.to_review_queue:
            if miss.concept_node_id and miss.concept_node_id not in seen:
                seen.append(miss.concept_node_id)
        return seen


def value_of(miss: Missed) -> float:
    """Spec §9.3's score for one miss. Higher is more worth retrying."""
    score = WAGER_SCORE.get(miss.wager, 0.0)
    score += WEAKNESS_WEIGHT * (1.0 - _clamp(miss.mastery))
    if BY_KEY[miss.type_key].long_form:
        score -= LONG_TYPE_PENALTY
    return score


def plan_retry(missed: list[Missed], *, limit: int = MAX_RETRY_ITEMS) -> RetryPlan:
    """Pick up to `limit` misses to retry; the rest go to the review queue.

    The pass is greedy and ordered, in three rounds of falling strictness, so
    a session with five misses on one concept still fills the round rather
    than serving two and calling it done:

    1. the best-scoring miss per (concept, type) — spreads across both;
    2. then up to MAX_PER_CONCEPT per concept, whatever the type;
    3. then anything left, best first.
    """
    eligible = [m for m in missed if m.has_isomorph]
    ranked = sorted(
        eligible,
        # Ties broken by item id, so the same session always picks the same
        # five — a retry round that reshuffled on a page refresh would look
        # broken and would make the E2E journey flaky.
        key=lambda m: (-value_of(m), m.item_id),
    )

    picked: list[Missed] = []
    per_concept: dict[str | None, int] = {}
    seen_pairs: set[tuple[str | None, str]] = set()

    def take(miss: Missed) -> None:
        picked.append(miss)
        per_concept[miss.concept_node_id] = per_concept.get(miss.concept_node_id, 0) + 1
        seen_pairs.add((miss.concept_node_id, miss.type_key))

    for miss in ranked:
        if len(picked) >= limit:
            break
        pair = (miss.concept_node_id, miss.type_key)
        if pair not in seen_pairs and per_concept.get(miss.concept_node_id, 0) < MAX_PER_CONCEPT:
            take(miss)

    for miss in ranked:
        if len(picked) >= limit:
            break
        if miss not in picked and per_concept.get(miss.concept_node_id, 0) < MAX_PER_CONCEPT:
            take(miss)

    for miss in ranked:
        if len(picked) >= limit:
            break
        if miss not in picked:
            take(miss)

    chosen = {m.item_id for m in picked}
    return RetryPlan(
        retry=picked,
        # In the session's own order, not the score's: the summary lists them
        # beside the questions they were, and a re-sorted list would not line
        # up with the answers grid.
        to_review_queue=[m for m in missed if m.item_id not in chosen],
    )


def _clamp(value: float) -> float:
    return min(1.0, max(0.0, float(value)))


__all__ = [
    "LONG_TYPE_PENALTY",
    "MAX_PER_CONCEPT",
    "MAX_RETRY_ITEMS",
    "WAGER_SCORE",
    "WEAKNESS_WEIGHT",
    "Missed",
    "RetryPlan",
    "plan_retry",
    "value_of",
]
