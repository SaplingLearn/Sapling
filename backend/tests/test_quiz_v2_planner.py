"""What the session asks, before anything is written (plan Phase 2 step 14;
spec §6.3, §16.4).

The planner is deterministic on purpose, so these tests can be exact: given
these concepts and this preset, the session is THIS. Most of them are about
the four things it decides — how many items each concept gets, which
prerequisites to warm up on, what type each item is, and how hard.
"""
from __future__ import annotations

from collections import Counter

import pytest

from services.quiz_v2.catalog import BY_KEY, LENGTH_BY_KEY, LONG_FORM_MAX_SHARE
from services.quiz_v2.fit import Material
from services.quiz_v2.planner import (
    MAX_WARMUPS,
    PREFERENCE_NUDGE,
    ConceptNeed,
    difficulty_for,
    plan_session,
    split_items,
)

RICH = Material(
    affordances=frozenset({
        "definition", "process", "quantity", "dataset", "experiment", "argument",
        "comparison", "structure", "category", "cause_effect", "misconception", "example",
    }),
    prose_words=400, has_diagram=True, quantitative_course=True,
    distinct_pairs=6, comparable_entities=2, category_members=8, ordered_stages=4,
)


def concept(node_id: str, **kw) -> ConceptNeed:
    base = {"name": node_id.title(), "mastery": 0.5, "material": RICH}
    base.update(kw)
    return ConceptNeed(node_id=node_id, **base)


# ── Need ────────────────────────────────────────────────────────────────────


def test_need_is_the_specs_formula():
    assert concept("a", mastery=0.4).need == pytest.approx(0.6)
    assert concept("a", mastery=0.4, stale=True).need == pytest.approx(0.9)
    assert concept("a", mastery=0.4, has_misconception=True).need == pytest.approx(1.0)
    assert concept("a", mastery=0.4, stale=True,
                   has_misconception=True).need == pytest.approx(1.3)


def test_a_weaker_concept_needs_more_than_a_stronger_one():
    assert concept("a", mastery=0.2).need > concept("b", mastery=0.9).need


# ── The split ───────────────────────────────────────────────────────────────


def test_the_counts_sum_to_the_session_length():
    concepts = [concept("a", mastery=0.2), concept("b", mastery=0.5),
                concept("c", mastery=0.9)]
    for total in (5, 12, 20):
        assert sum(split_items(concepts, total).values()) == total


def test_the_neediest_concept_gets_the_most_items():
    concepts = [concept("weak", mastery=0.1), concept("strong", mastery=0.95)]
    counts = split_items(concepts, 12)
    assert counts["weak"] > counts["strong"]


def test_every_selected_concept_gets_at_least_one():
    """A student who ticked a concept asked about it. A split that gave a
    mastered concept zero would silently drop it from a quiz they built on
    purpose."""
    concepts = [concept(f"c{i}", mastery=0.99) for i in range(5)]
    counts = split_items(concepts, 12)
    assert all(count >= 1 for count in counts.values())


def test_more_concepts_than_items_serves_the_neediest():
    """Ten concepts and five items cannot all be served (spec §17, "many
    concepts (10+)" — Setup recommends Deep for exactly this reason)."""
    concepts = [concept(f"c{i}", mastery=i / 10) for i in range(10)]
    counts = split_items(concepts, 5)
    assert len(counts) == 5
    assert sum(counts.values()) == 5
    assert "c0" in counts and "c9" not in counts


def test_a_set_of_fully_mastered_concepts_still_gets_a_session():
    """Spec §17: "concept already fully mastered → allowed; harder items".
    A need of zero must not divide by zero or serve nothing."""
    concepts = [concept("a", mastery=1.0), concept("b", mastery=1.0)]
    counts = split_items(concepts, 12)
    assert sum(counts.values()) == 12


def test_no_concepts_is_no_session():
    assert split_items([], 12) == {}
    assert split_items([concept("a")], 0) == {}


# ── Order ───────────────────────────────────────────────────────────────────


