"""An upload is saved BEFORE its graph merge, so a duplicate merges nothing.

Both upload routes start with a replay lookup that is check-then-act: two
attempts carrying one X-Request-ID can both miss it and both run the
pipeline. The unique (user_id, request_id) key (20261203100843) then lets one
documents insert through. While that insert came last, the attempt that lost
it had already merged its concepts into the graph (`apply_graph_update`, an
upsert that two concurrent runs both get through), saved its syllabus dates
and run the graph backstop.

The inline paths now save between extraction and the merge
(`services.documents.persistence.DocumentSave`, handed to the pipeline as its
`before_merge` step). These tests run two real attempts of one request
against a `documents` fake that enforces the key: the second attempt starts
right after the first one's lookup missed, runs to its end and saves; the
first then finishes its own pipeline and has its insert refused with the 409
(SQLSTATE 23505) `db.connection` raises. Nothing patches `_persist_document`,
`_existing_doc_by_request_id` or the pipeline: the real save, the real
read-back and the real `run_document_agents` run, and `apply_graph_update` is
counted where each caller looks it up.

The queued path (`services/document_jobs.py`) is not changed and not covered
here: its worker owns the upload row through an owner-fenced compare-and-swap
before it merges, and duplicates of the request watch that row
(tests/test_document_upload_jobs.py, tests/test_upload_request_key.py).
"""
from __future__ import annotations

import asyncio
import contextlib
import io
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from agents import document as document_agents
from services import document_jobs as dj
from services.documents import persistence
from services.documents.persistence import DocumentSave, UploadNotSaved, UploadSuperseded
from tests.split_patches import patch_documents
from tests.test_upload_request_key import (
    OFFERING,
    REQUEST_ID,
    USER,
    _Documents,
    _pg_error,
    _result,
    _text,
)
from tests.test_upload_sse_state import _agent_patches, _parse_sse


def _app():
    from main import app

    return app


def _sync_post(request_id: str = REQUEST_ID, **client_kwargs):
    return TestClient(_app(), **client_kwargs).post(
        "/api/documents/upload/sync",
        files={"file": ("notes.pdf", io.BytesIO(b"%PDF-1.4 x"), "application/pdf")},
        data={"course_id": "c-1", "user_id": USER},
        headers={"X-Request-ID": request_id},
    )


def _stream_post(request_id: str = REQUEST_ID) -> list[tuple[str, dict]]:
    with TestClient(_app()).stream(
        "POST", "/api/documents/upload",
        files={"file": ("notes.pdf", io.BytesIO(b"%PDF-1.4 x"), "application/pdf")},
        data={"course_id": "c-1", "user_id": USER},
        headers={"X-Request-ID": request_id},
    ) as r:
        assert r.status_code == 200
        return _parse_sse(r.read())


@contextlib.contextmanager
def _upload_env(docs: _Documents):
    """Both upload routes over the `documents` fake with the REAL pipeline:
    only the three model calls are stubbed. `merge` is `apply_graph_update`
    as the pipeline's merge AND the graph backstop look it up; `order` is
    the sequence of documents inserts and merges as they happened."""
    order: list[str] = []
    merge = MagicMock(side_effect=lambda *a, **k: order.append("merge"))
    real_insert = docs.insert

    def _insert(row):
        order.append("insert")
        return real_insert(row)

    with contextlib.ExitStack() as stack:
        enter = stack.enter_context
        enter(patch.object(docs, "insert", _insert))
        enter(patch_documents("_validate_user"))
        enter(patch_documents("require_course_enrollment", return_value=OFFERING))
        enter(patch.object(dj, "flag_on", return_value=False))
        enter(patch_documents("extract_text_from_file", return_value=_text()))
        enter(patch_documents("table", side_effect=docs))
        for agent_patch in _agent_patches()[:3]:  # classifier, summary, concepts
            enter(agent_patch)
        enter(patch("agents.tools.graph.apply_graph_update", merge))
        enter(patch_documents("apply_graph_update", merge))
        enter(patch.object(persistence.events_service, "log_event"))
        enter(patch_documents("award_xp_safe"))
        yield SimpleNamespace(
            merge=merge, order=order,
            syllabus=enter(patch_documents("_save_orchestrator_syllabus")),
            spawn=enter(patch_documents("_spawn_post_roll")),
            # the post-response index (+ the learning loop's check-item
            # drafting, one chained task: services/documents/post_roll.py)
            sched=enter(patch_documents("_index_then_check_items")),
            refresh=enter(patch_documents("_refresh_course_context")),
            achievements=enter(patch_documents("_check_upload_achievements")),
        )


