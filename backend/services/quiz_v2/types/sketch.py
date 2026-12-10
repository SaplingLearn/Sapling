"""`sketch` — Sketch (spec §4.18).

Draw the shape of the relationship. The student drags a line across labelled
axes and the server checks it passes through the key points within tolerance.

Graded LOCALLY and never sent to a model (spec §4.18). A polyline is a list of
numbers; there is nothing a grader could add, and sending a drawing to a model
would be both slower and less reliable than arithmetic.

Credit is hit/points, so a curve that gets the start and the plateau but
misses the knee still scores.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ItemInvalid,
    StrictModel,
    clamp,
    clip_list,
    clip_prose,
)

KEY = "sketch"

MIN_POINTS = 2
MAX_POINTS = 6


class Axes(StrictModel):
    x_labels: list[str] = Field(min_length=2, max_length=12)
    y_label: Annotated[str, clip_prose(80, "sketch y_label")] = Field(min_length=1, max_length=80)


class KeyPoint(StrictModel):
    """A point the curve must pass near, in normalised 0..1 coordinates."""

    x: Annotated[float, clamp(0.0, 1.0, "sketch x")] = Field(ge=0.0, le=1.0)
    y: Annotated[float, clamp(0.0, 1.0, "sketch y")] = Field(ge=0.0, le=1.0)
    tol: Annotated[float, clamp(None, 0.5, "sketch tol", unset=0.12)] = Field(
        default=0.12, gt=0.0, le=0.5)
    #: What this point means, for the feedback ("the plateau after S phase").
    label: Annotated[
        str, clip_prose(120, "sketch point label"), Field(max_length=120),
    ] | None = None


class Payload(BasePayload):
    axes: Axes
    key_points_hint: Annotated[
        str, clip_prose(300, "sketch key_points_hint"), Field(max_length=300),
    ] | None = None


class Key(BaseKey):
    points: Annotated[list[KeyPoint], clip_list(MAX_POINTS, "sketch points")] = Field(
        min_length=MIN_POINTS, max_length=MAX_POINTS)
    shape: str = Field(pattern=r"^(step|curve|line)$")


class Answer(BaseAnswer):
    #: The drawn polyline, normalised to 0..1 in both axes.
    strokes: list[list[float]] = Field(default_factory=list, max_length=600)
    #: The shape, STATED instead of drawn (spec §13 A135).
    #:
    #: Drawing needs a pointer, so a keyboard or screen-reader student
    #: cannot produce `strokes` at all. The renderer has always offered
    #: "Or say what shape it has" beside the canvas and this model had no
    #: field for it, so `extra="forbid"` refused the answer — the one way
    #: those students could answer a `sketch` item was the one way that
    #: could not be sent.
    #:
    #: It is the same claim the drawing makes: §4.18's key names a shape,
    #: and the drawn curve is only evidence of which one.
    shape: str | None = Field(default=None, pattern=r"^(step|curve|line)$")


def validate_item(payload: Payload, key: Key) -> None:
    xs = [p.x for p in key.points]
    if sorted(xs) != xs:
        raise ItemInvalid("sketch: the key points are not left to right")
    for i in range(1, len(xs)):
        if xs[i] - xs[i - 1] < 0.05:
            # Two points a twentieth of the width apart cannot be hit or
            # missed independently by a hand-drawn line.
            raise ItemInvalid("sketch: two key points are too close together")
    if not payload.axes.x_labels:
        raise ItemInvalid("sketch: the x axis has no labels")


def answered(answer: Answer) -> bool:
    """Two points make a line. One is a tap, not a drawing.

    A STATED shape counts too (§13 A135): a student who cannot use a
    pointer has answered as completely as one who drew it.
    """
    return len(answer.strokes) >= 2 or bool(answer.shape)
