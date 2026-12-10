"""Swapping the next item after a graded answer (step 17b; §19.3.1).

The thing most worth pinning is what a swap must NOT do. A quiz that
re-ordered, re-graded or re-scoped questions the student had already
answered would be changing their quiz underneath them, and they would be
right to distrust the result.

The second is that the controller stays the loop's. A quiz-local rule for
"too hard" would drift from the Tutor's and make the two surfaces disagree
about the same student.
"""
from __future__ import annotations

import pytest

from learning.params import PRACTICE_TARGET_HI, PRACTICE_TARGET_LO
from learning.policy import BandAction, BandVerdict
from services.quiz_v2 import adaptivity
from services.quiz_v2.adaptivity import (
    DIFFICULTIES,
    EASIER,
    HARDER,
    PREREQ,
    STOPPED,
    Slot,
    apply,
    counts,
    decide,
    next_slot_on,
    warmup_prompt,
)


def verdict(action: BandAction) -> BandVerdict:
    return BandVerdict(action=action, rate=0.5, n=4, full_windows=1,
                       stable=True, wheelspin=False, htc_k=None)


def slot(position=3, difficulty="medium", concept="n1", **kw) -> Slot:
    base = {"position": position, "concept_node_id": concept,
            "type_key": "mc", "difficulty": difficulty}
    base.update(kw)
    return Slot(**base)


def plan() -> list[Slot]:
    return [
        slot(0, concept="n1"), slot(1, concept="n2"),
        slot(2, concept="n1"), slot(3, concept="n2"),
        slot(4, concept="n1"),
    ]


# ── the band is the loop's ──────────────────────────────────────────────────


def test_the_target_band_is_the_loops_numbers():
    """A quiz-local definition of "too hard" would drift from the Tutor's."""
    assert adaptivity.PRACTICE_TARGET_LO is PRACTICE_TARGET_LO
    assert adaptivity.PRACTICE_TARGET_HI is PRACTICE_TARGET_HI
    assert 0 < PRACTICE_TARGET_LO < PRACTICE_TARGET_HI < 1


def test_the_difficulties_are_the_planners_three():
    assert DIFFICULTIES == ("easy", "medium", "hard")


# ── only the future changes ─────────────────────────────────────────────────


def test_only_an_item_the_student_has_not_reached_is_swapped():
    """A student cannot un-see a question they have already met."""
    found = next_slot_on(plan(), "n1", after=2)
    assert found is not None and found.position == 4


def test_an_already_answered_slot_is_never_returned():
    assert next_slot_on(plan(), "n1", after=4) is None


def test_the_next_slot_is_on_the_same_concept():
    found = next_slot_on(plan(), "n2", after=0)
    assert found is not None and found.concept_node_id == "n2"


def test_applying_a_swap_keeps_the_length_and_the_order():
    original = plan()
    changed = apply(original, decide(verdict(BandAction.HARDER), original[2]))
    assert len(changed) == len(original)
    assert [s.position for s in changed] == [s.position for s in original]


def test_applying_a_swap_touches_exactly_one_slot():
    original = plan()
    changed = apply(original, decide(verdict(BandAction.HARDER), original[2]))
    differing = [a for a, b in zip(original, changed, strict=True) if a != b]
    assert len(differing) == 1


def test_no_swap_leaves_the_plan_identical():
    original = plan()
    assert apply(original, decide(verdict(BandAction.HOLD), original[2])) is original


# ── harder and easier ───────────────────────────────────────────────────────


def test_succeeding_moves_the_next_item_up():
    swap = decide(verdict(BandAction.HARDER), slot(difficulty="medium"))
    assert swap.slot is not None and swap.slot.difficulty == "hard"
    assert swap.reason == HARDER


def test_struggling_moves_the_next_item_down():
    swap = decide(verdict(BandAction.EASIER_CHECK_PREREQS), slot(difficulty="medium"))
    assert swap.slot is not None and swap.slot.difficulty == "easy"
    assert swap.reason == EASIER


def test_holding_changes_nothing():
    assert not decide(verdict(BandAction.HOLD), slot()).changed


def test_the_ladder_is_clamped_at_the_top():
    assert not decide(verdict(BandAction.HARDER), slot(difficulty="hard")).changed


def test_the_ladder_is_clamped_at_the_bottom():
    """A student struggling on `easy` needs the prerequisite, not `hard`."""
    assert not decide(verdict(BandAction.EASIER_CHECK_PREREQS),
                      slot(difficulty="easy")).changed


