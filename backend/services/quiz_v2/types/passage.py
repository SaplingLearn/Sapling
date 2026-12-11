"""`passage` — Passage & sources (spec §4.6).

A 150-400 word passage in 2-4 paragraphs, then parts about it. One part kind
is a plain choice; the other asks the student to POINT at the sentence that
supports the answer, which is why the passage is stored as a list of sentences
rather than one blob: the answer to an evidence part is an index into it.

``also_accept`` is the half-credit case — a sentence that supports the claim
but is not the best one. Best sentence 1.0, acceptable sentence 0.5, anything
else 0.

Layout is the simulation's (spec §10.4): passage left, parts right, each
column scrolls, the page does not.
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
    JsonIntKeys,
    StrictModel,
    check_distinct,
    check_index,
    clip_list,
    clip_prose,
)

KEY = "passage"

MAX_PARTS = 4
MIN_WORDS = 150
MAX_WORDS = 400

#: Said to the writer beside the shape. The word range is checked by code,
#: not by the schema, so the shape alone never mentioned it: the real
#: writer handed back 95 words and the item was dropped.
#: The target is stated inside the band, not as the band: asked for "150 to
#: 400" the writer aims at the floor (166 words in one real run, refused in
#: another), and a passage a few words short is a whole long-form item lost.
WRITER_RULES = (
    f"the sentences together make a passage of {MIN_WORDS + 60} to "
    f"{MAX_WORDS - 60} words (refused under {MIN_WORDS} or over {MAX_WORDS}), "
    "in 2 to 4 paragraphs"
)


class ChoicePart(StrictModel):
    kind: str = Field(pattern=r"^choice$")
    prompt: Annotated[str, clip_prose(400, "passage part prompt")] = (
        Field(min_length=1, max_length=400))
    options: Annotated[list[str], clip_list(MAX_OPTIONS, "passage part options")] = Field(
        min_length=MIN_OPTIONS, max_length=MAX_OPTIONS)


class EvidencePart(StrictModel):
    kind: str = Field(pattern=r"^evidence$")
    prompt: Annotated[str, clip_prose(400, "passage part prompt")] = (
        Field(min_length=1, max_length=400))


class ChoiceKey(StrictModel):
    correct: int = Field(ge=0)


class EvidenceKey(StrictModel):
    sentence: int = Field(ge=0)
    also_accept: Annotated[list[int], clip_list(4, "passage also_accept")] = Field(
        default_factory=list, max_length=4)


class Payload(BasePayload):
    source_label: Annotated[str, clip_prose(200, "passage source_label")] = Field(
        min_length=1, max_length=200)
    sentences: list[str] = Field(min_length=3, max_length=60)
    #: Indices into `sentences` where a paragraph starts; 0 is implied.
    paragraph_starts: Annotated[list[int], clip_list(8, "passage paragraph_starts")] = Field(
        default_factory=list, max_length=8)
    parts: Annotated[
        list[ChoicePart | EvidencePart], clip_list(MAX_PARTS, "passage parts"),
    ] = Field(
        min_length=1, max_length=MAX_PARTS)

    @property
    def word_count(self) -> int:
        return sum(len(s.split()) for s in self.sentences)


class Key(BaseKey):
    parts: Annotated[
        list[ChoiceKey | EvidenceKey], clip_list(MAX_PARTS, "passage key parts"),
    ] = Field(
        min_length=1, max_length=MAX_PARTS)


class Answer(BaseAnswer):
    #: part index -> option index (choice) or sentence index (evidence).
    parts: Annotated[dict[int, int], JsonIntKeys] = Field(default_factory=dict)


def validate_item(payload: Payload, key: Key) -> None:
    if len(key.parts) != len(payload.parts):
        raise ItemInvalid("passage: one key per part")
    words = payload.word_count
    if not MIN_WORDS <= words <= MAX_WORDS:
        raise ItemInvalid(f"passage: {words} words, expected {MIN_WORDS}..{MAX_WORDS}")
    for start in payload.paragraph_starts:
        check_index(start, len(payload.sentences), "passage paragraph start")
    for i, (part, part_key) in enumerate(zip(payload.parts, key.parts, strict=True)):
        if isinstance(part, ChoicePart):
            if not isinstance(part_key, ChoiceKey):
                raise ItemInvalid(f"passage part {i}: a choice part needs a choice key")
            check_distinct(part.options, f"passage part {i} options")
            check_index(part_key.correct, len(part.options), f"passage part {i} key")
        else:
            if not isinstance(part_key, EvidenceKey):
                raise ItemInvalid(f"passage part {i}: an evidence part needs a sentence key")
            check_index(part_key.sentence, len(payload.sentences), f"passage part {i} key")
            for also in part_key.also_accept:
                check_index(also, len(payload.sentences), f"passage part {i} also_accept")
            if part_key.sentence in part_key.also_accept:
                raise ItemInvalid(
                    f"passage part {i}: the best sentence is also a half-credit one"
                )


def answered(answer: Answer) -> bool:
    return bool(answer.parts)
