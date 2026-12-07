"""Graph Mode's concept model (services/graph_mode/model.py): pure, no I/O."""

from __future__ import annotations

from datetime import datetime

import pytest

from services.graph_mode.model import (
    MASTERED,
    TIER,
    build_model,
    days_since_studied,
    join_names,
    js_round,
    minutes_label,
    pct,
    walk,
)

NOW = datetime(2026, 12, 3, 12, 0, 0)


def node(id, p=0.0, tier=None, course="c1", **extra):
    tier = tier or (
        "mastered" if p >= 0.8 else "learning" if p >= 0.3 else "struggling" if p > 0 else "unexplored"
    )
    return {"id": id, "name": id, "course_id": course, "color": "#fff",
            "mastery_score": p, "mastery_tier": tier, **extra}


def edge(a, b, kind="prerequisite"):
    return {"source": a, "target": b, "relationship_type": kind}


def model(nodes, edges=()):
    return build_model(nodes, list(edges), NOW)


def test_mastered_threshold_is_the_ladders_proficient_cut():
    from learning.params import BAND_DEVELOP_MAX

    assert MASTERED == BAND_DEVELOP_MAX == 0.8


def test_empty_graph():
    m = model([])
    assert m.concepts == {} and m.courses == {}


def test_course_root_is_a_course_not_a_concept():
    m = model([node("root", is_subject_root=True, course="c1", name="Bio"), node("a")])
    assert set(m.concepts) == {"a"}
    assert m.courses["c1"].root_id == "root" and m.courses["c1"].name == "Bio"


def test_course_root_without_course_id_keys_on_its_own_id():
    m = model([{"id": "root", "is_subject_root": True, "name": "X"}])
    assert "root" in m.courses and m.courses["root"].root_id == "root"


def test_only_prerequisite_and_builds_on_carry_order():
    m = model(
        [node("a"), node("b"), node("c"), node("d")],
        [edge("a", "b"), edge("b", "c", "builds_on"), edge("a", "d", "related"), edge("c", "d", "part_of")],
    )
    assert m.concepts["b"].pre == ["a"] and m.concepts["a"].post == ["b"]
    assert m.concepts["c"].pre == ["b"]
    assert m.concepts["d"].pre == []


def test_edge_direction_runs_foundation_to_dependent():
    m = model([node("found"), node("top")], [edge("found", "top")])
    assert m.concepts["top"].pre == ["found"]
    assert m.concepts["found"].pre == []


def test_edge_naming_a_missing_node_is_ignored():
    m = model([node("a")], [edge("a", "ghost"), edge("ghost", "a")])
    assert m.concepts["a"].pre == [] and m.concepts["a"].post == []


def test_edge_to_a_course_root_is_ignored():
    m = model([node("root", is_subject_root=True), node("a")], [edge("root", "a"), edge("a", "root")])
    assert m.concepts["a"].pre == [] and m.concepts["a"].post == []


@pytest.mark.parametrize("bad", [7, None, ["a"], {"id": "a"}])
def test_non_string_edge_ends_are_ignored(bad):
    m = model([node("a"), node("b")], [
        {"source": bad, "target": "b", "relationship_type": "prerequisite"},
        {"source": "a", "target": bad, "relationship_type": "prerequisite"},
    ])
    assert m.concepts["b"].pre == [] and m.concepts["a"].post == []


def test_edge_without_relationship_type_is_ignored():
    m = model([node("a"), node("b")], [{"source": "a", "target": "b"}, {"source": "a", "target": "b", "relationship_type": None}])
    assert m.concepts["b"].pre == []


def test_duplicate_and_self_edges_are_dropped():
    m = model([node("a"), node("b")], [edge("a", "b"), edge("a", "b", "builds_on"), edge("b", "b")])
    assert m.concepts["b"].pre == ["a"]
    assert m.concepts["a"].post == ["b"]


def test_counts_descendants_and_the_unmastered_ones():
    m = model(
        [node("a", 0.9), node("b", 0.9), node("c", 0.2), node("d")],
        [edge("a", "b"), edge("b", "c"), edge("c", "d")],
    )
    assert (m.concepts["a"].desc, m.concepts["a"].down) == (3, 2)
    assert (m.concepts["c"].desc, m.concepts["c"].down) == (1, 1)
    assert (m.concepts["d"].desc, m.concepts["d"].down) == (0, 0)


def test_ready_is_not_mastered_with_every_prerequisite_mastered():
    m = model(
        [node("a", 0.9), node("b", 0.5), node("c"), node("d", 0.9)],
        [edge("a", "b"), edge("b", "c"), edge("a", "d")],
    )
    assert m.concepts["b"].ready is True       # studied, but prerequisites hold
    assert m.concepts["c"].ready is False      # rests on an unmastered concept
    assert m.concepts["a"].ready is False      # mastered already
    assert m.concepts["d"].ready is False


def test_concept_with_no_prerequisites_is_ready_unless_mastered():
    m = model([node("a"), node("b", 0.9)])
    assert m.concepts["a"].ready is True and m.concepts["b"].ready is False


def test_exactly_the_mastered_tier_counts_as_mastered_for_ready():
    solid = model([node("a", 0.8, "mastered"), node("b")], [edge("a", "b")])
    assert solid.concepts["b"].ready is True
    # readiness follows the server tier, not the raw score
    shy = model([node("a", 0.74, "learning"), node("b")], [edge("a", "b")])
    assert shy.concepts["b"].ready is False


