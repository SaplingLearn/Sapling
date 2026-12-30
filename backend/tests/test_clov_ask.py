"""One question to Clov (services/clov): what it reads, and what it says of it."""
import asyncio
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

from services.clov import asking, sources

from services.documents import MAX_SOURCE_CHARS

DOCS = {
    "d1": {"id": "d1", "file_name": "Lecture 4.pdf", "course_id": "c1", "_source_text": "Graphs have edges."},
    "d2": {"id": "d2", "file_name": "Lab 2.pdf", "course_id": "c1", "_source_text": "Trees have roots."},
}


def original(document_id="d1"):
    return {"document_id": document_id, "view": "original", "notes": None}


def notes(text, document_id="d1"):
    return {"document_id": document_id, "view": "notes", "notes": text}


def _question(*asked, docs=DOCS, saved=None, **body) -> asking.Question:
    async def load(document_id, _user_id, *, limit):
        if document_id not in docs:
            raise HTTPException(status_code=404, detail="Document not found.")
        return dict(docs[document_id])

    with (
        patch.object(sources, "load_document", load),
        patch.object(sources, "get_notes", AsyncMock(return_value=saved)),
    ):
        return asyncio.run(asking.question(
            "u1", {"message": "What is it about?", "sources": list(asked), **body}))


def test_an_original_is_read_on_the_server_whatever_the_page_sent():
    prompt = _question({**original(), "notes": "something else"}).prompt()
    assert 'The document "Lecture 4.pdf"' in prompt and "Graphs have edges." in prompt
    assert "something else" not in prompt and "first part" not in prompt


def test_the_document_and_the_notes_on_it_are_read_together_the_one_in_use_first():
    asked = _question(notes("My own words"), original())
    prompt = asked.prompt()
    assert prompt.index("The student's notes on") < prompt.index("The document")
    assert "My own words" in prompt and "Graphs have edges." in prompt
    assert "working in the first one" in prompt
    assert asked.document_ids() == ("d1",)


def test_course_material_is_not_the_students_writing_and_notes_are():
    asked = _question(original(), notes("My own words"), quote="a passage")
    for texts in (asked.student_texts(), asked.guarded_texts()):
        assert "My own words" in texts and "a passage" in texts
        assert not any("Graphs" in t for t in texts)


def test_notes_the_page_does_not_have_are_read_as_saved():
    saved = {"content": '<h2>Cuts &amp; flows</h2><p>One<br>two <span class="imath" data-tex="x^2"></span></p>'}
    assert "Cuts & flows\nOne\ntwo x^2" in _question(notes(None), saved=saved).prompt()
    assert "nothing is written there yet" in _question(notes(None)).prompt()


@pytest.mark.parametrize("many", [1, 4])
def test_long_documents_share_the_room_and_clov_is_told(many):
    docs = {f"d{n}": {"file_name": f"{n}.pdf", "_source_text": "a" * 40_000 + "ZZZ"} for n in range(many)}
    asked = _question(*(original(d) for d in docs), docs=docs)
    prompt = asked.prompt()
    assert "ZZZ" not in prompt and prompt.count("That is only the first part") == many
    assert all(len(s.text) <= MAX_SOURCE_CHARS for s in asked.sources)
    assert sum(len(s.text) for s in asked.sources) <= sources.MAX_CHARS


def test_someone_elses_document_is_not_found():
    with pytest.raises(HTTPException) as refused:
        _question(original(), original("theirs"))
    assert refused.value.status_code == 404


def test_with_nothing_open_it_knows_the_library_by_name_course_and_summary():
    listed = [
        {"file_name": "Lecture 4.pdf", "course_id": "c1", "summary": "Graphs\nand trees."},
        {"file_name": "Essay.docx", "course_id": None, "summary": None},
    ]
    with (
        patch.object(sources, "list_user_documents", AsyncMock(return_value=listed)),
        patch.object(sources, "_course_names", AsyncMock(return_value={"c1": "CS 330"})),
    ):
        asked = _question()
    assert "Lecture 4.pdf | CS 330 | Graphs and trees.\nEssay.docx\n" in asked.prompt()
    assert asked.document_ids() == ()


def _answer(asked, run):
    guard = AsyncMock(refused=False)
    guard.screen = lambda _reply: True
    with (
        patch.object(asking, "aenforce_abuse_limit", AsyncMock()),
        patch.object(asking, "open_note_guard", AsyncMock(return_value=guard)),
        patch.object(asking, "run_agent", run),
    ):
        return asyncio.run(asking.answer(asked, "u1", "r1"))


@pytest.mark.parametrize("text", ["", "  \n"])
def test_a_file_without_text_is_answered_without_the_model(text):
    docs = {"d1": {"file_name": "photo.png", "_source_text": text}}
    run = AsyncMock(return_value="Your notes say so.")
    assert _answer(_question(original(), docs=docs), run) == {"reply": asking.UNREADABLE_REPLY}
    run.assert_not_awaited()
    # With notes beside it there is something to answer from.
    asked = _question(original(), notes("My own words"), docs=docs)
    assert "no text could be read" in asked.prompt()
    assert _answer(asked, run)["reply"] == "Your notes say so."


def test_it_needs_a_question():
    with pytest.raises(HTTPException) as refused:
        _question(original(), message=" ")
    assert refused.value.status_code == 400


def test_it_is_refused_once_the_note_ai_budget_is_spent():
    """Ask Clov shares the notetaker's budget: a model call behind a button."""
    from services import abuse_limits
    from tests.test_abuse_limits import _exhaust

    _exhaust(abuse_limits.NOTE_AI_ACTION, "u1")
    run = AsyncMock()
    with patch.object(asking, "run_agent", run), pytest.raises(HTTPException) as refused:
        asyncio.run(asking.answer(_question(original()), "u1", "r1"))
    assert refused.value.status_code == 429
    run.assert_not_awaited()


def test_only_notes_that_are_open_and_can_be_changed_get_suggestions():
    can = _question({**notes("My own words"), "editable": True})
    assert can.sources[0].editable and "<<<change" in can.prompt()
    rewrite = _question({**notes("My own words"), "editable": True}, quote="words", rewrite=True)
    assert "<<<" not in rewrite.prompt()
    for asked in (notes("My own words"), {**original(), "editable": True},
                  {**notes(None), "editable": True}):
        assert not _question(asked, saved={"content": "<p>Saved</p>"}).sources[0].editable
