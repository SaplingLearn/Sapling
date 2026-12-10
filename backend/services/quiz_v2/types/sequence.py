"""`sequence` — Sequence, and its rank variant (spec §4.17).

Put them in order. Two variants, one type: ``sequence.time`` is a process in
the order it happens, ``sequence.rank`` is an ordering by amount ("most
variation first"). They grade identically; only the prompt differs.

Credit is Kendall-based: 1 minus the share of pairs in the wrong relative
order. A student who swaps two adjacent stages of a ten-stage process has one
discordant pair out of forty-five and keeps almost all the credit, which is
the right answer — they know the process.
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

KEY = "sequence"

MIN_ITEMS = 3
MAX_ITEMS = 10


class Payload(BasePayload):
    #: Already shuffled when stored: what the student sees is this order.
    items: Annotated[list[str], clip_list(MAX_ITEMS, "sequence items")] = Field(
        min_length=MIN_ITEMS, max_length=MAX_ITEMS)
    #: True for the rank variant; the prompt says "most ... first".
    rank: bool = False


class Key(BaseKey):
    #: The correct order, as indices into `items`.
    order: Annotated[list[int], clip_list(MAX_ITEMS, "sequence order")] = Field(
        min_length=MIN_ITEMS, max_length=MAX_ITEMS)


class Answer(BaseAnswer):
    order: list[int] = Field(default_factory=list, max_length=MAX_ITEMS)


def validate_item(payload: Payload, key: Key) -> None:
    check_distinct(payload.items, "sequence items")
    if len(key.order) != len(payload.items):
        raise ItemInvalid("sequence: the key does not order every item")
    for i in key.order:
        check_index(i, len(payload.items), "sequence key")
    if len(set(key.order)) != len(key.order):
        raise ItemInvalid("sequence: the key places an item twice")


def answered(answer: Answer) -> bool:
    """Any arrangement counts: the list starts in some order, so Check is on
    as soon as the student has moved anything into a full ordering."""
    return bool(answer.order)
