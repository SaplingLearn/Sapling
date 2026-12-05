"""§6.8: practice from your own files, as twins.

A student uploads a midterm; the quiz writes NEW questions testing the
same skills. The whole feature turns on two things that are easy to get
wrong and awful when they are: the twin must not be the original (a
student may not have had that paper back yet), and the session must keep
the paper's own shape (that is what they recognise and what makes it feel
like practice for the retake rather than another quiz).
"""
from __future__ import annotations

from agents import quiz_v2_writer
from services.quiz_v2 import planner


def _bp(position: int, **over) -> planner.Blueprint:
    base = dict(
        id=f"bp_{position}",
        position=position,
        type_key="mc",
        concept_node_id="node_mitosis",
        concept_name="Mitosis",
        skill="identify the stage",
        stem_summary="Which stage has the chromosomes lined up at the equator?",
    )
    base.update(over)
    return planner.Blueprint(**base)


def test_one_slot_per_included_question_in_the_papers_order():
    # Shuffling would cost the student the one thing twins are for: a
    # shape they recognise from the paper they are revising.
    plan = planner.plan_twins([_bp(2), _bp(0), _bp(1)], known_types={"mc"})
    assert [i.blueprint_id for i in plan.items] == ["bp_0", "bp_1", "bp_2"]
    assert [i.position for i in plan.items] == [0, 1, 2]


def test_an_unticked_question_is_not_asked():
    # The Blueprint screen's whole purpose.
    plan = planner.plan_twins(
        [_bp(0), _bp(1, include=False), _bp(2)], known_types={"mc"})
    assert [i.blueprint_id for i in plan.items] == ["bp_0", "bp_2"]


def test_a_type_we_cannot_write_is_dropped_and_said_out_loud():
    # NOT substituted. §16.4's substitution is a kindness when the QUIZ
    # chose the type; here the type is a fact about their exam, and a
    # different kind of question is not practice for it.
    plan = planner.plan_twins(
        [_bp(0), _bp(1, type_key="interpretive_dance"), _bp(2)],
        known_types={"mc"},
    )
    assert [i.blueprint_id for i in plan.items] == ["bp_0", "bp_2"]
    assert any("left out" in note for note in plan.notes)


def test_the_length_the_student_asked_for_is_still_the_cap():
    # A forty-question final must not become a forty-question quiz because
    # the paper said so.
    plan = planner.plan_twins([_bp(i) for i in range(30)], limit=5, known_types={"mc"})
    assert len(plan.items) == 5
    assert [i.blueprint_id for i in plan.items] == [f"bp_{i}" for i in range(5)]


def test_no_limit_means_every_question():
    plan = planner.plan_twins([_bp(i) for i in range(4)], known_types={"mc"})
    assert len(plan.items) == 4


def test_a_blueprint_with_no_concept_still_plans():
    # The reader could not place it on the graph. That is a worse twin,
    # not a reason to drop a question off the student's own paper.
    plan = planner.plan_twins(
        [_bp(0, concept_node_id="", concept_name="")], known_types={"mc"})
    assert len(plan.items) == 1
    assert plan.items[0].concept_name == "identify the stage"


def test_the_writer_is_told_to_make_it_different():
    # The likeliest failure is a reworded copy, which teaches recall of
    # one paper rather than the skill it tested. Said as a prohibition as
    # well as an instruction.
    brief = quiz_v2_writer.slot_brief(
        slot=0,
        type_key="mc",
        type_name="Multiple choice",
        concept="Mitosis",
        difficulty="medium",
        payload_shape="{}",
        key_shape="{}",
        twin_of="identify the stage · Which stage has the chromosomes lined up?",
    )
    assert "TWIN" in brief
    assert "SAME skill" in brief
    assert "Do NOT reuse its wording" in brief
    assert "chromosomes lined up" in brief


def test_an_ordinary_slot_says_nothing_about_twins():
    # Flag-off shape: a session that is not from a file must read exactly
    # as it did before §6.8 existed.
    brief = quiz_v2_writer.slot_brief(
        slot=0,
        type_key="mc",
        type_name="Multiple choice",
        concept="Mitosis",
        difficulty="medium",
        payload_shape="{}",
        key_shape="{}",
    )
    assert "TWIN" not in brief


def test_the_brief_joins_skill_and_summary():
    assert _bp(0).brief == (
        "identify the stage · "
        "Which stage has the chromosomes lined up at the equator?"
    )
    assert _bp(0, skill="").brief.startswith("Which stage")
    assert _bp(0, stem_summary="").brief == "identify the stage"
