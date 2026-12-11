"""Graph Mode's By exam day lens (services/graph_mode/exams.py).

``now`` is always passed in, so nothing here reads the clock.
"""

from __future__ import annotations

from datetime import date, datetime

from services.graph_mode.exams import MIN_SLIP, exam_slips, exams_from
from services.graph_mode.model import build_model

NOW = datetime(2026, 12, 3, 12, 0, 0)
COURSES = [{"course_id": "c1", "course_name": "Biology"}, {"course_id": "c2", "course_name": "Chemistry"}]


def node(id, p, ago=None, course="c1"):
    # The one skill ladder (services/graph_mode/skill.py): 30% and 80%.
    tier = "mastered" if p >= 0.8 else "learning" if p >= 0.3 else "struggling" if p > 0 else "unexplored"
    n = {"id": id, "name": id, "course_id": course, "color": "#fff", "mastery_score": p, "mastery_tier": tier}
    if ago is not None:
        n["last_studied_at"] = _days_before(ago)
    return n


def _days_before(ago):
    return datetime.fromordinal(date(2026, 12, 3).toordinal() - ago).strftime("%Y-%m-%dT12:00:00Z")


def asg(id, title, due, typ="exam", **kw):
    return {"id": id, "title": title, "due_date": due, "assignment_type": typ, **kw}


def model(nodes):
    return build_model(nodes, [], NOW)


M = model([node("a", 0.6, 10), node("b", 0.5, 6), node("c", 0.9, 5), node("x", 0.6, 3, course="c2")])


def exams(rows, coverage=None, m=M, courses=COURSES):
    return exams_from(rows, courses, m, coverage, NOW)


# --- which assignments are exams --------------------------------------------


def test_exam_by_type_or_by_title():
    out = exams([
        asg("1", "Quiz thing", "2026-12-10", "exam", course_id="c1"),
        asg("2", "Midterm", "2026-12-11", "other", course_id="c1"),
        asg("3", "Final", "2026-12-12", "other", course_id="c1"),
        asg("4", "Biology Exam 2", "2026-12-13", "homework", course_id="c1"),
    ])
    assert [e.id for e in out] == ["1", "2", "3", "4"]


def test_not_exams():
    out = exams([
        asg("1", "HW 3", "2026-12-10", "homework", course_id="c1"),
        asg("2", "Final draft of essay", "2026-12-10", "other", course_id="c1"),
        asg("3", "Lab report", "2026-12-10", "lab", course_id="c1"),
    ])
    assert out == []


def test_row_without_a_due_date_is_skipped():
    assert exams([asg("1", "Midterm", None, course_id="c1"), asg("2", "Midterm", "", course_id="c1")]) == []


def test_unparseable_due_date_is_skipped():
    assert exams([asg("1", "Midterm", "someday", course_id="c1")]) == []


# --- dates ------------------------------------------------------------------


def test_today_counts_and_yesterday_does_not():
    out = exams([asg("t", "Exam", "2026-12-03", course_id="c1"), asg("y", "Exam", "2026-12-02", course_id="c1")])
    assert [(e.id, e.days) for e in out] == [("t", 0)]


def test_days_are_whole_calendar_days():
    (e,) = exams([asg("1", "Exam", "2026-12-13", course_id="c1")])
    assert e.days == 10 and e.due == date(2026, 12, 13)


def test_date_only_due_is_a_local_calendar_day():
    (e,) = exams([asg("1", "Exam", "2026-12-04", course_id="c1")])
    assert e.days == 1


def test_due_date_with_a_time_part_uses_its_date():
    (e,) = exams([asg("1", "Exam", "2026-12-13T00:00:00", course_id="c1")])
    assert e.days == 10


def test_soonest_first_then_by_title():
    out = exams([
        asg("1", "Zed", "2026-12-10", course_id="c1"),
        asg("2", "Alpha", "2026-12-10", course_id="c1"),
        asg("3", "Mid", "2026-12-05", course_id="c1"),
    ])
    assert [e.id for e in out] == ["3", "2", "1"]


# --- which course -----------------------------------------------------------


def test_matched_by_course_id_else_by_name():
    out = exams([
        asg("1", "Exam", "2026-12-10", course_id="c2"),
        asg("2", "Exam", "2026-12-11", course_name="Biology"),
    ])
    assert [(e.id, e.course_id) for e in out] == [("1", "c2"), ("2", "c1")]


