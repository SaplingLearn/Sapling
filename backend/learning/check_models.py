"""Check item models, word constants and identity (spec §2, §3.4; §13 A34, A37).

The shapes a check item is drafted and stored in, the word lists the other
check modules share, the question hash and item id, and `common_wrong` (which
the draft model itself calls). Pure. Split out of learning/checks.py, which
re-exports every name here and carries the full account.
"""

from __future__ import annotations

import hashlib
import re
from typing import Literal

from pydantic import BaseModel, Field

from learning.params import (
    CHECK_HASH_VERSION,
    CHECK_ITEM_FINAL_ANSWER_MAX_TOKENS,
    CHECK_ITEM_MC_OPTIONS,
    CHECK_ITEM_MIN_RUBRIC,
    CHECK_ITEM_MIN_WRONG,
)

_SEP = "\x1f"  # unit separator: never appears in normalized text
_STEP_LINE = re.compile(r"^\s*\d+[.)]", re.MULTILINE)  # a numbered step, A17/A22
_WORD = re.compile(r"\w+")
# Leak-comparison tokens: a word (a number's decimal points and the letters
# after it included, so "2.5", "2x" and "2.5x" are one token each), or one
# math symbol. Sentence punctuation (. , ; : ! ? quotes brackets dashes) is not
# a token, so a reference ending in "." still matches mid-sentence; operators
# are, so "x = 2" is not found inside "x + 2 = 4". Every token is a whole run
# of the plain \w+ tokenizer's tokens, or a symbol it dropped.
_LEAK_TOKEN = re.compile(r"\d+(?:\.\d+)*\w*|\w+|[+\-*/=<>^%×÷±≤≥≠≈√∑∏∫∂∞→←⇒⇔]")
# Concept-name tokens shorter than this ("of", "to", "a") say nothing about
# which passage discusses the concept, so rank_chunks_for_concept ignores them.
# The one small literal the PKG-04 prompt allows here: a tokenizer floor, not a
# loop tuning knob, so it does not live in learning/params.py.
_MIN_TOKEN_LEN = 3
# English function words of that length or more. They occur in almost any
# passage, so a match on one says nothing about the concept: without this,
# "Causes of the French Revolution" met the backfill's relevance floor (A23)
# against a CS passage through "the" and was drafted from unrelated text.
# Every NLTK English stopword of that length (its contractions split by the
# \w+ tokenizer: "don't" -> "don"), plus the determiners, quantifiers,
# conjunctions and adverbs it leaves out ("every", "one", "since", "however").
# Content words stay, however common ("use", "force", "case").
_STOPWORDS = frozenset(
    """
    about above across after again against ain all almost along already also
    although always among amongst and another any anyone anything are aren
    because been before being below between beyond both but can cannot could
    couldn despite did didn does doesn doing don down during each either else
    even ever every everyone everything few for from further hadn has hasn have
    had haven having hence her here hers herself him himself his how however indeed
    instead into isn its itself just like many may might mightn more most much
    must mustn myself needn neither never none nor not nothing now off often once
    one only onto other our ours ourselves out over own per perhaps quite rather
    same several shall shan she should shouldn since some someone something still
    such than that the their theirs them themselves then there therefore these
    they this those though through throughout thus too toward towards under
    unless until upon very via was wasn were weren what whatever when whenever
    where whereas wherever whether which whichever while who whoever whom whose
    why will with within without won would wouldn yet you your yours yourself
    yourselves
    """.split()
)
# Articles and determiners the concept-name rule looks past (A34): they add
# nothing a hint naming the concept would not also say.
_DETERMINERS = frozenset({"the", "a", "an", "its", "their", "this", "that", "these", "those"})
# The regular English plural endings the concept-name rule reads on the
# concept's last word ("base case" / "base cases", "class" / "classes"), and
# a consonant + "y" that takes "-ies" ("fallacy" / "fallacies": the A37 third
# review's live check stored "Logical fallacy" for "Logical Fallacies").
_PLURAL_ENDINGS = ("s", "es")
_Y, _IES = "y", "ies"
_VOWELS = frozenset("aeiou")
_HYPHEN = "-"
_MC_REASON = "mc_reason"
_NUMERIC = "numeric"


class RubricItem(BaseModel):
    id: str
    text: str


class WrongReason(BaseModel):
    key: str
    text: str


class Option(BaseModel):
    letter: str
    text: str
    wrong_key: str | None = None  # None on the correct option


class CheckItem(BaseModel):
    """One stored check item, DECRYPTED. A course asset keyed on
    (course_id, concept_key) — no node_id (A2)."""

    id: str
    course_id: str
    concept_key: str
    document_id: str | None = None
    format: str
    difficulty: int
    prompt: str
    reference_answer: str
    rubric: list[RubricItem]
    common_wrong: list[WrongReason]
    options: list[Option] | None = None
    correct_option: str | None = None
    answer_kind: Literal["free", "numeric"] = "free"
    canonical_answer: str | None = None
    tolerance: float | None = None
    canonical_verified: bool = False
    stepwise: bool = False
    source_chunk_ids: list[str]
    question_hash: str
    graded: bool = False
    created_at: str | None = None
    # A140 / W4.1b: how the item presents the idea (verbal|symbolic|numeric|
    # visual|applied). Loaded on the request-path decrypt; pose attaches a
    # withheld figure slot when `visual`. Default / unknown → None = no figure.
    surface_representation: str | None = None
    # A34: None on a row drafted before the column existed — never served
    # (is_servable); scripts/backfill_check_items.py regenerates its concept.
    final_answer: str | None = None
    # A113: learning.item_lint's flags ([] = clean); None on a row stored
    # before the linter ran (scripts/backfill_check_item_lint.py fills it).
    lint_flags: list[str] | None = None