# ── two attempts of one request: one merge ──────────────────────────────────


def test_two_racing_sync_uploads_merge_once_and_both_answer_with_the_one_document():
    docs = _Documents()
    winner: dict = {}
    docs.racer = lambda: winner.update(response=_sync_post())
    with _upload_env(docs) as env:
        lost = _sync_post()
        replayed = _sync_post()  # a later retry takes the lookup at the top

    assert lost.status_code == 200 and winner["response"].status_code == 200
    (saved,) = docs.live()
    # Both attempts ran the pipeline to the insert; the key let one through.
    assert docs.insert_calls == 2
    assert env.merge.call_count == 1
    # The winner saved first and then merged; the loser stopped at its insert.
    assert env.order == ["insert", "merge", "insert"]
    assert winner["response"].json()["id"] == saved["id"]
    assert lost.json()["id"] == saved["id"]
    # The loser's answer is the replay's, byte for byte.
    assert lost.content == replayed.content
    assert lost.json()["categories"] == []
    # One document's worth of side effects: the winner's.
    assert env.syllabus.call_count == 1
    assert env.sched.call_count == 1
    assert env.refresh.call_count == 1
    assert env.achievements.call_count == 1


def test_two_racing_stream_uploads_merge_once_and_the_loser_reports_the_winner():
    docs = _Documents()
    winner: dict = {}
    docs.racer = lambda: winner.update(events=_stream_post())
    with _upload_env(docs) as env:
        lost = _stream_post()

    (saved,) = docs.live()
    assert docs.insert_calls == 2
    assert env.merge.call_count == 1
    assert env.order == ["insert", "merge", "insert"]

    won_steps = [(t, d["step"]) for t, d in winner["events"]]
    assert ("progress", "graph_updated") in won_steps
    assert won_steps[-2:] == [("result", "finalize"), ("status", "done")]
    assert winner["events"][-1][1]["data"] == {"document_id": saved["id"]}

    # The loser never reached the merge, and ends as an idempotent replay
    # does: the saved document's result, then done with its id.
    lost_steps = [(t, d["step"]) for t, d in lost]
    assert ("progress", "graph_updated") not in lost_steps
    assert ("error", "failed") not in lost_steps
    assert lost_steps[-2:] == [("result", "finalize"), ("status", "done")]
    assert lost[-2][1]["message"] == "Already processed (idempotent replay)."
    assert lost[-2][1]["data"]["summary"]["abstract"] == "Fresh abstract."
    assert lost[-1][1]["data"] == {"document_id": saved["id"], "request_id": REQUEST_ID}
    # The winner's request ran the side effects; this one added none.
    assert env.syllabus.call_count == 1
    assert env.spawn.call_count == 1


def test_a_stream_and_a_sync_upload_of_one_request_merge_once():
    """The key does not care which route an attempt came through."""
    docs = _Documents()
    winner: dict = {}
    docs.racer = lambda: winner.update(response=_sync_post())
    with _upload_env(docs) as env:
        lost = _stream_post()

    (saved,) = docs.live()
    assert env.merge.call_count == 1
    assert winner["response"].json()["id"] == saved["id"]
    assert lost[-1][1]["data"]["document_id"] == saved["id"]
    env.spawn.assert_not_called()


# ── one attempt: the save comes first, and what a failure after it means ────


@pytest.mark.parametrize("upload", [_sync_post, _stream_post], ids=["sync", "stream"])
def test_a_lone_upload_saves_then_merges_once(upload):
    docs = _Documents()
    with _upload_env(docs) as env:
        upload()

    assert len(docs.live()) == 1
    assert env.order == ["insert", "merge"]


