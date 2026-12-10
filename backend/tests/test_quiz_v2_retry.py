"""Which missed questions are worth a second go (plan Phase 2 step 12b;
spec §9.3).

The picker's job is to spend the attention a student has left at the end of a
session on the misses that will teach them the most. Every test here is about
one of the three things that makes a miss worth retrying, or about the
greedy pass that stops the round being four variations of one question.
"""
from __future__ import annotations

import pytest

from services.quiz_v2.retry import (
    MAX_PER_CONCEPT,
    MAX_RETRY_ITEMS,
    Missed,
    plan_retry,
    value_of,
)


def miss(item_id: str, **kw) -> Missed:
    base = {"concept_node_id": "n1", "type_key": "mc", "wager": None, "mastery": 0.5}
    base.update(kw)
    return Missed(item_id=item_id, **base)


# ── What makes a miss worth retrying ────────────────────────────────────────


def test_a_confident_miss_outranks_a_guessed_one():
    """The most valuable thing in the session: the student does not know that
    they do not know, and nothing else will tell them. A miss they called a
    guess is already half-corrected."""
    assert value_of(miss("a", wager="certain")) > value_of(miss("b", wager="fairly"))
    assert value_of(miss("b", wager="fairly")) > value_of(miss("c", wager="unsure"))
    assert value_of(miss("c", wager="unsure")) == value_of(miss("d", wager=None))


def test_a_weak_concept_outranks_a_strong_one():
    """A miss at 20% has more room to move than a miss at 85%."""
    assert value_of(miss("a", mastery=0.2)) > value_of(miss("b", mastery=0.85))


def test_a_long_type_is_penalised():
    """A 210-second passage at the end of a session costs four shorter items
    that would each teach something."""
    assert value_of(miss("a", type_key="mc")) > value_of(miss("b", type_key="passage"))


def test_a_confident_miss_on_a_long_type_can_still_beat_a_guess_on_a_short_one():
    """The penalty is a thumb on the scale, not a veto: a passage the student
    was sure of is still the best thing to show them."""
    confident_long = miss("a", wager="certain", type_key="passage", mastery=0.2)
    guessed_short = miss("b", wager="unsure", type_key="mc", mastery=0.5)
    assert value_of(confident_long) > value_of(guessed_short)


def test_a_corrupt_mastery_does_not_break_the_ranking():
    assert value_of(miss("a", mastery=1.7)) == value_of(miss("b", mastery=1.0))
    assert value_of(miss("a", mastery=-0.5)) == value_of(miss("b", mastery=0.0))


# ── The round ───────────────────────────────────────────────────────────────


def test_at_most_five_are_retried():
    """A retry round that served every miss would be a second quiz, and the
    student who got eight wrong is the one least able to face it."""
    missed = [miss(f"i{i}", concept_node_id=f"n{i}") for i in range(9)]
    plan = plan_retry(missed)
    assert len(plan.retry) == MAX_RETRY_ITEMS
    assert len(plan.to_review_queue) == 4


def test_everything_missed_is_either_retried_or_handed_to_the_review_queue():
    """Nothing is silently dropped: the summary accounts for every miss."""
    missed = [miss(f"i{i}", concept_node_id=f"n{i}") for i in range(9)]
    plan = plan_retry(missed)
    assert len(plan.retry) + len(plan.to_review_queue) == len(missed)
    assert {m.item_id for m in plan.retry} | {m.item_id for m in plan.to_review_queue} == \
        {m.item_id for m in missed}


def test_the_confident_misses_are_the_ones_retried():
    missed = [
        miss("guessed", concept_node_id="n1", wager="unsure"),
        miss("sure", concept_node_id="n2", wager="certain"),
        miss("fairly", concept_node_id="n3", wager="fairly"),
    ]
    plan = plan_retry(missed, limit=2)
    assert [m.item_id for m in plan.retry] == ["sure", "fairly"]
    assert [m.item_id for m in plan.to_review_queue] == ["guessed"]


def test_the_round_spreads_across_concepts_before_it_doubles_up():
    """Spec §9.3's greedy pass: at most two per concept while there is
    variety to be had, so a student with misses on four concepts does not
    get a round about one of them."""
    missed = [miss(f"n1-{i}", concept_node_id="n1", type_key=t)
              for i, t in enumerate(["mc", "tf", "short", "sort", "connect"])]
    missed += [miss(f"n{c}", concept_node_id=f"n{c}") for c in (2, 3, 4)]
    plan = plan_retry(missed)
    assert len(plan.retry) == MAX_RETRY_ITEMS
    from_n1 = [m for m in plan.retry if m.concept_node_id == "n1"]
    assert len(from_n1) == MAX_PER_CONCEPT
    assert {m.concept_node_id for m in plan.retry} == {"n1", "n2", "n3", "n4"}


