"""What a wrong answer is allowed to say about a student (step 11e; §5.5).

Every test here is about a way the feed could lie. A misconception the
learner model believes in is one the Tutor will spend a turn correcting, and
correcting a student who was right is worse than saying nothing — so the
conditions are strict and the tests are mostly about what does NOT record.
"""
from __future__ import annotations

from services.quiz_v2.grading.result import graded, unchecked
from services.quiz_v2.misconceptions import (
    ID_PREFIX,
    SURFACE,
    closes,
    item_id,
    keys_of_item,
    plan,
    recorded_key,
    resolvable_keys,
)


def wrong(key: str | None = "confuses_meiosis_i_and_ii"):
    return graded(0.0, misconception=key)


def right():
    return graded(1.0)


# ── recording (A146) ────────────────────────────────────────────────────────


def test_a_sure_wrong_answer_on_a_verified_item_records_its_key():
    assert recorded_key(wrong(), confidence="sure") == "confuses_meiosis_i_and_ii"


def test_an_unsure_wrong_answer_records_nothing():
    """A wrong answer the student already doubted is a guess, not a belief,
    and recording it fills the learner model with noise."""
    assert recorded_key(wrong(), confidence="unsure") is None


def test_a_wrong_answer_with_no_stated_confidence_records_nothing():
    assert recorded_key(wrong(), confidence=None) is None


def test_a_practice_item_records_nothing():
    """It was never checked against a second model, so a misconception from
    it might be the ITEM's error rather than the student's."""
    assert recorded_key(wrong(), confidence="sure", gate_status="practice") is None


def test_a_correct_answer_records_nothing_however_confident():
    assert recorded_key(right(), confidence="sure") is None


def test_a_partial_answer_records_nothing():
    assert recorded_key(graded(0.5, misconception="k"), confidence="sure") is None


def test_an_ungraded_answer_records_nothing():
    """§5.4: a self-assessment is not a measurement."""
    assert recorded_key(unchecked("grader_timeout"), confidence="sure") is None


def test_an_untagged_distractor_records_nothing():
    """Set only when the answer actually HIT a tagged distractor, never
    because the item has tags somewhere."""
    assert recorded_key(wrong(None), confidence="sure") is None


def test_a_key_the_store_would_refuse_is_dropped_here():
    """The store's refusal is silent by design, so a caller that passed junk
    would see nothing recorded and no error."""
    assert recorded_key(wrong("Not An Identifier!"), confidence="sure") is None


def test_confidence_is_read_case_and_space_insensitively():
    assert recorded_key(wrong(), confidence="  Sure ") is not None


def test_one_click_records_one_misconception():
    """A student who picked one distractor holds the wrong idea THAT
    distractor encodes; charging them with three would be the item's fault."""
    result = recorded_key(wrong(), confidence="sure")
    assert isinstance(result, str)


# ── closing (A127) ──────────────────────────────────────────────────────────


def test_a_first_unassisted_correct_answer_closes():
    assert closes(right())


def test_an_assisted_correct_answer_does_not_close():
    """It says the hints worked; it does not say the wrong idea is gone."""
    assert not closes(right(), assisted=True)


def test_a_retry_round_answer_does_not_close():
    """By then the second answer measures their memory of the feedback
    rather than the idea underneath it."""
    assert not closes(right(), first_attempt=False)


def test_a_practice_item_closes_nothing():
    assert not closes(right(), gate_status="practice")


def test_a_partial_answer_closes_nothing():
    assert not closes(graded(0.6))


def test_a_correct_answer_closes_every_key_the_item_offered():
    """Answering correctly means the student can tell the right answer from
    EVERY distractor, which is evidence against each of those wrong ideas."""
    keys = resolvable_keys(["a_key", "b_key", "c_key"])
    assert keys == ["a_key", "b_key", "c_key"]


def test_closing_keys_are_deduplicated_and_keep_their_order():
    assert resolvable_keys(["b_key", "a_key", "b_key"]) == ["b_key", "a_key"]


def test_closing_keys_drop_what_is_not_identifier_shaped():
    assert resolvable_keys(["ok_key", "NOT ok", None, 7]) == ["ok_key"]


# ── the item's keys come off the key, never the payload ─────────────────────


def test_an_items_keys_are_read_from_its_answer_key():
    """A key visible to the student is a key they could answer by."""
    found = keys_of_item(
        {"prompt": "?", "options": ["a", "b"]},
        {"misconception": "main_key", "distractor_keys": ["other_key"]},
    )
    assert found == ["main_key", "other_key"]


def test_rubric_criteria_carry_keys_too():
    key = {"criteria": [{"text": "names the stage", "misconception": "stage_key"}]}
    assert keys_of_item({}, key) == ["stage_key"]


def test_an_item_with_no_keys_has_none():
    assert keys_of_item({"prompt": "?"}, {"correct": [0]}) == []


# ── the plan the item service acts on ───────────────────────────────────────


def test_an_item_is_identified_by_its_question_hash():
    """So the same question asked in two sessions is one item, which is what
    makes "they keep making this mistake" answerable."""
    assert item_id("abc123") == f"{ID_PREFIX}abc123"


def test_a_sure_wrong_answer_plans_a_record_and_no_closes():
    result = plan(wrong(), question_hash="h", node_id="n",
                  item_keys=["a_key"], confidence="sure")
    assert result["record"] == "confuses_meiosis_i_and_ii"
    assert result["resolve"] == []


def test_a_clean_correct_answer_plans_closes_and_no_record():
    result = plan(right(), question_hash="h", node_id="n", item_keys=["a_key"])
    assert result["record"] is None
    assert result["resolve"] == ["a_key"]


def test_an_item_with_no_concept_records_and_closes_nothing():
    """A misconception is about a concept; a row keyed to nothing could never
    be surfaced or resolved."""
    result = plan(wrong(), question_hash="h", node_id=None,
                  item_keys=["a_key"], confidence="sure")
    assert result["record"] is None
    assert result["resolve"] == []


def test_the_resolution_surface_is_the_quizs_existing_one():
    """Giving v2 answers a surface of their own would split one student's
    history in the admin report for no reason."""
    from learning.misconceptions import RESOLVE_SURFACES

    assert SURFACE in RESOLVE_SURFACES


def test_every_fixture_key_is_one_the_store_would_accept():
    """The store refuses a key that is not identifier-shaped, and it does so
    SILENTLY. A hyphenated key in a fixture would record nothing, in the unit
    suite and in the E2E journeys alike, and look exactly like a working feed.
    """
    from learning.misconceptions import is_key
    from quiz_v2_fixtures import ITEMS

    for type_key, item in ITEMS.items():
        for found in keys_of_item(item["payload"], item["key"]):
            assert is_key(found), f"{type_key}: {found}"
        raw = item["key"].get("misconception")
        assert raw is None or is_key(raw), f"{type_key}: {raw}"
