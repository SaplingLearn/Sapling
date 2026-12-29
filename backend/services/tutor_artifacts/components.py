"""The artifact components the Tutor may make in a conversation, in one place
(docs/design/tutor-artifacts-in-chat.md).

An artifact is a component the app designs and renders; the model only
CHOOSES one of these and fills its config, never free-form markup. Each entry
names:

- `kind`: the id the frontend renders by; its `label` and `hidden_by` are the
  kind's own, read from `kinds.KINDS` (the one registry of kinds);
- `asks`: what the student asks for to get it, as the chooser
  (`agents/artifact_request.py`) reads it;
- `config`: the Pydantic schema of what a `tutor_artifacts` row of it holds
  (the lesson bodies of `models/tutor_artifact.py`, or a reference);
- `make`: the existing maker it runs (never a second generator);
- `limit`: the per-student abuse budget of that feature, charged as well as
  the in-chat one (`abuse_limits.TUTOR_ARTIFACT`).

A study guide (`guide`) is made by the Study guide section's own maker
(`guides.make_guide`): a normal `study_guides` row that Study lists too.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Callable

from pydantic import BaseModel

from models.tutor_artifact import BODIES, REFS
from services import abuse_limits
from services.request_limits import AbuseLimit
from services.tutor_artifacts import kinds


@dataclass(frozen=True)
class MakeRequest:
    """What a maker is given: the student, the course and session of the
    conversation, the topic (the course concept's name when it names one), the
    course concept it resolved, and the student's message that asked for it
    (what exactly they want: "convert -37", read by the lesson writer).
    `asked` is the topic they named, before it was matched to a concept: ""
    when they named none (`topic` is then the conversation's concept)."""

    user_id: str
    course_id: str
    session_id: str | None
    topic: str
    concept: tuple[str, str] | None = None  # (graph node id, concept name)
    request: str = ""
    asked: str = ""


@dataclass(frozen=True)
class Component:
    kind: str
    asks: str
    config: type[BaseModel]
    make: Callable[[MakeRequest], dict]
    limit: AbuseLimit | None = None
    #: The maker needs one of the course's concepts (it is made ON it).
    needs_concept: bool = False
    #: The maker needs a topic (a study guide with none is for the whole
    #: course, so it needs none).
    needs_topic: bool = True

    @property
    def label(self) -> str:
        return kinds.KINDS[self.kind].label

    @property
    def hidden_by(self) -> str | None:
        return kinds.KINDS[self.kind].hidden_by


def _lesson(kind: str) -> Callable[[MakeRequest], dict]:
    def make(req: MakeRequest) -> dict:
        from services.tutor_artifacts.generation import make_artifact

        return make_artifact(req.user_id, course_id=req.course_id, kind=kind, topic=req.topic,
                             session_id=req.session_id, request=req.request, asked=req.asked)

    return make


def _flashcards(req: MakeRequest) -> dict:
    from services.tutor_artifacts.references import make_flashcards

    return make_flashcards(req)


def _practice(req: MakeRequest) -> dict:
    from services.tutor_artifacts.references import make_practice

    return make_practice(req)


def _guide(req: MakeRequest) -> dict:
    from services.tutor_artifacts.guides import make_guide

    return make_guide(req)


REGISTRY: dict[str, Component] = {c.kind: c for c in (
    Component(
        "sheet",
        "one page to revise from for an exam: takeaways, a comparison, the usual traps "
        "(\"cheat sheet\", \"summary sheet\", \"one-pager\", \"put together a one-page summary\", "
        "\"a summary to review\")",
        BODIES["sheet"], _lesson("sheet"),
    ),
    Component(
        "example",
        "one problem from the course solved a step at a time (\"a worked example\", "
        "\"solve one for me step by step\", \"work through an example of converting 13\", "
        "\"show me an example\", \"can you do an example\")",
        BODIES["example"], _lesson("example"),
    ),
    Component(
        "trace",
        "a short piece of code or a procedure run one step at a time with what changes at each "
        "step (\"walk me through how merge sort runs\", \"trace fact(3)\", \"step through it\")",
        BODIES["trace"], _lesson("trace"),
    ),
    Component(
        "diagram",
        "a picture of a structure or of values changing, stepped through, alone or side by side "
        "with another (\"draw a diagram\", \"show me a picture of a queue\", \"show me visually how "
        "it counts up\", \"visualize it\", \"sketch it\")",
        BODIES["diagram"], _lesson("diagram"),
    ),
    Component(
        "flashcards",
        "a few question-and-answer cards to flip and rate right in the chat, kept in their "
        "Flashcards (\"flashcards for X\", \"make me cards\")",
        REFS["flashcards"], _flashcards, limit=abuse_limits.FLASHCARD_GENERATE,
    ),
    Component(
        "practice",
        "a short quiz on one course concept, answered right in the chat and saved to Quiz "
        "(\"quiz me on X\", \"practice questions on X\", \"test me\", \"drill me on X\")",
        REFS["practice"], _practice, needs_concept=True,
    ),
    Component(
        "guide",
        "a full study guide for a course, an exam or one topic (\"make me a study guide\")",
        # the Study guide section's own limits are charged by its maker
        REFS["guide"], _guide, needs_topic=False,
    ),
)}

def component(kind: str | None) -> Component | None:
    return REGISTRY.get(kind) if kind else None


def label(kind: str) -> str:
    return kinds.label(kind)


def hidden(entry: Component, user_id: str) -> bool:
    """Whether the component's feature is hidden from this student
    (`kinds.hidden`: its nav flag on; an unreadable flag hides nothing)."""
    return kinds.hidden(entry.kind, user_id)


def available(user_id: str) -> list[Component]:
    """The components this student may be offered, in the registry's order."""
    off = kinds.hidden_kinds(user_id)
    return [c for c in REGISTRY.values() if c.kind not in off]
