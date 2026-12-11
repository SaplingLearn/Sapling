"""The planned outline: which concepts a guide will cover and how much room
each gets. Decided from the chosen materials and the student's mastery, with
no model call, so the modal can redraw it on every change.
"""
from __future__ import annotations

from agents.study_guide import MAX_OUTLINE_SECTIONS
from learning.mastery import ladder_tier
from models.study_guide import Depth, GuidePlan, GuideRequest, PlanSection, Tier
from services.study_guides.materials import aload_concepts
from services.study_guides.scopes import aresolve_offering
from services.study_guides.signals import askills, concept_key

#: How many sections a guide of each depth has at most.
SECTION_COUNT: dict[Depth, int] = {"cram": 3, "standard": 5, "deep": 8}
#: Room a section gets by mastery: the weaker the concept, the more space.
TIER_ROOM: dict[Tier, int] = {"struggling": 5, "learning": 3, "unexplored": 3, "mastered": 1}
MINUTES_PER_SECTION: dict[Depth, int] = {"cram": 2, "standard": 5, "deep": 6}


def weights(tiers: list[Tier], *, use_history: bool) -> list[int]:
    """Each section's share of the guide: whole numbers that sum to exactly
    100, none below 1 (for up to 100 sections).

    With history on the shares follow ``TIER_ROOM``; with it off they are
    equal. Rounding is by largest remainder, earlier sections first on a tie.
    """
    if not tiers:
        return []
    room = [TIER_ROOM[tier] if use_history else 1 for tier in tiers]
    total = sum(room)
    shares = [100 * r // total for r in room]
    by_remainder = sorted(range(len(room)), key=lambda i: -(100 * room[i] % total))
    for i in by_remainder[: 100 - sum(shares)]:
        shares[i] += 1
    # Only a long, lopsided outline rounds a section down to nothing: give it
    # one point from the largest.
    for i, share in enumerate(shares):
        if share == 0:
            shares[shares.index(max(shares))] -= 1
            shares[i] = 1
    return shares


def _distinct(concepts: list[str]) -> list[str]:
    """The names in order, the first spelling of each kept."""
    seen: dict[str, str] = {}
    for name in concepts:
        if name.strip():
            seen.setdefault(concept_key(name), name.strip())
    return list(seen.values())


def _weakest(names: list[str], known: dict[str, float | None], limit: int) -> list[str]:
    """The ``limit`` lowest-skill names (unknown or Not started counts as 0),
    still in their original order. With no skills this is the first ``limit``."""
    if len(names) <= limit:
        return names
    keep = sorted(range(len(names)), key=lambda i: known.get(concept_key(names[i])) or 0.0)[:limit]
    return [names[i] for i in sorted(keep)]


def _tier(skill: float | None) -> Tier:
    return ladder_tier(skill)


def _chosen(
    names: list[str], known: dict[str, float | None], limit: int, keep: list[str],
) -> list[str]:
    """``names`` cut to ``limit``, in their order: every one ``keep`` names
    first (the weakest of them, should they overflow), then the weakest of
    the rest in the room left."""
    kept_keys = {concept_key(name) for name in keep}
    must = _weakest([n for n in names if concept_key(n) in kept_keys], known, limit)
    rest = _weakest([n for n in names if concept_key(n) not in kept_keys], known, limit - len(must))
    chosen = {concept_key(name) for name in (*must, *rest)}
    return [name for name in names if concept_key(name) in chosen]


def plan_sections(
    concepts: list[str], scores: dict[str, float | None], *, depth: Depth, use_history: bool,
    keep: list[str] | None = None, new_count: int = 0,
) -> list[PlanSection]:
    """One planned section per concept of the chosen materials.

    ``concepts`` is the materials' concept names in order; ``scores`` is the
    student's skill per concept name as every screen shows it (spec §13 A160,
    None = Not started). Past the depth's section count, the weakest concepts
    are kept with history on and the first ones with it off. A concept the
    tree does not have, one never graded, and every concept with history off,
    is ``unexplored``.

    An Update passes ``keep``, the concepts its written sections teach, and
    ``new_count``, its new lectures: each kept concept stays in the plan
    (appended when the materials no longer name it), and the plan grows past
    the depth's count by one section per new lecture, so a new lecture never
    pushes out a section the student has already read. Materials that name
    no concept plan no section, whatever ``keep`` holds: the agent then
    outlines the guide.
    """
    if not _distinct(concepts):
        return []
    keep = keep or []
    known = {concept_key(name): score for name, score in scores.items()} if use_history else {}
    room = len(keep) + new_count if keep else 0
    limit = min(max(SECTION_COUNT[depth], room), MAX_OUTLINE_SECTIONS)
    names = _chosen(_distinct([*concepts, *keep]), known, limit, keep)
    section_tiers = [_tier(known.get(concept_key(name))) for name in names]
    shares = weights(section_tiers, use_history=use_history)
    return [
        PlanSection(title=name, tier=tier, weight=share)
        for name, tier, share in zip(names, section_tiers, shares, strict=True)
    ]


async def aplanned(
    user_id: str, course_id: str | None, offering_id: str, material_ids: list[str],
    *, depth: Depth, use_history: bool, keep: list[str] | None = None, new_count: int = 0,
) -> list[PlanSection]:
    """The planned sections for these materials of the class: what the modal
    shows (`aplan`), what `create` stores with the guide and what an Update
    or a Regenerate plans again (an Update with its written sections' concepts
    `keep`, see `plan_sections`). `course_id` keys the student's skills (the
    graph is on the abstract course); None reads none."""
    concepts = await aload_concepts(user_id, offering_id, material_ids)
    scores = await askills(user_id, course_id) if use_history and concepts and course_id else {}
    return plan_sections(
        concepts, scores, depth=depth, use_history=use_history, keep=keep, new_count=new_count,
    )


def minutes(sections: list[PlanSection], depth: Depth) -> int:
    """About how long the planned guide reads."""
    return len(sections) * MINUTES_PER_SECTION[depth]


async def aplan(user_id: str, request: GuideRequest) -> GuidePlan:
    """The planned outline for the modal's choices. No materials chosen gives
    an empty plan; a class the student is not in is ``GuideNotFound``."""
    offering_id = await aresolve_offering(user_id, request.course_id, request.semester)
    sections = await aplanned(
        user_id, request.course_id, offering_id, request.material_ids,
        depth=request.depth, use_history=request.use_history,
    )
    return GuidePlan(sections=sections, minutes=minutes(sections, request.depth))
