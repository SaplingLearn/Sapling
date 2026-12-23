"""Drawing a diagram to label (spec §4.16 step 2).

Every `label` diagram is drawn here. A curated template
(`services/quiz_v2/diagram_templates.py`) holds no artwork; where one names
the concept, the parts it lists are handed to this agent as guidance, and the
same list is what the labels are later checked against.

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

import re
from typing import Literal

from pydantic import BaseModel, Field
from pydantic_ai import Agent

from agents._providers import model_for
from agents.deps import SaplingDeps
from services.prompt_safety import INJECTION_GUARD_PROMPT, neutralize_delimiters, wrap_untrusted
from services.quiz_v2.types.label import (
    COLOR_TOKENS,
    MAX_SLOTS,
    MIN_SLOT_GAP_SHARE,
    MIN_SLOTS,
    SHAPE_KINDS,
    VIEWBOX,
)

#: The least distance between two slots on the canvas the drawer is asked
#: for, in its units (`types/label.py` checks the same share of the width).
_SLOT_GAP = round(MIN_SLOT_GAP_SHARE * VIEWBOX[0])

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


#: What a slot is anchored to when the drawer named a shape it never drew.
NO_SHAPE = "none"


class DrawnSlot(BaseModel):
    id: str = Field(description="A short name for this label position.")
    x: float = Field(description="Where the pin sits, in viewbox units.")
    y: float = Field(description="Where the pin sits, in viewbox units.")
    anchor_shape_id: str = Field(
        description=(
            "The id of the ONE shape that is this part. A line is drawn from "
            "the pin to it."
        )
    )
    answer: str = Field(
        description="What this slot's label says — the part being named."
    )


class DrawnDiagram(BaseModel):
    viewbox: list[float] = Field(
        description=(
            f"[width, height] of the drawing area: use [{VIEWBOX[0]:g}, "
            f"{VIEWBOX[1]:g}]."
        ),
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
    f"- The canvas is {VIEWBOX[0]:g} wide and {VIEWBOX[1]:g} tall: set viewbox "
    f"to [{VIEWBOX[0]:g}, {VIEWBOX[1]:g}]. Use most of it, and keep every "
    "shape and slot inside it.\n"
    f"- Shapes are one of: {', '.join(SHAPE_KINDS)}. Geometry is numbers only, "
    "in viewbox units, with the origin at the top left.\n"
    "- Every shape must be visible: give it a stroke (`ink` unless there is "
    "a reason), and never set both colours to `none`. Fill sparingly — "
    "`panel` or `none` for most shapes — so one part does not hide another.\n"
    f"- Colours are palette names, one of: {', '.join(COLOR_TOKENS)}. Never a "
    "hex code, never a CSS colour.\n"
    "- A path's command list uses only M, L, Q, C, Z and numbers.\n"
    f"- Between {MIN_SLOTS} and {MAX_SLOTS} slots. A numbered pin is drawn at "
    "each slot, with a line from the pin to its anchor shape: that line is "
    "how the student knows which part the pin names. So anchor each slot to "
    "the one shape that IS the part, and put the slot BESIDE that shape, in "
    "clear space close to it, where the pin covers nothing and its line "
    "crosses no other part. Keep every slot inside the viewbox and at least "
    f"{_SLOT_GAP} units from every other slot.\n"
    "- Draw each labelled part as its own shape, different enough in place, "
    "size or kind to be recognised without its name: the student sees only "
    "the drawing and the pins.\n"
    "- Every slot names a DIFFERENT part. Where a structure has two of one "
    "part, label one of them, or tell them apart (left, right; outer, "
    "inner).\n"
    "- Each slot's `answer` is the name of the part it points at, as the "
    "course calls it. Name parts the material actually discusses; a part that "
    "is correct but was never taught is not a fair thing to ask.\n"
    "- Draw the structure, not a picture. A simple, clear, schematic diagram "
    "with well-separated parts is worth more than a detailed one.\n"
    "- Keep it to what you are sure of. A diagram that invents a part is "
    "worse than a simpler diagram that does not."
)


#: How the curated part list is introduced in the request. A constant
#: because the function-mode handler reads the list back off this line.
PARTS_LINE = "A diagram of this normally labels:"

#: The envelope label on the course material (`draw_message`). A trusted
#: literal. The material is retrieved course chunks, which can be a
#: classmate's upload, so it is data (grounding audit F5).
PASSAGE_SOURCE = "course material passage"

#: A line inside the material that reads as the curated part list. The real
#: one is ours (a template's parts, never student text) and function mode
#: reads it back (`function_handlers_e2e._quiz_v2_diagram_parts`), so the
#: material must not be able to supply one.
_FORGED_PARTS = re.compile(r"^(\s*)(?=" + re.escape(PARTS_LINE) + ")",
                           re.IGNORECASE | re.MULTILINE)


def _material(text: str) -> str:
    """One passage inside the untrusted-content envelope, a forged part-list
    line defanged ("(material) A diagram of this normally labels: ...")."""
    return wrap_untrusted(_FORGED_PARTS.sub(r"\1(material) ", text or ""),
                          PASSAGE_SOURCE)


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

    The material goes in inside the untrusted-content envelope that
    ``INJECTION_GUARD_PROMPT`` names. The concept name (a short scalar from
    the student's graph) and the retry reason (the checks' sentence, which
    can quote the drawer's own labels) have the envelope's delimiters
    defanged (``services/prompt_safety.py``).
    """
    lines = [f"Draw a labelled diagram of: {neutralize_delimiters(concept)}"]
    if parts:
        # A curated template's list. Guidance, not an order: the course may
        # call a part something else, and a concept the template's tag
        # caught by accident should be drawn as what it is.
        lines.append(
            f"{PARTS_LINE} {', '.join(parts)}\n"
            "Draw and label these, one slot each, unless the material shows "
            "the concept is about something else. Use the course's own name "
            "for a part where the material gives one."
        )
    if passages:
        lines.append("\nThe course material:")
        for chunk_id, text in passages:
            # The marker is ours; only the text is untrusted.
            lines.append(f"  [{chunk_id}]")
            lines.append(_material(text) or "(empty)")
    else:
        lines.append(
            "\nNo course material was found for this concept. Draw only what "
            "is standard for the subject, and name nothing unusual."
        )
    if retry_reason:
        lines.append(
            f"\nYour previous diagram was rejected: {neutralize_delimiters(retry_reason)}\n"
            "Fix exactly that and keep the rest."
        )
    return "\n".join(lines)


