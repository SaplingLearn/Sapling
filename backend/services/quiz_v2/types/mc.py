"""`mc` — Multiple choice (spec §4.1).

Two shapes under one type, because they are one question to the student and
one row in the table: single-answer, and "Select all that apply" (`mc.multi`).
The variant that matters for grading is ``multi``, which is in the payload
because the client must know whether to draw radios or checkboxes.

Evidence channel: ``mc`` for the single form, ``mc_reasoned`` for multi
(spec §8.2) — picking every right option and no wrong one is much harder to
guess than picking one of four.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field, field_validator, model_validator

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
)

KEY = "mc"


class Payload(BasePayload):
    options: Annotated[list[str], clip_list(MAX_OPTIONS, "mc options")] = Field(
        min_length=MIN_OPTIONS, max_length=MAX_OPTIONS)
    #: "Select all that apply". Drives radios vs checkboxes, and the channel.
    multi: bool = False
    #: Spec §4: the Calculation preset words an MC as a computed claim.
    calculation: bool = False

    @field_validator("options")
    @classmethod
    def _options_are_not_blank(cls, options):
        if any(not o.strip() for o in options):
            raise ValueError("an option is blank")
        return options


class Key(BaseKey):
    #: One index, or the full set for multi. Always a list on the wire so the
    #: grader has one shape to read; `single_correct` names the one.
    correct: list[int] = Field(min_length=1, max_length=MAX_OPTIONS)
    #: Per-option misconception tags (spec §5.5), indexed like `options`.
    #: A distractor with no tag is an empty string.
    distractor_misconceptions: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def _correct_is_a_set(self):
        if len(set(self.correct)) != len(self.correct):
            raise ValueError("the key names an option twice")
        return self

    @property
    def single_correct(self) -> int:
        return self.correct[0]


class Answer(BaseAnswer):
    selected: list[int] = Field(default_factory=list, max_length=MAX_OPTIONS)

    @model_validator(mode="after")
    def _selection_is_a_set(self):
        if len(set(self.selected)) != len(self.selected):
            raise ValueError("an option is selected twice")
        return self


def validate_item(payload: Payload, key: Key) -> None:
    check_distinct(payload.options, "mc options")
    for i in key.correct:
        check_index(i, len(payload.options), "mc key")
    if not payload.multi and len(key.correct) != 1:
        raise ItemInvalid("a single-answer mc names more than one correct option")
    if payload.multi and len(key.correct) == len(payload.options):
        # Every option correct is not a question; it is a reading exercise,
        # and it makes the partial-credit formula degenerate.
        raise ItemInvalid("a multi-select mc marks every option correct")
    # NOT validated for length, deliberately. The grader indexes these by
    # the OPTION the student picked, so a list of the wrong length cannot be
    # mapped — but it is an optional §5.5 analytics field, and throwing away
    # a good question over it is the worse trade. `tags_by_option` below
    # ignores a list it cannot trust, so a wrong length costs the tags and
    # nothing else.


def tags_by_option(payload: Payload, key: Key) -> list[str]:
    """The per-option misconception tags, or none when they cannot be mapped.

    The field is named for distractors and a model reasonably writes one
    entry per WRONG option; the grader reads them by the chosen option's
    index. Those disagree, and guessing between them would record one
    student's misconception under another option's name — which is worse
    than recording nothing, because it is wrong rather than missing.
    """
    tags = list(key.distractor_misconceptions or [])
    return tags if len(tags) == len(payload.options) else []


def answered(answer: Answer) -> bool:
    """Spec §9.2: Check lights up once something is selected. For multi that
    is one box, not all of them — deciding how many is part of the answer."""
    return bool(answer.selected)
