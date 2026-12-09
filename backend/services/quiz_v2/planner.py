"""What the session asks, before anything is written (spec §6.3).

Deterministic, and deliberately so: no model decides how many questions a
concept gets or what type they are. A planner that asked a model would be
slower, unreproducible, and impossible to reason about when a student says
"why did it give me six questions about mitosis".

It decides four things, in order:

1. **How many items each concept gets** — proportional to NEED, with a floor
   of one each, because a student who selected a concept asked about it.
2. **Which prerequisites to warm up on** — at most two, and only when a
   prerequisite is genuinely weak. A warm-up is a kindness, not a detour.
3. **What type each item is** — cycling the preset's mix, filtered by what
   the material can support (§16.2), capped so a session is not all long
   types or two dialogues.
4. **How hard** — from the student's mastery of that concept, so a quiz on
   something they have nearly got asks harder questions than one on
   something they have just met.

Pure: the catalog, the fit rules and arithmetic. No I/O, no model, no
database — the mastery, the staleness, the misconceptions and the material
are read by the session service and handed in.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field, replace
from typing import Container

from services.quiz_v2.catalog import (
    BY_KEY,
    CALCULATION_PRESET,
    LENGTH_BY_KEY,
    LONG_FORM_MAX_SHARE,
    MAX_DIALOGUE_PER_SESSION,
    PRESET_BY_KEY,
    TYPE_KEYS,
    planned_variant,
)
from services.quiz_v2.fit import Material, fit_for, substitute_for

#: Spec §6.3's need formula.
STALE_NEED = 0.3
MISCONCEPTION_NEED = 0.4

#: Spec §6.3: at most two prerequisite warm-ups. More and the session stops
#: being about what the student asked for.
MAX_WARMUPS = 2

#: A prerequisite below this is weak enough to be worth a warm-up — the
#: learner model's own "learning" band floor.
WARMUP_BELOW = 0.45

#: Spec §6.3's difficulty bands.
EASY_BELOW = 0.45
HARD_FROM = 0.75

#: Spec §6.3: learned preferences nudge a type's weight by at most this, and
#: never add a type the student did not enable.
PREFERENCE_NUDGE = 0.2


@dataclass(frozen=True)
class ConceptNeed:
    """One selected concept, and what is known about it."""

    node_id: str
    name: str
    mastery: float = 0.5
    stale: bool = False
    has_misconception: bool = False
    #: The focus sections the student narrowed to, if any.
    sections: tuple[str, ...] = ()
    material: Material = field(default_factory=Material)
    #: A weak prerequisite worth warming up on, with its own mastery.
    prerequisite: tuple[str, str, float] | None = None

    @property
    def need(self) -> float:
        """Spec §6.3. Higher means more items."""
        return (
            (1.0 - _clamp(self.mastery))
            + (STALE_NEED if self.stale else 0.0)
            + (MISCONCEPTION_NEED if self.has_misconception else 0.0)
        )


@dataclass(frozen=True)
class PlannedItem:
    """One slot in the session, before the writer fills it."""

    position: int
    concept_node_id: str
    concept_name: str
    type_key: str
    difficulty: str
    is_prereq_warmup: bool = False
    sections: tuple[str, ...] = ()
    #: Set when the type the student picked could not be built here, so the
    #: preview can say what happened (§16.4).
    substituted_from: str | None = None
    #: §6.8: the blueprint row this slot is a twin of, and a summary of the
    #: original for the writer. The id rides onto the item so the question
    #: can cite "Twin of Midterm 1, Q4"; the summary never reaches the
    #: student, only the writer.
    blueprint_id: str | None = None
    twin_of: str | None = None
    #: What is known about the CONCEPT this slot asks about, carried from
    #: its `ConceptNeed`. §16.3's `need` term is 15% of the usefulness
    #: score — `1 − mastery`, plus a stale bonus, plus a misconception
    #: match — and §16.5's "Why this question?" is written from the same
    #: three. Without them here the score is computed on defaults and the
    #: popover can only ever talk about grounding.
    mastery: float = 0.5
    stale: bool = False
    has_misconception: bool = False
    substitution_reason: str = ""
    #: Spec §4: the form of the type this slot asks for (`mc.multi`,
    #: `sequence.rank`), or None for a type with one form. The writer is
    #: told it; the stored row records the form the item came out as.
    variant: str | None = None


@dataclass(frozen=True)
class Plan:
    items: list[PlannedItem] = field(default_factory=list)
    #: One line per substitution, for the preview.
    notes: list[str] = field(default_factory=list)
    #: Spec §4.0: (concept node id, the slot positions that share a
    #: scenario). Empty when no concept's material can carry one — which is
    #: the common case, and is not a failure.
    groups: list[tuple[str, tuple[int, ...]]] = field(default_factory=list)

    @property
    def budget_ms(self) -> int:
        from services.quiz_v2.catalog import session_budget_ms

        return session_budget_ms([i.type_key for i in self.items])


def _clamp(value: float) -> float:
    return min(1.0, max(0.0, float(value)))


def split_items(concepts: list[ConceptNeed], total: int) -> dict[str, int]:
    """How many items each concept gets (spec §6.3).

    Proportional to need, with a FLOOR OF ONE each: a student who ticked a
    concept asked about it, and a split that gave a mastered concept zero
    would silently drop it from a quiz they built on purpose. When there are
    more concepts than items, the neediest get the slots and the rest are
    left — ten concepts and five items cannot all be served.
    """
    if not concepts or total <= 0:
        return {}
    ranked = sorted(concepts, key=lambda c: (-c.need, c.node_id))
    if total <= len(ranked):
        return {c.node_id: 1 for c in ranked[:total]}

    counts = {c.node_id: 1 for c in ranked}
    remaining = total - len(ranked)
    total_need = sum(c.need for c in ranked)
    if total_need <= 0:
        # Every concept fully mastered: spread the rest evenly rather than
        # dividing by zero.
        for index in range(remaining):
            counts[ranked[index % len(ranked)].node_id] += 1
        return counts

    # Largest-remainder, so the counts sum to exactly `total` and the
    # rounding goes to the neediest rather than to whoever is first.
    shares = [(c, remaining * c.need / total_need) for c in ranked]
    for concept, share in shares:
        counts[concept.node_id] += int(share)
    short = total - sum(counts.values())
    for concept, _ in sorted(shares, key=lambda p: (-(p[1] % 1), p[0].node_id))[:short]:
        counts[concept.node_id] += 1
    return counts


def difficulty_for(mastery: float, *, exam_preset: bool = False, position: int = 0) -> str:
    """Spec §6.3's bands, alternating inside each.

    Alternating rather than picking one: a run of five mediums is a flat
    session, and the band is a range precisely so the quiz can move inside
    it. "Best for next exam" skews harder, because an exam will.
    """
    value = _clamp(mastery)
    if exam_preset:
        return "hard" if position % 2 == 0 else "medium"
    if value < EASY_BELOW:
        return "easy" if position % 2 == 0 else "medium"
    if value < HARD_FROM:
        return "medium"
    return "medium" if position % 2 == 0 else "hard"


def _type_order(preset_key: str, selected: list[str],
                preferences: dict[str, float] | None) -> list[str]:
    """The order types are offered in, before fit filters them.

    The preset's mix first, in its weight order, then anything else the
    student selected. A learned preference reorders INSIDE that set and never
    adds to it (spec §6.3): the picker is the student's.
    """
    preset = PRESET_BY_KEY.get(preset_key)
    enabled = [t for t in selected if t in TYPE_KEYS]
    if not enabled:
        enabled = list(TYPE_KEYS)
    preferred = [t for t in (preset.types if preset else ()) if t in enabled]
    rest = [t for t in enabled if t not in preferred]
    order = preferred + rest
    if not preferences:
        return order
    weights = {
        key: 1.0 + max(-PREFERENCE_NUDGE, min(PREFERENCE_NUDGE, preferences.get(key, 0.0)))
        for key in order
    }
    # A stable sort on the nudge keeps the preset's order wherever the
    # preference is neutral.
    return sorted(order, key=lambda key: (-weights[key], order.index(key)))


class _Budget:
    """The caps a session is held to while types are assigned (§6.3)."""

    def __init__(self, total: int):
        self.long_left = math.floor(total * LONG_FORM_MAX_SHARE)
        self.dialogue_left = MAX_DIALOGUE_PER_SESSION

    def allows(self, type_key: str) -> bool:
        if type_key == "dialogue" and self.dialogue_left <= 0:
            return False
        return not (BY_KEY[type_key].long_form and self.long_left <= 0)

    def take(self, type_key: str) -> None:
        if type_key == "dialogue":
            self.dialogue_left -= 1
        if BY_KEY[type_key].long_form:
            self.long_left -= 1


@dataclass(frozen=True)
class Blueprint:
    """One question read off the student's own file (spec §6.8).

    `stem_summary` is a summary of THEIR exam question, decrypted for this
    one call. It reaches the writer and nothing else: it is the thing the
    twin must not reproduce.
    """

    id: str
    position: int
    type_key: str
    concept_node_id: str
    concept_name: str = ""
    skill: str = ""
    stem_summary: str = ""
    include: bool = True

    @property
    def brief(self) -> str:
        """What the writer is told about the original."""
        return " · ".join(p for p in (self.skill, self.stem_summary) if p)


def plan_twins(
    blueprints: list[Blueprint],
    *,
    limit: int = 0,
    known_types: Container[str] | None = None,
) -> Plan:
    """Spec §6.8: one slot per included blueprint, in the paper's order.

    This is NOT `plan_session` with a different source. The ordinary
    planner chooses what to ask about and in what form; here the student's
    own paper has already chosen both, and the only judgement left is
    whether we can write the type it used.

    Order is the paper's, not a mix: a student practising for a retake is
    working through a shape they recognise, and shuffling it would cost
    them the one thing twins are for.

    A blueprint whose type this build cannot write is DROPPED rather than
    substituted. §16.4's substitution is a kindness when the quiz chose the
    type; here the type is a fact about their exam, and answering a
    different kind of question is not practice for it.
    """
    kept = [b for b in blueprints if b.include]
    if limit > 0:
        kept = kept[:limit]
    items, notes = [], []
    for b in sorted(kept, key=lambda b: b.position):
        if known_types is not None and b.type_key not in known_types:
            notes.append(
                f"Question {b.position + 1} is a type this quiz cannot write yet, "
                "so it was left out."
            )
            continue
        items.append(PlannedItem(
            position=len(items),
            concept_node_id=b.concept_node_id,
            concept_name=b.concept_name or b.skill or "this topic",
            type_key=b.type_key,
            # The paper's own difficulty is not recorded per question, and
            # guessing one would be inventing a fact about their exam.
            # Medium is the catalog's own middle, and the twin's job is the
            # SKILL rather than a difficulty we made up.
            difficulty="medium",
            blueprint_id=b.id,
            twin_of=b.brief,
        ))
    return Plan(items=items, notes=notes)


def plan_session(
    concepts: list[ConceptNeed],
    *,
    length: str = "standard",
    preset: str = "ai_next_exam",
    selected_types: list[str] | None = None,
    prereq_warmups: bool = False,
    preferences: dict[str, float] | None = None,
) -> Plan:
    """The session's slots (spec §6.3). Nothing is written yet."""
    total = LENGTH_BY_KEY.get(length, LENGTH_BY_KEY["standard"]).items
    selected = list(selected_types or (PRESET_BY_KEY.get(preset) or PRESET_BY_KEY["custom"]).types)
    if not selected:
        selected = list(TYPE_KEYS)
    by_id = {c.node_id: c for c in concepts}

    items: list[PlannedItem] = []
    notes: list[str] = []
    budget = _Budget(total)
    cycle = 0
    order = _type_order(preset, selected, preferences)
    exam = preset == "ai_next_exam"

    # Warm-ups first (spec §6.3): a prerequisite the student is weak on is
    # worth meeting before the thing built on it, and meeting it AFTER would
    # be a consolation prize.
    if prereq_warmups:
        for concept in _warmup_concepts(concepts):
            node_id, name, mastery = concept.prerequisite  # type: ignore[misc]
            type_key, note, cycle = _pick_type(order, cycle, concept.material,
                                               budget, selected)
            if type_key is None:
                continue
            if note:
                notes.append(note)
            items.append(PlannedItem(
                position=len(items),
                concept_node_id=node_id,
                concept_name=name,
                type_key=type_key,
                difficulty=difficulty_for(mastery, position=len(items)),
                is_prereq_warmup=True,
                # The PREREQUISITE's mastery, not the concept it unblocks:
                # the question is about the prerequisite, and §16.3's
                # `need` has to measure the thing being asked.
                mastery=mastery,
            ))

    counts = split_items(concepts, max(0, total - len(items)))
    for node_id in _interleaved(counts):
        concept = by_id[node_id]
        type_key, note, cycle = _pick_type(order, cycle, concept.material, budget, selected)
        if note and note not in notes:
            notes.append(note)
        if type_key is None:
            continue
        items.append(PlannedItem(
            position=len(items),
            concept_node_id=node_id,
            concept_name=concept.name,
            type_key=type_key,
            difficulty=difficulty_for(concept.mastery, exam_preset=exam,
                                      position=len(items)),
            sections=concept.sections,
            substituted_from=_substituted_from(note),
            substitution_reason=note,
            mastery=concept.mastery,
            stale=concept.stale,
            has_misconception=concept.has_misconception,
        ))
    _note_unusable_types(selected, concepts, items, notes)
    items = _with_variants(items, calculation=preset == CALCULATION_PRESET)
    return Plan(items=items, notes=notes, groups=_group_runs(items, by_id, total))


