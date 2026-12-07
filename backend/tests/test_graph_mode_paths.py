"""Graph Mode's prerequisite tools (services/graph_mode/paths.py): trace,
route and what-if, over small hand-built graphs."""

from __future__ import annotations

from datetime import datetime

import pytest

from services.graph_mode.model import build_model
from services.graph_mode.paths import PRETEND, route_to, stop_minutes, trace_chain, what_if

NOW = datetime(2026, 12, 3, 12, 0, 0)


def node(id, p=0.0, course="c1", **extra):
    # The one skill ladder (services/graph_mode/skill.py): 30% and 80%.
    tier = "mastered" if p >= 0.8 else "learning" if p >= 0.3 else "struggling" if p > 0 else "unexplored"
    return {"id": id, "name": id, "course_id": course, "color": "#fff",
            "mastery_score": p, "mastery_tier": tier, **extra}


def pre(a, b, kind="prerequisite"):
    return {"source": a, "target": b, "relationship_type": kind}


def model(nodes, edges=()):
    return build_model(nodes, list(edges), NOW)


def ids(items):
    return [c.id for c in items]


# --- stop_minutes: (0.8 - p) * 40 + 5, to the nearest 5, at least 5 ---------


@pytest.mark.parametrize(
    "p,want",
    [
        (0.0, 35),     # 37 -> 35
        (0.3, 25),     # 25
        (0.5, 15),     # 17 -> 15
        (0.6, 15),     # 13 -> 15
        (0.7, 10),     # 9 -> 10
        (0.75, 5),     # 7 -> 5
        (0.8, 5),      # 5
        (0.9, 5),      # 1 -> 0 -> floor of 5
        (1.0, 5),      # -3 -> floor of 5
    ],
)
def test_stop_minutes(p, want):
    assert stop_minutes(p) == want


def test_stop_minutes_is_a_multiple_of_five_and_never_below_five():
    for i in range(0, 101):
        m = stop_minutes(i / 100)
        assert m % 5 == 0 and m >= 5


def test_stop_minutes_never_rises_with_mastery():
    vals = [stop_minutes(i / 100) for i in range(0, 101)]
    assert vals == sorted(vals, reverse=True)


def test_stop_minutes_exact_half_rounds_up():
    # 0.6125 -> 7.5 + 5 = 12.5 -> 2.5 steps: a half goes up (to 15), not to even (10)
    assert stop_minutes(0.6125) == 15
    # 0.4875 -> 12.5 + 5 = 17.5... 3.5 steps -> 4 steps = 20
    assert stop_minutes(0.4875) == 20


# --- trace ------------------------------------------------------------------


def test_trace_steps_down_to_the_weakest_unmastered_prerequisite():
    m = model(
        [node("a", 0.9), node("b", 0.6), node("c", 0.2), node("d")],
        [pre("a", "b"), pre("b", "d"), pre("c", "d")],
    )
    # d rests on b (.6) and c (.2): c is weakest, and c rests on nothing
    assert ids(trace_chain(m, "d")) == ["d", "c"]


def test_trace_keeps_going_until_nothing_weak_is_left():
    m = model(
        [node("a", 0.9), node("b", 0.5), node("c", 0.3), node("d")],
        [pre("a", "b"), pre("b", "c"), pre("c", "d")],
    )
    assert ids(trace_chain(m, "d")) == ["d", "c", "b"]


def test_trace_is_none_when_nothing_underneath_is_weak():
    m = model([node("a", 0.9), node("b")], [pre("a", "b")])
    assert trace_chain(m, "b") is None
    assert trace_chain(m, "a") is None  # no prerequisites at all


def test_trace_treats_exactly_mastered_as_solid():
    m = model([node("a", 0.8), node("b")], [pre("a", "b")])
    assert trace_chain(m, "b") is None
    m2 = model([node("a", 0.7999), node("b")], [pre("a", "b")])
    assert ids(trace_chain(m2, "b")) == ["b", "a"]


def test_trace_of_an_unknown_concept_is_none():
    assert trace_chain(model([node("a")]), "ghost") is None


def test_trace_survives_a_cycle():
    m = model([node("x", 0.2), node("y", 0.3)], [pre("x", "y"), pre("y", "x")])
    chain = trace_chain(m, "x")
    assert ids(chain) == ["x", "y"]


