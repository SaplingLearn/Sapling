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


def run(candidates, *, named="n1", solved="A", **kw):
    async def check_alignment(_c, _names):
        return named

    async def solve_blind(_c):
        return solved

    return asyncio.run(gating.gate_batch(
        candidates, check_alignment=check_alignment, solve_blind=solve_blind,
        concept_names={"n1": "Meiosis"}, **kw))


# ── the four verdicts ───────────────────────────────────────────────────────


def test_aligned_and_agreed_is_verified():
    assert run([candidate()])[0].gate_status == gating.VERIFIED


def test_a_question_about_another_concept_is_dropped():
    """Evidence lands on the attempt's concept, so an item that tests a
    different one would move the wrong belief."""
    assert run([candidate()], named="n_other")[0].gate_status == gating.DROPPED


def test_a_design_question_the_checker_calls_no_concept_is_practice():
    """`design` asks which variable is changed in an experiment ABOUT the
    concept, and the checker is told not to name a concept that is only the
    setting. It answered NONE for a sound item three real runs out of
    three, which dropped it; a session of that type could not be built.
    Not evidence for the concept, but a question: practice."""
    asked = candidate(type_key="design")
    assert run([asked], named=gating.NO_CONCEPT)[0].gate_status == gating.PRACTICE


def test_a_design_question_about_another_listed_concept_is_still_dropped():
    assert run([candidate(type_key="design")], named="n_other")[0].gate_status \
        == gating.DROPPED


def test_no_concept_still_drops_every_other_type():
    for type_key in sorted(set(ITEMS) - gating.METHOD_TYPES):
        asked = candidate(type_key=type_key)
        assert run([asked], named=gating.NO_CONCEPT)[0].gate_status == gating.DROPPED, type_key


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


def test_a_true_false_item_is_asked_as_a_choice_and_compared_as_a_letter():
    """A sentence that begins "False, because" is not the string "False".
    Asked as A True / B False, its answer is read like any other choice."""
    item = candidate(type_key="tf")
    assert gating.solve_options(item) == ["True", "False"]
    want = "A" if ITEMS["tf"]["key"]["value"] else "B"
    assert gating._expected_answer(item) == want
    assert run([item], solved=f"{want}) because of the centromere")[0].gate_status == gating.VERIFIED
    other = "B" if want == "A" else "A"
    assert run([item], solved=other)[0].gate_status == gating.DROPPED


def test_a_type_whose_key_the_solve_cannot_express_is_unverified():
    """Never silently agreed: it serves and is not evidence."""
    assert gating._expected_answer(candidate(type_key="sort")) is None
    assert run([candidate(type_key="sort")])[0].gate_status == gating.PRACTICE


def test_a_key_naming_an_option_that_does_not_exist_expresses_nothing():
    broken = candidate(key={"correct": [99]})
    assert gating._expected_answer(broken) is None


# ── `grounded` changes what "unsolved" means (A124) ────────────────────────


GROUNDED = {**ITEMS["mc"]["payload"],
            "source": {"kind": "material", "chunk_ids": ["c1"]}}


def test_an_unsolved_item_is_dropped_when_the_solve_read_its_passages():
    """With passages, "cannot settle one answer" is about the QUESTION."""
    out = run([candidate(payload=GROUNDED)], solved=quiz_gates.KEY_UNSOLVED,
              solve_reads_passages=True)
    assert out[0].gate_status == gating.DROPPED


def test_an_unsolved_material_item_is_practice_when_the_solve_read_only_the_question():
    """The quiz's solve is not handed the passages, so "unsolved" says
    nothing about them. Found with the real checker: every material item
    it passed on was dropped, fifteen of twenty-five in one run."""
    out = run([candidate(payload=GROUNDED)], solved=quiz_gates.KEY_UNSOLVED)
    assert out[0].gate_status == gating.PRACTICE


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


# ── what the checks read, and which items the solve is asked about ─────────
#
# Found by gating the real writer's questions with the real checker.


def test_the_checks_read_the_whole_question_not_just_its_instruction():
    """A true/false item's prompt is "Decide whether this statement is true
    or false"; the question is the statement."""
    read = gating.reads(ITEMS["tf"]["payload"])
    assert ITEMS["tf"]["payload"]["statement"] in read


@pytest.mark.parametrize("type_key", sorted(ITEMS))
def test_every_string_a_student_is_shown_reaches_the_checks(type_key):
    payload = ITEMS[type_key]["payload"]
    read = gating.reads(payload)
    assert str(payload.get("prompt") or "") in read
    for name in ("options", "items", "lines", "sentences", "left", "right",
                 "blocks", "markers", "buckets", "rows", "columns"):
        for entry in payload.get(name) or []:
            if isinstance(entry, str):
                assert entry in read, f"{type_key}.{name} is not read"


@pytest.mark.parametrize("type_key", sorted(ITEMS))
def test_the_checks_never_read_the_answer_or_the_concept_tag(type_key):
    payload = {**ITEMS[type_key]["payload"],
               "explanation": "THE-EXPLANATION", "concept": {"name": "THE-CONCEPT"},
               "source": {"doc_title": "THE-SOURCE"}}
    read = gating.reads(payload)
    assert "THE-EXPLANATION" not in read
    assert "THE-CONCEPT" not in read
    assert "THE-SOURCE" not in read


def test_a_fill_item_is_read_as_its_sentence_with_gaps():
    read = gating.reads(ITEMS["fill"]["payload"])
    assert "_____" in read
    assert "blank" not in read


def test_what_is_read_is_bounded():
    assert len(gating.reads({"prompt": "x" * 50_000})) == gating.MAX_READ_CHARS


def test_the_options_can_be_left_out_of_the_text_when_they_go_by_letter():
    payload = ITEMS["mc"]["payload"]
    assert payload["options"][0] not in gating.reads(payload, skip=("options",))


@pytest.mark.parametrize("type_key,asked", [
    ("mc", True), ("tf", True), ("predict", True), ("calc", True),
    ("sort", False), ("explain", False), ("sequence", False), ("why", False),
    ("fill", False), ("steps", False),
])
def test_the_solve_is_asked_only_what_its_answer_can_be_compared_with(type_key, asked):
    """It was asked about every item with only the prompt to go on, said
    "unsolved", and unsolved was read as grounds to drop."""
    assert gating.can_solve(candidate(type_key=type_key)) is asked


def test_an_item_already_solved_by_its_own_stage_is_not_solved_again():
    assert not gating.can_solve(candidate(key_verified=True))


def test_a_bare_index_key_is_a_letter_too():
    item = candidate(type_key="predict")
    assert gating._expected_answer(item) == chr(ord("A") + ITEMS["predict"]["key"]["correct"])


@pytest.mark.parametrize("solved,verdict", [
    ("1.6", gating.VERIFIED), ("1.60", gating.VERIFIED), ("1.601", gating.VERIFIED),
    ("3.2", gating.DROPPED),
    ("about one and a half", gating.PRACTICE),
])
def test_a_calculation_is_compared_as_a_number_within_tolerance(solved, verdict):
    assert run([candidate(type_key="calc")], solved=solved)[0].gate_status == verdict


@pytest.mark.parametrize("solved", ["A", "a", "(A)", "A.", "Option A", "A) the first one"])
def test_a_letter_is_read_however_the_solve_wrote_it(solved):
    """Exact string equality held "A." to be a different answer from "A",
    and a disputed key drops the item."""
    assert run([candidate()], solved=solved)[0].gate_status == gating.VERIFIED


def test_an_answer_that_names_no_option_disputes_nothing():
    assert run([candidate()], solved="Both of them")[0].gate_status == gating.PRACTICE
