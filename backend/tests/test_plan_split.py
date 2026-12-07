"""learning/plan_split.py: a tutor plan's scope, its split across sessions,
and its dates (docs/design/tutor-plans-backend.md)."""

from __future__ import annotations

import logging
import random
from collections import Counter
from datetime import date, timedelta

import pytest

from learning import params
from learning.plan_split import (
    SplitConcept,
    SplitResult,
    concept_cost,
    plan_days,
    scope_order,
    split,
)

NEW = None
STARTED = 0.5
PROFICIENT = params.BAND_DEVELOP_MAX


def _new(*ids: str) -> list[SplitConcept]:
    return [SplitConcept(i, NEW) for i in ids]


def _load(session: list[str], concepts: list[SplitConcept]) -> int:
    belief = {c.node_id: c.belief for c in concepts}
    return sum(concept_cost(belief[n]) for n in session)


# ------------------------------------------------------------------ params


def test_plan_costs_are_the_spec_values():
    assert (params.PLAN_COST_NEW, params.PLAN_COST_STARTED, params.PLAN_COST_PROFICIENT) == (10, 7, 3)


def test_concept_cost_by_band():
    assert concept_cost(None) == params.PLAN_COST_NEW
    assert concept_cost(0.0) == params.PLAN_COST_STARTED
    assert concept_cost(params.BAND_DEVELOP_MAX - 0.001) == params.PLAN_COST_STARTED
    assert concept_cost(params.BAND_DEVELOP_MAX) == params.PLAN_COST_PROFICIENT
    assert concept_cost(1.0) == params.PLAN_COST_PROFICIENT


# -------------------------------------------------------------- scope_order


def test_scope_adds_transitive_prerequisites():
    edges = [("a", "b"), ("b", "c"), ("x", "y")]
    order, added = scope_order(["c"], edges, ["a", "b", "c", "x", "y"])
    assert order == ["a", "b", "c"]
    assert added == ["a", "b"]


def test_scope_leaves_out_dependents_and_unrelated_strands():
    edges = [("a", "b"), ("b", "c"), ("b", "d")]
    order, added = scope_order(["b"], edges, ["a", "b", "c", "d"])
    assert order == ["a", "b"]
    assert added == ["a"]


def test_scope_order_is_topological_with_course_order_ties():
    # course order puts the dependent first; the prerequisite still leads.
    course = ["d", "c", "b", "a"]
    edges = [("a", "d")]
    order, added = scope_order(["d", "c", "b"], edges, course)
    assert order == ["c", "b", "a", "d"]
    assert added == ["a"]


def test_scope_ties_follow_course_order_not_picked_order():
    order, added = scope_order(["z", "y", "x"], [], ["x", "y", "z"])
    assert order == ["x", "y", "z"]
    assert added == []


def test_scope_ignores_edges_outside_the_course():
    order, added = scope_order(["b"], [("foreign", "b")], ["a", "b"])
    assert order == ["b"]
    assert added == []


def test_scope_picked_concept_missing_from_course_order_ranks_last():
    order, _ = scope_order(["q", "a"], [], ["a", "b"])
    assert order == ["a", "q"]


def test_scope_dedupes_picked():
    order, added = scope_order(["a", "a", "b"], [], ["a", "b"])
    assert order == ["a", "b"]
    assert added == []


def test_scope_cycle_terminates_deterministically_and_is_logged(caplog):
    edges = [("a", "b"), ("b", "c"), ("c", "a"), ("p", "a"), ("c", "z")]
    course = ["z", "c", "b", "a", "p"]
    with caplog.at_level(logging.WARNING, logger="learning.plan_split"):
        first = scope_order(["z"], edges, course)
    assert first == scope_order(["z"], edges, course)
    order, added = first
    # the cycle's outside prerequisite and dependent still hold; inside, course order
    assert order == ["p", "c", "b", "a", "z"]
    assert set(added) == {"p", "a", "b", "c"}
    assert "plan_split.cycle" in caplog.text


def test_scope_self_loop_is_not_a_cycle(caplog):
    with caplog.at_level(logging.WARNING, logger="learning.plan_split"):
        order, _ = scope_order(["a"], [("a", "a")], ["a"])
    assert order == ["a"]
    assert "plan_split.cycle" not in caplog.text


