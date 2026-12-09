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
from collections.abc import Mapping, Sequence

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
    templates: dict[int, object] | None = None,
    avoid: Mapping[str, Sequence[str]] | None = None,
) -> list[checking.Candidate]:
    """Every slot, written. Order is the planner's, not the model's.

    Results are re-sorted by slot after the batches come back: they finish
    out of order, and the served order is a decision the planner made (it
    interleaved the types and put the warm-ups first).

    `avoid` is §6.5 step 4 said in advance: by concept node id, the stems
    this student was already asked. The check drops a repeat either way;
    a writer that was never shown the list can only find out by being
    dropped, and its one top-up is then spent writing the same question.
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
                groups=groups, templates=templates, avoid=avoid)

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
    templates: dict[int, object] | None = None,
    avoid: Mapping[str, Sequence[str]] | None = None,
) -> list[checking.Candidate]:
    briefs = [_brief(spec, sources, groups, templates, avoid) for spec in batch]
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
        for item, slot in _lined_up(result.output.items, batch)
        if (candidate := _candidate(item, by_slot, sources, templates,
                                    slot=slot)) is not None
    ]


def _lined_up(items: list, batch: list) -> list[tuple]:
    """The written items, each paired with the slot it was written for.

    A model does not always hand a slot number back as given. Asked for
    slots 1 to 4, the real writer answered 0 to 3: every item then sat
    under its neighbour's slot, failed the type check, and the whole batch
    was dropped without a word. That was the first batch of every session.

    Three readings of the numbers are tried: as given, as a 0-based index
    into the batch, and as one less than given. The one under which the
    most items are the type their slot asked for is taken; a tie goes to
    "as given". The type is what tells them apart, so a batch of one type
    throughout is only ever moved when a reading fits MORE of it.
    """
    positions = [spec.position for spec in batch]
    type_at = {spec.position: spec.type_key for spec in batch}
    readings = (
        lambda slot: slot,
        lambda slot: positions[slot] if 0 <= slot < len(positions) else None,
        lambda slot: slot + 1,
    )

    def fitting(read) -> int:
        seen: set[int] = set()
        for item in items:
            position = read(item.slot)
            if position not in seen and type_at.get(position) == _type_of(item):
                seen.add(position)
        return len(seen)

    best = max(readings, key=fitting)  # the first of equals: "as given"
    if best is not readings[0]:
        logger.info("quiz_v2: a batch came back with its slots renumbered; realigned")
    return [(item, best(item.slot)) for item in items]


def _type_of(item) -> str:
    """The type an item says it is, with a variant id read as its type.

    A writer told "type: mc, variant mc.multi" answers `mc.multi` as often
    as `mc`. Found with the real writer the first time a variant was asked
    for on purpose: both `mc` slots and both `sequence` slots came back
    named for their variant, failed the type check and were dropped. The
    variant is not a type (spec §4), so it is read as the type it is a form
    of; anything else is still a mismatch.
    """
    named = str(item.type_key)
    base = named.split(".", 1)[0]
    return base if named in catalog.VARIANTS.get(base, ()) else named


def _brief(spec, sources: dict, groups: dict | None = None,
           templates: dict | None = None,
           avoid: Mapping[str, Sequence[str]] | None = None) -> str:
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
        variant=getattr(spec, "variant", None),
        section=(spec.sections or (None,))[0],
        source_mode=source.kind if source else grounding.GENERAL,
        passages=grounding.passages_for(source) if source else [],
        avoid=[stem for stem in (avoid or {}).get(spec.concept_node_id, ()) if stem],
        group_stem=(groups or {}).get(spec.position),
        diagram=_diagram_brief(spec, templates),
        twin_of=getattr(spec, "twin_of", None),
    )


def _diagram_brief(spec, templates: dict | None) -> str | None:
    """Spec §4.16 step 1: which curated diagram this slot is labelling.

    Only a TEMPLATE slot reaches the writer at all — a generated diagram is
    resolved before writing and its item never enters a batch, because the
    drawing agent already named every part.
    """
    from services.quiz_v2 import drawing

    template = (templates or {}).get(spec.position)
    return drawing.template_brief(template) if template is not None else None


def _candidate(item, by_slot: dict, sources: dict,
               templates: dict | None = None, *,
               slot: int | None = None) -> checking.Candidate | None:
    """One written item as a checking candidate, or None if it is unusable.

    Three ways an item is dropped before it is even checked, and each is a
    thing a model does: a slot that was not asked for, a type that does not
    match the slot, and JSON that does not parse. None of them is worth a
    log line each in production — the drop counts already say how many — but
    each is worth being certain about here, because every one of them would
    otherwise reach a student as a broken question.
    """
    # `slot` is the item's number as `_lined_up` read it; without one the
    # item's own number is taken as given.
    spec = by_slot.get(item.slot if slot is None else slot)
    if spec is None:
        return None
    if _type_of(item) != spec.type_key:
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
    # Spec §4: the variant the planner asked for is the server's fact too.
    # The writer was told to write a ranking; whether it remembered the
    # flag decides only which caption the student reads above it.
    payload.update(catalog.VARIANT_FLAGS.get(getattr(spec, "variant", None) or "", {}))
    # A slip with one reading (an option's text where its index belongs) is
    # put right here rather than costing the student the question.
    repaired = types.repair(spec.type_key, payload, key)
    if repaired != (payload, key):
        # Logged like a clip is (CLAUDE.md, bounds are local): a repair that
        # starts happening on every item is a brief that needs rewording.
        logger.info("quiz_v2: slot %s (%s) was repaired before the check",
                    spec.position, spec.type_key)
    payload, key = repaired

    # Spec §4.16 step 1, same rule as the concept and the source above: the
    # template's geometry is the server's fact. A writer that moved a slot,
    # renamed one, or claimed a curated diagram was AI-drawn changes nothing
    # a student sees — and the key is rebuilt from chip order, so a writer
    # that filled the labels correctly produces a correct item even when its
    # own key was wrong.
    template = (templates or {}).get(spec.position)
    if template is not None:
        from services.quiz_v2 import drawing

        payload, key = drawing.apply_template(payload, key, template)

    return checking.Candidate(
        slot=spec.position,
        type_key=spec.type_key,
        payload=payload,
        key=key,
        concept_node_id=spec.concept_node_id,
        signals=_signals(spec, source, item),
        hints=tuple(str(h).strip()
                    for h in (getattr(item, "hints", None) or [])
                    if str(h).strip()),
    )


def _signals(spec, source, item):
    """What §16.3 measures about this item, as far as it can be known now.

    The relevance is the grounding's, not the model's opinion of its own
    work: a writer asked to score its item scores it highly.

    The three CONCEPT signals come off the slot. They were missing here,
    so every item was scored with `mastery=0.5, stale=False,
    has_misconception=False` whatever the student's learner state said —
    and §16.3's `need` is 15% of the score. The visible effects were
    both wrong in the same direction: a question on a concept the student
    has never touched (shown 0%) was scored as if they were halfway
    through it and dropped below the 0.45 floor, and §16.5's "Why this
    question?" could never say "This one is still shaky", "It's been a
    while" or "You've missed this before", because all three read these
    fields.
    """
    from services.quiz_v2.usefulness import Signals

    return Signals(
        # Measured only where there were passages to measure it against.
        relevance=(source.relevance
                   if source is not None and source.kind == grounding.MATERIAL
                   else None),
        grounding=source.kind if source else grounding.GENERAL,
        bloom=item.bloom,
        mastery=getattr(spec, "mastery", 0.5),
        stale=getattr(spec, "stale", False),
        targets_misconception=getattr(spec, "has_misconception", False),
    )


def function_mode() -> bool:
    """Whether the E2E seam is answering. Used by callers that log which
    model wrote an item, so a journey's fixtures are not recorded as a real
    model's output."""
    return model_mode() == "function"


__all__ = ["function_mode", "write_items"]
