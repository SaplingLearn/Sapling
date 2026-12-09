"""`case` — Case study (spec §4.10).

One situation, several linked sub-questions, some choices and some written.
The longest type in the exam-style group and the one that most resembles a
real exam question.

Mixed grading: the choice parts are deterministic, a written part goes to the
rubric grader, and credit is the mean of the parts. Each part is its own
observation (spec §8.2), carrying ``part_of = n`` so the whole item is worth
about one full observation rather than n of them — answering five parts of one
case is not five independent pieces of evidence.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field

from services.quiz_v2.types.base import (
    MAX_OPTIONS,
    MAX_STEM_CHARS,
    MIN_OPTIONS,
    BaseAnswer,
    BaseKey,
    BasePayload,
    ClippedText,
    ItemInvalid,
    JsonIntKeys,
    StrictModel,
    check_distinct,
    check_index,
    clamp,
    clip_list,
    clip_prose,
)

KEY = "case"

MAX_PARTS = 5


class ChoicePart(StrictModel):
    prompt: Annotated[str, clip_prose(400, "case part prompt")] = (
        Field(min_length=1, max_length=400))
    options: Annotated[list[str], clip_list(MAX_OPTIONS, "case part options")] = Field(
        min_length=MIN_OPTIONS, max_length=MAX_OPTIONS)


class WrittenPart(StrictModel):
    prompt: Annotated[str, clip_prose(400, "case part prompt")] = (
        Field(min_length=1, max_length=400))
    written: bool = True
    max_words: Annotated[
        int, Field(ge=1, le=200), clamp(1, 200, "case max_words"),
    ] | None = None


class ChoiceKey(StrictModel):
    correct: int = Field(ge=0)


class WrittenKey(StrictModel):
    model_answer: Annotated[str, clip_prose(1500, "case model_answer")] = Field(
        min_length=1, max_length=1500)
    keywords: Annotated[list[list[str]], clip_list(8, "case keywords")] = Field(
        default_factory=list, max_length=8)


class Payload(BasePayload):
    stem: Annotated[str, clip_prose(MAX_STEM_CHARS, "case stem")] = Field(
        min_length=1, max_length=MAX_STEM_CHARS)
    parts: Annotated[list[ChoicePart | WrittenPart], clip_list(MAX_PARTS, "case parts")] = Field(
        min_length=2, max_length=MAX_PARTS)


class Key(BaseKey):
    parts: Annotated[list[ChoiceKey | WrittenKey], clip_list(MAX_PARTS, "case key parts")] = Field(
        min_length=2, max_length=MAX_PARTS)


class Answer(BaseAnswer):
    #: part index -> an option index (choice) or the text (written).
    parts: Annotated[dict[int, int | ClippedText], JsonIntKeys] = Field(
        default_factory=dict)


def validate_item(payload: Payload, key: Key) -> None:
    if len(key.parts) != len(payload.parts):
        raise ItemInvalid("case: one key per part")
    for i, (part, part_key) in enumerate(zip(payload.parts, key.parts, strict=True)):
        if isinstance(part, ChoicePart):
            if not isinstance(part_key, ChoiceKey):
                raise ItemInvalid(f"case part {i}: a choice part needs a choice key")
            check_distinct(part.options, f"case part {i} options")
            check_index(part_key.correct, len(part.options), f"case part {i} key")
        elif not isinstance(part_key, WrittenKey):
            raise ItemInvalid(f"case part {i}: a written part needs a model answer")


def answered(answer: Answer) -> bool:
    """Every part. A case is one question in pieces; grading it half-done
    would mark the unanswered pieces wrong."""
    return bool(answer.parts)