class OptionDraft(BaseModel):
    """One mc_reason option as the agent states it (§13 A37). No letter: code
    letters the options and places the correct one after validation. A
    distractor carries its own misconception as two flat scalars (a nested
    {key, text} model would be an optional nested model on the correct option
    and take the output past the #153 budget of 20 properties)."""

    text: str = Field(
        description=(
            "the option exactly as the student reads it; at most "
            f"{CHECK_ITEM_FINAL_ANSWER_MAX_TOKENS} tokens (the correct one is the final_answer); "
            "as long and as detailed as the other options (the correct one is never the "
            "longest) and never its own reason (the answer alone, no 'because' or '; <why>' "
            "clause)"
        )
    )
    is_correct: bool = Field(
        description="true on exactly one option, the correct answer; false on every distractor"
    )
    misconception_key: str | None = Field(
        default=None,
        description=(
            "null on the correct option; on a distractor, a short snake_case id of the "
            "misconception that makes it tempting, different on each distractor (reuse the "
            "same id across items for the same misconception)"
        ),
    )
    misconception_text: str | None = Field(
        default=None,
        description=(
            "null on the correct option; on a distractor, one sentence describing that "
            "misconception (each distractor states a different one)"
        ),
    )


class CheckItemDraft(BaseModel):
    """The agent's per-item output. Flat — str / int / bool / list[str] —
    except `options`, one list of small objects (§13 A37;
    docs/attempts/2026-05-03-orchestrator-schema-complexity.md)."""

    concept: str = Field(
        description="which of this call's concepts the item assesses, copied exactly"
    )
    format: str = Field(description="one of free | teachback | mc_reason")
    difficulty: int = Field(description="1 recall, 2 application, 3 transfer")
    prompt: str
    options: list[OptionDraft] = Field(
        default_factory=list,
        description=(
            f"mc_reason only: exactly {CHECK_ITEM_MC_OPTIONS} options, the correct one first "
            "(is_correct true, both misconception fields null), then the distractors "
            "(is_correct false, each with its own misconception_key and misconception_text); "
            "[] for free and teachback"
        ),
    )
    reference_answer: str = Field(
        description="complete model answer; its LAST sentence is 'Final answer: <final_answer>.'"
    )
    final_answer: str = Field(
        description=(
            "the final answer reference_answer concludes with, copied word for word from "
            "its closing 'Final answer:' sentence without the label; at most "
            f"{CHECK_ITEM_FINAL_ANSWER_MAX_TOKENS} tokens"
        )
    )
    rubric: list[str] = Field(
        default_factory=list,
        description=(
            f"every format: at least {CHECK_ITEM_MIN_RUBRIC} criteria, each one binary check a "
            "grader marks present or absent; for mc_reason they judge the student's reason"
        ),
    )
    wrong_keys: list[str] = Field(
        default_factory=list,
        description=(
            f"free and teachback, never empty: at least {CHECK_ITEM_MIN_WRONG} snake_case "
            "misconception id(s), same length as wrong_texts; [] for mc_reason (each distractor "
            "states its own misconception)"
        ),
    )
    wrong_texts: list[str] = Field(
        default_factory=list,
        description="wrong_texts[i] describes wrong_keys[i]; [] for mc_reason",
    )
    answer_kind: str = "free"
    canonical_answer: str = ""  # numeric only; "" = none
    tolerance: str = ""  # "" = none; parsed in code
    stepwise: bool = Field(
        default=False, description="true only if reference_answer has numbered step lines"
    )
    chunk_ids: list[str] = Field(default_factory=list)


# ── identity ───────────────────────────────────────────────────────────────


def normalize(value) -> str:
    """Whitespace runs collapse to one space, then casefold (the
    quiz_identity.normalize_text idea, copied — not imported)."""
    if value is None:
        return ""
    return " ".join(str(value).split()).casefold()


def _sha256(body: str) -> str:
    # errors="replace": a lone surrogate must not raise; identity is metadata.
    return hashlib.sha256(body.encode("utf-8", errors="replace")).hexdigest()


def question_hash(prompt_plaintext) -> str:
    """Full sha256 hex of the version tag and the normalized PLAINTEXT prompt.
    Reads CHECK_HASH_VERSION at call time: bumping it re-keys every item."""
    return _sha256(f"{CHECK_HASH_VERSION}{_SEP}{normalize(prompt_plaintext)}")


def item_id(course_id: str, concept_key: str, question_hash: str) -> str:
    """Primary key of an item: stable per (course_id, concept_key,
    question_hash), so a re-run upserts onto the same row (A2)."""
    return _sha256(f"{course_id}{_SEP}{concept_key}{_SEP}{question_hash}")


def common_wrong(draft: CheckItemDraft) -> list[WrongReason]:
    """The common wrong reasons an item is stored with (common_wrong_json):
    for mc_reason, each distractor's misconception in the order the agent
    wrote the distractors — the draft's own wrong_keys / wrong_texts are not
    read — and for free and teachback, wrong_keys paired with wrong_texts.
    For a draft validate_draft passed."""
    if draft.format == _MC_REASON:
        return [
            WrongReason(key=o.misconception_key or "", text=o.misconception_text or "")
            for o in draft.options
            if not o.is_correct
        ]
    # Not strict: validate_draft lints the wrong texts of a draft whose two
    # lists differ in length too (it reports the mismatch itself).
    pairs = zip(draft.wrong_keys, draft.wrong_texts, strict=False)
    return [WrongReason(key=k, text=t) for k, t in pairs]
