"""Staff propose, the gates decide (§19.4 Q7, A165).

The invariant this row is checked against is "the quiz still serves no check
item", and the way it holds is that nothing here produces a check item — it
produces a SEED, which the normal drafting path must check exactly as it
checks a drafted one.

The rest is about what staff attention is and is not. Clicking the button
says "this is worth checking", not "this is correct", so an item the gates
never verified cannot be promoted on the strength of someone having looked
at it.
"""
from __future__ import annotations

import pytest

from learning.quiz_item_seeds import (
    MIN_ATTEMPTS,
    MIN_DISCRIMINATION,
    NOT_VERIFIED,
    NO_CONCEPT,
    POOR_DISCRIMINATION,
    REPORTED,
    SEEDABLE_TYPES,
    TOO_EASY,
    TOO_FEW_ATTEMPTS,
    TOO_HARD,
    WRONG_TYPE,
    Seed,
    candidacy,
    seed_from,
)


def stats(**kw) -> dict:
    base = {
        "type_key": "mc",
        "gate_status": "verified",
        "concept_node_id": "n1",
        "attempts": 40,
        "p_value": 0.6,
        "discrimination": 0.4,
        "reports": 0,
    }
    base.update(kw)
    return base


# ── who may be proposed ─────────────────────────────────────────────────────


def test_a_well_behaved_item_may_be_proposed():
    assert candidacy(**stats()).eligible


def test_an_item_too_few_students_have_answered_is_noise():
    """Promoting on noise is promoting at random."""
    found = candidacy(**stats(attempts=MIN_ATTEMPTS - 1))
    assert not found.eligible
    assert TOO_FEW_ATTEMPTS in found.reasons


def test_an_item_that_does_not_discriminate_teaches_us_nothing():
    """One everyone gets right and one everyone gets wrong both discriminate
    at zero."""
    found = candidacy(**stats(discrimination=MIN_DISCRIMINATION - 0.01))
    assert POOR_DISCRIMINATION in found.reasons


def test_a_giveaway_is_refused():
    assert TOO_EASY in candidacy(**stats(p_value=0.99)).reasons


def test_a_trick_question_is_refused():
    assert TOO_HARD in candidacy(**stats(p_value=0.05)).reasons


def test_one_report_is_enough_to_refuse():
    """An item students report has something wrong with it, whatever its
    numbers say."""
    assert REPORTED in candidacy(**stats(reports=1)).reasons


def test_an_unverified_item_cannot_be_promoted_by_staff_attention():
    """It was never checked against a second model; promoting it would
    launder an unchecked question into the course's check items."""
    assert NOT_VERIFIED in candidacy(**stats(gate_status="practice")).reasons


def test_an_item_with_no_concept_has_nowhere_to_go():
    assert NO_CONCEPT in candidacy(**stats(concept_node_id=None)).reasons


@pytest.mark.parametrize("type_key", ["label", "sort", "sketch", "position"])
def test_a_type_the_check_item_schema_cannot_hold_is_refused(type_key):
    """Refused at the button rather than at the store, so staff are told why
    rather than meeting an error."""
    assert WRONG_TYPE in candidacy(**stats(type_key=type_key)).reasons


@pytest.mark.parametrize("type_key", sorted(SEEDABLE_TYPES))
def test_every_seedable_type_is_actually_seedable(type_key):
    assert candidacy(**stats(type_key=type_key)).eligible


def test_every_reason_is_collected_not_just_the_first():
    """Staff looking at a disabled button want to know everything wrong with
    the item."""
    found = candidacy(**stats(type_key="sort", attempts=1, reports=3,
                              gate_status="practice"))
    assert set(found.reasons) >= {WRONG_TYPE, TOO_FEW_ATTEMPTS, REPORTED,
                                  NOT_VERIFIED}


def test_missing_statistics_do_not_refuse_an_item():
    """A course with no computed statistics yet should not have every item
    refused for a measurement nobody took."""
    assert candidacy(**stats(p_value=None, discrimination=None)).eligible


# ── what a seed is ──────────────────────────────────────────────────────────


def item(**kw) -> dict:
    base = {
        "question_hash": "h1",
        "payload": {
            "prompt": "Which phase separates the homologues?",
            "options": ["Anaphase I", "Anaphase II", "Metaphase I"],
            "explanation": "Meiosis I separates the homologues.",
        },
    }
    base.update(kw)
    return base


def test_a_choice_item_becomes_an_mc_seed():
    seed = seed_from(item(), {"correct": [0]}, course_id="c1",
                     concept_key="meiosis", proposed_by="admin1")
    assert seed.answer_format == "mc"
    assert seed.correct_option == "A"
    assert seed.options == ("Anaphase I", "Anaphase II", "Metaphase I")


def test_the_options_keep_the_order_the_students_saw():
    """The blind solve answers by letter; re-ordering them here would make
    its answer refer to a different option."""
    seed = seed_from(item(), {"correct": [2]}, course_id="c1",
                     concept_key="meiosis", proposed_by="admin1")
    assert seed.correct_option == "C"
    assert seed.options[2] == "Metaphase I"


def test_a_written_item_becomes_a_free_seed():
    written = item(payload={"prompt": "Why does crossing over matter?"})
    seed = seed_from(written, {"canonical_answer": "variation"},
                     course_id="c1", concept_key="meiosis",
                     proposed_by="admin1")
    assert seed.answer_format == "free"
    assert seed.canonical_answer == "variation"
    assert seed.options == ()


def test_a_seed_remembers_where_it_came_from():
    """So a staff reviewer can find the original question."""
    seed = seed_from(item(), {"correct": [0]}, course_id="c1",
                     concept_key="meiosis", proposed_by="admin1")
    assert seed.source_question_hash == "h1"
    assert seed.proposed_by == "admin1"


def test_a_seed_is_not_a_check_item():
    """The invariant: nothing here puts a quiz item into `check_items`. A
    seed carries no `is_servable`, no `lint_flags`, no `aligned_at` — those
    are the gates' to write, and a seed arriving with them set would be a
    quiz item wearing a check item's clothes."""
    fields = set(Seed.__dataclass_fields__)
    assert not fields & {"is_servable", "lint_flags", "aligned_at",
                         "canonical_verified", "question_hash"}


def test_a_key_naming_an_option_that_does_not_exist_names_no_option():
    """Rather than lettering past the end of the list."""
    seed = seed_from(item(), {"correct": [99]}, course_id="c1",
                     concept_key="meiosis", proposed_by="admin1")
    assert seed.correct_option is None