def as_payload(drawn: DrawnDiagram) -> tuple[dict, dict, list[str]]:
    """The spec, the key and the chips, in the shapes `label` stores.

    The chips are the slot answers in SLOT order, which is the order the
    model drew them — deliberately not shuffled here. Shuffling is the
    serving layer's job, and doing it at two levels is how a key and its
    chips end up disagreeing.

    **The model's ids do not leave this function.** A drawer names its
    shapes and slots after what they are (`slot_dendrite`, on shape
    `dendrite_upper`), and the spec goes, ids and all, to the blind solve
    and to the student's browser. The solve was then a string match that
    passed any drawing, and the answer was in the page. Shapes become
    `a1…`, slots `s1…`, in drawing order, and an anchor that names no shape
    is left naming none, so the geometry check still refuses it.
    """
    shape_id: dict[str, str] = {}
    for n, shape in enumerate(drawn.shapes, start=1):
        # Two shapes given one name: an anchor means the first.
        shape_id.setdefault(shape.id, f"a{n}")
    spec = {
        "viewbox": list(drawn.viewbox),
        "shapes": [
            {
                "id": f"a{n}",
                "kind": s.kind,
                "geometry": list(s.geometry),
                "d": s.d,
                "fill_token": s.fill_token,
                "stroke_token": s.stroke_token,
            }
            for n, s in enumerate(drawn.shapes, start=1)
        ],
        "slots": [
            {"id": f"s{n}", "x": s.x, "y": s.y,
             "anchor_shape_id": shape_id.get(s.anchor_shape_id, NO_SHAPE)}
            for n, s in enumerate(drawn.slots, start=1)
        ],
    }
    chips = [s.answer for s in drawn.slots]
    key = {"slots": {f"s{n}": n - 1 for n in range(1, len(drawn.slots) + 1)}}
    return spec, key, chips


__all__ = [
    "MAX_ATTEMPTS",
    "NO_SHAPE",
    "PARTS_LINE",
    "PASSAGE_SOURCE",
    "DrawnDiagram",
    "DrawnShape",
    "DrawnSlot",
    "as_payload",
    "build_agent",
    "draw_message",
]
