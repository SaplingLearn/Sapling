"""`why` — Answer + reason (spec §4.9).

Two choices in one item: what, and why. It is the cheapest way to tell
knowing from guessing, because a student who picks the right answer for the
wrong reason gets 0.5 and reads "right answer, wrong reason" — which is
exactly the feedback they need and exactly what a plain multiple choice
cannot give.

It is also two observations, not one (spec §8.2): the answer half on the
``mc`` channel and the reason half on ``mc_reasoned``, so the learner model
sees that the recognition landed and the reasoning did not.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field

from services.quiz_v2.types.base import (
    MAX_OPTIONS,
    MIN_OPTIONS,
    BaseAnswer,
    BaseKey,
    BasePayload,
    check_distinct,
    check_index,
    clip_list,
)

KEY = "why"


class Payload(BasePayload):
    options: Annotated[list[str], clip_list(MAX_OPTIONS, "why options")] = Field(
        min_length=MIN_OPTIONS, max_length=MAX_OPTIONS)
    reasons: Annotated[list[str], clip_list(MAX_OPTIONS, "why reasons")] = Field(
        min_length=MIN_OPTIONS, max_length=MAX_OPTIONS)


class Key(BaseKey):
    correct: int = Field(ge=0)
    reason: int = Field(ge=0)


class Answer(BaseAnswer):
    answer: int | None = None
    reason: int | None = None


def validate_item(payload: Payload, key: Key) -> None:
    check_distinct(payload.options, "why options")
    check_distinct(payload.reasons, "why reasons")
    check_index(key.correct, len(payload.options), "why answer key")
    check_index(key.reason, len(payload.reasons), "why reason key")


def answered(answer: Answer) -> bool:
    """BOTH halves. Checking with only the answer picked would score the
    reason wrong for a student who had not answered it yet."""
    return answer.answer is not None and answer.reason is not None
