"""
Create Notes (services/documents/note_writer.py, note_progress.py): what the
student watches being written is what a reload finds, whatever stops it.

These run the real agent over a scripted model and a table that stores rows,
so what is asserted is the page, not the calls that made it.
"""
import asyncio
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from pydantic_ai.exceptions import ModelHTTPError
from pydantic_ai.models.function import FunctionModel

from agents.document_notes import document_notes_agent
from services.documents import doc_notes, note_progress, note_writer, notes_api
from tests.test_note_versions import Rows

INTRO = "<p>What this covers.</p>"
ONE = '<h2>1. Volume</h2><p>It scales.</p>'
QA = ('<h2>2. Inverses</h2><div class="blk" data-blk="qa" data-open="0">'
      '<div class="tg-head"><div class="tg-title">Why?</div></div>'
      '<div class="tg-body"><h2>Not a section</h2><p>It collapses.</p></div></div>')
REVIEW = "<h2>Questions to Review</h2><p>Go.</p>"
SOURCE = "A determinant measures signed volume. " * 40


class Notes(Rows):
    async def aupdate(self, data, filters, prefer_return_minimal=False):
        return await super().aupdate(data, filters)

    async def aupsert(self, data, on_conflict="id", *, ignore_duplicates=False, columns=None):
        assert ignore_duplicates and on_conflict == "document_id"
        if any(r["document_id"] == data["document_id"] for r in self.rows):
            return []
        return await self.ainsert({"content": None, "created_at": "2026-12-29", **data})


class Model:
    """Replays ``answers``, one per call, a few characters at a time. An
    exception in an answer is raised where it stands."""

    def __init__(self, *answers):
        self.answers = list(answers)
        self.prompts = []

    async def play(self, messages, info):
        self.prompts.append(messages[-1].parts[-1].content)
        for piece in self.answers.pop(0):
            if isinstance(piece, Exception):
                raise piece
            for i in range(0, len(piece), 7):
                yield piece[i:i + 7]


@pytest.fixture
def db():
    notes = Notes()
    with patch.object(doc_notes, "table", lambda _n: notes), \
            patch.object(note_progress, "table", lambda _n: notes), \
            patch.object(notes_api.note_versions, "choices", AsyncMock(return_value={})), \
            patch.object(note_writer, "aenforce_abuse_limit", AsyncMock()) as limit:
        notes.limit = limit
        yield notes


def page():
    return asyncio.run(doc_notes.get_notes("d1", "u1"))["content"]


def progress():
    return asyncio.run(note_progress.progress("d1", "u1"))


def create(model, *, source=SOURCE, resume=False, stop_after=None):
    """One press of the button; the events the page is sent."""
    doc = {"id": "d1", "file_name": "Week 3.pdf", "_source_text": source}

    async def run():
        seen = []
        draft = await note_writer.prepare("d1", "u1", "req", resume=resume)
        stream = note_writer.stream(draft)
        async for event in stream:
            seen.append(event)
            if stop_after and sum(e.type == "result" for e in seen) == stop_after:
                await stream.aclose()
                break
        return seen

    with patch.object(notes_api, "load_document", AsyncMock(return_value=doc)), \
            document_notes_agent.override(model=FunctionModel(stream_function=model.play)):
        return asyncio.run(run())


def sections(events):
    return [e.data["html"] for e in events if e.type == "result"]


def test_sections_arrive_one_at_a_time_and_a_block_is_never_cut(db):
    events = create(Model([INTRO + ONE + QA + REVIEW]))
    got = sections(events)
    assert got[0] == INTRO and got[1] == ONE and got[3] == REVIEW
    assert len(got) == 4, "a heading inside a block does not end the section"
    assert 'data-act="open"' in got[2], "each section gets its block controls back"
    assert events[-1].type == "done" and events[-1].data == {"covered": True}
    assert page() == "".join(got)
    assert progress() == "ready"


def test_a_fenced_answer_leaves_no_fence_on_the_page(db):
    got = sections(create(Model(["```html\n" + INTRO + ONE + "\n```"])))
    assert got == [INTRO, ONE]


def test_stopping_keeps_what_was_seen_and_can_carry_on(db):
    seen = sections(create(Model([INTRO + ONE + QA + REVIEW]), stop_after=2))
    assert page() == "".join(seen) == INTRO + ONE
    assert progress() == "unfinished"

    model = Model([REVIEW])
    create(model, resume=True)
    assert "- 1. Volume" in model.prompts[0], "it is told what is already there"
    assert page() == INTRO + ONE + REVIEW
    assert progress() == "ready"


def test_a_model_that_fails_part_way_says_so_and_loses_nothing(db):
    events = create(Model([INTRO + ONE, ModelHTTPError(503, "m")]))
    assert events[-1].type == "error" and events[-1].data == {"written": True}
    assert "unavailable" in events[-1].message
    assert page() == INTRO
    assert progress() == "unfinished"


def test_a_model_that_never_answers_leaves_no_notes_behind(db):
    events = create(Model([ModelHTTPError(401, "m")]))
    assert events[-1].data == {"written": False}
    assert progress() == "none"
    # So the button works again.
    create(Model([INTRO]))
    assert page() == INTRO and progress() == "ready"


