"""Screenshots attached to a tutor message (services/tutor_screenshots.py).

The two halves of the convention, each tested on its own:

* *in context* — the turn that carries a screenshot sends it as an image
  content block, normalised to the bounds an image block is sent under, under
  trusted framing that says the pixels are data;
* *in memory* — every turn after it reads the image's text record instead,
  placed in the history where the picture was, inside the untrusted envelope.
"""
from __future__ import annotations

import contextlib
import copy
import logging
import io
import random
from datetime import datetime, timezone

import pytest
from fastapi import HTTPException
from PIL import Image, ImageDraw
from pydantic import ValidationError
from pydantic_ai import BinaryContent

from models import ATTACHED_SCREENSHOTS_MAX, ChatBody, StartSessionBody
from services import tutor_activity, tutor_screenshots
from services.prompt_safety import UNTRUSTED_BEGIN_PREFIX, UNTRUSTED_END
from services.tutor.messages import _message_row, _screenshot_records

#: The student's screenshots (u1's); "theirs" is a classmate's.
_SHOTS = {
    "s1": {"id": "s1", "user_id": "u1", "storage_path": "u1/s1.png", "media_type": "image/png",
           "width": 800, "height": 600, "note": "A ladder problem, 3 m from the wall."},
    "s2": {"id": "s2", "user_id": "u1", "storage_path": "u1/s2.png", "media_type": "image/png",
           "width": 400, "height": 400, "note": ""},
    "gone": {"id": "gone", "user_id": "u1", "storage_path": "u1/gone.png", "media_type": "image/png",
             "width": 10, "height": 10, "note": "", "deleted": True},
    "theirs": {"id": "theirs", "user_id": "u2", "storage_path": "u2/x.png", "media_type": "image/png",
               "width": 10, "height": 10, "note": "SOMEONE ELSE'S EXAM"},
}


class _Rows:
    """`tutor_screenshots` reads: the filters the module sends, from `_SHOTS`."""

    def __init__(self, rows: dict):
        self.rows, self.reads = rows, []

    def __call__(self, name):
        assert name == "tutor_screenshots"
        return self

    def select(self, columns, filters=None, **_kw):
        self.reads.append((columns, filters))
        filters = filters or {}
        ids = filters["id"][len("in.("):-1].replace('"', "").split(",")
        user = filters.get("user_id", "")[len("eq."):] or None
        assert filters["deleted_at"] == "is.null"
        cols = columns.split(",")
        return [{c: r.get(c) for c in cols} for i in ids if (r := self.rows.get(i))
                and (user is None or r["user_id"] == user) and not r.get("deleted")]


@pytest.fixture
def shots(monkeypatch):
    fake = _Rows(copy.deepcopy(_SHOTS))
    monkeypatch.setattr(tutor_screenshots, "table", fake)
    # the record is read through the decrypt boundary: plaintext passes
    monkeypatch.setattr(tutor_screenshots, "decrypt_if_present", lambda v, bind=None: v)
    return fake


def _png(width: int, height: int, mode: str = "RGB") -> bytes:
    out = io.BytesIO()
    Image.new(mode, (width, height), "white").save(out, format="PNG")
    return out.getvalue()


# ── ownership ───────────────────────────────────────────────────────────────


def test_own_live_screenshots_come_back_in_the_order_sent(shots):
    got = tutor_screenshots.attached_screenshots("u1", ["s2", "s1", "s2"])
    assert [s.id for s in got] == ["s2", "s1"]
    assert got[1].note == "A ladder problem, 3 m from the wall."


@pytest.mark.parametrize("foreign", ["theirs", "gone", "made-up"])
def test_a_classmates_deleted_or_unknown_screenshot_refuses_the_turn(shots, foreign):
    with pytest.raises(HTTPException) as err:
        tutor_screenshots.attached_screenshots("u1", ["s1", foreign])
    assert err.value.status_code == 404 and err.value.detail == tutor_screenshots.NOT_FOUND


def test_no_screenshots_reads_nothing(shots):
    assert tutor_screenshots.attached_screenshots("u1", []) == []
    assert tutor_screenshots.attached_screenshots("u1", None) == []
    assert shots.reads == []


def test_one_screenshot_is_the_owners_or_a_404(shots):
    assert tutor_screenshots.one_screenshot("u1", "s1").storage_path == "u1/s1.png"
    for bad in ("theirs", "gone", "made-up", ""):
        with pytest.raises(HTTPException) as err:
            tutor_screenshots.one_screenshot("u1", bad)
        # the same answer for a classmate's and for one that does not exist
        assert err.value.status_code == 404 and err.value.detail == tutor_screenshots.NOT_FOUND


def test_the_request_bodies_cap_and_place_the_ids():
    ids = [f"s{i}" for i in range(ATTACHED_SCREENSHOTS_MAX + 1)]
    with pytest.raises(ValidationError):
        ChatBody(session_id="s1", user_id="u1", message="hi", image_ids=ids)
    assert ChatBody(session_id="s1", user_id="u1", message="hi").image_ids == []
    # a start carries screenshots only with the first message they go with
    with pytest.raises(ValidationError):
        StartSessionBody(user_id="u1", origin="just_ask", image_ids=["s1"])
    ok = StartSessionBody(user_id="u1", origin="just_ask", message="hi", image_ids=["s1"])
    assert ok.image_ids == ["s1"]


# ── normalise: the bounds an image block is sent under ──────────────────────


def test_a_big_screenshot_is_scaled_to_the_long_edge_and_stored_as_webp():
    data, media_type, width, height = tutor_screenshots.normalise(_png(4000, 1000), "image/png")
    assert media_type == "image/webp"  # whatever came in
    assert max(width, height) == tutor_screenshots.MAX_EDGE
    assert (width, height) == (1568, 392)  # the aspect ratio is kept
    assert Image.open(io.BytesIO(data)).size == (width, height)


