"""One graded answer → the observations it is evidence of
(plan Phase 2 step 11d; spec §8.2, §21.1, §21.2).

Two halves. The first is the MAPPING: for every type, which channel, how
many observations, which flags, and — just as important — the cases that
record nothing at all. The second is the OUTCOMES (§21.2): the same mapping
driven through the real ``learning/bkt.py``, with no mock of the arithmetic,
to check that the beliefs it produces are the ones the spec promises.

The outcome half matters more than it looks. A wrong number here crashes
nothing: it silently gives a student credit they did not earn, or withholds
credit they did, and every screen still looks fine.
"""
from __future__ import annotations

import pytest

from learning import bkt
from learning.evidence import Evidence, evidence_weight
from learning.params import (
    BKT_L0,
    BKT_MASTERED_MIN_STRONG,
    NEAR_CREDIT_MIN,
    WEIGHT_PART_MIN,
)
from services.quiz_v2 import catalog, grading
from services.quiz_v2.evidence import (
    CHANNEL_FOR_TYPE,
    MULTI_PART_TYPES,
    NEAR_TYPES,
    ItemFacts,
    exclusions,
    map_answer,
)
from services.quiz_v2.grading.result import PartMark, graded
from tests.quiz_v2_fixtures import ITEMS

ALL_TYPES = sorted(catalog.TYPE_KEYS)


def facts(type_key: str, **kw) -> ItemFacts:
    base = {"concept_node_id": "n1", "question_hash": f"qh-{type_key}",
            "session_id": "s1"}
    base.update(kw)
    return ItemFacts(type_key=type_key, **base)


def graded_fixture(type_key: str, which: str = "right"):
    f = ITEMS[type_key]
    return grading.grade(type_key, f["payload"], f["key"], f[which])


def final_types() -> list[str]:
    """The types whose fixture grades without the rubber grader. The rest are
    exercised through hand-built grades below."""
    return [t for t in ALL_TYPES if graded_fixture(t).is_final]


# ── The channel table (spec §8.2) ───────────────────────────────────────────


def test_every_type_names_a_channel_and_it_is_one_the_loop_knows():
    from learning.params import CHANNELS

    assert set(CHANNEL_FOR_TYPE) == set(catalog.TYPE_KEYS)
    assert set(CHANNEL_FOR_TYPE.values()) <= set(CHANNELS)


def test_no_new_channel_was_invented():
    """Owner decision (spec §15.1): existing channels only. A new one would
    need a params constant, a journal CHECK change and a recalibration."""
    assert set(CHANNEL_FOR_TYPE.values()) == {
        "mc", "mc_reasoned", "free_response", "teachback_llm"
    }


def test_the_guessable_formats_are_on_the_weak_channel():
    """Spec §8.2 groups by how GUESSABLE the format is, not by how it feels:
    a true/false and a four-option pick are both one pick."""
    assert {t for t, c in CHANNEL_FOR_TYPE.items() if c == "mc"} == {
        "mc", "tf", "predict", "manip", "data",
    }


def test_the_structured_types_are_on_the_strong_reasoned_channel():
    """Spec §19.2: this is what lets a concept reach mastered from quiz
    practice at all — `mc` alone never can."""
    from learning.evidence import is_strong_channel

    for type_key in NEAR_TYPES:
        assert is_strong_channel(CHANNEL_FOR_TYPE[type_key]), type_key


def test_explaining_it_back_is_not_a_strong_channel():
    """An explanation can sound right without being right."""
    from learning.evidence import is_strong_channel

    assert not is_strong_channel(CHANNEL_FOR_TYPE["explain"])
    assert not is_strong_channel(CHANNEL_FOR_TYPE["dialogue"])


# ── One observation or several ──────────────────────────────────────────────


@pytest.mark.parametrize("type_key", sorted(set(ALL_TYPES) - MULTI_PART_TYPES))
def test_a_single_part_type_writes_exactly_one_observation(type_key):
    """A sort has one mark per chip and a label one per slot, but those are
    ONE answer in pieces — one decision about one category boundary — not
    several answers."""
    grade = graded_fixture(type_key)
    if not grade.is_final:
        pytest.skip("waits for the rubric grader")
    assert len(map_answer(grade, facts(type_key)).evidence) == 1


