"""`label` — Label (spec §4.16).

Drag the chips onto the diagram. The diagram is a model-generated TYPED SPEC
drawn by our own renderer, and the student is told so ("AI-drawn").

Never raw SVG. The spec is a list of shapes with numeric geometry and
design-token colour names, which the renderer turns into React SVG elements —
so nothing the model writes can execute, and nothing it writes can reach
`dangerouslySetInnerHTML`. The path grammar is restricted to M/L/Q/C/Z with
numbers, which is enough to draw an outline and not enough to carry a payload.

A diagram is only served after it verifies (§4.16 step 3): schema, geometry,
label relevance, and a blind solve on an independent slot. Failing twice
drops the item and substitutes the type.

**A `template` diagram is read, never written.** It names a curated template
and carries no shapes: the artwork it pointed at was never delivered, so it
drew as an empty box with pins on it. Rows stored that way still parse (they
are graded like any other), but `validate_item` refuses one, so no new item
can be served without a drawing. The curated templates now feed the drawing
stage instead (`diagram_templates.py`).
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field, field_validator, model_validator

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ItemInvalid,
    StrictModel,
    check_distinct,
    check_index,
    clip_list,
)

KEY = "label"

MIN_SLOTS = 3
MAX_SLOTS = 8
#: Spec §4.16: slots closer than this are a drag-and-drop coin toss.
MIN_SLOT_DISTANCE_PX = 24
#: The same rule for a drawn diagram, as a share of its width. The figure is
#: scaled to the card (about 260px of drawing on a phone) while a pin keeps
#: its size, so a distance in the diagram's own units says nothing about
#: whether two pins overlap on screen: this does. 0.12 of the narrowest
#: figure is 31px, a 28px pin and a gap.
MIN_SLOT_GAP_SHARE = 0.12
#: The drawing's shape, width over height. The figure fills the width of its
#: box, so a tall one pushes the answer slots off a phone's screen and a
#: ribbon leaves no room for its own pins.
MIN_ASPECT = 1.0
MAX_ASPECT = 2.0
#: What the drawer is asked for, and what the checks above are sized on.
VIEWBOX = (400.0, 300.0)

#: The only shapes the renderer draws. A kind outside this list is refused
#: rather than ignored, so a model cannot smuggle in an element by name.
SHAPE_KINDS = ("rect", "ellipse", "polygon", "path", "line", "arrow")
#: Design-token names, not CSS: the renderer maps these to the palette, so a
#: model cannot set a colour, a url(), or anything else that is not a token.
COLOR_TOKENS = (
    "forest", "accent", "panel", "border", "ink", "muted", "dim",
    "positive", "struggle", "warn", "info", "gold", "white", "none",
)
#: Spec §4.16: M L Q C Z and numbers. No arcs (A takes flags), no relative
#: commands, no exponent notation.
PATH_COMMANDS = frozenset("MLQCZ")
#: How many numbers a kind needs before there is anything to draw.
_MIN_NUMBERS = {"rect": 4, "ellipse": 4, "line": 4, "arrow": 4, "polygon": 6}


class TemplateDiagram(StrictModel):
    kind: str = Field(pattern=r"^template$")
    id: str = Field(min_length=1, max_length=80)


class Shape(StrictModel):
    id: str = Field(min_length=1, max_length=40)
    kind: str = Field(pattern=r"^(rect|ellipse|polygon|path|line|arrow)$")
    #: Numbers only. `path` carries its command list in `d`.
    geometry: list[float] = Field(default_factory=list, max_length=200)
    d: str | None = Field(default=None, max_length=4000)
    fill_token: str = "none"
    stroke_token: str = "ink"

    @field_validator("fill_token", "stroke_token")
    @classmethod
    def _known_token(cls, value):
        if value not in COLOR_TOKENS:
            raise ValueError(f"{value!r} is not a design token")
        return value

    @field_validator("d")
    @classmethod
    def _restricted_path_grammar(cls, value):
        if value is None:
            return value
        for ch in value:
            if ch in PATH_COMMANDS or ch.isdigit() or ch in " .,-\t\n":
                continue
            raise ValueError(f"path command {ch!r} is outside the M L Q C Z grammar")
        return value

    @model_validator(mode="after")
    def _geometry_matches_the_kind(self):
        if self.kind == "path":
            if not self.d:
                raise ValueError("a path shape needs its command list")
        elif not self.geometry:
            raise ValueError(f"a {self.kind} shape needs geometry")
        return self


class SpecSlot(StrictModel):
    id: str = Field(min_length=1, max_length=40)
    x: float = Field(ge=0)
    y: float = Field(ge=0)
    anchor_shape_id: str = Field(min_length=1, max_length=40)


class DiagramSpec(StrictModel):
    viewbox: list[float] = Field(min_length=2, max_length=2)
    shapes: list[Shape] = Field(min_length=1, max_length=40)
    slots: list[SpecSlot] = Field(min_length=MIN_SLOTS, max_length=MAX_SLOTS)


class GeneratedDiagram(StrictModel):
    kind: str = Field(pattern=r"^generated$")
    spec: DiagramSpec


class Slot(StrictModel):
    """A drop target on the rendered diagram, in viewbox coordinates."""

    id: str = Field(min_length=1, max_length=40)
    x: float = Field(ge=0)
    y: float = Field(ge=0)


class Payload(BasePayload):
    diagram: TemplateDiagram | GeneratedDiagram
    slots: list[Slot] = Field(min_length=MIN_SLOTS, max_length=MAX_SLOTS)
    chips: Annotated[list[str], clip_list(MAX_SLOTS + 2, "label chips")] = Field(
        min_length=MIN_SLOTS, max_length=MAX_SLOTS + 2)
    #: Shown to the student: "AI-drawn diagram (simplified)" when it is ours.
    drawn_by: str = Field(pattern=r"^(library|ai)$")


class Key(BaseKey):
    #: slot id -> the index in `chips` that belongs there.
    slots: dict[str, int] = Field(min_length=MIN_SLOTS)


class Answer(BaseAnswer):
    slots: dict[str, int] = Field(default_factory=dict)


def validate_item(payload: Payload, key: Key) -> None:
    check_distinct(payload.chips, "label chips")
    ids = [s.id for s in payload.slots]
    if len(set(ids)) != len(ids):
        raise ItemInvalid("label: two slots share an id")
    if set(key.slots) != set(ids):
        raise ItemInvalid("label: the key and the slots do not line up")
    for chip_index in key.slots.values():
        check_index(chip_index, len(payload.chips), "label key")
    if len(set(key.slots.values())) != len(key.slots):
        raise ItemInvalid("label: one chip answers two slots")
    for i, a in enumerate(payload.slots):
        for b in payload.slots[i + 1:]:
            if abs(a.x - b.x) < MIN_SLOT_DISTANCE_PX and abs(a.y - b.y) < MIN_SLOT_DISTANCE_PX:
                raise ItemInvalid(f"label: slots {a.id} and {b.id} are too close to tell apart")
    if not isinstance(payload.diagram, GeneratedDiagram):
        # A template names a diagram and draws none. Served, it is an empty
        # box with numbered pins on it.
        raise ItemInvalid("label: a template diagram has no drawing to serve")
    _check_generated(payload.diagram.spec, payload.slots)
    # A drawing we made that claims to be the library's would read as the
    # course's own, and a student would believe a diagram we made up.
    if payload.drawn_by != "ai":
        raise ItemInvalid("label: a generated diagram must be labelled AI-drawn")


def undrawable(shape: Shape) -> str | None:
    """Why the renderer would draw nothing for this shape, or None.

    The frontend twin is `GeneratedDiagram.tsx::drawable`: a shape either
    side refuses is a shape missing from the picture, and a picture with
    every shape missing is the empty box this type must never serve.
    """
    if shape.fill_token == "none" and shape.stroke_token == "none":
        return "has no fill and no stroke"
    if shape.kind == "path":
        d = (shape.d or "").strip()
        if not d.startswith("M") or not any(c in "LQCZ" for c in d):
            return "is a path that draws no line"
        return None
    g = shape.geometry
    if len(g) < _MIN_NUMBERS[shape.kind]:
        return f"needs {_MIN_NUMBERS[shape.kind]} numbers"
    if shape.kind in ("rect", "ellipse") and (g[2] <= 0 or g[3] <= 0):
        return "has no size"
    if shape.kind in ("line", "arrow") and (g[0], g[1]) == (g[2], g[3]):
        return "has no length"
    if shape.kind == "polygon" and len(g) % 2:
        return "has an odd number of coordinates"
    return None


def _check_generated(spec: DiagramSpec, slots: list[Slot]) -> None:
    """Spec §4.16 step 3's geometry checks. Fail-closed: a diagram that does
    not pass is dropped, never drawn and hoped for."""
    width, height = spec.viewbox
    if width <= 0 or height <= 0:
        raise ItemInvalid("label: the diagram viewbox is degenerate")
    if not MIN_ASPECT <= width / height <= MAX_ASPECT:
        raise ItemInvalid(
            "label: the diagram viewbox must be between square and twice as "
            f"wide as it is tall; use {VIEWBOX[0]:g} by {VIEWBOX[1]:g}")
    shape_ids = {s.id for s in spec.shapes}
    if len(shape_ids) != len(spec.shapes):
        raise ItemInvalid("label: two shapes share an id")
    for shape in spec.shapes:
        why = undrawable(shape)
        if why:
            raise ItemInvalid(f"label: shape {shape.id} {why}")
    gap = MIN_SLOT_GAP_SHARE * width
    for i, a in enumerate(spec.slots):
        for b in spec.slots[i + 1:]:
            if abs(a.x - b.x) < gap and abs(a.y - b.y) < gap:
                raise ItemInvalid(
                    f"label: slots {a.id} and {b.id} are too close; keep "
                    f"every pair at least {gap:g} units apart")
    for slot in spec.slots:
        if slot.anchor_shape_id not in shape_ids:
            raise ItemInvalid(f"label: slot {slot.id} is anchored to no shape")
        if not (0 <= slot.x <= width and 0 <= slot.y <= height):
            raise ItemInvalid(f"label: slot {slot.id} is outside the diagram")
    if {s.id for s in spec.slots} != {s.id for s in slots}:
        raise ItemInvalid("label: the drawn slots and the spec slots disagree")


def answered(answer: Answer) -> bool:
    return bool(answer.slots)
