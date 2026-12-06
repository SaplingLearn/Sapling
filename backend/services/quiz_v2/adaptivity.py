"""Swapping the next item after a graded answer (spec §19.3.1).

A twelve-item quiz decided entirely up front is a fixed list. After each
graded answer the session asks the loop's own band controller what this
concept needs next, and swaps the NEXT planned item on that concept for an
easier or harder spare — keeping success inside `PRACTICE_TARGET_LO..HI`
(0.65–0.85). That is desirable difficulty: too easy teaches nothing, too
hard teaches nothing and feels worse.

**The controller is the loop's, not a quiz one.** `policy.band_verdict`
already decides this for the Tutor, on the same typed state, with numbers
that have been tuned and measured. A second rule here would be a second
definition of "too hard" that drifts from the first and makes the two
surfaces disagree about the same student.

Three rules keep it honest:

**Only the FUTURE changes.** A swap edits an item the student has not
reached. Re-grading, re-ordering or re-scoring what they have already done
would change their quiz underneath them.

**A swap never changes the concept.** The session was planned around what
this student needs; the band controller says how hard, not what about. The
one exception is §19.3.3's prerequisite warm-up, which is a deliberate
redirect and says so.

**No spare, no swap.** The planned item stands. A quiz that stalls because
the ideal item does not exist is worse than a quiz with one item of the
wrong difficulty.

Pure: the verdict and the spares are handed in.
"""

from __future__ import annotations

from dataclasses import dataclass, replace

#: Spec §19.3.1: the band the controller is steering towards. Re-exported so
#: the session's own reporting can say what it was aiming at; the numbers
#: themselves stay the loop's.
from learning.params import PRACTICE_TARGET_HI, PRACTICE_TARGET_LO
from learning.policy import BandAction

#: Spec §6.3's three difficulties, easiest first. The ladder a swap walks.
DIFFICULTIES = ("easy", "medium", "hard")

#: What a swap was for. Rides `generation_meta`, so the admin analytics can
#: tell a quiz that adapted from one that did not (enums only, invariant 14).
HARDER = "band_harder"
EASIER = "band_easier"
PREREQ = "prereq_repair"
STOPPED = "band_stop"


@dataclass(frozen=True)
class Slot:
    """One planned item the session has not served yet."""

    position: int
    concept_node_id: str
    type_key: str
    difficulty: str
    is_prereq_warmup: bool = False
    #: Set when this slot was swapped, for the results screen and §13.
    adapted: str | None = None


@dataclass(frozen=True)
class Swap:
    """What to change, and why. Empty `slot` means leave the plan alone."""

    slot: Slot | None = None
    reason: str | None = None

    @property
    def changed(self) -> bool:
        return self.slot is not None


def _step(difficulty: str, by: int) -> str:
    """One step along the difficulty ladder, clamped at both ends.

    Clamped rather than wrapping: a student struggling on `easy` needs the
    prerequisite (§19.3.3), not `hard`.
    """
    try:
        index = DIFFICULTIES.index(difficulty)
    except ValueError:
        return "medium"
    return DIFFICULTIES[max(0, min(len(DIFFICULTIES) - 1, index + by))]


def next_slot_on(
    plan: list[Slot], concept_node_id: str, *, after: int
) -> Slot | None:
    """The next unserved slot on this concept, or None.

    `after` is the position just answered: only what comes later can change,
    because a student cannot un-see a question they have already met.
    """
    for slot in plan:
        if slot.position > after and slot.concept_node_id == concept_node_id:
            return slot
    return None


def decide(
    verdict,
    slot: Slot,
    *,
    available: frozenset[str] | None = None,
    weak_prerequisite: tuple[str, str] | None = None,
) -> Swap:
    """What the band controller's verdict means for the next planned item.

    `available` is the difficulties a spare actually exists for on this
    concept; None means "do not know", which is treated as "all" — a caller
    that has not been threaded through should not silently disable
    adaptivity. `weak_prerequisite` is (node id, name) when §19.3.3 applies.
    """
    action = getattr(verdict, "action", None)

    if action is BandAction.WHEELSPIN or (
        action is BandAction.EASIER_CHECK_PREREQS and weak_prerequisite
    ):
        # §19.3.3: another miss on the apex teaches nothing. The redirect is
        # the one swap that changes the concept, and it is labelled so the
        # student is told ("Warm-up: Mitosis") rather than quietly moved.
        if weak_prerequisite:
            node_id, _name = weak_prerequisite
            return Swap(
                replace(slot, concept_node_id=node_id, difficulty="easy",
                        is_prereq_warmup=True, adapted=PREREQ),
                PREREQ,
            )

    if action is BandAction.HARDER:
        return _retarget(slot, _step(slot.difficulty, +1), HARDER, available)
    if action is BandAction.EASIER_CHECK_PREREQS:
        return _retarget(slot, _step(slot.difficulty, -1), EASIER, available)
    if action is BandAction.STOP_PRACTICE:
        # The concept is done for now. The slot is not dropped — the session
        # keeps its length — but it is marked, so the planner's own
        # usefulness ordering can prefer something else if it has one.
        return Swap(replace(slot, adapted=STOPPED), STOPPED)
    return Swap()


def _retarget(slot: Slot, difficulty: str, reason: str,
              available: frozenset[str] | None) -> Swap:
    if difficulty == slot.difficulty:
        # Already at the end of the ladder. Saying "swapped" here would put
        # an `adapted` mark on an item that did not change.
        return Swap()
    if available is not None and difficulty not in available:
        # No spare, no swap: a quiz that stalls because the ideal item does
        # not exist is worse than one item of the wrong difficulty.
        return Swap()
    return Swap(replace(slot, difficulty=difficulty, adapted=reason), reason)


def apply(plan: list[Slot], swap: Swap) -> list[Slot]:
    """The plan with the swap in it, same length and same order."""
    if not swap.changed or swap.slot is None:
        return plan
    return [swap.slot if s.position == swap.slot.position else s for s in plan]


def warmup_prompt(name: str) -> str:
    """What the student is told when a slot becomes a prerequisite warm-up.

    They are told. A question that silently changed concept reads as the
    quiz losing track of what it was asking about.
    """
    return f"Warm-up: {name}"


def counts(plan: list[Slot]) -> dict[str, int]:
    """How many slots were adapted, by reason — for `generation_json` and
    §13. Enums and numbers only."""
    tally: dict[str, int] = {}
    for slot in plan:
        if slot.adapted:
            tally[slot.adapted] = tally.get(slot.adapted, 0) + 1
    return tally


__all__ = [
    "DIFFICULTIES",
    "EASIER",
    "HARDER",
    "PRACTICE_TARGET_HI",
    "PRACTICE_TARGET_LO",
    "PREREQ",
    "STOPPED",
    "Slot",
    "Swap",
    "apply",
    "counts",
    "decide",
    "next_slot_on",
    "warmup_prompt",
]