def test_concepts_are_interleaved_rather_than_blocked():
    """Six questions about meiosis followed by four about mitosis is two
    short quizzes in a trench coat: the student settles into one and never
    has to tell it from the other."""
    concepts = [concept("a", mastery=0.2), concept("b", mastery=0.3),
                concept("c", mastery=0.4)]
    plan = plan_session(concepts, length="standard")
    first_three = [i.concept_node_id for i in plan.items[:3]]
    assert len(set(first_three)) == 3


def test_a_session_cut_short_still_spent_its_questions_where_they_were_needed():
    """The neediest concept leads each round."""
    concepts = [concept("weak", mastery=0.05), concept("strong", mastery=0.95)]
    plan = plan_session(concepts, length="standard")
    assert plan.items[0].concept_node_id == "weak"


# ── Types ───────────────────────────────────────────────────────────────────


def test_the_session_is_the_right_length():
    for length, spec_count in LENGTH_BY_KEY.items():
        plan = plan_session([concept("a", mastery=0.3)], length=length)
        assert len(plan.items) == spec_count.items, length


def test_a_session_walks_the_presets_mix_rather_than_repeating_one_type():
    """The variety is the whole reason for having 26 types: a planner that
    served its first fitting type twelve times would make the picker
    pointless."""
    plan = plan_session([concept("a", mastery=0.3)], length="standard",
                        preset="exam_style")
    counts = Counter(i.type_key for i in plan.items)
    assert len(counts) >= 5
    assert max(counts.values()) <= 4


def test_only_the_types_the_student_selected_are_used():
    """Spec §16.4: the type picker is a HARD constraint on the set."""
    plan = plan_session([concept("a", mastery=0.3)], length="standard",
                        preset="custom", selected_types=["mc", "tf", "short"])
    assert {i.type_key for i in plan.items} <= {"mc", "tf", "short"}


def test_long_types_are_capped_at_a_share_of_the_session():
    """A Deep quiz of twenty passages is seventy minutes of reading."""
    plan = plan_session([concept("a", mastery=0.3)], length="deep",
                        preset="exam_style")
    longs = sum(1 for i in plan.items if BY_KEY[i.type_key].long_form)
    assert longs <= LENGTH_BY_KEY["deep"].items * LONG_FORM_MAX_SHARE


def test_at_most_one_dialogue_per_session():
    """It is a conversation, and two in a sitting is a different product."""
    plan = plan_session([concept("a", mastery=0.3)], length="deep", preset="learn")
    assert sum(1 for i in plan.items if i.type_key == "dialogue") <= 1


def test_a_type_that_cannot_be_built_is_named_in_the_preview():
    """Spec §16.4: the preview LISTS it. A session that asked for Label and
    Sequence and found no diagram is simply full of Sequence, and without
    this the student is left wondering where their Labels went."""
    no_diagram = Material(affordances=frozenset({"process"}), ordered_stages=4)
    plan = plan_session([concept("a", mastery=0.3, material=no_diagram)],
                        length="quick", preset="custom",
                        selected_types=["label", "sequence"])
    assert {i.type_key for i in plan.items} == {"sequence"}
    assert plan.notes
    assert "Label" in plan.notes[0] and "Sequence" in plan.notes[0]


def test_an_item_that_really_was_swapped_records_what_it_replaced():
    """When the mix has nowhere else to go, the slot IS a substitution, and
    the item says which type it stood in for — so the summary and the
    analytics can tell a substituted item from a chosen one."""
    no_diagram = Material(affordances=frozenset({"definition"}))
    plan = plan_session([concept("a", mastery=0.3, material=no_diagram)],
                        length="quick", preset="custom",
                        selected_types=["label", "mc"])
    swapped = [i for i in plan.items if i.substituted_from]
    assert swapped
    assert swapped[0].substituted_from == "label"
    assert swapped[0].type_key == "mc"
    assert swapped[0].substitution_reason


def test_nothing_buildable_leaves_an_empty_plan_that_explains_itself():
    """Spec §17: the preview explains and offers Setup rather than serving
    filler a student did not ask for."""
    nothing = Material()
    plan = plan_session([concept("a", mastery=0.3, material=nothing)],
                        length="quick", preset="custom",
                        selected_types=["label", "calc"])
    assert plan.items == []
    assert plan.notes and "isn't available" in plan.notes[0]


