"""
What a Regenerate does to the notes a student wrote
(services/documents/note_versions.py, notes_api.regenerate / restore).

The rule under test: their writing is never lost. A Regenerate with nothing to
draft from changes nothing, and one that works keeps what it replaced, in the
same write, encrypted. These run over a table that stores rows, so what is
asserted is what a reload would find.
"""
import asyncio
import json
from unittest.mock import AsyncMock, patch

import pytest
from cryptography.exceptions import InvalidTag
from fastapi import HTTPException

from services.documents import doc_notes, note_versions, notes_api
from services.encryption import bind, decrypt_json
from tests.db_fakes import match_filters

MINE = "<h2>My own notes</h2><p>Hours of work.</p>"
SOURCE = "A determinant measures signed volume. " * 40


class Rows:
    """One in-memory table: `updated_at` moves on every write, as the trigger
    does, and an update answers with the rows it matched."""

    def __init__(self, *rows):
        self.rows = [dict(r) for r in rows]
        self.clock = 0
        self.updates = 0
        self.before_update = None

    def _tick(self):
        self.clock += 1
        return f"2026-12-28T00:00:{self.clock:02d}+00:00"

    async def aselect(self, columns="*", filters=None, limit=None, **_):
        return [dict(r) for r in self.rows if match_filters(r, filters)][:limit]

    async def aupdate(self, data, filters):
        if self.before_update:
            hook, self.before_update = self.before_update, None
            hook()
        self.updates += 1
        hit = [r for r in self.rows if match_filters(r, filters)]
        for r in hit:
            r.update(data, updated_at=self._tick())
        return [dict(r) for r in hit]

    async def ainsert(self, row):
        self.rows.append(dict(row, updated_at=self._tick()))
        return [dict(self.rows[-1])]


@pytest.fixture
def db():
    notes = Rows()
    with patch.object(doc_notes, "table", lambda _n: notes), \
            patch.object(note_versions, "table", lambda _n: notes), \
            patch.object(note_versions, "choices", AsyncMock(return_value={})):
        yield notes


def write(content=MINE, title="My title"):
    asyncio.run(doc_notes.save_notes("d1", "u1", title=title, content=content))


def on_page():
    return asyncio.run(doc_notes.get_notes("d1", "u1"))


def kept(db):
    sealed = db.rows[0].get("earlier_versions")
    return decrypt_json(sealed, bind=bind("document_notes", "earlier_versions", "d1")) if sealed else []


def regenerate(answer="<h2>Draft</h2>", source=SOURCE):
    doc = {"id": "d1", "file_name": "Week 3.pdf", "_source_text": source}
    with patch.object(notes_api, "load_document", AsyncMock(return_value=doc)), \
            patch.object(notes_api, "run_agent", AsyncMock(return_value=answer)) as run:
        try:
            return asyncio.run(notes_api.regenerate("d1", "u1", "req"))
        finally:
            regenerate.calls = run.await_count


def restore():
    return asyncio.run(notes_api.restore("d1", "u1"))


# ── nothing to draft from ────────────────────────────────────────────────────

@pytest.mark.parametrize("source", ["", "One line of a bad scan."])
def test_a_document_with_nothing_to_draft_from_keeps_its_notes(db, source):
    write()
    with pytest.raises(HTTPException) as e:
        regenerate(source=source)
    assert e.value.status_code == 422
    assert "have not changed" in e.value.detail
    assert regenerate.calls == 0, "no model call is spent on it"
    assert on_page()["content"] == MINE
    assert on_page()["title"] == "My title"


@pytest.mark.parametrize("answer", ["", "   ", "```html\n```"])
def test_an_empty_answer_keeps_the_notes(db, answer):
    write()
    with pytest.raises(HTTPException) as e:
        regenerate(answer)
    assert e.value.status_code == 503
    assert on_page()["content"] == MINE


# ── a draft that works ───────────────────────────────────────────────────────

def test_a_new_draft_keeps_what_it_replaces_and_the_title(db):
    write()
    out = regenerate()
    assert out["content"] == "<h2>Draft</h2>"
    assert out["title"] == "My title"
    assert out["final"] is False
    assert [(v["title"], v["content"]) for v in kept(db)] == [("My title", MINE)]