def test_an_unchanged_difficulty_is_not_marked_as_adapted():
    """Otherwise an item that did not change carries an `adapted` mark and
    the §13 counts overstate how adaptive the quiz was."""
    swap = decide(verdict(BandAction.HARDER), slot(difficulty="hard"))
    assert swap.slot is None


def test_a_swap_never_changes_the_concept():
    """The band controller says how hard, not what about."""
    swap = decide(verdict(BandAction.HARDER), slot(concept="n1"))
    assert swap.slot is not None and swap.slot.concept_node_id == "n1"


def test_a_swap_keeps_the_type_the_planner_chose():
    swap = decide(verdict(BandAction.EASIER_CHECK_PREREQS), slot(difficulty="hard"))
    assert swap.slot is not None and swap.slot.type_key == "mc"


# ── no spare, no swap ───────────────────────────────────────────────────────


def test_a_difficulty_with_no_spare_leaves_the_plan_alone():
    """A quiz that stalls because the ideal item does not exist is worse
    than a quiz with one item of the wrong difficulty."""
    swap = decide(verdict(BandAction.HARDER), slot(difficulty="medium"),
                  available=frozenset({"easy", "medium"}))
    assert not swap.changed


def test_a_difficulty_with_a_spare_is_swapped():
    swap = decide(verdict(BandAction.HARDER), slot(difficulty="medium"),
                  available=frozenset({"medium", "hard"}))
    assert swap.slot is not None and swap.slot.difficulty == "hard"


def test_an_unknown_spare_set_does_not_silently_disable_adaptivity():
    """A caller that has not been threaded through should fail visibly, not
    quietly stop adapting."""
    swap = decide(verdict(BandAction.HARDER), slot(difficulty="medium"),
                  available=None)
    assert swap.changed


# ── prerequisite repair (§19.3.3) ───────────────────────────────────────────


def test_wheelspin_redirects_to_the_weak_prerequisite():
    """Another miss on the apex teaches nothing."""
    swap = decide(verdict(BandAction.WHEELSPIN), slot(concept="apex"),
                  weak_prerequisite=("n_mitosis", "Mitosis"))
    assert swap.reason == PREREQ
    assert swap.slot is not None
    assert swap.slot.concept_node_id == "n_mitosis"
    assert swap.slot.is_prereq_warmup


def test_a_warm_up_starts_easy():
    swap = decide(verdict(BandAction.WHEELSPIN), slot(difficulty="hard"),
                  weak_prerequisite=("n_mitosis", "Mitosis"))
    assert swap.slot is not None and swap.slot.difficulty == "easy"


def test_wheelspin_with_no_weak_prerequisite_changes_nothing():
    """There is nowhere better to send them."""
    assert not decide(verdict(BandAction.WHEELSPIN), slot()).changed


def test_struggling_prefers_the_prerequisite_over_an_easier_item():
    swap = decide(verdict(BandAction.EASIER_CHECK_PREREQS), slot(difficulty="hard"),
                  weak_prerequisite=("n_mitosis", "Mitosis"))
    assert swap.reason == PREREQ


def test_the_student_is_told_the_concept_changed():
    """A question that silently changed concept reads as the quiz losing
    track of what it was asking about."""
    assert warmup_prompt("Mitosis") == "Warm-up: Mitosis"


# ── stop ────────────────────────────────────────────────────────────────────


def test_a_finished_concept_is_marked_but_the_session_keeps_its_length():
    swap = decide(verdict(BandAction.STOP_PRACTICE), slot())
    assert swap.slot is not None and swap.slot.adapted == STOPPED
    assert swap.slot.position == 3


# ── what §13 records ────────────────────────────────────────────────────────


def test_the_adapted_counts_are_enums_and_numbers():
    adapted = [
        slot(0, adapted=HARDER), slot(1, adapted=HARDER),
        slot(2, adapted=PREREQ), slot(3),
    ]
    assert counts(adapted) == {HARDER: 2, PREREQ: 1}


def test_a_quiz_that_did_not_adapt_counts_nothing():
    assert counts(plan()) == {}


@pytest.mark.parametrize("action", list(BandAction))
def test_every_band_action_is_handled(action):
    """A new action in the loop must not fall through to "do nothing"
    unnoticed — this fails if one is added without a decision here."""
    swap = decide(verdict(action), slot(difficulty="medium"),
                  weak_prerequisite=("n_p", "Prereq"))
    expected_no_change = {BandAction.HOLD}
    assert swap.changed is (action not in expected_no_change)
