"""What formats this student is good at (plan Phase 2 step 20b; spec
§19.2.3, §19.4 Q6, §21.1 "Q6 format profile").

The thing worth getting right is WHICH attempts count. A second attempt on a
revealed item measures memory of the reveal; a hinted answer measures the
hint. Counting either would make a student look better at a format than they
are, and the planner would then stop giving them practice at it.
"""
from __future__ import annotations

import pytest

from learning.format_profile import (
    FORMAT_FAMILIES,
    MIN_ATTEMPTS,
    STRONG_AT,
    WEAK_AT,
    brief_line,
    by_family,
    planner_preferences,
    profile,
)


def row(surface: str, correct: bool, **kw) -> dict:
    base = {
        "id": kw.pop("id", f"{surface}-{correct}-{len(kw)}"),
        "question_hash": kw.pop("question_hash", None) or f"qh-{surface}-{id(kw)}",
        "surface_type": surface,
        "correct": correct,
        "created_at": kw.pop("created_at", "2026-12-01T00:00:00Z"),
    }
    base.update(kw)
    return base


def rows_for(surface: str, right: int, wrong: int, **kw) -> list[dict]:
    out = []
    for i in range(right):
        out.append(row(surface, True, question_hash=f"{surface}-r{i}", **kw))
    for i in range(wrong):
        out.append(row(surface, False, question_hash=f"{surface}-w{i}", **kw))
    return out


# ── Which attempts count ────────────────────────────────────────────────────


def test_only_the_first_attempt_at_a_question_counts():
    """A second attempt on a revealed item measures memory of the reveal."""
    rows = [
        row("mc", False, question_hash="qh1", created_at="2026-12-01T10:00:00Z"),
        row("mc", True, question_hash="qh1", created_at="2026-12-01T10:05:00Z"),
    ]
    stats = profile(rows)
    assert stats["mc"].attempts == 1
    assert stats["mc"].correct == 0


def test_an_assisted_answer_does_not_count():
    """It measures the hint."""
    rows = [
        row("short", True, question_hash="qh1", assisted=True, max_rung=1),
        row("short", True, question_hash="qh2"),
    ]
    assert profile(rows)["short"].attempts == 1


def test_a_hinted_answer_does_not_count_even_without_the_assisted_flag():
    rows = [row("short", True, question_hash="qh1", max_rung=2)]
    assert "short" not in profile(rows)


def test_a_same_session_recheck_does_not_count():
    """Try again is a re-check, not an independent attempt."""
    rows = [row("calc", True, question_hash="qh1", same_session_recheck=True)]
    assert "calc" not in profile(rows)


def test_rows_with_no_surface_are_skipped():
    """Every row the loop itself writes has none — this is a report about
    QUIZ formats."""
    rows = [{"id": "a", "question_hash": "qh1", "correct": True, "surface_type": None}]
    assert profile(rows) == {}


def test_nothing_answered_is_no_profile():
    assert profile([]) == {}


# ── The numbers ─────────────────────────────────────────────────────────────


def test_accuracy_is_right_over_attempted():
    stats = profile(rows_for("mc", right=3, wrong=1))
    assert stats["mc"].attempts == 4
    assert stats["mc"].accuracy == pytest.approx(0.75)


def test_a_format_with_too_few_attempts_is_not_meaningful():
    """One answer is not a finding. "0% at transfer" from a single question
    would be both wrong and discouraging."""
    thin = profile(rows_for("scenario", right=0, wrong=1))["scenario"]
    assert not thin.meaningful

    enough = profile(rows_for("scenario", right=0, wrong=MIN_ATTEMPTS))["scenario"]
    assert enough.meaningful


def test_calibration_is_the_gap_between_stated_confidence_and_outcome():
    """A student who was sure and wrong is badly calibrated; one who was
    sure and right is well calibrated."""
    sure_and_right = profile([row("mc", True, question_hash="a", student_confidence=1.0)])
    sure_and_wrong = profile([row("mc", False, question_hash="b", student_confidence=1.0)])
    assert sure_and_right["mc"].calibration_error == pytest.approx(0.0)
    assert sure_and_wrong["mc"].calibration_error == pytest.approx(1.0)


def test_calibration_is_none_when_no_confidence_was_stated():
    assert profile(rows_for("mc", 2, 2))["mc"].calibration_error is None


# ── Families ────────────────────────────────────────────────────────────────


def test_every_family_names_real_type_keys():
    from services.quiz_v2.catalog import TYPE_KEYS

    named = [k for keys in FORMAT_FAMILIES.values() for k in keys]
    assert set(named) == set(TYPE_KEYS)
    assert len(named) == len(set(named)), "a type is in two families"


