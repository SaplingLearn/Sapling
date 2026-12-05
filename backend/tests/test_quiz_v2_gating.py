"""Running the item gates over a written batch (step 16; §6.5 step 3, A145).

`checking.py` acts on a `gate_status`. This is what produces one — and
without it every candidate carried `Candidate`'s default, `verified`, so
the gates were a parameter nobody set and every item was served as
evidence-eligible having passed no check at all.

The rule these tests exist to hold is the asymmetry: a check that did not
answer must not block a student's quiz, and must not let an unchecked item
count towards mastery. Open on serving, closed on evidence.
"""
from __future__ import annotations

import asyncio

import pytest

from learning import quiz_gates
from quiz_v2_fixtures import ITEMS
from services.quiz_v2 import gating
from services.quiz_v2.checking import Candidate


def candidate(slot=0, type_key="mc", concept="n1", **kw) -> Candidate:
    fixture = ITEMS[type_key]
    base = {"slot": slot, "type_key": type_key, "payload": fixture["payload"],
            "key": fixture["key"], "concept_node_id": concept}
    base.update(kw)
    return Candidate(**base)


def run(candidates, *, named="n1", solved="A"):
    async def check_alignment(_c, _names):
        return named

    async def solve_blind(_c):
        return solved

    return asyncio.run(gating.gate_batch(
        candidates, check_alignment=check_alignment, solve_blind=solve_blind,
        concept_names={"n1": "Meiosis"}))


# ── the four verdicts ───────────────────────────────────────────────────────


def test_aligned_and_agreed_is_verified():
    assert run([candidate()])[0].gate_status == gating.VERIFIED


def test_a_question_about_another_concept_is_dropped():
    """Evidence lands on the attempt's concept, so an item that tests a
    different one would move the wrong belief."""
    assert run([candidate()], named="n_other")[0].gate_status == gating.DROPPED


def test_a_disputed_key_is_dropped():
    """An independent model reading what the student reads could not reach
    the stored answer: the item is unanswerable, not hard."""
    assert run([candidate()], solved="B")[0].gate_status == gating.DROPPED


def test_an_unanswered_concept_check_is_practice_not_dropped():
    """Unverified is not misaligned. Treating a provider timeout as "this
    question is about the wrong thing" would throw away good items whenever
    the checker was slow."""
    assert run([candidate()], named=None)[0].gate_status == gating.PRACTICE


def test_an_unanswered_solve_is_practice_not_verified():
    """The other half of the asymmetry: an unchecked item is served, and is
    never evidence."""
    assert run([candidate()], solved=None)[0].gate_status == gating.PRACTICE


# ── failures never block a quiz ────────────────────────────────────────────


def test_a_checker_that_raises_leaves_the_item_servable():
    async def explode(*_a, **_k):
        raise RuntimeError("the checker went away")

    async def solve(_c):
        return "A"

    out = asyncio.run(gating.gate_batch(
        [candidate()], check_alignment=explode, solve_blind=solve,
        concept_names={"n1": "Meiosis"}))
    assert out[0].gate_status == gating.PRACTICE


def test_a_checker_that_raises_never_produces_a_verified_item():
    """The one thing that must not happen: an unchecked item counting
    towards mastery."""
    async def explode(*_a, **_k):
        raise RuntimeError("down")

    out = asyncio.run(gating.gate_batch(
        [candidate()], check_alignment=explode, solve_blind=explode,
        concept_names={"n1": "Meiosis"}))
    assert out[0].gate_status != gating.VERIFIED


def test_unavailable_is_practice():
    assert gating.UNAVAILABLE.status == gating.PRACTICE
    assert not gating.UNAVAILABLE.evidence_eligible
    assert gating.UNAVAILABLE.servable


# ── a dropped item is marked, not removed ──────────────────────────────────


def test_a_dropped_item_comes_back_carrying_its_verdict():
    """`checking.py` is the one place an item is thrown away. Two modules
    dropping items is two places to look when a session comes up short."""
    out = run([candidate()], named="n_other")
    assert len(out) == 1
    assert out[0].gate_status == gating.DROPPED


def test_every_candidate_comes_back_in_its_own_order():
    out = run([candidate(0), candidate(1), candidate(2)])
    assert [c.slot for c in out] == [0, 1, 2]


# ── what the blind solve is compared against ───────────────────────────────


