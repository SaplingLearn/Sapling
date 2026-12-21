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
import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator
from pydantic_ai import Agent

from agents._bounded import clip_list_value, clip_prose_value
from agents._providers import model_for
from agents.deps import SaplingDeps
from services.prompt_safety import INJECTION_GUARD_PROMPT, neutralize_delimiters, wrap_untrusted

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

#: A hint is a question or a pointer, one or two sentences.
MAX_HINT_CHARS = 400

#: The explanation shown with the feedback: the payload's own bound
#: (`services/quiz_v2/types/base.py::MAX_EXPLANATION_CHARS`).
MAX_EXPLANATION_CHARS = 1000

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

    # The bounds below are applied HERE, not stated in the schema. Claude's
    # strict JSON output cannot hold a length or a count while it writes, so
    # a schema bound would only be a sentence in a description, and an
    # overshoot would fail the whole batch and spend an output retry
    # (CLAUDE.md, "Structured-output bounds are local on Claude"). One long
    # explanation must not cost four questions.

    @field_validator("explanation", mode="before")
    @classmethod
    def _clip_explanation(cls, explanation):
        return clip_prose_value(
            explanation, MAX_EXPLANATION_CHARS, "quiz_v2_write explanation")

    @field_validator("hints", mode="before")
    @classmethod
    def _clip_hints(cls, hints):
        """The first three, each cut to a hint's length."""
        hints = clip_list_value(hints, HINTS_PER_ITEM, "quiz_v2_write hints")
        if not isinstance(hints, list):
            return hints
        return [clip_prose_value(hint, MAX_HINT_CHARS, "quiz_v2_write hint")
                for hint in hints]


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
    "- Every question tests its slot's CONCEPT: a student who understands the "
    "concept can answer it and one who does not cannot. A passage may also "
    "mention a method, a neighbouring topic or a side fact; that is setting, "
    "never the thing asked. An independent checker names the concept each "
    "question tests, and a question it cannot tie to the slot's concept is "
    "thrown away.\n"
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
    "- every index in a key counts from 0: the first option, item, line or "
    "sentence is 0, never 1.\n"
    "- used_chunk_ids names the passages you ACTUALLY used. An item written from "
    "general knowledge names none; claiming a passage you did not use makes the "
    "citation a lie.\n"
)


#: What each variant asks of the writer (spec §4). The id alone tells a model
#: nothing, and the two that matter are easy to get half right: a
#: "select all" with `multi` left false is refused as a single-answer item
#: naming two answers, and a ranking with no measure in its prompt cannot be
#: answered.
VARIANT_RULES: dict[str, str] = {
    "mc.single": "exactly one option is correct; multi stays false",
    "mc.multi": (
        "\"Select all that apply\": set multi to true, make TWO OR MORE options "
        "correct but never all of them, list every correct index in the key, "
        "and say in the prompt that more than one may apply"
    ),
    "mc.tf_calc": (
        "the student must COMPUTE the answer: give the numbers in the prompt, "
        "make every option a value with its unit, exactly one correct, and "
        "set calculation to true"
    ),
    "tf.calc": (
        "the statement is a computed claim, a number with its unit that the "
        "student must work out to judge; set calculation to true"
    ),
    "sequence.time": "a process in the order it HAPPENS; rank stays false",
    "sequence.rank": (
        "an ordering by AMOUNT, not by time: set rank to true, and name in "
        "the prompt the measure and which end comes first (\"most ... "
        "first\"). No two items may tie"
    ),
}


#: The envelope labels on a brief's untrusted parts (`slot_brief`). Trusted
#: literals: they say where the text came from, never what it says.
#: Passages are retrieved course chunks, which can be a classmate's upload; a
#: twin summary is read off the student's own exam or homework; a shared
#: scenario and the do-not-repeat stems were written by an earlier model call
#: from that same material. All of it is data (grounding audit F5).
PASSAGE_SOURCE = "course material passage"
TWIN_SOURCE = "summary of a question from the student's own file"
GROUP_STEM_SOURCE = "shared scenario written from course material"
AVOID_SOURCE = "questions this student was already asked"

