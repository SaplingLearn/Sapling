"""#598: what the inline hero card costs a quiz submit, counted.

The G8 block (`services/quiz/submission.py::_gamification_block`) builds the
`/api/gamification/me` snapshot inline, which puts every read in
`services/gamification_service.py::me_snapshot` on the submit's critical path.
The issue's claim was "four extra sequential reads"; these tests COUNT them
rather than estimating, so a later change that adds a fifth — or that loses the
catalog cache — fails here instead of in a profiler.

Each read is one `table(...)` resolution followed by one PostgREST round trip:
every one of the four comes back short of `MAX_ROWS` (the live catalog is ~40
rows and a student's earned set is smaller), so `page_all` terminates on its
first page.
"""
import collections

import pytest

from services import gamification_service
from tests import test_quiz_gamification_g8 as g8

pytestmark = pytest.mark.usefixtures("no_sync_db_on_loop")


class _ReadCounter:
    """A `GamificationWorld` whose `table()` resolutions are tallied by name."""

    def __init__(self):
        self.world = g8.GamificationWorld()
        self.reads: collections.Counter = collections.Counter()
        inner = self.world.tables
        self.world.tables = self._wrap(inner)

    def _wrap(self, inner):
        def tables(name):
            self.reads[name] += 1
            return inner(name)
        return tables

    def submit(self):
        r = g8._submit(world=self.world)
        assert r.status_code == 200, r.text
        return r.json()

    def snapshot(self):
        return gamification_service.me_snapshot(self.world_user)

    world_user = "user_andres"


def _reads_for(submits: int) -> collections.Counter:
    counter = _ReadCounter()
    for _ in range(submits):
        counter.submit()
    return counter.reads


class TestSubmitReadBudget:
    def test_a_cold_process_pays_four_reads(self):
        """The four #598 names on a process whose catalog cache is empty.

        The autouse `_clear_lru_caches` fixture has just emptied it, so this is
        the first-submit-after-boot cost.
        """
        reads = _reads_for(1)
        assert dict(reads) == {
            "users": 1,
            "user_achievements": 1,
            "achievements": 1,
            "xp_events": 1,
        }
        assert sum(reads.values()) == 4

    def test_every_later_submit_pays_three(self):
        """The live catalog is read once per process, not once per submit."""
        reads = _reads_for(4)
        assert reads["achievements"] == 1, (
            "the live-catalog count is global and byte-identical per submit; "
            "it must come off the lru_cache after the first read"
        )
        # The other three are per-student and per-moment: still one each.
        assert reads["users"] == 4
        assert reads["user_achievements"] == 4
        assert reads["xp_events"] == 4
        # 4 cold + 3 + 3 + 3 warm.
        assert sum(reads.values()) == 13

    def test_the_numbers_are_unchanged_by_the_cache(self):
        """Caching the denominator must not move the card's values."""
        counter = _ReadCounter()
        first = counter.submit()["gamification"]
        second = counter.submit()["gamification"]
        assert first["total_count"] == second["total_count"] == 3
        assert first["earned_count"] == second["earned_count"] == 1


def test_a_submit_reads_its_concept_node_once(monkeypatch):
    """The name for the quiz-context prompt comes off the node the submit
    already loaded, not from a second read of the same row (#598)."""
    selects: list[str] = []
    inner = g8._quiz_tables

    def tables(name):
        mock = inner(name)
        if name == "graph_nodes":
            rows = mock.select.return_value

            def select(columns="*", **_):
                selects.append(columns)
                return rows
            mock.select.side_effect = select
        return mock

    monkeypatch.setattr(g8, "_quiz_tables", tables)
    r = g8._submit()

    assert r.status_code == 200, r.text
    assert selects == ["concept_name,mastery_score,course_id"]
