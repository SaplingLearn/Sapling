"""Tests for assignment_dedupe_key (#16) — no heavy service imports."""

import pytest

from services.assignment_dedupe import assignment_dedupe_key


@pytest.mark.parametrize("title,due,key", [
    pytest.param("  HW1 ", "2026-01-01", ("HW1", "2026-01-01"), id="strips_title"),
    pytest.param("Exam", "2026-03-15T14:30:00Z", ("Exam", "2026-03-15"), id="truncates_iso_datetime_to_date"),
    pytest.param("A", "TBD", ("A", "TBD"), id="preserves_non_iso_due_strings"),
])
def test_assignment_dedupe_key(title, due, key):
    assert assignment_dedupe_key(title, due) == key
