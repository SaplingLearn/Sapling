"""Spec §13 A158: the Mastered badge needs the concept to have held up — a
correct strong-channel answer with no help at least a week after its first
graded answer — on top of bkt.is_mastered (≥ 98%, three strong unassisted)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from learning.mastery import HELD_UP_AFTER, held_up_nodes

T0 = datetime(2026, 11, 1, 12, tzinfo=timezone.utc)


def row(node="n1", days=0.0, **over):
    base = {
        "node_id": node, "created_at": (T0 + timedelta(days=days)).isoformat(),
        "event_type": "evidence", "channel": "free_response", "correct": True,
        "assisted": False, "max_rung": 0,
    }
    base.update(over)
    return base


def test_one_sitting_never_holds_up_however_many_right_answers():
    assert held_up_nodes([row(days=0), row(days=0.01), row(days=0.02)]) == set()


def test_a_strong_unhelped_right_answer_a_week_after_the_first_holds_up():
    week = HELD_UP_AFTER.days
    assert held_up_nodes([row(days=0, correct=False), row(days=week)]) == {"n1"}
    assert held_up_nodes([row(days=0), row(days=week - 0.01)]) == set()


def test_only_an_answer_that_shows_retention_counts():
    week = HELD_UP_AFTER.days + 1
    for late in (
        row(days=week, correct=False),
        row(days=week, assisted=True, max_rung=1),
        row(days=week, channel="mc"),  # a weak channel guesses too easily
        row(days=week, event_type="propagation"),
    ):
        assert held_up_nodes([row(days=0), late]) == set(), late


def test_nodes_are_judged_apart_and_unreadable_rows_are_skipped():
    rows = [row("a", 0), row("b", 3), row("a", 8), row("b", 9), row("c", 9, created_at=None)]
    assert held_up_nodes(rows) == {"a"}
