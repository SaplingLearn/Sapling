"""`connect` — Connect (spec §4.12).

Match each item on the left to one on the right. The right column is served
SHUFFLED, so the key is the permutation that undoes the shuffle: ``pairs[i]``
is the right-hand index that belongs with left item ``i``.

Credit is right/len, and half or more is partial. A student who gets three of
four pairs knows the relation and slipped once; marking that wrong would
teach them nothing.

The item is refused when two left entries have the same meaning, because then
two different answers are both right and the key only names one.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ItemInvalid,
    JsonIntKeys,
    check_distinct,
    check_index,
)

KEY = "connect"

MIN_PAIRS = 3
MAX_PAIRS = 8


class Payload(BasePayload):
    left: list[str] = Field(min_length=MIN_PAIRS, max_length=MAX_PAIRS)
    #: Already shuffled when it is stored, so the order the student sees is
    #: the order in the payload and the key is read against it.
    right: list[str] = Field(min_length=MIN_PAIRS, max_length=MAX_PAIRS)


class Key(BaseKey):
    #: pairs[i] is the index in `right` that belongs with left[i].
    pairs: list[int] = Field(min_length=MIN_PAIRS, max_length=MAX_PAIRS)


class Answer(BaseAnswer):
    #: left index -> right index. Partial by nature: a student can match some.
    pairs: Annotated[dict[int, int], JsonIntKeys] = Field(default_factory=dict)


def validate_item(payload: Payload, key: Key) -> None:
    check_distinct(payload.left, "connect left")
    check_distinct(payload.right, "connect right")
    if len(payload.left) != len(payload.right):
        raise ItemInvalid("connect: the two columns are different lengths")
    if len(key.pairs) != len(payload.left):
        raise ItemInvalid("connect: one key entry per left item")
    for i in key.pairs:
        check_index(i, len(payload.right), "connect key")
    if len(set(key.pairs)) != len(key.pairs):
        raise ItemInvalid("connect: two left items point at the same right item")


def answered(answer: Answer) -> bool:
    return bool(answer.pairs)