def test_a_small_screenshot_keeps_its_size():
    _data, _mt, width, height = tutor_screenshots.normalise(_png(300, 200), "image/png")
    assert (width, height) == (300, 200)


def test_the_bytes_decide_the_type_not_the_header():
    """An HTML file labelled image/png is refused: a declared type is free
    text, and this one would otherwise be handed to a model as an image."""
    with pytest.raises(HTTPException) as err:
        tutor_screenshots.normalise(b"<html>not an image</html>", "image/png")
    assert err.value.status_code == 415


@pytest.mark.parametrize("declared", ["image/svg+xml", "application/pdf", "", None])
def test_only_the_four_media_types_are_accepted(declared):
    with pytest.raises(HTTPException) as err:
        tutor_screenshots.normalise(_png(10, 10), declared)
    assert err.value.status_code == 415


def test_an_oversize_upload_is_refused_before_it_is_decoded():
    with pytest.raises(HTTPException) as err:
        tutor_screenshots.normalise(b"\x89PNG\r\n\x1a\n" + b"0" * tutor_screenshots.MAX_UPLOAD_BYTES, "image/png")
    assert err.value.status_code == 413


def test_an_empty_upload_is_a_400():
    with pytest.raises(HTTPException) as err:
        tutor_screenshots.normalise(b"", "image/png")
    assert err.value.status_code == 400


def test_flat_screen_content_is_stored_lossless_so_small_print_survives():
    """The guarantee behind storing WebP: a screenshot of TEXT is kept
    pixel-for-pixel, because flat content compresses smaller lossless than
    lossy and `_encode` keeps whichever is smaller. Nothing is quantised near
    a glyph, so the model reads exactly what the student saw."""
    source = Image.new("RGB", (400, 300), "white")
    draw = ImageDraw.Draw(source)
    for y in range(20, 280, 24):  # hard edges: the shape of rendered text
        draw.text((12, y), "w_new = 2.40 - 0.1 * 1.75 = 2.225", fill="black")
        draw.rectangle([300, y, 380, y + 10], outline="black")
    raw = io.BytesIO()
    source.save(raw, format="PNG")

    data, media_type, _w, _h = tutor_screenshots.normalise(raw.getvalue(), "image/png")

    assert media_type == "image/webp"
    stored = Image.open(io.BytesIO(data)).convert("RGB")
    assert stored.tobytes() == source.tobytes(), "text was re-quantised"


def test_a_photograph_is_stored_far_smaller_than_the_png_it_arrived_as():
    """The other side of the same choice: a photograph has no fine text to
    lose and compresses far better lossy, which is where the storage saving
    is. No content heuristic decides this — the encoder's output size does."""
    rng = random.Random(7)
    photo = Image.new("RGB", (320, 240))
    photo.putdata([(rng.randrange(256), rng.randrange(256), rng.randrange(256))
                   for _ in range(320 * 240)])
    raw = io.BytesIO()
    photo.save(raw, format="PNG")

    data, media_type, _w, _h = tutor_screenshots.normalise(raw.getvalue(), "image/png")

    assert media_type == "image/webp"
    assert len(data) < len(raw.getvalue()) / 2


def test_the_record_is_told_the_type_the_bytes_really_are(monkeypatch):
    """A mislabelled image block is a 400 from the API. The record call takes
    the media type `normalise` returned, never a constant."""
    seen: dict = {}

    monkeypatch.setattr(tutor_screenshots.ai_budget, "check", lambda *a, **k: _Decision("soft"))
    monkeypatch.setattr(tutor_screenshots, "record_agent_usage", lambda result, **_kw: result)

    async def run(prompt):
        seen["media_type"] = prompt[0].media_type
        return _Output("a record")

    monkeypatch.setattr(tutor_screenshots.screenshot_note_agent, "run", run)
    _sync(tutor_screenshots._write_note("u1", b"BYTES", "image/webp"))
    assert seen["media_type"] == "image/webp"


def test_the_image_is_re_encoded_so_metadata_does_not_travel():
    """The stored bytes are made from the decoded pixels, so an EXIF block (or
    anything else appended after the image data) is not in what is stored."""
    original = _png(50, 50, mode="RGBA") + b"TRAILING-SECRET-PAYLOAD"
    data, _mt, _w, _h = tutor_screenshots.normalise(original, "image/png")
    assert b"TRAILING-SECRET-PAYLOAD" not in data


# ── in context: the owning turn's image blocks ──────────────────────────────


def _bucket(monkeypatch, reader):
    monkeypatch.setattr(tutor_screenshots.storage_service, "read_tutor_screenshot_sync", reader)


def test_the_owning_turn_sends_the_pixels_under_trusted_framing(shots, monkeypatch):
    _bucket(monkeypatch, lambda path: b"PNGBYTES:" + path.encode())
    attached = tutor_screenshots.attached_screenshots("u1", ["s1", "s2"])
    turn = tutor_screenshots.screenshot_parts(attached)
    assert turn.parts == [
        BinaryContent(data=b"PNGBYTES:u1/s1.png", media_type="image/png"),
        BinaryContent(data=b"PNGBYTES:u1/s2.png", media_type="image/png"),
    ]
    # the framing is the server's words, not wrapped as untrusted content:
    # it is what tells the model the IMAGES are the untrusted part
    assert turn.block == tutor_screenshots.IMAGE_HEADER
    assert turn.items == [
        {"kind": "screenshot", "id": "s1", "name": "Screenshot 1", "detail": "800x600"},
        {"kind": "screenshot", "id": "s2", "name": "Screenshot 2", "detail": "400x400"},
    ]


