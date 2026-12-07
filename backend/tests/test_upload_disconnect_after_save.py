"""A client that goes away after the save does not take the rest with it.

An inline upload saves its `documents` row in the middle of the pipeline,
before the graph merge (`services.documents.persistence.DocumentSave`), so a
retry of the same X-Request-ID only replays the saved row. Everything after
the save therefore has to happen even when the request that started it is
cancelled, which is what a closed upload modal or a dropped connection does
to it: the merge, the syllabus save, the graph backstop and the hand-off of
the index / class-context / achievement work. Before the save nothing has
been written, and a cancelled request stops the upload as it always did.

Both upload routes run that work in a held task (`post_roll.hold_task`).
These tests drive the real app over ASGI, cancel the request at a chosen
point, let the held work finish (`drain_post_roll`, as the app's shutdown
does) and then retry with the same X-Request-ID. The `documents` fake
enforces the unique key; only the three model calls are stubbed.
"""
from __future__ import annotations

import asyncio
import threading
from unittest.mock import AsyncMock, patch

import httpx
import pytest

from services.documents.post_roll import _POST_ROLL_TASKS, drain_post_roll
from tests.test_upload_request_key import REQUEST_ID, USER, _Documents
from tests.test_upload_save_before_merge import _upload_env
from tests.test_upload_sse_state import _parse_sse

SYNC, STREAM = "/api/documents/upload/sync", "/api/documents/upload"


def _post(client: httpx.AsyncClient, path: str):
    return client.post(
        path,
        files={"file": ("notes.pdf", b"%PDF-1.4 x", "application/pdf")},
        data={"course_id": "c-1", "user_id": USER},
        headers={"X-Request-ID": REQUEST_ID},
    )


class _Gate:
    """Holds a worker-thread call until the test lets it go, and tells the
    test when the call has arrived."""

    def __init__(self):
        self.arrived = threading.Event()
        self.released = threading.Event()

    def hold(self):
        self.arrived.set()
        assert self.released.wait(10), "the test never released the gate"


async def _cancel_once_arrived(client, path, gate: _Gate):
    """Start the upload, cancel its request once the gated call is running,
    then let that call return and wait for whatever was left to finish."""
    request = asyncio.create_task(_post(client, path))
    assert await asyncio.to_thread(gate.arrived.wait, 10), "the gated call never ran"
    request.cancel()
    with pytest.raises(asyncio.CancelledError):
        await request
    gate.released.set()
    await drain_post_roll()
    assert not _POST_ROLL_TASKS, "held work still running after the drain"


def _run(scenario):
    async def main():
        from main import app

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await scenario(client)

    return asyncio.run(main())


def _document_id(path: str, response: httpx.Response) -> str:
    if path == SYNC:
        return response.json()["id"]
    return _parse_sse(response.content)[-1][1]["data"]["document_id"]


@pytest.mark.parametrize("path", [SYNC, STREAM], ids=["sync", "stream"])
@pytest.mark.parametrize("cancel_during", ["insert", "merge"])
def test_a_request_cancelled_after_the_save_began_still_finishes_the_upload(path, cancel_during):
    docs = _Documents()
    gate = _Gate()

    async def scenario(client):
        await _cancel_once_arrived(client, path, gate)
        after_cancel = (env.merge.call_count, env.syllabus.call_count, env.spawn.call_count)
        retry = await _post(client, path)
        await drain_post_roll()
        return after_cancel, retry

    with _upload_env(docs) as env:
        if cancel_during == "merge":
            env.merge.side_effect = lambda *a, **k: (gate.hold(), env.order.append("merge"))
        else:
            gated_insert = docs.insert  # the env's recording wrapper

            def insert(row):
                gate.hold()
                return gated_insert(row)

            patch.object(docs, "insert", insert).start()
        try:
            after_cancel, retry = _run(scenario)
        finally:
            patch.stopall()

        # With nobody waiting for the answer: the document is saved, its
        # concepts merged, its syllabus step run, and its follow-up work
        # (index, class context, achievements) handed off. Each exactly once.
        (saved,) = docs.live()
        assert env.order == ["insert", "merge"]
        assert after_cancel == (1, 1, 1)
        (handed_off,) = env.spawn.call_args_list
        assert [task[0] for task in handed_off.args] == [
            "update_course_context", "check_upload_achievements", "index_then_check_items",
            "refresh_concept_bridges"]
        assert handed_off.args[2][2:4] == (saved["id"], USER)

        # The retry is a replay of that document: no second run of anything.
        assert retry.status_code == 200
        assert _document_id(path, retry) == saved["id"]
        assert docs.insert_calls == 1
        assert (env.merge.call_count, env.syllabus.call_count, env.spawn.call_count) == (1, 1, 1)
        # /upload/sync's own BackgroundTasks never ran for the cancelled request.
        assert env.sched.call_count == 0


