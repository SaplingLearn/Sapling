"""Can this type be built from this material? (spec §16.2, §16.4)

The student picks the question types; the system decides what each one is
built FROM, and whether the material can support it. A `label` with no
diagram, a `calc` in a history course, a `highlight` with no source text:
each is a question that would be worse than no question, and each is caught
here rather than by the writer producing something hollow.

Three answers, and the difference between them is what the student is told:

``fits``        build it.
``general``     the library has nothing, but the type works from course-level
                knowledge. The item is labelled "General practice", honestly.
``substitute``  this type cannot be built for this concept at all. The
                planner uses the closest type the student also selected, and
                the preview SAYS SO: "Label isn't available for these
                concepts, so we used Sequence instead." Silently swapping it
                would make the type picker a lie.

The affordance names are the §16.1 profiler's. A concept with no profile at
all — a course with no library — has none, which is exactly the "new course,
empty library" scenario: every type falls through to `general` or
`substitute`, and nothing pretends to cite material that is not there.

Pure: the catalog and the affordance names. No I/O, no model, no database.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

from services.quiz_v2.catalog import GROUPS, TYPE_KEYS

#: Spec §16.1: what the profiler can find in a chunk.
AFFORDANCES: frozenset[str] = frozenset({
    "definition", "process", "quantity", "dataset", "experiment", "argument",
    "comparison", "structure", "category", "cause_effect", "misconception",
    "example",
})


class Fit(str, Enum):
    FITS = "fits"                 # the material supports it
    GENERAL = "general"           # no material, but the type works anyway
    SUBSTITUTE = "substitute"     # not buildable here; use another type


@dataclass(frozen=True)
class Material:
    """What is known about one concept's material, as the planner has it."""

    #: The §16.1 affordances found on this concept's chunks.
    affordances: frozenset[str] = frozenset()
    #: Spec §16.2: `passage` needs this many words of relevant prose.
    prose_words: int = 0
    #: A curated diagram template matches this concept's tag, or a generated
    #: one verified (§4.16).
    has_diagram: bool = False
    #: The COURSE is quantitative (from the subject or the chunks). `calc`
    #: and `steps` are refused outright in a course that is not.
    quantitative_course: bool = False
    #: A humanities or social-science course, where a written-for-practice
    #: passage is honest rather than a fabrication (§16.2).
    prose_course: bool = False
    #: §16.2: a `connect` whose pairs are synonyms of each other is a
    #: vocabulary drill wearing a relation's clothes.
    distinct_pairs: int = 0
    #: `compare` needs two entities to compare.
    comparable_entities: int = 0
    #: `sort` needs enough members to make the grouping a decision.
    category_members: int = 0
    #: `sequence` needs stages whose order is not arbitrary.
    ordered_stages: int = 0


@dataclass(frozen=True)
class Rule:
    """One row of spec §16.2's table."""

    #: Any ONE of these affordances satisfies the type.
    needs: frozenset[str]
    #: Whether the type may be generated from model knowledge when the
    #: library lacks it.
    general_ok: bool
    #: A one-line reason for the preview when it is substituted.
    reason: str


#: Spec §16.2, row for row.
RULES: dict[str, Rule] = {
    "mc": Rule(frozenset({"definition", "cause_effect", "misconception", "quantity"}),
               True, ""),
    "tf": Rule(frozenset({"definition", "cause_effect", "misconception", "quantity"}),
               True, ""),
    "fill": Rule(frozenset({"definition", "process"}), True, ""),
    "short": Rule(frozenset({"definition", "cause_effect"}), True, ""),
    "build": Rule(frozenset({"definition", "cause_effect", "process"}), True, ""),
    "data": Rule(frozenset({"dataset", "quantity"}), True,
                 "this concept has nothing measurable to chart"),
    "passage": Rule(frozenset({"argument"}), False,
                    "there is no source text for these concepts"),
    "design": Rule(frozenset({"experiment", "cause_effect"}), True,
                   "this concept has no variable to test"),
    "scenario": Rule(frozenset({"cause_effect", "process"}), True, ""),
    "why": Rule(frozenset({"cause_effect", "misconception"}), True, ""),
    "case": Rule(frozenset({"example", "cause_effect"}), True, ""),
    "explain": Rule(frozenset({"cause_effect", "process", "argument"}), True, ""),
    "connect": Rule(frozenset({"definition", "cause_effect"}), True,
                    "there are not enough distinct pairs to match"),
    "compare": Rule(frozenset({"comparison"}), True,
                    "there is only one thing here to compare"),
    "flaw": Rule(frozenset({"process", "quantity", "argument"}), True, ""),
    "dialogue": Rule(frozenset({"misconception", "cause_effect"}), True, ""),
    "label": Rule(frozenset({"structure"}), True,
                  "there is no diagram for these concepts"),
    "sequence": Rule(frozenset({"process"}), True,
                     "these stages have no order to put them in"),
    "sketch": Rule(frozenset({"quantity"}), True,
                   "there is nothing here that changes over time"),
    "sort": Rule(frozenset({"category"}), True,
                 "there are not enough items to group"),
    "highlight": Rule(frozenset({"argument", "process"}), False,
                      "there is no source text to highlight"),
    "position": Rule(frozenset({"quantity", "comparison", "category"}), True,
                     "there is nothing here to put in order"),
    "calc": Rule(frozenset({"quantity"}), True,
                 "this course has nothing to calculate"),
    "steps": Rule(frozenset({"quantity"}), True,
                  "this course has nothing to work through"),
    "manip": Rule(frozenset({"quantity", "process"}), True, ""),
    "predict": Rule(frozenset({"cause_effect"}), True, ""),
}

