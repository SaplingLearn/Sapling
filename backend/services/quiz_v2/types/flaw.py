"""`flaw` — Spot the flaw (spec §4.14).

A worked solution or an argument, line by line, one of them wrong. The student
names the line and says what is wrong with it.

Half credit is the whole design: finding the broken line is most of the skill,
and explaining the break is the rest. Right line + accepted fix = 1.0; right
line + rejected fix = 0.5; wrong line = 0, because a fix for a line that was
not broken is not a fix.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ClippedText,
    ItemInvalid,
    check_index,
    clip_list,
    clip_prose,
)

KEY = "flaw"

MIN_LINES = 3
MAX_LINES = 12


class Payload(BasePayload):
    lines: Annotated[list[str], clip_list(MAX_LINES, "flaw lines")] = Field(
        min_length=MIN_LINES, max_length=MAX_LINES)


class Key(BaseKey):
    wrong_line: int = Field(ge=0)
    fix_model: Annotated[str, clip_prose(1000, "flaw fix_model")] = (
        Field(min_length=1, max_length=1000))
    fix_keywords: Annotated[list[list[str]], clip_list(6, "flaw fix_keywords")] = Field(
        default_factory=list, max_length=6)


class Answer(BaseAnswer):
    line: int | None = None
    fix: ClippedText = ""


def validate_item(payload: Payload, key: Key) -> None:
    check_index(key.wrong_line, len(payload.lines), "flaw key")
    if not key.fix_model.strip():
        raise ItemInvalid("flaw: no model fix")
    if any(not line.strip() for line in payload.lines):
        raise ItemInvalid("flaw: a line is blank")


def answered(answer: Answer) -> bool:
    """The line alone is enough. A student who can point at the broken line
    but cannot say why has earned the 0.5, and should be able to submit it."""
    return answer.line is not None