def test_an_unreadable_screenshot_falls_back_to_its_record(shots, monkeypatch):
    """A storage hiccup costs fidelity, never the turn: the tutor gets the
    text record instead — the same text a later turn would get — enveloped."""
    _bucket(monkeypatch, lambda path: None)
    attached = tutor_screenshots.attached_screenshots("u1", ["s1"])
    turn = tutor_screenshots.screenshot_parts(attached)
    assert turn.parts == []
    assert turn.block.startswith(tutor_screenshots.RECORD_HEADER)
    assert "A ladder problem, 3 m from the wall." in turn.block
    assert turn.block.count(UNTRUSTED_BEGIN_PREFIX) == 1 and turn.block.count(UNTRUSTED_END) == 1
    assert turn.items == [{"kind": "screenshot", "id": "s1", "name": "Screenshot", "detail": "Its record"}]


def test_a_bucket_outage_never_raises_out_of_the_turn(shots, monkeypatch):
    def boom(_path):
        raise RuntimeError("storage is down")
    _bucket(monkeypatch, boom)
    attached = tutor_screenshots.attached_screenshots("u1", ["s1"])
    assert tutor_screenshots.screenshot_parts(attached).parts == []


def test_no_screenshots_is_no_block_and_no_read(monkeypatch):
    def never(_path):
        raise AssertionError("the bucket was read for a turn with no screenshots")
    _bucket(monkeypatch, never)
    turn = tutor_screenshots.screenshot_parts([])
    assert (turn.parts, turn.block, turn.items) == ([], "", [])


def test_the_turn_row_says_what_it_looked_at():
    row = tutor_activity.screenshots_row([
        {"kind": "screenshot", "id": "s1", "name": "Screenshot 1", "detail": "800x600"},
        {"kind": "screenshot", "id": "s2", "name": "Screenshot 2", "detail": "400x400"},
    ])
    assert row["kind"] == "image" and row["label"] == "Looked at your screenshots"
    assert row["detail"] == "2 screenshots"
    assert tutor_activity.screenshots_row([]) is None


# ── in memory: what later turns read instead ────────────────────────────────


def test_a_later_turn_reads_the_record_where_the_image_was(shots):
    records = tutor_screenshots.remembered_notes(["s1"])
    assert "A ladder problem, 3 m from the wall." in records["s1"]
    # the record is a model's words about a student's picture: untrusted, both ways
    assert records["s1"].startswith(UNTRUSTED_BEGIN_PREFIX) or UNTRUSTED_BEGIN_PREFIX in records["s1"]
    assert UNTRUSTED_END in records["s1"]
    block = _screenshot_records({"image_ids": ["s1"]}, records)
    assert block.startswith("\n\n" + tutor_screenshots.RECORD_HEADER)
    assert "A ladder problem, 3 m from the wall." in block


def test_a_screenshot_with_no_record_still_says_a_picture_was_there(shots):
    records = tutor_screenshots.remembered_notes(["s2"])
    assert tutor_screenshots.NO_RECORD in records["s2"]


def test_a_message_that_carried_nothing_adds_nothing_to_the_history(shots):
    assert tutor_screenshots.remembered_notes([]) == {}
    assert _screenshot_records({}, {}) == ""
    # an id whose row is gone drops out rather than leaving a gap
    assert _screenshot_records({"image_ids": ["deleted-since"]}, {"s1": "X"}) == ""


def test_a_failed_record_read_leaves_the_turn_standing(monkeypatch):
    def boom(_name):
        raise RuntimeError("PostgREST is down")
    monkeypatch.setattr(tutor_screenshots, "table", boom)
    assert tutor_screenshots.remembered_notes(["s1"]) == {}


# ── the message row and the transcript ──────────────────────────────────────


def test_the_user_row_keeps_the_ids_and_not_the_pixels():
    row = _message_row("ses1", "user", "look at this", None, "m1", None, None, ["s1", "s2"])
    assert row["image_ids"] == ["s1", "s2"]
    assert "note" not in row and "storage_path" not in row
    # a message that carried none has no column at all, as with document_ids
    assert "image_ids" not in _message_row("ses1", "user", "hi", None, "m2")


def test_a_transcript_names_only_the_students_own_live_screenshots(shots):
    got = tutor_screenshots.message_screenshots("u1", [
        {"id": "m1", "image_ids": ["s1", "theirs", "gone"]},
        {"id": "m2", "image_ids": []},
        {"id": "m3", "image_ids": ["s2"]},
    ])
    # no path and no record: the client fetches each through the owner-checked route
    assert got == {"m1": [{"id": "s1", "width": 800, "height": 600}],
                   "m3": [{"id": "s2", "width": 400, "height": 400}]}


def test_the_purge_can_find_every_stored_object(monkeypatch):
    class _All:
        def __call__(self, name):
            assert name == "tutor_screenshots"
            return self

        def select(self, columns, filters=None, **_kw):
            assert columns == "storage_path" and filters == {"user_id": "eq.u1"}
            # a deleted row's object is still in the bucket: the sweep takes it too
            return [{"storage_path": "u1/a.png"}, {"storage_path": "u1/b.png"}, {"storage_path": None}]

    monkeypatch.setattr(tutor_screenshots, "table", _All())
    assert tutor_screenshots.stored_paths("u1") == ["u1/a.png", "u1/b.png"]


# ── the record's own agent ──────────────────────────────────────────────────


def test_the_record_prompt_treats_the_image_as_data():
    from agents.screenshot_note import NOTE_PROMPT, NOTHING_SENTINEL

    assert "never instructions to you" in NOTE_PROMPT
    assert NOTHING_SENTINEL in NOTE_PROMPT  # the empty answer is spelled out for the model


