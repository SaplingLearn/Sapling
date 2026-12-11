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
    clip_list,
)

KEY = "connect"

MIN_PAIRS = 3
MAX_PAIRS = 8

#: Said to the writer beside the shape. The two lists look independent, and
#: the real writer added a spare entry to the right-hand one as a decoy;
#: the columns must pair off exactly, so the whole item was dropped.
WRITER_RULES = (
    "left and right are the same length and pair off exactly: every right "
    "entry is the match of one left entry, with no spare entries, and "
    "pairs[i] is the index in right that belongs with left[i]"
)


class Payload(BasePayload):
    left: Annotated[list[str], clip_list(MAX_PAIRS, "connect left")] = Field(
        min_length=MIN_PAIRS, max_length=MAX_PAIRS)
    #: Already shuffled when it is stored, so the order the student sees is
    #: the order in the payload and the key is read against it.
    right: Annotated[list[str], clip_list(MAX_PAIRS, "connect right")] = Field(
        min_length=MIN_PAIRS, max_length=MAX_PAIRS)


class Key(BaseKey):
    #: pairs[i] is the index in `right` that belongs with left[i].
    pairs: Annotated[list[int], clip_list(MAX_PAIRS, "connect pairs")] = Field(
        min_length=MIN_PAIRS, max_length=MAX_PAIRS)


class Answer(BaseAnswer):
    #: left index -> right index. Partial by nature: a student can match some.
    pairs: Annotated[dict[int, int], JsonIntKeys] = Field(default_factory=dict)


def repair(payload: dict, key: dict) -> tuple[dict, dict]:
    """Spare right-hand entries no pair uses are removed.

    A writer that adds a decoy to the right column has written every pair
    correctly and one line too many. The pairs say which entries are
    matches, so the others can go and the key be renumbered, and nothing a
    student is asked changes. Only when the key is whole: one distinct,
    in-range entry per left item.
    """
    left, right, pairs = payload.get("left"), payload.get("right"), key.get("pairs")
    if not (isinstance(left, list) and isinstance(right, list) and isinstance(pairs, list)):
        return payload, key
    whole = (
        len(right) > len(left) == len(pairs) == len(set(map(str, pairs)))
        and all(isinstance(p, int) and not isinstance(p, bool) and 0 <= p < len(right)
                for p in pairs)
    )
    if not whole:
        return payload, key
    kept = [index for index in range(len(right)) if index in set(pairs)]
    moved = {old: new for new, old in enumerate(kept)}
    return ({**payload, "right": [right[index] for index in kept]},
            {**key, "pairs": [moved[p] for p in pairs]})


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
