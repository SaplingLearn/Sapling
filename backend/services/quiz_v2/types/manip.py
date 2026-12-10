"""`manip` — Manipulate (spec §4.24).

Move a control and predict what happens. A slider with named stops; the
student picks the stop that produces the described outcome.

The simulated RESULT is hidden until feedback. That is the whole design: a
control that showed its effect live would be a toy, not a question — the
student would hunt for the answer instead of reasoning to it. The reveal after
Check is what makes it teach.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ItemInvalid,
    StrictModel,
    check_distinct,
    check_index,
    clip_list,
    clip_prose,
)

KEY = "manip"


class Control(StrictModel):
    kind: str = Field(pattern=r"^slider$")
    label: Annotated[str, clip_prose(120, "manip control label")] = (
        Field(min_length=1, max_length=120))
    stops: Annotated[list[str], clip_list(8, "manip stops")] = Field(min_length=2, max_length=8)


class Payload(BasePayload):
    control: Control
    #: How the client draws the outcome once it is revealed.
    render: str = Field(pattern=r"^(cells|bar|line|text)$")


class Key(BaseKey):
    stop: int = Field(ge=0)
    #: The outcome, revealed with the feedback. In the key, not the payload:
    #: showing it before the answer would give the question away.
    outcome: Annotated[str, clip_prose(400, "manip outcome")] = Field(min_length=1, max_length=400)


class Answer(BaseAnswer):
    stop: int | None = None


def validate_item(payload: Payload, key: Key) -> None:
    check_distinct(payload.control.stops, "manip stops")
    check_index(key.stop, len(payload.control.stops), "manip key")
    if not key.outcome.strip():
        raise ItemInvalid("manip: nothing to reveal")


def answered(answer: Answer) -> bool:
    return answer.stop is not None