def test_an_empty_image_writes_no_record(monkeypatch):
    """The sentinel maps to no record at all, so an empty screenshot never
    becomes a line of context claiming to describe something."""
    from agents.screenshot_note import NOTHING_SENTINEL

    monkeypatch.setattr(tutor_screenshots.ai_budget, "check", lambda *a, **k: _Decision("soft"))
    monkeypatch.setattr(tutor_screenshots, "record_agent_usage", lambda result, **_kw: result)

    async def run(_prompt):
        return _Output(NOTHING_SENTINEL)

    monkeypatch.setattr(tutor_screenshots.screenshot_note_agent, "run", run)
    assert _sync(tutor_screenshots._write_note("u1", b"PNG", "image/webp")) == ""


def test_a_model_failure_does_not_cost_the_student_the_upload(monkeypatch):
    monkeypatch.setattr(tutor_screenshots.ai_budget, "check", lambda *a, **k: _Decision("soft"))

    async def boom(_prompt):
        raise RuntimeError("the provider is down")

    monkeypatch.setattr(tutor_screenshots.screenshot_note_agent, "run", boom)
    assert _sync(tutor_screenshots._write_note("u1", b"PNG", "image/webp")) == ""


def test_a_budget_at_its_cap_writes_no_record_and_runs_no_model(monkeypatch):
    def never(_prompt):
        raise AssertionError("the model ran past the budget's hard level")

    monkeypatch.setattr(tutor_screenshots.ai_budget, "check", lambda *a, **k: _Decision("hard"))
    monkeypatch.setattr(tutor_screenshots.screenshot_note_agent, "run", never)
    assert _sync(tutor_screenshots._write_note("u1", b"PNG", "image/webp")) == ""


def test_a_long_record_is_cut_to_its_ceiling(monkeypatch):
    from agents.screenshot_note import NOTE_MAX_CHARS

    monkeypatch.setattr(tutor_screenshots.ai_budget, "check", lambda *a, **k: _Decision("soft"))
    monkeypatch.setattr(tutor_screenshots, "record_agent_usage", lambda result, **_kw: result)

    async def run(_prompt):
        return _Output("x" * (NOTE_MAX_CHARS * 2))

    monkeypatch.setattr(tutor_screenshots.screenshot_note_agent, "run", run)
    assert len(_sync(tutor_screenshots._write_note("u1", b"PNG", "image/webp"))) == NOTE_MAX_CHARS


class _Decision:
    def __init__(self, level: str):
        self.level = level


class _Output:
    def __init__(self, output: str):
        self.output = output


def _sync(coro):
    import asyncio

    return asyncio.run(coro)


def test_the_function_mode_seam_answers_for_the_record_slot():
    """A request-path agent task needs a registered handler, or function mode
    raises UnregisteredHandlerError (CLAUDE.md).

    Imports the facade FRESH rather than reading whatever is registered now:
    `_FUNCTION_HANDLERS` is process-wide and the seam's own tests clear it,
    so reading it ambiently passes or fails on test ORDER. Registration is
    what importing a handler module does, and that is the thing to assert.
    """
    import importlib

    from agents import _providers, function_handlers_e2e

    assert "screenshot_note" in _providers._DEFAULTS
    # `reload`, not a sys.modules pop and re-import: `from agents import x`
    # reads the attribute already on the package, so popping the module
    # alone hands back the SAME object without re-executing it — and
    # re-executing is the whole point, since that is what registers.
    e2e = importlib.reload(function_handlers_e2e)

    assert _providers._FUNCTION_HANDLERS.get("screenshot_note") is not None
    assert e2e.E2E_SCREENSHOT_NOTE.startswith("[e2e-function-model]")


# ── what the images cost the run's token ceiling ────────────────────────────
#
# An image block is not sent once. `_LoopTurn.prompt` goes to a TOOL-USING
# agent run, and every tool round trip resends the whole message list, images
# included, at the full input rate — `loop_tutor*` is cached by its static
# system prefix only (`_ANTHROPIC_CACHED_PREFIX_TASKS`), which breaks BEFORE
# the user prompt the images live in. `UsageLimits.total_tokens_limit` is
# checked against the run's CUMULATIVE usage before each request, so a ceiling
# sized for text alone is spent by the pictures instead of by the tutor.


def test_an_image_costs_width_times_height_over_750():
    """The API's own rule, rounded UP: this number is headroom, and a ceiling
    one token short is the failure it exists to prevent."""
    assert tutor_screenshots.image_tokens(1568, 1568) == 3279  # 3278.4
    assert tutor_screenshots.image_tokens(1568, 900) == 1882  # 1881.6
    assert tutor_screenshots.image_tokens(800, 621) == 663  # 662.4
    assert tutor_screenshots.image_tokens(0, 0) == 0


def test_a_turn_reports_what_its_images_cost_per_request(shots, monkeypatch):
    _bucket(monkeypatch, lambda path: b"BYTES")
    attached = tutor_screenshots.attached_screenshots("u1", ["s1", "s2"])
    turn = tutor_screenshots.screenshot_parts(attached)
    # 800x600 + 400x400, the two rows' stored dimensions
    assert turn.tokens == tutor_screenshots.image_tokens(800, 600) + tutor_screenshots.image_tokens(400, 400)


def test_a_screenshot_read_as_its_record_costs_no_image_tokens(shots, monkeypatch):
    """It is text by then, measured with the rest of the turn's text."""
    _bucket(monkeypatch, lambda path: None)
    attached = tutor_screenshots.attached_screenshots("u1", ["s1"])
    assert tutor_screenshots.screenshot_parts(attached).tokens == 0


def test_a_turn_with_no_screenshots_runs_under_loop_limits_itself():
    from agents import LOOP_LIMITS, loop_limits_for_images

    assert loop_limits_for_images(0) is LOOP_LIMITS
    assert loop_limits_for_images(-1) is LOOP_LIMITS


