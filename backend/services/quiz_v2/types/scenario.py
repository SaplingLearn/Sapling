"""`scenario` — New scenario (spec §4.8).

A situation the student has not met, asking them to apply what they know. The
only fully AI-graded type in the exam-style group, because the whole point is
transfer: there is no option list that could test it.

Graded by rubric (spec §5.3): criteria with weights, the server recomputes
credit from which criteria were met, and the model's own verdict is advisory.
Minimum six words before Check: fewer is not an attempt at a transfer
question, and letting it through would send a shrug to the grader.
"""

from __future__ import annotations

from pydantic import Field

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ClippedText,
    ItemInvalid,
    StrictModel,
)

KEY = "scenario"

MIN_WORDS = 6


class Criterion(StrictModel):
    id: str = Field(min_length=1, max_length=40)
    criterion: str = Field(min_length=1, max_length=400)
    weight: float = Field(gt=0.0, le=1.0)


class Payload(BasePayload):
    #: The scenario itself. Required here, unlike the optional BasePayload
    #: stem: without it there is no new situation to reason about.
    stem: str = Field(min_length=1, max_length=4000)
    dictation: bool = True


class Key(BaseKey):
    model_answer: str = Field(min_length=1, max_length=3000)
    rubric: list[Criterion] = Field(min_length=1, max_length=8)
    keywords: list[str] = Field(default_factory=list, max_length=20)


class Answer(BaseAnswer):
    text: ClippedText = ""
    dictated: bool = False


def validate_item(payload: Payload, key: Key) -> None:
    if not key.model_answer.strip():
        raise ItemInvalid("scenario: no model answer")
    ids = [c.id for c in key.rubric]
    if len(set(ids)) != len(ids):
        raise ItemInvalid("scenario: two rubric criteria share an id")
    if sum(c.weight for c in key.rubric) <= 0:
        raise ItemInvalid("scenario: the rubric weights sum to nothing")


def answered(answer: Answer) -> bool:
    return len(answer.text.split()) >= MIN_WORDS
