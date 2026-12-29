"""The local dev flags seed mirrors production's nav (#1050).

Production hides Social, Grades and Course planner (Admin > Flags,
2026-12-20); every other main-nav destination, Achievements included, is
visible. The seed turns on exactly those three and refuses anything but the
local stack.
"""
from __future__ import annotations

import pytest

from db import seed_local_dev_flags as seed
from services.feature_flags import REGISTRY


class _Table:
    def __init__(self, writes: list):
        self._writes = writes

    def upsert(self, row, on_conflict=None):
        self._writes.append((row, on_conflict))


def test_hidden_nav_is_productions():
    assert seed.HIDDEN_NAV == ("hide_social", "hide_grades", "hide_course_planner")
    assert "hide_achievements" not in seed.HIDDEN_NAV
    assert all(key in REGISTRY for key in seed.HIDDEN_NAV)


def test_seed_turns_on_only_the_hidden_nav(monkeypatch):
    writes: list = []
    names: list = []

    def fake_table(name):
        names.append(name)
        return _Table(writes)

    monkeypatch.setattr(seed, "table", fake_table)
    keys = seed.seed_dev_flags()
    assert keys == list(seed.HIDDEN_NAV)
    assert set(names) == {"feature_flags"}
    assert writes == [
        ({"key": key, "default_variant": "on"}, "key") for key in seed.HIDDEN_NAV
    ]


def test_main_refuses_a_non_local_backend(monkeypatch):
    monkeypatch.setattr(seed.h, "is_local_backend", lambda: False)
    monkeypatch.setattr(seed, "table", lambda name: pytest.fail("wrote outside local"))
    with pytest.raises(SystemExit) as exc:
        seed.main()
    assert "REFUSING" in str(exc.value)