def test_the_cap_is_relaxed_only_to_fill_the_round():
    """Spec §9.3's third pass is "then anything": a session whose misses are
    all on one concept still gets five, because two items and three empty
    slots would waste the round."""
    missed = [miss(f"i{i}", concept_node_id="n1", type_key=t)
              for i, t in enumerate(["mc", "tf", "short", "sort", "connect", "build"])]
    plan = plan_retry(missed)
    assert len(plan.retry) == MAX_RETRY_ITEMS
    assert len({m.concept_node_id for m in plan.retry}) == 1


def test_distinct_types_are_preferred_before_a_second_of_the_same():
    missed = [
        miss("mc1", concept_node_id="n1", type_key="mc", wager="certain"),
        miss("mc2", concept_node_id="n1", type_key="mc", wager="certain"),
        miss("tf1", concept_node_id="n1", type_key="tf", wager="fairly"),
    ]
    plan = plan_retry(missed, limit=2)
    assert {m.type_key for m in plan.retry} == {"mc", "tf"}


def test_the_round_still_fills_when_every_miss_is_one_concept():
    """A session on a single concept should still get a retry round — the
    per-concept cap spreads the round, it does not shrink it to nothing."""
    missed = [miss(f"i{i}", concept_node_id="n1", type_key="mc") for i in range(5)]
    plan = plan_retry(missed)
    assert len(plan.retry) == MAX_RETRY_ITEMS


def test_an_item_with_no_isomorph_is_never_retried():
    """Re-serving the revealed item would be no evidence at all (§8.2), so
    there is nothing to serve and it goes to the review queue instead."""
    missed = [
        miss("no_spare", wager="certain", has_isomorph=False),
        miss("has_spare", wager="unsure", concept_node_id="n2"),
    ]
    plan = plan_retry(missed)
    assert [m.item_id for m in plan.retry] == ["has_spare"]
    assert [m.item_id for m in plan.to_review_queue] == ["no_spare"]


def test_nothing_missed_means_no_retry_round():
    plan = plan_retry([])
    assert plan.retry == [] and plan.to_review_queue == []


def test_the_pick_is_stable_across_calls():
    """A round that reshuffled on a page refresh would look broken, and would
    make the E2E journey flaky."""
    missed = [miss(f"i{i}", concept_node_id=f"n{i % 3}") for i in range(8)]
    first = [m.item_id for m in plan_retry(missed).retry]
    assert first == [m.item_id for m in plan_retry(missed).retry]
    assert first == [m.item_id for m in plan_retry(list(reversed(missed))).retry]


def test_the_review_queue_list_keeps_the_sessions_own_order():
    """The summary lists them beside the questions they were, and a re-sorted
    list would not line up with the answers grid."""
    missed = [miss(f"i{i}", concept_node_id=f"n{i}", wager="unsure") for i in range(8)]
    plan = plan_retry(missed)
    ids = [m.item_id for m in plan.to_review_queue]
    assert ids == sorted(ids, key=lambda i: [m.item_id for m in missed].index(i))


def test_the_review_line_counts_concepts_not_items():
    """"N more are in your review queue" is about what the student will meet
    there, and the queue serves concepts."""
    missed = [
        miss("a", concept_node_id="n1", wager="unsure"),
        miss("b", concept_node_id="n1", wager="unsure"),
        miss("c", concept_node_id="n2", wager="unsure"),
        *[miss(f"keep{i}", concept_node_id=f"k{i}", wager="certain") for i in range(5)],
    ]
    plan = plan_retry(missed)
    assert len(plan.to_review_queue) == 3
    assert plan.review_concepts == ["n1", "n2"]


@pytest.mark.parametrize("limit", [0, 1, 3])
def test_the_limit_is_honoured(limit):
    missed = [miss(f"i{i}", concept_node_id=f"n{i}") for i in range(6)]
    assert len(plan_retry(missed, limit=limit).retry) == limit


def test_the_picker_is_pure():
    """It decides WHAT to retry; supplying the isomorph is someone else's
    job, and a database read here would make the retry intro slow and
    untestable."""
    import ast
    import pathlib

    source = (pathlib.Path(__file__).resolve().parents[1] / "services" / "quiz_v2"
              / "retry.py").read_text(encoding="utf-8")
    modules = {
        node.module for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.ImportFrom) and node.module
    }
    assert not any(m.startswith(("db.", "agents")) for m in modules)