# ------------------------------------------------------------------- split


def test_split_balances_instead_of_front_loading():
    concepts = _new(*(f"c{i}" for i in range(8)))  # 8 x 10 into 4 x 30
    result = split(concepts, [], 4, 30)
    assert [len(s) for s in result.sessions] == [2, 2, 2, 2]
    assert result == SplitResult(
        [["c0", "c1"], ["c2", "c3"], ["c4", "c5"], ["c6", "c7"]], False, [False] * 4
    )


def test_split_even_ties_put_the_extra_concept_early():
    concepts = _new("a", "b", "c", "d", "e", "f", "g")  # 7 x 10
    result = split(concepts, [], 3, 30)
    assert result == SplitResult([["a", "b", "c"], ["d", "e"], ["f", "g"]], False, [False] * 3)


def test_split_balances_mixed_levels_by_cost_and_count():
    new = [SplitConcept(f"n{i}", NEW) for i in range(3)]  # 10 each
    started = [SplitConcept(f"s{i}", STARTED) for i in range(3)]  # 7
    proficient = [SplitConcept(f"p{i}", PROFICIENT) for i in range(3)]  # 3
    concepts = new + started + proficient  # 60 into 3 x 30
    result = split(concepts, [], 3, 30)
    # an even 20/20/20 by cost would need a 5-concept session (full on count):
    # the lightest heaviest session is 24 / 4 concepts
    assert result.sessions == [["n0", "n1"], ["n2", "s0", "s1"], ["s2", "p0", "p1", "p2"]]
    assert [_load(s, concepts) for s in result.sessions] == [20, 24, 16]
    assert not result.tight


def test_split_respects_plan_max_concepts():
    concepts = [SplitConcept(f"c{i}", PROFICIENT) for i in range(12)]  # 3 each
    result = split(concepts, [], 3, 45)
    assert [len(s) for s in result.sessions] == [4, 4, 4]
    assert not result.tight
    one = split(concepts[:7], [], 2, 45)  # 21 fits one session's capacity, not its count
    assert [len(s) for s in one.sessions] == [4, 3]


def test_split_costs_mix_new_started_proficient():
    concepts = [SplitConcept("n", NEW), SplitConcept("s", STARTED), SplitConcept("p", PROFICIENT)]
    # 10 + 7 + 3 = 20 fits one session of 20
    assert split(concepts, [], 1, 20) == SplitResult([["n", "s", "p"]], False, [False])
    assert split(concepts, [], 3, 20).sessions == [["n"], ["s"], ["p"]]


def test_split_gives_every_session_a_concept_while_there_are_enough():
    concepts = _new("a", "b", "c", "d")
    assert split(concepts, [], 4, 45).sessions == [["a"], ["b"], ["c"], ["d"]]
    assert split(concepts, [], 3, 45).sessions == [["a", "b"], ["c"], ["d"]]


def test_split_keeps_a_prerequisite_with_its_dependent_when_both_fit():
    concepts = _new("a", "p", "b", "d")  # learning order a, p, b, d
    edges = [("p", "d")]
    # balanced is [a, p] | [b, d]; one concept's move keeps p with d
    assert split(concepts, edges, 2, 30).sessions == [["a"], ["p", "b", "d"]]
    assert split(concepts, [], 2, 30).sessions == [["a", "p"], ["b", "d"]]


def test_split_keeps_balance_when_the_pair_is_already_together():
    concepts = _new("a", "b", "p", "d")
    assert split(concepts, [("p", "d")], 2, 30).sessions == [["a", "b"], ["p", "d"]]


def test_split_does_not_move_a_pair_that_cannot_fit_together():
    concepts = _new("a", "p", "x", "y", "d")  # p..d is 40, over a session of 30
    edges = [("p", "d")]
    assert split(concepts, edges, 2, 30).sessions == [["a", "p", "x"], ["y", "d"]]


def test_split_does_not_keep_a_pair_if_that_would_make_the_plan_tight():
    concepts = _new("a", "b", "p", "d", "e", "f")  # 60 in 2 x 30: only 3 + 3 fits
    edges = [("p", "d")]
    result = split(concepts, edges, 2, 30)
    assert result == SplitResult([["a", "b", "p"], ["d", "e", "f"]], False, [False, False])


