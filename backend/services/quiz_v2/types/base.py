"""The contract every one of the 26 question types implements (spec §4).

A type module is four things:

``PAYLOAD``  what the student sees. Stored 🔒 in ``quiz_v2_items.payload_json``
             and sent to the client. It must contain NOTHING that gives the
             answer away (learning-loop invariant 6).
``KEY``      the answer key, the accepted answers, the rubric, the model
             answer. Stored 🔒 in ``quiz_v2_items.key_json`` and never sent
             before the student has answered.
``ANSWER``   what the client sends back.
``validate_item`` / ``answered``
             the two checks the rest of the system runs: is this item
             well-formed enough to serve (spec §6.5 step 1), and has the
             student done enough for the Check button to light up (§9.2).

Splitting PAYLOAD from KEY is the structural reason a key cannot leak: the
read that serves an unanswered item loads one column, not the other. A type
that needed a key value to render would have to say so in its payload, where
it is visible in review.

Pure: Pydantic and the stdlib. No I/O, no model, no database.
"""

from __future__ import annotations

import logging
import math
import re

from typing import Annotated, Any

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

logger = logging.getLogger(__name__)

#: Spec §17: a pasted answer is clipped rather than refused, so a student who
#: pastes an essay sees a counter instead of an error.
MAX_TEXT_CHARS = 2000

#: Spec §4: a prompt is a question, not a paragraph. The stem and the passage
#: carry the length; this is the ask.
MAX_PROMPT_CHARS = 400

#: The setup shown above a prompt: a scenario, a case, a shared situation.
MAX_STEM_CHARS = 4000

#: 1-3 sentences, shown with the feedback.
MAX_EXPLANATION_CHARS = 1000

#: Spec §4.1: between two and six options. Fewer is not a choice; more is a
#: reading test.
MIN_OPTIONS = 2
MAX_OPTIONS = 6


class ItemInvalid(ValueError):
    """An item is not well-formed enough to serve (spec §6.5 step 1).

    Raised by ``validate_item``. The checking step drops the item and asks for
    one more, rather than serving a question whose key does not point at an
    option or whose sentence index is past the passage.
    """


# ── bounds are clipped, never the reason an item is dropped ─────────────────
#
# Claude's strict JSON output cannot enforce a length, a count or a range
# while it writes (CLAUDE.md, "Structured-output bounds are local on
# Claude"): the bound is only a sentence in the field's description, and a
# writer that runs a few words over hands back an item that is right in
# every way that matters. Refusing it costs the student a question, so a
# bound on something the WRITER composes is applied on the way in:
#
#   prose     cut at a word boundary (`agents/_bounded.py::clip_prose_value`)
#   a list    its first N entries, in the writer's order
#   a number  moved to the nearest end of its range
#
# What is never repaired is STRUCTURE: an unknown field, a wrong type, a
# missing field, too FEW entries, a key that points outside its list. Those
# still raise, and a list that is cut is still checked against its key by
# the type's own `validate_item`, so a cut that removed something the key
# needs drops the item exactly as before.


def clip_prose(limit: int, field: str) -> BeforeValidator:
    """`Annotated[str, clip_prose(N, "x")] = Field(max_length=N)`.

    The one clipper is the agents' (`agents/_bounded.py`). It is imported
    when a value is actually over, because that package loads the model
    framework and these modules are otherwise Pydantic and the stdlib.
    """
    def clip(value: Any) -> Any:
        if isinstance(value, str) and len(value) > limit:
            from agents._bounded import clip_prose_value

            return clip_prose_value(value, limit, f"quiz_v2 {field}")
        return value

    return BeforeValidator(clip)


def clip_list(limit: int, field: str) -> BeforeValidator:
    """`Annotated[list[X], clip_list(N, "x")] = Field(max_length=N)`: the
    first N, in the writer's order. Too few is still an error."""
    def clip(value: Any) -> Any:
        if isinstance(value, list) and len(value) > limit:
            from agents._bounded import clip_list_value

            return clip_list_value(value, limit, f"quiz_v2 {field}")
        return value

    return BeforeValidator(clip)


