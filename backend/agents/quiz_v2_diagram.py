"""Drawing a diagram to label (spec §4.16 step 2).

Only when no curated template fits and the concept has visual structure. The
template is always preferred: it was drawn by a person, it is correct, and
it costs nothing.

**The model returns a typed spec, never SVG.** A list of shapes with numeric
geometry and design-token colour names, which our own React renderer turns
into SVG elements — so nothing the model writes can execute, nothing reaches
`dangerouslySetInnerHTML`, and no colour can be a `url()`. The path grammar
is restricted to M/L/Q/C/Z with numbers: enough to draw an outline, not
enough to carry a payload.

That restriction is the whole security argument for this type, so it lives
in the Pydantic models (`services/quiz_v2/types/label.py`) rather than in
the prompt. A model that ignores the instruction fails validation; a model
that is *told* not to emit SVG and does anyway would otherwise be trusted.

**It draws; it does not decide what to teach.** The concept, its parts and
the material come from the planner and the grounding. The model's job is a
shape list and where the labels go.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field
from pydantic_ai import Agent

from agents._providers import model_for
from agents.deps import SaplingDeps
from services.prompt_safety import INJECTION_GUARD_PROMPT
from services.quiz_v2.types.label import (
    COLOR_TOKENS,
    MAX_SLOTS,
    MIN_SLOT_DISTANCE_PX,
    MIN_SLOTS,
    SHAPE_KINDS,
)

#: Spec §4.16 step 3: one regeneration, then the item is dropped and the type
#: substituted. A third attempt on a model that has drawn two bad diagrams is
#: paying twice for the same answer.
MAX_ATTEMPTS = 2

ShapeKind = Literal["rect", "ellipse", "polygon", "path", "line", "arrow"]


class DrawnShape(BaseModel):
    id: str = Field(description="A short name for this shape, unique in the diagram.")
    kind: ShapeKind = Field(description="What to draw.")
    geometry: list[float] = Field(
        default_factory=list,
        description=(
            "Numbers only, in viewbox units. rect: [x, y, w, h]. "
            "ellipse: [cx, cy, rx, ry]. line and arrow: [x1, y1, x2, y2]. "
            "polygon: [x1, y1, x2, y2, …]. Leave empty for a path."
        ),
    )
    d: str | None = Field(
        default=None,
        description=(
            "For a path only: the command list, using M L Q C Z and numbers. "
            "No arcs, no lowercase, no exponents."
        ),
    )
    fill_token: str = Field(
        default="none",
        description=f"A palette name, one of: {', '.join(COLOR_TOKENS)}.",
    )
    stroke_token: str = Field(
        default="ink",
        description=f"A palette name, one of: {', '.join(COLOR_TOKENS)}.",
    )


class DrawnSlot(BaseModel):
    id: str = Field(description="A short name for this label position.")
    x: float = Field(description="Where the label sits, in viewbox units.")
    y: float = Field(description="Where the label sits, in viewbox units.")
    anchor_shape_id: str = Field(
        description="The id of the shape this label names."
    )
    answer: str = Field(
        description="What this slot's label says — the part being named."
    )


class DrawnDiagram(BaseModel):
    viewbox: list[float] = Field(
        description="[width, height] of the drawing area, both positive.",
        min_length=2, max_length=2,
    )
    shapes: list[DrawnShape] = Field(
        description="What the diagram is made of, drawn back to front.",
        min_length=1,
    )
    slots: list[DrawnSlot] = Field(
        description=(
            f"Between {MIN_SLOTS} and {MAX_SLOTS} label positions, each on or "
            "beside the shape it names."
        ),
        min_length=MIN_SLOTS,
    )


_SYSTEM_PROMPT = (
    "You draw a simple labelled diagram for a student to label.\n\n"
    "You return a SPEC — a list of shapes with numeric coordinates — and our "
    "renderer draws it. You never write SVG, HTML, CSS or any markup, and you "
    "cannot: anything but the fields below is refused.\n\n"
    "Rules:\n"
    f"- Shapes are one of: {', '.join(SHAPE_KINDS)}. Geometry is numbers only, "
    "in viewbox units, with the origin at the top left.\n"
    f"- Colours are palette names, one of: {', '.join(COLOR_TOKENS)}. Never a "
    "hex code, never a CSS colour.\n"
    "- A path's command list uses only M, L, Q, C, Z and numbers.\n"
    f"- Between {MIN_SLOTS} and {MAX_SLOTS} slots. Each one sits ON or BESIDE "
    "the shape it names, inside the viewbox, and at least "
    f"{MIN_SLOT_DISTANCE_PX} units from every other slot — two labels a "
    "student cannot tell apart make the question a coin toss.\n"
    "- Each slot's `answer` is the name of the part it points at, as the "
    "course calls it. Name parts the material actually discusses; a part that "
    "is correct but was never taught is not a fair thing to ask.\n"
    "- Draw the structure, not a picture. A simple, clear, schematic diagram "
    "with well-separated parts is worth more than a detailed one.\n"
    "- Keep it to what you are sure of. A diagram that invents a part is "
    "worse than a simpler diagram that does not."
)


def build_agent() -> Agent[SaplingDeps, DrawnDiagram]:
    """One Agent per module (loop spec §8 invariant 12)."""
    return Agent(
        model_for("quiz_v2_diagram"),
        output_type=DrawnDiagram,
        deps_type=SaplingDeps,
        system_prompt=_SYSTEM_PROMPT + "\n" + INJECTION_GUARD_PROMPT,
        name="quiz_v2_diagram",
    )


def draw_message(
    concept: str,
    *,
    parts: list[str] | None = None,
    passages: list[tuple[str, str]] | None = None,
    retry_reason: str | None = None,
) -> str:
    """What to draw, and — on the second attempt — what was wrong with the
    first.

    Telling it the reason is the point of allowing a retry at all: a model
    asked again with the same prompt tends to return the same diagram.
    """
    lines = [f"Draw a labelled diagram of: {concept}"]
    if parts:
        lines.append("Parts worth labelling: " + ", ".join(parts))
    if passages:
        lines.append("\nThe course material:")
        lines += [f"  [{chunk_id}] {text}" for chunk_id, text in passages]
    else:
        lines.append(
            "\nNo course material was found for this concept. Draw only what "
            "is standard for the subject, and name nothing unusual."
        )
    if retry_reason:
        lines.append(
            f"\nYour previous diagram was rejected: {retry_reason}\n"
            "Fix exactly that and keep the rest."
        )
    return "\n".join(lines)


def as_payload(drawn: DrawnDiagram) -> tuple[dict, dict, list[str]]:
    """The spec, the key and the chips, in the shapes `label` stores.

    The chips are the slot answers in SLOT order, which is the order the
    model drew them — deliberately not shuffled here. Shuffling is the
    serving layer's job, and doing it at two levels is how a key and its
    chips end up disagreeing.
    """
    spec = {
        "viewbox": list(drawn.viewbox),
        "shapes": [
            {
                "id": s.id,
                "kind": s.kind,
                "geometry": list(s.geometry),
                "d": s.d,
                "fill_token": s.fill_token,
                "stroke_token": s.stroke_token,
            }
            for s in drawn.shapes
        ],
        "slots": [
            {"id": s.id, "x": s.x, "y": s.y, "anchor_shape_id": s.anchor_shape_id}
            for s in drawn.slots
        ],
    }
    chips = [s.answer for s in drawn.slots]
    key = {"slots": {s.id: i for i, s in enumerate(drawn.slots)}}
    return spec, key, chips


__all__ = [
    "MAX_ATTEMPTS",
    "DrawnDiagram",
    "DrawnShape",
    "DrawnSlot",
    "as_payload",
    "build_agent",
    "draw_message",
]
