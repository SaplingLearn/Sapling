"""A student's saved chats with Clov (services/clov/chats.py), and what is saved."""
import asyncio
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

from services.clov import asking, chats
from services.clov.sources import Source
from tests.db_fakes import match_filters


class Rows:
    """`clov_chats` in memory. `on_update` runs before an update is applied."""

    def __init__(self):
        self.rows: list[dict] = []
        self.on_update = None

    def _match(self, filters):
        return [r for r in self.rows if match_filters(r, filters)]

    async def aselect(self, columns, *, filters, order=None, limit=None):
        found = self._match(filters)
        if order:
            found = sorted(found, key=lambda r: r["updated_at"], reverse=True)
        return [{c: r[c] for c in columns.split(",")} for r in found[:limit]]

    async def ainsert(self, row):
        self.rows.append({"updated_at": f"2026-01-01T00:00:0{len(self.rows)}Z", **row})

    async def aupdate(self, data, *, filters):
        if self.on_update:
            run, self.on_update = self.on_update, None
            run()
        found = self._match(filters)
        for row in found:
            row.update(data)
        return found

    async def adelete(self, filters):
        found = self._match(filters)
        self.rows = [r for r in self.rows if r not in found]
        return found


@pytest.fixture
def db():
    rows = Rows()
    with patch.object(chats, "table", lambda name: {"clov_chats": rows}[name]):
        yield rows


def turns(n=1):
    return [{"role": "user", "text": f"Question {n}?"}, {"role": "ai", "text": f"Answer {n}.", "links": []}]


def run(coroutine):
    return asyncio.run(coroutine)


def refused(coroutine) -> int:
    with pytest.raises(HTTPException) as error:
        run(coroutine)
    return error.value.status_code


def test_a_chat_is_named_after_its_first_question_and_goes_on(db):
    chat = run(chats.add(None, "u1", turns()))
    assert run(chats.add(chat, "u1", turns(2))) == chat
    read = run(chats.read_chat(chat, "u1"))
    assert read["title"] == "Question 1?"
    assert [t["text"] for t in read["turns"]] == ["Question 1?", "Answer 1.", "Question 2?", "Answer 2."]


def test_nothing_of_it_is_stored_as_plain_text(db):
    run(chats.add(None, "u1", turns()))
    assert "Question" not in str(db.rows) and "Answer" not in str(db.rows)


def test_two_windows_adding_to_one_chat_keep_both(db):
    chat = run(chats.add(None, "u1", turns()))

    def other_window():
        db.rows[0]["updated_at"] = "2026-01-02T00:00:00Z"
        db.rows[0]["turns"] = chats._turns(chat, [*turns(), *turns(2)])

    db.on_update = other_window
    run(chats.add(chat, "u1", turns(3)))
    assert [t["text"] for t in run(chats.read_chat(chat, "u1"))["turns"]][::2] == [
        "Question 1?", "Question 2?", "Question 3?"]


def test_a_very_long_chat_keeps_its_latest_turns(db):
    chat = run(chats.add(None, "u1", turns()))
    run(chats.add(chat, "u1", [{"role": "user", "text": str(n)} for n in range(chats.MAX_TURNS)]))
    kept = run(chats.read_chat(chat, "u1"))["turns"]
    assert len(kept) == chats.MAX_TURNS and kept[0]["text"] == "0"


def test_the_list_is_the_latest_first_and_a_rename_does_not_move_a_chat(db):
    first, second = (run(chats.add(None, "u1", turns(n))) for n in (1, 2))
    run(chats.add(None, "u2", turns(9)))
    assert run(chats.rename_chat(first, "u1", "  Exam   prep "))["title"] == "Exam prep"
    assert [(c["id"], c["title"]) for c in run(chats.list_chats("u1"))] == [
        (second, "Question 2?"), (first, "Exam prep")]
    assert refused(chats.rename_chat(first, "u1", "  ")) == 400


def test_someone_elses_chat_is_not_there(db):
    chat = run(chats.add(None, "u1", turns()))
    for tried in (chats.read_chat(chat, "u2"), chats.rename_chat(chat, "u2", "x"),
                  chats.delete_chat(chat, "u2"), chats.check(chat, "u2")):
        assert refused(tried) == 404
    run(chats.check(chat, "u1"))
    run(chats.check(None, "u1"))
    run(chats.delete_chat(chat, "u1"))
    assert db.rows == []


ASKED = asking.Question(
    message="How is late work graded?", quote="", history=[],
    sources=[Source(view="original", name="Lab 2.pdf", document_id="d1", text="Late work loses 10 percent a day.",
                    whole="Late work loses 10 percent a day.")],
)


def _answer(reply="You lose a tenth. [[1: Late work loses 10 percent a day]]", *, ok=True, **how):
    guard = AsyncMock(refused=False)
    guard.screen = lambda _reply: ok
    with (
        patch.object(asking, "aenforce_abuse_limit", AsyncMock()),
        patch.object(asking, "open_note_guard", AsyncMock(return_value=guard)),
        patch.object(asking, "run_agent", AsyncMock(return_value=reply)),
    ):
        return run(asking.answer(ASKED, "u1", "r1", **how))


def test_an_answer_is_saved_with_what_it_was_about_and_where_it_is_from(db):
    said = _answer()
    link = {"document_id": "d1", "name": "Lab 2.pdf", "quote": "Late work loses 10 percent a day"}
    assert said["reply"] == "You lose a tenth." and said["links"] == [link]
    question, reply = run(chats.read_chat(said["chat_id"], "u1"))["turns"]
    assert question["about"] == [{"document_id": "d1", "view": "original", "name": "Lab 2.pdf"}]
    assert reply == {"role": "ai", "text": "You lose a tenth.", "links": [link]}


def test_a_turn_beside_a_crisis_card_and_a_withheld_one_are_not_saved(db):
    assert _answer(keep=False)["reply"] == "You lose a tenth."
    assert _answer(ok=False)["integrity"] == "withheld"
    assert db.rows == []


def test_an_answer_is_given_even_when_it_cannot_be_saved(db):
    with patch.object(chats, "add", AsyncMock(side_effect=RuntimeError("down"))):
        assert _answer() == {"reply": "You lose a tenth.", "chat_id": None, "edits": [], "blocks": [], "links": [
            {"document_id": "d1", "name": "Lab 2.pdf", "quote": "Late work loses 10 percent a day"}]}


def test_the_model_is_asked_for_the_words_only_when_there_is_a_document():
    assert "[[number: exact words]]" in ASKED.prompt()
    notes = asking.Question(message="?", quote="", history=[], sources=[
        Source(view="notes", name="Lab 2.pdf", document_id="d1", text="mine")])
    assert "[[number" not in notes.prompt()


def test_a_block_is_saved_with_the_chat_and_a_suggested_change_is_not(db):
    notes = asking.Question(message="Fix it and quiz me", quote="", history=[], sources=[
        Source(view="notes", name="Lab 2.pdf", document_id="d1", text="Trees", whole="Trees", editable=True)])
    reply = "Done.\n<<<change\nTrees\n===\nBinary trees\n>>>\n<<<question\nq\n===\na\n>>>"
    with patch(f"{__name__}.ASKED", notes):
        said = _answer(reply)
    assert said["edits"] == [{"document_id": "d1", "old": "Trees", "new": "Binary trees", "add": False}]
    assert said["blocks"] == [{"kind": "question", "question": "q", "answer": "a"}]
    kept = run(chats.read_chat(said["chat_id"], "u1"))["turns"][1]
    assert kept == {"role": "ai", "text": "Done.", "links": [], "blocks": said["blocks"]}