def test_split_keeps_a_pair_by_moving_a_session_at_most_one_concept():
    concepts = [SplitConcept(f"x{i}", PROFICIENT) for i in range(3)] + _new("p", "q", "d")
    edges = [("p", "d")]
    # balanced: [x0 x1 x2 p] 19 | [q d] 20 parts p from d; [x0 x1 x2] | [p q d]
    # (30, within the caps) moves each session by one concept: taken
    assert split(concepts, [], 2, 30).sessions == [["x0", "x1", "x2", "p"], ["q", "d"]]
    assert split(concepts, edges, 2, 30).sessions == [["x0", "x1", "x2"], ["p", "q", "d"]]


def test_split_does_not_keep_a_pair_by_moving_a_session_two_concepts():
    concepts = _new("a", "p") + [SplitConcept(f"x{i}", PROFICIENT) for i in range(3)] + _new("d")
    edges = [("p", "d")]
    # balanced: [a p x0] 23 | [x1 x2 d] 16. Keeping p with d needs [a] | [p x0 x1 x2 d]
    # (29, 5 concepts: it fits) but that is a two-concept move: not taken
    balanced = [["a", "p", "x0"], ["x1", "x2", "d"]]
    assert split(concepts, [], 2, 30).sessions == balanced
    assert split(concepts, edges, 2, 30).sessions == balanced


def test_split_overflow_spreads_evenly_and_is_tight():
    concepts = _new(*(f"c{i:02d}" for i in range(20)))  # 200 into 4 x 30
    result = split(concepts, [], 4, 30)
    assert result.tight
    assert [len(s) for s in result.sessions] == [5, 5, 5, 5]
    assert [n for s in result.sessions for n in s] == [c.node_id for c in concepts]


def test_split_overflow_balances_cost_not_just_counts():
    concepts = _new("n1", "n2", "n3", "n4") + [SplitConcept(f"p{i}", PROFICIENT) for i in range(4)]
    # 40 + 12 = 52 into 2 x 20: the heaviest session is as light as it can be
    result = split(concepts, [], 2, 20)
    assert result.tight
    loads = [_load(s, concepts) for s in result.sessions]
    assert max(loads) == 30
    assert sum(loads) == 52


def test_split_over_concept_cap_alone_is_tight():
    concepts = [SplitConcept(f"c{i}", PROFICIENT) for i in range(7)]  # 21, 7 concepts, 1 session
    result = split(concepts, [], 1, 45)
    assert result.tight
    assert result.sessions == [[c.node_id for c in concepts]]


def test_split_fewer_concepts_than_sessions_repeats_the_weakest():
    concepts = [SplitConcept("strong", 0.9), SplitConcept("weak", 0.2), SplitConcept("mid", 0.6)]
    result = split(concepts, [], 5, 15)
    assert result.sessions[:3] == [["strong"], ["weak"], ["mid"]]
    # weakest first up to 15 (7 + 7; the strong one's 3 would go over), in learning order
    assert result.sessions[3:] == [["weak", "mid"], ["weak", "mid"]]
    assert result.repeat == [False, False, False, True, True]
    assert not result.tight


def test_split_practice_counts_never_started_as_weakest():
    concepts = [SplitConcept("a", 0.1), SplitConcept("b", NEW)]
    result = split(concepts, [], 3, 20)
    assert result.sessions == [["a"], ["b"], ["a", "b"]]
    assert result.repeat == [False, False, True]


def test_split_one_concept_many_sessions_never_empty():
    result = split(_new("only"), [], 4, 20)
    assert result.sessions == [["only"]] * 4
    assert result.repeat == [False, True, True, True]
    assert all(result.sessions)


def test_split_no_concepts_is_no_sessions():
    assert split([], [], 3, 30) == SplitResult([], False, [])


def test_split_result_repeat_defaults_empty_for_older_callers():
    result = SplitResult([["a"]], False)
    assert result.repeat == []
    assert result.sessions == [["a"]]


def test_split_rejects_bad_counts():
    with pytest.raises(ValueError):
        split(_new("a"), [], 0, 30)
    with pytest.raises(ValueError):
        split(_new("a"), [], 1, 0)