def test_the_draft_and_the_old_notes_land_in_one_write(db):
    write()
    before = db.updates
    regenerate()
    assert db.updates == before + 1


def test_what_is_kept_is_encrypted(db):
    write()
    regenerate()
    sealed = db.rows[0]["earlier_versions"]
    assert isinstance(sealed, str) and "Hours of work" not in sealed
    with pytest.raises((ValueError, InvalidTag)):
        decrypt_json(sealed, bind=bind("document_notes", "earlier_versions", "another-doc"))


def test_going_back_returns_them_and_keeps_the_draft(db):
    write()
    regenerate()
    assert restore()["content"] == MINE
    assert [v["content"] for v in kept(db)] == ["<h2>Draft</h2>"]
    assert restore()["content"] == "<h2>Draft</h2>"
    assert restore()["content"] == MINE


def test_going_back_reaches_every_version_and_comes_round(db):
    write()
    regenerate("<p>Two</p>")
    regenerate("<p>Three</p>")
    assert [restore()["content"] for _ in range(3)] == ["<p>Two</p>", MINE, "<p>Three</p>"]


def test_edits_made_after_going_back_are_kept_too(db):
    write()
    regenerate()
    restore()
    write(MINE + "<p>More.</p>")
    regenerate("<p>Again</p>")
    assert restore()["content"] == MINE + "<p>More.</p>"


def test_an_autosave_that_lands_mid_replacement_is_kept(db):
    """A second tab saves between the read and the write: what is put away is
    what it saved, not the older text that was read."""
    write()
    late = MINE + "<p>Typed in the other tab.</p>"

    def other_tab():
        db.rows[0].update(
            content=doc_notes.sealed("content", late, "d1"), updated_at=db._tick())

    db.before_update = other_tab
    regenerate()
    assert restore()["content"] == late


def test_notes_that_do_not_open_are_not_written_over(db):
    write()
    sealed = doc_notes.sealed("content", MINE, "another-doc")
    db.rows[0]["content"] = sealed
    with pytest.raises(HTTPException) as e:
        regenerate()
    assert e.value.status_code == 500
    assert db.rows[0]["content"] == sealed


def test_an_empty_page_is_not_kept_as_a_version(db):
    write("", title="")
    out = regenerate()
    assert out["title"] == "Week 3.pdf"
    assert kept(db) == []


def test_notes_never_stored_are_created(db):
    assert regenerate()["content"] == "<h2>Draft</h2>"
    assert len(db.rows) == 1


def test_only_so_many_are_kept_and_the_oldest_goes(db):
    write("<p>0</p>")
    for n in range(1, note_versions.MAX_EARLIER + 3):
        regenerate(f"<p>{n}</p>")
    have = [v["content"] for v in kept(db)]
    assert len(have) == note_versions.MAX_EARLIER
    assert have[0] == "<p>2</p>"
    json.dumps(kept(db))


def test_there_may_be_nothing_to_go_back_to(db):
    with pytest.raises(HTTPException) as e:
        restore()
    assert e.value.status_code == 404
    write()
    with pytest.raises(HTTPException) as e:
        restore()
    assert e.value.status_code == 404
    assert on_page()["content"] == MINE


def test_one_students_notes_are_never_reached_by_another(db):
    write()
    regenerate()
    with pytest.raises(HTTPException):
        asyncio.run(note_versions.restore("d1", "someone-else"))
    assert on_page()["content"] == "<h2>Draft</h2>"


@pytest.mark.parametrize("earlier,source", [(True, False), (False, True)])
def test_the_page_is_told_what_it_can_offer(earlier, source):
    class Table:
        def __init__(self, name):
            self.name = name

        async def aselect(self, *_a, **_k):
            return [{}] if (earlier if self.name == "document_notes" else source) else []

    with patch.object(note_versions, "table", Table):
        out = asyncio.run(note_versions.choices("d1", "u1"))
    assert out == {"has_earlier": earlier, "can_regenerate": source}