def test_unknown_course_is_skipped_and_an_id_wins_over_a_name():
    assert exams([asg("1", "Exam", "2026-12-10", course_id="zz")]) == []
    assert exams([asg("1", "Exam", "2026-12-10", course_id="zz", course_name="Biology")]) == []
    assert exams([asg("1", "Exam", "2026-12-10", course_name="History")]) == []
    assert exams([asg("1", "Exam", "2026-12-10")]) == []


# --- coverage ---------------------------------------------------------------


def test_with_no_checklist_the_whole_course_counts():
    (e,) = exams([asg("1", "Exam", "2026-12-10", course_id="c1")])
    assert e.coverage == "course" and e.concept_ids == ["a", "b", "c"]


def test_checklist_topics_narrow_the_exam_to_their_concepts():
    (e,) = exams([asg("1", "Exam", "2026-12-10", course_id="c1")], {"1": {"b", "a"}})
    assert e.coverage == "topics" and e.concept_ids == ["a", "b"]


def test_checklist_ids_without_a_concept_are_dropped():
    (e,) = exams([asg("1", "Exam", "2026-12-10", course_id="c1")], {"1": {"a", "ghost"}})
    assert e.coverage == "topics" and e.concept_ids == ["a"]


def test_a_checklist_with_nothing_usable_falls_back_to_the_course():
    (e,) = exams([asg("1", "Exam", "2026-12-10", course_id="c1")], {"1": {"ghost"}})
    assert e.coverage == "course" and e.concept_ids == ["a", "b", "c"]
    (e,) = exams([asg("1", "Exam", "2026-12-10", course_id="c1")], {"1": set()})
    assert e.coverage == "course"


def test_coverage_is_per_exam():
    out = exams(
        [asg("1", "Exam", "2026-12-10", course_id="c1"), asg("2", "Exam", "2026-12-11", course_id="c1")],
        {"1": {"a"}},
    )
    assert [(e.id, e.coverage) for e in out] == [("1", "topics"), ("2", "course")]


def test_a_course_with_no_concepts_has_an_empty_whole_course_list():
    (e,) = exams([asg("1", "Exam", "2026-12-10", course_id="c1")], m=model([]))
    assert e.coverage == "course" and e.concept_ids == []


# --- slips ------------------------------------------------------------------


def exam_for(ids, days, m=M):
    from services.graph_mode.exams import Exam

    return Exam(id="e", title="E", course_id="c1", due=date(2026, 12, 3), days=days,
                concept_ids=ids, coverage="topics")


def test_slips_are_ranked_by_how_far_they_fall():
    rows = exam_slips(M, exam_for(["a", "b", "c"], 10))
    assert [r.concept.id for r in rows] == ["b", "a", "c"]
    drops = [r.now - r.then for r in rows]
    assert drops == sorted(drops, reverse=True)
    assert all(r.then < r.now for r in rows)


def test_slips_cover_only_the_exams_concepts():
    rows = exam_slips(M, exam_for(["a"], 10))
    assert [r.concept.id for r in rows] == ["a"]
    assert exam_slips(M, exam_for(["a", "x"], 10)) != []  # a concept from another course still reads


def test_slips_default_limit_is_three():
    m = model([node(f"n{i}", 0.5, 5) for i in range(6)])
    assert len(exam_slips(m, exam_for([f"n{i}" for i in range(6)], 10))) == 3
    assert len(exam_slips(m, exam_for([f"n{i}" for i in range(6)], 10), limit=5)) == 5


def test_exam_today_has_no_slip():
    assert exam_slips(M, exam_for(["a", "b", "c"], 0)) == []


def test_never_studied_concepts_do_not_slip():
    m = model([node("n", 0.6)])
    assert exam_slips(m, exam_for(["n"], 30)) == []


def test_barely_started_concepts_are_not_tracked():
    m = model([node("lo", 0.19, 10), node("edge", 0.2, 10)])
    rows = exam_slips(m, exam_for(["lo", "edge"], 60))
    assert [r.concept.id for r in rows] == ["edge"]


def test_a_slip_under_two_points_is_not_worth_a_row():
    assert MIN_SLIP == 0.02
    m = model([node("tiny", 0.95, 0)])
    assert exam_slips(m, exam_for(["tiny"], 1)) == []


def test_unknown_concept_ids_are_ignored():
    assert exam_slips(M, exam_for(["ghost"], 10)) == []


def test_slips_of_an_empty_exam():
    assert exam_slips(M, exam_for([], 10)) == []