def test_a_case_writes_one_observation_per_part_at_a_fraction_of_the_weight():
    """§8.2 + A156: answering four sub-questions of a case is four separate
    things the student did or did not know, but together they are worth about
    one observation."""
    grade = graded(
        1.0,
        parts=[PartMark(f"part {i}", True, 1.0, expected="x", channel="mc_reasoned")
               for i in range(4)],
    )
    evidence = map_answer(grade, facts("case")).evidence
    assert len(evidence) == 4
    assert {e.part_of for e in evidence} == {4}
    assert [e.part_index for e in evidence] == [0, 1, 2, 3]
    assert all(e.weight == pytest.approx(0.25) for e in evidence)


def test_a_why_is_two_observations_on_two_channels():
    """Spec §8.2: a right answer with a wrong reason is `mc` correct and
    `mc_reasoned` wrong, so the learner model sees the recognition land and
    the reasoning not."""
    f = ITEMS["why"]
    grade = grading.grade("why", f["payload"], f["key"], {"answer": 0, "reason": 1})
    evidence = map_answer(grade, facts("why")).evidence
    assert [(e.channel, e.correct) for e in evidence] == [
        ("mc", True), ("mc_reasoned", False),
    ]
    assert {e.part_of for e in evidence} == {2}


def test_steps_writes_one_observation_per_step():
    f = ITEMS["steps"]
    grade = grading.grade("steps", f["payload"], f["key"], {"steps": ["3.2", "9.9"]})
    evidence = map_answer(grade, facts("steps")).evidence
    assert [(e.channel, e.correct) for e in evidence] == [
        ("free_response", True), ("free_response", False),
    ]


def test_a_multi_select_mc_lands_on_the_reasoned_channel():
    """Picking every right option and no wrong one is much harder to guess
    than picking one of four."""
    payload = {**ITEMS["mc"]["payload"], "multi": True}
    grade = grading.grade("mc", payload, {"correct": [0, 2]}, {"selected": [0, 2]})
    assert map_answer(grade, facts("mc")).evidence[0].channel == "mc_reasoned"


# ── near (A161) ─────────────────────────────────────────────────────────────


def test_a_nearly_right_order_is_a_correct_observation_at_half_weight():
    f = ITEMS["sequence"]
    grade = grading.grade("sequence", f["payload"], f["key"], {"order": [3, 1, 0, 2]})
    assert NEAR_CREDIT_MIN <= grade.credit < 1.0
    observation = map_answer(grade, facts("sequence")).evidence[0]
    assert observation.correct is True
    assert observation.near is True
    assert observation.weight == pytest.approx(0.5)


def test_below_the_threshold_a_structured_answer_is_simply_wrong():
    f = ITEMS["sort"]
    grade = grading.grade("sort", f["payload"], f["key"],
                          {"bucket_of": {0: 1, 1: 1, 2: 0, 3: 0, 4: 1}})
    assert grade.credit < NEAR_CREDIT_MIN
    observation = map_answer(grade, facts("sort")).evidence[0]
    assert observation.correct is False
    assert observation.near is False


@pytest.mark.parametrize("type_key", ["short", "calc", "mc", "tf", "explain"])
def test_near_is_never_applied_to_a_type_that_has_no_near(type_key):
    """There is no "nearly the right answer" in a pick or a typed word."""
    assert type_key not in NEAR_TYPES


# ── The exclusions (spec §8.2) ──────────────────────────────────────────────


@pytest.mark.parametrize(
    "kw,reason",
    [
        ({"gate_status": "practice"}, "not_verified"),
        ({"gate_status": "dropped"}, "not_verified"),
        ({"lint_flags": ("correct_longest",)}, "lint_excluded"),
        ({"reported": True}, "reported"),
        ({"farm_guarded": True}, "farm_guarded"),
        ({"revealed": True}, "revealed"),
        ({"concept_node_id": None}, "no_concept"),
        # Trov #175: a key not written from course material is practice.
        ({"key_course_material": False}, "practice_only"),
    ],
)
def test_an_excluded_answer_records_nothing_and_says_why(kw, reason):
    grade = graded_fixture("mc")
    mapping = map_answer(grade, facts("mc", **kw))
    assert mapping.evidence == []
    assert reason in mapping.excluded
    assert not mapping.moved