def _with_variants(items: list[PlannedItem], *, calculation: bool) -> list[PlannedItem]:
    """Spec §4: which slots are a type's alternate form.

    Variants are not types, so the picker never offers them and nothing
    chose them: "Select all that apply" and ranking were in the catalog and
    in the renderer, and no session ever asked for one. Counted per type in
    plan order (`catalog.planned_variant`), so the same setup plans the same
    forms every time.
    """
    seen: dict[str, int] = {}
    out = []
    for item in items:
        nth = seen.get(item.type_key, 0)
        seen[item.type_key] = nth + 1
        out.append(replace(
            item, variant=planned_variant(item.type_key, nth, calculation=calculation)))
    return out


def _group_runs(
    items: list[PlannedItem], by_id: dict[str, ConceptNeed], total: int
) -> list[tuple[str, tuple[int, ...]]]:
    """Spec §4.0: which consecutive slots share one scenario.

    A run has to be already consecutive and already on ONE concept, because
    `_interleaved` decided the order for a reason — reordering the session
    to manufacture a group would undo the interleaving that makes it worth
    taking.

    Only a concept whose material HAS a scenario in it qualifies
    (§16.1's experiment / dataset / example / argument). Inventing one for a
    concept whose material is all definitions produces a `general` item
    wearing a citation, which is the §6.2 lie in a different shape.
    """
    from services.quiz_v2.groups import allowed, size_for

    runs: list[tuple[str, tuple[int, ...]]] = []
    start = 0
    while start < len(items):
        node_id = items[start].concept_node_id
        end = start
        while (
            end + 1 < len(items)
            and items[end + 1].concept_node_id == node_id
            and not items[end + 1].is_prereq_warmup
        ):
            end += 1
        run = items[start : end + 1]
        concept = by_id.get(node_id)
        if (
            concept is not None
            and not run[0].is_prereq_warmup
            and allowed(
                affordances=concept.material.affordances,
                length=total,
                groups_so_far=len(runs),
            )
        ):
            size = size_for(total, len(run))
            if size:
                runs.append(
                    (node_id, tuple(i.position for i in run[:size]))
                )
        start = end + 1
    return runs


