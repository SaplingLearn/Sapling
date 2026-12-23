"""scripts/admin_passkeys.py: the break-glass passkey reset. A reset is a dry
run unless --yes, and a real one is audited as `ops:script`."""
from __future__ import annotations

import pytest

from scripts import admin_passkeys as script


@pytest.fixture
def fake(monkeypatch):
    state = {
        "passkeys": {"user_ada": [{"id": "p1", "name": "Mac"}, {"id": "p2", "name": "Phone"}]},
        "audits": [],
    }
    monkeypatch.setattr(script.store, "list_passkeys", lambda uid: list(state["passkeys"].get(uid, [])))

    def delete_all(uid):
        return len(state["passkeys"].pop(uid, []))

    monkeypatch.setattr(script.store, "delete_all_passkeys", delete_all)
    monkeypatch.setattr(script.store, "admins_overview", lambda: [
        {"user_id": "user_ada", "email": "ada@example.edu", "passkeys": 2, "last_used_at": None},
    ])
    monkeypatch.setattr(script, "log_admin_action", lambda *a: state["audits"].append(a))
    return state


def test_list_prints_every_admin(fake, capsys):
    assert script.main(["list"]) == 0
    out = capsys.readouterr().out
    assert "user_ada" in out and "ada@example.edu" in out and "passkeys 2" in out


def test_reset_without_yes_is_a_dry_run(fake, capsys):
    assert script.main(["reset", "--user-id", "user_ada"]) == 1
    assert "dry run" in capsys.readouterr().out
    assert len(fake["passkeys"]["user_ada"]) == 2 and fake["audits"] == []


def test_reset_with_yes_removes_and_audits(fake, capsys):
    assert script.main(["reset", "--user-id", "user_ada", "--yes"]) == 0
    assert "removed 2" in capsys.readouterr().out
    assert "user_ada" not in fake["passkeys"]
    assert fake["audits"] == [
        ("ops:script", "passkey.reset", "user", "user_ada", {"removed": 2, "via": "script"}),
    ]


def test_reset_of_an_admin_with_none_changes_nothing(fake, capsys):
    assert script.main(["reset", "--user-id", "user_bob", "--yes"]) == 0
    assert "nothing to remove" in capsys.readouterr().out
    assert fake["audits"] == []