def test_split_reorders_input_so_prerequisites_lead():
    concepts = _new("d", "p")
    result = split(concepts, [("p", "d")], 2, 30)
    assert result.sessions == [["p"], ["d"]]


def test_split_dedupes_concepts():
    result = split(_new("a", "a", "b"), [], 1, 30)
    assert result.sessions == [["a", "b"]]


def test_split_cycle_in_edges_terminates():
    concepts = _new("a", "b", "c")
    result = split(concepts, [("a", "b"), ("b", "c"), ("c", "a")], 2, 20)
    assert sorted(n for s in result.sessions for n in s) == ["a", "b", "c"]
    assert result == split(concepts, [("a", "b"), ("b", "c"), ("c", "a")], 2, 20)


# --------------------------------------------------------------- plan_days

TODAY = date(2026, 12, 5)


def test_plan_days_uses_chosen_days_when_there_are_enough():
    chosen = [TODAY + timedelta(days=3), TODAY + timedelta(days=1)]
    assert plan_days(2, TODAY, TODAY + timedelta(days=30), chosen) == sorted(chosen)


def test_plan_days_ignores_chosen_days_of_the_wrong_count():
    chosen = [TODAY + timedelta(days=9)]
    assert plan_days(2, TODAY, None, chosen) == [TODAY, TODAY + timedelta(days=2)]


def test_plan_days_spreads_to_the_day_before_the_target():
    target = TODAY + timedelta(days=10)
    days = plan_days(4, TODAY, target, [])
    assert days[0] == TODAY
    assert days[-1] == target - timedelta(days=1)
    assert days == [TODAY + timedelta(days=d) for d in (0, 3, 6, 9)]


def test_plan_days_exactly_enough_days_is_consecutive_up_to_the_day_before():
    target = TODAY + timedelta(days=3)
    assert plan_days(3, TODAY, target, []) == [TODAY + timedelta(days=d) for d in (0, 1, 2)]


def test_plan_days_every_other_day_without_a_target():
    assert plan_days(3, TODAY, None, []) == [TODAY + timedelta(days=d) for d in (0, 2, 4)]


def test_plan_days_target_too_close_is_consecutive_from_today():
    target = TODAY + timedelta(days=2)
    assert plan_days(3, TODAY, target, []) == [TODAY + timedelta(days=d) for d in (0, 1, 2)]


@pytest.mark.parametrize("offset", [0, -5])
def test_plan_days_a_target_due_today_leaves_only_today(offset):
    """Owner, 2026-12-06: no session after a target due today (CS101 Homework
    6, due Sun Dec 6, had sessions Dec 6-9): one session, today, chosen days
    or not; more do not fit."""
    target = TODAY + timedelta(days=offset)
    assert plan_days(1, TODAY, target, []) == [TODAY]
    assert plan_days(1, TODAY, target, [TODAY + timedelta(days=3)]) == [TODAY]
    for count in (2, 3, 6):
        with pytest.raises(ValueError, match="do not fit"):
            plan_days(count, TODAY, target, [])


def test_plan_days_single_session_is_today():
    assert plan_days(1, TODAY, TODAY + timedelta(days=20), []) == [TODAY]


def test_plan_days_zero_count():
    assert plan_days(0, TODAY, None, []) == []


# --------------------------------------------------------- property tests


def _random_case(rng: random.Random):
    n = rng.randint(0, 30)
    ids = [f"n{i}" for i in range(n)]
    edges = []
    for _ in range(rng.randint(0, 2 * n)):
        if n >= 2:
            lo, hi = sorted(rng.sample(range(n), 2))
            edges.append((ids[lo], ids[hi]))  # acyclic: always lower -> higher index
    beliefs = [None, 0.0, 0.3, 0.5, 0.79, 0.8, 0.95, 1.0]
    concepts = [SplitConcept(i, rng.choice(beliefs)) for i in ids]
    rng.shuffle(concepts)
    return concepts, edges, rng.randint(1, 8), rng.choice([20, 30, 45])


def _position(sessions: list[list[str]]) -> dict[str, tuple[int, int]]:
    first: dict[str, tuple[int, int]] = {}
    for s, session in enumerate(sessions):
        for j, node in enumerate(session):
            first.setdefault(node, (s, j))
    return first


