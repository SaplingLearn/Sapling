"""`dialogue` — Dialogue (spec §4.15).

A persona states a misconception and the student argues them out of it, up to
six turns. The only conversational type, capped at one per session: two in a
sitting is a different product.

Graded over the WHOLE transcript at Finish, never turn by turn, against one
rubric: did the student correct the misconception, accurately, with a reason.
Turns before Finish are not evidence (learning-loop invariant 2) — they are
the student thinking out loud, and grading them would reward talking.

The persona's opening line is leak-checked against the key before it is shown
(invariant 6): a persona that states the correction is not a question.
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
    StrictModel,
    clamp,
    clip_list,
    clip_prose,
)

KEY = "dialogue"

MAX_TURNS = 6
MIN_TURNS_TO_FINISH = 1


class Criterion(StrictModel):
    id: str = Field(min_length=1, max_length=40)
    criterion: Annotated[str, clip_prose(400, "dialogue criterion")] = (
        Field(min_length=1, max_length=400))
    weight: Annotated[float, clamp(None, 1.0, "dialogue weight")] = Field(gt=0.0, le=1.0)


class Turn(StrictModel):
    speaker: str = Field(pattern=r"^(student|persona)$")
    text: ClippedText = Field(min_length=1)


class Payload(BasePayload):
    persona: Annotated[str, clip_prose(400, "dialogue persona")] = (
        Field(min_length=1, max_length=400))
    opening: Annotated[str, clip_prose(1000, "dialogue opening")] = (
        Field(min_length=1, max_length=1000))
    max_turns: Annotated[int, clamp(1, MAX_TURNS, "dialogue max_turns")] = Field(
        default=MAX_TURNS, ge=1, le=MAX_TURNS)


class Key(BaseKey):
    #: The misconception the persona holds; the rubric is about correcting it.
    held_belief: Annotated[str, clip_prose(400, "dialogue held_belief")] = (
        Field(min_length=1, max_length=400))
    model_answer: Annotated[str, clip_prose(3000, "dialogue model_answer")] = Field(
        min_length=1, max_length=3000)
    rubric: Annotated[list[Criterion], clip_list(8, "dialogue rubric")] = (
        Field(min_length=1, max_length=8))


class Answer(BaseAnswer):
    transcript: list[Turn] = Field(default_factory=list, max_length=MAX_TURNS * 2)

    @property
    def student_turns(self) -> int:
        return sum(1 for t in self.transcript if t.speaker == "student")

    @property
    def text(self) -> str:
        """The whole conversation as one string, for the rubric grader."""
        return "\n".join(f"{turn.speaker}: {turn.text}" for turn in self.transcript)


def validate_item(payload: Payload, key: Key) -> None:
    if not key.held_belief.strip():
        raise ItemInvalid("dialogue: the persona holds no stated belief")
    ids = [c.id for c in key.rubric]
    if len(set(ids)) != len(ids):
        raise ItemInvalid("dialogue: two rubric criteria share an id")


def answered(answer: Answer) -> bool:
    """Finish enables after one student turn (spec §4.15)."""
    return answer.student_turns >= MIN_TURNS_TO_FINISH
