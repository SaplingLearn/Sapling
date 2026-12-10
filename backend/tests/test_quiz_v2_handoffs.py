"""Where a quiz sends the student next (step 20c; §19.3.6).

A handoff is advice, and advice that does not match what just happened is
worse than silence. So most of these tests are about NOT offering something:
no next step when nothing was measured, no repair when nothing broke, and
never the item they just missed.
"""
from __future__ import annotations

from services.quiz_v2.handoffs import (
    MAX_EXITS,
    MIN_MEANINGFUL_DELTA,
    STUDY,
    TREE,
    TUTOR,
    ConceptResult,
    counts,
    for_summary,
    quiz_this_concept,
    tutor_opening,
    worst,
)


def result(name="Meiosis", before=0.6, after=0.6, **kw) -> ConceptResult:
    base = {"node_id": f"n_{name.lower()}", "name": name,
            "before": before, "after": after}
    base.update(kw)
    return ConceptResult(**base)


def fell(name="Meiosis", by=0.2, **kw) -> ConceptResult:
    return result(name, before=0.6, after=0.6 - by, **kw)


def rose(name="Mitosis", by=0.2, **kw) -> ConceptResult:
    return result(name, before=0.6, after=0.6 + by, **kw)


# ── a concept that went down gets the repair ────────────────────────────────


def test_the_concept_that_fell_furthest_is_what_the_summary_leads_with():
    exits = for_summary([fell("Meiosis", 0.3), fell("Mitosis", 0.05)])
    assert exits[0].key == TUTOR
    assert exits[0].concept_name == "Meiosis"


def test_the_tutor_handoff_carries_the_misconception_to_confront():
    exits = for_summary([fell(misconception="confuses_meiosis_i_and_ii")])
    assert exits[0].confront == "confuses_meiosis_i_and_ii"


def test_the_tutor_handoff_names_the_item_to_make_an_isomorph_of():
    exits = for_summary([fell(missed_item_id="qi_7")])
    assert exits[0].isomorph_of == "qi_7"


def test_ties_break_the_same_way_every_time():
    """A summary that reshuffles on reload reads as unreliable."""
    one = [fell("Meiosis", 0.2), fell("Mitosis", 0.2)]
    assert worst(one) == worst(list(reversed(one)))


# ── a concept that went up gets nothing ─────────────────────────────────────


def test_a_session_that_only_went_up_offers_no_repair():
    exits = for_summary([rose("Mitosis"), rose("Meiosis")])
    assert all(e.key != TUTOR for e in exits)


def test_a_session_that_only_went_up_and_has_nothing_due_points_at_the_map():
    """There is no repair to offer, and "quiz it again" would be asking them
    to re-prove something they just proved."""
    exits = for_summary([rose("Mitosis")])
    assert [e.key for e in exits] == [TREE]


def test_a_barely_changed_concept_is_not_a_fall():
    """Telling a student to go and study something because their belief
    moved by 0.004 is noise."""
    tiny = result(before=0.6, after=0.6 - MIN_MEANINGFUL_DELTA / 2)
    assert not tiny.went_down
    assert worst([tiny]) is None


def test_a_barely_changed_concept_is_not_a_rise_either():
    tiny = result(before=0.6, after=0.6 + MIN_MEANINGFUL_DELTA / 2)
    assert not tiny.went_up


# ── nothing measured, no next step ──────────────────────────────────────────


def test_a_session_that_moved_nothing_offers_no_exits():
    """Sending them to the Tutor to fix a concept the quiz did not actually
    measure would be acting on a number we do not have. The summary explains
    why instead (§8.2)."""
    assert for_summary([fell()], moved=False) == []


def test_a_session_with_no_concepts_offers_no_exits():
    assert for_summary([]) == []


# ── due work goes to the loop's own queue ───────────────────────────────────


def test_something_due_points_at_study():
    exits = for_summary([rose("Mitosis", due=True)])
    assert any(e.key == STUDY for e in exits)


def test_a_fall_and_a_due_concept_offer_both_repair_first():
    exits = for_summary([fell("Meiosis"), rose("Mitosis", due=True)])
    assert [e.key for e in exits] == [TUTOR, STUDY]


def test_a_summary_never_becomes_a_menu():
    """One exit is advice, two is a choice, four is a menu nobody reads."""
    many = [fell(f"C{i}", 0.3, due=True) for i in range(6)]
    assert len(for_summary(many)) <= MAX_EXITS


# ── what the Tutor is told (A122) ───────────────────────────────────────────


def test_the_tutor_opens_on_a_worked_example_not_a_question():
    """A122 worked-example-first: the repair shows the right shape before it
    asks for one."""
    opening = tutor_opening(fell(missed_item_id="qi_7"))
    assert opening["worked_example_first"] is True


def test_the_tutor_opens_on_an_isomorph_never_the_missed_item_itself():
    """They have seen that one's answer, so re-posing it measures their
    memory of the reveal."""
    opening = tutor_opening(fell(missed_item_id="qi_7"))
    assert opening["isomorph_of"] == "qi_7"
    assert "item_id" not in opening


def test_the_tutor_is_told_which_wrong_idea_to_confront():
    opening = tutor_opening(fell(misconception="confuses_meiosis_i_and_ii"))
    assert opening["confront"] == "confuses_meiosis_i_and_ii"


# ── the other direction (§19.3.6) ───────────────────────────────────────────


def test_the_tutors_close_offers_a_quiz_with_the_concept_preselected():
    """A student who has just been taught a repair should not have to
    remember what to tick."""
    handoff = quiz_this_concept(fell(), course_id="c1")
    assert handoff.concept_id == "n_meiosis"
    assert handoff.course_id == "c1"


def test_the_quiz_back_carries_the_mistake_too():
    handoff = quiz_this_concept(fell(misconception="confuses_meiosis_i_and_ii"))
    assert handoff.confront == "confuses_meiosis_i_and_ii"


# ── the copy is not ours ────────────────────────────────────────────────────


def test_a_handoff_carries_ids_and_a_name_but_no_copy():
    """`frontend/src/lib/learningHandoffs.ts` spells the label, so every
    surface says "Continue in Tutor" the same way. A label here would be a
    second copy of that string, drifting."""
    fields = set(for_summary([fell()])[0].__dataclass_fields__)
    assert not fields & {"label", "text", "title", "href", "cta"}


def test_the_exit_counts_are_enums_and_numbers():
    tally = counts(for_summary([fell("Meiosis"), rose("Mitosis", due=True)]))
    assert tally == {TUTOR: 1, STUDY: 1}
    assert all(isinstance(v, int) for v in tally.values())