@pytest.mark.parametrize("seed", range(300))
def test_split_properties(seed):
    rng = random.Random(seed)
    concepts, edges, sessions, capacity = _random_case(rng)
    result = split(concepts, edges, sessions, capacity)
    ids = {c.node_id for c in concepts}

    assert result == split(concepts, edges, sessions, capacity)  # deterministic
    if not ids:
        assert result.sessions == []
        return
    assert len(result.sessions) == sessions
    assert all(result.sessions)  # never an empty learn session
    learned = min(len(ids), sessions)
    assert result.repeat == [i >= learned for i in range(sessions)]

    learn = result.sessions[: min(len(ids), sessions)]
    counts = Counter(n for s in learn for n in s)
    assert set(counts) == ids and set(counts.values()) == {1}  # each once
    for practice in result.sessions[len(learn) :]:
        assert set(practice) <= ids and len(set(practice)) == len(practice)

    first = _position(result.sessions)
    for prerequisite, dependent in edges:
        assert first[prerequisite] < first[dependent]

    if not result.tight:
        for session in result.sessions:
            assert len(session) <= params.PLAN_MAX_CONCEPTS
            assert _load(session, concepts) <= capacity


@pytest.mark.parametrize("seed", range(100))
def test_split_tight_only_when_no_split_fits(seed):
    """tight means no contiguous split of the learning order fits the caps:
    the concepts alone need more sessions than the plan has."""
    rng = random.Random(1000 + seed)
    concepts, edges, sessions, capacity = _random_case(rng)
    result = split(concepts, edges, sessions, capacity)
    if not concepts:
        return
    learn_ids = [n for s in result.sessions[: min(len(concepts), sessions)] for n in s]
    belief = {c.node_id: c.belief for c in concepts}
    needed, used, count = 1, 0, 0
    for node in learn_ids:  # the fewest sessions the learning order needs
        cost = concept_cost(belief[node])
        if count + 1 > params.PLAN_MAX_CONCEPTS or used + cost > capacity:
            needed, used, count = needed + 1, 0, 0
        used, count = used + cost, count + 1
    assert result.tight == (needed > sessions)


@pytest.mark.parametrize("seed", range(100))
def test_scope_order_properties(seed):
    rng = random.Random(5000 + seed)
    course = [f"c{i}" for i in range(rng.randint(1, 25))]
    edges: list[tuple[str, str]] = []
    for _ in range(rng.randint(0, 40) if len(course) > 1 else 0):
        a, b = rng.sample(course, 2)
        edges.append((a, b))  # may form cycles
    picked = rng.sample(course, rng.randint(1, len(course)))
    order, added = scope_order(picked, edges, course)

    assert (order, added) == scope_order(picked, edges, course)
    assert len(order) == len(set(order))
    assert set(picked) <= set(order)
    assert set(added) == set(order) - set(picked)
    prereqs: dict[str, set[str]] = {}
    for a, b in edges:
        prereqs.setdefault(b, set()).add(a)
    for node in order:  # closed under prerequisites
        assert prereqs.get(node, set()) <= set(order)


@pytest.mark.parametrize("seed", range(100))
def test_scope_order_acyclic_is_topological_and_course_ordered(seed):
    rng = random.Random(9000 + seed)
    course = [f"c{i}" for i in range(rng.randint(2, 25))]
    shuffled = course[:]
    rng.shuffle(shuffled)  # edges follow a hidden order, course order is another
    edges = []
    for _ in range(rng.randint(0, 30)):
        i, j = sorted(rng.sample(range(len(shuffled)), 2))
        edges.append((shuffled[i], shuffled[j]))
    picked = rng.sample(course, rng.randint(1, len(course)))
    order, _ = scope_order(picked, edges, course)
    pos = {n: i for i, n in enumerate(order)}
    for a, b in edges:
        if a in pos and b in pos:
            assert pos[a] < pos[b]
    # each next concept is the earliest-in-course among those ready
    rank = {n: i for i, n in enumerate(course)}
    placed: set[str] = set()
    for node in order:
        ready = [n for n in order if n not in placed and all(a in placed for a, b in edges if b == n)]
        assert node == min(ready, key=rank.__getitem__)
        placed.add(node)


