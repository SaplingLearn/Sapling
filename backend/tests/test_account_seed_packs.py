"""Every major's seed pack is valid content.

`MajorPack` validation runs at import, so a malformed pack would already fail
here — these tests pin the product-level promises on top of the schema: the
majors the admin UI offers, their distinct catalog courses, and no placeholder
text reaching a tester's screen on prod.
"""
from __future__ import annotations

import re

import pytest

from services.account_seed.packs import PACKS
from services.account_seed.sources import UPCOMING_DAYS

EXPECTED_MAJORS = [
    "cs", "business", "biology", "psychology", "health", "mech_eng", "computer_engineering",
]

#: How many courses each major seeds. Four is the house semester;
#: computer_engineering seeds five because two of its courses are 2-credit
#: ones (ENG EK 131, COM CO 540) that a real schedule stacks on top of a
#: four-credit load.
EXPECTED_COURSE_COUNT = {key: 4 for key in EXPECTED_MAJORS} | {"computer_engineering": 5}

# BU catalog format: SCHOOL DEPT NUMBER, e.g. "CAS CS 111".
_CODE_RE = re.compile(r"^[A-Z]{2,4} [A-Z]{2} \d{3}$")
_PLACEHOLDER_RE = re.compile(r"lorem ipsum|\bTODO\b|\bTBD\b|concept \d+\b|placeholder", re.I)


def test_registry_lists_every_major_in_ui_order():
    assert list(PACKS) == EXPECTED_MAJORS


@pytest.mark.parametrize("key", EXPECTED_MAJORS)
def test_pack_has_distinct_catalog_courses(key):
    pack = PACKS[key]
    assert pack.key == key
    expected = EXPECTED_COURSE_COUNT[key]
    codes = [c.code for c in pack.courses]
    assert len(codes) == expected and len(set(codes)) == expected
    for code in codes:
        assert _CODE_RE.match(code), code


@pytest.mark.parametrize("key", EXPECTED_MAJORS)
def test_pack_has_no_placeholder_text(key):
    dumped = PACKS[key].model_dump_json()
    match = _PLACEHOLDER_RE.search(dumped)
    assert match is None, f"{key}: placeholder text {match.group(0)!r}"


@pytest.mark.parametrize("key", EXPECTED_MAJORS)
def test_pack_has_graded_history_and_upcoming_work(key):
    # Due dates count from the SEED DAY (due_in_days), so the gradebook has a
    # graded past and the dashboard has work in the next two weeks on any
    # day a seed runs, whatever the term's length.
    for course in PACKS[key].courses:
        assert all(a.due_in_days is not None for a in course.assignments), course.code
        days = [a.due_in_days for a in course.assignments]
        assert any(a.points_earned is not None and a.due_in_days < 0
                   for a in course.assignments), course.code
        assert any(1 <= d <= UPCOMING_DAYS for d in days), (course.code, sorted(days))
        # Graded exactly when past due: nothing upcoming carries a grade.
        for a in course.assignments:
            if a.due_in_days >= 0:
                assert a.points_earned is None, (course.code, a.title)
        [midterm] = [a for a in course.assignments if a.is_midterm]
        assert (midterm.due_in_days < 0) == (midterm.points_earned is not None), course.code


@pytest.mark.parametrize("key", EXPECTED_MAJORS)
def test_pack_has_an_exam_in_the_next_two_weeks(key):
    exams = [(c.code, a.title) for c in PACKS[key].courses for a in c.assignments
             if a.type == "exam" and 1 <= a.due_in_days <= UPCOMING_DAYS]
    assert exams, key


@pytest.mark.parametrize("key", EXPECTED_MAJORS)
def test_pack_fills_the_study_layer(key):
    """What the local study layer fills, a cloud pack fills too (docs/design/
    seed-unification.md §5)."""
    courses = PACKS[key].courses
    for course in courses:
        assert all(card.concept for card in course.flashcards), course.code
        assert 2 <= len(course.units) <= 4, course.code
        assert course.card_sets, course.code
        # One set is for the next exam (or, in a course without one, the next
        # project): it is linked to that assignment.
        ahead = {a.title for a in course.assignments
                 if a.type in ("exam", "project") and a.due_in_days > 0}
        assert any(s.exam in ahead for s in course.card_sets), course.code
    states = [q.state for c in courses for q in c.quizzes]
    assert states.count("open") == 1 and "abandoned" in states, key
    sessions = [s for c in courses for s in c.tutor_sessions]
    assert any(s.days_ago == 0 for s in sessions), key
    assert any(s.ended for s in sessions), key
    assert len({(c.study_guide.goal, c.study_guide.depth) for c in courses}) > 1, key


def test_course_nicknames_and_colors_distinct_within_a_major():
    for key, pack in PACKS.items():
        count = len(pack.courses)
        assert len({c.nickname for c in pack.courses}) == count, key
        assert len({c.color.lower() for c in pack.courses}) == count, key
