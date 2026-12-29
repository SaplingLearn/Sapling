"""Quiz v2 chunk profiles run in-process after indexing (spec §16.1, Trov 199).

The job queue that used to carry `quiz_v2.profile_chunk` was dropped
(2026-12-20); with no worker in production nothing had ever profiled a chunk.
`services/quiz_v2_chunk_profiles.py::schedule_chunk_profiles` now runs each
profile on a small pool in the indexing process. Pinned here: what is
scheduled, on which thread and for whom, that it never raises or blocks, and
that the indexer hands every chunk it wrote to it.
"""
from __future__ import annotations

import threading
from unittest.mock import patch

import pytest

from services import quiz_v2_chunk_profiles as cp


@pytest.fixture
def pool():
    """Profiles allowed (as in real mode outside pytest), and a fresh pool."""
    cp.shutdown_profile_pool()
    with patch.object(cp, "_background_allowed", return_value=True):
        yield
    cp.shutdown_profile_pool()


def _drain() -> None:
    """Wait for everything the pool was given."""
    executor = cp._pool_instance
    if executor is not None:
        executor.shutdown(wait=True)
    cp._pool_instance = None


def test_each_chunk_is_profiled_once_off_the_callers_thread_for_the_uploader(pool):
    from services import llm_budget
    from services.request_context import current_acting_user

    seen = []

    def profile(chunk_id, *, user_id, course_id=None):
        seen.append((chunk_id, user_id, course_id, threading.current_thread().name,
                     current_acting_user(), llm_budget._BACKGROUND.get()))
        return True

    with patch.object(cp, "profile_chunk", side_effect=profile):
        assert cp.schedule_chunk_profiles(["c1", "c2", "c1", ""], user_id="u1") == 2
        _drain()
    assert sorted(s[0] for s in seen) == ["c1", "c2"]
    for _chunk, user, course, thread, actor, background in seen:
        assert (user, course) == ("u1", None)
        assert thread.startswith("chunk-profiles")
        # the uploader's usage, never refused by the LLM budget
        assert actor == "u1" and background is True
    assert current_acting_user() is None


def test_nothing_is_scheduled_without_an_uploader_or_outside_real_mode():
    with patch.object(cp, "profile_chunk") as profile:
        # under pytest (and in function mode) profiles are never scheduled
        assert cp._background_allowed() is False
        assert cp.schedule_chunk_profiles(["c1"], user_id="u1") == 0
        with patch.object(cp, "_background_allowed", return_value=True):
            assert cp.schedule_chunk_profiles(["c1"], user_id="") == 0
    profile.assert_not_called()


def test_function_mode_schedules_nothing(monkeypatch):
    """The E2E lane's quiz journeys are written against unprofiled chunks."""
    import sys

    from agents import _providers

    monkeypatch.delitem(sys.modules, "pytest")
    try:
        with patch.object(_providers, "model_mode", return_value="function"):
            assert cp._background_allowed() is False
        with patch.object(_providers, "model_mode", return_value="real"):
            assert cp._background_allowed() is True
    finally:
        sys.modules["pytest"] = pytest


def test_a_closed_pool_drops_the_rest_and_never_raises(pool):
    class Closed:
        def submit(self, *a, **k):
            raise RuntimeError("cannot schedule new futures after shutdown")

    with patch.object(cp, "_pool", return_value=Closed()):
        assert cp.schedule_chunk_profiles(["c1", "c2"], user_id="u1") == 0


def test_a_failing_profile_stays_on_the_pool(pool, caplog):
    """profile_chunk logs its own failures; even one that escaped would end
    in its future, never in the indexing caller."""
    with patch.object(cp, "profile_chunk", side_effect=RuntimeError("boom")):
        assert cp.schedule_chunk_profiles(["c1"], user_id="u1") == 1
        _drain()


def test_shutdown_drops_the_queued_profiles(pool):
    started, release = threading.Event(), threading.Event()
    ran = []

    def profile(chunk_id, **_k):
        ran.append(chunk_id)
        started.set()
        release.wait(5)

    with patch.object(cp, "PROFILE_WORKERS", 1), \
         patch.object(cp, "profile_chunk", side_effect=profile):
        cp.schedule_chunk_profiles(["c1", "c2", "c3"], user_id="u1")
        assert started.wait(5)
        cp.shutdown_profile_pool()  # c2 and c3 are still queued: dropped
        release.set()
    assert ran == ["c1"]
    cp.shutdown_profile_pool()  # idempotent


def test_the_indexer_hands_every_chunk_it_wrote_to_the_profiler():
    from services import document_indexing as di

    with patch.object(cp, "schedule_chunk_profiles") as schedule:
        di._schedule_quiz_v2_profiles(("c1", "c2"), doc_id="d1", user_id="u1")
        di._schedule_quiz_v2_profiles((), doc_id="d1", user_id="u1")
    schedule.assert_called_once_with(["c1", "c2"], user_id="u1")


def test_the_indexer_never_fails_an_upload_for_a_profile(caplog):
    from services import document_indexing as di

    with patch.object(cp, "schedule_chunk_profiles", side_effect=RuntimeError("down")), \
         caplog.at_level("WARNING"):
        di._schedule_quiz_v2_profiles(("c1",), doc_id="d1", user_id="u1")
    assert any("could not schedule chunk profiles" in r.getMessage() for r in caplog.records)


def test_the_first_index_attempt_runs_here():
    from services import document_indexing as di

    with patch.object(di, "index_document") as index:
        di.schedule_document_index("d1", "u1")
    index.assert_called_once_with("d1")


def test_the_course_context_refresh_runs_here():
    from services import course_context_service as ccs

    with patch.object(ccs, "update_course_context") as update:
        ccs.refresh_course_context("off-1")
        ccs.refresh_course_context("")
    update.assert_called_once_with("off-1")
