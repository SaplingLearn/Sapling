"""Concept-bridges agent: which concepts of TWO courses are the same idea.

Graph Mode's Bridges lens (build spec 7.2 and 8.5) shows a student pairs of
their own concepts, one in each of two courses, that are one idea met twice:
"Eigenvalues" in linear algebra and "Principal Components" in statistics.
This agent is the only thing that finds them. It is handed the two courses'
concept names (with a description where a node has one) and answers with the
pairs it judges to be the same idea, a one-line why, and how sure it is.

It judges MEANING. Two concepts that merely share a word are not a bridge,
and two with nothing in common in their spelling can be one. Comparing names
across courses to find bridges is exactly what this replaces, and the caller
never does it (services/graph_mode/bridges.py).

The model's answer is a proposal: `services/graph_mode/bridges.py::
resolve_pairs` maps each returned name back to a node id by EXACT match
against the two lists it was given, and drops a pair that does not resolve on
both sides or that sits inside one course. Claude's JSON mode enforces no
bound (CLAUDE.md "Structured-output bounds are local"), so the list cap, the
length of `why` and the 0..1 range of `strength` are all applied here.

Tool-less: both concept lists are passed in the message.
"""

from __future__ import annotations

import hashlib
from typing import Annotated, Sequence

from pydantic import BaseModel, Field, field_validator
from pydantic_ai import Agent

from agents._bounded import clip_list_value, clip_prose
from agents._providers import model_for
from agents.deps import SaplingDeps
from services.prompt_safety import INJECTION_GUARD_PROMPT, neutralize_delimiters, wrap_untrusted

#: Most pairs kept from one answer (one pair of courses). A real pair of
#: courses shares a handful of ideas; past this the model is listing loose
#: associations, and the lens shows a short list anyway.
MAX_PAIRS = 12

#: `why` is one line under a row of the lens.
MAX_WHY_CHARS = 200

#: Used when the model's strength is not a number at all.
DEFAULT_STRENGTH = 0.5

#: A node's description in the message is context, not content to quote back.
MAX_DESCRIPTION_CHARS = 240


class BridgePair(BaseModel):
    a: str = Field(description="Exact concept name from the FIRST course's list.")
    b: str = Field(description="Exact concept name from the SECOND course's list.")
    why: Annotated[str, clip_prose(MAX_WHY_CHARS, "concept_bridges.why")] = Field(
        max_length=MAX_WHY_CHARS,
        description=(
            "One plain sentence, to the student, on why these two are the same "
            "idea. No preamble, no markdown."
        ),
    )
    strength: float = Field(
        default=DEFAULT_STRENGTH,
        description="0.0-1.0: how surely the two are one idea, not just related.",
    )

    @field_validator("strength", mode="before")
    @classmethod
    def _clamp_strength(cls, v):
        # Claude's strict JSON mode cannot enforce minimum/maximum (CLAUDE.md),
        # so clamp locally instead of burning an output retry.
        try:
            number = float(v)
        except (TypeError, ValueError):
            return DEFAULT_STRENGTH
        if number != number:  # NaN compares unequal to itself
            return DEFAULT_STRENGTH
        return max(0.0, min(1.0, number))


class ConceptBridges(BaseModel):
    pairs: list[BridgePair] = Field(
        default_factory=list,
        max_length=MAX_PAIRS,
        description="Pairs that are the same idea. Empty when none are.",
    )

    # The `agents/quiz.py::_clip` pattern: a decode-time maxItems on Gemini is
    # only a description hint on Claude, so a surplus is cut here, in model
    # order (the prompt asks for the surest first), before Pydantic can reject
    # the whole answer and spend an output retry on it.
    @field_validator("pairs", mode="before")
    @classmethod
    def _clip_pairs(cls, pairs):
        return clip_list_value(pairs, MAX_PAIRS, "concept_bridges.pairs")


_SYSTEM_PROMPT = (
    "You find bridges between two university courses in one student's "
    "knowledge graph. A bridge is a pair of concepts, one from each course, "
    "that are the SAME underlying idea: learning one is learning the other, "
    "seen from a second subject. You get each course and the exact list of "
    "the student's concepts in it, some with a short description.\n\n"
    "Return the pairs that are bridges.\n\n"
    "Rules:\n"
    "- Judge MEANING, not spelling. Two concepts whose names share a word are "
    "not a bridge unless the idea is the same; two concepts with nothing in "
    "common in their names can be one (for example Eigenvalues and Principal "
    "Components).\n"
    "- The same idea, not a related one. A prerequisite, an application, or a "
    "topic from the same chapter is NOT a bridge.\n"
    "- `a` is a concept from the FIRST course and `b` one from the SECOND. "
    "Never pair two concepts of the same course.\n"
    "- Use concept names EXACTLY as given, character for character. Never "
    "invent, merge or reword a concept.\n"
    "- A concept appears in at most one pair: choose its closest match.\n"
    f"- At most {MAX_PAIRS} pairs, the surest first. Most pairs of courses "
    "have only a few bridges, and many have none: return an empty list rather "
    "than a weak pair.\n"
    "- why: one plain sentence, to the student, saying what the shared idea "
    "is. No preamble, no markdown.\n"
    "- strength: 0.9 when the two are the same idea under two names; 0.6 when "
    "they overlap heavily but each has a part the other lacks. Leave out "
    "anything weaker.\n\n"
    # The concept names and descriptions are the student's graph text (typed,
    # or extracted from their uploads): they arrive inside the envelope.
    + INJECTION_GUARD_PROMPT
)
_PROMPT_HASH = hashlib.sha256(_SYSTEM_PROMPT.encode("utf-8")).hexdigest()[:12]

#: Envelope labels. Trusted literals, never user text.
FIRST_SOURCE = "the student's graph concepts for the first course"
SECOND_SOURCE = "the student's graph concepts for the second course"


def _listing(concepts: Sequence[tuple[str, str | None]]) -> str:
    """One concept per `- name` line; a description, when the node has one,
    on its own indented line so the name line stays exactly the name."""
    lines: list[str] = []
    for name, description in concepts:
        lines.append(f"- {name}")
        text = " ".join((description or "").split())
        if text:
            lines.append(f"  (description: {text[:MAX_DESCRIPTION_CHARS]})")
    return "\n".join(lines)


def build_message(
    first_label: str,
    first: Sequence[tuple[str, str | None]],
    second_label: str,
    second: Sequence[tuple[str, str | None]],
) -> str:
    """The user message: each course's label and its concepts as
    ``(name, description or None)``, the two lists each inside the untrusted
    envelope. The course labels are neutralized scalars."""
    return (
        f'First course: "{neutralize_delimiters(first_label or "")}"\n'
        f"Its concepts ({len(first)}):\n"
        + (wrap_untrusted(_listing(first), source=FIRST_SOURCE) or "(none)")
        + f'\n\nSecond course: "{neutralize_delimiters(second_label or "")}"\n'
        f"Its concepts ({len(second)}):\n"
        + (wrap_untrusted(_listing(second), source=SECOND_SOURCE) or "(none)")
    )


concept_bridges_agent = Agent[SaplingDeps, ConceptBridges](
    model=model_for("concept_bridges"),
    deps_type=SaplingDeps,
    output_type=ConceptBridges,
    # Tool-less structured agent: `retries=` is the output-validation budget
    # (agents/__init__.py validation-retry policy).
    retries=2,
    system_prompt=_SYSTEM_PROMPT,
    metadata={"prompt_version": _PROMPT_HASH, "agent": "concept_bridges"},
)