def test_an_ungraded_answer_is_never_evidence_for_either_outcome():
    """Spec §5.4 and invariant 28: when the grader cannot decide, NOTHING is
    recorded — for a right answer and a wrong one alike. Recording only one
    side would bias the belief in a direction nobody could see."""
    from services.quiz_v2.grading.result import unchecked

    mapping = map_answer(unchecked("grader_timeout"), facts("explain"))
    assert mapping.evidence == []
    assert "ungraded" in mapping.excluded


def test_a_self_assessment_is_not_a_measurement():
    """"I got it" after a couldn't-check is stored for the score and for
    calibration and moves neither mastery nor XP (spec §5.4)."""
    from services.quiz_v2.grading.result import unchecked

    grade = unchecked("grader_timeout")
    assert map_answer(grade, facts("explain")).evidence == []


def test_a_skip_records_nothing():
    from services.quiz_v2.grading.result import skipped

    mapping = map_answer(skipped(), facts("mc"))
    assert mapping.evidence == [] and "skipped" in mapping.excluded


def test_every_reason_is_collected_not_just_the_first():
    """The summary says "none of these could move your mastery, because ..."
    and a session that hit two reasons should show both."""
    reasons = exclusions(
        graded_fixture("mc"),
        facts("mc", gate_status="practice", reported=True, farm_guarded=True),
    )
    assert set(reasons) == {"not_verified", "reported", "farm_guarded"}


def test_a_provisional_grade_is_refused_rather_than_half_recorded():
    """Evidence is written once, from the FINAL grade. Mapping a provisional
    one would record a case's choice parts as the whole answer, and there is
    no way to take that back."""
    grade = graded_fixture("explain")
    assert not grade.is_final
    with pytest.raises(ValueError, match="provisional"):
        map_answer(grade, facts("explain"))


# ── The flags that reduce weight ────────────────────────────────────────────


def test_a_correct_answer_after_a_hint_is_assisted_and_halved():
    """The help floor (A99): a hint makes the answer assisted whatever the
    student then typed."""
    observation = map_answer(graded_fixture("mc"), facts("mc", max_rung=1)).evidence[0]
    assert observation.assisted is True
    assert observation.weight == pytest.approx(0.5)


def test_a_wrong_answer_after_a_hint_is_a_standard_incorrect_observation():
    """The halving is for CREDIT. A student who was helped and still got it
    wrong has shown exactly as much as one who was not."""
    observation = map_answer(
        graded_fixture("mc", "wrong"), facts("mc", max_rung=3)
    ).evidence[0]
    assert observation.correct is False
    assert observation.weight == 1.0


def test_try_again_is_a_same_session_recheck():
    observation = map_answer(
        graded_fixture("mc"), facts("mc", same_session_recheck=True)
    ).evidence[0]
    assert observation.weight == pytest.approx(0.5)


def test_a_low_confidence_grade_is_halved_by_the_loops_existing_rule():
    from learning.params import GRADER_LOW_CONFIDENCE

    observation = map_answer(
        graded_fixture("short"),
        facts("short", grader_confidence=GRADER_LOW_CONFIDENCE - 0.01),
    ).evidence[0]
    assert observation.weight == pytest.approx(0.5)


def test_stated_confidence_is_carried_but_never_weighs_anything():
    """Spec §9.4: it is stored for calibration and for misconceptions, and it
    is not a weight. The same answer sure and guessing must weigh the same."""
    sure = map_answer(graded_fixture("mc"), facts("mc", student_confidence=0.9))
    guessing = map_answer(graded_fixture("mc"), facts("mc", student_confidence=0.1))
    assert sure.evidence[0].student_confidence == 0.9
    assert sure.evidence[0].weight == guessing.evidence[0].weight


def test_every_observation_names_the_surface_it_came_from():
    """§13 A162: the per-type statistics and the format profile have to keep
    working after the item's own row is gone."""
    for type_key in final_types():
        for observation in map_answer(graded_fixture(type_key), facts(type_key)).evidence:
            assert observation.surface_type == type_key


def test_the_response_id_is_the_operation_so_a_retried_post_writes_once():
    """Spec §8.1: the evidence transaction's receipt is keyed by the response
    id, so a client that retries a lost answer POST records nothing new."""
    import uuid

    op = str(uuid.uuid4())
    observations = map_answer(graded_fixture("mc"), facts("mc", operation_id=op)).evidence
    assert {e.operation_id for e in observations} == {op}


