"""`tf` — True or false (spec §4.2).

The simplest type and the one with the known trade-off: a coin flip is right
half the time, so it earns slightly more credit than it should on the ``mc``
channel (spec §8.2, "Known trade-off (accepted)"). It stays because a claim a
student must judge is a real question, and §19.5 measures the gap from data.

The Calculation variant puts a computed claim in the statement ("Each cell has
3.2 pg of DNA after meiosis II"), which is why ``calculation`` is a payload
field: the client labels it, and the checking step recomputes its arithmetic
(spec §6.5 step 2).
"""

from __future__ import annotations

from pydantic import Field

from services.quiz_v2.types.base import BaseAnswer, BaseKey, BasePayload, ItemInvalid

KEY = "tf"


class Payload(BasePayload):
    statement: str = Field(min_length=1, max_length=600)
    calculation: bool = False


class Key(BaseKey):
    value: bool


class Answer(BaseAnswer):
    #: None until the student picks. There is no default: a defaulted False
    #: would submit "false" for a student who answered nothing.
    value: bool | None = None


def validate_item(payload: Payload, key: Key) -> None:
    if not payload.statement.strip():
        raise ItemInvalid("tf statement is blank")
    if payload.statement.strip().endswith("?"):
        # A question has no truth value. The commonest way the writer gets
        # this type wrong is to ask instead of assert.
        raise ItemInvalid("tf statement is a question, not a claim")


def answered(answer: Answer) -> bool:
    return answer.value is not None