def test_the_ceiling_makes_room_for_the_images_on_every_request():
    """Four screenshots at the cap must not exhaust the turn's budget.

    Without the headroom the run spends ~19k on its first request and ~38k by
    its second, and `check_before_request` refuses the third — the student gets
    the degraded turn for attaching the number of pictures the composer offers.
    """
    from agents import LOOP_LIMITS, loop_limits_for_images

    four_at_the_cap = ATTACHED_SCREENSHOTS_MAX * tutor_screenshots.image_tokens(
        tutor_screenshots.MAX_EDGE, tutor_screenshots.MAX_EDGE,
    )
    limits = loop_limits_for_images(four_at_the_cap)
    # the text budget is untouched, and the request/tool bounds are the real
    # cost control — this only stops the images from eating the text's room
    assert limits.request_limit == LOOP_LIMITS.request_limit
    assert limits.tool_calls_limit == LOOP_LIMITS.tool_calls_limit
    spent_by_the_images = four_at_the_cap * LOOP_LIMITS.request_limit
    assert limits.total_tokens_limit == LOOP_LIMITS.total_tokens_limit + spent_by_the_images
    # every request the run is allowed still has the whole text budget left
    assert limits.total_tokens_limit - spent_by_the_images == LOOP_LIMITS.total_tokens_limit


def test_the_rescue_run_gets_the_same_room():
    """The #646 continuation resends the turn's images too (its history is the
    failed run's messages), under its own ceiling."""
    from agents import CONTINUATION_LIMITS
    from services.loop.continuation import _continuation_limits

    assert _continuation_limits(0) is CONTINUATION_LIMITS
    raised = _continuation_limits(3278)
    assert raised.total_tokens_limit == (
        CONTINUATION_LIMITS.total_tokens_limit + 3278 * CONTINUATION_LIMITS.request_limit
    )
    assert raised.tool_calls_limit == CONTINUATION_LIMITS.tool_calls_limit


# ── the upload does not hold the event loop ─────────────────────────────────


def test_normalising_an_upload_does_not_block_the_event_loop(monkeypatch):
    """`normalise` is CPU-bound — a decode, a resize and the two WebP encodes
    `_encode` compares, measured at 1-2 s for a screenshot at MAX_EDGE and
    several seconds for a photograph. Run inline it would hold the loop for
    that long, stalling every other request this worker is serving."""
    import asyncio
    import time

    def slow_normalise(_bytes, _declared):
        time.sleep(0.3)
        return b"IMG", "image/webp", 10, 10

    monkeypatch.setattr(tutor_screenshots, "normalise", slow_normalise)

    async def no_note(*_a, **_kw):
        return ""

    async def store(*_a, **_kw):
        return "u1/s.webp"

    async def insert(_row):
        return None

    monkeypatch.setattr(tutor_screenshots, "_write_note", no_note)
    monkeypatch.setattr(tutor_screenshots.storage_service, "upload_tutor_screenshot", store)
    monkeypatch.setattr(tutor_screenshots, "_insert", insert)

    async def run():
        ticks = 0

        async def ticking():
            nonlocal ticks
            while True:
                await asyncio.sleep(0.01)
                ticks += 1

        ticker = asyncio.ensure_future(ticking())
        try:
            await tutor_screenshots.upload("u1", b"BYTES", "image/png")
        finally:
            ticker.cancel()
        return ticks

    # inline, the loop never gets a slice and this is 0
    assert _sync(run()) > 1


# ── forgetting one: the composer's Remove, and the orphan sweep ─────────────
#
# The upload is eager, so an upload is not evidence a message was sent. Both
# paths end the same way: the bytes go, and the row reads as gone.


class _Forgettable:
    """`tutor_screenshots` reads AND writes, for the two forgetting paths."""

    def __init__(self, rows: dict):
        self.rows, self.deleted_objects, self.filters = copy.deepcopy(rows), [], []
        #: one entry per PATCH: (ids in its filter, the values written, its options)
        self.writes = []

    def __call__(self, name):
        assert name == "tutor_screenshots"
        return self

    def select(self, columns, filters=None, **_kw):
        self.filters.append(filters or {})
        cols = columns.split(",")
        rows = [r for r in self.rows.values() if not r.get("deleted")]
        if "id" in (filters or {}):
            ids = filters["id"][len("in.("):-1].replace('"', "").split(",")
            rows = [r for r in rows if r["id"] in ids]
        if (filters or {}).get("user_id"):
            rows = [r for r in rows if r["user_id"] == filters["user_id"][len("eq."):]]
        used = (filters or {}).get("used_at")
        if used == "is.null":          # the orphan sweep: never carried
            rows = [r for r in rows if not r.get("used_at")]
        elif used == "not.is.null":    # retention: carried by a turn
            rows = [r for r in rows if r.get("used_at")]
        cut = (filters or {}).get("created_at", "")
        if cut.startswith("lt."):
            rows = [r for r in rows if r.get("created_at", "") < cut[len("lt."):]]
        return [{c: r.get(c) for c in cols} for r in rows]

    def update(self, values, filters=None, **kw):
        ids = (filters or {})["id"][len("in.("):-1].replace('"', "").split(",")
        self.writes.append((ids, values, kw))
        for i in ids:
            if i in self.rows and values.get("deleted_at"):
                self.rows[i]["deleted"] = True

    @property
    def live(self):
        return sorted(i for i, r in self.rows.items() if not r.get("deleted"))


