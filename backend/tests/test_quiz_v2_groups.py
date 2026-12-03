"""One scenario, two or three questions (step 15a; spec §4.0).

The whole design rests on one rule — every member stands alone — and the
tests below are mostly about its consequences: a wrong answer on member 1
must not cost the student member 2, and member 2 must not tell them what
member 1's answer was.
"""
from __future__ import annotations

from services.quiz_v2.groups import (
    GROUP_AFFORDANCES,
    ITEMS_PER_GROUP,
    MAX_MEMBERS,
    MIN_MEMBERS,
    Group,
    allowed,
    drop,
    interleaved,
    regroup,
    size_for,
    survives,
)

STEM = "Cells are treated with drug X and imaged every 10 minutes."


def group(slots=(3, 4, 5), **kw) -> Group:
    base = {"group_id": "g1", "stem": STEM, "slots": slots}
    base.update(kw)
    return Group(**base)


# ── where a group may go (§4.0 planning) ────────────────────────────────────


def test_material_with_a_scenario_in_it_may_carry_a_group():
    assert allowed(affordances=frozenset({"experiment"}), length=12)


def test_material_that_is_all_definitions_may_not():
    """A scenario invented for a concept whose material has none is a general
    item wearing a citation — the §6.2 lie in a different shape."""
    assert not allowed(affordances=frozenset({"definition"}), length=12)


def test_every_scenario_affordance_opens_a_group():
    for affordance in GROUP_AFFORDANCES:
        assert allowed(affordances=frozenset({affordance}), length=12)


def test_at_most_one_group_per_six_items():
    """A session that is mostly groups is a session about two scenarios,
    however many questions it has."""
    experiment = frozenset({"experiment"})
    assert allowed(affordances=experiment, length=ITEMS_PER_GROUP, groups_so_far=0)
    assert not allowed(affordances=experiment, length=ITEMS_PER_GROUP, groups_so_far=1)
    assert allowed(affordances=experiment, length=ITEMS_PER_GROUP * 2, groups_so_far=1)


def test_a_short_session_gets_no_group_at_all():
    assert not allowed(affordances=frozenset({"dataset"}), length=5)


# ── how big (§4.0) ──────────────────────────────────────────────────────────


def test_a_group_is_two_or_three():
    assert size_for(12, remaining=9) == MAX_MEMBERS
    assert size_for(12, remaining=2) == MIN_MEMBERS


def test_one_slot_left_is_not_a_group():
    """A one-member group is an item with an unnecessarily long prompt."""
    assert size_for(12, remaining=1) == 0


def test_a_group_never_overruns_the_session():
    assert size_for(12, remaining=2) <= 2


# ── the payload block (§4.0) ────────────────────────────────────────────────


def test_the_stem_is_shown_above_every_member():
    """The student reads the setup above each question rather than being
    asked to remember it."""
    g = group()
    assert all(g.payload_for(slot)["stem"] == STEM for slot in g.slots)


def test_each_member_knows_where_it_is_in_the_group():
    g = group()
    assert [g.payload_for(s)["position"] for s in g.slots] == [1, 2, 3]
    assert g.payload_for(3)["of"] == 3


def test_the_position_a_student_reads_starts_at_one():
    assert group().payload_for(3)["position"] == 1


def test_the_chart_is_drawn_only_on_the_member_that_needs_it():
    g = group(chart_slot=4)
    chart = {"kind": "scatter"}
    assert "chart" not in g.payload_for(3, chart=chart)
    assert g.payload_for(4, chart=chart)["chart"] == chart


def test_a_group_with_no_chart_carries_none():
    assert "chart" not in group().payload_for(3, chart={"kind": "bar"})


# ── a dropped member (§4.0 checking) ────────────────────────────────────────


def test_a_member_that_stands_alone_survives_its_siblings():
    """Its prompt states whatever it needs, so it needs nothing from them."""
    assert survives(group(), [3]) == (4, 5)


def test_a_dependent_member_falls_with_the_one_it_states():
    g = group(depends_on={4: 3})
    assert survives(g, [3]) == (5,)


def test_a_chain_of_dependents_falls_all_the_way():
    g = group(depends_on={4: 3, 5: 4})
    assert drop(g, [3]) == {3, 4, 5}


def test_dropping_a_leaf_costs_nothing_above_it():
    g = group(depends_on={4: 3, 5: 4})
    assert survives(g, [5]) == (3, 4)


def test_a_group_reduced_below_two_is_not_a_group_any_more():
    assert regroup(group(), [3, 4]) is None


def test_positions_are_renumbered_after_a_drop():
    """A student shown "1 of 3" and then "3 of 3" has been told a question
    went missing, which reads as a bug."""
    reduced = regroup(group(), [4])
    assert reduced is not None
    assert [reduced.payload_for(s)["position"] for s in reduced.slots] == [1, 2]
    assert reduced.payload_for(3)["of"] == 2


def test_a_chart_on_a_dropped_member_is_not_left_pointing_at_nothing():
    reduced = regroup(group(chart_slot=4), [4])
    assert reduced is not None
    assert reduced.chart_slot is None


def test_a_dependency_whose_dependent_is_gone_is_forgotten():
    """Dropping the member that STATED an earlier result leaves nothing that
    needs it; keeping the entry would make a later regroup chase a slot that
    is not in the group."""
    reduced = regroup(group(depends_on={5: 4}), [5])
    assert reduced is not None
    assert reduced.slots == (3, 4)
    assert reduced.depends_on is None


def test_dropping_the_member_a_dependent_states_takes_the_whole_group():
    """Its sibling cannot stand without it and the survivor is one item,
    which is not a group."""
    assert regroup(group(depends_on={5: 4}), [4]) is None


def test_a_surviving_dependency_is_kept():
    reduced = regroup(group(depends_on={5: 4}), [3])
    assert reduced is not None
    assert reduced.depends_on == {5: 4}


# ── members are consecutive (§4.0 evidence) ─────────────────────────────────


def test_members_served_together_are_interleaved():
    assert interleaved(group(), [1, 2, 3, 4, 5, 6])


def test_an_unrelated_item_between_two_members_breaks_the_scenario():
    """The student reads the setup, answers something unrelated, then reads
    the setup again."""
    assert not interleaved(group(slots=(1, 3)), [1, 2, 3])


def test_a_group_whose_members_are_all_gone_is_vacuously_fine():
    assert interleaved(group(slots=()), [1, 2, 3])
