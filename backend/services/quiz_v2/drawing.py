"""Where a `label` item's diagram comes from (spec §4.16, steps 1–4).

A `label` item IS its diagram, so the diagram has to exist before the item
can be written. This module is the stage that resolves one, in the order
§4.16 sets out:

1. **What is known about it.** A curated template, matched on the concept
   name, lists the parts a diagram of this concept labels. It is guidance
   for the drawer and grounding for the check, and nothing else: a template
   holds no artwork, so it is never what a student is shown.
2. **Drawn by the model**, as a typed spec. The agent returns the shapes,
   the slots AND their answers, so a `label` item needs no writer at all.
3. **Verified before serving**: schema and geometry, relevance and a blind
   solve (`diagrams.py`), one regeneration, then give up.
4. **Give up by SUBSTITUTING the type** — never by drawing something we
   could not check, and never by serving a diagram with nothing drawn. A
   diagram is the one thing in a quiz a student cannot argue with: a wrong
   sentence invites a second look, a wrong drawing just looks authoritative.

One diagram per concept per session. A second drawing of one structure
names the same parts, so it is the same question; the later slots take
another type the student chose (step 4's exit) without paying for a draw.

The split: `diagram_templates` knows the parts, `agents/quiz_v2_diagram`
draws, `diagrams` judges, and this module decides what a slot gets and what
happens when drawing does not work. Model calls are injected (`draw_one`,
`solve_blind`), so the whole flow is testable without a model and the E2E
lane runs it on function-mode handlers.
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass

from services.quiz_v2 import diagram_templates, diagrams
from services.quiz_v2.fit import preview_note, substitute_for

logger = logging.getLogger("routes.quiz_v2")

#: Spec §4.16 step 2: diagrams drawn at once. Each is a model call with a
#: blind solve behind it, and a session plans at most one or two label
#: slots — this is a guard against a pathological plan, not a throughput
#: dial.
MAX_CONCURRENT = 2

#: What `drawn_by` says: the student is always told a diagram is ours.
AI = "ai"

TYPE_KEY = "label"


@dataclass(frozen=True)
class Drawn:
    """One resolved label slot.

    Either a complete drawn item (`payload`/`key`), or nothing — in which
    case the slot's type is substituted and `reason` says why.
    """

    position: int
    payload: dict | None = None
    key: dict | None = None
    #: Which §4.16 check refused the diagram. An enum from `diagrams.py`,
    #: never a sentence: it rides `generation_meta` and the §13 drop counts,
    #: where invariant 14 forbids student text.
    reason: str | None = None

    @property
    def substituted(self) -> bool:
        return self.payload is None

    @property
    def generated(self) -> bool:
        return self.payload is not None


def known_parts(concept_name: str) -> list[str]:
    """What a curated template says a diagram of this concept labels.

    Empty for a concept no template names: the drawer then has the material
    and the concept alone, which is how every diagram was drawn before the
    templates fed this stage.
    """
    template = diagram_templates.match(concept_name)
    return list(template.parts) if template is not None else []


def generated_payload(spec, drawn_spec: dict, chips: list[str]) -> dict:
    """The payload for a diagram we drew.

    The prompt is formulaic on purpose. For a generated diagram the MODEL
    named the parts, so there is nothing a written stem would add beyond
    "label this", and a writer asked to phrase it would be a second model
    call to say the same sentence.
    """
    return {
        "prompt": f"Label the parts of {spec.concept_name}.",
        "diagram": {"kind": "generated", "spec": drawn_spec},
        "slots": [
            {"id": s["id"], "x": s["x"], "y": s["y"]}
            for s in drawn_spec.get("slots", [])
        ],
        "chips": list(chips),
        "drawn_by": AI,
    }


async def resolve_all(specs, sources, *, draw_one, solve_blind,
                      material_for=None):
    """Every `label` slot in the plan, resolved. Returns {position: Drawn}.

    A slot that resolves to nothing comes back SUBSTITUTED rather than
    missing, because a session that silently serves eleven items when the
    student asked for twelve has no way to say why.

    The FIRST slot of each concept is the one that is drawn. The planner
    will happily plan three `label` slots on one concept, and three
    drawings of one structure are one question asked three times.
    """
    wanted = [s for s in specs if s.type_key == TYPE_KEY]
    if not wanted:
        return {}
    first: dict = {}
    for spec in sorted(wanted, key=lambda s: s.position):
        first.setdefault(spec.concept_node_id, spec)
    to_draw = list(first.values())
    gate = asyncio.Semaphore(MAX_CONCURRENT)

    async def one(spec):
        async with gate:
            return await resolve(
                spec, sources, draw_one=draw_one, solve_blind=solve_blind,
                material_for=material_for,
            )

    done = await asyncio.gather(*(one(s) for s in to_draw),
                                return_exceptions=True)
    out = {}
    for spec, result in zip(to_draw, done, strict=True):
        if isinstance(result, BaseException):
            # A drawing that raised is a drawing we cannot check, which is
            # the case this whole module exists to refuse.
            logger.warning("quiz_v2: drawing slot %s failed", spec.position,
                           exc_info=result)
            result = Drawn(spec.position, reason=diagrams.SCHEMA)
        out[spec.position] = result
    for spec in wanted:
        out.setdefault(spec.position,
                       Drawn(spec.position, reason=diagrams.ONE_PER_CONCEPT))
    return out


async def resolve(spec, sources, *, draw_one, solve_blind, material_for=None):
    """One label slot (§4.16 steps 1–4): drawn, verified, or refused."""
    parts = known_parts(spec.concept_name)
    material = ""
    if material_for is not None:
        material = material_for(spec, sources) or ""

    retry_reason = None
    verdict = diagrams.Verdict(False, diagrams.SCHEMA, "no diagram came back")
    for attempt in range(1, diagrams_max_attempts() + 1):
        drawn = await draw_one(spec, material=material, parts=parts,
                               retry_reason=retry_reason)
        if drawn is None:
            verdict = diagrams.Verdict(False, diagrams.SCHEMA,
                                       "no diagram came back")
        else:
            drawn_spec, key, chips = drawn
            payload = generated_payload(spec, drawn_spec, chips)
            slot_key = {"slots": dict(key.get("slots") or {})}
            verdict = await _verify(
                payload, slot_key, spec,
                material=material, parts=parts, solve_blind=solve_blind,
            )
            if verdict.ok:
                return Drawn(spec.position, payload=payload, key=slot_key)
        if not diagrams.should_retry(verdict, attempt, diagrams_max_attempts()):
            break
        retry_reason = verdict.retry_hint

    logger.info("quiz_v2: no diagram for slot %s (%s)", spec.position,
                verdict.reason)
    return Drawn(spec.position, reason=verdict.reason)


def diagrams_max_attempts() -> int:
    from agents.quiz_v2_diagram import MAX_ATTEMPTS

    return MAX_ATTEMPTS


async def _verify(payload, key, spec, *, material, parts, solve_blind):
    """§4.16 steps 1–3 on one drawn item.

    Schema and geometry first: they cost nothing, and a drawing the
    renderer cannot draw (or one whose pins would overlap) is not worth a
    blind solve.

    The blind solve is given the shapes and the chips and NOTHING else —
    not the key, not the material, not the concept's part list. That is the
    whole point: a solver with only what the student sees must be able to
    place every chip, or the student cannot either and the item is
    unanswerable rather than hard.
    """
    shape = diagrams.shape_verdict(_as_item(payload, spec), key)
    if not shape.ok:
        return shape
    labels = [str(c) for c in payload["chips"]]
    slot_key = {str(k): int(v) for k, v in key["slots"].items()}
    solved = await solve_blind(payload["diagram"]["spec"], labels)
    return diagrams.check(
        labels,
        material=material,
        concept=spec.concept_name,
        parts=parts,
        blind_solved=solved,
        key=slot_key,
    )


def _as_item(payload: dict, spec) -> dict:
    """The drawn payload with the fields every stored item carries.

    The session writes the real concept and source over these before the
    item is stored (`sessions._finish_payload`); they are here so the
    type's validator can be asked about the DRAWING now.
    """
    return {
        **payload,
        "concept": {"id": spec.concept_node_id, "name": spec.concept_name},
        "source": {"kind": "general"},
    }


def substituted_spec(spec, *, selected, material):
    """Spec §4.16 step 4 + §16.4: the slot's replacement type, or None.

    Done here rather than in `resolve` because only the caller knows what
    the student SELECTED, and §16.4 is clear that a substitution may only
    reach for a type they chose — quietly adding one they turned off makes
    the type picker meaningless.

    Returns (replacement PlannedItem or None, the preview's line). None
    means nothing they chose can be built for this concept either, and the
    slot is dropped rather than filled with something they refused.
    """
    from dataclasses import replace as _replace

    from services.quiz_v2.fit import Material

    # An absent material means "nothing known about this concept", which is
    # the honest default: the fit rules then offer only types that need no
    # material, rather than crashing on a concept the planner never profiled.
    replacement, _why = substitute_for(
        TYPE_KEY, list(selected), material if material is not None else Material())
    note = preview_note(TYPE_KEY, replacement, _why)
    if replacement is None:
        return None, note
    return _replace(
        spec,
        type_key=replacement,
        substituted_from=TYPE_KEY,
        substitution_reason=note,
    ), note


__all__ = [
    "AI",
    "MAX_CONCURRENT",
    "TYPE_KEY",
    "Drawn",
    "generated_payload",
    "known_parts",
    "resolve",
    "resolve_all",
    "substituted_spec",
]
