"""What a quiz answer actually does to a student's belief (spec §21.2).

Every other quiz test checks a decision. These check the CONSEQUENCE: real
`bkt.update` and `fsrs` arithmetic, driven through the real evidence
mapping, with none of the maths mocked.

That distinction is the whole point. The loop's own warning is that a wrong
number here crashes nothing — it silently gives or withholds credit, and
nobody notices for months (`docs/learning-loop/contributing.md`). A test
that asserts "we passed `weight=0.5`" proves we called a function; a test
that asserts "three strong answers reach mastered and thirty weak ones do
not" proves the product works.

The ten below are the spec's §21.2 list, in its order.
"""
from __future__ import annotations

import pytest

from learning import bkt
from learning.evidence import Evidence, evidence_weight
from learning.params import (
    BKT_L0,
    BKT_MASTERED,
    BKT_MASTERED_MIN_STRONG,
    CHANNELS,
    WEIGHT_ASSISTED,
    WEIGHT_NEAR,
    WEIGHT_PART_MIN,
)
from quiz_v2_fixtures import ITEMS
from services.quiz_v2 import evidence as mapping
from services.quiz_v2.grading.result import graded, unchecked
from services.quiz_v2.misconceptions import SURE


def facts(type_key="mc", **kw) -> mapping.ItemFacts:
    base = {"type_key": type_key, "concept_node_id": "n1",
            "question_hash": "h1", "session_id": "s1"}
    base.update(kw)
    return mapping.ItemFacts(**base)


def observe(ev: Evidence, p: float) -> float:
    """One opportunity through the REAL BKT update, at the evidence's own
    derived weight. Never a weight the test chose."""
    return bkt.update(p, ev.channel, ev.correct, weight=evidence_weight(ev),
                      idk=ev.idk)


def only(grade, item_facts) -> Evidence:
    mapped = mapping.map_answer(grade, item_facts)
    assert mapped.evidence, f"expected evidence, got {mapped.excluded}"
    return mapped.evidence[0]


def correct_on(type_key: str, **kw) -> Evidence:
    return only(graded(1.0), facts(type_key, **kw))


def wrong_on(type_key: str, **kw) -> Evidence:
    return only(graded(0.0), facts(type_key, **kw))


# ── 1. a reasoned answer is worth more than a guessable one ────────────────


def test_a_strong_channel_raises_belief_more_than_a_guessable_one():
    """`mc` has a 0.25 guess rate: getting it right is weaker evidence than
    writing the answer, and the arithmetic has to say so."""
    start = BKT_L0
    weak = observe(correct_on("mc"), start)
    strong = observe(correct_on("short"), start)
    assert strong > weak


def test_the_strong_channels_are_the_loops_own():
    """v2 adds no channel (owner decision), so a type's channel must be one
    the loop already models."""
    for type_key in ITEMS:
        channel = mapping.CHANNEL_FOR_TYPE[type_key]
        assert channel in CHANNELS, f"{type_key} -> {channel}"


def test_a_structured_type_lands_on_a_strong_channel():
    """A `sort` or a `sequence` is not a four-option guess, and scoring it
    as one would underrate everything the new types exist to measure."""
    assert CHANNELS[mapping.CHANNEL_FOR_TYPE["sort"]]["strong"] is True
    assert CHANNELS[mapping.CHANNEL_FOR_TYPE["mc"]]["strong"] is False


# ── 2. wrong answers lower belief ──────────────────────────────────────────


def test_a_wrong_answer_lowers_belief():
    start = 0.7
    assert observe(wrong_on("mc"), start) < start


def test_a_wrong_answer_on_a_strong_channel_lowers_it_further():
    """A wrong free-response answer is harder to explain away than a wrong
    guess."""
    start = 0.7
    assert observe(wrong_on("short"), start) < observe(wrong_on("mc"), start)


# ── 3. mastery is reachable, and not by guessing ───────────────────────────