def clamp(low: float | None, high: float | None, field: str, *,
          unset: float | None = None) -> BeforeValidator:
    """A finite number moved to the nearest end of `low`..`high`.

    Anything else passes through for the field to judge: a string, a bool,
    a NaN. An end that is None is open. Give an integer field integer ends:
    these models are strict, and the end is what is returned.

    `unset` is for a tolerance, which must be more than nothing: a zero or
    a negative one becomes `unset`, the value an absent one would get.
    """
    def fix(value: Any) -> Any:
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return value
        if not math.isfinite(value):
            return value
        if unset is not None and value <= 0:
            # A tolerance of zero is "I stated none", not "exactly here":
            # the field's own default is what an absent one gets.
            logger.warning("quiz_v2: %s was %s; using %s", field, value, unset)
            return unset
        fixed = value
        if low is not None and fixed < low:
            fixed = low
        if high is not None and fixed > high:
            fixed = high
        if fixed != value:
            logger.warning("quiz_v2: moved %s from %s to %s", field, value, fixed)
        return fixed

    return BeforeValidator(fix)


#: Where a sentence ends inside a prompt: its mark, then the space after it.
_SENTENCE_END = re.compile(r"(?<=[.?!])\s+")


def split_long_prompt(prompt: str, limit: int) -> tuple[str, str]:
    """An over-long prompt as (the setup before the ask, the ask).

    A prompt runs over when the writer puts the setup in it: three
    sentences of situation, then the question. Cutting it at the limit
    would keep the situation and lose the question, which is the one part
    that cannot go. So the LAST sentence stays the prompt and what came
    before it is returned to be shown above, as the stem.

    ("", prompt) when there is no sentence break to split at, or when the
    last sentence alone is over the limit; the caller clips that.
    """
    text = prompt.strip()
    breaks = list(_SENTENCE_END.finditer(text))
    if not breaks:
        return "", text
    last = breaks[-1]
    lead, ask = text[:last.start()].strip(), text[last.end():].strip()
    if not lead or not ask or len(ask) > limit:
        return "", text
    return lead, ask


class StrictModel(BaseModel):
    """Forbid unknown fields and refuse type coercion.

    ``extra="forbid"``: a model that quietly dropped an unknown field would
    turn a renamed key into a silently keyless item. ``strict=True``: a
    client sending ``"2"`` where an index belongs is a client bug, and
    accepting it hides the bug until it produces a wrong grade.
    """

    model_config = ConfigDict(extra="forbid", strict=True)


class Concept(StrictModel):
    """The concept an item is about, frozen into the payload.

    The name is copied, not looked up at render time, so an item still reads
    correctly after the student deletes the concept (spec §11).
    """

    id: str | None = None
    name: str = Field(min_length=1, max_length=200)


class Source(StrictModel):
    """Where the item came from (spec §6.2, §16.5). The chip under the prompt
    is drawn from this, and the honesty rule is that ``kind`` is what was
    ACTUALLY used — never what was hoped for."""

    kind: str = Field(pattern=r"^(material|catalog|general)$")
    doc_id: str | None = None
    doc_title: str | None = None
    locator: str | None = None        # "Lecture 7, slide 5"
    chunk_ids: list[str] = Field(default_factory=list, max_length=16)
    relevance: float | None = Field(default=None, ge=0.0, le=1.0)
    #: Practice from your files: "Twin of Midterm 1, Q4" (spec §6.8).
    twin_of: str | None = None
    #: F7: whose material the cited passage is, so the chip never calls a
    #: classmate's passage or the course's slides "Your material". Written by
    #: `quiz_v2/grounding.py::Source.citation`; the five labels are
    #: `services/grounding/provenance.py::SOURCE_KINDS` (pinned by
    #: tests/test_quiz_v2_source_kind.py). Without this field the strict model
    #: refused every material citation, and each grounded item was dropped
    #: as `shape_invalid` (prod, 2026-12-13).
    source_kind: str | None = Field(
        default=None,
        pattern=r"^(course_material|catalog|your_notes|your_work|class_upload)$",
    )


