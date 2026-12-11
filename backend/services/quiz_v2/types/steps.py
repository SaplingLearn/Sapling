"""`steps` — Worked problem (spec §4.23).

A calculation broken into its dependent steps, each with its own input. The
reason to split it: a student who sets the problem up correctly and slips in
the arithmetic has a different problem from one who does not know the setup,
and a single final answer cannot tell them apart.

Each step is graded independently against its own value — independently, so
one wrong step does not cascade into four. Credit is right/steps, and the
feedback marks the FIRST wrong step with its value and why, because that is
where the student's reasoning left the road.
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
    clip_list,
    clip_prose,
)

KEY = "steps"

MIN_STEPS = 2
MAX_STEPS = 6


class Step(StrictModel):
    label: Annotated[str, clip_prose(200, "steps label")] = Field(min_length=1, max_length=200)
    placeholder: Annotated[
        str, clip_prose(80, "steps placeholder"), Field(max_length=80),
    ] | None = None
    unit: str | None = Field(default=None, max_length=40)


class StepKey(StrictModel):
    value: str = Field(min_length=1, max_length=128)
    tol: float | None = Field(default=None, ge=0.0)
    #: Shown with the feedback for this step.
    show: Annotated[
        str, clip_prose(200, "steps show"), Field(max_length=200),
    ] | None = None
    why: Annotated[
        str, clip_prose(400, "steps why"), Field(max_length=400),
    ] | None = None


class Payload(BasePayload):
    steps: Annotated[list[Step], clip_list(MAX_STEPS, "steps steps")] = Field(
        min_length=MIN_STEPS, max_length=MAX_STEPS)


class Key(BaseKey):
    steps: Annotated[list[StepKey], clip_list(MAX_STEPS, "steps key steps")] = Field(
        min_length=MIN_STEPS, max_length=MAX_STEPS)


class Answer(BaseAnswer):
    steps: list[str] = Field(default_factory=list, max_length=MAX_STEPS)


def validate_item(payload: Payload, key: Key) -> None:
    if len(key.steps) != len(payload.steps):
        raise ItemInvalid("steps: one key per step")
    if len({s.label.strip().casefold() for s in payload.steps}) != len(payload.steps):
        raise ItemInvalid("steps: two steps ask the same thing")


def answered(answer: Answer) -> bool:
    """One filled step. Partial credit is the point of the type, so a student
    who can do the first two steps should be able to submit them."""
    return any(s.strip() for s in answer.steps)
