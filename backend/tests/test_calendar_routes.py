"""
Unit tests for routes/calendar.py

Helper functions are tested directly; route endpoints are tested via
FastAPI's TestClient with the DB layer mocked out.
"""
import pytest
from unittest.mock import MagicMock, patch
from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


def _tbl(**rows_by_verb):
    """Build a MagicMock table handle with canned per-verb return values."""
    m = MagicMock()
    for verb, val in rows_by_verb.items():
        getattr(m, verb).return_value = val
    return m


# ── GET /api/calendar/status/{user_id} ───────────────────────────────────────

class TestCalendarStatus:
    def test_not_connected_when_no_token_row(self):
        with patch("routes.calendar.table") as t:
            t.return_value.select.return_value = []
            r = client.get("/api/calendar/status/user_andres")
        assert r.status_code == 200
        assert r.json() == {"connected": False}

    def test_not_connected_when_access_token_is_empty(self):
        with patch("routes.calendar.table") as t:
            t.return_value.select.return_value = [{"access_token": "", "expires_at": ""}]
            r = client.get("/api/calendar/status/user_andres")
        assert r.status_code == 200
        assert r.json()["connected"] is False

    def test_connected_when_valid_token_exists(self):
        with patch("routes.calendar.table") as t:
            t.return_value.select.return_value = [
                {"access_token": "valid_token_xyz", "expires_at": "2030-01-01T00:00:00"}
            ]
            r = client.get("/api/calendar/status/user_andres")
        assert r.status_code == 200
        assert r.json()["connected"] is True
        assert r.json()["expires_at"] == "2030-01-01T00:00:00"


# ── POST /api/calendar/save ───────────────────────────────────────────────────

