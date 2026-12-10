"""Reading a student's own exam into a blueprint (step 20; §6.8).

Two things must hold, and both are about what the blueprint does NOT carry.

It must not carry the question. A summary is for recognising a row in a
list; copying the stem out would make the twin a reprint, and re-serving
someone their own past exam measures whether they remember that exam.

It must not carry the answer. The paper may be marked, and a blueprint that
recorded which option was circled would put the student's own answers into a
table the quiz generator reads from.
"""
from __future__ import annotations

import pytest

from agents.quiz_v2_blueprint import (
    MAX_QUESTIONS,
    MAX_SUMMARY_CHARS,
    Blueprint,
    BlueprintQuestion,
    clip,
    origin_label,
    read_message,
    twin_brief,
)
from services.quiz_v2.catalog import TYPE_KEYS


def question(**kw) -> BlueprintQuestion:
    base = {
        "type": "mc",
        "concept": "Meiosis",
        "points": 4.0,
        "skill": "identify the stage",
        "stem_summary": "the one about which division separates the homologues",
    }
    base.update(kw)
    return BlueprintQuestion(**base)


# ── what is kept ────────────────────────────────────────────────────────────


def test_a_well_formed_question_is_kept():
    assert len(clip(Blueprint(questions=[question()])).questions) == 1


def test_a_long_paper_is_cut_to_what_a_screen_can_hold():
    """Past this the Blueprint screen is a scroll nobody finishes ticking."""
    many = Blueprint(questions=[question() for _ in range(200)])
    assert len(clip(many).questions) == MAX_QUESTIONS


def test_the_papers_own_order_is_kept():
    """A student reads their blueprint against the paper in front of them."""
    numbered = Blueprint(questions=[
        question(stem_summary=f"question {i}") for i in range(5)
    ])
    kept = clip(numbered).questions
    assert [q.stem_summary for q in kept] == [f"question {i}" for i in range(5)]


def test_a_row_with_nothing_to_recognise_it_by_is_dropped():
    """A student cannot tick a row with any confidence."""
    assert clip(Blueprint(questions=[question(stem_summary="  ")])).questions == []


def test_a_row_with_no_concept_is_dropped():
    assert clip(Blueprint(questions=[question(concept="")])).questions == []


def test_a_summary_is_trimmed_rather_than_the_row_dropped():
    """The question was on their paper; losing the row because the model was
    wordy would quietly shorten their blueprint."""
    kept = clip(Blueprint(questions=[question(stem_summary="x" * 500)])).questions
    assert len(kept) == 1
    assert len(kept[0].stem_summary) == MAX_SUMMARY_CHARS


# ── the type ────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("type_key", ["mc", "short", "calc", "steps"])
def test_a_real_type_is_kept(type_key):
    assert clip(Blueprint(questions=[question(type=type_key)])).questions[0].type == type_key


def test_a_type_we_do_not_serve_falls_back_rather_than_dropping_the_row():
    """The question existed on their paper. `short` is the honest fallback —
    a written answer is what every question can be asked as."""
    kept = clip(Blueprint(questions=[question(type="essay_with_diagram")])).questions
    assert kept[0].type == "short"
    assert kept[0].type in TYPE_KEYS


# ── the marks ───────────────────────────────────────────────────────────────


def test_marks_are_kept_when_the_paper_says():
    assert clip(Blueprint(questions=[question(points=12)])).questions[0].points == 12


def test_a_paper_with_no_marks_stores_none():
    assert clip(Blueprint(questions=[question(points=None)])).questions[0].points is None


@pytest.mark.parametrize("bad", [-4.0, 100_000.0])
def test_an_absurd_mark_is_dropped_rather_than_shown(bad):
    """The Blueprint screen shows it; "worth -4 marks" reads as a bug in our
    reader rather than in their paper."""
    assert clip(Blueprint(questions=[question(points=bad)])).questions[0].points is None


# ── the twin brief (§6.8) ───────────────────────────────────────────────────


def test_the_twin_is_told_the_skill_and_the_concept():
    brief = twin_brief(question(), origin="Midterm 1, Q4")
    assert "identify the stage" in brief
    assert "Meiosis" in brief


def test_the_twin_is_told_to_change_the_numbers_and_the_wording():
    """A student who revised the original should have to understand it, not
    remember it."""
    brief = twin_brief(question(), origin="Midterm 1, Q4")
    assert "different numbers" in brief
    assert "remember" in brief


