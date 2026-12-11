"""`position` — Position (spec §4.21).

Place markers on a scale: strongest to weakest, smallest to largest, earliest
to latest. It tests a continuum, which a sort into buckets cannot.

Two levels of credit. Getting the ORDER right is the skill and scores 1.0;
when the key also carries values, being within tolerance of them is the
stricter check. First marker right alone is partial — knowing what sits at
one end is real, partial knowledge.
"""

from __future__ import annotations

import logging

from typing import Annotated

from pydantic import Field, model_validator

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ItemInvalid,
    StrictModel,
    check_distinct,
    check_index,
    clamp,
    clip_list,
    clip_prose,
)

logger = logging.getLogger(__name__)

KEY = "position"

MIN_MARKERS = 3
MAX_MARKERS = 8
DEFAULT_TOL = 0.12

#: Said to the writer beside the shape. `values` reads like "each marker's
#: quantity", and the real writer filled it with them (1.25, 10, 2.5, 5 for
#: four standard errors) on a scale that runs 0 to 1.
WRITER_RULES = (
    "order lists the marker indexes from the min_label end to the max_label "
    "end; leave values and tol out, because a value is a place on the scale "
    "between 0 and 1 and never the quantity a marker stands for"
)


class Scale(StrictModel):
    min_label: Annotated[str, clip_prose(80, "position min_label")] = (
        Field(min_length=1, max_length=80))
    max_label: Annotated[str, clip_prose(80, "position max_label")] = (
        Field(min_length=1, max_length=80))


class Payload(BasePayload):
    scale: Scale
    markers: Annotated[list[str], clip_list(MAX_MARKERS, "position markers")] = Field(
        min_length=MIN_MARKERS, max_length=MAX_MARKERS)


class Key(BaseKey):
    #: The correct order, as indices into `markers`.
    order: Annotated[list[int], clip_list(MAX_MARKERS, "position order")] = Field(
        min_length=MIN_MARKERS, max_length=MAX_MARKERS)
    #: Optional exact positions, 0..1, indexed like `markers`.
    values: Annotated[list[float], clip_list(MAX_MARKERS, "position values")] = Field(
        default_factory=list, max_length=MAX_MARKERS)
    tol: Annotated[float, clamp(None, 0.5, "position tol", unset=DEFAULT_TOL)] = Field(
        default=DEFAULT_TOL, gt=0.0, le=0.5)

    @model_validator(mode="before")
    @classmethod
    def _values_off_the_scale_are_not_positions(cls, data):
        """Values outside 0..1 are the markers' own quantities, written
        where places on the scale belong. Moving each to the nearest end
        would put every marker at 1.0 and call that a key; the ORDER is the
        answer (spec §4.21) and is untouched, so the values are dropped and
        the item is graded on order alone."""
        if not isinstance(data, dict):
            return data
        values = data.get("values")
        if isinstance(values, list) and any(
                isinstance(v, (int, float)) and not isinstance(v, bool)
                and not 0.0 <= v <= 1.0 for v in values):
            logger.warning("quiz_v2: position values were off the 0..1 scale; dropped")
            data = {k: v for k, v in data.items() if k != "values"}
        return data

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