class Media(StrictModel):
    """An image or figure shown with the item. ``alt`` is required: a figure
    a screen reader cannot describe is not an accessible question (§17)."""

    kind: str = Field(pattern=r"^(image|figure)$")
    url: str
    alt: str = Field(min_length=1, max_length=500)


class Group(StrictModel):
    """Spec §4.0: two or three consecutive items sharing one scenario.

    ``stem`` is shown above every member. Each member is still graded and
    counted on its own and must be answerable on its own, so a later member's
    prompt states any earlier result it needs.
    """

    id: str
    stem: str = Field(min_length=1, max_length=4000)
    position: int = Field(ge=1, le=3)
    of: int = Field(ge=2, le=3)
    chart: dict[str, Any] | None = None

    @field_validator("of")
    @classmethod
    def _position_inside_group(cls, of, info):
        position = info.data.get("position")
        if position is not None and position > of:
            raise ValueError("group position is past the end of the group")
        return of


class BasePayload(StrictModel):
    """The fields every payload shares (spec §4, "All payloads share")."""

    prompt: Annotated[str, clip_prose(MAX_PROMPT_CHARS, "prompt")] = Field(
        min_length=1, max_length=MAX_PROMPT_CHARS)
    stem: Annotated[
        str, clip_prose(MAX_STEM_CHARS, "stem"), Field(max_length=MAX_STEM_CHARS),
    ] | None = None
    concept: Concept
    source: Source
    media: list[Media] = Field(default_factory=list, max_length=4)
    group: Group | None = None
    #: 1-3 sentences, shown with the feedback. Part of the payload rather than
    #: the key because it explains the concept, never the answer — but it is
    #: served only after an answer, with the key.
    explanation: Annotated[
        str,
        clip_prose(MAX_EXPLANATION_CHARS, "explanation"),
        Field(max_length=MAX_EXPLANATION_CHARS),
    ] | None = None

    @model_validator(mode="before")
    @classmethod
    def _a_long_prompt_keeps_its_question(cls, data: Any) -> Any:
        """An over-long prompt gives its setup to the stem (see
        `split_long_prompt`). What is still over after that is clipped by
        the fields' own bounds."""
        if not isinstance(data, dict):
            return data
        prompt = data.get("prompt")
        if not isinstance(prompt, str) or len(prompt) <= MAX_PROMPT_CHARS:
            return data
        lead, ask = split_long_prompt(prompt, MAX_PROMPT_CHARS)
        if not lead:
            return data
        stem = data.get("stem")
        before = stem.strip() if isinstance(stem, str) else ""
        logger.warning(
            "quiz_v2: a %d-character prompt gave its setup to the stem",
            len(prompt))
        return {**data, "prompt": ask,
                "stem": f"{before}\n\n{lead}" if before else lead}


#: Spec §5.5: a misconception is a KEY — `confuses_meiosis_i_and_ii`, not a
#: sentence. The store only accepts identifier-shaped keys, and a model told
#: only "string" reasonably writes prose.
MAX_MISCONCEPTION_CHARS = 120


def as_misconception_key(value: Any) -> Any:
    """A model's misconception field, as a key the store will accept.

    Normalised rather than refused. It is an optional §5.5 diagnosis field,
    and losing an otherwise good question because the model wrote a sentence
    where a tag belongs is the worse trade — the question teaches, the tag
    only files the mistake. A value with nothing key-like left becomes None,
    which is exactly what "no misconception named" already means.
    """
    if not isinstance(value, str):
        return value
    key = re.sub(r"[^a-z0-9]+", "_", value.strip().lower()).strip("_")
    return key[:MAX_MISCONCEPTION_CHARS].rstrip("_") or None


