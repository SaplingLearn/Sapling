"""An account belongs to one school: the school of the courses it is in.

Audit finding M6. Enrollment is what the class-aggregate policies and the
school scope of the shared chunk pool key on, and a signed-in student could
enroll in any offering, so "this student's school" was whatever the student
said. The rule: an account's first enrollment fixes its school; every later
one must be in a course at that same school. A course with no school
(`courses.school_id` NULL) is a school of its own, exactly as
`app_auth.chunk_in_reader_school` treats it: such a course can be joined by
an account whose other courses also have no school, and by nobody else.

The database refuses the write for a student's own token
(`trg_enrollments_account_school`, integration lane). These tests pin the
service-layer check that turns it into a clean 4xx before any write.
"""
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from main import app
from services import academics
from services.academics import CourseAtAnotherSchool
from tests.test_onboarding_routes import TERM, VALID_PAYLOAD, FakeDB  # noqa: F401

client = TestClient(app)

A, B = "school-a", "school-b"


def _catalog(db: FakeDB, **school_of_course) -> None:
    db.rows["courses"] = [{"id": c, "school_id": s} for c, s in school_of_course.items()]
    db.rows["course_offerings"] = [
        {"id": f"off-{c}", "course_id": c, "term_id": "fall-2026"} for c in school_of_course
    ]


def _enroll(db: FakeDB, *course_ids, user="user_123") -> None:
    for c in course_ids:
        db.rows["enrollments"].append(
            {"id": f"enr-{c}", "user_id": user, "offering_id": f"off-{c}"})


@pytest.fixture
def db():
    fake = FakeDB()
    with patch("services.academics.table", side_effect=fake.table):
        yield fake


# ── the rule ────────────────────────────────────────────────────────────────


def test_an_account_with_no_enrollment_can_join_any_school(db):
    _catalog(db, cs=A, bio=B, loose=None)
    for course in ("cs", "bio", "loose"):
        academics.require_courses_in_account_school("user_123", [course])  # no raise


def test_a_later_course_must_be_at_the_school_of_the_first(db):
    _catalog(db, cs=A, ma=A, bio=B, loose=None)
    _enroll(db, "cs")
    academics.require_courses_in_account_school("user_123", ["ma"])
    for other in ("bio", "loose"):
        with pytest.raises(CourseAtAnotherSchool) as refused:
            academics.require_courses_in_account_school("user_123", [other])
        assert refused.value.course_id == other


def test_a_course_with_no_school_is_a_school_of_its_own(db):
    """NULL matches NULL and nothing else: joinable by an account whose
    courses have no school either, never by one that has a school."""
    _catalog(db, loose=None, loose2=None, cs=A)
    _enroll(db, "loose")
    academics.require_courses_in_account_school("user_123", ["loose2"])
    with pytest.raises(CourseAtAnotherSchool):
        academics.require_courses_in_account_school("user_123", ["cs"])


def test_an_account_that_already_spans_two_schools_keeps_both_and_gains_no_third(db):
    """Rows from before the rule: the account stays usable in every school it
    already holds, which widens nothing it could not already read."""
    _catalog(db, cs=A, ma=A, bio=B, chem=B, hist="school-c")
    _enroll(db, "cs", "bio")
    academics.require_courses_in_account_school("user_123", ["ma", "chem"])
    with pytest.raises(CourseAtAnotherSchool):
        academics.require_courses_in_account_school("user_123", ["hist"])


def test_the_first_course_of_one_submit_fixes_the_school_for_the_rest(db):
    _catalog(db, cs=A, ma=A, bio=B)
    academics.require_courses_in_account_school("user_123", ["cs", "ma"])
    with pytest.raises(CourseAtAnotherSchool) as refused:
        academics.require_courses_in_account_school("user_123", ["cs", "ma", "bio"])
    assert refused.value.course_id == "bio"


def test_another_accounts_enrollments_do_not_count(db):
    _catalog(db, cs=A, bio=B)
    _enroll(db, "cs", user="someone_else")
    academics.require_courses_in_account_school("user_123", ["bio"])  # no raise


def test_a_course_the_catalog_does_not_have_is_left_to_the_callers_404(db):
    _catalog(db, cs=A)
    _enroll(db, "cs")
    academics.require_courses_in_account_school("user_123", ["no-such-course"])  # no raise


def test_a_course_already_held_always_passes(db):
    _catalog(db, cs=A, bio=B)
    _enroll(db, "cs", "bio")
    academics.require_courses_in_account_school("user_123", ["bio", "cs"])  # no raise