def test_cycle_does_not_hang_and_counts_the_other_member():
    m = model([node("x", 0.2), node("y", 0.2)], [edge("x", "y"), edge("y", "x")])
    assert m.concepts["x"].desc == 1 and m.concepts["y"].desc == 1
    assert m.concepts["x"].ready is False


def test_three_cycle_walk_terminates_and_excludes_start():
    m = model([node("a"), node("b"), node("c")], [edge("a", "b"), edge("b", "c"), edge("c", "a")])
    assert sorted(c.id for c in walk(m, "a", "post")) == ["b", "c"]
    assert sorted(c.id for c in walk(m, "a", "pre")) == ["b", "c"]


def test_walk_unknown_start_is_empty():
    assert walk(model([node("a")]), "nope", "pre") == []


def test_walk_follows_the_whole_chain_in_each_direction():
    m = model([node("a"), node("b"), node("c")], [edge("a", "b"), edge("b", "c")])
    assert sorted(c.id for c in walk(m, "c", "pre")) == ["a", "b"]
    assert sorted(c.id for c in walk(m, "a", "post")) == ["b", "c"]


def test_mastery_is_clamped_and_missing_is_zero():
    m = model([node("hi", 3.0, "mastered"), node("lo", -1.0), {"id": "none", "mastery_tier": "unexplored"}])
    assert m.concepts["hi"].p == 1.0 and m.concepts["lo"].p == 0.0 and m.concepts["none"].p == 0.0


def test_tier_maps_to_the_study_status_and_unknown_is_new():
    assert TIER == {"mastered": "mastered", "learning": "progress", "struggling": "review", "unexplored": "new"}
    m = model([node("a", 0.9, "mastered"), node("b", 0.5, "learning"), node("c", 0.3, "struggling"),
               node("d", 0, "unexplored"), node("e", 0.5, "bogus"), {"id": "f"}])
    assert [m.concepts[i].st for i in "abcdef"] == ["mastered", "progress", "review", "new", "new", "new"]


def test_week_delta_only_when_numeric():
    m = model([node("a", week_delta=0.1), node("b"), node("c", week_delta="0.3"), node("d", week_delta=None)])
    assert (m.concepts["a"].week_delta, m.concepts["b"].week_delta) == (0.1, 0.0)
    assert (m.concepts["c"].week_delta, m.concepts["d"].week_delta) == (0.0, 0.0)


def test_days_ago_counts_calendar_days_and_never_studied_is_none():
    m = model([
        node("never"),
        node("today", last_studied_at="2026-12-03T12:00:00Z"),
        node("week", last_studied_at="2026-11-26T12:00:00Z"),
        node("junk", last_studied_at="not a date"),
        node("future", last_studied_at="2026-12-10T12:00:00Z"),
    ])
    assert m.concepts["never"].ago is None
    assert m.concepts["today"].ago == 0
    assert m.concepts["week"].ago == 7
    assert m.concepts["junk"].ago is None      # unparseable counts as never studied
    assert m.concepts["future"].ago == 0       # clamped, never negative


def test_days_since_studied_blank_is_zero():
    assert days_since_studied(None, NOW) == 0
    assert days_since_studied("", NOW) == 0
    assert days_since_studied("garbage", NOW) == 0


def test_days_since_studied_naive_timestamp():
    assert days_since_studied("2026-12-01T09:00:00", NOW) == 2


@pytest.mark.parametrize("x,want", [(0.5, 1), (1.5, 2), (2.5, 3), (3.5, 4), (-0.5, -1), (-1.5, -2), (0.49, 0), (0, 0)])
def test_js_round_halves_go_away_from_zero(x, want):
    assert js_round(x) == want


def test_pct_rounds_halves_up():
    assert pct(0.5) == 50 and pct(0.755) == 76 and pct(0) == 0 and pct(1) == 100
    assert pct(0.125) == 13  # 12.5 -> 13, where banker's rounding gives 12


def test_join_names():
    assert join_names([]) == ""
    assert join_names(["A"]) == "A"
    assert join_names(["A", "B"]) == "A and B"
    assert join_names(["A", "B", "C"]) == "A, B and C"


@pytest.mark.parametrize("m,want", [(0, "0 min"), (45, "45 min"), (59, "59 min"), (60, "1h"), (90, "1h 30m"), (125, "2h 5m")])
def test_minutes_label(m, want):
    assert minutes_label(m) == want


def test_reads_the_graph_services_own_field_names():
    """``aget_graph`` rows name a concept ``concept_name`` and its colour
    ``course_color``; a model built from them must not come out nameless."""
    from services.graph_mode.model import build_model

    m = build_model(
        [
            {"id": "root", "concept_name": "CS 111", "course_id": "c1",
             "course_color": "#60842c", "is_subject_root": True},
            {"id": "a", "concept_name": "Loops", "course_id": "c1",
             "course_color": "#60842c", "mastery_score": 0.5},
        ],
        [],
    )
    assert (m.concepts["a"].name, m.concepts["a"].color) == ("Loops", "#60842c")
    assert m.courses["c1"].name == "CS 111"