def test_trace_ignores_a_prerequisite_edge_to_a_missing_node():
    m = model([node("a")], [pre("ghost", "a")])
    assert trace_chain(m, "a") is None


def test_trace_follows_builds_on_edges_too():
    m = model([node("a", 0.1), node("b")], [pre("a", "b", "builds_on")])
    assert ids(trace_chain(m, "b")) == ["b", "a"]


# --- route ------------------------------------------------------------------


def test_route_lists_unmastered_prerequisites_in_build_order_then_the_target():
    m = model(
        [node("a", 0.9), node("b", 0.6), node("c", 0.3), node("d")],
        [pre("a", "b"), pre("b", "c"), pre("c", "d")],
    )
    r = route_to(m, "d")
    assert ids(r.stops) == ["b", "c", "d"]
    assert r.minutes == [15, 25, 35]
    assert r.total == 75
    assert r.from_.id == "a"
    assert ids(r.skipped) == ["a"]


def test_route_total_is_the_sum_of_the_stops():
    m = model([node("a", 0.1), node("b", 0.4), node("c")], [pre("a", "b"), pre("b", "c")])
    r = route_to(m, "c")
    assert r.total == sum(r.minutes) == sum(stop_minutes(s.p) for s in r.stops)


def test_route_to_a_concept_with_nothing_unmastered_beneath_is_one_stop():
    m = model([node("a", 0.9), node("b", 0.2)], [pre("a", "b")])
    r = route_to(m, "b")
    assert ids(r.stops) == ["b"] and r.from_.id == "a"


def test_route_to_a_concept_with_no_prerequisites_starts_from_nothing():
    r = route_to(model([node("a", 0.2)]), "a")
    assert ids(r.stops) == ["a"] and r.from_ is None and r.skipped == []


def test_route_to_a_mastered_concept_still_lists_it_at_the_minimum():
    r = route_to(model([node("a", 0.95)]), "a")
    assert ids(r.stops) == ["a"] and r.minutes == [5] and r.total == 5


def test_route_exactly_mastered_prerequisite_is_skipped():
    m = model([node("a", 0.8), node("b", 0.1)], [pre("a", "b")])
    r = route_to(m, "b")
    assert ids(r.stops) == ["b"] and ids(r.skipped) == ["a"]


def test_route_orders_a_diamond_by_depth_then_strength_then_id():
    m = model(
        [node("t", 0.1), node("l", 0.2), node("r", 0.4), node("u")],
        [pre("t", "l"), pre("t", "r"), pre("l", "u"), pre("r", "u")],
    )
    # t is deepest-first; l and r share a depth, so the stronger (r) goes first
    assert ids(route_to(m, "u").stops) == ["t", "r", "l", "u"]
    tie = model(
        [node("t", 0.1), node("l", 0.4), node("r", 0.4), node("u")],
        [pre("t", "l"), pre("t", "r"), pre("l", "u"), pre("r", "u")],
    )
    assert ids(route_to(tie, "u").stops) == ["t", "l", "r", "u"]  # then by id


def test_route_picks_the_strongest_solid_prerequisite_to_start_from():
    m = model(
        [node("a", 0.8), node("b", 0.95), node("c", 0.2)],
        [pre("a", "c"), pre("b", "c")],
    )
    assert route_to(m, "c").from_.id == "b"


def test_route_reaches_through_a_chain_of_mastered_concepts():
    m = model([node("a", 0.1), node("b", 0.9), node("c", 0.2)], [pre("a", "b"), pre("b", "c")])
    r = route_to(m, "c")
    # a is unmastered and lies beneath the solid b: it is still on the route
    assert ids(r.stops) == ["a", "c"]
    assert r.from_ is None


def test_route_to_an_unknown_concept_is_none():
    assert route_to(model([node("a")]), "ghost") is None


def test_route_survives_a_cycle():
    m = model([node("x", 0.2), node("y", 0.2)], [pre("x", "y"), pre("y", "x")])
    r = route_to(m, "x")
    assert sorted(ids(r.stops)) == ["x", "y"]
    assert r.total == sum(r.minutes)


def test_route_skips_edges_that_name_missing_nodes_and_non_string_ends():
    m = model([node("a", 0.9), node("b")], [pre("a", "b"), pre("ghost", "b"), {"source": 5, "target": "b",
                                                                              "relationship_type": "prerequisite"}])
    assert ids(route_to(m, "b").stops) == ["b"]