if set(RULES) != set(TYPE_KEYS):  # pragma: no cover - import-time guard
    raise RuntimeError(
        f"quiz v2 fit rules and catalog disagree: {sorted(set(RULES) ^ set(TYPE_KEYS))}"
    )

#: Spec §16.2 "never serve when": the hard refusals, which no amount of
#: general knowledge rescues. Each is a question that would be worse than no
#: question.
MIN_CONNECT_PAIRS = 4
MIN_COMPARE_ENTITIES = 2
MIN_SORT_MEMBERS = 6
MIN_SEQUENCE_STAGES = 3
MIN_PASSAGE_WORDS = 150


def _never(type_key: str, material: Material) -> str | None:
    """The §16.2 "never serve when" reason, or None."""
    if type_key in ("calc", "steps") and not material.quantitative_course:
        return RULES[type_key].reason
    if type_key == "label" and not material.has_diagram:
        return RULES["label"].reason
    if type_key in ("passage", "highlight"):
        # Material-only (§16.2). A passage may be WRITTEN for practice in a
        # humanities course, clearly labelled; inventing a source in a
        # physics course and asking what it argues is a fabrication.
        if material.prose_words >= MIN_PASSAGE_WORDS:
            return None
        if type_key == "passage" and material.prose_course:
            return None
        return RULES[type_key].reason
    if type_key == "connect" and material.distinct_pairs and \
            material.distinct_pairs < MIN_CONNECT_PAIRS:
        return RULES["connect"].reason
    if type_key == "compare" and material.comparable_entities and \
            material.comparable_entities < MIN_COMPARE_ENTITIES:
        return RULES["compare"].reason
    if type_key == "sort" and material.category_members and \
            material.category_members < MIN_SORT_MEMBERS:
        return RULES["sort"].reason
    if type_key == "sequence" and material.ordered_stages and \
            material.ordered_stages < MIN_SEQUENCE_STAGES:
        return RULES["sequence"].reason
    return None


@dataclass(frozen=True)
class Verdict:
    fit: Fit
    #: Why it was substituted — shown in the preview, empty otherwise.
    reason: str = ""

    @property
    def servable(self) -> bool:
        return self.fit is not Fit.SUBSTITUTE


def fit_for(type_key: str, material: Material) -> Verdict:
    """Whether `type_key` can be built for a concept with this material."""
    if type_key not in RULES:
        raise KeyError(type_key)
    blocked = _never(type_key, material)
    if blocked:
        return Verdict(Fit.SUBSTITUTE, blocked)
    rule = RULES[type_key]
    if rule.needs & material.affordances:
        return Verdict(Fit.FITS)
    if rule.general_ok:
        return Verdict(Fit.GENERAL)
    return Verdict(Fit.SUBSTITUTE, rule.reason)


def substitute_for(
    type_key: str, selected: list[str], material: Material
) -> tuple[str | None, str]:
    """The closest SELECTED type that does fit, and the preview's reason.

    Only from what the student selected (spec §16.4): the type picker is a
    hard constraint on the set, and quietly adding a type they turned off
    would make their choice meaningless. Closest means the same group first
    — a Visual type replaced by another Visual type — then anything they
    selected, then `mc`, which fits almost everywhere.

    Returns (None, reason) when nothing they chose can be built: the preview
    says so and offers Setup rather than serving filler.
    """
    reason = fit_for(type_key, material).reason or RULES[type_key].reason
    from services.quiz_v2.catalog import BY_KEY

    group = BY_KEY[type_key].group
    others = [k for k in selected if k != type_key and k in RULES]
    same_group = [k for k in others if BY_KEY[k].group == group]

    for candidate in (*same_group, *others):
        if fit_for(candidate, material).servable:
            return candidate, reason
    if "mc" in selected and fit_for("mc", material).servable:
        return "mc", reason
    return None, reason


def preview_note(original: str, replacement: str | None, reason: str) -> str:
    """The line the preview shows (spec §16.4).

    Named rather than generic: "Label isn't available for these concepts, so
    we used Sequence instead" tells the student what happened and why, where
    "some types were unavailable" tells them nothing.
    """
    from services.quiz_v2.catalog import BY_KEY

    name = BY_KEY[original].name
    if replacement is None:
        return f"{name} isn't available for these concepts — {reason}."
    return f"{name} isn't available for these concepts, so we used {BY_KEY[replacement].name} instead."


__all__ = [
    "AFFORDANCES",
    "GROUPS",
    "MIN_COMPARE_ENTITIES",
    "MIN_CONNECT_PAIRS",
    "MIN_PASSAGE_WORDS",
    "MIN_SEQUENCE_STAGES",
    "MIN_SORT_MEMBERS",
    "RULES",
    "Fit",
    "Material",
    "Rule",
    "Verdict",
    "fit_for",
    "preview_note",
    "substitute_for",
]