def _note_unusable_types(
    selected: list[str],
    concepts: list[ConceptNeed],
    items: list[PlannedItem],
    notes: list[str],
) -> None:
    """Say so about any type the student picked that could not be built.

    Spec §16.4: "the preview lists it". The cycle may route around an
    unusable type without ever substituting it — a session that asked for
    Label and Sequence and found no diagram is simply full of Sequence — and
    the student would be left wondering where their Labels went. This is the
    honest answer: the type is named, with the reason, whether or not a
    substitution happened to be recorded.
    """
    from services.quiz_v2.fit import preview_note

    served = {item.type_key for item in items}
    for type_key in selected:
        if type_key in served or type_key not in TYPE_KEYS:
            continue
        if any(fit_for(type_key, c.material).servable for c in concepts):
            # It could have been built; the mix simply did not reach it. That
            # is the picker working, not a failure, and saying something
            # would be noise.
            continue
        replacement, reason = substitute_for(type_key, selected, concepts[0].material) \
            if concepts else (None, "")
        line = preview_note(type_key, replacement if replacement in served else None, reason)
        if line not in notes:
            notes.append(line)


def _interleaved(counts: dict[str, int]) -> list[str]:
    """The concepts in serving order, round-robin rather than blocked.

    Six questions about meiosis followed by four about mitosis is two short
    quizzes in a trench coat: the student settles into one concept and never
    has to tell it from the other. Spreading them is also what makes the
    loop's interleaving of confusable partners (§19.3.8) possible at all —
    you cannot interleave a block.

    The neediest concept leads each round, so a session cut short still spent
    its questions where they were most needed.
    """
    remaining = dict(counts)
    order: list[str] = []
    while any(value > 0 for value in remaining.values()):
        for node_id in sorted(remaining, key=lambda k: (-counts[k], k)):
            if remaining[node_id] > 0:
                order.append(node_id)
                remaining[node_id] -= 1
    return order