class TestSaveAssignments:
    def test_saves_multiple_assignments(self):
        with patch("services.calendar_service.table") as t, \
             patch("services.academics.user_enrollment_ids", return_value=[{"id": "e1", "offering_id": "o1"}]), \
             patch("services.academics.enrollment_id_for", return_value="e1"):
            t.return_value.select.return_value = []
            t.return_value.insert.return_value = []
            body = {
                "user_id": "user_andres",
                "assignments": [
                    {"title": "HW1",    "due_date": "2026-03-01", "assignment_type": "homework", "course_id": "CS101"},
                    {"title": "Quiz 1", "due_date": "2026-03-10", "assignment_type": "quiz",     "course_id": "CS101"},
                ],
            }
            r = client.post("/api/calendar/save", json=body)

        assert r.status_code == 200
        assert r.json()["saved_count"] == 2

    def test_save_empty_list_returns_zero(self):
        with patch("services.calendar_service.table") as t:
            t.return_value.select.return_value = []
            r = client.post("/api/calendar/save", json={"user_id": "user_andres", "assignments": []})
        assert r.status_code == 200
        assert r.json()["saved_count"] == 0

    def test_save_with_optional_fields_omitted(self):
        with patch("services.calendar_service.table") as t, \
             patch("services.academics.user_enrollment_ids", return_value=[{"id": "e1", "offering_id": "o1"}]), \
             patch("services.academics.enrollment_id_for", return_value="e1"):
            t.return_value.select.return_value = []
            t.return_value.insert.return_value = []
            body = {
                "user_id": "user_andres",
                "assignments": [{"title": "Midterm", "due_date": "2026-04-01", "course_id": "CS101"}],
            }
            r = client.post("/api/calendar/save", json=body)
        assert r.status_code == 200
        assert r.json()["saved_count"] == 1

    def test_save_skips_duplicate_title_and_date(self):
        with patch("services.calendar_service.table") as t, \
             patch("services.academics.user_enrollment_ids", return_value=[{"id": "e1", "offering_id": "o1"}]), \
             patch("services.academics.enrollment_id_for", return_value="e1"):
            t.return_value.select.return_value = [
                {"enrollment_id": "e1", "title": "HW1", "due_date": "2026-03-01"},
            ]
            t.return_value.insert.return_value = []
            body = {
                "user_id": "user_andres",
                "assignments": [
                    {"title": "HW1", "due_date": "2026-03-01", "assignment_type": "homework", "course_id": "CS101"},
                    {"title": "HW2", "due_date": "2026-03-02", "assignment_type": "homework", "course_id": "CS101"},
                ],
            }
            r = client.post("/api/calendar/save", json=body)
        assert r.status_code == 200
        assert r.json() == {
            "saved_count": 1,
            "skipped_count": 1,
            "skipped": [{"title": "HW1", "due_date": "2026-03-01", "reason": "duplicate"}],
        }

    def test_save_skips_when_iso_datetime_matches_existing_date(self):
        """#16: same title + same calendar day (ISO date vs datetime) → one row."""
        with patch("services.calendar_service.table") as t, \
             patch("services.academics.user_enrollment_ids", return_value=[{"id": "e1", "offering_id": "o1"}]), \
             patch("services.academics.enrollment_id_for", return_value="e1"):
            t.return_value.select.return_value = [
                {"enrollment_id": "e1", "title": "Final Exam", "due_date": "2026-05-01"},
            ]
            t.return_value.insert.return_value = []
            body = {
                "user_id": "user_andres",
                "assignments": [
                    {"title": "Final Exam", "due_date": "2026-05-01T09:00:00", "assignment_type": "exam", "course_id": "CS101"},
                ],
            }
            r = client.post("/api/calendar/save", json=body)
        assert r.status_code == 200
        assert r.json()["saved_count"] == 0
        # The skip echoes the calendar day the row would have been stored on.
        assert r.json()["skipped"] == [
            {"title": "Final Exam", "due_date": "2026-05-01", "reason": "duplicate"}]

    def test_save_says_nothing_was_skipped_when_everything_saved(self):
        with patch("services.calendar_service.table") as t, \
             patch("services.academics.enrollment_id_for", return_value="e1"):
            t.return_value.select.return_value = []
            body = {"user_id": "user_andres", "assignments": [
                {"title": "Midterm", "due_date": "2026-04-01", "assignment_type": "exam", "course_id": "CS101"}]}
            r = client.post("/api/calendar/save", json=body)
        assert r.status_code == 200
        assert r.json() == {"saved_count": 1, "skipped_count": 0, "skipped": []}

    def test_save_reports_a_course_the_student_is_not_enrolled_in(self):
        """The Study hub toasted "Dates saved" on a save that wrote nothing:
        the answer now names each row left out and why."""
        with patch("services.calendar_service.table") as t, \
             patch("services.academics.enrollment_id_for", return_value=None):
            body = {"user_id": "user_andres", "assignments": [
                {"title": "Final", "due_date": "2026-05-10", "assignment_type": "exam", "course_id": "DROPPED"}]}
            r = client.post("/api/calendar/save", json=body)
        assert r.status_code == 200
        assert r.json() == {
            "saved_count": 0,
            "skipped_count": 1,
            "skipped": [{"title": "Final", "due_date": "2026-05-10", "reason": "no_enrollment"}],
        }
        t.return_value.insert.assert_not_called()

    def test_save_same_title_and_day_in_another_course_is_not_a_duplicate(self):
        """Two courses can both have a "Final Exam" on one day. The duplicate
        key used to span every course of the student, so the second exam was
        dropped without a word."""
        with patch("services.calendar_service.table") as t, \
             patch("services.academics.enrollment_id_for",
                   side_effect=lambda _u, course, **_k: {"CS101": "e1", "MA242": "e2"}[course]):
            t.return_value.select.return_value = [
                {"enrollment_id": "e1", "title": "Final Exam", "due_date": "2026-05-10"},
            ]
            body = {"user_id": "user_andres", "assignments": [
                {"title": "Final Exam", "due_date": "2026-05-10", "assignment_type": "exam", "course_id": "MA242"}]}
            r = client.post("/api/calendar/save", json=body)
        assert r.status_code == 200
        assert r.json() == {"saved_count": 1, "skipped_count": 0, "skipped": []}
        (row,) = t.return_value.insert.call_args[0][0]
        assert row["enrollment_id"] == "e2" and row["title"] == "Final Exam"


