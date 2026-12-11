"""The gradebook's create and update assignment bodies take `due_date` as an
ISO day, like the calendar bodies (f05ba7c1e).

`assignments.due_date` is a DATE. The two bodies used to take any string up to
64 characters, so "someday" or "" reached PostgREST and came back as an
unhandled 500. The Gradebook's date input sends `YYYY-MM-DD` or `null`; a
datetime is accepted and stored as its day; a blank string means no date.
"""
import pytest

from tests.test_gradebook_routes import _base_rows, _patched, client


def _assignment_rows():
    rows = _base_rows()
    rows["gradebook_categories"] = []
    rows["assignments"] = [{"id": "a1", "enrollment_id": "enr1", "title": "Midterm"}]
    return rows


def _create(due_date):
    rs, t1, t2, rec = _patched(_assignment_rows())
    body = {"user_id": "u1", "course_id": "cs161", "title": "PS1"}
    if due_date is not ...:
        body["due_date"] = due_date
    with rs, t1, t2:
        r = client.post("/api/gradebook/assignments", json=body)
    return r, [d for (n, op, d) in rec if n == "assignments" and op == "insert"]


def _update(due_date):
    rs, t1, t2, rec = _patched(_assignment_rows())
    with rs, t1, t2:
        r = client.patch("/api/gradebook/assignments/a1",
                         json={"user_id": "u1", "due_date": due_date})
    return r, [d for (n, op, d) in rec if n == "assignments" and op == "update"]


@pytest.mark.parametrize("due_date", ["someday", "2026-13-01", "03/10/2026", "2026-3-1", 20260310])
def test_create_answers_422_for_a_due_date_that_is_not_an_iso_day(due_date):
    r, inserted = _create(due_date)
    assert r.status_code == 422
    assert inserted == []


@pytest.mark.parametrize("due_date", ["someday", "2026-02-30", "tomorrow at noon", 20260310])
def test_update_answers_422_for_a_due_date_that_is_not_an_iso_day(due_date):
    r, updated = _update(due_date)
    assert r.status_code == 422
    assert updated == []


@pytest.mark.parametrize(("sent", "stored"), [
    ("2026-03-10", "2026-03-10"),            # what the Gradebook's date input sends
    ("2026-03-10T23:59:00", "2026-03-10"),   # a datetime is stored as its day
    ("2026-03-10T23:59:00+00:00", "2026-03-10"),
    (" 2026-03-10 ", "2026-03-10"),
    (None, None),                            # the cleared date input
    ("", None),                              # blank means no date, never a DATE literal
    (..., None),                             # field omitted
])
def test_create_stores_the_day_or_no_date(sent, stored):
    r, inserted = _create(sent)
    assert r.status_code == 200
    (row,) = inserted
    assert row["due_date"] == stored


@pytest.mark.parametrize(("sent", "stored"), [
    ("2026-04-02", "2026-04-02"),
    ("2026-04-02T10:00:00", "2026-04-02"),
    (None, None),
    ("", None),
])
def test_update_stores_the_day_or_clears_the_date(sent, stored):
    r, updated = _update(sent)
    assert r.status_code == 200 and r.json() == {"updated": True}
    (patch_data,) = updated
    assert patch_data == {"due_date": stored}


def test_update_that_omits_the_due_date_leaves_it_alone():
    rs, t1, t2, rec = _patched(_assignment_rows())
    with rs, t1, t2:
        r = client.patch("/api/gradebook/assignments/a1",
                         json={"user_id": "u1", "title": "Midterm 1"})
    assert r.status_code == 200
    (patch_data,) = [d for (n, op, d) in rec if n == "assignments" and op == "update"]
    assert patch_data == {"title": "Midterm 1"}