#: A line inside untrusted text that reads as the start of a slot ("SLOT 7"),
#: whatever its case or indentation. The slot lines are the brief's only
#: structure, and function mode reads them back
#: (`function_handlers_e2e._QUIZ_V2_SLOT`), so a passage must not be able to
#: open one.
_FORGED_SLOT = re.compile(r"^(\s*)(slot)(?=\s+\d)", re.IGNORECASE | re.MULTILINE)


def _untrusted(text: str, source: str) -> str:
    """`text` inside the untrusted-content envelope, with any line that would
    read as a SLOT header defanged ("SLOT 7" becomes "(slot) 7")."""
    return wrap_untrusted(_FORGED_SLOT.sub(r"\1(slot)", text or ""), source)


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

    Every piece of text that came from material or from a student (the
    passages, ``twin_of``, ``group_stem``, ``avoid``) goes in inside the
    untrusted-content envelope that ``INJECTION_GUARD_PROMPT`` names, and
    the concept and section names, short scalars from the student's graph,
    have the envelope's delimiters defanged (``services/prompt_safety.py``).
    """
    concept = neutralize_delimiters(concept)
    section = neutralize_delimiters(section) if section else section
    lines = [
        f"SLOT {slot}",
        f"  type: {type_key} ({type_name})" + (f", variant {variant}" if variant else ""),
        f"  concept: {concept}" + (f", focus on: {section}" if section else ""),
        f"  difficulty: {difficulty}",
        f"  source: {source_mode}",
        f"  payload shape: {payload_shape}",
        f"  key shape: {key_shape}",
    ]
    if variant in VARIANT_RULES:
        # The variant is a form of the type, not a type: said here because
        # a model handed "variant mc.multi" answers type_key "mc.multi".
        lines.insert(2, f"  variant rule (type_key is still {type_key}): "
                        f"{VARIANT_RULES[variant]}")
    if group_stem:
        lines.append(
            "  shared scenario (shown above this question; the question must be "
            "answerable on its own):"
        )
        lines.append(_untrusted(group_stem, GROUP_STEM_SOURCE))
    if twin_of:
        # Spec §6.8. Said as a prohibition as well as an instruction: the
        # most likely failure is a reworded copy, which teaches recall of
        # one paper rather than the skill it tested.
        lines.append(
            "  TWIN of a question from the student's own file. Test the SAME "
            "skill at the same difficulty, with different numbers, a "
            "different context and different names. Do NOT reuse its "
            "wording, its values or its scenario. The question it twins:"
        )
        lines.append(_untrusted(twin_of, TWIN_SOURCE))
    if passages:
        lines.append("  passages (quote nothing verbatim into the prompt):")
        for chunk_id, text in passages:
            # The marker is ours (a chunk id); only the text is untrusted.
            lines.append(f"    [{chunk_id}]")
            lines.append(_untrusted(text, PASSAGE_SOURCE) or "(empty)")
    else:
        lines.append(
            "  passages: none. Write from general knowledge of the course's "
            "subject; do not imply you read their notes."
        )
    if avoid:
        lines.append("  do NOT write anything close to these, already asked:")
        lines.append(_untrusted("\n".join(f"- {stem}" for stem in avoid), AVOID_SOURCE))
    return "\n".join(line for line in lines if line)


def batch_message(briefs: list[str]) -> str:
    return (
        f"Write {len(briefs)} question(s), one per slot, in exactly the types "
        "named. Give each its own SLOT number back, unchanged.\n\n"
        + "\n\n".join(briefs)
    )


__all__ = [
    "AVOID_SOURCE",
    "GROUP_STEM_SOURCE",
    "HINTS_PER_ITEM",
    "MAX_BATCH_ITEMS",
    "MAX_EXPLANATION_CHARS",
    "MAX_HINT_CHARS",
    "VARIANT_RULES",
    "MAX_CONCURRENT_BATCHES",
    "MAX_PROMPT_WORDS",
    "PASSAGE_SOURCE",
    "TWIN_SOURCE",
    "WrittenBatch",
    "WrittenItem",
    "batch_message",
    "build_agent",
    "slot_brief",
]
