"""A student's own quiz settings (design handoff §6.5, §8).

"Hints and skip" is one boolean on `user_settings`. What is worth pinning
is what happens around it: a student with no settings row has the default,
a failed read is the STRICTER setting rather than an error in the middle of
a question, a write names only its own column, and the skip endpoint asks
at the moment Skip is pressed.
"""
from __future__ import annotations

import httpx
import pytest

from services.quiz_v2 import prefs, wire


class FakeSettings:
    def __init__(self, rows=None, fail=False):
        self.rows = rows or []
        self.fail = fail
        self.upserts: list[tuple[dict, dict]] = []

    def select(self, columns, *, filters, limit):
        if self.fail:
            raise httpx.ConnectError("down")
        assert columns == "quiz_skip_anytime"
        assert filters == {"user_id": "eq.u1"}
        return self.rows

    def upsert(self, row, **kw):
        self.upserts.append((row, kw))


@pytest.fixture
def settings(monkeypatch):
    fake = FakeSettings()

    def table(name):
        assert name == "user_settings"
        return fake

    monkeypatch.setattr(prefs, "table", table)
    return fake


def test_a_student_with_no_settings_row_has_hints_before_skip(settings):
    assert prefs.read("u1") == {"skip_anytime": False}


def test_the_stored_choice_is_read_back(settings):
    settings.rows = [{"quiz_skip_anytime": True}]
    assert prefs.read("u1") == {"skip_anytime": True}
    assert prefs.skip_anytime("u1") is True


def test_a_failed_read_is_the_stricter_setting_not_an_error(settings):
    """It is read when Skip is pressed. A database blip there must cost the
    student a locked key at worst, never the question."""
    settings.fail = True
    assert prefs.read("u1") == {"skip_anytime": False}


def test_a_value_the_column_cannot_hold_is_the_default(settings):
    settings.rows = [{"quiz_skip_anytime": None}]
    assert prefs.read("u1") == {"skip_anytime": False}


def test_saving_writes_only_its_own_column(settings):
    """One upsert on the user's row: every other setting keeps its value,
    and a student with no row gets one at the defaults."""
    assert prefs.save("u1", skip_anytime=True) == {"skip_anytime": True}
    row, how = settings.upserts[0]
    assert row == {"user_id": "u1", "quiz_skip_anytime": True}
    assert how == {"on_conflict": "user_id", "columns": "user_id,quiz_skip_anytime"}


def test_skip_asks_for_the_setting_when_it_is_pressed(monkeypatch):
    """Not when the session was built: changing it in Settings changes the
    quiz that is already open."""
    seen = {}
    monkeypatch.setattr(wire.prefs, "skip_anytime", lambda user_id: True)
    monkeypatch.setattr(wire.item_service, "skip",
                        lambda item_id, **kw: seen.update(kw) or {"returning": True})
    monkeypatch.setattr(wire.store, "get_item", lambda item_id, user_id: {
        "id": item_id, "session": {"id": "qs_1", "version": 0}})
    monkeypatch.setattr(wire.store, "bump_version",
                        lambda session_id, user_id, seen: seen + 1)
    wire.skip("qi_1", user_id="u1", hints_taken=0, last_position=3)
    assert seen == {"user_id": "u1", "hints_taken": 0, "last_position": 3, "anytime": True}
