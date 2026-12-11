"""`explain` — Explain (spec §4.11).

Teach it back. The student writes, the loop's rubric grader reads, and the
observation lands on the ``teachback_llm`` channel (spec §8.2) — a weaker
channel than free response on purpose: an explanation can sound right without
being right, and the grader is reading prose, not checking an answer.

Three words is the floor for Check. It is low deliberately: the point is to
get the student writing, and a short honest answer is better evidence than a
padded one.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ClippedText,
    ItemInvalid,
    StrictModel,
    clamp,
    clip_list,
    clip_prose,
)

KEY = "explain"

MIN_WORDS = 3


class Criterion(StrictModel):
    id: str = Field(min_length=1, max_length=40)
    criterion: Annotated[str, clip_prose(400, "explain criterion")] = (
        Field(min_length=1, max_length=400))
    weight: Annotated[float, clamp(None, 1.0, "explain weight")] = Field(gt=0.0, le=1.0)


class Payload(BasePayload):
    dictation: bool = True
    max_words: Annotated[
        int, Field(ge=1, le=400), clamp(1, 400, "explain max_words"),
    ] | None = None


class Key(BaseKey):
    model_answer: Annotated[str, clip_prose(3000, "explain model_answer")] = Field(
        min_length=1, max_length=3000)
    rubric: Annotated[list[Criterion], clip_list(8, "explain rubric")] = (
        Field(min_length=1, max_length=8))


class Answer(BaseAnswer):
    text: ClippedText = ""
    dictated: bool = False


def validate_item(payload: Payload, key: Key) -> None:
    if not key.model_answer.strip():
        raise ItemInvalid("explain: no model answer")
    ids = [c.id for c in key.rubric]
    if len(set(ids)) != len(ids):
        raise ItemInvalid("explain: two rubric criteria share an id")


def answered(answer: Answer) -> bool:
    return len(answer.text.split()) >= MIN_WORDS
