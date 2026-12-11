"""`calc` — Calculate (spec §4.22).

A number and a unit. The unit is half the question: a student who computes
3.2 and says grams has not answered "how many picograms", and the half credit
says exactly that ("right number, wrong unit") instead of a bare wrong.

Work lines are stored and shown back, never graded. They are there so the
student can see their own reasoning beside the worked solution — grading them
would turn a one-minute calculation into an essay.

Tolerance comes from the key. A student's answer parses through the shared
number parser (spec §5.2), so 1/2, 0.5 and 50% are the same answer; something
that is not a number at all is WRONG, not ungraded — "that isn't a number" is
a true and useful thing to say.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field, model_validator

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ItemInvalid,
    clamp,
    clip_list,
)

KEY = "calc"


class Payload(BasePayload):
    #: The units the student picks from. One entry means the unit is fixed
    #: and shown, not chosen.
    units: Annotated[list[str], clip_list(8, "calc units")] = (
        Field(default_factory=list, max_length=8))
    allow_work: bool = True


class Key(BaseKey):
    value: float
    unit: str | None = Field(default=None, max_length=40)
    tol_abs: float | None = Field(default=None, ge=0.0)
    tol_rel: float | None = Field(default=None, ge=0.0)
    sig_figs: Annotated[
        int, Field(ge=1, le=10), clamp(1, 10, "calc sig_figs"),
    ] | None = None
    #: The worked solution, shown with the feedback and recomputed in §6.5.
    worked: Annotated[list[str], clip_list(12, "calc worked")] = (
        Field(default_factory=list, max_length=12))

    @model_validator(mode="after")
    def _one_tolerance_rule(self):
        if self.tol_abs is not None and self.tol_rel is not None:
            raise ValueError("a key states an absolute OR a relative tolerance")
        return self


class Answer(BaseAnswer):
    #: Kept as TEXT, not a float: the parser decides what "1 1/2" means, and
    #: parsing in the client would make two answers of one.
    value: str = Field(default="", max_length=128)
    unit: str | None = Field(default=None, max_length=40)
    work: list[str] = Field(default_factory=list, max_length=12)


def validate_item(payload: Payload, key: Key) -> None:
    if key.unit and payload.units and key.unit not in payload.units:
        raise ItemInvalid("calc: the key unit is not one the student can pick")
    if payload.units and len(set(payload.units)) != len(payload.units):
        raise ItemInvalid("calc: a unit is offered twice")
    if key.unit is None and len(payload.units) > 1:
        raise ItemInvalid("calc: the student picks a unit but the key names none")


def answered(answer: Answer) -> bool:
    """The number. The unit can be left on its default, and grading will say
    so — refusing to check until a unit is picked would hide that feedback."""
    return bool(answer.value.strip())
