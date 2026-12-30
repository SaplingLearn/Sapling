"""
Saving notes open in two windows (services/documents/note_saves.py,
notes_api.save / resolve): an older window never writes over a newer one, and
whichever version the student does not choose can still be gone back to.
"""
import asyncio
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

from services.documents import doc_notes, note_progress, note_saves, note_versions, notes_api
from tests.support.note_rows import Notes


@pytest.fixture
def db():
    notes = Notes()
    with patch.object(doc_notes, "table", lambda _n: notes), \
            patch.object(note_progress, "table", lambda _n: notes), \
            patch.object(note_saves, "table", lambda _n: notes), \
            patch.object(note_versions, "table", lambda _n: notes), \
            patch.object(note_versions, "choices", AsyncMock(return_value={})):
        yield notes


def save(base, **body):
    return asyncio.run(notes_api.save("d1", "u1", {"base_version": base, **body}))


def resolve(keep, content, title="T"):
    return asyncio.run(notes_api.resolve("d1", "u1", keep=keep, title=title, content=content))


def stored():
    return asyncio.run(doc_notes.get_notes("d1", "u1"))


def refused(base, **body):
    with pytest.raises(HTTPException) as e:
        save(base, **body)
    assert e.value.status_code == 409 and e.value.detail["code"] == note_saves.CHANGED


def test_each_save_builds_on_the_one_before(db):
    one = save(None, title="T", content="<p>1</p>")
    two = save(one["updated_at"], content="<p>2</p>")
    assert two["title"] == "T", "a body alone leaves the title"
    save(two["updated_at"], final=True)
    assert stored()["content"] == "<p>2</p>" and stored()["final"] is True


def test_an_older_window_is_refused_and_changes_nothing(db):
    base = save(None, content="<p>both have this</p>")["updated_at"]
    save(base, content="<p>newer</p>")
    refused(base, content="<p>older</p>")
    assert stored()["content"] == "<p>newer</p>"


def test_a_page_that_opened_with_no_notes_does_not_write_over_new_ones(db):
    save(None, content="<p>first</p>")
    refused(None, content="<p>second</p>")
    assert stored()["content"] == "<p>first</p>"


def test_create_notes_that_wrote_nothing_does_not_block_the_first_save(db):
    asyncio.run(note_progress.claim("d1", "u1", title="T", row=None))
    save(None, content="<p>my own</p>")
    assert stored()["content"] == "<p>my own</p>"
    assert asyncio.run(note_progress.progress("d1", "u1")) == "ready"


def test_a_save_sent_twice_because_its_answer_was_lost_is_not_a_conflict(db):
    base = save(None, content="<p>1</p>")["updated_at"]
    landed = save(base, content="<p>2</p>")
    assert save(base, content="<p>2</p>")["updated_at"] == landed["updated_at"]


def test_a_save_without_the_body_never_passes_for_one_already_made(db):
    base = save(None, title="T", content="<p>1</p>")["updated_at"]
    save(base, content="<p>2</p>")
    refused(base, title="T")
    refused(base, unfinished=False)


@pytest.mark.parametrize(("keep", "page", "other"), [
    ("mine", "<p>mine</p>", "<p>newer</p>"), ("newer", "<p>newer</p>", "<p>mine</p>"),
])
def test_the_version_not_chosen_can_be_gone_back_to(db, keep, page, other):
    save(None, title="T", content="<p>newer</p>")
    after = resolve(keep, "<p>mine</p>")
    assert after["content"] == page
    save(after["updated_at"], content=page)  # the page can save on from here
    assert asyncio.run(notes_api.restore("d1", "u1"))["content"] == other


def test_loading_the_newer_notes_leaves_them_finalized(db):
    save(None, title="T", content="<p>newer</p>", final=True)
    assert resolve("newer", "<p>mine</p>")["final"] is True


def test_the_answer_never_carries_a_sealed_column(db):
    save(None, title="T", content="<p>1</p>")
    after = resolve("mine", "<p>2</p>")
    assert set(save(after["updated_at"], content="<p>3</p>")) == set(doc_notes.COLS.split(","))