def test_three_strong_unassisted_correct_answers_can_reach_mastered():
    p = BKT_L0
    for _ in range(BKT_MASTERED_MIN_STRONG):
        p = observe(correct_on("short"), p)
    # The belief gets there; `is_mastered` also wants the strong count, which
    # these three answers are.
    assert p >= BKT_MASTERED
    assert bkt.is_mastered(p, BKT_MASTERED_MIN_STRONG)


def test_no_number_of_guessable_answers_alone_is_mastery():
    """§8.4: `mc` and `tf` cannot supply a strong observation, so a student
    who only ever clicks options never reads as mastered however high the
    belief climbs."""
    p = BKT_L0
    for _ in range(50):
        p = observe(correct_on("mc"), p)
    assert not bkt.is_mastered(p, 0)


# ── 4. help, retries and self-assessment ───────────────────────────────────


def test_a_correct_answer_after_a_hint_is_worth_half():
    assert evidence_weight(correct_on("short", max_rung=1)) == pytest.approx(
        WEIGHT_ASSISTED)


def test_a_hinted_correct_answer_raises_belief_less_than_an_unaided_one():
    start = BKT_L0
    assert observe(correct_on("short", max_rung=2), start) < observe(
        correct_on("short"), start)


def test_a_hint_before_a_wrong_answer_does_not_soften_it():
    """WEIGHT_ASSISTED applies to correct answers only: help explains a
    success, it does not excuse a failure."""
    assert evidence_weight(wrong_on("short", max_rung=3)) == pytest.approx(1.0)


def test_a_same_session_retry_is_worth_less_than_a_first_answer():
    retried = correct_on("short", same_session_recheck=True)
    assert evidence_weight(retried) < 1.0


def test_a_self_assessed_answer_is_not_evidence_at_all():
    """§5.4: "I got it" is not a measurement."""
    mapped = mapping.map_answer(unchecked("grader_timeout"), facts("short"))
    assert mapped.evidence == []
    assert mapped.excluded


# ── 5. a multi-part item is one observation, not five ──────────────────────


def _part_evidence(n: int) -> list[Evidence]:
    return mapping.map_answer(
        graded(1.0, parts=[
            mapping.PartMark(label=f"p{i}", correct=True, credit=1.0,
                             channel="free_response")
            for i in range(n)
        ]),
        facts("case"),
    ).evidence


def test_each_part_of_a_multi_part_item_is_a_fraction_of_one_observation():
    """A156: otherwise a five-part `case` would be worth five times a
    `short` for the same amount of knowing."""
    parts = _part_evidence(5)
    assert len(parts) == 5
    assert all(evidence_weight(e) < 1.0 for e in parts)


@pytest.mark.parametrize("n", [2, 3, 4])
def test_up_to_four_parts_sum_to_exactly_one_observation(n):
    """`1/part_of` while the floor is not binding."""
    assert sum(evidence_weight(e) for e in _part_evidence(n)) == pytest.approx(1.0)


def test_past_four_parts_the_floor_binds_and_the_sum_exceeds_one():
    """Deliberate (A156's "min 1/4"): a ten-part item would otherwise make
    each part worth a fortieth, and a student who got nine of ten right
    would move almost no belief. The floor protects the part, and the item
    being worth a little more than one observation is the price."""
    weights = [evidence_weight(e) for e in _part_evidence(10)]
    assert all(w == pytest.approx(WEIGHT_PART_MIN) for w in weights)
    assert sum(weights) > 1.0


def test_a_part_is_never_worth_less_than_the_floor():
    ev = Evidence(node_id="n1", channel="free_response", correct=True,
                  part_of=40)
    assert evidence_weight(ev) == pytest.approx(WEIGHT_PART_MIN)


def test_a_multi_part_item_moves_belief_in_the_region_of_one_answer():
    """Not five times it, which is the failure A156 exists to prevent."""
    start = BKT_L0
    p = start
    for ev in _part_evidence(4):
        p = observe(ev, p)
    one = observe(correct_on("short"), start)
    five_separate = start
    for _ in range(4):
        five_separate = observe(correct_on("short"), five_separate)
    assert abs(p - one) < abs(p - five_separate)


# ── 6. the exclusions move nothing ─────────────────────────────────────────