def test_a_choice_items_answer_is_compared_as_a_letter():
    """Which is what the solve is asked for and what `item_keys.compare`
    uses."""
    assert gating._expected_answer(candidate()) == "A"


def test_a_true_false_items_answer_is_compared_as_a_word():
    assert gating._expected_answer(candidate(type_key="tf")) in ("True", "False")


def test_a_type_whose_key_the_solve_cannot_express_is_unverified():
    """Never silently agreed: it serves and is not evidence."""
    assert gating._expected_answer(candidate(type_key="sort")) is None
    assert run([candidate(type_key="sort")])[0].gate_status == gating.PRACTICE


def test_a_key_naming_an_option_that_does_not_exist_expresses_nothing():
    broken = candidate(key={"correct": [99]})
    assert gating._expected_answer(broken) is None


# ── `grounded` changes what "unsolved" means (A124) ────────────────────────


def test_an_unsolved_grounded_item_is_dropped():
    """With passages, "cannot settle one answer" is about the QUESTION."""
    grounded = candidate(payload={**ITEMS["mc"]["payload"],
                                  "source": {"kind": "material",
                                             "chunk_ids": ["c1"]}})
    out = run([grounded], solved=quiz_gates.KEY_UNSOLVED)
    assert out[0].gate_status == gating.DROPPED


def test_an_unsolved_ungrounded_item_is_only_practice():
    """Without passages it says nothing about the question."""
    out = run([candidate()], solved=quiz_gates.KEY_UNSOLVED)
    assert out[0].gate_status == gating.PRACTICE


# ── a blank answer is not a disagreement ───────────────────────────────────


@pytest.mark.parametrize("blank", ["", "   ", chr(10)])
def test_an_empty_solve_is_unsolved_not_disputed(blank):
    """A solver that said NOTHING has not contradicted the key.

    `_key_of` compared the solve to the expected answer whenever it was
    not the literal KEY_UNSOLVED sentinel, so an empty string fell through
    to `solved != expected` and came back DISPUTED — which drops the item.
    A solver that declined, was truncated, or simply had nothing to say
    was silently deleting good questions.

    A124 holds a disputed key because two answers CONFLICT. One answer and
    a blank do not conflict.
    """
    assert gating._key_of(blank, candidate()) == quiz_gates.KEY_UNSOLVED


def test_a_blank_solve_still_serves_an_ungrounded_item():
    """The whole point: unsolved + ungrounded is practice, not dropped."""
    out = run([candidate()], solved="")
    assert out[0].gate_status == gating.PRACTICE


def test_a_real_disagreement_is_still_disputed():
    """The fix must not turn a genuine conflict into a shrug."""
    mc = candidate()
    assert gating._expected_answer(mc) == "A"
    assert gating._key_of("B", mc) == quiz_gates.KEY_DISPUTED


# ── the decision is the loop's ─────────────────────────────────────────────


@pytest.mark.parametrize("alignment,key,grounded,expected", [
    (quiz_gates.ALIGNED, quiz_gates.KEY_AGREED, False, gating.VERIFIED),
    (quiz_gates.MISALIGNED, quiz_gates.KEY_AGREED, False, gating.DROPPED),
    (quiz_gates.ALIGNED, quiz_gates.KEY_DISPUTED, False, gating.DROPPED),
    (quiz_gates.ALIGNMENT_UNVERIFIED, quiz_gates.KEY_AGREED, False, gating.PRACTICE),
])
def test_the_verdict_is_exactly_the_loops(alignment, key, grounded, expected):
    """Nothing here re-decides what `learning/quiz_gates.py` decides."""
    assert gating.decide(alignment, key, grounded=grounded).status == expected


# ── what §13 records ───────────────────────────────────────────────────────


def test_the_gate_counts_are_enums_and_numbers():
    out = run([candidate(0), candidate(1)])
    tally = gating.counts(out)
    assert tally[gating.VERIFIED] == 2
    assert all(isinstance(v, int) for v in tally.values())


def test_the_counts_name_all_three_verdicts_even_at_zero():
    """A rising `dropped` count is the signal; a key that only appears when
    it is non-zero is a signal nobody can chart."""
    assert set(gating.counts([])) == {gating.VERIFIED, gating.PRACTICE,
                                      gating.DROPPED}


def test_gating_is_bounded():
    """Two model calls per item; an ungated burst is the same rate-limit
    problem the writer has."""
    assert gating.MAX_CONCURRENT <= 8
