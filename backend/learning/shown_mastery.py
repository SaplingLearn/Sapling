"""The mastery number a student SEES on one concept (quiz v2 §8.4).

One function, called by everything in the quiz that shows mastery: the
launcher's concept tiles, the session view and the readiness rollups. They
cannot disagree, because disagreeing is the failure this module exists to
prevent — a tile that reads 100% beside a meter drawn from 0.9847 would make
both numbers untrustworthy, and a student cannot tell which one lied.

The rule (spec §8.4):

* **mastered → exactly 1.0.** `bkt.is_mastered` is the learner model's own
  definition: belief at or above `BKT_MASTERED` AND at least
  `BKT_MASTERED_MIN_STRONG` strong unassisted observations. Belief alone is
  never enough, which is why a long run of multiple choice cannot buy it.
* **otherwise the decayed belief**, which is what `read_states` has already
  decayed to now — so a concept the student has not touched for a month reads
  lower today than it did then.
* **a concept with no graded answer of its own is 0.0** — "Not started", never
  the prior.

Pure: arithmetic over learner state. No I/O, no model, no database, and in
particular no WRITE — this derives a number from the learner model and never
feeds one back into it (learning-loop invariant 1).
"""

from __future__ import annotations

from learning import bkt

#: Spec §8.4: a mastered concept shows exactly this, on every surface.
MASTERED_SHOWN = 1.0

#: A concept with no graded answer of its own. Not the BKT prior: the prior
#: is what we assume before evidence, and showing it would tell a student
#: they are 35% of the way through something they have never touched.
UNMEASURED_SHOWN = 0.0


def shown_mastery(state, *, measured: bool | None = None) -> float:
    """The 0..1 number this concept shows, from its decayed learner state.

    ``state`` is a ``learning.learner_state.LearnerState`` (or anything with
    ``p_known``, ``n_strong_unassisted`` and ``opps``), already decayed to now
    by ``read_states``. ``None`` is a concept with no row at all.

    ``measured`` overrides the "has a graded answer of its own" test for a
    caller that already knows — the graph reads ``opps > 0``, and passing it
    saves re-deriving the same thing twice.
    """
    if state is None:
        return UNMEASURED_SHOWN
    has_own_answer = measured if measured is not None else getattr(state, "opps", 0) > 0
    if not has_own_answer:
        # Moved only by a neighbour's propagation, or never answered: the
        # concept is Not started, and Not started is worth nothing.
        return UNMEASURED_SHOWN
    if is_mastered(state):
        return MASTERED_SHOWN
    return _clamp(float(state.p_known))


def is_mastered(state) -> bool:
    """The learner model's own definition, unchanged (spec §8.4).

    Here rather than inline at each caller so the Mastered check and the
    100% are one decision.
    """
    if state is None:
        return False
    return bkt.is_mastered(
        _clamp(float(state.p_known)), int(getattr(state, "n_strong_unassisted", 0))
    )


def _clamp(value: float) -> float:
    """A stored belief outside 0..1 is a corrupt row, not a reason to crash a
    page."""
    return min(1.0, max(0.0, value))


__all__ = ["MASTERED_SHOWN", "UNMEASURED_SHOWN", "is_mastered", "shown_mastery"]
