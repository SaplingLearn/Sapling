"""Where a `label` item's diagram comes from (spec §4.16, steps 1–4).

A `label` item IS its diagram, so the diagram has to exist before the item
can be written. This module is the stage that resolves one, in the order
§4.16 sets out:

1. **A curated template**, matched on the concept name. Drawn by a person,
   correct, and free. The writer only fills the labels — and the template's
   own geometry is written back over whatever the writer said, so a model
   cannot move a curated slot.
2. **Drawn by the model**, as a typed spec, when no template fits. The agent
   returns the shapes, the slots AND their answers, so a generated item
   needs no writer at all.
3. **Verified before serving**: relevance and a blind solve (`diagrams.py`),
   one regeneration, then give up.
4. **Give up by SUBSTITUTING the type** — never by drawing something we
   could not check. A diagram is the one thing in a quiz a student cannot
   argue with: a wrong sentence invites a second look, a wrong drawing just
   looks authoritative.

The split: `diagram_templates` matches, `agents/quiz_v2_diagram` draws,
`diagrams` judges, and this module is the one that decides which of the
three a slot gets and what happens when none of them works. Model calls are
injected (`draw_one`, `solve_blind`), so the whole flow is testable without
a model and the E2E lane runs it on function-mode handlers.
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

#: What `drawn_by` says. The student is always told which diagrams came
#: from their course and which came from us.
LIBRARY = "library"
AI = "ai"

TYPE_KEY = "label"


@dataclass(frozen=True)
class Drawn:
    """One resolved label slot.

    Either a curated template the writer will fill, or a complete generated
    item (`payload`/`key`), or neither — in which case the slot's type is
    substituted and `reason` says which check refused it.
    """

    position: int
    template: object | None = None
    payload: dict | None = None
    key: dict | None = None
    #: Which §4.16 check refused the diagram. An enum from `diagrams.py`,
    #: never a sentence: it rides `generation_meta` and the §13 drop counts,
    #: where invariant 14 forbids student text.
    reason: str | None = None

    @property
    def substituted(self) -> bool:
        return self.template is None and self.payload is None

    @property
    def generated(self) -> bool:
        return self.payload is not None


def template_brief(template) -> str:
    """What the writer is told about a curated diagram (§4.16 step 1).

    It names the slots IN ORDER and asks for one chip per slot in that same
    order, because a label whose chips and slots disagree is an item whose
    key is wrong in a way no validator can see — both halves parse, they
    just mean different things.

    The parts are the slots' SUBJECTS, not the chips themselves: "the part
    that filters the blood" is what the slot is for, and the writer names it
    in the course's own words.
    """
    slots = ", ".join(
        f"{slot_id} ({part})" if part else slot_id
        for slot_id, part in zip(
            [s[0] for s in template.slots],
            list(template.parts) + [""] * len(template.slots),
            strict=False,
        )
    )
    return (
        f"this diagram is a curated template, id `{template.id}` "
        f"({template.name}). Its slots, in order: {slots}. "
        f"Set diagram to {{\"kind\": \"template\", \"id\": \"{template.id}\"}} "
        "and give exactly one chip per slot, in that slot order, so chips[0] "
        "belongs in the first slot. Name each part in the course's own words. "
        "Do not invent slots, move them, or change their ids."
    )


def apply_template(payload: dict, key: dict, template) -> tuple[dict, dict]:
    """Put the template's own geometry back (§4.16 step 1).

    The writer fills labels; it does not place them. Whatever it said about
    `slots`, `diagram` or `drawn_by` is replaced here with the curated
    values, so a model that moved a slot — or claimed its template diagram
    was AI-drawn — changes nothing a student sees.

    The key is rebuilt from chip ORDER rather than trusted: the brief asked
    for one chip per slot in slot order, and deriving it means a writer that
    got the key wrong while getting the chips right still produces a correct
    item.
    """
    payload = dict(payload)
    payload["diagram"] = {"kind": "template", "id": template.id}
    payload["slots"] = [
        {"id": slot_id, "x": x, "y": y} for slot_id, x, y in template.slots
    ]
    payload["drawn_by"] = LIBRARY
    chips = [str(c) for c in (payload.get("chips") or [])][:template.slot_count]
    payload["chips"] = chips
    key = dict(key)
    key["slots"] = {
        slot_id: index
        for index, (slot_id, _x, _y) in enumerate(template.slots)
        if index < len(chips)
    }
    return payload, key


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
    """
    wanted = [s for s in specs if s.type_key == TYPE_KEY]
    if not wanted:
        return {}
    gate = asyncio.Semaphore(MAX_CONCURRENT)

    async def one(spec):
        async with gate:
            return await resolve(
                spec, sources, draw_one=draw_one, solve_blind=solve_blind,
                material_for=material_for,
            )

    done = await asyncio.gather(*(one(s) for s in wanted),
                                return_exceptions=True)
    out = {}
    for spec, result in zip(wanted, done, strict=True):
        if isinstance(result, BaseException):
            # A drawing that raised is a drawing we cannot check, which is
            # the case this whole module exists to refuse.
            logger.warning("quiz_v2: drawing slot %s failed", spec.position,
                           exc_info=result)
            result = Drawn(spec.position, reason=diagrams.SCHEMA)
        out[spec.position] = result
    return out


async def resolve(spec, sources, *, draw_one, solve_blind, material_for=None):
    """One label slot (§4.16 steps 1–4)."""
    template = diagram_templates.match(spec.concept_name)
    if template is not None:
        return Drawn(spec.position, template=template)

    material = ""
    if material_for is not None:
        material = material_for(spec, sources) or ""

    retry_reason = None
    for attempt in range(1, diagrams_max_attempts() + 1):
        drawn = await draw_one(spec, material=material,
                               retry_reason=retry_reason)
        if drawn is None:
            verdict = diagrams.Verdict(False, diagrams.SCHEMA,
                                       "no diagram came back")
        else:
            drawn_spec, key, chips = drawn
            verdict = await _verify(
                drawn_spec, key, chips, spec,
                material=material, solve_blind=solve_blind,
            )
            if verdict.ok:
                return Drawn(
                    spec.position,
                    payload=generated_payload(spec, drawn_spec, chips),
                    key={"slots": dict(key.get("slots") or {})},
                )
        if not diagrams.should_retry(verdict, attempt, diagrams_max_attempts()):
            break
        retry_reason = verdict.retry_hint

    return Drawn(spec.position, reason=verdict.reason)


def diagrams_max_attempts() -> int:
    from agents.quiz_v2_diagram import MAX_ATTEMPTS

    return MAX_ATTEMPTS


async def _verify(drawn_spec, key, chips, spec, *, material, solve_blind):
    """§4.16 step 3 on a diagram that already parsed.

    The blind solve is given the shapes and the chips and NOTHING else —
    not the key, not the material, not the concept's part list. That is the
    whole point: a solver with only what the student sees must be able to
    place every chip, or the student cannot either and the item is
    unanswerable rather than hard.
    """
    labels = [str(c) for c in chips]
    slot_key = {str(k): int(v) for k, v in (key.get("slots") or {}).items()}
    solved = await solve_blind(drawn_spec, labels)
    return diagrams.check(
        labels,
        material=material,
        concept=spec.concept_name,
        blind_solved=solved,
        key=slot_key,
    )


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
    "LIBRARY",
    "MAX_CONCURRENT",
    "TYPE_KEY",
    "Drawn",
    "apply_template",
    "generated_payload",
    "resolve",
    "resolve_all",
    "substituted_spec",
    "template_brief",
]
