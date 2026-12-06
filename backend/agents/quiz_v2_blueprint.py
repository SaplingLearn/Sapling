"""Reading a student's own exam into a blueprint (spec §6.8).

"Practice from your files" points at an exam, a homework sheet or a study
guide already in the library and asks: what was ON it? Each question becomes
a row — its type, its concept, what it was worth, what skill it tested, and
a SUMMARY of the stem. Generation then makes twins: the same shape, new
numbers and new context.

**A summary, never the question.** `stem_summary` is what a student needs to
recognise the row on the Blueprint screen ("the one about the drug-X cells"),
and nothing more. Copying the stem out would make the twin a reprint, and
the whole point of a twin is that re-serving someone their own past exam
measures whether they remember that exam.

**It reads; it does not grade and it does not answer.** The model is given
the document text and returns structure. It is never shown an answer key,
and it is never asked which answer was right — a blueprint that carried the
answers would be a leak of the student's own marked paper into a table the
quiz reads from.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field
from pydantic_ai import Agent

from agents._providers import model_for
from agents.deps import SaplingDeps
from services.prompt_safety import INJECTION_GUARD_PROMPT
from services.quiz_v2.catalog import TYPE_KEYS

#: Spec §3.5: one set is a screen a student picked by hand, so a 200-question
#: final is read down to this. Past it the Blueprint screen is a scroll
#: nobody finishes ticking.
MAX_QUESTIONS = 60

#: §6.8: what a summary is for — recognising the row, not reproducing it.
MAX_SUMMARY_CHARS = 120

SourceKind = Literal["exam", "homework", "study_guide"]


class BlueprintQuestion(BaseModel):
    """One question as it appeared on the student's own paper."""

    type: str = Field(
        description=(
            "The quiz type key that best matches how this question was "
            "asked. Use `mc` for multiple choice, `short` for a written "
            "answer, `calc` for a calculation, `steps` for a worked "
            "procedure."
        )
    )
    concept: str = Field(
        description="What the question was about, in the course's own words."
    )
    points: float | None = Field(
        default=None,
        description="What it was worth, if the paper says. Leave out if not.",
    )
    skill: str = Field(
        description=(
            "At most eight words: what the student had to DO — 'identify the "
            "stage', 'balance the equation', 'explain why the rate falls'."
        )
    )
    stem_summary: str = Field(
        description=(
            "At most 20 words describing the question so a student "
            "recognises it in a list. NEVER the question itself, and never "
            "its answer."
        )
    )


class Blueprint(BaseModel):
    questions: list[BlueprintQuestion] = Field(
        default_factory=list,
        description="One entry per question on the paper, in its order.",
    )


_SYSTEM_PROMPT = (
    "You read a student's own exam, homework or study guide and list what was "
    "on it. You are not answering it, grading it or rewriting it.\n\n"
    "For each question give: the quiz type that matches how it was asked, the "
    "concept it tested, what it was worth if the paper says, the skill it "
    "asked for, and a SHORT summary.\n\n"
    "Rules:\n"
    "- The summary is for RECOGNISING the question in a list, at most 20 "
    "words. Never copy the question out, and never include its answer — a "
    "student practises against a new question, not a reprint of this one.\n"
    "- Never state or imply which option was correct, even where the paper "
    "shows it marked.\n"
    "- One entry per question. A question with several parts is ONE entry; "
    "say so in the skill ('three-part calculation').\n"
    "- Skip anything that is not a question: instructions, a cover page, a "
    "formula sheet, a mark scheme.\n"
    f"- At most {MAX_QUESTIONS} questions. Past that, keep the first "
    f"{MAX_QUESTIONS} in the paper's order.\n"
    "- If the text is not an exam, homework or study guide at all, return an "
    "empty list rather than inventing questions from it."
)


def build_agent() -> Agent[SaplingDeps, Blueprint]:
    """One Agent per module (loop spec §8 invariant 12)."""
    return Agent(
        model_for("quiz_v2_blueprint"),
        output_type=Blueprint,
        deps_type=SaplingDeps,
        system_prompt=_SYSTEM_PROMPT + "\n" + INJECTION_GUARD_PROMPT,
        name="quiz_v2_blueprint",
    )


def read_message(text: str, *, kind: str, title: str | None = None) -> str:
    """The user message for one document."""
    lines = [f"This is the student's {kind.replace('_', ' ')}."]
    if title:
        lines.append(f"Title: {title}")
    lines.append("\nText:\n" + text)
    return "\n".join(lines)


def clip(blueprint: Blueprint) -> Blueprint:
    """What is stored, after dropping what the model should not have said.

    Enforced here rather than in the schema because Claude's strict JSON
    cannot hold a `maxItems` or a `maxLength` at decode time (CLAUDE.md), so
    a cap in the schema costs output retries instead of trimming.

    A type the catalog does not have becomes `short`: the question existed on
    the student's paper, and dropping it because the model named a type we do
    not serve would quietly shorten their blueprint. `short` is the honest
    fallback — a written answer is what every question can be asked as.
    """
    kept: list[BlueprintQuestion] = []
    for question in blueprint.questions[:MAX_QUESTIONS]:
        if not question.stem_summary.strip() or not question.concept.strip():
            # A row with nothing to recognise it by is a row a student
            # cannot tick with any confidence.
            continue
        kept.append(
            question.model_copy(
                update={
                    "type": question.type if question.type in TYPE_KEYS else "short",
                    "stem_summary": question.stem_summary.strip()[:MAX_SUMMARY_CHARS],
                    "points": _points(question.points),
                }
            )
        )
    return Blueprint(questions=kept)


def _points(value: float | None) -> float | None:
    """What the question was worth, or None.

    A negative or absurd mark is dropped rather than stored: the Blueprint
    screen shows it to the student, and "worth -4 marks" reads as a bug in
    our reader rather than in their paper.
    """
    if value is None:
        return None
    return value if 0 <= value <= 1000 else None


def twin_brief(question: BlueprintQuestion, *, origin: str) -> str:
    """What the writer is told when it builds the twin (§6.8).

    The ORIGIN is named so the item can say "Twin of Midterm 1, Q4" — a
    student practising from their own exam should be able to see which
    question each one came from.

    The summary goes in; the original stem does not, because we never stored
    it. That is the mechanism that makes a twin a twin rather than a
    reprint.
    """
    lines = [
        f"  twin of: {origin}",
        f"  the original asked the student to: {question.skill}",
        f"  about: {question.concept}",
        f"  recognisable as: {question.stem_summary}",
        "  Write a NEW question of the same type testing the same skill, with "
        "different numbers, context and wording. A student who revised the "
        "original should have to understand it, not remember it.",
    ]
    if question.points:
        lines.append(f"  it was worth {question.points:g} marks")
    return "\n".join(lines)


def origin_label(set_kind: str, position: int, title: str | None = None) -> str:
    """"Midterm 1, Q4" — what the twin's chip reads.

    The document's own title when it has one, because that is what the
    student called it; the kind otherwise, because "study guide, Q4" is
    still better than "source set 3, Q4".
    """
    name = (title or "").strip() or set_kind.replace("_", " ").title()
    return f"{name}, Q{position + 1}"


__all__ = [
    "MAX_QUESTIONS",
    "MAX_SUMMARY_CHARS",
    "Blueprint",
    "BlueprintQuestion",
    "build_agent",
    "clip",
    "origin_label",
    "read_message",
    "twin_brief",
]
