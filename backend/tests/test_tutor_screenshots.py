"""Screenshots attached to a tutor message (services/tutor_screenshots.py).

The two halves of the convention, each tested on its own:

* *in context* — the turn that carries a screenshot sends it as an image
  content block, normalised to the bounds an image block is sent under, under
  trusted framing that says the pixels are data;
* *in memory* — every turn after it reads the image's text record instead,
  placed in the history where the picture was, inside the untrusted envelope.
"""
from __future__ import annotations

import copy
import io
import random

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
    raises UnregisteredHandlerError (CLAUDE.md)."""
    from agents import _providers, function_handlers_e2e as e2e

    assert "screenshot_note" in _providers._DEFAULTS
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
