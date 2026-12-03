"""Running the writer over a session's slots (spec §6.4).

The planner decided what each slot is; this gets it written. Batched four
at a time and run concurrently, because a writer that sees four slots at
once can make them different from each other, and four small calls fail four
small ways instead of one large one.

**A batch that fails costs its batch, not the session.** A model that
returned nothing, or returned something unparseable, leaves those slots
empty; checking then tops them up once and the session is served short if it
has to be (§6.5 step 5). The alternative — one failure ending the whole
generation — turns a transient provider blip into a student's wasted minute.

**What comes back is matched to what was asked for.** The writer names the
slot it filled and the type it wrote; an item whose type does not match its
slot is DROPPED rather than served, because the planner chose that type for
a reason and a quiz that silently served something else is not the quiz the
student set up.
"""

from __future__ import annotations

import asyncio
import json
import logging

from agents import quiz_v2_writer
from agents._providers import model_mode
from agents.deps import SaplingDeps
from agents.usage import record_agent_usage
from services.quiz_v2 import catalog, checking, grounding, types

logger = logging.getLogger("routes.quiz_v2")


def _batches(specs: list, size: int = quiz_v2_writer.MAX_BATCH_ITEMS) -> list[list]:
    return [specs[i:i + size] for i in range(0, len(specs), size)]


async def write_items(
    specs: list,
    sources: dict,
    *,
    user_id: str,
    course_id: str | None,
    groups: dict[int, str] | None = None,
) -> list[checking.Candidate]:
    """Every slot, written. Order is the planner's, not the model's.

    Results are re-sorted by slot after the batches come back: they finish
    out of order, and the served order is a decision the planner made (it
    interleaved the types and put the warm-ups first).
    """
    batches = _batches(list(specs))
    if not batches:
        return []
    # Spec §6.4: at most MAX_CONCURRENT_BATCHES at once. A bare gather would
    # fire one call per batch — six for a deep session — and the cap exists
    # because a burst that size is what trips a provider rate limit and what
    # turns one student's quiz into a cost spike. The semaphore is created
    # per call rather than at module scope: it binds to the running loop, and
    # a module-level one would be shared across every event loop in the
    # process (and would be the wrong loop's under pytest).
    gate = asyncio.Semaphore(quiz_v2_writer.MAX_CONCURRENT_BATCHES)

    async def bounded(batch):
        async with gate:
            return await _write_batch(
                batch, sources, user_id=user_id, course_id=course_id,
                groups=groups)

    results = await asyncio.gather(
        *(bounded(batch) for batch in batches), return_exceptions=True)
    written: list[checking.Candidate] = []
    for batch, result in zip(batches, results, strict=True):
        if isinstance(result, BaseException):
            logger.warning(
                "quiz_v2: a batch of %d failed to write", len(batch),
                exc_info=result,
            )
            continue
        written.extend(result)
    return sorted(written, key=lambda c: c.slot)


async def _write_batch(
    batch: list,
    sources: dict,
    *,
    user_id: str,
    course_id: str | None,
    groups: dict[int, str] | None = None,
) -> list[checking.Candidate]:
    briefs = [_brief(spec, sources, groups) for spec in batch]
    deps = SaplingDeps(
        user_id=user_id,
        course_id=course_id,
        supabase=None,
        request_id=f"quiz_v2_write:{batch[0].position}",
        feature="quiz_v2_write",
    )
    agent = quiz_v2_writer.build_agent()
    result = await agent.run(quiz_v2_writer.batch_message(briefs), deps=deps)
    record_agent_usage(
        result, feature="quiz_v2_write", task="quiz_v2_write",
        user_id=user_id, course_id=course_id,
    )
    by_slot = {spec.position: spec for spec in batch}
    return [
        candidate
        for item in result.output.items
        if (candidate := _candidate(item, by_slot, sources)) is not None
    ]


def _brief(spec, sources: dict, groups: dict | None = None) -> str:
    """One slot's brief, with its passages quoted as data.

    `groups` maps a slot position to the shared scenario it belongs to
    (§4.0). A member is told the stem AND told the question must stand on
    its own, because that is the rule the whole shared-scenario design rests
    on: a wrong answer on member 1 must not cost the student member 2.
    """
    found = catalog.BY_KEY.get(spec.type_key)
    source = sources.get(spec.concept_node_id)
    return quiz_v2_writer.slot_brief(
        slot=spec.position,
        type_key=spec.type_key,
        type_name=found.name if found else spec.type_key,
        concept=spec.concept_name,
        difficulty=spec.difficulty,
        payload_shape=types.payload_shape(spec.type_key),
        key_shape=types.key_shape(spec.type_key),
        section=(spec.sections or (None,))[0],
        source_mode=source.kind if source else grounding.GENERAL,
        passages=grounding.passages_for(source) if source else [],
        group_stem=(groups or {}).get(spec.position),
    )


def _candidate(item, by_slot: dict, sources: dict) -> checking.Candidate | None:
    """One written item as a checking candidate, or None if it is unusable.

    Three ways an item is dropped before it is even checked, and each is a
    thing a model does: a slot that was not asked for, a type that does not
    match the slot, and JSON that does not parse. None of them is worth a
    log line each in production — the drop counts already say how many — but
    each is worth being certain about here, because every one of them would
    otherwise reach a student as a broken question.
    """
    spec = by_slot.get(item.slot)
    if spec is None:
        return None
    if item.type_key != spec.type_key:
        logger.info("quiz_v2: slot %s came back as %s, wanted %s",
                    item.slot, item.type_key, spec.type_key)
        return None
    try:
        payload = json.loads(item.payload_json)
        key = json.loads(item.key_json)
    except (TypeError, ValueError):
        logger.info("quiz_v2: slot %s did not return JSON", item.slot)
        return None
    if not isinstance(payload, dict) or not isinstance(key, dict):
        return None

    # OVERWRITTEN, not defaulted. The concept and the source are the
    # server's facts, and a model that wrote its own would be deciding two
    # things it is not allowed to decide:
    #   • the concept routes the EVIDENCE (§8.2). A model that named a
    #     different one would move mastery on a concept the student was
    #     never asked about.
    #   • the source is what was ACTUALLY used (§6.2 step 4). A model that
    #     claimed `material` on a general item would put a citation under a
    #     question written from nothing — the one lie this pipeline exists
    #     to prevent, and `setdefault` would have let it stand.
    source = sources.get(spec.concept_node_id)
    payload["concept"] = {"id": spec.concept_node_id,
                          "name": spec.concept_name}
    payload["source"] = (source.citation() if source
                         else {"kind": grounding.GENERAL})
    payload["explanation"] = item.explanation
    return checking.Candidate(
        slot=spec.position,
        type_key=spec.type_key,
        payload=payload,
        key=key,
        concept_node_id=spec.concept_node_id,
        signals=_signals(spec, source, item),
    )


def _signals(spec, source, item):
    """What §16.3 measures about this item, as far as it can be known now.

    The relevance is the grounding's, not the model's opinion of its own
    work: a writer asked to score its item scores it highly.
    """
    from services.quiz_v2.usefulness import Signals

    return Signals(
        relevance=source.relevance if source else 0.0,
        grounding=source.kind if source else grounding.GENERAL,
        bloom=item.bloom,
    )


def function_mode() -> bool:
    """Whether the E2E seam is answering. Used by callers that log which
    model wrote an item, so a journey's fixtures are not recorded as a real
    model's output."""
    return model_mode() == "function"


__all__ = ["function_mode", "write_items"]