def test_an_empty_library_still_produces_a_full_session():
    """Spec §17, "new course, empty library": general practice for every
    item. A student with no notes still gets a quiz."""
    plan = plan_session([concept("a", mastery=0.3, material=Material())],
                        length="standard", preset="recall")
    assert len(plan.items) == LENGTH_BY_KEY["standard"].items


# ── Difficulty ──────────────────────────────────────────────────────────────


def test_difficulty_follows_the_specs_bands():
    assert difficulty_for(0.2, position=0) == "easy"
    assert difficulty_for(0.2, position=1) == "medium"
    assert difficulty_for(0.6) == "medium"
    assert difficulty_for(0.9, position=0) == "medium"
    assert difficulty_for(0.9, position=1) == "hard"


def test_the_band_is_a_range_so_a_session_is_not_flat():
    """A run of five mediums is a flat quiz, and the band is a range
    precisely so it can move inside it."""
    assert difficulty_for(0.2, position=0) != difficulty_for(0.2, position=1)


def test_the_exam_preset_skews_harder_because_an_exam_will():
    exam = {difficulty_for(0.3, exam_preset=True, position=p) for p in range(4)}
    assert exam == {"hard", "medium"}
    assert "easy" not in exam


def test_a_weak_concept_is_asked_more_gently_than_a_strong_one():
    # A non-exam preset: "Best for next exam" skews hard whatever the
    # mastery, which is its own test above.
    weak = plan_session([concept("a", mastery=0.1)], length="quick", preset="recall")
    strong = plan_session([concept("a", mastery=0.95)], length="quick", preset="recall")
    assert "easy" in {i.difficulty for i in weak.items}
    assert "easy" not in {i.difficulty for i in strong.items}


# ── Warm-ups ────────────────────────────────────────────────────────────────


def test_a_weak_prerequisite_is_warmed_up_on_first():
    """Meeting it AFTER the thing built on it would be a consolation prize."""
    plan = plan_session(
        [concept("a", mastery=0.3, prerequisite=("p1", "Mitosis", 0.15))],
        length="standard", prereq_warmups=True,
    )
    assert plan.items[0].is_prereq_warmup
    assert plan.items[0].concept_node_id == "p1"
    assert plan.items[0].concept_name == "Mitosis"


def test_a_strong_prerequisite_is_not_warmed_up_on():
    """A warm-up is a kindness, not a detour: a prerequisite they already
    have is a wasted question."""
    plan = plan_session(
        [concept("a", mastery=0.3, prerequisite=("p1", "Mitosis", 0.9))],
        length="standard", prereq_warmups=True,
    )
    assert not any(i.is_prereq_warmup for i in plan.items)


def test_warm_ups_are_capped():
    """A session that opened with four warm-ups would be a different quiz
    from the one the student asked for."""
    concepts = [
        concept(f"c{i}", mastery=0.3, prerequisite=(f"p{i}", f"Pre {i}", 0.1))
        for i in range(5)
    ]
    plan = plan_session(concepts, length="deep", prereq_warmups=True)
    assert sum(1 for i in plan.items if i.is_prereq_warmup) == MAX_WARMUPS


def test_warm_ups_are_off_unless_the_switch_is_on():
    plan = plan_session(
        [concept("a", mastery=0.3, prerequisite=("p1", "Mitosis", 0.1))],
        length="standard", prereq_warmups=False,
    )
    assert not any(i.is_prereq_warmup for i in plan.items)


def test_the_weakest_prerequisite_is_warmed_up_on_first():
    concepts = [
        concept("a", mastery=0.3, prerequisite=("p_mid", "Mid", 0.3)),
        concept("b", mastery=0.3, prerequisite=("p_low", "Low", 0.05)),
        concept("c", mastery=0.3, prerequisite=("p_high", "High", 0.4)),
    ]
    plan = plan_session(concepts, length="deep", prereq_warmups=True)
    warmups = [i.concept_node_id for i in plan.items if i.is_prereq_warmup]
    assert warmups == ["p_low", "p_mid"]


# ── Learned preferences ─────────────────────────────────────────────────────


