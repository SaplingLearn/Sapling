"""Ask Clov about an original: the server reads the document, not the page."""
import asyncio
from unittest.mock import AsyncMock, patch

import pytest

from services.documents import doc_notes, notes_api


def _question(source: str, **body) -> notes_api.Question:
    doc = {"id": "d1", "file_name": "Lecture 4.pdf", "_source_text": source}
    with patch.object(notes_api, "load_document", AsyncMock(return_value=doc)):
        return asyncio.run(notes_api.question(
            "d1", "u1", {"message": "What is it about?", "about": "original", **body}))


def test_it_reads_the_document_and_drops_what_the_page_sent():
    asked = _question("Graphs have edges.", notes="something else")
    prompt = asked.prompt()
    assert "Graphs have edges." in prompt
    assert "something else" not in prompt
    assert "first part" not in prompt


def test_course_material_is_not_the_students_writing():
    asked = _question("Graphs have edges.")
    assert not any("Graphs" in t for t in (*asked.student_texts(), *asked.guarded_texts()))


def test_a_long_document_is_cut_and_clov_is_told():
    prompt = _question("a" * doc_notes.MAX_SOURCE_CHARS + "ZZZ").prompt()
    assert "ZZZ" not in prompt
    assert "only the first part" in prompt


def test_notes_are_still_what_a_question_is_about_by_default():
    prompt = _question("Graphs have edges.", about="notes", notes="My own words").prompt()
    assert "My own words" in prompt
    assert "Graphs have edges." not in prompt


@pytest.mark.parametrize("source", ["", "  \n"])
def test_a_file_without_text_is_answered_without_the_model(source):
    asked, run = _question(source), AsyncMock()
    guard = AsyncMock(refused=False)
    with (
        patch.object(notes_api, "aenforce_abuse_limit", AsyncMock()),
        patch.object(notes_api, "open_note_guard", AsyncMock(return_value=guard)),
        patch.object(notes_api, "run_agent", run),
    ):
        reply = asyncio.run(notes_api.ask(asked, "u1", "r1"))
    assert reply == {"reply": notes_api.UNREADABLE_REPLY}
    run.assert_not_awaited()
