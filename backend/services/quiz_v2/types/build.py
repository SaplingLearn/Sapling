"""`build` — Build (spec §4.26).

Assemble the statement from blocks, in order. A definition, a formula or a
principle, broken into pieces with decoys mixed in.

Exact sequence, no partial credit: a definition with the right words in the
wrong order is a different claim, and often the opposite one ("the enzyme
binds the substrate" / "the substrate binds the enzyme" is fine; "A causes B"
/ "B causes A" is not). The DECOYS are what make it a question rather than an
ordering exercise — without them the student could assemble by elimination.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ItemInvalid,
    check_distinct,
    check_index,
    clip_list,
)

KEY = "build"

MIN_BLOCKS = 4
MAX_BLOCKS = 10


class Payload(BasePayload):
    #: Shuffled, and including decoys that belong in no correct sequence.
    blocks: Annotated[list[str], clip_list(MAX_BLOCKS, "build blocks")] = Field(
        min_length=MIN_BLOCKS, max_length=MAX_BLOCKS)


class Key(BaseKey):
    #: The correct blocks in order; shorter than `blocks` by the decoys.
    sequence: list[int] = Field(min_length=2, max_length=MAX_BLOCKS)


class Answer(BaseAnswer):
    sequence: list[int] = Field(default_factory=list, max_length=MAX_BLOCKS)


def validate_item(payload: Payload, key: Key) -> None:
    check_distinct(payload.blocks, "build blocks")
    for i in key.sequence:
        check_index(i, len(payload.blocks), "build key")
    if len(set(key.sequence)) != len(key.sequence):
        raise ItemInvalid("build: the key uses a block twice")
    if len(key.sequence) == len(payload.blocks):
        # Without a decoy the student can assemble by elimination.
        raise ItemInvalid("build: every block is in the answer, so there are no decoys")


def answered(answer: Answer) -> bool:
    return bool(answer.sequence)