def test_an_empty_answer_is_a_failure_not_empty_notes(db):
    assert create(Model(["  "]))[-1].type == "error"
    assert progress() == "none"


def test_notes_that_exist_are_never_replaced(db):
    asyncio.run(doc_notes.save_notes("d1", "u1", title="Mine", content="<p>Mine</p>"))
    for resume in (False, True):
        with pytest.raises(HTTPException) as e:
            create(Model(), resume=resume)
        assert e.value.status_code == 409
    assert page() == "<p>Mine</p>"
    db.limit.assert_not_awaited()


def test_too_little_text_is_refused_before_a_model_call_or_a_charge(db):
    with pytest.raises(HTTPException) as e:
        create(Model(), source="One line of a bad scan.")
    assert e.value.status_code == 422
    db.limit.assert_not_awaited()
    assert db.rows == []


def test_a_change_in_another_window_stops_the_writing_and_is_kept(db):
    model = Model([INTRO + ONE + REVIEW])

    async def edit_elsewhere():
        await doc_notes.save_notes("d1", "u1", content="<p>Mine</p>")

    async def run():
        out = []
        draft = await note_writer.prepare("d1", "u1", "req", resume=False)
        async for event in note_writer.stream(draft):
            out.append(event)
            if event.type == "result" and len(out) == 2:
                await edit_elsewhere()
        return out

    doc = {"id": "d1", "file_name": "Week 3.pdf", "_source_text": SOURCE}
    with patch.object(notes_api, "load_document", AsyncMock(return_value=doc)), \
            document_notes_agent.override(model=FunctionModel(stream_function=model.play)):
        events = asyncio.run(run())
    assert events[-1].type == "error" and "another window" in events[-1].message
    assert page() == "<p>Mine</p>"


def test_a_long_document_is_written_part_by_part_and_resumes_in_its_part(db):
    text = "\n\n".join(f"Paragraph {i}. " + "words " * 900 for i in range(10))
    parts = note_writer.split_parts(text)
    assert len(parts) == 3 and max(map(len, parts)) <= note_writer.PART_CHARS
    assert "\n\n".join(p.strip() for p in parts).split() == text.split(), "nothing is dropped"

    model = Model([INTRO + ONE], ["<h2>2. More</h2><p>x</p>", ModelHTTPError(503, "m")])
    create(model, source=text)
    assert "part 1 of 3" in model.prompts[0] and "checklist yet" in model.prompts[0]
    assert "part 2 of 3" in model.prompts[1] and "opening paragraph" in model.prompts[1]
    assert db.rows[0]["draft_part"] == 2

    again = Model(["<h2>2. More</h2><p>x</p>"], [REVIEW])
    events = create(again, source=text, resume=True)
    assert [e.data for e in events if e.type == "status"] == [
        {"part": 2, "total": 3}, {"part": 3, "total": 3}]
    assert "checklist yet" not in again.prompts[1]
    assert progress() == "ready"


def test_a_very_long_document_says_the_rest_was_not_covered(db):
    text = "word " * (note_writer.PART_CHARS * (note_writer.MAX_PARTS + 1) // 5)
    events = create(Model(*[[ONE]] * note_writer.MAX_PARTS), source=text)
    assert events[-1].data == {"covered": False}


# ── reading, in the workspace ────────────────────────────────────────────────

@pytest.fixture
def workspace():
    with patch.object(note_progress, "workspace_on", AsyncMock(return_value=True)):
        yield


def test_a_read_never_writes_notes(db, workspace):
    with patch.object(notes_api, "read_owned_document",
                      AsyncMock(return_value={"file_name": "Week 3.pdf"})), \
            patch.object(notes_api, "generate", AsyncMock()) as generate:
        got = asyncio.run(notes_api.read("d1", "u1", "req"))
    assert got["exists"] is False and got["title"] == "Week 3.pdf"
    generate.assert_not_awaited()
    assert db.rows == []


def test_a_read_says_when_writing_stopped_part_way_until_the_student_settles_it(db, workspace):
    create(Model([INTRO + ONE + REVIEW]), stop_after=1)
    got = asyncio.run(notes_api.read("d1", "u1", "req"))
    assert got["exists"] is True and got["unfinished"] is True and got["content"] == INTRO
    assert "draft_part" not in got

    asyncio.run(notes_api.save("d1", "u1", {"content": INTRO, "unfinished": False}))
    assert asyncio.run(notes_api.read("d1", "u1", "req"))["unfinished"] is False


def test_the_library_marks_the_documents_with_notes(workspace):
    docs = [{"id": "d1"}, {"id": "d2"}]
    rows = AsyncMock(return_value=[{"document_id": "d1"}])
    with patch.object(note_progress, "table") as t:
        t.return_value.aselect = rows
        asyncio.run(note_progress.attach_has_notes("u1", docs))
    assert [d["has_notes"] for d in docs] == [True, False]
    assert rows.await_args.kwargs["filters"]["user_id"] == "eq.u1"


def test_an_unreadable_mark_does_not_take_the_library_down(workspace):
    docs = [{"id": "d1"}]
    with patch.object(note_progress, "table") as t:
        t.return_value.aselect = AsyncMock(side_effect=RuntimeError("down"))
        asyncio.run(note_progress.attach_has_notes("u1", docs))
    assert docs == [{"id": "d1", "has_notes": False}]
