"""The three Graph Mode tools that follow prerequisite links:

  - trace:   why am I stuck on X? Follow the weakest unmastered prerequisite
             down until everything underneath holds.
  - route:   directions to X. Every unmastered concept X rests on, in the
             order they build, then X itself, with a rough time per stop.
  - what-if: pretend some concepts are mastered; which concepts would that
             unlock, and how would each course's average move?

Pure functions over ``GraphModel``.

Ported from ``frontend/src/lib/graphMode/paths.ts``.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from .model import MASTERED, Concept, GraphModel, js_round, walk

#: Pretending lifts a concept to at least this (solid, with room above).
PRETEND = 0.8


def _pres(model: GraphModel, concept: Concept) -> list[Concept]:
    """The concepts ``concept`` rests on, skipping ids with no node behind
    them."""
    return [model.concepts[i] for i in concept.pre if i in model.concepts]


def trace_chain(model: GraphModel, concept_id: str) -> list[Concept] | None:
    """From ``concept_id`` down its weakest unmastered prerequisites.

    ``None`` when nothing underneath is weak — there is no story to tell.
    """
    start = model.concepts.get(concept_id)
    if start is None:
        return None
    chain = [start]
    current = start
    while True:
        weak = sorted(
            (x for x in _pres(model, current) if x.p < MASTERED),
            key=lambda x: x.p,
        )
        if not weak or weak[0] in chain:
            break
        chain.append(weak[0])
        current = weak[0]
    return chain if len(chain) > 1 else None


def stop_minutes(p: float) -> int:
    """Rough minutes for one stop: further from solid takes longer.

    Five-minute steps, never under five.
    """
    return max(5, js_round(((0.8 - p) * 40 + 5) / 5) * 5)


@dataclass
class Route:
    to: Concept
    stops: list[Concept]
    minutes: list[int]
    total: int
    #: The strongest mastered concept the first stop rests on: where the route
    #: starts from. ``None`` when the first stop rests on nothing solid.
    from_: Concept | None = None
    #: Prerequisites already solid, which the route skips.
    skipped: list[Concept] = field(default_factory=list)


def _depth_fn(model: GraphModel):
    """How deep a concept sits in the prerequisite order, memoised.

    A cycle in the data stops the descent rather than recursing forever.
    """
    memo: dict[str, int] = {}

    def depth(concept: Concept, on_path: frozenset[str] = frozenset()) -> int:
        known = memo.get(concept.id)
        if known is not None:
            return known
        if concept.id in on_path:
            return 0
        deeper = on_path | {concept.id}
        d = 0
        for x in _pres(model, concept):
            d = max(d, depth(x, deeper) + 1)
        memo[concept.id] = d
        return d

    return depth


def route_to(model: GraphModel, concept_id: str) -> Route | None:
    """Every unmastered concept ``concept_id`` rests on, in build order."""
    to = model.concepts.get(concept_id)
    if to is None:
        return None
    depth = _depth_fn(model)
    under = walk(model, concept_id, "pre")
    stops = sorted(
        [x for x in under if x.p < MASTERED] + [to],
        key=lambda c: (depth(c), -c.p, c.id),
    )
    minutes = [stop_minutes(s.p) for s in stops]
    solid = sorted(
        (x for x in _pres(model, stops[0]) if x.p >= MASTERED),
        key=lambda x: -x.p,
    )
    return Route(
        to=to,
        stops=stops,
        minutes=minutes,
        total=sum(minutes),
        from_=solid[0] if solid else None,
        skipped=[x for x in under if x.p >= MASTERED],
    )


def has_route(model: GraphModel, concept_id: str) -> bool:
    """Whether Route here has anything to show: the concept, or something it
    rests on, is not mastered yet. ``tools.get_route`` refuses the rest."""
    to = model.concepts.get(concept_id)
    if to is None:
        return False
    return to.p < MASTERED or any(x.p < MASTERED for x in walk(model, concept_id, "pre"))


def tools_for(model: GraphModel, concept: Concept) -> list[str]:
    """The map tools that have an answer for this concept, so the card offers
    only those (7.3)."""
    out: list[str] = []
    if has_route(model, concept.id):
        out.append("route")
    if trace_chain(model, concept.id):
        out.append("trace")
    if concept.st != "mastered":
        out.append("what_if")
    return out


@dataclass
class CourseShift:
    course_id: str
    #: Average mastery now, and with the pretend applied.
    from_: float
    to: float


@dataclass
class WhatIf:
    picked: list[Concept]
    #: Concepts that would become ready to learn.
    opens: list[Concept]
    courses: list[CourseShift]


def what_if(model: GraphModel, pretend: set[str]) -> WhatIf:
    """Pretend ``pretend`` are mastered: what opens, and how courses move."""

    def eff(c: Concept) -> float:
        return max(PRETEND, c.p) if c.id in pretend else c.p

    every = list(model.concepts.values())
    picked = [c for c in every if c.id in pretend]
    opens = [
        c
        for c in every
        if c.id not in pretend
        and not c.ready
        and c.p < MASTERED
        and c.pre
        and all(eff(x) >= MASTERED for x in _pres(model, c))
    ]
    courses: list[CourseShift] = []
    for course_id in dict.fromkeys(c.course_id for c in picked):
        own = [c for c in every if c.course_id == course_id]
        if not own:
            continue
        courses.append(
            CourseShift(
                course_id=course_id,
                from_=sum(c.p for c in own) / len(own),
                to=sum(eff(c) for c in own) / len(own),
            )
        )
    return WhatIf(picked=picked, opens=opens, courses=courses)