class TestSaveRejectsWhatTheColumnsRefuse:
    """`assignments.assignment_type` has a six-value CHECK and `due_date` is a
    DATE: a value Postgres would refuse is a 422 before the handler runs,
    never a 500 that loses the whole batch."""

    def _save(self, item):
        with patch("services.calendar_service.table") as t, \
             patch("services.academics.enrollment_id_for", return_value="e1"):
            t.return_value.select.return_value = []
            t.return_value.insert.return_value = []
            r = client.post("/api/calendar/save", json={
                "user_id": "user_andres",
                "assignments": [{"title": "HW1", "course_id": "CS101", **item}],
            })
        return r, t.return_value.insert

    def test_an_unknown_assignment_type_is_a_422(self):
        r, insert = self._save({"due_date": "2026-03-01", "assignment_type": "essay"})
        assert r.status_code == 422
        insert.assert_not_called()

    @pytest.mark.parametrize("due_date", ["tomorrow", "2026-13-45", "03/01/2026", "2026-03-01x"])
    def test_a_due_date_that_is_not_an_iso_day_is_a_422(self, due_date):
        r, insert = self._save({"due_date": due_date, "assignment_type": "homework"})
        assert r.status_code == 422
        insert.assert_not_called()

    def test_every_type_the_check_allows_is_saved(self):
        for kind in ("homework", "exam", "reading", "project", "quiz", "other"):
            r, insert = self._save({"due_date": "2026-03-01", "assignment_type": kind})
            assert r.status_code == 200, kind
            assert insert.call_args[0][0][0]["assignment_type"] == kind

    def test_an_iso_datetime_is_saved_as_its_day(self):
        r, insert = self._save({"due_date": "2026-05-01T09:00:00Z", "assignment_type": "exam"})
        assert r.status_code == 200
        assert insert.call_args[0][0][0]["due_date"] == "2026-05-01"


# ── GET /api/calendar/upcoming/{user_id} ─────────────────────────────────────

class TestGetUpcoming:
    def test_returns_assignments_from_db(self):
        # New enrollment-keyed schema: rows carry enrollment_id, not user_id/course_id.
        mock_rows = [
            {"id": "a1", "enrollment_id": "e1", "title": "HW1",
             "due_date": "2026-03-01", "assignment_type": "homework",
             "notes": None, "google_event_id": None, "source": None},
            {"id": "a2", "enrollment_id": "e1", "title": "Quiz",
             "due_date": "2026-03-10", "assignment_type": "quiz",
             "notes": None, "google_event_id": None, "source": None},
        ]
        with patch("routes.calendar.table") as t, \
             patch("routes.calendar.academics") as ac:
            t.return_value.select.return_value = mock_rows
            ac.user_enrollment_ids.return_value = [{"id": "e1", "offering_id": "o1"}]
            ac.offering_course_id.return_value = None  # no course → empty strings
            r = client.get("/api/calendar/upcoming/user_andres")

        assert r.status_code == 200
        assignments = r.json()["assignments"]
        assert len(assignments) == 2
        assert assignments[0]["title"] == "HW1"
        assert assignments[0]["user_id"] == "user_andres"
        assert assignments[0]["course_code"] == ""
        assert assignments[0]["course_name"] == ""

    def test_returns_empty_list_when_none(self):
        with patch("routes.calendar.table") as t, \
             patch("routes.calendar.academics") as ac:
            ac.user_enrollment_ids.return_value = []
            t.return_value.select.return_value = []
            r = client.get("/api/calendar/upcoming/user_andres")
        assert r.status_code == 200
        assert r.json()["assignments"] == []