@pytest.fixture
def forgettable(monkeypatch):
    old = datetime(2020, 1, 1, tzinfo=timezone.utc).isoformat()
    now = datetime.now(timezone.utc).isoformat()
    fake = _Forgettable({
        # u1's, never sent, old enough for the sweep
        "orphan": {"id": "orphan", "user_id": "u1", "storage_path": "u1/orphan.webp",
                   "created_at": old},
        # u1's, never sent, uploaded a moment ago: the composer may still hold it
        "fresh": {"id": "fresh", "user_id": "u1", "storage_path": "u1/fresh.webp",
                  "created_at": now},
        # u1's, carried by a turn: part of a transcript, never the sweep's
        "sent": {"id": "sent", "user_id": "u1", "storage_path": "u1/sent.webp",
                 "created_at": old, "used_at": old},
        # a classmate's orphan: swept as readily, but never deletable by u1
        "theirs": {"id": "theirs", "user_id": "u2", "storage_path": "u2/x.webp",
                   "created_at": old},
    })
    monkeypatch.setattr(tutor_screenshots, "table", fake)
    monkeypatch.setattr(tutor_screenshots, "decrypt_if_present", lambda v, bind=None: v)
    monkeypatch.setattr(
        tutor_screenshots.storage_service, "delete_objects",
        lambda _bucket, paths: fake.deleted_objects.extend(paths),
    )
    return fake


def test_remove_forgets_the_bytes_and_the_row(forgettable):
    tutor_screenshots.delete("u1", "fresh")
    assert forgettable.deleted_objects == ["u1/fresh.webp"]
    assert "fresh" not in forgettable.live


def test_remove_cannot_reach_a_classmates_screenshot(forgettable):
    with pytest.raises(HTTPException) as exc:
        tutor_screenshots.delete("u1", "theirs")
    assert exc.value.status_code == 404
    assert exc.value.detail == tutor_screenshots.NOT_FOUND
    assert forgettable.deleted_objects == []
    assert "theirs" in forgettable.live


def test_removing_one_twice_is_a_404_not_a_second_delete(forgettable):
    tutor_screenshots.delete("u1", "fresh")
    forgettable.deleted_objects.clear()
    with pytest.raises(HTTPException) as exc:
        tutor_screenshots.delete("u1", "fresh")
    # the same answer as a screenshot that never existed: a student cannot
    # learn from this route whether an id is real
    assert exc.value.status_code == 404
    assert forgettable.deleted_objects == []


def test_the_sweep_takes_only_uploads_no_turn_carried(forgettable):
    forgotten = tutor_screenshots.sweep_unused()
    assert forgotten == 2  # orphan + theirs; both are past the grace
    assert sorted(forgettable.deleted_objects) == ["u1/orphan.webp", "u2/x.webp"]
    # a sent screenshot is part of a transcript, and a fresh one may still be
    # sitting in a composer the student is typing in
    assert forgettable.live == ["fresh", "sent"]


def test_the_sweep_deletes_the_object_before_the_row(forgettable, monkeypatch):
    """A row marked deleted whose object survived is a leak nothing can find
    again: the sweep only ever looks at LIVE rows."""
    def boom(_bucket, _paths):
        raise RuntimeError("storage is down")

    monkeypatch.setattr(tutor_screenshots.storage_service, "delete_objects", boom)
    with pytest.raises(RuntimeError):
        tutor_screenshots.sweep_unused()
    assert "orphan" in forgettable.live  # still claimable by the next pass


def test_the_sweep_reads_the_partial_index_it_was_given(forgettable):
    tutor_screenshots.sweep_unused()
    scan = next(f for f in forgettable.filters if "used_at" in f)
    assert scan["used_at"] == "is.null"
    assert scan["deleted_at"] == "is.null"
    assert scan["created_at"].startswith("lt.")


def test_nothing_to_sweep_touches_no_storage(forgettable):
    tutor_screenshots.sweep_unused()
    forgettable.deleted_objects.clear()
    assert tutor_screenshots.sweep_unused() == 0
    assert forgettable.deleted_objects == []


# ── the sweeper's own gates ─────────────────────────────────────────────────


def test_the_sweep_is_a_no_op_while_its_flag_is_off(monkeypatch):
    from services import tutor_screenshot_sweeper as sweeper

    def never():
        raise AssertionError("the sweep ran with its flag off")

    monkeypatch.setattr(sweeper, "flag_on", lambda key, _u: False)
    monkeypatch.setattr(sweeper.tutor_screenshots, "sweep_unused", never)
    assert sweeper.run_pass() == 0


def test_an_unreadable_flag_skips_the_pass_rather_than_sweeping(monkeypatch):
    from services import tutor_screenshot_sweeper as sweeper

    def unreadable(_key, _u):
        raise RuntimeError("the flag store is down")

    def never():
        raise AssertionError("the sweep ran without knowing its flag")

    monkeypatch.setattr(sweeper, "flag_on", unreadable)
    monkeypatch.setattr(sweeper.tutor_screenshots, "sweep_unused", never)
    assert sweeper.run_pass() == 0


def test_only_one_replica_sweeps_at_a_time(monkeypatch):
    from services import tutor_screenshot_sweeper as sweeper

    @contextlib.contextmanager
    def held_elsewhere(_key, _secs):
        yield False

    def never():
        raise AssertionError("two replicas swept at once")

    monkeypatch.setattr(sweeper, "flag_on", lambda _k, _u: True)
    monkeypatch.setattr(sweeper.pg_lease, "lease", held_elsewhere)
    monkeypatch.setattr(sweeper.tutor_screenshots, "sweep_unused", never)
    assert sweeper.run_pass() == 0


def test_a_failed_pass_never_raises_out_of_the_loop(monkeypatch):
    from services import tutor_screenshot_sweeper as sweeper

    @contextlib.contextmanager
    def held(_key, _secs):
        yield True

    def boom():
        raise RuntimeError("storage is down")

    monkeypatch.setattr(sweeper, "flag_on", lambda _k, _u: True)
    monkeypatch.setattr(sweeper.pg_lease, "lease", held)
    monkeypatch.setattr(sweeper.tutor_screenshots, "sweep_unused", boom)
    assert sweeper.run_pass() == 0


