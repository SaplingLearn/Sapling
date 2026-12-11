"""The 26 question types, the presets and the lengths (spec §4, §9.1, §16.2).

One table, read by everything: the planner picks types from it, the writer
builds each item's schema from it, the session budget sums its recommended
times, ``GET /api/quiz/v2/config`` serves it to the client, and the frontend
type picker renders it. A second copy of any of these numbers would drift.

Names, groups and the per-type recommended seconds are the design reference's
(``docs/design/quiz-v2-reference/Quiz Setup.dc.html``: ``QT``, ``GROUPS``,
``AIM``), so the picker and the stopwatch agree with the simulation exactly.

Pure data: no I/O, no model, no database.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

#: How an item is graded (spec §4 table, "Grader" column).
#:  - ``deterministic``: server code decides, always.
#:  - ``deterministic_then_ai``: server code first; the AI grader only for what
#:    an exact match cannot settle (a free blank, an unlisted phrasing).
#:  - ``deterministic_and_ai``: fixed parts in code, a written part by rubric.
#:  - ``ai``: the learning loop's rubric grader (spec §5.3).
GraderKind = Literal["deterministic", "deterministic_then_ai", "deterministic_and_ai", "ai"]

#: The five groups the type picker shows, in the reference's order.
GROUPS: tuple[str, ...] = ("Recall", "Exam-style", "Concepts", "Visual", "Calculate and apply")


@dataclass(frozen=True)
class QuestionType:
    """One of the 26 types. ``key`` is what is stored in ``quiz_items.type``."""

    key: str
    name: str                      # what the student sees in the picker
    group: str                     # one of GROUPS
    recommended_ms: int            # the stopwatch hint; the session budget sums these
    grader: GraderKind
    partial_credit: bool           # whether credit can land strictly between 0 and 1
    #: True when the type takes long enough that too many make a slog: the
    #: planner caps these at 30% of a session (spec §6.3).
    long_form: bool = False

    def __post_init__(self) -> None:
        if self.group not in GROUPS:
            raise ValueError(f"{self.key}: unknown group {self.group!r}")
        if self.recommended_ms <= 0:
            raise ValueError(f"{self.key}: recommended_ms must be positive")


def _t(key, name, group, seconds, grader, partial, *, long_form=False) -> QuestionType:
    return QuestionType(key, name, group, seconds * 1000, grader, partial, long_form)


#: Spec §4's table, in its order. The planner cycles this list, so the order is
#: the tie-break between two types a preset weights the same.
TYPES: tuple[QuestionType, ...] = (
    # Recall
    _t("mc", "Multiple choice", "Recall", 45, "deterministic", True),
    _t("tf", "True or false", "Recall", 30, "deterministic", False),
    _t("fill", "Fill the gap", "Recall", 45, "deterministic_then_ai", True),
    _t("short", "Short answer", "Recall", 75, "deterministic_then_ai", True),
    # Exam-style
    _t("data", "Data & graphs", "Exam-style", 90, "deterministic", True),
    _t("passage", "Passage & sources", "Exam-style", 210, "deterministic", True,
       long_form=True),
    _t("design", "Design a study", "Exam-style", 120, "deterministic", True,
       long_form=True),
    _t("scenario", "New scenario", "Exam-style", 120, "ai", True, long_form=True),
    _t("why", "Answer + reason", "Exam-style", 75, "deterministic", True),
    _t("case", "Case study", "Exam-style", 180, "deterministic_and_ai", True,
       long_form=True),
    # Concepts
    _t("explain", "Explain", "Concepts", 150, "ai", True, long_form=True),
    _t("connect", "Connect", "Concepts", 75, "deterministic", True),
    _t("compare", "Compare", "Concepts", 105, "deterministic_then_ai", True),
    _t("flaw", "Spot the flaw", "Concepts", 75, "deterministic_and_ai", True),
    _t("dialogue", "Dialogue", "Concepts", 150, "ai", True, long_form=True),
    # Visual
    _t("label", "Label", "Visual", 75, "deterministic", True),
    _t("sequence", "Sequence", "Visual", 60, "deterministic", True),
    _t("sketch", "Sketch", "Visual", 75, "deterministic", True),
    _t("sort", "Sort", "Visual", 75, "deterministic", True),
    _t("highlight", "Highlight", "Visual", 60, "deterministic", True),
    _t("position", "Position", "Visual", 60, "deterministic", True),
    # Calculate and apply
    _t("calc", "Calculate", "Calculate and apply", 105, "deterministic", True),
    _t("steps", "Worked problem", "Calculate and apply", 150, "deterministic", True,
       long_form=True),
    _t("manip", "Manipulate", "Calculate and apply", 60, "deterministic", False),
    _t("predict", "Predict & reveal", "Calculate and apply", 60, "deterministic", False),
    _t("build", "Build", "Calculate and apply", 60, "deterministic", False),
)

BY_KEY: dict[str, QuestionType] = {t.key: t for t in TYPES}
TYPE_KEYS: frozenset[str] = frozenset(BY_KEY)

#: Spec §4: variants are not separate types. ``quiz_items.variant`` holds one
#: of these; None means the type's plain form.
VARIANTS: dict[str, tuple[str, ...]] = {
    "mc": ("mc.single", "mc.multi", "mc.tf_calc"),
    "tf": ("tf.calc",),
    "sequence": ("sequence.time", "sequence.rank"),
    "fill": ("fill.single", "fill.multi"),
}

#: One slot in this many of a type is its alternate form: "Select all that
#: apply" for `mc`, a ranking for `sequence`. The SECOND of every three, so a
#: session with two of the type already has one, and a session of only that
#: type is still two-thirds the form a student expects.
VARIANT_EVERY = 3

#: The payload flags a deliberate variant stands for. Once the planner has
#: asked for the variant the flag is the server's fact, exactly as the
#: concept and the source are: a writer that wrote a ranking and forgot
#: ``rank`` would otherwise be shown with the caption for a timeline.
VARIANT_FLAGS: dict[str, dict[str, bool]] = {
    "mc.multi": {"multi": True},
    "mc.tf_calc": {"calculation": True},
    "tf.calc": {"calculation": True},
    "sequence.rank": {"rank": True},
}

#: The preset whose `mc` and `tf` are worded as calculations (spec §4).
CALCULATION_PRESET = "calc"


def planned_variant(type_key: str, nth: int, *, calculation: bool = False) -> str | None:
    """The variant the planner asks for on the `nth` slot (from 0) of a type.

    Deterministic, like the rest of the plan: which slot is the multi-select
    is a count, never a draw. `fill` is not planned: one gap or several is
    the sentence's own shape, and `variant_of` records which it came out as.
    """
    alternate = nth % VARIANT_EVERY == 1
    if type_key == "mc":
        if alternate:
            return "mc.multi"
        return "mc.tf_calc" if calculation else "mc.single"
    if type_key == "sequence":
        return "sequence.rank" if alternate else "sequence.time"
    if type_key == "tf":
        return "tf.calc" if calculation else None
    return None


def variant_of(type_key: str, payload: dict) -> str | None:
    """The variant an item IS, read off what was written (``quiz_v2_items.variant``).

    From the payload rather than the plan, so the column never claims a
    multi-select the writer did not write. None for a type with no variants.
    """
    if type_key == "mc":
        if payload.get("multi") is True:
            return "mc.multi"
        return "mc.tf_calc" if payload.get("calculation") is True else "mc.single"
    if type_key == "tf":
        return "tf.calc" if payload.get("calculation") is True else None
    if type_key == "sequence":
        return "sequence.rank" if payload.get("rank") is True else "sequence.time"
    if type_key == "fill":
        blanks = sum(1 for part in payload.get("segments") or [] if isinstance(part, dict))
        return "fill.multi" if blanks > 1 else "fill.single"
    return None

#: Spec §6.3: long types are capped at this share of a session, so a Deep quiz
#: cannot be twenty passages.
LONG_FORM_MAX_SHARE = 0.30

#: Spec §4.15: at most one dialogue per session — it is a conversation, and two
#: in one sitting is a different product.
MAX_DIALOGUE_PER_SESSION = 1


@dataclass(frozen=True)
class Length:
    """One of the three session lengths (spec §3.1 ``length``)."""

    key: str
    name: str
    items: int


LENGTHS: tuple[Length, ...] = (
    Length("quick", "Quick", 5),
    Length("standard", "Standard", 12),
    Length("deep", "Deep", 20),
)
LENGTH_BY_KEY: dict[str, Length] = {length.key: length for length in LENGTHS}
DEFAULT_LENGTH = "standard"


@dataclass(frozen=True)
class Preset:
    """A named type mix (spec §3.1 ``preset``).

    ``types`` is the mix in weight order: the planner prefers the earlier keys
    and falls back down the list when one does not fit the material (§16.4).
    ``custom`` carries no mix — the student picked the set themselves.
    """

    key: str
    name: str
    blurb: str
    types: tuple[str, ...]


PRESETS: tuple[Preset, ...] = (
    # The exam slot: matched to the next exam when one is on the calendar,
    # otherwise the generic exam-style mix below (spec §16.4).
    Preset("ai_next_exam", "Best for next exam", "",
           ("data", "case", "design", "scenario", "why", "steps", "explain", "short",
            "compare", "mc")),
    Preset("exam_style", "Exam-style", "Common exam formats",
           ("passage", "data", "steps", "design", "case", "scenario", "why", "mc",
            "short", "explain")),
    Preset("learn", "Learn it", "Hands-on, step by step",
           ("build", "manip", "dialogue", "predict", "sequence", "label", "connect",
            "fill", "sort", "highlight")),
    Preset("concept", "Conceptual", "Explain and reason",
           ("explain", "passage", "scenario", "why", "connect", "compare", "flaw",
            "short")),
    Preset("calc", "Calculation", "Numbers and graphs",
           ("steps", "calc", "mc", "tf", "data", "manip", "sketch", "predict",
            "position")),
    Preset("recall", "Quick recall", "Fast fact checks",
           ("mc", "tf", "fill", "short", "sequence", "sort")),
    Preset("custom", "Custom mix", "", ()),
)
PRESET_BY_KEY: dict[str, Preset] = {p.key: p for p in PRESETS}
DEFAULT_PRESET = "ai_next_exam"


#: Spec §3.1: where a session was started from. The same eight values the
#: `quiz_v2_sessions.entry` CHECK constraint allows — a row with anything
#: else is REFUSED by the database, so an unrecognised entry has to be
#: normalised here rather than passed through. The client's `?from=` uses a
#: different vocabulary (`hub`, `link`, `nav`); mapping it is the frontend's
#: job (`lib/quizV2/entry.ts`), and this is the backstop for everything that
#: does not.
ENTRIES: tuple[str, ...] = (
    "hub_up_next", "builder", "study_guide", "tree",
    "quick_review", "files", "notes", "dashboard",
)
DEFAULT_ENTRY = "builder"


def entry_or_default(value) -> str:
    """One of §3.1's entries, whatever the caller sent.

    A quiz that fails to generate because a link spelled its origin
    differently is the worst possible trade: the entry is telemetry, and
    telemetry must never be the reason a student does not get their quiz.
    """
    found = str(value or "")
    return found if found in ENTRIES else DEFAULT_ENTRY


def session_budget_ms(type_keys) -> int:
    """The session stopwatch budget: the sum of the served items' recommended
    times (spec §3.1 ``budget_ms``). An unknown key raises rather than being
    skipped — a silently dropped item would under-report the budget."""
    return sum(BY_KEY[key].recommended_ms for key in type_keys)


def config_payload() -> dict:
    """``GET /api/quiz/v2/config``: everything the client needs to draw the
    Setup screen without a second round trip (spec §7)."""
    return {
        "types": [
            {
                "key": t.key,
                "name": t.name,
                "group": t.group,
                "recommended_ms": t.recommended_ms,
                "grader": t.grader,
                "partial_credit": t.partial_credit,
                "long_form": t.long_form,
                "variants": list(VARIANTS.get(t.key, ())),
            }
            for t in TYPES
        ],
        "groups": list(GROUPS),
        "presets": [
            {"key": p.key, "name": p.name, "blurb": p.blurb, "types": list(p.types)}
            for p in PRESETS
        ],
        "lengths": [{"key": le.key, "name": le.name, "items": le.items} for le in LENGTHS],
        "defaults": {"preset": DEFAULT_PRESET, "length": DEFAULT_LENGTH},
    }


__all__ = [
    "BY_KEY",
    "CALCULATION_PRESET",
    "DEFAULT_ENTRY",
    "DEFAULT_LENGTH",
    "DEFAULT_PRESET",
    "GROUPS",
    "LENGTHS",
    "LENGTH_BY_KEY",
    "LONG_FORM_MAX_SHARE",
    "MAX_DIALOGUE_PER_SESSION",
    "PRESETS",
    "ENTRIES",
    "PRESET_BY_KEY",
    "TYPES",
    "TYPE_KEYS",
    "VARIANTS",
    "VARIANT_EVERY",
    "VARIANT_FLAGS",
    "GraderKind",
    "Length",
    "Preset",
    "QuestionType",
    "config_payload",
    "entry_or_default",
    "planned_variant",
    "session_budget_ms",
    "variant_of",
]
