"""gradescope_course_links_enrollment_key: one Gradescope link per enrollment.

`link_course` replaces a link by delete-then-insert, two statements. Before
migration 20261203100843 two concurrent POST /link calls could both delete and
both insert, leaving two links on one enrollment; every later sync then
answered "Multiple Gradescope links match" until the student linked again.
The unique key refuses the second insert (PostgREST 409, body code 23505).

The `gradescope_course_links` fake below keeps rows and enforces that key the
way the index does, raising from `insert` the `httpx.HTTPStatusError` that
`db.connection` raises. The other request is modelled explicitly: it writes
its link between this request's delete and its insert.

`unique=False` is an environment without the key (the migration skipped it
over existing duplicates, or has not run): the link is written as before.
"""
from __future__ import annotations

from unittest.mock import MagicMock

import httpx
import pytest

from services.gradescope import links
from services.gradescope.errors import AmbiguousLink
from tests.split_patches import patch_gradescope

USER, COURSE, ENROLLMENT = "u1", "course-1", "enr-1"


def _pg_error(code: str, message: str) -> httpx.HTTPStatusError:
    request = httpx.Request("POST", "http://test/rest/v1/gradescope_course_links")
    response = httpx.Response(409, request=request, json={
        "code": code, "details": None, "hint": None, "message": message,
    })
    return httpx.HTTPStatusError("Client error '409 Conflict'", request=request, response=response)


class _Links:
    """`gradescope_course_links`, with the one-link-per-enrollment key when
    `unique`. `racers` are other requests' writes: one runs after each of this
    request's deletes, before its insert."""

    def __init__(self, *, unique: bool = True, racers=()):
        self.unique = unique
        self.rows: list[dict] = []
        self.racers = list(racers)
        self.deletes: list[str] = []
        self.insert_calls = 0
        self._next_id = 0

    def add(self, enrollment_id: str, gradescope_course_id: str) -> dict:
        if self.unique and any(r["enrollment_id"] == enrollment_id for r in self.rows):
            raise _pg_error(
                "23505",
                'duplicate key value violates unique constraint '
                '"gradescope_course_links_enrollment_key"',
            )
        self._next_id += 1
        row = {"id": f"link-{self._next_id}", "enrollment_id": enrollment_id,
               "gradescope_course_id": gradescope_course_id, "last_synced_at": None}
        self.rows.append(row)
        return dict(row)

    @staticmethod
    def _ids(filters: dict) -> set[str]:
        value = filters["enrollment_id"]
        assert value.startswith("in.(") and value.endswith(")"), value
        return set(value[4:-1].split(","))

    def _delete(self, filters):
        self.deletes.append(filters["enrollment_id"])
        ids = self._ids(filters)
        gone = [r for r in self.rows if r["enrollment_id"] in ids]
        self.rows = [r for r in self.rows if r["enrollment_id"] not in ids]
        if self.racers:
            self.racers.pop(0)(self)
        return gone

    def _insert(self, row):
        self.insert_calls += 1
        return [self.add(row["enrollment_id"], row["gradescope_course_id"])]

    def _select(self, columns="*", filters=None, **_):
        ids = self._ids(filters)
        return [dict(r) for r in self.rows if r["enrollment_id"] in ids]

    def __call__(self, name):
        assert name == "gradescope_course_links", name
        handle = MagicMock()
        handle.delete.side_effect = lambda filters: self._delete(filters)
        handle.insert.side_effect = self._insert
        handle.select.side_effect = self._select
        return handle


def _other_request_links(course: str):
    return lambda store: store.add(ENROLLMENT, course)


def _link(store: _Links, course: str = "gs-mine", *, scoped=(ENROLLMENT,)):
    with patch_gradescope("table", side_effect=store), \
         patch_gradescope("_all_enrollments_for", return_value=list(scoped)), \
         patch_gradescope("enrollment_id_for", return_value=ENROLLMENT):
        return links.link_course(USER, COURSE, course)


def test_replacing_a_link_leaves_exactly_one():
    store = _Links()
    store.add(ENROLLMENT, "gs-old")
    link = _link(store)

    assert [(r["enrollment_id"], r["gradescope_course_id"]) for r in store.rows] == [
        (ENROLLMENT, "gs-mine")]
    assert link == {**store.rows[0], "sapling_course_id": COURSE}
    assert store.insert_calls == 1


