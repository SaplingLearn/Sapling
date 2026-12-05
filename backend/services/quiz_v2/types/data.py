"""`data` — Data & graphs (spec §4.5).

The chart is DATA, never an image: series, categories, units and a title, which
the client draws with SVG. Two reasons it is not a picture. A screen reader can
read a table of numbers and cannot read a PNG, and a chart built from numbers
can be checked — §6.5 recomputes the arithmetic of any claim made about it.

An item is either one choice about the chart, or several parts about it; the
parts form is why this type carries per-part keys.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field, model_validator

from services.quiz_v2.types.base import (
    JsonIntKeys,
    MAX_OPTIONS,
    MIN_OPTIONS,
    BaseAnswer,
    BaseKey,
    BasePayload,
    ItemInvalid,
    StrictModel,
    check_distinct,
    check_index,
)

KEY = "data"


class Series(StrictModel):
    name: str = Field(min_length=1, max_length=80)
    values: list[float] = Field(min_length=1, max_length=50)


class Chart(StrictModel):
    kind: str = Field(pattern=r"^(bar|line|table|scatter)$")
    title: str = Field(min_length=1, max_length=200)
    series: list[Series] = Field(min_length=1, max_length=6)
    categories: list[str] = Field(default_factory=list, max_length=50)
    units: str | None = Field(default=None, max_length=40)
    #: Spec §4.5: an accessible text description, read instead of the drawing.
    #: Required — a chart nobody can hear is not an accessible question (§17).
    description: str = Field(min_length=1, max_length=1000)
    #: §16.2: synthetic data is allowed but must say so ("Example data").
    illustrative: bool = False

    @model_validator(mode="after")
    def _series_line_up_with_categories(self):
        if self.categories:
            for s in self.series:
                if len(s.values) != len(self.categories):
                    raise ValueError(f"series {s.name!r} does not line up with the categories")
        return self


class Part(StrictModel):
    prompt: str = Field(min_length=1, max_length=400)
    options: list[str] = Field(min_length=MIN_OPTIONS, max_length=MAX_OPTIONS)


class Payload(BasePayload):
    chart: Chart
    #: Either a single choice about the chart...
    options: list[str] = Field(default_factory=list, max_length=MAX_OPTIONS)
    #: ...or several parts, each its own choice. Never both.
    parts: list[Part] = Field(default_factory=list, max_length=4)

    @model_validator(mode="after")
    def _one_shape_or_the_other(self):
        if bool(self.options) == bool(self.parts):
            raise ValueError("a data item has either options or parts, not both or neither")
        return self


class Key(BaseKey):
    correct: int | None = None
    parts: list[int] = Field(default_factory=list, max_length=4)


class Answer(BaseAnswer):
    selected: int | None = None
    parts: Annotated[dict[int, int], JsonIntKeys] = Field(default_factory=dict)


def validate_item(payload: Payload, key: Key) -> None:
    if payload.options:
        if key.correct is None:
            raise ItemInvalid("data: no key for the single-choice form")
        check_distinct(payload.options, "data options")
        check_index(key.correct, len(payload.options), "data key")
    else:
        if len(key.parts) != len(payload.parts):
            raise ItemInvalid("data: one key per part")
        for i, (part, answer_index) in enumerate(zip(payload.parts, key.parts, strict=True)):
            check_distinct(part.options, f"data part {i} options")
            check_index(answer_index, len(part.options), f"data part {i} key")


def answered(answer: Answer) -> bool:
    return answer.selected is not None or bool(answer.parts)
