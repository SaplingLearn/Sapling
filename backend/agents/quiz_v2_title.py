"""A quiz v2 session's title: the gist of what it is for, in a few words.

"Pointers and memory", "Midterm 2: recursion and Big-O", "Meiosis: the two
divisions". Shown in the question screen's top bar and in History, where a
list of concept names ("Variables and Types · Control Flow +2 more") says
what was picked but not what the quiz is about.

One call per session, written while its questions are (`services/quiz_v2/
wire.py::_build`), never before the create request answers. A call that
fails leaves the session without a title, and the screens fall back to the
concept names: nothing waits on it.

What it is given: the session's concept names and the student's "Studying
for" choice ("Midterm 2", "Whole course", a file name). Both come from the
student's course and their own typing, so they reach the model as quoted
data.

Claude's strict JSON mode cannot hold a length at decode time (CLAUDE.md),
so the title is cleaned and clipped here, before Pydantic checks it.
"""

from __future__ import annotations

import logging
import re
import unicodedata
from typing import Annotated

from pydantic import BaseModel, BeforeValidator, Field
from pydantic_ai import Agent

from agents._providers import model_for
from agents.deps import SaplingDeps
from services.prompt_safety import INJECTION_GUARD_PROMPT, wrap_untrusted

logger = logging.getLogger("sapling.agents.quiz_v2_title")

#: The longest title kept. A top bar holds about this much beside the
#: question counter; a longer one is cut at a word boundary.
MAX_TITLE_CHARS = 48

#: How much of the student's "Studying for" choice is read.
MAX_PURPOSE_CHARS = 80

#: How many concept names are given, and how much of each. A title names
#: what they share; the twentieth name does not change it.
MAX_CONCEPTS = 20
MAX_CONCEPT_CHARS = 80

_QUOTES = "\"'`“”‘’«»"
#: What a title does not end on: punctuation, and the little words a cut
#: at a word boundary can leave hanging ("Recursion and").
_TRAILING_PUNCT = " .,;:!?-–—/&|·…"
_HANGING_WORDS = frozenset({
    "a", "an", "and", "as", "at", "by", "for", "from", "in", "into", "of",
    "on", "or", "the", "to", "vs", "with",
})
_LABEL = re.compile(r"^(?:quiz\s+)?title\s*:\s*", re.IGNORECASE)

_SYSTEM_PROMPT = (
    "You name a practice quiz for a student. You are given the CONCEPTS the "
    "quiz covers and what the student is STUDYING FOR. Write one short "
    "title that says what the quiz is about.\n"
    "Rules:\n"
    "- 2 to 6 words, plain sentence case (capitalise the first word and "
    "proper nouns only).\n"
    "- Name the topic the concepts share, as one idea: a unifying theme, "
    "not a list of the concepts. Two closely related concepts may be "
    "joined with 'and'.\n"
    "- When the student is studying for an exam or a test (for example "
    "'Midterm 2' or 'Final exam'), you may lead with its name and a colon: "
    "'Midterm 2: recursion and Big-O'. Otherwise do not mention what they "
    "are studying for. Never use a file name in the title.\n"
    "- No quotation marks, no emoji, no trailing period, and no words like "
    "'quiz', 'practice' or 'review'.\n"
    "Return the title only."
)


def _is_emoji(ch: str) -> bool:
    # So: other symbols (emoji, dingbats); Cs/Co: surrogates and private use;
    # the variation selector and the zero-width joiner glue emoji together.
    return unicodedata.category(ch) in ("So", "Cs", "Co") or ch in "️‍"


def clean_title(value):
    """A model's title as the screens show it, or the value unchanged when it
    is not a string (Pydantic then rejects it).

    First line only; no label ("Title:"), quotes or emoji; spaces collapsed;
    no trailing punctuation; at most `MAX_TITLE_CHARS`, cut at a word
    boundary and never left ending on "and" or "of". An empty result stays
    empty, and the field's `min_length` refuses it.
    """
    if not isinstance(value, str):
        return value
    text = value.strip().splitlines()[0] if value.strip() else ""
    text = _LABEL.sub("", text)
    text = "".join(ch for ch in text if not _is_emoji(ch) and ch not in _QUOTES)
    text = " ".join(text.split())
    if len(text) > MAX_TITLE_CHARS:
        head = text[:MAX_TITLE_CHARS + 1]
        cut = head.rfind(" ")
        clipped = head[:cut] if cut > 0 else text[:MAX_TITLE_CHARS]
        logger.warning("clipped quiz_v2 title from %d to %d chars",
                       len(text), len(clipped))
        text = clipped
    return _trim_end(text)


def _trim_end(text: str) -> str:
    while True:
        trimmed = text.rstrip(_TRAILING_PUNCT)
        words = trimmed.split(" ")
        if len(words) > 1 and words[-1].lower() in _HANGING_WORDS:
            trimmed = " ".join(words[:-1])
        if trimmed == text:
            return text
        text = trimmed


class QuizTitle(BaseModel):
    title: Annotated[str, BeforeValidator(clean_title)] = Field(
        min_length=1,
        max_length=MAX_TITLE_CHARS,
        description="2 to 6 words, sentence case, no quotes, no trailing period.",
    )


def build_agent() -> Agent[SaplingDeps, QuizTitle]:
    """One Agent per module (loop spec §8 invariant 12)."""
    return Agent(
        model_for("quiz_v2_title"),
        output_type=QuizTitle,
        deps_type=SaplingDeps,
        system_prompt=_SYSTEM_PROMPT + "\n" + INJECTION_GUARD_PROMPT,
        name="quiz_v2_title",
    )


def title_message(concepts: list[str], purpose: str | None = None) -> str:
    """The user message: the concept names, then what the quiz is for.

    Each name and the purpose are quoted data: a concept name comes from a
    student's own uploads, and the purpose can be a file name they chose.
    """
    names = [n.strip()[:MAX_CONCEPT_CHARS] for n in concepts if n and n.strip()]
    names = list(dict.fromkeys(names))[:MAX_CONCEPTS]
    lines = [f"CONCEPTS: {len(names)}"]
    for n, name in enumerate(names, start=1):
        lines.append(f"\nCONCEPT {n}")
        lines.append(wrap_untrusted(name, "course concept name"))
    purpose = (purpose or "").strip()[:MAX_PURPOSE_CHARS]
    lines.append("\nSTUDYING FOR")
    lines.append(wrap_untrusted(purpose, "student's choice") or "(not given)")
    return "\n".join(lines)


__all__ = [
    "MAX_CONCEPTS",
    "MAX_PURPOSE_CHARS",
    "MAX_TITLE_CHARS",
    "QuizTitle",
    "build_agent",
    "clean_title",
    "title_message",
]
