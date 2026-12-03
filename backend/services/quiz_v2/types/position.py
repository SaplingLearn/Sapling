"""`position` — Position (spec §4.21).

Place markers on a scale: strongest to weakest, smallest to largest, earliest
to latest. It tests a continuum, which a sort into buckets cannot.

Two levels of credit. Getting the ORDER right is the skill and scores 1.0;
when the key also carries values, being within tolerance of them is the
stricter check. First marker right alone is partial — knowing what sits at
one end is real, partial knowledge.
"""

from __future__ import annotations

from pydantic import Field, model_validator

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ItemInvalid,
    StrictModel,
    check_distinct,
    check_index,
)

KEY = "position"

MIN_MARKERS = 3
MAX_MARKERS = 8


class Scale(StrictModel):
    min_label: str = Field(min_length=1, max_length=80)
    max_label: str = Field(min_length=1, max_length=80)


class Payload(BasePayload):
    scale: Scale
    markers: list[str] = Field(min_length=MIN_MARKERS, max_length=MAX_MARKERS)


class Key(BaseKey):
    #: The correct order, as indices into `markers`.
    order: list[int] = Field(min_length=MIN_MARKERS, max_length=MAX_MARKERS)
    #: Optional exact positions, 0..1, indexed like `markers`.
    values: list[float] = Field(default_factory=list, max_length=MAX_MARKERS)
    tol: float = Field(default=0.12, gt=0.0, le=0.5)

    @model_validator(mode="after")
    def _values_cover_every_marker(self):
        if self.values and len(self.values) != len(self.order):
            raise ValueError("values are given for some markers but not all")
        return self


class Answer(BaseAnswer):
    #: Where the student dropped each marker, 0..1, indexed like `markers`.
    positions: list[float] = Field(default_factory=list, max_length=MAX_MARKERS)


def validate_item(payload: Payload, key: Key) -> None:
    check_distinct(payload.markers, "position markers")
    if len(key.order) != len(payload.markers):
        raise ItemInvalid("position: the key does not order every marker")
    for i in key.order:
        check_index(i, len(payload.markers), "position key")
    if len(set(key.order)) != len(key.order):
        raise ItemInvalid("position: the key places a marker twice")
    if key.values and any(not 0.0 <= v <= 1.0 for v in key.values):
        raise ItemInvalid("position: a key value is off the scale")
    if payload.scale.min_label.strip() == payload.scale.max_label.strip():
        raise ItemInvalid("position: both ends of the scale say the same thing")


def answered(answer: Answer) -> bool:
    return bool(answer.positions)
