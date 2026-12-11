"""`design` — Design a study (spec §4.7).

Not "describe an experiment" but "fill the roles": which variable is the
independent one, which is dependent, what is the control, what is held
constant, what is the hypothesis, what is the sample. Each role is a choice,
so the whole type is deterministic and credit is right/roles.

Naming the roles rather than grading prose is what makes this a two-minute
question instead of a ten-minute essay, and it is what lets the feedback say
exactly which role the student mixed up.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field, model_validator

from services.quiz_v2.types.base import (
    MAX_OPTIONS,
    MIN_OPTIONS,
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

KEY = "design"

ROLES = ("iv", "dv", "control", "constants", "hypothesis", "sample")


class Role(StrictModel):
    key: str = Field(pattern=r"^(iv|dv|control|constants|hypothesis|sample)$")
    prompt: Annotated[str, clip_prose(300, "design role prompt")] = (
        Field(min_length=1, max_length=300))
    options: Annotated[list[str], clip_list(MAX_OPTIONS, "design role options")] = Field(
        min_length=MIN_OPTIONS, max_length=MAX_OPTIONS)


class Payload(BasePayload):
    roles: list[Role] = Field(min_length=2, max_length=len(ROLES))

    @model_validator(mode="after")
    def _each_role_once(self):
        keys = [r.key for r in self.roles]
        if len(set(keys)) != len(keys):
            raise ValueError("a role is asked twice")
        return self


class Key(BaseKey):
    roles: dict[str, int] = Field(min_length=1)


class Answer(BaseAnswer):
    roles: dict[str, int] = Field(default_factory=dict)


def validate_item(payload: Payload, key: Key) -> None:
    shown = {r.key: r for r in payload.roles}
    missing = set(shown) - set(key.roles)
    if missing:
        raise ItemInvalid(f"design: no key for role(s) {sorted(missing)}")
    extra = set(key.roles) - set(shown)
    if extra:
        raise ItemInvalid(f"design: key names role(s) that are not shown: {sorted(extra)}")
    for name, index in key.roles.items():
        check_distinct(shown[name].options, f"design {name} options")
        check_index(index, len(shown[name].options), f"design {name} key")


def answered(answer: Answer) -> bool:
    return bool(answer.roles)