def test_a_concurrent_link_is_replaced_instead_of_joined():
    """The other request's link lands between this one's delete and insert.
    The key refuses the insert; the link is replaced again, so the enrollment
    ends with one link, and the sync that follows is not ambiguous."""
    store = _Links(racers=[_other_request_links("gs-theirs")])
    store.add(ENROLLMENT, "gs-old")
    link = _link(store)

    assert [(r["enrollment_id"], r["gradescope_course_id"]) for r in store.rows] == [
        (ENROLLMENT, "gs-mine")]
    assert link["gradescope_course_id"] == "gs-mine" and link["id"] == store.rows[0]["id"]
    assert store.insert_calls == 2
    with patch_gradescope("table", side_effect=store), \
         patch_gradescope("_all_enrollments_for", return_value=[ENROLLMENT]):
        assert links.linked_course(USER, COURSE)[:2] == ("gs-mine", ENROLLMENT)


def test_a_concurrent_link_to_the_same_course_is_replaced_too():
    # Before the enrollment key this one hit the two-column key and was a 500.
    store = _Links(racers=[_other_request_links("gs-mine")])
    link = _link(store)

    assert len(store.rows) == 1 and link["id"] == store.rows[0]["id"]


def test_the_replace_covers_the_links_own_enrollment():
    """The scoped list comes from a different read than the enrollment the
    link is written on. A link already on that enrollment is replaced even
    when the scoped list does not name it: with the key in place, leaving it
    there would refuse every insert."""
    store = _Links()
    store.add(ENROLLMENT, "gs-old")
    _link(store, scoped=())

    assert [(r["enrollment_id"], r["gradescope_course_id"]) for r in store.rows] == [
        (ENROLLMENT, "gs-mine")]
    assert store.insert_calls == 1


def test_a_link_on_another_term_is_still_replaced_for_a_caller_that_names_no_semester():
    store = _Links()
    store.add("enr-last-term", "gs-old")
    _link(store, scoped=("enr-last-term", ENROLLMENT))

    assert [(r["enrollment_id"], r["gradescope_course_id"]) for r in store.rows] == [
        (ENROLLMENT, "gs-mine")]
    assert store.deletes == [f"in.(enr-last-term,{ENROLLMENT})"]


def test_a_refusal_that_keeps_coming_is_raised_after_a_bounded_number_of_tries():
    racers = [_other_request_links(f"gs-{n}") for n in range(links._LINK_ATTEMPTS + 2)]
    store = _Links(racers=racers)
    with pytest.raises(httpx.HTTPStatusError):
        _link(store)

    assert store.insert_calls == links._LINK_ATTEMPTS
    assert len(store.rows) == 1  # never two, whoever won


def test_a_conflict_that_is_not_the_key_is_not_retried():
    store = _Links()
    handle = MagicMock()
    handle.delete.return_value = []
    handle.insert.side_effect = _pg_error("23503", "violates foreign key constraint")
    with patch_gradescope("table", return_value=handle), \
         patch_gradescope("_all_enrollments_for", return_value=[ENROLLMENT]), \
         patch_gradescope("enrollment_id_for", return_value=ENROLLMENT):
        with pytest.raises(httpx.HTTPStatusError):
            links.link_course(USER, COURSE, "gs-mine")

    assert handle.insert.call_count == 1 and store.rows == []


def test_without_the_key_a_link_is_written_as_before():
    """No key: the insert is accepted and nothing errors. The second row this
    race leaves is what the key prevents (and what sync then reports)."""
    store = _Links(unique=False, racers=[_other_request_links("gs-theirs")])
    link = _link(store)

    assert link["gradescope_course_id"] == "gs-mine" and store.insert_calls == 1
    assert len(store.rows) == 2
    with patch_gradescope("table", side_effect=store), \
         patch_gradescope("_all_enrollments_for", return_value=[ENROLLMENT]), \
         patch_gradescope("current_term", return_value=None):
        with pytest.raises(AmbiguousLink):
            links.linked_course(USER, COURSE)