# ── POST /api/calendar/suggest-study-blocks ───────────────────────────────────

class TestSuggestStudyBlocks:
    def test_returns_at_most_5_blocks(self):
        many_assignments = [
            {"id": f"a{i}", "enrollment_id": "e1", "title": f"Task {i}",
             "due_date": f"2026-03-{i:02d}", "assignment_type": None,
             "notes": None, "google_event_id": None, "source": None}
            for i in range(1, 9)
        ]
        with patch("routes.calendar.table") as t, \
             patch("routes.calendar.academics") as ac:
            ac.user_enrollment_ids.return_value = [{"id": "e1", "offering_id": "o1"}]
            ac.offering_course_id.return_value = None
            t.return_value.select.return_value = many_assignments
            r = client.post("/api/calendar/suggest-study-blocks", json={"user_id": "user_andres"})

        assert r.status_code == 200
        assert len(r.json()["study_blocks"]) <= 5

    def test_block_shape_is_correct(self):
        assignments = [{"id": "a1", "enrollment_id": "e1", "title": "HW1",
                        "due_date": "2026-03-01", "assignment_type": None,
                        "notes": None, "google_event_id": None, "source": None}]
        with patch("routes.calendar.table") as t, \
             patch("routes.calendar.academics") as ac:
            ac.user_enrollment_ids.return_value = [{"id": "e1", "offering_id": "o1"}]
            ac.offering_course_id.return_value = None
            t.return_value.select.return_value = assignments
            r = client.post("/api/calendar/suggest-study-blocks", json={"user_id": "user_andres"})

        block = r.json()["study_blocks"][0]
        assert "topic" in block
        assert "suggested_date" in block
        assert "duration_minutes" in block
        assert block["duration_minutes"] == 60

    def test_empty_assignments_returns_empty_blocks(self):
        with patch("routes.calendar.table") as t, \
             patch("routes.calendar.academics") as ac:
            ac.user_enrollment_ids.return_value = [{"id": "e1", "offering_id": "o1"}]
            t.return_value.select.return_value = []
            r = client.post("/api/calendar/suggest-study-blocks", json={"user_id": "user_andres"})
        assert r.json()["study_blocks"] == []


# ── DELETE /api/calendar/disconnect/{user_id} ─────────────────────────────────

class TestDisconnect:
    def test_deletes_oauth_token_and_returns_disconnected(self):
        with patch("routes.calendar.table") as t:
            t.return_value.delete.return_value = []
            r = client.delete("/api/calendar/disconnect/user_andres")
        assert r.status_code == 200
        assert r.json() == {"disconnected": True}


# ── PATCH /api/calendar/assignments/{id} ─────────────────────────────────────