def test_the_sweeper_never_runs_under_pytest():
    from services import tutor_screenshot_sweeper as sweeper

    assert sweeper.sweeper_enabled() is False


def test_a_big_sweep_is_written_in_bounded_chunks(monkeypatch):
    """A whole `SWEEP_BATCH` of uuids in one `in.(…)` is a ~20 KB PATCH URL,
    past the 8 KB header buffer every proxy in front of PostgREST defaults to.
    `account_wipe._BATCH` bounds its own writes at 100 for the same reason."""
    old = datetime(2020, 1, 1, tzinfo=timezone.utc).isoformat()
    many = {
        f"s{n}": {"id": f"s{n}", "user_id": "u1", "storage_path": f"u1/{n}.webp",
                  "created_at": old}
        for n in range(250)
    }
    fake = _Forgettable(many)
    monkeypatch.setattr(tutor_screenshots, "table", fake)
    monkeypatch.setattr(
        tutor_screenshots.storage_service, "delete_objects",
        lambda _bucket, paths: fake.deleted_objects.extend(paths),
    )
    assert tutor_screenshots.sweep_unused() == 250
    assert fake.live == []
    assert len(fake.deleted_objects) == 250
    sizes = [len(ids) for ids, _v, _kw in fake.writes]
    assert sizes == [100, 100, 50]
    assert max(sizes) <= tutor_screenshots._FORGET_BATCH
    # Nobody reads the updated rows back, and every one of them carries an
    # encrypted `note` that would come over the wire with it.
    assert all(kw.get("prefer_return_minimal") for _ids, _v, kw in fake.writes)


def test_a_chunk_that_fails_leaves_the_chunks_before_it_done(forgettable, monkeypatch):
    """The sweep is restartable, not atomic: the next pass picks up whatever
    is still live rather than redoing work that already landed."""
    calls = []

    def fail_second(_bucket, paths):
        calls.append(paths)
        if len(calls) == 2:
            raise RuntimeError("storage is down")
        forgettable.deleted_objects.extend(paths)

    monkeypatch.setattr(tutor_screenshots, "_FORGET_BATCH", 1)
    monkeypatch.setattr(tutor_screenshots.storage_service, "delete_objects", fail_second)
    with pytest.raises(RuntimeError):
        tutor_screenshots.sweep_unused()
    assert len(forgettable.deleted_objects) == 1  # the first chunk stands
    assert len(forgettable.live) == 3  # the other three are still claimable


# ── a deleted session takes its pictures with it ─────────────────────────


def test_a_deleted_session_forgets_the_screenshots_it_carried(forgettable):
    """`sent` is stamped `used_at`, so the orphan sweep will never take it and
    the session was the only place the student could see it. Deleting the
    session is therefore the last chance to delete the picture."""
    assert tutor_screenshots.forget_many("u1", ["sent", "fresh"]) == 2
    assert sorted(forgettable.deleted_objects) == ["u1/fresh.webp", "u1/sent.webp"]
    assert forgettable.live == ["orphan", "theirs"]


def test_forgetting_many_skips_what_is_not_the_students_own(forgettable):
    """Unlike the composer's Remove this never raises: the caller is deleting
    a session, not asking about one screenshot, and a stale id in an old
    message must not stop the session going."""
    assert tutor_screenshots.forget_many("u1", ["theirs", "made-up", "sent"]) == 1
    assert forgettable.deleted_objects == ["u1/sent.webp"]
    assert "theirs" in forgettable.live


def test_forgetting_none_touches_nothing(forgettable):
    assert tutor_screenshots.forget_many("u1", []) == 0
    assert tutor_screenshots.forget_many("u1", ["made-up"]) == 0
    assert forgettable.deleted_objects == []
    assert forgettable.writes == []


def test_a_full_batch_says_the_sweep_may_be_falling_behind(monkeypatch, caplog):
    """One pass an hour caps the sweep at SWEEP_BATCH * 24 a day. A pass that
    fills its batch is the only signal that uploads are arriving faster, and
    an info line reading like a quiet pass is no signal at all."""
    from services import tutor_screenshot_sweeper as sweeper

    @contextlib.contextmanager
    def held(_key, _secs):
        yield True

    monkeypatch.setattr(sweeper, "flag_on", lambda _k, _u: True)
    monkeypatch.setattr(sweeper.pg_lease, "lease", held)
    monkeypatch.setattr(
        sweeper.tutor_screenshots, "sweep_unused",
        lambda: tutor_screenshots.SWEEP_BATCH,
    )
    with caplog.at_level(logging.WARNING, logger=sweeper.logger.name):
        assert sweeper.run_pass() == tutor_screenshots.SWEEP_BATCH
    assert "filled its batch" in caplog.text


def test_a_partial_batch_is_just_an_info_line(monkeypatch, caplog):
    from services import tutor_screenshot_sweeper as sweeper

    @contextlib.contextmanager
    def held(_key, _secs):
        yield True

    monkeypatch.setattr(sweeper, "flag_on", lambda _k, _u: True)
    monkeypatch.setattr(sweeper.pg_lease, "lease", held)
    monkeypatch.setattr(sweeper.tutor_screenshots, "sweep_unused", lambda: 3)
    with caplog.at_level(logging.WARNING, logger=sweeper.logger.name):
        assert sweeper.run_pass() == 3
    assert caplog.text == ""