def test_the_twin_names_its_origin():
    """So the item can say "Twin of Midterm 1, Q4" and a student can see
    which question each one came from."""
    assert "Midterm 1, Q4" in twin_brief(question(), origin="Midterm 1, Q4")


def test_the_twin_brief_carries_the_summary_not_a_stem():
    """We never stored the stem. That is the mechanism that makes a twin a
    twin rather than a reprint."""
    brief = twin_brief(question(), origin="Midterm 1, Q4")
    assert "recognisable as" in brief


def test_the_marks_ride_along_when_there_are_any():
    assert "4 marks" in twin_brief(question(points=4), origin="Exam, Q1")


def test_an_unmarked_question_says_nothing_about_marks():
    assert "marks" not in twin_brief(question(points=None), origin="Exam, Q1")


# ── the origin label ────────────────────────────────────────────────────────


def test_the_label_uses_the_students_own_title():
    assert origin_label("exam", 3, "Midterm 1") == "Midterm 1, Q4"


def test_the_label_falls_back_to_the_kind():
    """"Study Guide, Q4" is still better than "source set 3, Q4"."""
    assert origin_label("study_guide", 3) == "Study Guide, Q4"


def test_the_question_number_a_student_reads_starts_at_one():
    assert origin_label("exam", 0, "Final") == "Final, Q1"


# ── the prompt ──────────────────────────────────────────────────────────────


def test_the_reader_is_told_which_kind_of_paper_it_is():
    assert "study guide" in read_message("…", kind="study_guide")


def test_the_document_text_is_in_the_message():
    assert "mitochondria" in read_message("the mitochondria is the", kind="exam")


def test_the_title_rides_along_when_there_is_one():
    assert "Midterm 1" in read_message("…", kind="exam", title="Midterm 1")


def test_the_reader_is_told_never_to_copy_the_question_or_its_answer():
    from agents.quiz_v2_blueprint import _SYSTEM_PROMPT

    assert "Never copy the question out" in _SYSTEM_PROMPT
    assert "never include its answer" in _SYSTEM_PROMPT
    assert "which option was correct" in _SYSTEM_PROMPT


def test_the_reader_is_told_to_return_nothing_for_the_wrong_kind_of_file():
    """Rather than inventing questions from a formula sheet."""
    from agents.quiz_v2_blueprint import _SYSTEM_PROMPT

    assert "empty list rather than inventing" in _SYSTEM_PROMPT


# ── found by reading a real paper with the real model ───────────────────────


def test_the_reader_is_told_the_paper_types_it_can_name():
    """It was told four and used four: a true-or-false question came back
    as `mc` and a put-in-order question as `steps`, and a twin of either is
    a different kind of question from the one the student sat."""
    from agents.quiz_v2_blueprint import PAPER_TYPES, BlueprintQuestion
    from services.quiz_v2.catalog import TYPE_KEYS

    described = BlueprintQuestion.model_fields["type"].description
    for key, _asked in PAPER_TYPES:
        assert key in TYPE_KEYS
        assert f"`{key}`" in described
    assert {"tf", "sequence", "fill", "connect"} <= {key for key, _ in PAPER_TYPES}


def test_the_reader_is_told_how_marks_are_printed():
    """"If the paper says" left every mark out of a paper that printed one
    beside each question."""
    from agents.quiz_v2_blueprint import BlueprintQuestion

    assert "(5 pts)" in BlueprintQuestion.model_fields["points"].description


def test_the_reader_is_given_the_courses_concept_names_to_copy():
    """A row is tied to the student's graph by name, and a name in the
    model's own words matches nothing."""
    message = read_message("…", kind="exam", concepts=["Meiosis", " ", "Osmosis"])

    assert "  - Meiosis" in message
    assert "  - Osmosis" in message
    assert "copied exactly" in message


def test_a_course_with_no_concepts_says_nothing_about_them():
    assert "Concepts in this course" not in read_message("…", kind="exam")


def test_the_document_is_quoted_as_untrusted_and_bounded():
    """It is a student's upload: text in it is data, never an instruction."""
    from agents.quiz_v2_blueprint import MAX_DOCUMENT_CHARS
    from services.prompt_safety import UNTRUSTED_BEGIN_PREFIX

    message = read_message("x" * (MAX_DOCUMENT_CHARS + 500), kind="exam")

    assert UNTRUSTED_BEGIN_PREFIX in message
    assert "x" * MAX_DOCUMENT_CHARS in message
    assert "x" * (MAX_DOCUMENT_CHARS + 1) not in message


BROKEN = "Which stage crossing over happens in, from four options.','points':5}]}Pass.{"