def test_a_secondary_concept_gets_a_reduced_observation():
    """Spec §3.2: evidence also flows to the item's secondary concepts, at a
    reduced weight — the item is ABOUT the primary one."""
    mapping = map_answer(
        graded_fixture("mc"), facts("mc", secondary_concept_ids=("n2", "n3"))
    )
    primary, *secondary = mapping.evidence
    assert primary.node_id == "n1" and primary.weight == 1.0
    assert [e.node_id for e in secondary] == ["n2", "n3"]
    assert all(e.weight < primary.weight for e in secondary)


def test_a_secondary_concept_that_is_also_the_primary_is_not_written_twice():
    mapping = map_answer(graded_fixture("mc"), facts("mc", secondary_concept_ids=("n1",)))
    assert [e.node_id for e in mapping.evidence] == ["n1"]


# ── §21.2: the outcomes, through the real BKT ───────────────────────────────


def _believe(observations, start: float = BKT_L0) -> float:
    """Run observations through the real learner model, newest last."""
    p = start
    for ev in observations:
        p = bkt.update(p, ev.channel, ev.correct, weight=ev.weight, learn=True)
    return p


def _answer(type_key: str, which: str = "right", **kw):
    return map_answer(graded_fixture(type_key, which), facts(type_key, **kw)).evidence


def test_1_a_strong_channel_correct_raises_belief_more_than_a_weak_one():
    """§21.2 case 1. A four-option pick is right a quarter of the time by
    luck; a typed answer is not."""
    strong = _believe(_answer("short"))
    weak = _believe(_answer("mc"))
    assert strong > weak > BKT_L0


def test_2_a_wrong_answer_lowers_belief():
    """§21.2 case 2. The whole point of the flag: mastery can go DOWN."""
    assert _believe(_answer("mc", "wrong"), start=0.7) < 0.7
    assert _believe(_answer("calc", "wrong"), start=0.7) < 0.7
    assert _believe(_answer("sequence", "wrong"), start=0.7) < 0.7


def test_3_strong_unassisted_answers_can_reach_mastered_and_mc_alone_cannot():
    """§21.2 case 3, and the reason v2 exists at all (spec §19.2): the old
    quiz wrote only `mc`, so no amount of quiz practice could ever reach
    mastered. Three strong unassisted answers can."""
    p, strong = BKT_L0, 0
    for _ in range(6):
        for ev in _answer("short"):
            p = bkt.update(p, ev.channel, ev.correct, weight=ev.weight, learn=True)
            strong += 1
    assert strong >= BKT_MASTERED_MIN_STRONG
    assert bkt.is_mastered(p, strong)

    # The same number of `mc` answers, with no strong observation at all.
    p_mc = BKT_L0
    for _ in range(20):
        for ev in _answer("mc"):
            p_mc = bkt.update(p_mc, ev.channel, ev.correct, weight=ev.weight, learn=True)
    assert not bkt.is_mastered(p_mc, 0)


def test_4_help_recheck_and_self_assessment_earn_what_the_spec_says():
    """§21.2 case 4: correct after a hint is half weight, Try again is a
    recheck, and a self-assessed "I got it" earns nothing at all."""
    from services.quiz_v2.grading.result import unchecked

    plain = _believe(_answer("short"))
    helped = _believe(_answer("short", max_rung=2))
    recheck = _believe(_answer("short", same_session_recheck=True))
    assert BKT_L0 < helped < plain
    assert BKT_L0 < recheck < plain
    assert map_answer(unchecked("grader_timeout"), facts("short")).evidence == []


def test_5_a_five_part_case_moves_belief_about_as_much_as_one_observation():
    """§21.2 case 5, and the reason A156 exists: five parts of one case share
    a stem, a setup and whatever the student decided first."""
    parts = [PartMark(f"p{i}", True, 1.0, expected="x", channel="free_response")
             for i in range(5)]
    case = map_answer(graded(1.0, parts=parts), facts("case")).evidence
    assert len(case) == 5

    whole = _believe(_answer("calc"))          # one full free_response answer
    five_parts = _believe(case)
    two_whole = _believe(_answer("calc") * 2)

    # Each part is floored at WEIGHT_PART_MIN, and a fractional observation
    # takes no learn step, so five of them land a little BELOW one full
    # observation — "about as much as one", and nowhere near five.
    gain_one = whole - BKT_L0
    gain_five = five_parts - BKT_L0
    assert 0.7 * gain_one < gain_five < gain_one
    assert five_parts < two_whole
    assert all(e.weight == WEIGHT_PART_MIN for e in case)