def test_nothing_is_written_by_the_check(db):
    _catalog(db, cs=A, bio=B)
    _enroll(db, "cs")
    with pytest.raises(CourseAtAnotherSchool):
        academics.require_courses_in_account_school("user_123", ["bio"])
    assert db.writes() == []


# ── POST /api/graph/{user}/courses ──────────────────────────────────────────


def _add_course(db, course_id):
    add = MagicMock(return_value={"course_id": course_id, "already_existed": False})
    with patch("routes.graph.require_self", return_value=None), \
         patch("routes.graph.enforce_abuse_limit", return_value=None), \
         patch("routes.graph.add_course", add):
        r = client.post("/api/graph/user_123/courses", json={"course_id": course_id})
    return r, add


def test_add_course_answers_409_for_a_course_at_another_school(db):
    _catalog(db, cs=A, bio=B)
    _enroll(db, "cs")
    r, add = _add_course(db, "bio")
    assert r.status_code == 409
    detail = r.json()["detail"]
    assert detail["code"] == "course_at_another_school"
    assert "different school" in detail["message"]
    add.assert_not_called()
    assert db.writes() == []


def test_add_course_goes_through_for_a_course_at_the_accounts_school(db):
    _catalog(db, cs=A, ma=A)
    _enroll(db, "cs")
    r, add = _add_course(db, "ma")
    assert r.status_code == 200 and r.json()["already_existed"] is False
    add.assert_called_once()


def test_add_course_for_an_unknown_course_is_still_add_courses_own_404(db):
    _catalog(db, cs=A)
    _enroll(db, "cs")
    add = MagicMock(return_value={"course_id": "nope", "error": "Course not found in catalog"})
    with patch("routes.graph.require_self", return_value=None), \
         patch("routes.graph.enforce_abuse_limit", return_value=None), \
         patch("routes.graph.add_course", add):
        r = client.post("/api/graph/user_123/courses", json={"course_id": "nope"})
    assert r.status_code == 404
    add.assert_called_once()


# ── POST /api/onboarding/profile ────────────────────────────────────────────


@pytest.fixture
def onboarding(db):
    with patch("routes.onboarding.table", side_effect=db.table), \
         patch("services.legal.table", side_effect=db.table), \
         patch("routes.onboarding.onboarding_term", return_value=TERM), \
         patch("routes.onboarding.resync_user_chunk_visibility", MagicMock()):
        yield db


def _onboard(course_ids):
    return client.post("/api/onboarding/profile", json={**VALID_PAYLOAD, "course_ids": course_ids})


def test_onboarding_answers_422_before_any_write_when_the_picks_span_schools(onboarding):
    _catalog(onboarding, cs=A, ma=A, bio=B)
    r = _onboard(["cs", "bio", "ma"])
    assert r.status_code == 422
    detail = r.json()["detail"]
    assert detail["code"] == "courses_span_schools"
    assert "different schools" in detail["message"]
    assert onboarding.writes() == []
    assert onboarding.of("users", id="user_123")[0]["onboarding_completed"] is False


def test_onboarding_enrolls_picks_that_share_a_school(onboarding):
    _catalog(onboarding, cs=A, ma=A)
    r = _onboard(["cs", "ma"])
    assert r.status_code == 200 and r.json()["courses_linked"] == 2
    assert len(onboarding.of("enrollments", user_id="user_123")) == 2


def test_an_onboarding_retry_is_held_to_the_school_already_enrolled_in(onboarding):
    """A first submit that failed after its enrollments left the account in
    school A; the retry cannot add a course at school B."""
    _catalog(onboarding, cs=A, bio=B)
    _enroll(onboarding, "cs")
    r = _onboard(["cs", "bio"])
    assert r.status_code == 422 and r.json()["detail"]["code"] == "courses_span_schools"
    assert onboarding.writes() == []


# ── enrollment_id_for(create=True) ──────────────────────────────────────────


def test_enrollment_id_for_does_not_create_an_enrollment_at_another_school(db):
    _catalog(db, cs=A, bio=B)
    _enroll(db, "cs")
    with patch("services.academics.resolve_offering", return_value="off-bio"), \
         patch("services.academics.current_term", return_value={"id": "fall-2026"}):
        with pytest.raises(CourseAtAnotherSchool):
            academics.enrollment_id_for("user_123", "bio", create=True)
    assert db.writes() == []
