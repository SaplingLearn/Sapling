"""`fill` — Fill the gap (spec §4.3).

The payload is a list of segments: literal text and blanks, in order, so the
client renders one sentence with inputs in it rather than a separate list of
prompts. Each blank is graded on its own and credit is right/total, because a
student who knows three of four terms knows more than one who knows none.

Grading order per blank (spec §4.3): normalised exact match, then a numeric
parse, then — only if both fail — an AI equivalence check for that blank
alone. The AI step is per blank and not per item on purpose: a synonym in one
gap must not put the whole answer in front of a model.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field, model_validator

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ItemInvalid,
    StrictModel,
    check_size,
    clamp,
    clip_list,
)

KEY = "fill"

MAX_BLANKS = 6


class Blank(StrictModel):
    """A gap in the sentence. ``width`` is a rendering hint in characters."""

    blank: str = Field(min_length=1, max_length=40)
    width: Annotated[
        int, Field(ge=1, le=80), clamp(1, 80, "fill width"),
    ] | None = None


class Numeric(StrictModel):
    value: float
    tol: float = Field(default=0.0, ge=0.0)


class BlankKey(StrictModel):
    accepted: Annotated[list[str], clip_list(12, "fill accepted")] = Field(
        default_factory=list, max_length=12)
    numeric: Numeric | None = None

    @model_validator(mode="after")
    def _has_something_to_match(self):
        if not self.accepted and self.numeric is None:
            raise ValueError("a blank accepts nothing")
        return self


class Payload(BasePayload):
    #: Literal text as a string; a gap as a Blank. Order is the sentence.
    segments: list[str | Blank] = Field(min_length=1, max_length=40)

    @property
    def blank_ids(self) -> list[str]:
        return [s.blank for s in self.segments if isinstance(s, Blank)]


class Key(BaseKey):
    blanks: dict[str, BlankKey] = Field(min_length=1)


class Answer(BaseAnswer):
    blanks: dict[str, str] = Field(default_factory=dict)


def validate_item(payload: Payload, key: Key) -> None:
    ids = payload.blank_ids
    check_size(ids, 1, MAX_BLANKS, "fill blanks")
    if len(set(ids)) != len(ids):
        raise ItemInvalid("fill: two blanks share an id")
    missing = set(ids) - set(key.blanks)
    if missing:
        raise ItemInvalid(f"fill: no key for blank(s) {sorted(missing)}")
    extra = set(key.blanks) - set(ids)
    if extra:
        raise ItemInvalid(f"fill: key names blank(s) that are not shown: {sorted(extra)}")
    if not any(isinstance(s, str) and s.strip() for s in payload.segments):
        # A sentence that is nothing but gaps gives no context to fill them.
        raise ItemInvalid("fill: the sentence is only blanks")


def answered(answer: Answer) -> bool:
    """One filled gap is enough to check: a student who leaves the rest blank
    is telling us something, and partial credit will score it."""
    return any(v.strip() for v in answer.blanks.values())
