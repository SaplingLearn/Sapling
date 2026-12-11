"""The three hints on a quiz item (plan Phase 2 step 17c; spec §19.3.2,
§19.4 Q4, §21.1 "Q4 quiz hints").

§21.1 asks for three things, and they are the three sections here: no hint
on any type's fixture ever states the key, the final answer or a run of the
stem; the help ledger records the rungs that were served; and a correct
answer after a hint is assisted at half weight.
"""
from __future__ import annotations

import pytest

from learning import leak
from learning.evidence import Evidence, evidence_weight
from learning.ladder import Rung
from services.quiz_v2 import catalog, hints
from services.quiz_v2.evidence import ItemFacts, map_answer
from services.quiz_v2.grading.result import graded
from tests.quiz_v2_fixtures import ITEMS

ANSWER = "Prophase I"
GOOD_HINTS = [
    "What has to pair up before anything can be swapped?",
    "Look again at the stage where the homologues are still together.",
    "If the pairs have already separated, can they still exchange anything?",
]


# ── H1 to H3, and nothing above (spec §19.4 Q4) ─────────────────────────────


def test_the_quiz_serves_only_the_three_rungs_that_show_no_solution():
    assert hints.QUIZ_RUNGS == (1, 2, 3)
    assert hints.MAX_QUIZ_RUNG == 3


@pytest.mark.parametrize("rung", [4, 5, 6])
def test_a_rung_that_would_show_a_solution_is_refused_loudly(rung):
    """H4 is a worked example, H5 a completion problem, H6 the full solution.
    A quiz item is a MEASUREMENT: once the answer is on the screen the item
    has been spent. Serving H3 instead would hide the caller's mistake."""
    with pytest.raises(hints.HintNotAvailable, match="solution"):
        hints.hint_for(rung, hints=GOOD_HINTS, answer_text=ANSWER)


def test_asking_past_the_items_hints_is_refused():
    with pytest.raises(hints.HintNotAvailable):
        hints.hint_for(3, hints=GOOD_HINTS[:2], answer_text=ANSWER)


def test_an_empty_hint_is_refused_rather_than_served_blank():
    with pytest.raises(hints.HintNotAvailable):
        hints.hint_for(1, hints=["   ", "b", "c"], answer_text=ANSWER)


def test_available_rungs_reports_what_the_item_can_serve():
    assert hints.available_rungs(GOOD_HINTS) == [1, 2, 3]
    assert hints.available_rungs(GOOD_HINTS[:1]) == [1]
    assert hints.available_rungs([]) == []


def test_each_rung_carries_the_ladders_own_brief():
    """A hint written for the quiz is written to the same brief as one
    written for the loop, so the two teach the same way."""
    assert "focus question" in hints.rung_intent(1).lower()
    assert "passage" in hints.rung_intent(2).lower()
    assert "next step" in hints.rung_intent(3).lower()


# ── Nothing that states the answer is served (invariants 6 and 27) ──────────


def test_a_hint_that_states_the_answer_is_withheld():
    hint = hints.hint_for(
        1, hints=["The answer is Prophase I.", "b", "c"], answer_text=ANSWER
    )
    assert hint.withheld
    assert hint.text == hints.WITHHELD
    assert ANSWER.lower() not in hint.text.lower()


def test_a_withheld_hint_charges_no_help():
    """The student saw no help. Flooring their grade for a sentence we
    decided not to show them would be charging them for our own caution."""
    hint = hints.hint_for(
        1, hints=["It is Prophase I.", "b", "c"], answer_text=ANSWER
    )
    assert not hint.charges_help


def test_a_served_hint_does_charge_help():
    assert hints.hint_for(1, hints=GOOD_HINTS, answer_text=ANSWER).charges_help


def test_a_passage_that_happens_to_state_the_answer_is_withheld_too():
    """H2 points at the cited passage — but a passage that contains the
    answer is a reveal wearing a pointer's clothes."""
    hint = hints.hint_for(
        2, hints=GOOD_HINTS, answer_text=ANSWER,
        chunks=["Crossing over happens at chiasmata during Prophase I."],
    )
    assert hint.withheld


def test_h2_serves_the_cited_passage_when_it_gives_nothing_away():
    """Deterministic rather than written: the point of H2 is "look at THIS",
    and a model paraphrase of a passage is a different claim from it."""
    passage = "Homologous chromosomes pair along their length before they separate."
    hint = hints.hint_for(2, hints=GOOD_HINTS, answer_text=ANSWER, chunks=[passage])
    assert hint.source == "passage"
    assert hint.text == passage


def test_h2_falls_back_to_the_written_hint_with_no_passage():
    hint = hints.hint_for(2, hints=GOOD_HINTS, answer_text=ANSWER, chunks=[])
    assert hint.source == "written"
    assert hint.text == GOOD_HINTS[1]


def test_a_hint_naming_the_correct_option_is_withheld():
    """A multiple-choice item's key is its letter, and a hint that names it
    has answered the question."""
    hint = hints.hint_for(
        1, hints=["Option B is the one to look at.", "b", "c"],
        answer_text="Anaphase I", correct_option="B",
    )
    assert hint.withheld


def test_a_hint_naming_the_canonical_number_is_withheld():
    hint = hints.hint_for(
        1, hints=["Try halving it until you get 1.6.", "b", "c"],
        answer_text="1.6 pg", canonical_answer="1.6",
    )
    assert hint.withheld


