"""Writing the retry round's new versions (spec §9.3; handoff §6.7).

The retry round does not re-serve a missed question: its answer has been
shown, so a second answer measures how well the student read the feedback.
It serves a NEW VERSION — same concept, type and difficulty, a question
they have not met — and ``isomorphs`` decides which stored spare stands in
for which miss.

Nothing was writing those spares. §9.3 has them written alongside the main
batch, which doubles the writer's work for every session on the chance a
question is missed, and the per-question generation that replaced the
batch (handoff §10.3) dropped them. So the retry round was always empty and
every miss went to Quick Reviews.

They are written here instead, **one per miss, when the miss happens**: a
final wrong answer in the main round starts its spare in the background,
and the student keeps answering while it is written. By the retry intro the
spares usually exist; the ones that do not are written then, inside a
bound, and a miss whose spare cannot be written in time goes to Quick
Reviews as before.

A spare is an ordinary item row with ``is_spare`` set. It is written,
gated and checked by the same collaborators as any other question, so a
spare that fails a gate is not served and one that passes is evidence.

Pure orchestration: the writer, the grounding and the gate are injected.
"""
from __future__ import annotations

import asyncio
import logging

from services.quiz_v2 import checking, planner, store

logger = logging.getLogger(__name__)

#: Where spares sit in a session's positions. A position is unique in a
#: session, the plan's slots count up from zero and a skipped question
#: returns one past the last of them, so a spare takes its original's
#: position plus this: a range neither of the others reaches.
SPARE_POSITION_BASE = 10_000

#: `label` is its diagram, and a diagram is drawn and verified by its own
#: stage before the writer runs (§4.16). A spare for one would need all of
#: that again; a missed label goes to Quick Reviews instead.
UNSPARED_TYPES = frozenset({"label"})


def position_for(item: dict) -> int:
    return SPARE_POSITION_BASE + int(item.get("position") or 0)


def can_spare(item: dict) -> bool:
    """Whether a new version of this question can be written at all."""
    return (
        bool(item.get("concept_node_id"))
        and str(item.get("type")) not in UNSPARED_TYPES
        and not item.get("is_spare")
    )


def missing(missed: list[dict], spare_positions: set[int]) -> list[dict]:
    """The misses that can have a spare and do not have one yet."""
    return [item for item in missed
            if can_spare(item) and position_for(item) not in spare_positions]


def _spec(item: dict, names: dict[str, str]) -> planner.PlannedItem:
    node = str(item.get("concept_node_id") or "")
    return planner.PlannedItem(
        position=position_for(item),
        concept_node_id=node,
        concept_name=names.get(node, ""),
        type_key=str(item["type"]),
        difficulty=str(item.get("difficulty") or "medium"),
        blueprint_id=item.get("blueprint_id"),
        # A new version is the same FORM: a missed "select all" is retried
        # as one, not as the single-answer question beside it.
        variant=item.get("variant"),
    )


async def write(
    session_id: str,
    missed: list[dict],
    *,
    names: dict[str, str],
    write_batch,
    ground,
    gate=None,
    recent_hashes: frozenset[str] = frozenset(),
) -> list[dict]:
    """Write, check and store one new version per missed question.

    Returns the stored rows' ids and positions. Never raises: a spare that
    could not be written costs that miss its retry, which is where it was
    before this existed, and must not cost the answer or the retry round
    that asked for it.
    """
    from services.quiz_v2 import sessions

    wanted = [item for item in missed if can_spare(item)]
    if not wanted:
        return []
    try:
        specs = [_spec(item, names) for item in wanted]
        concepts = [
            planner.ConceptNeed(node_id=node, name=names.get(node, ""))
            for node in dict.fromkeys(spec.concept_node_id for spec in specs)
        ]
        sources = await sessions._ground_all(concepts, ground)
        candidates = await write_batch(specs, sources, None, {})
        if gate is not None and candidates:
            candidates = await gate(candidates)
        # Not the question it replaces, nor anything else this student has
        # been asked: the missed questions' own hashes are in the guard.
        seen = set(recent_hashes) | {
            str(item.get("question_hash")) for item in missed if item.get("question_hash")}
        passed = []
        for candidate in sorted(candidates, key=lambda c: c.slot):
            result = checking.check(candidate, recent_hashes=frozenset(seen))
            if not result.servable:
                continue
            seen.add(candidate.hash_of())
            passed.append(result)
        if not passed:
            return []
        by_slot = {spec.position: spec for spec in specs}
        return await asyncio.to_thread(
            sessions._store_items, session_id, passed, sources,
            blueprints={s.position: s.blueprint_id for s in specs if s.blueprint_id},
            difficulties={slot: spec.difficulty for slot, spec in by_slot.items()},
            spare=True,
        )
    except Exception:  # noqa: BLE001 - a missing spare is a Quick Review, not an error
        logger.warning("quiz_v2: spares for %s were not written", session_id,
                       exc_info=True)
        return []


def spare_positions(session_id: str) -> set[int]:
    """The positions of the spares a session already has."""
    return {int(row["position"])
            for row in store.session_items(session_id, spares=True)}


__all__ = [
    "SPARE_POSITION_BASE",
    "can_spare",
    "missing",
    "position_for",
    "spare_positions",
    "write",
]
