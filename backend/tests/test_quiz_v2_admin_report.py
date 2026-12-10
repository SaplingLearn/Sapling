"""The admin report's quiz block reads the columns the tables have.

Every scan in it named a column that does not exist (`event_type`,
`created_at` on a response, `user_id` on a response), so PostgREST answered
400 to each and the block was always missing. A mocked table accepts any
name, which is why only the schema-drift check against a migrated database
found it. These pin the names and the join that replaces the missing column.
"""
from __future__ import annotations

from unittest.mock import patch

from services.admin.analytics import learning_loop

FROM, TO = "2026-12-01T00:00:00+00:00", "2026-12-02T00:00:00+00:00"

ROWS = {
    "quiz_v2_items": [
        {"id": "i1", "type": "mc", "session_id": "s1"},
        {"id": "i2", "type": "mc", "session_id": "s2"},
    ],
    "quiz_v2_item_responses": [
        {"item_id": "i1", "round": "main", "attempt": 1, "outcome": "correct"},
        {"item_id": "i2", "round": "main", "attempt": 1, "outcome": "wrong"},
    ],
    "quiz_v2_item_events": [{"item_id": "i2", "type": "report"}],
    "quiz_v2_sessions": [
        {"id": "s1", "user_id": "u1", "generation_json": {"dropped_by_type": {"mc": 1}}},
        {"id": "s2", "user_id": "u2", "generation_json": {}},
    ],
}


def _run():
    calls = {}

    def scan(table_name, columns, from_iso, to_iso, extra=None, *, time_column="created_at", **_):
        calls[table_name] = {"columns": columns, "filters": extra, "time": time_column}
        return list(ROWS[table_name]), False

    with patch.object(learning_loop, "_scan_range", scan):
        return learning_loop._quiz_v2(FROM, TO), calls


def test_each_scan_names_columns_its_table_has():
    _, calls = _run()
    assert calls["quiz_v2_item_responses"] == {
        "columns": "item_id,round,attempt,outcome,answered_at",
        "filters": None, "time": "answered_at"}
    assert calls["quiz_v2_item_events"] == {
        "columns": "item_id,type,at", "filters": {"type": "eq.report"}, "time": "at"}
    assert calls["quiz_v2_items"]["time"] == "created_at"
    assert "session_id" in calls["quiz_v2_items"]["columns"]
    assert "user_id" in calls["quiz_v2_sessions"]["columns"]


def test_the_block_is_built_from_real_shaped_rows():
    report, _ = _run()
    assert report is not None
    row = next(r for r in report.types if r.type == "mc")
    assert (row.served, row.answered, row.correct, row.reported) == (2, 2, 1, 1)


def test_a_response_gets_its_student_through_the_session():
    """A response row carries no student; the item's session does."""
    out = learning_loop._with_students(
        ROWS["quiz_v2_item_responses"], ROWS["quiz_v2_items"], ROWS["quiz_v2_sessions"])
    assert [r["user_id"] for r in out] == ["u1", "u2"]


def test_a_response_whose_session_is_out_of_range_is_grouped_by_session():
    out = learning_loop._with_students(
        [{"item_id": "i1"}], ROWS["quiz_v2_items"], [])
    assert out[0]["user_id"] == "s1"