def test_route_ignores_related_edges():
    m = model([node("a", 0.1), node("b")], [pre("a", "b", "related")])
    assert ids(route_to(m, "b").stops) == ["b"]


# --- what-if ----------------------------------------------------------------


def three_chain():
    return model([node("a", 0.9), node("b", 0.5), node("c")], [pre("a", "b"), pre("b", "c")])


def test_what_if_pretending_lifts_a_concept_to_point_eight():
    assert PRETEND == 0.8


def test_what_if_opens_what_the_pretend_unlocks():
    w = what_if(three_chain(), {"b"})
    assert ids(w.picked) == ["b"] and ids(w.opens) == ["c"]


def test_what_if_does_not_open_what_still_has_a_gap():
    m2 = model([node("a"), node("b"), node("c")], [pre("a", "c"), pre("b", "c")])
    assert ids(what_if(m2, {"a"}).opens) == []  # b still unmastered


def test_what_if_needs_every_prerequisite_pretended_or_solid():
    m = model([node("a"), node("b"), node("c")], [pre("a", "c"), pre("b", "c")])
    assert ids(what_if(m, {"a"}).opens) == []
    assert ids(what_if(m, {"a", "b"}).opens) == ["c"]


def test_what_if_leaves_out_what_is_already_ready_mastered_or_picked():
    m = model([node("a", 0.9), node("b", 0.2), node("c", 0.8), node("d")],
              [pre("a", "b"), pre("b", "c"), pre("c", "d")])
    w = what_if(m, {"b", "d"})
    assert ids(w.opens) == []       # c is mastered, d is picked, b is picked
    assert ids(what_if(m, {"b"}).opens) == []  # d's prerequisite c is solid: d is already ready


def test_what_if_skips_concepts_with_no_prerequisites():
    m = model([node("a"), node("b")])
    assert ids(what_if(m, {"a"}).opens) == []


def test_what_if_ignores_unknown_and_root_ids():
    m = model([node("root", is_subject_root=True), node("a", 0.5)])
    w = what_if(m, {"ghost", "root"})
    assert w.picked == [] and w.opens == [] and w.courses == []


def test_what_if_empty_pretend_changes_nothing():
    w = what_if(three_chain(), set())
    assert (w.picked, w.opens, w.courses) == ([], [], [])


def test_what_if_course_averages():
    m = model([node("a", 0.9), node("b", 0.5), node("c", 0.0)], [])
    (shift,) = what_if(m, {"b", "c"}).courses
    assert shift.course_id == "c1"
    assert shift.from_ == pytest.approx((0.9 + 0.5 + 0.0) / 3)
    assert shift.to == pytest.approx((0.9 + 0.8 + 0.8) / 3)


def test_what_if_never_lowers_a_concept_already_above_point_eight():
    m = model([node("a", 0.95), node("b", 0.1)])
    (shift,) = what_if(m, {"a"}).courses
    assert shift.to == shift.from_ == pytest.approx(0.525)


def test_what_if_moves_each_touched_course_only():
    m = model([node("a", 0.2, "c1"), node("b", 0.2, "c1"), node("x", 0.4, "c2"), node("y", 0.4, "c3")])
    courses = what_if(m, {"a", "x"}).courses
    assert [c.course_id for c in courses] == ["c1", "c2"]
    assert courses[0].to == pytest.approx((0.8 + 0.2) / 2)
    assert courses[1].to == pytest.approx(0.8)


def test_what_if_a_prerequisite_across_courses_counts():
    m = model([node("a", 0.1, "c1"), node("b", 0.0, "c2")], [pre("a", "b")])
    w = what_if(m, {"a"})
    assert ids(w.opens) == ["b"]
    assert [c.course_id for c in w.courses] == ["c1"]


def test_what_if_saves_nothing():
    m = three_chain()
    before = {c.id: (c.p, c.ready, c.st) for c in m.concepts.values()}
    what_if(m, {"b"})
    assert {c.id: (c.p, c.ready, c.st) for c in m.concepts.values()} == before


def test_what_if_cycle_does_not_hang():
    m = model([node("x", 0.2), node("y", 0.2)], [pre("x", "y"), pre("y", "x")])
    assert ids(what_if(m, {"x"}).opens) == ["y"]  # y rests only on x, now pretended solid
