"""The spare that replaces a missed item in the retry round (spec §8.2,
§9.3, §19.4 Q5).

A retry round that re-served the missed items would be a memory test. The
student has already seen the key, so the second answer measures how well they
read the feedback — and under the loop's rules a revealed item is never
evidence at all, which would make the whole round worth nothing.

So the retry serves ISOMORPHS: a different question about the same concept,
at the same type and difficulty, wearing a surface the student has not met.
They are generated with the main batch as SPARES — not on demand — for two
reasons. A student waiting at the retry intro should not wait for a model,
and a spare written beside its sibling can be written to be genuinely
different from it rather than accidentally the same.

"A surface they have not met" is the loop's own idea (A140): a surface is
``(representation, context)`` — how the question presents the idea, and what
it is set in — and familiarity counts how much of that the student has
already seen on this concept. Preferring an unfamiliar one is what stops the
retry being the same question with the numbers changed.

Pure: the loop's surface primitives and the catalog. No I/O, no model, no
database.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass

from learning.surface import Surface, familiarity, surface

#: Spec §4.0: a group member's isomorph gets a NEW scenario, never the same
#: stem — otherwise the "different surface" is a different question about an
#: identical setup, which is the thing isomorphs exist to avoid.
GROUP_NEEDS_NEW_SCENARIO = True


@dataclass(frozen=True)
class Spare:
    """One candidate replacement, generated with the main batch."""

    item_id: str
    concept_node_id: str
    type_key: str
    difficulty: str
    question_hash: str
    #: A140's descriptor: how it presents the idea, and what it is set in.
    representation: str | None = None
    context: str | None = None
    #: The group scenario it belongs to, when it came from one.
    group_id: str | None = None
    #: Gate verdict (A145). Only a VERIFIED spare can be evidence, and a
    #: retry round of practice items would be the same waste as re-serving.
    gate_status: str = "verified"

    @property
    def surface(self) -> Surface | None:
        return surface(self.representation, self.context)


@dataclass(frozen=True)
class Missed:
    """The item a spare has to replace."""

    item_id: str
    concept_node_id: str
    type_key: str
    difficulty: str
    question_hash: str
    representation: str | None = None
    context: str | None = None
    group_id: str | None = None

    @property
    def surface(self) -> Surface | None:
        return surface(self.representation, self.context)


def is_isomorph(spare: Spare, missed: Missed) -> bool:
    """Whether `spare` can stand in for `missed`.

    Same concept, same type, same difficulty — it has to measure the same
    thing at the same height, or the retry is a different question and the
    evidence means something else. And a DIFFERENT question: a spare sharing
    the missed item's hash is the missed item.
    """
    return (
        spare.concept_node_id == missed.concept_node_id
        and spare.type_key == missed.type_key
        and spare.difficulty == missed.difficulty
        and spare.question_hash != missed.question_hash
    )


def pick(
    missed: Missed,
    spares: Iterable[Spare],
    *,
    met_surfaces: Iterable[Surface] = (),
    used_ids: Iterable[str] = (),
) -> Spare | None:
    """The best spare for one missed item, or None.

    "Best" is least familiar: a spare whose representation AND context the
    student has already met on this concept is the same question in a new
    hat. Ties break on the item id, so a retry round built twice serves the
    same items.

    ``used_ids`` are spares already handed to other misses in this round —
    one spare cannot answer two questions.

    Returns None rather than a bad spare. The retry picker then leaves that
    miss to the review queue (§9.3), which is a better outcome than serving
    a question that cannot be evidence.
    """
    taken = set(used_ids)
    # The surfaces the student has met, PLUS the missed item's own: they have
    # just seen it, so its surface is familiar whatever the history says.
    met = list(met_surfaces)
    if missed.surface is not None:
        met.append(missed.surface)

    candidates = [
        s for s in spares
        if s.item_id not in taken
        and s.gate_status == "verified"
        and is_isomorph(s, missed)
        and _scenario_ok(s, missed)
    ]
    if not candidates:
        return None
    return min(candidates, key=lambda s: (familiarity(s.surface, met), s.item_id))


def _scenario_ok(spare: Spare, missed: Missed) -> bool:
    """Spec §4.0: a group member's isomorph uses a NEW scenario.

    A spare from the same group shares the stem the student just read, so
    "a different surface" would be a different question about an identical
    setup — which is what isomorphs exist to avoid.
    """
    if not GROUP_NEEDS_NEW_SCENARIO or missed.group_id is None:
        return True
    return spare.group_id != missed.group_id


def assign(
    missed: list[Missed],
    spares: Iterable[Spare],
    *,
    met_surfaces: Iterable[Surface] = (),
) -> dict[str, Spare]:
    """A spare for each miss that can have one, in the order given.

    Greedy in the retry picker's order, which is already "most worth
    retrying first": when two misses want the same spare, the one that would
    teach more gets it.
    """
    pool = list(spares)
    met = list(met_surfaces)
    taken: set[str] = set()
    chosen: dict[str, Spare] = {}
    for item in missed:
        spare = pick(item, pool, met_surfaces=met, used_ids=taken)
        if spare is not None:
            chosen[item.item_id] = spare
            taken.add(spare.item_id)
    return chosen


def spares_wanted(planned_types: list[tuple[str, str, str]]) -> list[tuple[str, str, str]]:
    """Which (concept, type, difficulty) spares the writer should produce.

    One per planned slot, because any item can be the one missed, and
    generating them with the main batch is what lets the retry round start
    without a model call. Duplicates are collapsed: two slots of the same
    shape can share a pool.
    """
    seen: list[tuple[str, str, str]] = []
    for shape in planned_types:
        if shape not in seen:
            seen.append(shape)
    return seen


__all__ = [
    "GROUP_NEEDS_NEW_SCENARIO",
    "Missed",
    "Spare",
    "assign",
    "is_isomorph",
    "pick",
    "spares_wanted",
]