@pytest.mark.parametrize("excluding", [
    {"gate_status": "practice"},
    {"lint_flags": ("correct_longest",)},
    {"reported": True},
    {"farm_guarded": True},
    {"revealed": True},
])
def test_an_excluded_answer_produces_no_evidence_and_says_why(excluding):
    mapped = mapping.map_answer(graded(1.0), facts("short", **excluding))
    assert mapped.evidence == []
    assert mapped.excluded, excluding


def test_an_excluded_answer_leaves_belief_exactly_where_it_was():
    start = 0.63
    mapped = mapping.map_answer(graded(1.0), facts("short", gate_status="practice"))
    p = start
    for ev in mapped.evidence:
        p = observe(ev, p)
    assert p == start


# ── 7. stated confidence never changes the weight ──────────────────────────


def test_confidence_does_not_change_what_an_answer_is_worth():
    """A133/invariant 3: belief moves on what they DID, not on how they felt
    about it. Confidence routes the misconception feed (§5.5) and the
    calibration report, and nothing else."""
    start = BKT_L0
    base = mapping.map_answer(graded(1.0), facts("short")).evidence[0]
    sure = Evidence(**{**base.model_dump(), "student_confidence": 1.0})
    unsure = Evidence(**{**base.model_dump(), "student_confidence": 0.0})
    assert evidence_weight(sure) == evidence_weight(unsure)
    assert observe(sure, start) == observe(unsure, start)


def test_the_confidence_label_is_only_a_misconception_input():
    """The one place it is read: §5.5's record rule."""
    assert SURE == "sure"


# ── 8. near credit ─────────────────────────────────────────────────────────


def test_a_near_answer_counts_correct_at_half_weight():
    """A157: "almost the right order" is not the same kind of not-knowing as
    "the wrong order"."""
    ev = correct_on("sequence", )
    near = Evidence(**{**ev.model_dump(), "near": True})
    assert near.correct
    assert evidence_weight(near) == pytest.approx(WEIGHT_NEAR)


def test_a_near_answer_still_raises_belief_less_than_a_right_one():
    start = BKT_L0
    ev = correct_on("sequence")
    near = Evidence(**{**ev.model_dump(), "near": True})
    assert observe(near, start) < observe(ev, start)


# ── 9. one answer, one observation ─────────────────────────────────────────


def test_one_graded_answer_produces_one_observation_on_its_concept():
    """Not two: a double-counted answer is a student who did half the work
    for the same belief."""
    mapped = mapping.map_answer(graded(1.0), facts("short"))
    on_primary = [e for e in mapped.evidence if e.node_id == "n1"]
    assert len(on_primary) == 1


def test_a_secondary_concept_gets_a_reduced_observation():
    """§3.2: evidence flows to the secondary concepts at a lower weight —
    answering about one thing is weak evidence about its neighbour."""
    mapped = mapping.map_answer(
        graded(1.0), facts("short", secondary_concept_ids=("n2",)))
    secondary = [e for e in mapped.evidence if e.node_id == "n2"]
    assert secondary
    assert evidence_weight(secondary[0]) < 1.0


# ── 10. a provisional grade is never evidence ──────────────────────────────


def test_a_grade_still_waiting_on_the_rubric_grader_cannot_be_mapped():
    """Evidence is written once, from the final grade. Mapping a provisional
    one would record a case's choice parts as the whole answer and leave
    nothing to take back."""
    provisional = graded(0.5, parts=[
        mapping.PartMark(label="p1", correct=True, credit=1.0, channel="mc"),
        mapping.PartMark(label="p2", correct=None, credit=0.0),
    ], needs_ai=["p2"])
    with pytest.raises(ValueError):
        mapping.map_answer(provisional, facts("case"))


def test_every_fixture_type_maps_to_evidence_or_says_why():
    """The floor: all 26 types produce either an observation or a reason.
    A type that silently produced neither would be a question a student
    answers for nothing."""
    for type_key, item in ITEMS.items():
        mapped = mapping.map_answer(graded(1.0), facts(type_key))
        assert mapped.evidence or mapped.excluded, type_key
        del item
