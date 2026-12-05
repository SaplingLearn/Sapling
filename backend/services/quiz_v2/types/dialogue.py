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

from pydantic import Field

from services.quiz_v2.types.base import (
    BaseAnswer,
    BaseKey,
    BasePayload,
    ClippedText,
    ItemInvalid,
    StrictModel,
)

KEY = "dialogue"

MAX_TURNS = 6
MIN_TURNS_TO_FINISH = 1


class Criterion(StrictModel):
    id: str = Field(min_length=1, max_length=40)
    criterion: str = Field(min_length=1, max_length=400)
    weight: float = Field(gt=0.0, le=1.0)


class Turn(StrictModel):
    speaker: str = Field(pattern=r"^(student|persona)$")
    text: ClippedText = Field(min_length=1)


class Payload(BasePayload):
    persona: str = Field(min_length=1, max_length=400)
    opening: str = Field(min_length=1, max_length=1000)
    max_turns: int = Field(default=MAX_TURNS, ge=1, le=MAX_TURNS)


class Key(BaseKey):
    #: The misconception the persona holds; the rubric is about correcting it.
    held_belief: str = Field(min_length=1, max_length=400)
    model_answer: str = Field(min_length=1, max_length=3000)
    rubric: list[Criterion] = Field(min_length=1, max_length=8)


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