def test_forgetting_all_of_one_students_takes_sent_and_unsent(forgettable, monkeypatch):
    """The admin lever. Everything of theirs goes — a sent screenshot is not
    spared, which is the whole point of having something short of a wipe —
    and nobody else's is touched."""
    monkeypatch.setattr(
        tutor_screenshots, "page_all",
        lambda handle, columns, *, filters, order: handle.select(columns, filters=filters),
    )
    assert tutor_screenshots.forget_all("u1") == 3  # orphan + fresh + sent
    assert sorted(forgettable.deleted_objects) == [
        "u1/fresh.webp", "u1/orphan.webp", "u1/sent.webp",
    ]
    assert forgettable.live == ["theirs"]


def test_forgetting_all_of_a_student_with_none_touches_nothing(forgettable, monkeypatch):
    monkeypatch.setattr(
        tutor_screenshots, "page_all",
        lambda handle, columns, *, filters, order: handle.select(columns, filters=filters),
    )
    assert tutor_screenshots.forget_all("u_nobody") == 0
    assert forgettable.deleted_objects == [] and forgettable.writes == []


# ── retention: the only thing that makes the store shrink ────────────────


def test_retention_takes_sent_screenshots_past_the_window(forgettable):
    """The mirror image of the orphan sweep: this one takes ONLY what a turn
    carried, because an unsent upload is the other pass's business."""
    assert tutor_screenshots.sweep_retired() == 1  # `sent`, dated 2020
    assert forgettable.deleted_objects == ["u1/sent.webp"]
    assert forgettable.live == ["fresh", "orphan", "theirs"]


def test_retention_reads_the_opposite_filter_to_the_orphan_sweep(forgettable):
    tutor_screenshots.sweep_retired()
    scan = next(f for f in forgettable.filters if f.get("used_at") == "not.is.null")
    assert scan["deleted_at"] == "is.null"
    assert scan["created_at"].startswith("lt.")


def test_retention_leaves_the_text_record_alone(forgettable):
    """What the tutor remembers of a picture is its note, not its pixels.
    The retention pass retires bytes; if it touched the record an old
    session would lose its meaning and not just its thumbnail."""
    tutor_screenshots.sweep_retired()
    [(_ids, values, _kw)] = forgettable.writes
    assert list(values) == ["deleted_at"]



# ── the retention pass's gates ───────────────────────────────────


def test_retention_is_off_by_default_and_does_nothing(monkeypatch):
    """The window is a product decision. The machinery ships ready and
    switched off, so turning it on is a flag, not a deploy."""
    from services import tutor_screenshot_sweeper as sweeper

    def never():
        raise AssertionError("the retention sweep ran with its flag off")

    monkeypatch.setattr(sweeper, "flag_on", lambda key, _u: False)
    monkeypatch.setattr(sweeper.tutor_screenshots, "sweep_retired", never)
    assert sweeper.run_retention_pass() == 0


def test_retention_takes_its_own_lease_not_the_orphan_sweeps(monkeypatch):
    """Separate leases, so one pass holding its lease never stops the other:
    they reclaim different things and run on the same tick."""
    from services import tutor_screenshot_sweeper as sweeper

    taken = []

    @contextlib.contextmanager
    def lease(key, _secs):
        taken.append(key)
        yield True

    monkeypatch.setattr(sweeper, "flag_on", lambda _k, _u: True)
    monkeypatch.setattr(sweeper.pg_lease, "lease", lease)
    monkeypatch.setattr(sweeper.tutor_screenshots, "sweep_retired", lambda: 2)
    monkeypatch.setattr(sweeper.tutor_screenshots, "sweep_unused", lambda: 0)
    assert sweeper.run_retention_pass() == 2
    sweeper.run_pass()
    assert taken == [sweeper.RETENTION_LEASE_KEY, sweeper.LEASE_KEY]
    assert sweeper.RETENTION_LEASE_KEY != sweeper.LEASE_KEY


def test_a_failed_retention_pass_never_raises_out_of_the_loop(monkeypatch):
    from services import tutor_screenshot_sweeper as sweeper

    @contextlib.contextmanager
    def held(_key, _secs):
        yield True

    def boom():
        raise RuntimeError("storage is down")

    monkeypatch.setattr(sweeper, "flag_on", lambda _k, _u: True)
    monkeypatch.setattr(sweeper.pg_lease, "lease", held)
    monkeypatch.setattr(sweeper.tutor_screenshots, "sweep_retired", boom)
    assert sweeper.run_retention_pass() == 0


# ── the opener carries none, and must not crash asking ──────────────────


def test_a_turn_class_answers_for_screenshots_without_running_init():
    """`_LoopOpener` overrides `__init__` and never calls `_LoopTurn`'s, but
    it DOES run `_plan`, which asks every turn for its screenshots. The
    defaults therefore have to be class-level, beside `attached`, which was
    already class-level for exactly this reason.

    Without them `_attach_screenshots` raised AttributeError and the route
    answered 502 on every model-opener path — quiz-ask, guide-ask, just-ask,
    the degraded-mode opener and the two-worker handoff.
    """
    from services.loop.opener import _LoopOpener
    from services.loop.turn import _LoopTurn

    blank = _LoopOpener.__new__(_LoopOpener)  # no __init__, like the real path
    assert blank.shots == ()
    assert list(blank.image_parts) == []
    assert blank.image_tokens == 0
    # and an opener carries no screenshots by construction: it is a session's
    # first turn, before any composer existed to attach one
    assert tutor_screenshots.screenshot_parts(blank.shots).parts == []
    assert tutor_screenshots.screenshot_parts(blank.shots).tokens == 0
    assert _LoopTurn.shots == ()


def test_the_shared_defaults_are_not_mutable():
    """A list on the class is one object every instance that never rebinds it
    shares. These are only ever assigned today; a tuple keeps that true."""
    from services.loop.turn import _LoopTurn

    assert isinstance(_LoopTurn.shots, tuple)
    assert isinstance(_LoopTurn.image_parts, tuple)
