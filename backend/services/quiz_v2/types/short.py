"""`short` — Short answer (spec §4.4).

Deterministic first, AI second. ``accepted`` is the list of phrasings an exact
(normalised) match accepts; only when none matches does the rubric grader run,
with the model answer and the keyword groups. That order matters for cost and
for consistency: the common phrasings are graded identically every time, and
the model is asked only about the ones a human would have to read.

``keywords`` is a list of GROUPS, each an OR: the answer needs one term from
every group. That is how "mentions the enzyme AND the substrate" is expressed
without a rubric.
"""

from __future__ import annotations

from pydantic import Field

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ClippedText,
    ItemInvalid,
)

KEY = "short"


class Payload(BasePayload):
    max_words: int | None = Field(default=None, ge=1, le=200)
    #: Browser speech only (owner decision); the client hides the mic when the
    #: Web Speech API is missing.
    dictation: bool = True


class Key(BaseKey):
    accepted: list[str] = Field(default_factory=list, max_length=20)
    #: Each inner list is an OR group; the answer needs one term from each.
    keywords: list[list[str]] = Field(default_factory=list, max_length=8)
    model_answer: str = Field(min_length=1, max_length=1500)
    rubric: list[str] = Field(default_factory=list, max_length=8)


class Answer(BaseAnswer):
    text: ClippedText = ""
    dictated: bool = False


def validate_item(payload: Payload, key: Key) -> None:
    if not key.model_answer.strip():
        raise ItemInvalid("short: no model answer")
    if any(not group for group in key.keywords):
        raise ItemInvalid("short: an empty keyword group accepts everything")
    if payload.max_words is not None and len(key.model_answer.split()) > payload.max_words * 3:
        # The model answer is a reference, not a ceiling, but one three times
        # the student's word limit means the item asks for more than it allows.
        raise ItemInvalid("short: the model answer is far longer than the word limit")


def answered(answer: Answer) -> bool:
    return bool(answer.text.strip())