def test_a_preference_reorders_inside_the_selected_set():
    selected = ["mc", "tf", "short", "sort"]
    plain = plan_session([concept("a", mastery=0.3)], length="quick",
                         preset="custom", selected_types=selected)
    nudged = plan_session([concept("a", mastery=0.3)], length="quick",
                          preset="custom", selected_types=selected,
                          preferences={"sort": PREFERENCE_NUDGE})
    assert plain.items[0].type_key != nudged.items[0].type_key
    assert nudged.items[0].type_key == "sort"


def test_a_preference_never_adds_a_type_the_student_turned_off():
    """Spec §6.3: learned preferences only reorder within the selected set.
    The picker is the student's."""
    plan = plan_session([concept("a", mastery=0.3)], length="standard",
                        preset="custom", selected_types=["mc", "tf"],
                        preferences={"dialogue": 10.0, "passage": 10.0})
    assert {i.type_key for i in plan.items} <= {"mc", "tf"}


# ── Determinism ─────────────────────────────────────────────────────────────


def test_the_same_inputs_always_produce_the_same_session():
    """A planner that asked a model would be unreproducible, and impossible
    to reason about when a student asks why they got six questions about
    mitosis."""
    concepts = [concept("a", mastery=0.2), concept("b", mastery=0.6)]
    first = plan_session(concepts, length="standard", preset="exam_style")
    second = plan_session(concepts, length="standard", preset="exam_style")
    assert [(i.concept_node_id, i.type_key, i.difficulty) for i in first.items] == \
        [(i.concept_node_id, i.type_key, i.difficulty) for i in second.items]


def test_the_budget_is_the_sum_of_the_planned_types():
    plan = plan_session([concept("a", mastery=0.3)], length="quick", preset="recall")
    expected = sum(BY_KEY[i.type_key].recommended_ms for i in plan.items)
    assert plan.budget_ms == expected


def test_positions_are_contiguous_from_zero():
    """quiz_v2_items has UNIQUE (session_id, position), and the client walks
    them in order."""
    plan = plan_session([concept("a", mastery=0.3), concept("b", mastery=0.4)],
                        length="standard")
    assert [i.position for i in plan.items] == list(range(len(plan.items)))


def test_the_planner_is_pure():
    import ast
    import pathlib

    source = (pathlib.Path(__file__).resolve().parents[1] / "services" / "quiz_v2"
              / "planner.py").read_text(encoding="utf-8")
    modules = {
        node.module for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.ImportFrom) and node.module
    }
    assert not any(m.startswith(("db.", "agents", "learning")) for m in modules)


# ── the concept's signals reach the usefulness score (§16.3, §16.5) ────────


def test_a_slot_carries_what_is_known_about_its_concept():
    """§16.3's `need` is 15% of the usefulness score — `1 - mastery`, a
    stale bonus and a misconception match — and §16.5's "Why this
    question?" is written from the same three.

    They were known to the planner and dropped on the floor between it and
    the writer, so every item was scored as though the student were at 50%
    on a fresh, un-missed concept. Two visible effects, both in the same
    direction: a question on something never touched (shown 0%) scored as
    half-learnt and fell under the 0.45 floor, and the popover could never
    say "This one is still shaky", "It's been a while" or "You've missed
    this before".
    """
    need = ConceptNeed(
        node_id="n1", name="Meiosis", mastery=0.12, stale=True, has_misconception=True,
    )
    plan = plan_session([need], length="quick", selected_types=["mc"])
    assert plan.items, "a concept with a need should be planned"
    slot = plan.items[0]
    assert slot.mastery == 0.12
    assert slot.stale is True
    assert slot.has_misconception is True


def test_a_warm_up_carries_the_prerequisite_s_own_mastery():
    """The question is about the PREREQUISITE, so `need` has to measure
    the thing being asked rather than the concept it unblocks."""
    need = ConceptNeed(
        node_id="n1", name="Meiosis", mastery=0.9,
        prerequisite=("n0", "Mitosis", 0.15),
    )
    plan = plan_session(
        [need], length="standard", selected_types=["mc"], prereq_warmups=True,
    )
    warmups = [i for i in plan.items if i.is_prereq_warmup]
    assert warmups, "a weak prerequisite should get a warm-up"
    assert warmups[0].mastery == 0.15
