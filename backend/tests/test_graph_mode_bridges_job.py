"""The `graph.bridges.refresh` job (services/graph_mode/jobs.py): when it is
queued, what the handler does, and the places that queue it.

`refresh_bridges` itself is tests/test_graph_mode_bridges.py; here it is a
recorder, so these pin the queue's side: the flags, the payload, the dedupe
key, and that nothing ever runs inline.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

import pytest

import services.graph_mode as graph_mode
from services import graph_service as gs
from services import jobs
from services.documents import post_roll, scan
from services.feature_flags import Resolution
from services.graph_mode import jobs as bridge_jobs
from services.llm_budget import LLMBudgetExceeded
from services.request_context import current_acting_user

UID = "user_bridges"


def _flags(**variants):
    """`graph_mode` and `jobs_queue` resolved as given (default: both on)."""
    state = {"graph_mode": "on", "jobs_queue": "on", **variants}

    def explain(key, user_id=None, **_):
        return Resolution(state[key], "default", "")

    return patch("services.feature_flags.explain", side_effect=explain)


@pytest.fixture
def refresh(monkeypatch):
    """`refresh_bridges` as a recorder (who it ran for, and as whom)."""
    calls = []

    async def fake_refresh(user_id):
        calls.append((user_id, current_acting_user()))
        return {"courses": 2, "course_pairs": 1, "bridges": 1}

    monkeypatch.setattr(bridge_jobs, "refresh_bridges", fake_refresh)
    return calls


# ── registration ────────────────────────────────────────────────────────────


def test_the_worker_loads_the_handler():
    from worker.__main__ import HANDLER_MODULES, load_handlers

    assert "services.graph_mode.jobs" in HANDLER_MODULES
    assert "graph.bridges.refresh" in load_handlers()
    assert jobs.get_handler("graph.bridges.refresh") is bridge_jobs._run_bridges_refresh_job
    assert graph_mode.BRIDGES_JOB == "graph.bridges.refresh"


# ── when it is queued ───────────────────────────────────────────────────────


def test_both_flags_on_enqueues_one_deduped_job_with_the_user_id_only(refresh):
    with _flags() as explain, \
         patch.object(jobs, "rpc", return_value=[{"id": "j1", "inserted": True}]) as rpc:
        assert graph_mode.schedule_bridges_refresh(UID) is True

    rpc.assert_called_once()
    name, args = rpc.call_args.args
    assert name == "enqueue_job"
    assert args["p_type"] == "graph.bridges.refresh"
    assert args["p_payload"] == {"user_id": UID}
    assert args["p_dedupe_key"] == f"bridges:{UID}"
    # Both flags are resolved for the student whose action triggered it.
    assert [c.args for c in explain.call_args_list] == [
        ("graph_mode", UID), ("jobs_queue", UID)]
    assert refresh == []


@pytest.mark.parametrize("off", ["jobs_queue", "graph_mode"])
def test_either_flag_off_enqueues_nothing_and_runs_nothing_inline(refresh, off):
    with _flags(**{off: "off"}), patch.object(jobs, "rpc") as rpc:
        assert graph_mode.schedule_bridges_refresh(UID) is False

    rpc.assert_not_called()
    assert refresh == []


def test_flags_default_off_with_no_stored_config(refresh):
    # The hermetic Supabase stub answers every read with no rows.
    with patch.object(jobs, "rpc") as rpc:
        assert graph_mode.schedule_bridges_refresh(UID) is False
    rpc.assert_not_called()
    assert refresh == []


def test_a_failed_enqueue_is_swallowed_and_still_runs_nothing_inline(refresh):
    with _flags(), patch.object(jobs, "rpc", side_effect=RuntimeError("PGRST202")):
        assert graph_mode.schedule_bridges_refresh(UID) is False
    assert refresh == []


def test_an_unreadable_flag_is_swallowed(refresh):
    with patch("services.feature_flags.explain", side_effect=RuntimeError("store down")), \
         patch.object(jobs, "rpc") as rpc:
        assert graph_mode.schedule_bridges_refresh(UID) is False
    rpc.assert_not_called()


@pytest.mark.parametrize("bad", ["", None, 7])
def test_no_user_does_nothing(refresh, bad):
    with patch("services.feature_flags.explain") as explain, patch.object(jobs, "rpc") as rpc:
        assert graph_mode.schedule_bridges_refresh(bad) is False
    explain.assert_not_called()
    rpc.assert_not_called()


# ── the handler ─────────────────────────────────────────────────────────────


def test_the_handler_runs_the_refresh_as_the_student(refresh):
    bridge_jobs._run_bridges_refresh_job({"user_id": UID})

    # Usage attribution and the daily model budget follow the acting user.
    assert refresh == [(UID, UID)]
    assert current_acting_user() is None  # reset for the worker's next job


def test_the_handler_is_safe_to_run_twice(refresh):
    bridge_jobs._run_bridges_refresh_job({"user_id": UID})
    bridge_jobs._run_bridges_refresh_job({"user_id": UID})

    assert refresh == [(UID, UID), (UID, UID)]


@pytest.mark.parametrize("payload", [{}, None, {"user_id": ""}, {"user_id": 7}])
def test_the_handler_dead_letters_a_payload_without_a_user(refresh, payload):
    with pytest.raises(jobs.PermanentJobError):
        bridge_jobs._run_bridges_refresh_job(payload)
    assert refresh == []


def test_a_student_over_their_model_budget_completes_the_job_without_a_retry(monkeypatch):
    async def over_budget(user_id):
        raise LLMBudgetExceeded(
            limit=10, used=10, reset_at=datetime.now(timezone.utc) + timedelta(hours=1))

    monkeypatch.setattr(bridge_jobs, "refresh_bridges", over_budget)

    assert bridge_jobs._run_bridges_refresh_job({"user_id": UID}) is None


def test_any_other_failure_raises_so_the_queue_retries(monkeypatch):
    async def broken(user_id):
        raise RuntimeError("provider down")

    monkeypatch.setattr(bridge_jobs, "refresh_bridges", broken)

    with pytest.raises(RuntimeError, match="provider down"):
        bridge_jobs._run_bridges_refresh_job({"user_id": UID})
    assert current_acting_user() is None


# ── where it is queued from ─────────────────────────────────────────────────


@pytest.fixture
def scheduled(monkeypatch):
    """Every enqueue point reaches the queue through this one function."""
    calls = []
    monkeypatch.setattr(
        graph_mode, "schedule_bridges_refresh", lambda user_id: calls.append(user_id) or True)
    return calls


def test_the_upload_post_roll_queues_a_refresh_for_the_uploader(scheduled):
    post_roll._refresh_concept_bridges(UID)

    assert scheduled == [UID]


def test_the_upload_post_roll_is_behind_the_flags_end_to_end(refresh):
    with _flags(jobs_queue="off"), patch.object(jobs, "rpc") as rpc:
        post_roll._refresh_concept_bridges(UID)
    rpc.assert_not_called()

    with _flags(), patch.object(jobs, "rpc", return_value=[{"id": "j", "inserted": True}]) as rpc:
        post_roll._refresh_concept_bridges(UID)
    assert rpc.call_args.args[1]["p_dedupe_key"] == f"bridges:{UID}"
    assert refresh == []


def test_the_queued_upload_pipelines_post_roll_includes_the_refresh():
    from services import document_jobs as dj

    docs = MagicMock()
    with patch("services.document_indexing.schedule_document_index"):
        dj._post_roll(docs, user_id=UID, offering_id="off-1", doc_id="doc-1",
                      course_id="c1", concept_names=[])

    docs._refresh_concept_bridges.assert_called_once_with(UID)
    docs._refresh_course_context.assert_called_once_with("off-1", UID)


def _scan_tables(before: int, after: int):
    """`graph_nodes` answers the scan's three reads: the existing concepts,
    then the node count after the write."""
    reads = iter([
        [{"id": f"n{i}", "concept_name": f"Concept {i}"} for i in range(before)],
        [{"id": f"n{i}"} for i in range(after)],
    ])

    def table(name):
        handle = MagicMock(name=f"table({name})")
        handle.select.side_effect = lambda *a, **k: next(reads)
        return handle

    return table


def test_a_concept_scan_that_adds_concepts_queues_a_refresh(scheduled):
    with patch.object(scan, "table", side_effect=_scan_tables(before=1, after=3)), \
         patch.object(scan, "_course_label", return_value="CS 101"), \
         patch.object(scan, "_extend_concepts", return_value=["Momentum", "Convexity"]), \
         patch.object(scan, "apply_graph_update"):
        out = scan._scan_concepts_for_course(UID, "course-1")

    assert out["added"] == 2
    assert scheduled == [UID]


def test_a_concept_scan_that_adds_nothing_queues_nothing(scheduled):
    with patch.object(scan, "table", side_effect=_scan_tables(before=2, after=2)), \
         patch.object(scan, "_course_label", return_value="CS 101"), \
         patch.object(scan, "_extend_concepts", return_value=["Concept 0"]), \
         patch.object(scan, "apply_graph_update"):
        out = scan._scan_concepts_for_course(UID, "course-1")

    assert out["added"] == 0
    assert scheduled == []


def _course_tables(name):
    handle = MagicMock(name=f"table({name})")
    handle.select.return_value = [{"id": "bio-101"}] if name == "courses" else []
    handle.insert.side_effect = lambda data: [data]
    return handle


def test_adding_a_course_queues_a_refresh(scheduled):
    with patch.object(gs, "table", side_effect=_course_tables), \
         patch("services.academics.user_offering_ids_for_course", return_value=[]), \
         patch("services.academics.resolve_offering", return_value="off-new"), \
         patch("services.course_context_service.refresh_course_context"):
        result = gs.add_course(UID, "bio-101")

    assert result == {"course_id": "bio-101", "already_existed": False}
    assert scheduled == [UID]


def test_a_course_that_was_not_added_queues_nothing(scheduled):
    with patch.object(gs, "table", side_effect=_course_tables), \
         patch("services.academics.user_offering_ids_for_course", return_value=["off-old"]), \
         patch("services.academics.term_for_offering", return_value={"label": "Fall 2025"}):
        result = gs.add_course(UID, "bio-101")

    assert result["already_existed"] is True
    assert scheduled == []


def test_adding_a_course_is_behind_the_flags_end_to_end(refresh):
    def add():
        with patch.object(gs, "table", side_effect=_course_tables), \
             patch("services.academics.user_offering_ids_for_course", return_value=[]), \
             patch("services.academics.resolve_offering", return_value="off-new"), \
             patch("services.course_context_service.refresh_course_context"):
            return gs.add_course(UID, "bio-101")

    with _flags(jobs_queue="off"), patch.object(jobs, "rpc") as rpc:
        assert add()["already_existed"] is False
    rpc.assert_not_called()

    with _flags(), patch.object(jobs, "rpc", return_value=[{"id": "j", "inserted": True}]) as rpc:
        assert add()["already_existed"] is False
    name, args = rpc.call_args.args
    assert (name, args["p_type"], args["p_payload"]) == (
        "enqueue_job", "graph.bridges.refresh", {"user_id": UID})
    assert refresh == []