def test_sync_upload_whose_merge_fails_after_the_save_keeps_the_document():
    """The row is in the library, so the answer is that row and not a 502;
    the backstop is the merge's one retry, whatever the category."""
    docs = _Documents()
    with _upload_env(docs) as env:
        env.merge.side_effect = [RuntimeError("graph write refused"), None]
        r = _sync_post()

    assert r.status_code == 200
    (saved,) = docs.live()
    assert r.json()["id"] == saved["id"]
    assert env.merge.call_count == 2  # the merge, then the backstop
    assert env.sched.call_count == 1


def test_stream_upload_whose_merge_fails_after_the_save_still_ends_saved():
    docs = _Documents()
    with _upload_env(docs) as env:
        env.merge.side_effect = [RuntimeError("graph write refused"), None]
        events = _stream_post()

    (saved,) = docs.live()
    steps = [(t, d["step"]) for t, d in events]
    assert ("error", "failed") not in steps
    assert steps[-2:] == [("result", "finalize"), ("status", "done")]
    assert events[-2][1]["data"]["graph_updated"] is False
    assert events[-1][1]["data"] == {"document_id": saved["id"]}
    assert env.merge.call_count == 2
    assert env.spawn.call_count == 1


def test_sync_upload_whose_insert_is_refused_for_another_reason_merges_nothing():
    """No winner to answer with: the insert's own error, as before, and no
    graph write for a document that was not saved."""
    docs = _Documents()
    refused = MagicMock(side_effect=_pg_error(409, "23503", "violates foreign key constraint"))
    with _upload_env(docs) as env, patch.object(docs, "insert", refused):
        r = _sync_post(raise_server_exceptions=False)

    assert r.status_code == 500
    assert docs.rows == []
    env.merge.assert_not_called()
    env.syllabus.assert_not_called()
    env.sched.assert_not_called()


def test_stream_upload_whose_insert_is_refused_for_another_reason_merges_nothing():
    docs = _Documents()
    refused = MagicMock(side_effect=_pg_error(409, "23503", "violates foreign key constraint"))
    with _upload_env(docs) as env, patch.object(docs, "insert", refused):
        events = _stream_post()

    steps = [(t, d["step"]) for t, d in events]
    assert steps[-2:] == [("error", "failed"), ("status", "done")]
    assert "could not be saved" in events[-2][1]["message"]
    assert ("result", "finalize") not in steps
    env.merge.assert_not_called()
    env.syllabus.assert_not_called()
    env.spawn.assert_not_called()


# ── an insert that commits and still raises ─────────────────────────────────
#
# The answer to an insert can be lost after the row is written: a read
# timeout or a reset connection on a large sealed row. The row found under
# the request id is then THIS attempt's own. Read as "another attempt saved
# it first", the upload answered as a replay and ran none of its own merge,
# syllabus save or index scheduling, and no other attempt ever would.


def _commits_then_raises(docs: _Documents, exc: Exception):
    real = docs.insert

    def insert(row):
        real(row)
        raise exc

    return insert


def _persist(docs: _Documents):
    return persistence._persist_document(
        user_id=USER, offering_id=OFFERING, filename="notes.pdf", result=_result(),
        request_id=REQUEST_ID, course_id="c-1", char_count=10, extracted_text="text",
    )


def test_an_insert_that_commits_and_then_times_out_is_this_attempts_own_save():
    docs = _Documents()
    lost_answer = httpx.ReadTimeout("timed out")
    with patch.object(docs, "insert", _commits_then_raises(docs, lost_answer)), \
         patch_documents("table", side_effect=docs), \
         patch_documents("award_xp_safe") as award, \
         patch.object(persistence.events_service, "log_event") as log_event:
        doc_id, row = _persist(docs)

    (saved,) = docs.live()
    assert doc_id == saved["id"] == row["id"]
    # Returned in the shape a clean insert returns: plaintext, no text column.
    assert row["summary"] == "A concise overview." and "extracted_text" not in row
    # The side effects of a saved document ran, once.
    assert award.call_count == 1 and award.call_args.kwargs["source_id"] == doc_id
    assert log_event.call_count == 1


