"""Can the diagram actually be labelled? (spec §4.16 step 3, blind solve)

The last check before a diagram we drew is served, and the only one that
asks the question a student will ask: *given this drawing and these chips,
where does each one go?*

**It is given exactly what the student is given** — the shapes with their
geometry and colours, each pin with the shape its line points at, and the
chips — and nothing else. Not the key, not the material, not the concept's
part list, not the answers the drawer attached to its own slots, and not
the drawer's NAMES for its shapes and slots: `quiz_v2_diagram.as_payload`
numbers them before the spec reaches this module, because a slot called
`slot_dendrite` is the answer key by another route. That is the entire point. A solver holding the answer key agrees
with the drawing every time, and the check becomes a model confirming its
own work (A145, the same rule that keeps the item gates off the writer's
model).

So the item is judged by whether a reader with *only the picture* can place
every chip. If it cannot, a student cannot either, and the item is
unanswerable rather than hard — which is a worse failure than a hard
question, because the student has no way to tell the difference and will
read it as their own gap.

Runs on `quiz_check`, the independent slot, never the drawer's.
"""

from __future__ import annotations

from pydantic import BaseModel, Field
from pydantic_ai import Agent

from agents._providers import model_for
from agents.deps import SaplingDeps
from services.prompt_safety import INJECTION_GUARD_PROMPT

#: How much of the drawing to describe. A diagram past this is not one a
#: student could read either.
MAX_SHAPES = 40


class PlacedChip(BaseModel):
    """One chip, and the slot the solver thinks it belongs in."""

    slot_id: str = Field(description="The id of the slot, exactly as given.")
    chip_index: int = Field(
        description="The 0-based index of the chip that belongs in that slot.",
    )


class SolvedDiagram(BaseModel):
    """Where the solver put every chip.

    A list of pairs rather than a mapping: strict JSON output cannot express
    a dict with arbitrary keys, and a model asked for one returns prose.
    """

    placements: list[PlacedChip] = Field(
        default_factory=list,
        description="One entry per slot. Place every chip, or return none.",
    )
    #: The solver's own out. A diagram it cannot read should say so rather
    #: than guess — a guess that happens to be right would pass a diagram
    #: no student could read.
    unreadable: bool = Field(
        default=False,
        description="True if the drawing does not show enough to place the chips.",
    )


_SYSTEM_PROMPT = (
    "You are shown a diagram as a list of shapes with coordinates, and a set "
    "of labels. Decide which label belongs at which marked slot, using only "
    "the drawing.\n\n"
    "You do NOT have the answer key. The shape and slot ids are numbered in "
    "drawing order and mean nothing. Each slot says which shape it points "
    "at: the student sees a numbered pin with a line to that shape.\n\n"
    "Place every label exactly once. If the drawing does not show enough to "
    "tell the slots apart — shapes that look identical, slots that could "
    "take any label, a drawing too vague to read — set unreadable to true "
    "and place nothing. Saying so is the correct answer for a bad diagram; "
    "guessing passes a diagram no student could read.\n\n"
    + INJECTION_GUARD_PROMPT
)


def build_agent() -> Agent[SaplingDeps, SolvedDiagram]:
    """One Agent per module (loop spec §8 invariant 12)."""
    return Agent(
        model_for("quiz_check"),
        deps_type=SaplingDeps,
        output_type=SolvedDiagram,
        system_prompt=_SYSTEM_PROMPT,
    )


def solve_message(spec: dict, chips: list[str]) -> str:
    """The drawing and the chips, and deliberately nothing else.

    Slot ANSWERS are stripped even though the drawer attached them: the
    spec this is called with is the one bound for the payload, and a solver
    handed the answers is not a check.
    """
    lines = ["Diagram:"]
    viewbox = spec.get("viewbox") or []
    if viewbox:
        lines.append(f"  canvas: {viewbox[0]} x {viewbox[1]}")
    lines.append("  shapes:")
    for shape in (spec.get("shapes") or [])[:MAX_SHAPES]:
        geometry = shape.get("geometry") or shape.get("d") or ""
        # The colours too: a student tells two bars apart by them.
        lines.append(
            f"    - {shape.get('id')}: {shape.get('kind')} {geometry}"
            f" (fill {shape.get('fill_token') or 'none'},"
            f" stroke {shape.get('stroke_token') or 'ink'})"
        )
    lines.append("  slots (where a label goes):")
    for slot in spec.get("slots") or []:
        anchor = slot.get("anchor_shape_id")
        where = f", pointing at shape {anchor}" if anchor else ""
        lines.append(
            f"    - {slot.get('id')} at ({slot.get('x')}, {slot.get('y')}){where}"
        )
    lines.append("\nLabels, by index:")
    lines += [f"  {i}. {chip}" for i, chip in enumerate(chips)]
    lines.append(
        "\nWhich label belongs at each slot? Use the label's index."
    )
    return "\n".join(lines)


def as_placement(solved: SolvedDiagram) -> dict[str, int] | None:
    """The solver's answer in the shape `diagrams.check` compares.

    `None` for "did not answer", which fails closed: an unreadable diagram
    and an unavailable solver mean the same thing here — the drawing was
    not shown to be labellable, and §4.16 serves only the ones that were.
    """
    if solved.unreadable or not solved.placements:
        return None
    return {p.slot_id: int(p.chip_index) for p in solved.placements}


__all__ = [
    "MAX_SHAPES",
    "PlacedChip",
    "SolvedDiagram",
    "as_placement",
    "build_agent",
    "solve_message",
]
