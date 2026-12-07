"""The agent that writes quiz v2 questions (spec §6.4).

One call per BATCH of up to four items of compatible types, run concurrently,
each batch carrying the per-item spec the planner decided — type, variant,
concept, section, difficulty, source mode — and the chunk texts the item must
be answerable from.

Batched rather than one call per item because a writer that sees four slots
at once can make them different from each other; batched rather than one call
per session because a twelve-item schema is past what structured output
serves reliably, and because four small calls fail four small ways instead of
one large one.

**The schema is flat.** Every type's payload and key are carried as JSON
strings in ``payload_json`` / ``key_json``, validated afterwards against the
type's own Pydantic models (``services/quiz_v2/types``). A discriminated
union of 26 nested shapes is exactly the "too many states for serving" shape
that made the old quiz's bounded arrays 400 (ADR 0003 convention 4,
``agents/quiz.py``'s note), and the per-type models are a better validator
than a schema constraint anyway — they carry the rules a schema cannot say,
like "the key must name an option that exists".

**It writes; it does not decide.** The planner chose the type, the concept
and the difficulty; the grounding chose the source. The writer's job is the
question, and a model that returned a different type than it was asked for
has its item dropped rather than served.
"""

from __future__ import annotations

import logging
from typing import Literal

from pydantic import BaseModel, Field
from pydantic_ai import Agent

from agents._providers import model_for
from agents.deps import SaplingDeps
from services.prompt_safety import INJECTION_GUARD_PROMPT

logger = logging.getLogger(__name__)

#: Spec §6.4: a batch is at most this many items, run with a bounded
#: semaphore. Four is what fits in one structured output without the schema
#: growing past what serves, and small enough that one bad batch costs little.
MAX_BATCH_ITEMS = 4

#: Spec §6.4: how many batches run at once.
MAX_CONCURRENT_BATCHES = 4

#: Spec §6.4 rule 4: a prompt is a question, not a paragraph.
MAX_PROMPT_WORDS = 35

#: Spec §6.4 rule 5: every item carries three hints, nudge to near-solution.
HINTS_PER_ITEM = 3

Bloom = Literal["remember", "understand", "apply", "analyze", "evaluate", "create"]


class WrittenItem(BaseModel):
    """One written question. Flat: the type-specific shapes are JSON strings,
    validated afterwards against the type's own models."""

    #: Which slot of the batch this answers, so a reordered reply still lines
    #: up with the spec it was written for.
    slot: int = Field(description=(
        "The number on the SLOT line this fills, copied exactly as given. "
        "It is not an index: SLOT 7 is answered with 7."
    ))
    type_key: str = Field(description="The question type key you were asked for.")
    payload_json: str = Field(
        description=(
            "A JSON object: what the student sees. Exactly the shape named in "
            "the slot's spec. Never include the answer."
        )
    )
    key_json: str = Field(
        description=(
            "A JSON object: the answer key, the accepted answers and the "
            "rubric. The student never sees this before they answer."
        )
    )
    explanation: str = Field(
        description="One to three sentences explaining the answer, shown after it."
    )
    hints: list[str] = Field(
        description=(
            "Exactly three hints, in order: a focus question with no content, "
            "a pointer at the material, then a leading question about the next "
            "step. NONE of them may state or spell the answer."
        )
    )
    bloom: Bloom = Field(description="What the question asks the student to do.")
    #: Which of the chunks the item was actually written from (spec §6.2
    #: step 4: the source is what was USED, never what was hoped for).
    used_chunk_ids: list[str] = Field(default_factory=list)


class WrittenBatch(BaseModel):
    items: list[WrittenItem]


_SYSTEM_PROMPT = (
    "You write quiz questions for one student, from their own course material.\n\n"
    "You are given a batch of slots. Each names a question TYPE, a concept, a "
    "difficulty and the passages the question must be answerable from. Fill every "
    "slot with one question of exactly the type it asks for.\n\n"
    "Rules:\n"
    "- Test understanding, not recall of trivia. At least half of a batch should "
    "ask the student to apply or analyse something, not to remember it.\n"
    "- One unambiguous best answer. Distractors are plausible, each tied to a real "
    "misconception a student of this course would have, similar in length and "
    "grammar to the key. Never \"all of the above\" or \"none of the above\".\n"
    "- Stay inside the course's level and inside the passages you were given. "
    "Never state a fact the passages contradict. When you were given no passages, "
    "write from general knowledge of the course's subject and say nothing that "
    "implies you read their notes.\n"
    f"- A prompt is at most {MAX_PROMPT_WORDS} words, in plain student language. "
    "Never begin with \"Which of the following\".\n"
    f"- Every item carries exactly {HINTS_PER_ITEM} hints and an explanation. A "
    "hint points at how to think, never at the answer: a hint that states, spells "
    "or strongly implies the answer makes the question worthless.\n"
    "- A calculation carries its worked solution in the key, with the arithmetic "
    "right: it is recomputed, and an item whose numbers do not check out is "
    "thrown away.\n"
    "- `misconception`, where a key shape has one, is a short snake_case KEY "
    "naming the mistake — confuses_meiosis_i_and_ii — not a sentence about "
    "it. It is filed as an identifier, so prose there files nothing.\n"
    "- a per-option list (distractor_misconceptions) has ONE ENTRY PER "
    "OPTION, in the options' own order, with an empty string where an "
    "option has no misconception — including the correct one. A list of "
    "only the wrong options cannot be matched to what the student picked.\n"
    "- where a shape names a closed set (render: cells|bar|line|text) or a "
    "fixed value (kind: slider), use one of those words exactly, and where "
    "it gives a count (blocks: string[] (4-10)) stay inside it.\n"
    "- a `build` item's blocks include DECOYS: pieces that do not belong in "
    "the answer. An item whose every block is used is not a question.\n"
    "- payload_json and key_json are JSON objects in exactly the shape the slot "
    "names. Put nothing in payload_json that gives the answer away.\n"
    "- used_chunk_ids names the passages you ACTUALLY used. An item written from "
    "general knowledge names none; claiming a passage you did not use makes the "
    "citation a lie.\n"
)