def test_6_an_excluded_item_moves_nothing_at_all():
    """§21.2 case 6."""
    for kw in ({"gate_status": "practice"}, {"lint_flags": ("duplicate_options",)},
               {"reported": True}, {"farm_guarded": True}):
        assert _believe(_answer("short", **kw), start=0.7) == 0.7


def test_7_stated_confidence_never_changes_the_belief():
    """§21.2 case 7: the same answer, Guessing and Sure, must end at the same
    p_known. Confidence is a calibration signal, not a weight."""
    guessing = _believe(_answer("short", student_confidence=0.1))
    sure = _believe(_answer("short", student_confidence=0.9))
    assert guessing == sure


def test_a_near_miss_raises_belief_less_than_a_clean_answer_and_more_than_a_miss():
    """A161's whole claim, measured: one adjacent swap sits between knowing
    and not knowing, and must not be recorded as either."""
    f = ITEMS["sequence"]
    near = map_answer(
        grading.grade("sequence", f["payload"], f["key"], {"order": [3, 1, 0, 2]}),
        facts("sequence"),
    ).evidence
    clean = _answer("sequence")
    miss = _answer("sequence", "wrong")

    assert _believe(miss, start=0.6) < 0.6 < _believe(near, start=0.6) < _believe(
        clean, start=0.6
    )


def test_the_weight_is_always_the_models_arithmetic_never_the_callers():
    """Invariant 3. Every observation this module builds carries the weight
    `evidence_weight` derives from its flags, whatever anything else says."""
    for type_key in final_types():
        for observation in map_answer(graded_fixture(type_key), facts(type_key)).evidence:
            assert observation.weight == pytest.approx(evidence_weight(observation))


def test_the_mapping_writes_nothing_itself():
    """Invariant 1: `apply_graph_update` is the single writer, and this module
    hands it a list. A database import here would be the first step toward a
    second writer."""
    import ast
    import pathlib

    source = (pathlib.Path(__file__).resolve().parents[1]
              / "services" / "quiz_v2" / "evidence.py").read_text(encoding="utf-8")
    modules = {
        node.module
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.ImportFrom) and node.module
    }
    assert not any(m.startswith(("db.", "services.graph_service")) for m in modules)
    # Named in the docstring (it says who the writer is), never called.
    called = {
        node.func.id
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
    }
    assert "apply_graph_update" not in called
    assert "flush_pending" not in called


def test_an_observation_is_accepted_by_the_loops_own_model():
    """The mapping's output has to survive Evidence's validators — the place
    the loop refuses a near on a wrong answer or a part index past the end."""
    for type_key in final_types():
        for observation in map_answer(graded_fixture(type_key), facts(type_key)).evidence:
            Evidence.model_validate(observation.model_dump())


# ── The copy check (A168, spec §5.2) ────────────────────────────────────────


def test_a_copied_correct_answer_is_assisted_and_halved():
    """Copying the passage into the answer box says nothing about whether the
    student understood it — but it is not cheating either, and marking it
    wrong would teach the wrong lesson."""
    observation = map_answer(graded_fixture("short"), facts("short", copied=True)).evidence[0]
    assert observation.copied is True
    assert observation.assisted is True
    assert observation.weight == pytest.approx(0.5)


def test_a_copied_wrong_answer_is_a_standard_incorrect_observation():
    """The halving is for CREDIT. A student who copied the wrong sentence has
    shown exactly as much as one who wrote it themselves."""
    observation = map_answer(
        graded_fixture("calc", "wrong"), facts("calc", copied=True)
    ).evidence[0]
    assert observation.correct is False
    assert observation.weight == 1.0


def test_copying_and_taking_a_hint_together_halve_once_not_twice():
    """Both are the same amount of help, and compounding them would make a
    hinted copied answer worth a quarter of a wrong one's information."""
    observation = map_answer(
        graded_fixture("short"), facts("short", copied=True, max_rung=2)
    ).evidence[0]
    assert observation.weight == pytest.approx(0.5)
