"""Tests for the per-process lru_caches (#98): the academics resolvers.

The autouse `_clear_lru_caches` fixture in conftest clears these before each
test, so each starts with an empty cache.

(The course-context cache tests went with `get_course_context` itself, deleted
as dead code in #558 review — see services/course_context_service.py's
docstring.)"""
from unittest.mock import MagicMock, patch

from services import academics


class TestOfferingCourseIdCache:
    def test_second_call_served_from_cache(self):
        calls = {"n": 0}

        def _table(name):
            m = MagicMock()
            def _select(*a, **k):
                calls["n"] += 1
                return [{"course_id": "c1"}]
            m.select.side_effect = _select
            return m

        with patch("services.academics.table", side_effect=_table):
            assert academics.offering_course_id("off1") == "c1"
            assert academics.offering_course_id("off1") == "c1"
        assert calls["n"] == 1  # only the first call hit the DB

    def test_distinct_offerings_not_conflated(self):
        def _table(name):
            m = MagicMock()
            def _select(cols, filters=None, **k):
                off = filters["id"].split(".")[-1]
                return [{"course_id": f"c-{off}"}]
            m.select.side_effect = _select
            return m

        with patch("services.academics.table", side_effect=_table):
            assert academics.offering_course_id("A") == "c-A"
            assert academics.offering_course_id("B") == "c-B"


class TestTermForOfferingCache:
    def _table(self, name):
        m = MagicMock()
        if name == "course_offerings":
            m.select.return_value = [{"term_id": "t1"}]
        elif name == "terms":
            m.select.return_value = [{"id": "t1", "name": "Fall 2026"}]
        else:
            m.select.return_value = []
        return m

    def test_returns_defensive_copy(self):
        with patch("services.academics.table", side_effect=self._table):
            t1 = academics.term_for_offering("off1")
            t1["name"] = "MUTATED"          # caller mutates the returned dict
            t2 = academics.term_for_offering("off1")
        assert t2["name"] == "Fall 2026"    # cache not corrupted