def build_agent() -> Agent[SaplingDeps, WrittenBatch]:
    """One Agent per module (loop spec §8 invariant 12)."""
    return Agent(
        model_for("quiz_v2_write"),
        output_type=WrittenBatch,
        deps_type=SaplingDeps,
        system_prompt=_SYSTEM_PROMPT + "\n" + INJECTION_GUARD_PROMPT,
        name="quiz_v2_write",
    )


def slot_brief(
    *,
    slot: int,
    type_key: str,
    type_name: str,
    concept: str,
    difficulty: str,
    payload_shape: str,
    key_shape: str,
    variant: str | None = None,
    section: str | None = None,
    source_mode: str = "general",
    passages: list[tuple[str, str]] | None = None,
    avoid: list[str] | None = None,
    group_stem: str | None = None,
    diagram: str | None = None,
    twin_of: str | None = None,
) -> str:
    """One slot's brief, as the user message carries it.

    ``passages`` are (chunk id, text) pairs, quoted as data. ``avoid`` is the
    do-not-repeat block: the stems this student has already been served on
    this concept (the E6 repetition guard), so the writer is told what NOT to
    write rather than being allowed to write it and then dropped for it.

    ``twin_of`` is §6.8: a summary of a question off the student's own
    exam or homework. The slot must test the same skill with new numbers,
    a new context and a new organism — not the same question reworded.
    Handing back the original would be handing a student the answers to a
    paper they may not have had returned yet.
    """
    lines = [
        f"SLOT {slot}",
        f"  type: {type_key} ({type_name})" + (f", variant {variant}" if variant else ""),
        f"  concept: {concept}" + (f", focus on: {section}" if section else ""),
        f"  difficulty: {difficulty}",
        f"  source: {source_mode}",
        f"  payload shape: {payload_shape}",
        f"  key shape: {key_shape}",
    ]
    if diagram:
        # Spec §4.16 step 1: a curated template. The writer fills the
        # labels; it never places them, and the geometry it returns is
        # overwritten with the template's own.
        lines.append(f"  diagram: {diagram}")
    if group_stem:
        lines.append(
            "  shared scenario (shown above this question; the question must be "
            f"answerable on its own): {group_stem}"
        )
    if twin_of:
        # Spec §6.8. Said as a prohibition as well as an instruction: the
        # most likely failure is a reworded copy, which teaches recall of
        # one paper rather than the skill it tested.
        lines.append(
            "  TWIN of a question from the student's own file. Test the SAME "
            "skill at the same difficulty, with different numbers, a "
            "different context and different names. Do NOT reuse its "
            f"wording, its values or its scenario: {twin_of}"
        )
    if passages:
        lines.append("  passages (quote nothing verbatim into the prompt):")
        lines += [f"    [{chunk_id}] {text}" for chunk_id, text in passages]
    else:
        lines.append(
            "  passages: none. Write from general knowledge of the course's "
            "subject; do not imply you read their notes."
        )
    if avoid:
        lines.append("  do NOT write anything close to these, already asked:")
        lines += [f"    - {stem}" for stem in avoid]
    return "\n".join(lines)


def batch_message(briefs: list[str]) -> str:
    return (
        f"Write {len(briefs)} question(s), one per slot, in exactly the types "
        "named. Give each its own SLOT number back, unchanged.\n\n"
        + "\n\n".join(briefs)
    )


__all__ = [
    "HINTS_PER_ITEM",
    "MAX_BATCH_ITEMS",
    "MAX_CONCURRENT_BATCHES",
    "MAX_PROMPT_WORDS",
    "WrittenBatch",
    "WrittenItem",
    "batch_message",
    "build_agent",
    "slot_brief",
]
