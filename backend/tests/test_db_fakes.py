"""The shared PostgREST fakes are test infrastructure many modules trust.

`tests/db_fakes.py` answers rows on behalf of a database that is not there,
so a bug in it does not fail a test — it makes a test pass for the wrong
reason. These pin the three pieces #927 moved there:

* `match_filters` applies every operator it is given, and REFUSES one it does
  not know rather than matching every row;
* `TableRegistry` hands out one handle per table name, so "did the route
  touch this?" is answerable;
* `ScopeRecorder` reads the service scope at call time, which is the only
  moment it is true.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest

from db.scope import service_scope
from tests.db_fakes import ScopeRecorder, TableRegistry, match_filters

ROW = {"id": "s1", "user_id": "u1", "ended_at": None, "score": 7,
       "stashed_at": "2026-12-03T10:00:00+00:00"}


@pytest.mark.parametrize("filters,kept", [
    (None, True),
    ({}, True),
    ({"user_id": "eq.u1"}, True),
    ({"user_id": "eq.u2"}, False),
    ({"user_id": "neq.u2"}, True),
    ({"user_id": "neq.u1"}, False),
    ({"ended_at": "is.null"}, True),
    ({"user_id": "is.null"}, False),
    ({"ended_at": "not.is.null"}, False),
    ({"user_id": "not.is.null"}, True),
    ({"user_id": "not.eq.u1"}, False),
    ({"id": "not.in.(s1,s2)"}, False),
    ({"score": "not.gt.7"}, True),
    # `is.false` does not match a NULL, as in the database.
    ({"ended_at": "is.false"}, False),
    ({"flag": "is.true"}, False),
    ({"id": "in.(s1,s2)"}, True),
    ({"id": "in.(s2,s3)"}, False),
    ({"score": "gte.7"}, True),
    ({"score": "gt.7"}, False),
    ({"score": "lte.7"}, True),
    ({"score": "lt.7"}, False),
    # Every filter must hold, and a column the row does not have is NULL.
    ({"user_id": "eq.u1", "score": "lt.7"}, False),
    ({"missing": "eq.x"}, False),
    ({"missing": "is.null"}, True),
])
def test_match_filters_answers_the_operators_the_fakes_use(filters, kept):
    assert match_filters(dict(ROW), filters) is kept


def test_a_timestamp_is_compared_as_a_timestamp_not_as_a_string():
    """Postgres hands back a stamp in the connection's offset, so a row and a
    filter can carry the same instant written two ways. Compared as text, the
    later of the two below looks like the earlier one, and a fake that
    windowed on `gte` would hand back a row the database would have withheld.
    """
    earlier = datetime(2026, 12, 3, 10, 0, tzinfo=timezone.utc).isoformat()
    later = datetime(2026, 12, 3, 6, 0, tzinfo=timezone(-timedelta(hours=5))).isoformat()
    assert datetime.fromisoformat(earlier) < datetime.fromisoformat(later)
    assert earlier > later                                  # as text, wrongly
    assert match_filters({"at": earlier}, {"at": f"lt.{later}"})
    assert not match_filters({"at": later}, {"at": f"lt.{earlier}"})
    assert match_filters({"at": later}, {"at": f"gte.{earlier}"})


def test_a_number_is_compared_as_a_number_not_as_a_string():
    """A filter value arrives as text, so `gte.10` against a row holding 9
    would otherwise match: "9" > "10"."""
    assert not match_filters({"n": 9}, {"n": "gte.10"})
    assert match_filters({"n": 9}, {"n": "lt.10"})
    assert match_filters({"n": "9"}, {"n": "lt.10"})
    assert match_filters({"n": 10}, {"n": "gte.10"})


def test_a_value_that_is_no_timestamp_still_orders_as_text():
    assert match_filters({"section": "A1"}, {"section": "gte.A1"})
    assert not match_filters({"section": "A1"}, {"section": "gt.B2"})
    assert match_filters({"start_date": "2027-01-04"}, {"start_date": "lte.2027-01-20"})


def test_a_boolean_column_reads_as_the_database_reads_it():
    assert match_filters({"shared": True}, {"shared": "is.true"})
    assert match_filters({"shared": False}, {"shared": "is.false"})
    assert not match_filters({"shared": True}, {"shared": "is.false"})
    # Python writes `eq.True`, the services write `eq.true`; Postgres reads both.
    for spelled in ("true", "True"):
        assert match_filters({"shared": True}, {"shared": f"eq.{spelled}"})
        assert not match_filters({"shared": False}, {"shared": f"eq.{spelled}"})
        assert match_filters({"shared": False}, {"shared": f"neq.{spelled}"})


def test_an_unknown_operator_raises_instead_of_matching_everything():
    with pytest.raises(NotImplementedError, match="cs"):
        match_filters(dict(ROW), {"tags": "cs.{a}"})
    with pytest.raises(NotImplementedError, match="cs"):
        match_filters(dict(ROW), {"tags": "not.cs.{a}"})
    with pytest.raises(NotImplementedError, match="is.unknown"):
        match_filters(dict(ROW), {"ended_at": "is.unknown"})


class _Tables(TableRegistry):
    def build(self, name):
        m = MagicMock()
        m.select.return_value = [{"table": name}]
        return m


def test_the_registry_hands_out_one_handle_per_table():
    tables = _Tables()
    assert tables("sessions") is tables("sessions")
    assert tables("sessions") is not tables("messages")
    assert tables("sessions").select() == [{"table": "sessions"}]


def test_touched_is_false_for_a_verb_or_a_table_nobody_asked_for():
    tables = _Tables()
    tables("sessions").insert({})
    assert tables.touched("sessions", "insert")
    assert not tables.touched("sessions", "delete")
    assert not tables.touched("messages", "insert")   # never built at all


class _Rec(ScopeRecorder):
    def table(self, name):
        m = MagicMock()
        m.insert.side_effect = lambda row, **_k: self._note(op="insert", table=name, row=row)
        return m


def test_the_recorder_reads_the_scope_at_call_time():
    rec = _Rec()
    rec.table("graph_nodes").insert({"id": "n1"})
    with service_scope():
        rec.table("node_mastery_events").insert({"id": "e1"})
    rec.table("graph_nodes").insert({"id": "n2"})

    assert [c["service"] for c in rec.calls] == [False, True, False]
    assert [c["row"]["id"] for c in rec.of("insert", "graph_nodes")] == ["n1", "n2"]
    assert rec.of("update", "graph_nodes") == []


# ── in.(…) lists built with pg_quote_value ───────────────────────────────────


def test_a_quoted_in_list_matches_its_operands():
    """Every in-list the services build for anything but a bare id goes
    through `pg_quote_value`, so each operand arrives as `"abc"`. Comparing
    `abc` against `"abc"` matched NOTHING, and because the filter still
    "applied", the tests over those reads were exercising the empty branch
    while reading as though they covered the hit."""
    from db.connection import pg_quote_value

    quoted = "(" + ",".join(pg_quote_value(v) for v in ("n1", "n2")) + ")"
    assert match_filters({"id": "n1"}, {"id": f"in.{quoted}"})
    assert match_filters({"id": "n2"}, {"id": f"in.{quoted}"})
    assert not match_filters({"id": "n3"}, {"id": f"in.{quoted}"})


def test_a_quoted_operand_may_contain_a_comma():
    """Which is the whole reason `pg_quote_value` exists — a course called
    "Ethics, Law and Society" parses as two broken operands unquoted. Splitting
    on every comma tears it apart again inside the fake."""
    from db.connection import pg_quote_value

    name = "Ethics, Law and Society"
    quoted = "(" + ",".join(pg_quote_value(v) for v in (name, "Calculus")) + ")"
    assert match_filters({"course_name": name}, {"course_name": f"in.{quoted}"})
    assert match_filters({"course_name": "Calculus"}, {"course_name": f"in.{quoted}"})
    assert not match_filters({"course_name": "Ethics"}, {"course_name": f"in.{quoted}"})


def test_a_quoted_operand_may_contain_an_escaped_quote():
    from db.connection import pg_quote_value

    name = 'the "hard" one'
    quoted = f"({pg_quote_value(name)})"
    assert match_filters({"t": name}, {"t": f"in.{quoted}"})


def test_an_unquoted_in_list_still_works():
    assert match_filters({"id": "b"}, {"id": "in.(a,b,c)"})
    assert not match_filters({"id": "d"}, {"id": "in.(a,b,c)"})


def test_whitespace_is_kept_inside_quotes_and_trimmed_outside():
    assert match_filters({"id": "b"}, {"id": "in.(a, b ,c)"})
    assert match_filters({"id": " b "}, {"id": 'in.(" b ")'})
    assert not match_filters({"id": "b"}, {"id": 'in.(" b ")'})
