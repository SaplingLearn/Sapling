"""`sort` — Sort (spec §4.19).

Drop each item into a bucket. The cheapest way to test a category boundary,
and the type that most often reveals a confusion: a student who puts every
meiosis-only feature in the mitosis bucket has one misconception, not six
mistakes.

Credit is per item, so the feedback can name exactly which ones moved.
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

KEY = "sort"

MIN_BUCKETS = 2
MAX_BUCKETS = 4
MIN_ITEMS = 4
MAX_ITEMS = 12


class Payload(BasePayload):
    buckets: list[str] = Field(min_length=MIN_BUCKETS, max_length=MAX_BUCKETS)
    #: Already shuffled when stored.
    items: Annotated[list[str], clip_list(MAX_ITEMS, "sort items")] = Field(
        min_length=MIN_ITEMS, max_length=MAX_ITEMS)


class Key(BaseKey):
    #: bucket_of[i] is the bucket index item i belongs in.
    bucket_of: Annotated[list[int], clip_list(MAX_ITEMS, "sort bucket_of")] = Field(
        min_length=MIN_ITEMS, max_length=MAX_ITEMS)


class Answer(BaseAnswer):
    #: item index -> bucket index, for the items placed so far.
    bucket_of: Annotated[dict[int, int], JsonIntKeys] = Field(default_factory=dict)


def validate_item(payload: Payload, key: Key) -> None:
    check_distinct(payload.buckets, "sort buckets")
    check_distinct(payload.items, "sort items")
    if len(key.bucket_of) != len(payload.items):
        raise ItemInvalid("sort: the key does not place every item")
    for b in key.bucket_of:
        check_index(b, len(payload.buckets), "sort key")
    if len(set(key.bucket_of)) < len(payload.buckets):
        # An empty bucket is a free elimination and usually a writer slip.
        raise ItemInvalid("sort: a bucket has no items")


def answered(answer: Answer) -> bool:
    return bool(answer.bucket_of)