def test_a_family_rolls_up_its_members():
    """A student rarely answers enough `sketch` items for `sketch` alone to
    mean anything; "visual" does."""
    rows = rows_for("sketch", 1, 1) + rows_for("sort", 2, 0) + rows_for("label", 1, 1)
    families = by_family(profile(rows))
    assert families["visual"].attempts == 6
    assert families["visual"].correct == 4


def test_a_family_nobody_answered_is_absent():
    assert "quantitative" not in by_family(profile(rows_for("mc", 2, 2)))


# ── The brief line ──────────────────────────────────────────────────────────


def test_the_brief_names_a_strength_and_a_weakness():
    rows = rows_for("mc", 8, 0) + rows_for("scenario", 0, 6)
    line = brief_line(profile(rows))
    assert "strong at recall" in line
    assert "weak at exam" in line


def test_the_brief_says_nothing_when_the_student_is_simply_fine():
    """A brief has a hard character budget, and a sentence about formats is
    worth its space only when it would change how the Tutor teaches."""
    middling = rows_for("mc", 4, 3)      # ~57%, between the two thresholds
    assert brief_line(profile(middling)) == ""


def test_the_brief_says_nothing_from_too_few_attempts():
    assert brief_line(profile(rows_for("mc", 1, 1))) == ""


def test_the_brief_is_short_enough_to_be_worth_its_space():
    from learning.params import LEARNER_BRIEF_MAX_CHARS

    rows = rows_for("mc", 8, 0) + rows_for("scenario", 0, 6)
    assert len(brief_line(profile(rows))) < LEARNER_BRIEF_MAX_CHARS // 10


def test_the_thresholds_leave_a_middle_where_nothing_is_said():
    assert WEAK_AT < STRONG_AT


# ── The planner nudge ───────────────────────────────────────────────────────


def test_a_format_the_student_is_weak_at_is_nudged_up_not_down():
    """The opposite of a recommendation engine, and the right way round for a
    study tool: the quiz's job is to move mastery, and practising what you
    are already good at moves none."""
    rows = rows_for("scenario", 0, 6) + rows_for("mc", 6, 0)
    preferences = planner_preferences(profile(rows))
    assert preferences["scenario"] > 0
    assert preferences["mc"] < 0


def test_a_format_the_student_is_even_at_is_not_nudged():
    preferences = planner_preferences(profile(rows_for("mc", 3, 3)))
    assert preferences["mc"] == pytest.approx(0.0)


def test_the_nudge_is_bounded():
    rows = rows_for("scenario", 0, 8) + rows_for("mc", 8, 0)
    preferences = planner_preferences(profile(rows), nudge=0.2)
    assert all(abs(v) <= 0.2 for v in preferences.values())


def test_a_format_with_too_few_attempts_is_not_nudged():
    assert planner_preferences(profile(rows_for("mc", 1, 1))) == {}


def test_the_nudge_reaches_the_planner_without_adding_a_type():
    """Spec §6.3: learned preferences reorder INSIDE the selected set. The
    picker is the student's."""
    from services.quiz_v2.fit import Material
    from services.quiz_v2.planner import ConceptNeed, plan_session

    rows = rows_for("scenario", 0, 8)
    plan = plan_session(
        [ConceptNeed("n1", "Meiosis", mastery=0.4, material=Material())],
        length="quick", preset="custom", selected_types=["mc", "tf"],
        preferences=planner_preferences(profile(rows)),
    )
    assert {i.type_key for i in plan.items} <= {"mc", "tf"}


# ── It never steers the grader ──────────────────────────────────────────────


def test_the_profile_never_reaches_the_grader():
    """Invariant 8 extends to facts ABOUT the student: a grader told "this
    student is weak at transfer" would mark a transfer answer differently,
    and the measurement would stop measuring."""
    import pathlib

    grader = (pathlib.Path(__file__).resolve().parents[1]
              / "agents" / "grader.py").read_text(encoding="utf-8")
    assert "format_profile" not in grader


def test_the_profile_is_pure():
    """Listed in the invariant suite's PURE_MODULES: rows in, numbers out."""
    import ast
    import pathlib

    source = (pathlib.Path(__file__).resolve().parents[1]
              / "learning" / "format_profile.py").read_text(encoding="utf-8")
    modules = {
        node.module for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.ImportFrom) and node.module
    }
    assert not any(m.startswith(("db.", "services.", "agents")) for m in modules)
