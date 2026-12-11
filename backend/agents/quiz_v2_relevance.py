"""Which retrieved passages are about the concept (spec §6.2 step 2).

Retrieval ranks a student's material by embedding similarity, which says
a passage is NEAR a concept: the slide that lists it in a table of
contents scores close to the slide that teaches it. A question is only
written "from your material" when at least two passages actually teach
the concept, and this agent is what says so.

One call per concept, over the handful of passages retrieved for it. The
spec asks for one call for a whole session; a session's passages are up
to eight per concept across up to twenty concepts, and one answer list
that long loses track of which verdict belongs to which passage. Each
call here is small, they run side by side, and one that fails costs one
concept its material, not the session.

The passages are a student's uploaded documents, so they reach the model
as quoted data.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field
from pydantic_ai import Agent

from agents._providers import model_for
from agents.deps import SaplingDeps
from services.prompt_safety import INJECTION_GUARD_PROMPT, wrap_untrusted

OnTopic = Literal["high", "partial", "off"]
SubSkill = Literal["definition", "mechanism", "example", "data", "procedure", "argument"]

#: How much of one passage is read. The verdict is about what a passage
#: teaches, which its opening settles; a whole chunk eight times over is
#: most of the call's cost.
MAX_PASSAGE_CHARS = 1_500

_SYSTEM_PROMPT = (
    "You judge passages retrieved from a student's course material, for a "
    "quiz generator. You are given one CONCEPT and numbered passages. For "
    "each passage decide on_topic:\n"
    "- high: the passage teaches the concept itself. It defines it, "
    "explains how it works, works an example with it, or gives data about "
    "it. A good question about the concept could be answered from this "
    "passage alone.\n"
    "- partial: the passage mentions the concept, or covers a neighbouring "
    "idea, but does not teach it. A question written from it would be about "
    "something else or would need outside knowledge.\n"
    "- off: the passage is about something else: another topic, course "
    "logistics, a table of contents, a reference list.\n"
    "Be strict. When unsure between high and partial, answer partial.\n"
    "Also give sub_skill, the one thing the passage best supports: "
    "definition (says what it is), mechanism (explains how or why it "
    "works), example (a worked or concrete instance), data (numbers, a "
    "table, a figure's values), procedure (steps to carry out), argument "
    "(a claim with its reasons or evidence). Give null when the passage is "
    "off or none fits.\n"
    "Judge only what each passage says. Return exactly one verdict per "
    "passage, with n set to that passage's number."
)


class PassageVerdict(BaseModel):
    #: Numbered, not positional: a list that comes back short or reordered
    #: still says which passage each verdict is about.
    n: int = Field(description="The PASSAGE number this verdict is for, copied as given.")
    on_topic: OnTopic
    sub_skill: SubSkill | None = None


class Rerank(BaseModel):
    chunks: list[PassageVerdict] = Field(default_factory=list)


def build_agent() -> Agent[SaplingDeps, Rerank]:
    """One Agent per module (loop spec §8 invariant 12)."""
    return Agent(
        model_for("quiz_v2_relevance"),
        output_type=Rerank,
        deps_type=SaplingDeps,
        system_prompt=_SYSTEM_PROMPT + "\n" + INJECTION_GUARD_PROMPT,
        name="quiz_v2_relevance",
    )


def rerank_message(concept: str, passages: list[str], *, section: str | None = None) -> str:
    """The user message for one concept's passages, numbered from 1."""
    lines = [f"CONCEPT: {concept}"]
    if section:
        lines.append(f"SECTION: {section}")
    lines.append(f"PASSAGES: {len(passages)}")
    for n, text in enumerate(passages, start=1):
        lines.append(f"\nPASSAGE {n}")
        lines.append(wrap_untrusted(text[:MAX_PASSAGE_CHARS], "course material")
                     or "(empty)")
    return "\n".join(lines)


def verdicts_for(output: Rerank, count: int) -> list[dict]:
    """One verdict per passage, in passage order, for `apply_rerank`.

    A passage the model skipped gets an empty verdict, which
    `apply_rerank` reads as `partial`: not evidence of relevance. A number
    outside the list is ignored, and the first verdict for a passage wins.
    """
    out: list[dict] = [{} for _ in range(count)]
    seen: set[int] = set()
    for verdict in output.chunks:
        if 1 <= verdict.n <= count and verdict.n not in seen:
            seen.add(verdict.n)
            out[verdict.n - 1] = {"on_topic": verdict.on_topic,
                                  "sub_skill": verdict.sub_skill}
    return out


__all__ = [
    "MAX_PASSAGE_CHARS",
    "PassageVerdict",
    "Rerank",
    "build_agent",
    "rerank_message",
    "verdicts_for",
]
