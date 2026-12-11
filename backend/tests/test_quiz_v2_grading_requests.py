"""What the rubric grader is asked about each written part (spec §5.3).

Found with the real grader. `finish_grade` built its request from names no
type uses: a rubric line's sentence was read from `text` (the types call
it `criterion`), and the student's words were taken from `text` or, failing
that, from the whole answer printed as a dict. Every explain, scenario and
dialogue answer, a flaw's fix, a case study's written part and a
near-miss blank came back "we couldn't check this one" without a grader
being asked.

Each test here uses a type's real fixture key and a real answer shape, so
a request that cannot be built from them fails here and not in front of a
student.
"""

from __future__ import annotations

import pytest

from quiz_v2_fixtures import ITEMS
from services.quiz_v2 import grading
from services.quiz_v2.grading import ai
from services.quiz_v2.grading.result import CORRECT, PARTIAL, UNGRADED, WRONG


def item(type_key: str) -> dict:
    return {"id": "qi_1", "type": type_key, "payload": ITEMS[type_key]["payload"]}


def pending(type_key: str, answer: dict):
    """The provisional grade and the request for its first pending part."""
    fixture = ITEMS[type_key]
    first = grading.grade(type_key, fixture["payload"], fixture["key"], answer)
    assert first.needs_ai, f"{type_key}: nothing was left for the grader"
    marks = {part.label: part for part in first.parts}
    label = first.needs_ai[0]
    return first, ai.request_for(item(type_key), fixture["key"], answer, marks[label])


# ── every written type yields a rubric and the student's own words ──────────


@pytest.mark.parametrize("type_key", ["explain", "scenario"])
def test_a_weighted_rubric_is_read(type_key):
    _, request = pending(type_key, ITEMS[type_key]["right"])
    rubric = ITEMS[type_key]["key"]["rubric"]
    assert [(c.id, c.text, c.weight) for c in request.criteria] == [
        (line["id"], line["criterion"], line["weight"]) for line in rubric]
    assert request.student_text == ITEMS[type_key]["right"]["text"]
    assert request.model_answer == ITEMS[type_key]["key"]["model_answer"]


def test_a_short_answer_with_no_rubric_lines_is_still_gradable():
    answer = {"text": "The chromosomes swap pieces and line up at random."}
    _, request = pending("short", answer)
    assert request.criteria, "no rubric: the answer could never be checked"
    assert request.student_text == answer["text"]


def test_a_dialogue_is_graded_on_the_students_turns_only():
    answer = ITEMS["dialogue"]["right"]
    _, request = pending("dialogue", answer)
    said = [turn["text"] for turn in answer["transcript"] if turn["speaker"] == "student"]
    assert request.student_text == "\n".join(said)
    assert "persona" not in request.student_text
    assert [c.text for c in request.criteria] == [
        line["criterion"] for line in ITEMS["dialogue"]["key"]["rubric"]]
    # The classmate's belief is context for the grader, in the prompt.
    assert ITEMS["dialogue"]["key"]["held_belief"] in request.prompt


def test_a_flaws_fix_is_graded_against_the_model_fix():
    answer = ITEMS["flaw"]["right"]
    _, request = pending("flaw", answer)
    key, payload = ITEMS["flaw"]["key"], ITEMS["flaw"]["payload"]
    assert request.label == "Fix"
    assert request.student_text == answer["fix"]
    assert request.model_answer == key["fix_model"]
    assert request.criteria
    assert payload["lines"][key["wrong_line"]] in request.prompt


def test_a_case_studys_written_part_is_graded_on_that_parts_words():
    answer = {"parts": {"0": 0, "1": "An extra copy of chromosome 21"}}
    first, request = pending("case", answer)
    assert request.student_text == "An extra copy of chromosome 21"
    assert request.model_answer == ITEMS["case"]["key"]["parts"][1]["model_answer"]
    assert request.criteria
    assert ITEMS["case"]["payload"]["stem"] in request.prompt


def test_a_case_answer_with_parsed_integer_keys_is_read_too():
    fixture = ITEMS["case"]
    first = grading.grade("case", fixture["payload"], fixture["key"],
                          {"parts": {"0": 0, "1": "Three copies of 21"}})
    mark = next(part for part in first.parts if part.correct is None)
    request = ai.request_for(item("case"), fixture["key"],
                             {"parts": {0: 0, 1: "Three copies of 21"}}, mark)
    assert request.student_text == "Three copies of 21"


def test_a_near_miss_blank_is_graded_alone_with_every_accepted_phrasing():
    answer = {"blanks": {"phase": "Prophase I", "structure": "the crossover point"}}
    first, request = pending("fill", answer)
    assert request.label == "structure"
    assert request.student_text == "the crossover point"
    accepted = ITEMS["fill"]["key"]["blanks"]["structure"]["accepted"]
    assert all(word in request.criteria[0].text for word in accepted)
    assert "_____" in request.prompt


def test_the_students_words_never_include_the_answer_dict():
    """The old fallback printed the whole answer as a string."""
    for type_key, answer in (("flaw", ITEMS["flaw"]["right"]),
                             ("dialogue", ITEMS["dialogue"]["right"])):
        _, request = pending(type_key, answer)
        assert "{" not in request.student_text


# ── the pass itself ─────────────────────────────────────────────────────────


@pytest.fixture
def grader(monkeypatch):
    """Records what the grader was asked and answers as told."""
    asked: list[ai.RubricRequest] = []
    state = {"met": True, "decided": True}

    async def grade_rubric(request, deps):
        asked.append(request)
        if not state["decided"]:
            return ai.RubricVerdict(False, reason=ai.TIMEOUT)
        met = {c.id: state["met"] for c in request.criteria}
        return ai.RubricVerdict(True, credit=ai.credit_for(request.criteria, met), met=met)

    monkeypatch.setattr(ai, "grade_rubric", grade_rubric)
    return asked, state


def finish(type_key: str, answer: dict):
    fixture = ITEMS[type_key]
    first = grading.grade(type_key, fixture["payload"], fixture["key"], answer)
    return ai.finish_grade(item(type_key), fixture["key"], answer, first, user_id="u1")


@pytest.mark.parametrize("type_key", ["explain", "scenario", "dialogue", "flaw"])
def test_a_written_answer_the_grader_accepts_is_correct(grader, type_key):
    asked, _ = grader
    assert finish(type_key, ITEMS[type_key]["right"]).outcome == CORRECT
    assert len(asked) == 1


@pytest.mark.parametrize("type_key", ["explain", "scenario", "dialogue"])
def test_a_written_answer_the_grader_rejects_is_wrong(grader, type_key):
    _, state = grader
    state["met"] = False
    assert finish(type_key, ITEMS[type_key]["right"]).outcome == WRONG


def test_a_right_line_with_a_rejected_fix_is_half_right(grader):
    _, state = grader
    state["met"] = False
    assert finish("flaw", ITEMS["flaw"]["right"]).outcome == PARTIAL


def test_a_grader_that_cannot_decide_leaves_it_unchecked(grader):
    _, state = grader
    state["decided"] = False
    assert finish("explain", ITEMS["explain"]["right"]).outcome == UNGRADED


def test_a_written_part_left_empty_is_wrong_without_a_call(grader):
    """An empty part is not uncheckable. It was sent as the printed dict."""
    asked, _ = grader
    done = finish("case", {"parts": {"0": 0}})
    assert asked == []
    assert done.outcome == PARTIAL
    assert done.is_final