@pytest.mark.parametrize("path", [SYNC, STREAM], ids=["sync", "stream"])
def test_a_request_cancelled_before_the_save_stops_the_upload_and_saves_nothing(path):
    """Nothing is written yet, so there is nothing to finish: the model work
    is abandoned with the request, and a retry starts over."""
    docs = _Documents()
    classifying = asyncio.Event()

    async def never_answers(*_a, **_k):
        classifying.set()
        await asyncio.Event().wait()

    async def scenario(client):
        request = asyncio.create_task(_post(client, path))
        await asyncio.wait_for(classifying.wait(), 10)
        request.cancel()
        with pytest.raises(asyncio.CancelledError):
            await request
        await drain_post_roll()
        assert not _POST_ROLL_TASKS

    with _upload_env(docs) as env, \
         patch("agents.classifier.classifier_agent.run", AsyncMock(side_effect=never_answers)), \
         patch("agents.summary.summary_agent.run", AsyncMock()) as summary:
        _run(scenario)

        assert docs.rows == [] and docs.insert_calls == 0
        summary.assert_not_awaited()
        env.merge.assert_not_called()
        env.syllabus.assert_not_called()
        env.spawn.assert_not_called()


# ── the relay itself: a reader dropped where no cancellation reaches it ─────
#
# A server can also drop the stream while the generator is suspended at a
# `yield` (sending a frame failed). No exception is raised inside it then;
# the relay only hears of it when the generator is finalised. The held task
# must already be in the right state by itself: stopped while nothing is
# saved, finishing once the save has begun.


def _frames_of_a_fake_upload(save, log: list[str]):
    async def frames():
        for step in ("classify", "extract"):
            log.append(step)
            yield step
        save.started = True
        log.append("save")
        yield "saved"
        await asyncio.sleep(0)
        log.append("merge")
        yield "merged"
        log.append("post-roll")

    return frames()


def _relay(read: int):
    """Read ``read`` frames of a fake upload through the relay, drop the
    reader without closing it, and return what the upload got to do."""
    from services.documents import stream
    from tests.test_upload_save_before_merge import _save

    log: list[str] = []

    async def main():
        save = _save()
        relay = stream._held_frames(save, _frames_of_a_fake_upload(save, log))
        got = [await anext(relay) for _ in range(read)]
        for _ in range(20):  # the reader never comes back
            await asyncio.sleep(0)
        ran_alone = list(log)
        await relay.aclose()  # what finalising the generator does
        await drain_post_roll()
        assert not _POST_ROLL_TASKS
        return got, ran_alone

    got, ran_alone = asyncio.run(main())
    return got, ran_alone, log


def test_before_the_save_the_held_upload_only_moves_when_its_reader_does():
    got, ran_alone, log = _relay(read=1)

    assert got == ["classify"]
    # One frame at a time: the next step is not started for a reader that
    # has not come back, and closing the relay stops the upload there.
    assert ran_alone == ["classify"] == log


def test_once_the_save_began_the_held_upload_finishes_without_its_reader():
    got, ran_alone, log = _relay(read=3)

    assert got == ["classify", "extract", "saved"]
    assert ran_alone == ["classify", "extract", "save", "merge", "post-roll"] == log


def test_what_the_held_upload_raises_reaches_its_reader_after_the_frames():
    from services.documents import stream
    from tests.test_upload_save_before_merge import _save

    async def frames():
        yield "classify"
        raise RuntimeError("a bug in the pipeline")

    async def main():
        got = []
        with pytest.raises(RuntimeError, match="a bug in the pipeline"):
            async for frame in stream._held_frames(_save(), frames()):
                got.append(frame)
        await drain_post_roll()
        return got

    assert asyncio.run(main()) == ["classify"]