def test_an_insert_that_fails_without_writing_is_raised_as_itself():
    docs = _Documents()
    boom = httpx.ReadTimeout("timed out")
    with patch.object(docs, "insert", MagicMock(side_effect=boom)), \
         patch_documents("table", side_effect=docs), \
         patch_documents("award_xp_safe") as award:
        with pytest.raises(httpx.ReadTimeout) as raised:
            _persist(docs)

    assert raised.value is boom
    award.assert_not_called()


def test_a_read_back_that_fails_too_leaves_the_inserts_own_error():
    docs = _Documents()
    boom = httpx.ReadTimeout("timed out")
    with patch.object(docs, "insert", _commits_then_raises(docs, boom)), \
         patch.object(docs, "select", MagicMock(side_effect=httpx.ConnectError("down"))), \
         patch_documents("table", side_effect=docs), \
         patch_documents("award_xp_safe") as award:
        with pytest.raises(httpx.ReadTimeout) as raised:
            _persist(docs)

    assert raised.value is boom
    award.assert_not_called()


@pytest.mark.parametrize("refusal", [
    _pg_error(409, "23505", "duplicate key value violates unique constraint"),
    _pg_error(409, "23503", "violates foreign key constraint"),
    _pg_error(400, "PGRST102", "bad request"),
], ids=["unique", "foreign_key", "bad_request"])
def test_a_refusal_postgrest_answered_is_not_read_back(refusal):
    """A 4xx is the database saying no: nothing was written, so there is
    nothing to look for and the refusal is raised with no further read."""
    docs = _Documents()
    reads = MagicMock(side_effect=docs.select)
    with patch.object(docs, "insert", MagicMock(side_effect=refusal)), \
         patch.object(docs, "select", reads), \
         patch_documents("table", side_effect=docs), patch_documents("award_xp_safe"):
        with pytest.raises(httpx.HTTPStatusError):
            _persist(docs)

    reads.assert_not_called()


@pytest.mark.parametrize("upload", [_sync_post, _stream_post], ids=["sync", "stream"])
def test_an_upload_whose_insert_answer_was_lost_still_finishes_its_own_work(upload):
    docs = _Documents()
    with patch.object(docs, "insert", _commits_then_raises(docs, httpx.ReadTimeout("timed out"))), \
         _upload_env(docs) as env:
        answer = upload()

    (saved,) = docs.live()
    assert env.order == ["insert", "merge"]
    assert env.syllabus.call_count == 1
    if upload is _sync_post:
        assert answer.status_code == 200 and answer.json()["id"] == saved["id"]
        assert env.sched.call_count == 1
    else:
        steps = [(t, d["step"]) for t, d in answer]
        assert steps[-2:] == [("result", "finalize"), ("status", "done")]
        # A fresh result, not the replay of somebody else's document.
        assert answer[-2][1]["message"] == "Processing complete."
        assert answer[-1][1]["data"] == {"document_id": saved["id"]}
        assert env.spawn.call_count == 1


def test_a_failed_insert_is_not_a_lost_race_just_because_a_row_holds_the_request():
    """Superseded means the unique key refused this insert. Any other failure
    is this attempt's own failure, whatever else is stored."""
    other = {"id": "doc-other", "summary": "s"}
    boom = httpx.ReadTimeout("timed out")
    with patch.object(persistence, "_persist_document", side_effect=boom), \
         patch.object(persistence, "_existing_doc_by_request_id", return_value=other) as lookup:
        with pytest.raises(UploadNotSaved) as raised:
            asyncio.run(_save().before_merge(_result()))

    assert raised.value.__cause__ is boom
    lookup.assert_not_called()


# ── DocumentSave and the pipeline's step ────────────────────────────────────


def _save(**overrides) -> DocumentSave:
    return DocumentSave(**{
        "user_id": USER, "offering_id": OFFERING, "filename": "notes.pdf",
        "request_id": REQUEST_ID, "course_id": "c-1", "extracted_text": "text",
        "page_count": lambda: 3, **overrides,
    })