class TestUpdateAssignment:
    def test_updates_whitelisted_fields(self):
        with patch("routes.calendar.table") as t, \
             patch("routes.calendar.academics") as ac:
            ac.user_enrollment_ids.return_value = [{"id": "e1", "offering_id": "o1"}]
            t.return_value.select.return_value = [{"id": "a1"}]
            t.return_value.update.return_value = [{}]
            r = client.patch(
                "/api/calendar/assignments/a1",
                json={"user_id": "u1", "title": "New title", "due_date": "2026-06-01", "ignored": "x"},
            )
        assert r.status_code == 200
        assert r.json() == {"updated": True}

    @pytest.mark.parametrize("due_date", ["", None])
    def test_empty_due_date_clears_to_null(self, due_date):
        """Both date-clearing wire formats must persist SQL NULL."""
        with patch("routes.calendar.table") as t, \
             patch("routes.calendar.academics") as ac:
            ac.user_enrollment_ids.return_value = [{"id": "e1", "offering_id": "o1"}]
            t.return_value.select.return_value = [{"id": "a1"}]
            t.return_value.update.return_value = [{}]
            r = client.patch(
                "/api/calendar/assignments/a1",
                json={"user_id": "u1", "title": "Undated", "due_date": due_date},
            )
        assert r.status_code == 200
        written = t.return_value.update.call_args.args[0]
        assert written == {"title": "Undated", "due_date": None}

    def test_omitted_due_date_does_not_clear_an_existing_date(self):
        with patch("routes.calendar.table") as t, \
             patch("routes.calendar.academics") as ac:
            ac.user_enrollment_ids.return_value = [{"id": "e1", "offering_id": "o1"}]
            t.return_value.select.return_value = [{"id": "a1"}]
            t.return_value.update.return_value = [{}]
            r = client.patch(
                "/api/calendar/assignments/a1",
                json={"user_id": "u1", "title": "Renamed"},
            )
        assert r.status_code == 200
        assert t.return_value.update.call_args.args[0] == {"title": "Renamed"}

    def _patch_owned(self, fields):
        with patch("routes.calendar.table") as t, \
             patch("routes.calendar.academics") as ac:
            ac.user_enrollment_ids.return_value = [{"id": "e1", "offering_id": "o1"}]
            t.return_value.select.return_value = [{"id": "a1"}]
            t.return_value.update.return_value = [{}]
            r = client.patch("/api/calendar/assignments/a1", json={"user_id": "u1", **fields})
        return r, t.return_value.update

    def test_an_unknown_assignment_type_is_a_422_not_a_check_violation(self):
        r, update = self._patch_owned({"assignment_type": "midterm"})
        assert r.status_code == 422
        update.assert_not_called()

    @pytest.mark.parametrize("due_date", ["next week", "2026-02-30", "20260301"])
    def test_a_due_date_that_is_not_an_iso_day_is_a_422(self, due_date):
        r, update = self._patch_owned({"due_date": due_date})
        assert r.status_code == 422
        update.assert_not_called()

    def test_a_valid_type_and_an_iso_datetime_are_written_as_type_and_day(self):
        r, update = self._patch_owned({"assignment_type": "quiz", "due_date": "2026-06-01T23:59:00-05:00"})
        assert r.status_code == 200
        assert update.call_args.args[0] == {"assignment_type": "quiz", "due_date": "2026-06-01"}

    def test_missing_user_id_returns_400(self):
        r = client.patch("/api/calendar/assignments/a1", json={"title": "No user"})
        assert r.status_code == 400

    def test_unknown_assignment_returns_404(self):
        with patch("routes.calendar.table") as t, \
             patch("routes.calendar.academics") as ac:
            ac.user_enrollment_ids.return_value = [{"id": "e1", "offering_id": "o1"}]
            t.return_value.select.return_value = []
            r = client.patch(
                "/api/calendar/assignments/missing",
                json={"user_id": "u1", "title": "x"},
            )
        assert r.status_code == 404

    def test_course_id_no_longer_settable(self):
        """course_id is derived from enrollment; patching it via PATCH is intentionally blocked."""
        with patch("routes.calendar.table") as t, \
             patch("routes.calendar.academics") as ac:
            ac.user_enrollment_ids.return_value = [{"id": "e1", "offering_id": "o1"}]
            t.return_value.select.return_value = [{"id": "a1"}]
            r = client.patch(
                "/api/calendar/assignments/a1",
                json={"user_id": "u1", "course_id": "some-course"},
            )
        assert r.status_code == 200
        assert r.json() == {"updated": False}

    def test_no_valid_fields_returns_updated_false(self):
        with patch("routes.calendar.table") as t, \
             patch("routes.calendar.academics") as ac:
            ac.user_enrollment_ids.return_value = [{"id": "e1", "offering_id": "o1"}]
            t.return_value.select.return_value = [{"id": "a1"}]
            r = client.patch(
                "/api/calendar/assignments/a1",
                json={"user_id": "u1", "made_up": "x"},
            )
        assert r.status_code == 200
        assert r.json() == {"updated": False}


