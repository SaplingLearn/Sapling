"""`predict` — Predict & reveal (spec §4.25).

Commit to an outcome, then watch it happen. Mechanically a short multiple
choice; pedagogically different, because the reveal is an animation of the
process rather than a verdict, and committing first is what makes the reveal
stick.

No partial credit: there is one outcome, and half-predicting it is not a
thing.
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
    ItemInvalid,
    check_distinct,
    check_index,
    clip_list,
    clip_prose,
)

KEY = "predict"


class Payload(BasePayload):
    options: Annotated[list[str], clip_list(MAX_OPTIONS, "predict options")] = Field(
        min_length=MIN_OPTIONS, max_length=MAX_OPTIONS)
    #: Which reveal the client plays after Check.
    reveal: str = Field(default="text", pattern=r"^(text|cells|bar|line)$")


class Key(BaseKey):
    correct: int = Field(ge=0)
    #: What the reveal shows. Keyed, not in the payload: it IS the answer.
    reveal_text: Annotated[str, clip_prose(400, "predict reveal_text")] = (
        Field(min_length=1, max_length=400))


class Answer(BaseAnswer):
    selected: int | None = None


def validate_item(payload: Payload, key: Key) -> None:
    check_distinct(payload.options, "predict options")
    check_index(key.correct, len(payload.options), "predict key")
    if not key.reveal_text.strip():
        raise ItemInvalid("predict: nothing to reveal")


def answered(answer: Answer) -> bool:
    return answer.selected is not None