def _warmup_concepts(concepts: list[ConceptNeed]) -> list[ConceptNeed]:
    """The concepts whose prerequisite is weak enough to warm up on.

    Weakest first, capped at MAX_WARMUPS: a session that opened with four
    warm-ups would be a different quiz from the one the student asked for.
    """
    candidates = [
        c for c in concepts
        if c.prerequisite is not None and c.prerequisite[2] < WARMUP_BELOW
    ]
    return sorted(candidates, key=lambda c: (c.prerequisite[2], c.node_id))[:MAX_WARMUPS]  # type: ignore[index]


def _pick_type(order: list[str], cycle: int, material: Material, budget: _Budget,
               selected: list[str]) -> tuple[str | None, str, int]:
    """The next offered type that fits the material and the session's caps.

    Returns (type, preview note, the next cycle position). The cycle advances
    PAST what it picked, so a session walks the preset's mix instead of
    serving its first fitting type twelve times — the variety is the whole
    reason for having 26 types.

    A type that does not fit is SUBSTITUTED and the note says so, because the
    type picker is the student's choice and swapping it silently would make
    that choice a lie (§16.4). When nothing they chose can be built at all,
    the slot is left empty and the note says that instead, so the preview can
    offer Setup rather than serving filler (§17).
    """
    from services.quiz_v2.fit import preview_note

    size = max(1, len(order))
    #: The first type the scan passed over because the MATERIAL could not
    #: support it — not because the session's caps were full. That is the
    #: type this slot stands in for, and the one the student asked for here.
    stood_in_for: str | None = None
    for step in range(size):
        index = (cycle + step) % size
        type_key = order[index]
        fits = fit_for(type_key, material).servable
        if not fits and stood_in_for is None:
            stood_in_for = type_key
        if budget.allows(type_key) and fits:
            budget.take(type_key)
            note = (
                preview_note(stood_in_for, type_key, fit_for(stood_in_for, material).reason)
                if stood_in_for and stood_in_for != type_key
                else ""
            )
            return type_key, note, (index + 1) % size

    # Nothing in the mix fits as asked. Substitute, starting from where the
    # cycle is, so the student gets the type nearest the one they expected.
    for step in range(size):
        index = (cycle + step) % size
        type_key = order[index]
        replacement, reason = substitute_for(type_key, selected, material)
        if replacement and budget.allows(replacement):
            budget.take(replacement)
            return replacement, preview_note(type_key, replacement, reason), (index + 1) % size

    first = order[cycle % size]
    _, reason = substitute_for(first, selected, material)
    return None, preview_note(first, None, reason), cycle


def _substituted_from(note: str) -> str | None:
    """The note names the original type; the item records it so the summary
    and the analytics can tell a substituted item from a chosen one."""
    if not note:
        return None
    for key, question_type in BY_KEY.items():
        if note.startswith(question_type.name):
            return key
    return None


__all__ = [
    "Blueprint",
    "plan_twins",
    "EASY_BELOW",
    "HARD_FROM",
    "MAX_WARMUPS",
    "MISCONCEPTION_NEED",
    "PREFERENCE_NUDGE",
    "STALE_NEED",
    "WARMUP_BELOW",
    "ConceptNeed",
    "Plan",
    "PlannedItem",
    "difficulty_for",
    "plan_session",
    "split_items",
]