# ── DELETE /api/calendar/assignments/{id} ────────────────────────────────────

class TestDeleteAssignment:
    def test_deletes_assignment(self):
        with patch("routes.calendar.table") as t, \
             patch("routes.calendar.academics") as ac:
            ac.user_enrollment_ids.return_value = [{"id": "e1", "offering_id": "o1"}]
            t.return_value.select.return_value = [{"id": "a1"}]
            t.return_value.delete.return_value = []
            r = client.delete("/api/calendar/assignments/a1?user_id=u1")
        assert r.status_code == 200
        assert r.json() == {"deleted": True}

    def test_missing_returns_404(self):
        with patch("routes.calendar.table") as t, \
             patch("routes.calendar.academics") as ac:
            ac.user_enrollment_ids.return_value = [{"id": "e1", "offering_id": "o1"}]
            t.return_value.select.return_value = []
            r = client.delete("/api/calendar/assignments/a1?user_id=u1")
        assert r.status_code == 404


# ── POST /api/calendar/extract ───────────────────────────────────────────────
#
# These tests pin the wire-format contract between
# `services.calendar_service.extract_assignments_from_file` and the
# `/api/calendar/extract` route. Refactor #4 made the extractor
# agent-first with a legacy fallback; the route returns the dict
# verbatim, so ANY shape change to the service's return value is a
# breaking change for the frontend. The agent-path dict carries extra
# keys (`course_title`, `grading_categories`); the legacy fallback
# returns a smaller dict. Both must round-trip cleanly through the
# route.

