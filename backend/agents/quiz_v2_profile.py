"""What can this chunk be asked about? (spec §16.1)

The planner's fit rules (§16.2) need to know whether a concept's material
contains a dataset, an ordered process, a worked quantity — a `data` item
cannot be written from a page of definitions, however relevant that page is.

Asking a model that per quiz would mean re-reading the same lecture notes
for every student every session, so it is asked ONCE per chunk at index
time and stored in ``chunk_profiles``. A library of 400 chunks is 400 cheap
Haiku calls that happen while a student is doing something else, rather
than eight expensive ones in the eleven seconds they are watching a spinner.

**It reports; it does not invent.** An affordance is a claim that this
passage contains a particular shape of content, and the planner will route a
question type to it on that basis. A chunk profiled as containing a dataset
it does not contain produces a `data` item with nothing to read, so the
prompt's strongest instruction is to name nothing it cannot point at.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field
from pydantic_ai import Agent

from agents._providers import model_for
from agents.deps import SaplingDeps
from services.prompt_safety import INJECTION_GUARD_PROMPT

#: Spec §16.1's table, in its order. The planner's §16.2 fit rules name these
#: exact keys, so the two must not drift: `services/quiz_v2/fit.py::RULES` is
#: checked against this tuple by test.
AFFORDANCES = (
    "definition",
    "process",
    "quantity",
    "dataset",
    "experiment",
    "argument",
    "comparison",
    "structure",
    "category",
    "cause_effect",
    "misconception",
    "example",
)

#: Spec §16.1: how hard the material is, which the planner uses to keep an
#: introductory chunk from carrying a hard item.
LEVELS = ("intro", "core", "advanced")

#: A chunk is one passage. More than this many affordances means the model is
#: listing what the passage mentions rather than what it SUPPORTS, and every
#: one of those is a fit rule that will pass for the wrong reason.
MAX_AFFORDANCES = 6

Affordance = Literal[
    "definition", "process", "quantity", "dataset", "experiment", "argument",
    "comparison", "structure", "category", "cause_effect", "misconception",
    "example",
]
Level = Literal["intro", "core", "advanced"]


class ProfiledAffordance(BaseModel):
    kind: Affordance = Field(description="What this passage can be asked about.")
    concept_ids: list[str] = Field(
        default_factory=list,
        description=(
            "The ids of the concepts this supports, from the list you were "
            "given. Name only ones the passage is actually about."
        ),
    )
    section: str | None = Field(
        default=None,
        description="The section or lecture this passage is in, if it says.",
    )
    locator: str | None = Field(
        default=None,
        description="Where in it: a page, slide or heading, if it says.",
    )
    level: Level = Field(
        default="core",
        description="How hard the material is at this point.",
    )


class ChunkProfile(BaseModel):
    affordances: list[ProfiledAffordance] = Field(
        default_factory=list,
        description=(
            "What this passage can support, at most six. An empty list is a "
            "fine answer for a passage that is a title slide or an "
            "administrative note."
        ),
    )


_SYSTEM_PROMPT = (
    "You read one passage of a student's course material and report what kinds "
    "of question it could support. You are not writing questions.\n\n"
    "The kinds:\n"
    "- definition: a term and what it means\n"
    "- process: three or more ordered stages\n"
    "- quantity: a formula, its variables and units, or worked numbers\n"
    "- dataset: table or figure values with labels and units\n"
    "- experiment: a question, its variables, a control and a result\n"
    "- argument: a claim with evidence and a limitation, in prose\n"
    "- comparison: two things compared on three or more shared attributes\n"
    "- structure: the named parts of a system\n"
    "- category: two or more groups with members\n"
    "- cause_effect: a mechanism linking one thing to another\n"
    "- misconception: a common error, stated or implied\n"
    "- example: a concrete case that could be transferred to another\n\n"
    "Rules:\n"
    "- Name only what the passage CONTAINS, not what its topic usually "
    "involves. A passage that mentions an experiment without giving its "
    "variables, control and result has no `experiment`.\n"
    f"- At most {MAX_AFFORDANCES}. If you are listing more, you are listing "
    "what the passage mentions rather than what it supports.\n"
    "- An empty list is a good answer for a title slide, a reading list or an "
    "administrative note. Reporting nothing is always better than reporting "
    "something that is not there.\n"
    "- concept_ids come from the list you are given, exactly as written. Never "
    "invent one, and name a concept only when the passage is about it.\n"
    "- section and locator are only what the passage itself states. Leave them "
    "out rather than guessing."
)


def build_agent() -> Agent[SaplingDeps, ChunkProfile]:
    """One Agent per module (loop spec §8 invariant 12)."""
    return Agent(
        model_for("quiz_v2_profile"),
        output_type=ChunkProfile,
        deps_type=SaplingDeps,
        system_prompt=_SYSTEM_PROMPT + "\n" + INJECTION_GUARD_PROMPT,
        name="quiz_v2_profile",
    )


def chunk_message(
    text: str,
    *,
    concepts: list[tuple[str, str]] | None = None,
    doc_title: str | None = None,
) -> str:
    """The user message for one chunk.

    The concepts are given as `id — name` pairs so the model can return ids
    without being asked to invent them; a model handed only names would
    return names, and matching those back to nodes is the fuzzy step this
    avoids.
    """
    lines = []
    if doc_title:
        lines.append(f"Document: {doc_title}")
    if concepts:
        lines.append("Concepts in this course:")
        lines += [f"  {node_id} — {name}" for node_id, name in concepts]
    else:
        lines.append(
            "This course has no mapped concepts yet. Leave concept_ids empty."
        )
    lines.append("\nPassage:\n" + text)
    return "\n".join(lines)


def clip(profile: ChunkProfile, *, known_ids: frozenset[str] = frozenset()) -> ChunkProfile:
    """What is stored, after dropping what the model should not have said.

    Enforced here rather than in the schema because Claude's strict JSON mode
    cannot hold a `maxItems` at decode time (CLAUDE.md), so a cap in the
    schema costs output retries instead of trimming.

    A concept id the graph does not have is dropped: it is either a
    hallucination or a node that has since been deleted, and in both cases
    routing a question to it would fail later and more confusingly.
    """
    kept: list[ProfiledAffordance] = []
    seen: set[str] = set()
    for affordance in profile.affordances:
        if affordance.kind in seen:
            continue
        seen.add(affordance.kind)
        kept.append(
            affordance.model_copy(
                update={
                    "concept_ids": [
                        node_id for node_id in affordance.concept_ids
                        if not known_ids or node_id in known_ids
                    ]
                }
            )
        )
        if len(kept) >= MAX_AFFORDANCES:
            break
    return ChunkProfile(affordances=kept)


def stored_rows(profile: ChunkProfile) -> list[dict]:
    """The plaintext JSON that goes into `chunk_profiles.affordances`.

    Dumped by hand rather than `model_dump()` so the stored shape is a
    decision rather than a side effect of the schema: a field added to the
    model for the prompt's benefit must not silently start being stored.
    """
    return [
        {
            "kind": a.kind,
            "concept_ids": list(a.concept_ids),
            "section": a.section,
            "locator": a.locator,
            "level": a.level,
        }
        for a in profile.affordances
    ]


__all__ = [
    "AFFORDANCES",
    "LEVELS",
    "MAX_AFFORDANCES",
    "ChunkProfile",
    "ProfiledAffordance",
    "build_agent",
    "chunk_message",
    "clip",
    "stored_rows",
]