# ── §21.1: every type's fixture, all three hints ────────────────────────────


def _answer_text(type_key: str) -> str:
    """Something that stands for the item's answer, per type, so the leak
    check has a reference to work against."""
    key = ITEMS[type_key]["key"]
    for field in ("model_answer", "fix_model", "reveal_text", "outcome", "held_belief"):
        if isinstance(key.get(field), str):
            return key[field]
    payload = ITEMS[type_key]["payload"]
    for field in ("options", "items", "blocks", "chips", "markers"):
        values = payload.get(field)
        if isinstance(values, list) and values and isinstance(values[0], str):
            return values[0]
    return payload["concept"]["name"]


@pytest.mark.parametrize("type_key", sorted(catalog.TYPE_KEYS))
def test_no_hint_on_any_type_ever_states_that_items_answer(type_key):
    """§21.1 Q4, for every type fixture: a hint that passes is checked, and a
    hint that would state the answer is withheld. Either way, the text the
    student sees never contains it."""
    answer = _answer_text(type_key)
    written = [
        "What is the first thing you need here?",
        "Look again at the part of the lecture this came from.",
        "What has to be true before the next step can happen?",
        answer,                      # a deliberately leaky fourth, for H3's slot
    ]
    for rung in hints.QUIZ_RUNGS:
        hint = hints.hint_for(rung, hints=written, answer_text=answer)
        verdict = leak.detect_leak(
            reference=answer, emitted=hint.text, rung=Rung(rung), final_answer=answer,
        )
        assert not verdict.leaked, f"{type_key} H{rung}: {hint.text!r}"


@pytest.mark.parametrize("type_key", sorted(catalog.TYPE_KEYS))
def test_a_hint_that_is_the_answer_is_caught_on_every_type(type_key):
    """The other half: the check actually fires. A test that only showed
    good hints passing would pass with the check removed."""
    answer = _answer_text(type_key)
    hint = hints.hint_for(1, hints=[answer, "b", "c"], answer_text=answer)
    assert hint.withheld, f"{type_key}: {answer!r} was served as a hint"


# ── The help floor (A99) ────────────────────────────────────────────────────


def test_the_floor_is_the_highest_rung_actually_served():
    assert hints.help_floor([1]) == 1
    assert hints.help_floor([1, 2, 3]) == 3
    assert hints.help_floor([3, 1]) == 3
    assert hints.help_floor([]) == 0


def test_a_correct_answer_after_a_hint_is_assisted_at_half_weight():
    """§21.1 Q4's third ask, measured through the real weight rule."""
    plain = Evidence(node_id="n1", channel="free_response", correct=True)
    helped = Evidence(node_id="n1", channel="free_response", correct=True,
                      max_rung=hints.help_floor([1]))
    assert evidence_weight(plain) == 1.0
    assert helped.assisted is True
    assert evidence_weight(helped) == pytest.approx(0.5)


def test_a_hint_floors_the_grade_through_the_evidence_mapping():
    """End to end: a served hint reaches the learner model as a halved
    observation, which is what makes taking one a real choice."""
    grade = graded(1.0)
    unhelped = map_answer(grade, ItemFacts(type_key="short", concept_node_id="n1"))
    helped = map_answer(
        grade, ItemFacts(type_key="short", concept_node_id="n1",
                         max_rung=hints.help_floor([1, 2])),
    )
    assert unhelped.evidence[0].weight == 1.0
    assert helped.evidence[0].weight == pytest.approx(0.5)
    assert helped.evidence[0].max_rung == 2


def test_the_quiz_never_floors_a_grade_at_a_no_credit_rung():
    """H4 and above are "no upward credit" (§3.3). The quiz cannot serve
    them, so a quiz answer can never be worth zero for help alone — which is
    what keeps a hint a cost rather than a punishment."""
    from learning.params import RUNG_NO_CREDIT_MIN

    assert hints.MAX_QUIZ_RUNG < RUNG_NO_CREDIT_MIN
    floored = Evidence(node_id="n1", channel="free_response", correct=True,
                       max_rung=hints.MAX_QUIZ_RUNG)
    assert evidence_weight(floored) > 0


# ── It is the loop's ladder, not a second one ───────────────────────────────


def test_the_hints_run_no_model_and_write_nothing():
    """Spec §19.4 Q4: a quiz-scoped leak-checked hint endpoint over the
    loop's ladder — not a hint agent, and not a second help ledger."""
    import ast
    import pathlib

    source = (pathlib.Path(__file__).resolve().parents[1] / "services" / "quiz_v2"
              / "hints.py").read_text(encoding="utf-8")
    modules = {
        node.module for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.ImportFrom) and node.module
    }
    assert not any(m.startswith(("agents", "db.")) for m in modules)
    assert "Agent(" not in source


def test_the_rung_cap_is_the_loops_own_assisted_band():
    """Not a number chosen here: H1..H3 is exactly the band the loop already
    calls "assisted", and the quiz stopping there is the same decision."""
    from learning.params import RUNG_ASSISTED_MAX, RUNG_ASSISTED_MIN

    assert hints.MAX_QUIZ_RUNG == RUNG_ASSISTED_MAX
    assert min(hints.QUIZ_RUNGS) == RUNG_ASSISTED_MIN