class BaseKey(StrictModel):
    """The fields every key shares."""

    #: Spec §5.5: the misconception key a wrong answer records. One per item
    #: at most (A144: at most one misconception target per item).
    misconception: Annotated[
        str | None, BeforeValidator(as_misconception_key)
    ] = Field(default=None, max_length=MAX_MISCONCEPTION_CHARS)


class BaseAnswer(StrictModel):
    """Marker for the answer models. Each type adds its own one field."""


def clip_text(value: Any) -> Any:
    """Spec §17: a huge paste is CLIPPED at MAX_TEXT_CHARS, never refused.

    A student who pastes an essay sees a counter and a trimmed box, not an
    error — the answer they meant is in the first two thousand characters,
    and refusing it would lose the attempt entirely. Applied before
    validation, so the field's own max_length never fires on a paste.
    """
    return value[:MAX_TEXT_CHARS] if isinstance(value, str) else value


#: A free-text answer field: clipped on the way in, so every written type
#: agrees on what a too-long answer means.
ClippedText = Annotated[str, BeforeValidator(clip_text), Field(max_length=MAX_TEXT_CHARS)]


def json_int_keys(value: Any) -> Any:
    """A JSON object's keys, as the integers the model declares.

    JSON object keys are ALWAYS strings — the format has no other kind —
    and these models are `strict=True`, which refuses to read `"0"` as `0`.
    So `dict[int, ...]` on an answer could not be satisfied by any client
    at all: `case`, `connect`, `data`, `passage` and `sort` raised
    `ItemInvalid` on every answer ever sent, which escaped as a 500 and
    put "Internal server error." on the screen. Five of the twenty-six
    types could not be answered.

    Strictness is still right for the VALUES — a client sending `"2"`
    where an option index belongs is a client bug, and coercing it hides
    the bug until it grades something wrongly. The keys are not a bug;
    they are what JSON is.

    A key that is not a number is left exactly as it is, so strict
    validation still reports it rather than this quietly dropping it.
    """
    if not isinstance(value, dict):
        return value
    out = {}
    for key, item in value.items():
        if isinstance(key, str):
            try:
                key = int(key)
            except ValueError:
                return value
        out[key] = item
    return out


#: `dict[int, X]` as it arrives over the wire. Use for any answer field
#: keyed by a position — a part, a slot, a left-hand item.
JsonIntKeys = BeforeValidator(json_int_keys)


def check_index(value: int, size: int, what: str) -> None:
    """An index into a list the student was shown, or ItemInvalid.

    The commonest way a generated item is broken: the model names option 4 of
    three. Serving it would mark every answer wrong.
    """
    if not 0 <= value < size:
        raise ItemInvalid(f"{what}: {value} is outside 0..{size - 1}")


def check_distinct(values: list[str], what: str) -> None:
    """Options, buckets or items that must not repeat.

    Two identical options mean a student who knows the answer can pick its
    twin and be graded wrong (the same reasoning as the loop's
    ``duplicate_options`` lint flag).
    """
    seen = [v.strip().casefold() for v in values]
    if len(set(seen)) != len(seen):
        raise ItemInvalid(f"{what}: two entries are the same")


def check_size(values: list, low: int, high: int, what: str) -> None:
    if not low <= len(values) <= high:
        raise ItemInvalid(f"{what}: {len(values)} entries, expected {low}..{high}")


__all__ = [
    "MAX_EXPLANATION_CHARS",
    "MAX_OPTIONS",
    "MAX_PROMPT_CHARS",
    "MAX_STEM_CHARS",
    "MAX_TEXT_CHARS",
    "MIN_OPTIONS",
    "BaseAnswer",
    "BaseKey",
    "BasePayload",
    "ClippedText",
    "Concept",
    "Group",
    "ItemInvalid",
    "Media",
    "Source",
    "StrictModel",
    "check_distinct",
    "check_index",
    "check_size",
    "clamp",
    "clip_list",
    "clip_prose",
    "clip_text",
    "split_long_prompt",
]
