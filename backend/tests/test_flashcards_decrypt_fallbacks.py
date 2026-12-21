"""Trov ticket 183: a flashcard source that does not decrypt is never handed on raw.

Both readers used to return the stored value when ``decrypt_json`` failed with
anything other than ``EncryptionError``, so under a wrong key the ciphertext
reached the card generator's prompt as if it were content.
"""

from unittest.mock import MagicMock

import pytest

from services.encryption import BindingMismatch
from services.flashcards import cards, context

STORED = "c3RvcmVkIGNpcGhlcnRleHQ="


def _rows(monkeypatch, module, rows):
    handle = MagicMock()
    handle.select.return_value = rows
    monkeypatch.setattr(module, "table", lambda name: handle)


def _raise(exc):
    def fake(*a, **k):
        raise exc

    return fake


@pytest.mark.parametrize("exc", [RuntimeError("unexpected"), ValueError("neither opens nor parses")])
def test_session_summary_that_does_not_open_is_empty(monkeypatch, caplog, exc):
    _rows(monkeypatch, context, [{"id": "s1", "summary_json": STORED}])
    monkeypatch.setattr(context, "decrypt_json", _raise(exc))
    with caplog.at_level("WARNING", logger=context.__name__):
        assert context._get_session_summary("s1") == ""
    rec = next(r for r in caplog.records if "does not open" in r.getMessage())
    assert rec.exc_info is not None and rec.exc_info[0] is type(exc)
    assert STORED not in rec.getMessage()


def test_session_summary_refused_value_stays_empty(monkeypatch):
    _rows(monkeypatch, context, [{"id": "s1", "summary_json": STORED}])
    monkeypatch.setattr(context, "decrypt_json", _raise(BindingMismatch("moved")))
    assert context._get_session_summary("s1") == ""


@pytest.mark.parametrize("exc", [RuntimeError("unexpected"), ValueError("neither opens nor parses")])
def test_library_doc_notes_that_do_not_open_are_left_out(monkeypatch, caplog, exc):
    _rows(monkeypatch, cards, [{"id": "d1", "user_id": "u1", "summary": None, "concept_notes": STORED}])
    monkeypatch.setattr(cards, "decrypt_json", _raise(exc))
    with caplog.at_level("WARNING", logger=cards.__name__):
        text = cards.library_doc_source_text("u1", "d1")
    assert STORED not in (text or "")
    rec = next(r for r in caplog.records if "do not open" in r.getMessage())
    assert rec.exc_info is not None and rec.exc_info[0] is type(exc)
    assert STORED not in rec.getMessage()