@pytest.mark.parametrize("seed", range(100))
def test_plan_days_properties(seed):
    rng = random.Random(7000 + seed)
    count = rng.randint(1, 8)
    target = rng.choice([None, TODAY + timedelta(days=rng.randint(-3, 40))])
    if target is not None and target <= TODAY and count > 1:
        with pytest.raises(ValueError):
            plan_days(count, TODAY, target, [])
        return
    days = plan_days(count, TODAY, target, [])
    assert len(days) == count
    assert days == sorted(set(days))
    assert days[0] == TODAY
    if count > 1 and target is not None and (target - TODAY).days >= count:
        assert days[-1] == target - timedelta(days=1)


def test_a_practice_exam_is_sampled_up_to_its_own_capacity():
    from learning.params import PLAN_PRACTICE_CAPACITY

    assert PLAN_PRACTICE_CAPACITY == 45


def test_a_practice_sample_takes_the_weakest_across_the_groups():
    from learning.plan_split import practice_sample

    # three learn sessions; the weakest (never started) sit in the first
    concepts = [
        SplitConcept("a1", NEW), SplitConcept("a2", NEW), SplitConcept("a3", 0.3),
        SplitConcept("b1", 0.4), SplitConcept("b2", PROFICIENT),
        SplitConcept("c1", 0.6), SplitConcept("c2", 0.2),
    ]
    groups = [["a1", "a2", "a3"], ["b1", "b2"], ["c1", "c2"]]
    # 7 each at practice cost: three fit in 21, one from each session,
    # the globally weakest first; back in plan order
    assert practice_sample(concepts, groups, 21) == ["a1", "b1", "c2"]
    # a fourth turn goes to the group with the weakest lead again
    assert practice_sample(concepts, groups, 28) == ["a1", "a2", "b1", "c2"]
    # room for all: every concept
    assert practice_sample(concepts, groups, 200) == [c.node_id for c in concepts]


def test_a_practice_sample_is_at_least_one_concept_and_none_without_any():
    from learning.plan_split import practice_sample

    assert practice_sample(_new("a", "b"), [["a", "b"]], 1) == ["a"]
    assert practice_sample([], [], 45) == []


def test_a_concept_in_no_group_is_its_own_and_a_repeat_counts_once():
    from learning.plan_split import practice_sample

    concepts = [SplitConcept("a", 0.5), SplitConcept("b", 0.5), SplitConcept("loose", NEW)]
    assert practice_sample(concepts, [["a", "b"], ["a"], ["gone"]], 14) == ["a", "loose"]


def test_a_practice_sample_never_asks_more_than_the_probe_can():
    from learning.plan_split import practice_sample

    concepts = [SplitConcept(f"n{i}", PROFICIENT) for i in range(20)]  # 3 each
    sample = practice_sample(concepts, [[c.node_id for c in concepts]], 1000)
    assert len(sample) == params.PROBE_SESSION_CAP


@pytest.mark.parametrize("seed", range(100))
def test_practice_sample_properties(seed):
    from learning.plan_split import practice_cost, practice_sample

    rng = random.Random(9000 + seed)
    concepts, _, sessions, _ = _random_case(rng)
    ids = [c.node_id for c in concepts]
    cut = sorted(rng.sample(range(len(ids) + 1), min(sessions, len(ids) + 1) - 1)) if ids else []
    groups = [ids[s:e] for s, e in zip([0, *cut], [*cut, len(ids)], strict=False)]
    sample = practice_sample(concepts, groups, 45)
    assert len(sample) == len(set(sample)) <= params.PROBE_SESSION_CAP
    assert sample == [n for n in ids if n in set(sample)]  # plan order
    assert bool(sample) == bool(ids)
    belief = {c.node_id: c.belief for c in concepts}
    if len(sample) > 1:
        assert sum(practice_cost(belief[n]) for n in sample) <= 45


def test_the_split_capacity_is_the_old_default():
    """The split keeps a capacity of 30 a session, the old "How long each" default,
    so dropping the choice moves no plan."""
    from learning.params import PLAN_SESSION_CAPACITY

    assert PLAN_SESSION_CAPACITY == 30
