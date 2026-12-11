"""§9.3's spares: the retry round's isomorphs, written with the main batch.

Before this existed, `_spares_for` fell back to "the session's own
unanswered items" — which in a finished session is the empty set. So the
retry round was always empty and every miss fell through to the review
queue, silently: nothing failed, the intro just always said "Nothing to
retry". These tests are mostly about that failure mode not coming back.
"""
from __future__ import annotations

import pytest

from services.quiz_v2 import checking


def _checked(slot: int, usefulness: float) -> checking.Checked:
    return checking.Checked(
        candidate=checking.Candidate(
            slot=slot,
            type_key="mc",
            payload={"prompt": f"Q{slot}", "options": ["a", "b"]},
            key={"correct": 0},
            concept_node_id="node_mitosis",
        ),
        servable=True,
        usefulness=usefulness,
    )


def test_the_surplus_becomes_the_spares():
    # The model has already been paid for these. Throwing them away and
    # then having nothing to serve in the retry round is the worst of both.
    results = [_checked(i, 0.9 - i * 0.01) for i in range(8)]
    served = checking.keep_best(results, 5)
    spares = checking.spares_from(results, 5)
    assert [r.candidate.slot for r in served] == [0, 1, 2, 3, 4]
    assert [r.candidate.slot for r in spares] == [5, 6, 7]


def test_the_spares_are_the_next_best_not_the_leftovers():
    # Ranked the same way `keep_best` ranks. Taking the tail of the list
    # would make the retry round systematically the worst questions in the
    # batch, which is the opposite of what §9.3 wants for a second attempt.
    results = [
        _checked(0, 0.2),   # worst, written first
        _checked(1, 0.9),
        _checked(2, 0.8),
        _checked(3, 0.7),
    ]
    assert [r.candidate.slot for r in checking.keep_best(results, 2)] == [1, 2]
    assert [r.candidate.slot for r in checking.spares_from(results, 2)] == [0, 3]


def test_the_spares_keep_the_session_order_among_themselves():
    # Two identical runs must store the same spares in the same order, or
    # a resumed session's retry round differs from the one it was promised.
    results = [_checked(i, 0.5) for i in range(6)]
    assert [r.candidate.slot for r in checking.spares_from(results, 2)] == [2, 3, 4, 5]


def test_never_more_spares_than_the_round_can_serve():
    # §9.3 serves at most five. More would be rows nobody ever reads.
    results = [_checked(i, 0.5) for i in range(40)]
    assert len(checking.spares_from(results, 3)) == checking.MAX_SPARES


def test_no_surplus_is_no_spares():
    # A batch that came up exactly short has nothing left over, and that
    # is a real answer — the retry intro says so rather than promising a
    # round that cannot be served.
    results = [_checked(i, 0.5) for i in range(3)]
    assert checking.spares_from(results, 3) == []
    assert checking.spares_from(results, 10) == []


def test_a_spare_is_never_in_the_main_round():
    # The one rule the flag exists for: the main render must not show a
    # question the session kept in reserve.
    results = [_checked(i, 0.5) for i in range(8)]
    served = {r.candidate.slot for r in checking.keep_best(results, 5)}
    spared = {r.candidate.slot for r in checking.spares_from(results, 5)}
    assert not (served & spared)


@pytest.mark.parametrize("wanted", [0, -1])
def test_a_degenerate_want_does_not_spare_everything(wanted):
    # `wanted` is never 0 in practice (§11 refuses under three), but a
    # negative slice in Python silently takes from the END, which would
    # make the whole batch spares and the quiz empty.
    results = [_checked(i, 0.5) for i in range(4)]
    assert len(checking.spares_from(results, wanted)) == 4
