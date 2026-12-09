"""`highlight` — Highlight (spec §4.20).

Select the parts of a text that answer the prompt. Material-only (§16.2):
there is nothing to highlight without a source text, and inventing one would
make this a reading-comprehension question about fiction.

Graded by F1 over the selected spans — precision and recall together, because
selecting everything would score perfectly on recall alone, and selecting one
right sentence would score perfectly on precision alone. F1 = 1 is correct,
0.5 or more is partial.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field, model_validator

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ItemInvalid,
    check_index,
    clip_list,
)

KEY = "highlight"


class Payload(BasePayload):
    #: One of the two, never both: whole sentences, or tokens for a
    #: finer-grained selection.
    sentences: Annotated[list[str], clip_list(40, "highlight sentences")] = Field(
        default_factory=list, max_length=40)
    tokens: Annotated[list[str], clip_list(300, "highlight tokens")] = Field(
        default_factory=list, max_length=300)

    @model_validator(mode="after")
    def _one_granularity(self):
        if bool(self.sentences) == bool(self.tokens):
            raise ValueError("a highlight item selects sentences or tokens, not both")
        return self

    @property
    def units(self) -> list[str]:
        return self.sentences or self.tokens


class Key(BaseKey):
    spans: list[int] = Field(min_length=1, max_length=40)


class Answer(BaseAnswer):
    spans: list[int] = Field(default_factory=list, max_length=300)


def validate_item(payload: Payload, key: Key) -> None:
    size = len(payload.units)
    for i in key.spans:
        check_index(i, size, "highlight key")
    if len(set(key.spans)) != len(key.spans):
        raise ItemInvalid("highlight: the key names a span twice")
    if len(key.spans) == size:
        # "Highlight everything" is not a question.
        raise ItemInvalid("highlight: the key is the whole text")


def answered(answer: Answer) -> bool:
    return bool(answer.spans)
