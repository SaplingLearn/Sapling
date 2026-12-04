"""An account belongs to one school: the school of the courses it is in.

Audit finding M6. Enrollment is what the class-aggregate policies and the
school scope of the shared chunk pool key on, and a signed-in student could
enroll in any offering, so "this student's school" was whatever the student
said. The rule: among an account's enrollments in courses that HAVE a school,
there is at most one school. The first such enrollment fixes it; every later
one must be in a course at that same school.

A course with no school recorded (`courses.school_id` NULL) is outside the
rule: anyone may join it, and it does not fix an account's school. That opens
nothing, because `app_auth.chunk_in_reader_school` matches NULL only to NULL:
an enrollment in a schoolless course reads the schoolless pool and no
school's. Holding such a course to the rule would refuse real students on a
catalog where only some courses have their school filled in.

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
    _catalog(db, cs=A, ma=A, bio=B)
    _enroll(db, "cs")
    academics.require_courses_in_account_school("user_123", ["ma"])
    with pytest.raises(CourseAtAnotherSchool) as refused:
        academics.require_courses_in_account_school("user_123", ["bio"])
    assert refused.value.course_id == "bio"


def test_a_course_with_no_school_can_be_joined_from_any_school(db):
    """School A, then a schoolless course: allowed, whatever the account holds."""
    _catalog(db, cs=A, bio=B, loose=None)
    _enroll(db, "cs")
    academics.require_courses_in_account_school("user_123", ["loose"])  # no raise
    _enroll(db, "loose")
    academics.require_courses_in_account_school("user_123", ["loose"])  # held: no raise


def test_a_course_with_no_school_does_not_fix_the_accounts_school(db):
    """A schoolless course, then school A: allowed. Then school B: refused,
    because A is the account's school now."""
    _catalog(db, loose=None, loose2=None, cs=A, ma=A, bio=B)
    _enroll(db, "loose")
    for course in ("loose2", "cs", "bio"):       # nothing fixed yet: any school
        academics.require_courses_in_account_school("user_123", [course])
    _enroll(db, "cs")
    academics.require_courses_in_account_school("user_123", ["ma", "loose2"])
    with pytest.raises(CourseAtAnotherSchool) as refused:
        academics.require_courses_in_account_school("user_123", ["bio"])
    assert refused.value.course_id == "bio"


def test_schoolless_picks_in_one_submit_are_skipped_not_counted(db):
    _catalog(db, loose=None, cs=A, ma=A, bio=B)
    academics.require_courses_in_account_school("user_123", ["loose", "cs", "ma"])
    academics.require_courses_in_account_school("user_123", ["cs", "loose", "ma"])
    with pytest.raises(CourseAtAnotherSchool) as refused:
        academics.require_courses_in_account_school("user_123", ["loose", "cs", "bio"])
    assert refused.value.course_id == "bio"


def test_an_account_that_already_spans_two_schools_keeps_both_and_gains_no_third(db):
    """Rows from before the rule: the account stays usable in every school it
    already holds, which widens nothing it could not already read."""
    _catalog(db, cs=A, ma=A, bio=B, chem=B, hist="school-c", loose=None)
    _enroll(db, "cs", "bio")
    academics.require_courses_in_account_school("user_123", ["ma", "chem", "loose"])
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


def test_add_course_goes_through_for_a_course_with_no_school(db):
    """The mixed catalog: some courses have a school, this one has none."""
    _catalog(db, cs=A, loose=None)
    _enroll(db, "cs")
    r, add = _add_course(db, "loose")
    assert r.status_code == 200
    add.assert_called_once()


def test_add_course_goes_through_for_a_school_course_after_a_schoolless_one(db):
    _catalog(db, cs=A, loose=None)
    _enroll(db, "loose")
    r, add = _add_course(db, "cs")
    assert r.status_code == 200
    add.assert_called_once()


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


def test_onboarding_takes_a_schoolless_pick_beside_one_schools_courses(onboarding):
    _catalog(onboarding, loose=None, cs=A, ma=A)
    r = _onboard(["loose", "cs", "ma"])
    assert r.status_code == 200 and r.json()["courses_linked"] == 3
    assert len(onboarding.of("enrollments", user_id="user_123")) == 3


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
