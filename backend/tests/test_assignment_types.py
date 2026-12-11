"""``services/assignment_types.py``: the values ``assignments.assignment_type``
may hold, and the write-side guard for a value no request model vetted."""
from typing import get_args
from unittest.mock import patch

from models import AssignmentType
from services import calendar_service
from services.assignment_types import (
    ASSIGNMENT_TYPES, DEFAULT_ASSIGNMENT_TYPE, coerce_assignment_type,
)

#: assignments_assignment_type_check, as the migrations leave it.
CHECK_VALUES = {"homework", "exam", "reading", "project", "quiz", "other"}


def test_the_request_literal_the_service_set_and_the_check_agree():
    assert set(get_args(AssignmentType)) == set(ASSIGNMENT_TYPES) == CHECK_VALUES
    assert DEFAULT_ASSIGNMENT_TYPE in CHECK_VALUES


def test_a_known_type_passes_through_and_nothing_stays_nothing():
    for kind in CHECK_VALUES:
        assert coerce_assignment_type(kind, where="t") == kind
    assert coerce_assignment_type(None, where="t") is None
    assert coerce_assignment_type("", where="t") is None


def test_an_unknown_type_becomes_the_default_and_is_logged(caplog):
    with caplog.at_level("WARNING"):
        assert coerce_assignment_type("Essay", where="unit test") == "other"
        assert coerce_assignment_type(7, where="unit test") == "other"
    assert sum("unit test" in m for m in caplog.messages) == 2


def test_a_model_sourced_save_never_sends_a_type_the_check_refuses():
    """`save_new_assignments` is what the upload pipeline's extraction writes
    through: no request model has seen these rows."""
    rows = [
        {"title": "Lab report", "due_date": "2026-03-01", "course_id": "c1", "assignment_type": "lab"},
        {"title": "Midterm", "due_date": "2026-03-02", "course_id": "c1", "assignment_type": "exam"},
        {"title": "Untyped", "due_date": "2026-03-03", "course_id": "c1"},
    ]
    with patch.object(calendar_service, "table") as t, \
         patch("services.academics.enrollment_id_for", return_value="e1"):
        t.return_value.select.return_value = []
        assert calendar_service.save_new_assignments("u1", rows, source="syllabus")["saved_count"] == 3
    written = t.return_value.insert.call_args[0][0]
    assert [r["assignment_type"] for r in written] == ["other", "exam", "other"]