def test_before_merge_saves_once_and_ensure_saved_does_not_save_again():
    row = {"id": "doc-1"}
    save = _save()
    with patch.object(persistence, "_persist_document", return_value=("doc-1", row)) as persist:
        asyncio.run(save.before_merge(_result()))
        asyncio.run(save.ensure_saved(_result()))

    assert persist.call_count == 1
    assert persist.call_args.kwargs["page_count"] == 3
    assert persist.call_args.kwargs["char_count"] == 4
    assert (save.doc_id, save.row) == ("doc-1", row)


def test_before_merge_raises_superseded_with_the_row_the_other_attempt_saved():
    winner = {"id": "doc-w", "summary": "s"}
    refused = _pg_error(409, "23505", "duplicate key value violates unique constraint")
    with patch.object(persistence, "_persist_document", side_effect=refused), \
         patch.object(persistence, "_existing_doc_by_request_id", return_value=winner):
        with pytest.raises(UploadSuperseded) as raised:
            asyncio.run(_save().before_merge(_result()))

    assert raised.value.winner == winner
    assert raised.value.__cause__ is refused


def test_before_merge_raises_not_saved_when_nobody_holds_the_request():
    boom = RuntimeError("insert failed")
    with patch.object(persistence, "_persist_document", side_effect=boom), \
         patch.object(persistence, "_existing_doc_by_request_id", return_value=None):
        save = _save()
        with pytest.raises(UploadNotSaved) as raised:
            asyncio.run(save.before_merge(_result()))

    assert raised.value.__cause__ is boom
    assert save.doc_id is None


def test_a_before_merge_that_raises_ends_the_pipeline_with_nothing_merged():
    class Stop(Exception):
        pass

    seen: list = []

    async def before_merge(result):
        seen.append(result)
        raise Stop

    async def run():
        steps = []
        async for step in document_agents.run_document_agents(
                "text", SimpleNamespace(user_id=USER, course_id="c-1", request_id="r"),
                before_merge=before_merge):
            steps.append(step.name)
        return steps

    a, b, c, _ = _agent_patches()
    merge = AsyncMock(return_value=1)
    with a, b, c, patch.object(document_agents, "apply_concepts_to_graph", merge):
        with pytest.raises(Stop):
            asyncio.run(run())

    merge.assert_not_awaited()
    (result,) = seen
    assert result.graph_updated is False
    assert [c.name for c in result.concepts.concepts] == ["Backprop"]


def test_merge_gate_reaches_process_document_and_is_gone_after_the_block():
    calls: list = []

    async def before_merge(result):
        calls.append(result)

    async def run():
        deps = SimpleNamespace(user_id=USER, course_id="c-1", request_id="r")
        with document_agents.merge_gate(before_merge):
            await document_agents.process_document("text", deps)
        await document_agents.process_document("text", deps)

    a, b, c, _ = _agent_patches()
    merge = AsyncMock(return_value=1)
    with a, b, c, patch.object(document_agents, "apply_concepts_to_graph", merge):
        asyncio.run(run())

    assert len(calls) == 1
    assert merge.await_count == 2


def test_merge_gate_is_ignored_when_workflows_are_durable():
    """Under DBOS the workflow id already makes two attempts one merge, and
    an exception raised inside the workflow would be recorded as the
    request's outcome: the caller's step is not run there."""
    before_merge = AsyncMock()

    async def run():
        deps = SimpleNamespace(user_id=USER, course_id="c-1", request_id="r")
        with document_agents.merge_gate(before_merge):
            return await document_agents.process_document("text", deps)

    a, b, c, _ = _agent_patches()
    merge = AsyncMock(return_value=1)
    with a, b, c, patch.object(document_agents, "apply_concepts_to_graph", merge), \
         patch.object(document_agents, "is_durable", return_value=True):
        result = asyncio.run(run())

    before_merge.assert_not_awaited()
    assert result.graph_updated is True