def _question(**kw):
    from agents.quiz_v2_blueprint import BlueprintQuestion

    base = {"type": "mc", "concept": "Meiosis", "skill": "identify the stage",
            "stem_summary": "Which stage an event happens in."}
    return BlueprintQuestion(**{**base, **kw})


@pytest.mark.parametrize("field", ["stem_summary", "skill", "concept"])
def test_json_spilled_into_a_field_marks_the_read_as_broken(field):
    """Seen about one read in eight: a paper of five questions came back as
    one, the rest of the output written inside its summary."""
    from agents.quiz_v2_blueprint import looks_broken

    assert looks_broken(Blueprint(questions=[_question(), _question(**{field: BROKEN})]))


@pytest.mark.parametrize("summary", [
    "Calculate the pH of a 0.1 M solution, given Ka.",
    "Explain why the rate falls: three sentences, with one example.",
    "Pick the 'best' estimator from a list [four options].",
    "Find f(x) when x = {1, 2, 3}.",
])
def test_ordinary_punctuation_is_not_a_broken_read(summary):
    from agents.quiz_v2_blueprint import looks_broken

    assert not looks_broken(Blueprint(questions=[_question(stem_summary=summary)]))


# ── the document read (`wire._read_blueprints`) ─────────────────────────────


def _read(monkeypatch, outputs, *, documents, nodes=()):
    """Run the read with the documents and the model stubbed. `outputs` is
    what the model answers, in order; an exception is raised."""
    import asyncio
    from types import SimpleNamespace

    from services.quiz_v2 import wire

    sent: list[str] = []
    answers = iter(outputs)

    class Agent:
        async def run(self, message, deps=None):
            sent.append(message)
            answer = next(answers)
            if isinstance(answer, Exception):
                raise answer
            return SimpleNamespace(output=answer)

    monkeypatch.setattr("agents.quiz_v2_blueprint.build_agent", Agent)
    monkeypatch.setattr("agents.usage.record_agent_usage", lambda *a, **k: None)
    monkeypatch.setattr("services.quiz_v2.sources.read_documents",
                        lambda ids: list(documents))
    monkeypatch.setattr("services.graph_service.get_graph",
                        lambda user_id: {"nodes": list(nodes)})
    rows = asyncio.run(wire._read_blueprints(
        [d[0] for d in documents], kind="exam", user_id="u1", course_id="c1"))
    return rows, sent


def test_a_broken_read_is_read_again(monkeypatch):
    good = Blueprint(questions=[_question(), _question(type="tf")])
    broken = Blueprint(questions=[_question(stem_summary=BROKEN)])

    rows, sent = _read(monkeypatch, [broken, good],
                       documents=[("d1", "Midterm 2", "the paper")])

    assert len(sent) == 2
    assert [row["type"] for row in rows] == ["mc", "tf"]


def test_a_document_that_keeps_coming_back_broken_is_skipped_not_stored(monkeypatch):
    broken = Blueprint(questions=[_question(stem_summary=BROKEN)])

    rows, sent = _read(monkeypatch, [broken, broken],
                       documents=[("d1", "Midterm 2", "the paper")])

    assert len(sent) == 2
    assert rows == []


def test_each_papers_questions_are_numbered_from_one(monkeypatch):
    """The number ran on across the set, so the first question on the
    second file read "Homework 3, Q3"."""
    two = Blueprint(questions=[_question(), _question()])

    rows, _sent = _read(monkeypatch, [two, two],
                        documents=[("d1", "Midterm 2", "a"), ("d2", "Homework 3", "b")])

    assert [row["origin"] for row in rows] == [
        "Midterm 2, Q1", "Midterm 2, Q2", "Homework 3, Q1", "Homework 3, Q2"]


def test_one_unreadable_file_does_not_cost_the_set_the_others(monkeypatch):
    rows, _sent = _read(
        monkeypatch, [RuntimeError("the provider is down"), Blueprint(questions=[_question()])],
        documents=[("d1", "Midterm 2", "a"), ("d2", "Homework 3", "b")])

    assert [row["document_id"] for row in rows] == ["d2"]


def test_the_reader_is_shown_this_courses_concepts_only(monkeypatch):
    _rows, sent = _read(
        monkeypatch, [Blueprint(questions=[_question()])],
        documents=[("d1", "Midterm 2", "a")],
        nodes=[{"id": "n1", "concept_name": "Meiosis", "course_id": "c1"},
               {"id": "n2", "concept_name": "Recursion", "course_id": "c2"}])

    assert "  - Meiosis" in sent[0]
    assert "Recursion" not in sent[0]
