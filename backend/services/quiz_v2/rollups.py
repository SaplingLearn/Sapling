"""How ready is this student, for a unit, an exam or the course? (spec §8.6)

A READ over the learner model, never a change to it. Nothing here writes a
row, defines a belief or adds arithmetic the learning system does not
already do: a rollup is the mean of numbers ``learning/shown_mastery.py``
and ``learning/fsrs.py`` already decided, over a scope the Study hub already
knows. That is why it lives beside the quiz rather than in ``learning/`` and
needs no §19.4 amendment — there is no new writer and no new belief.

Three numbers, and the difference between them is the point:

- **readiness** — the mean of decayed mastery over the scope. A continuous
  number, for a bar.
- **fully mastered** — EVERY in-scope concept mastered. A claim, not an
  average, so one untouched concept keeps it false however good the rest
  are.
- **exam ready** — every exam concept proficient AND none due. Also a
  claim, and the "none due" half is what stops it from going green the day
  after a cram and staying green through the decay.

The asymmetry is deliberate. A bar that reads 94% is a summary; "exam
ready" is advice, and advice that is wrong costs a student a grade.
"""

from __future__ import annotations

from datetime import UTC, datetime

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from learning import fsrs
from learning.params import BKT_PROFICIENT
from learning.shown_mastery import is_mastered, shown_mastery

#: Spec §8.6: proficient is the learner model's own bar, not a quiz one.
PROFICIENT_AT = BKT_PROFICIENT

#: Spec §8.6: a concept with no exam weight counts once, like every other.
#: Not zero — an exam's coverage table naming six of a unit's nine concepts
#: is a statement about those six, not a claim that the other three are
#: worthless.
DEFAULT_WEIGHT = 1.0


@dataclass(frozen=True)
class Readiness:
    """One scope's answer. Every field is derived; none is stored."""

    #: 0..1, the weighted mean of decayed mastery over the scope.
    readiness: float
    #: How many concepts the scope has, and how many are each thing.
    total: int
    mastered: int
    proficient: int
    due: int
    #: Spec §8.6's two claims.
    fully_mastered: bool
    exam_ready: bool

    @property
    def percent(self) -> int:
        """What the bar reads. Floored, never rounded up: a student told 95%
        when they are at 94.6 has been told something they can check."""
        return int(self.readiness * 100)


def _weight(weights: Mapping[str, float] | None, node_id: str) -> float:
    """This concept's share of the scope.

    A weight that is absent, unparseable or not positive falls back to the
    default rather than to zero — dropping a concept out of a readiness
    number because its coverage row was malformed would make the number
    quietly optimistic, which is the one direction it must never fail in.
    """
    if not weights:
        return DEFAULT_WEIGHT
    raw = weights.get(node_id)
    try:
        value = float(raw)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return DEFAULT_WEIGHT
    return value if value > 0 else DEFAULT_WEIGHT


def _below_retention_target(
    state, *, n_scheduled: int = 0, exam_within_days: int | None = None
) -> bool:
    """Spec §8.5: retrievability below the scope's retention target.

    Private to `readiness_for`, and NOT the app's definition of "due". That
    is `learning/learner_next.is_due` (the scheduled review date has
    passed), which the planner's `stale` and the quick-reviews card ask
    through `reviews.is_due_state`. This is the check the "exam ready" claim
    was written with — it raises the bar inside an exam window, which a
    stored date cannot — and it stays only as long as `readiness_for` does:
    nothing serves that function, and both go together.

    A concept with no state is not counted: it has never been learned, so
    there is nothing to have forgotten. It is "not started", which the
    readiness mean already counts as zero — counting it here too would
    charge it twice and make a fresh course look like a backlog.
    """
    if state is None:
        return False
    target = fsrs.retention_target(n_scheduled, exam_within_days)
    retrievability = _retrievability(state)
    if retrievability is None:
        return False
    return float(retrievability) < target


def _retrievability(state) -> float | None:
    """R now, from whatever the caller handed us.

    `LearnerState` has no `retrievability` field — it carries the two
    numbers R is computed FROM (`fsrs_s`, `fsrs_last_review_at`) and decays
    `p_known` at read, not R. So reading the attribute alone always found
    `None`, the check above always returned False, and
    `Readiness.exam_ready` lost the "and none due" half that is the whole
    reason it does not stay green after a cram.

    The attribute is still honoured first, because a caller may hand in a
    projection that has already computed it — and because that is what the
    rollup tests pass.

    No stability or no last review means never reviewed, which is NOT due:
    a concept that has never been learned has nothing to have forgotten.
    `item_retrievability` says 1.0 for that case, and 1.0 is below no
    target.
    """
    found = getattr(state, "retrievability", None)
    if found is not None:
        return float(found)
    stability = getattr(state, "fsrs_s", None)
    last_review = getattr(state, "fsrs_last_review_at", None)
    if stability is None or last_review is None:
        return None
    return fsrs.item_retrievability(
        {"fsrs_s": stability, "fsrs_last_review_at": last_review},
        datetime.now(UTC),
    )


def readiness_for(
    node_ids: Sequence[str],
    states: Mapping[str, object],
    *,
    weights: Mapping[str, float] | None = None,
    exam_within_days: int | None = None,
    exam_scope: bool = False,
) -> Readiness:
    """Spec §8.6: one scope's readiness.

    ``states`` is what ``read_states`` returned, already decayed to now; a
    node missing from it has no state, which is a real answer (not started)
    and not an error.

    ``exam_scope`` turns on the "exam ready" claim. Off for a unit or a
    course, because "exam ready" about a scope with no exam is a sentence
    with no meaning.
    """
    if not node_ids:
        # An empty scope is 0% rather than 100%: "you are ready for the unit
        # we know nothing about" is the most dangerous thing this could say.
        return Readiness(0.0, 0, 0, 0, 0, fully_mastered=False, exam_ready=False)

    total_weight = 0.0
    earned = 0.0
    mastered = proficient = due = 0
    n_scheduled = len(node_ids)

    for node_id in node_ids:
        state = states.get(node_id)
        weight = _weight(weights, node_id)
        shown = shown_mastery(state)
        total_weight += weight
        earned += shown * weight
        if is_mastered(state):
            mastered += 1
        if shown >= PROFICIENT_AT:
            proficient += 1
        if _below_retention_target(
            state, n_scheduled=n_scheduled, exam_within_days=exam_within_days
        ):
            due += 1

    return Readiness(
        readiness=earned / total_weight if total_weight else 0.0,
        total=len(node_ids),
        mastered=mastered,
        proficient=proficient,
        due=due,
        fully_mastered=mastered == len(node_ids),
        exam_ready=exam_scope and proficient == len(node_ids) and due == 0,
    )


def by_scope(
    scopes: Mapping[str, Sequence[str]],
    states: Mapping[str, object],
    *,
    weights: Mapping[str, float] | None = None,
    exam_within_days: int | None = None,
    exam_scopes: frozenset[str] = frozenset(),
) -> dict[str, Readiness]:
    """Several scopes at once — the shape the results screen draws."""
    return {
        name: readiness_for(
            nodes,
            states,
            weights=weights,
            exam_within_days=exam_within_days,
            exam_scope=name in exam_scopes,
        )
        for name, nodes in scopes.items()
    }


__all__ = [
    "DEFAULT_WEIGHT",
    "PROFICIENT_AT",
    "Readiness",
    "by_scope",
    "readiness_for",
]