class TestImportExtractWireFormat:
    """Pins the wire format of POST /api/calendar/extract."""

    AGENT_RESULT = {
        "assignments": [
            {
                "title": "Lab 7: Recursion",
                "due_date": "2026-03-15",
                "assignment_type": "other",
                "notes": "Hands-on recursion lab.",
                "weight_pct": 10.0,
            }
        ],
        "warnings": [],
        "raw_text": "syllabus body",
        "course_title": "CS 101",
        "grading_categories": [{"name": "Labs", "weight": 0.4}],
    }

    LEGACY_RESULT = {
        "assignments": [
            {
                "title": "HW1",
                "due_date": "2026-03-01",
                "assignment_type": "homework",
                "notes": None,
            }
        ],
        "warnings": [],
        "raw_text": "fallback text",
    }

    def _post_extract(self):
        return client.post(
            "/api/calendar/extract",
            files={"file": ("syllabus.pdf", b"%PDF-1.4 raw-bytes", "application/pdf")},
            data={"user_id": "user_andres"},
        )

    def test_import_extract_returns_assignments_from_agent(self):
        """Agent-path dict (with course_title, grading_categories extras)
        passes through the route verbatim."""
        with patch(
            "routes.calendar.extract_assignments_from_file",
            return_value=dict(self.AGENT_RESULT),
        ) as m:
            r = self._post_extract()

        assert m.call_count == 1
        assert r.status_code == 200
        body = r.json()
        # Required legacy keys are present.
        assert body["assignments"][0]["title"] == "Lab 7: Recursion"
        assert body["assignments"][0]["due_date"] == "2026-03-15"
        assert body["warnings"] == []
        assert body["raw_text"] == "syllabus body"
        # Adapter-added extras flow through to the client.
        assert body["course_title"] == "CS 101"
        assert body["grading_categories"] == [{"name": "Labs", "weight": 0.4}]

    def test_import_extract_handles_legacy_path_dict(self):
        """Legacy fallback dict (no course_title / grading_categories)
        still works through the route — backward compat after refactor #4."""
        with patch(
            "routes.calendar.extract_assignments_from_file",
            return_value=dict(self.LEGACY_RESULT),
        ) as m:
            r = self._post_extract()

        assert m.call_count == 1
        assert r.status_code == 200
        body = r.json()
        assert body["assignments"][0]["title"] == "HW1"
        assert body["raw_text"] == "fallback text"
        assert body["warnings"] == []
        # Agent extras are absent on the fallback path; consumers must
        # tolerate their absence.
        assert "course_title" not in body
        assert "grading_categories" not in body

    def test_import_extract_warnings_passthrough(self):
        """Warnings from either path reach the client untouched."""
        warnings = ["page 3 had no extractable text", "due date heuristic uncertain"]
        result = {
            "assignments": [],
            "warnings": list(warnings),
            "raw_text": "",
        }
        with patch(
            "routes.calendar.extract_assignments_from_file",
            return_value=result,
        ):
            r = self._post_extract()

        assert r.status_code == 200
        assert r.json()["warnings"] == warnings

    def test_import_extract_real_async_chain_works(self):
        """Regression for PR #79 review: the route is `async def` and the
        service helper is now `async def` — calling them through the real
        chain without mocking the helper proves the awaits are wired
        correctly. Catches the old `asyncio.run` inside an event loop bug.

        We only mock at the AGENT layer (syllabus_extraction_agent.run) so
        the full chain — route -> service -> _extract_via_agent ->
        syllabus_to_wire_dict — actually executes.
        """
        from datetime import date
        from types import SimpleNamespace
        from unittest.mock import AsyncMock
        from agents.syllabus_extraction import SyllabusAssignments, SyllabusAssignment

        fake_output = SyllabusAssignments(
            course_title="MATH 101",
            instructor=None,
            assignments=[
                SyllabusAssignment(
                    title="HW 1", description=None, due_date=date(2026, 6, 1), weight_pct=10.0,
                ),
            ],
            grading_categories=[],
        )

        with (
            patch(
                "services.calendar_service.syllabus_extraction_agent.run",
                new=AsyncMock(return_value=SimpleNamespace(output=fake_output)),
            ),
            patch(
                "services.calendar_service.extract_text_from_file",
                return_value="MATH 101 Syllabus. HW 1 due 2026-06-01.",
            ),
        ):
            # POST to the actual route — no helper mock. If
            # `await extract_assignments_from_file(...)` isn't wired
            # correctly, this raises and the test fails.
            r = client.post(
                "/api/calendar/extract",
                files={"file": ("syl.txt", b"placeholder", "text/plain")},
                data={"user_id": "user_andres"},
            )

        assert r.status_code == 200
        body = r.json()
        assert any(a["title"] == "HW 1" for a in body.get("assignments") or [])
        assert body.get("course_title") == "MATH 101"


# ── Gradescope visibility on the Calendar ────────────────────────────────────

class TestCalendarVisibilityFilter:
    from datetime import datetime as _dt, timezone as _tz

    def test_a_gradescope_deadline_stays_listed_through_its_local_evening(self):
        # 8pm Eastern on Dec 8 is 01:00 UTC Dec 9. An item due Dec 8 is still
        # due today for that student, so the cutoff must not have moved on.
        from routes.calendar import _calendar_visibility_filter

        now = self._dt(2026, 12, 9, 1, 0, tzinfo=self._tz.utc)
        assert "due_date.gte.2026-12-08" in _calendar_visibility_filter(now)

    def test_the_cutoff_moves_on_once_the_day_is_over_everywhere(self):
        from routes.calendar import _calendar_visibility_filter

        now = self._dt(2026, 12, 9, 12, 0, tzinfo=self._tz.utc)
        assert "due_date.gte.2026-12-09" in _calendar_visibility_filter(now)

    def test_only_gradescope_rows_are_filtered(self):
        from routes.calendar import _calendar_visibility_filter

        rule = _calendar_visibility_filter()
        assert rule.startswith("(source.is.null,source.neq.gradescope,and(")
        assert "points_earned.is.null" in rule
