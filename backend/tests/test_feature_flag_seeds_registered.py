"""Every flag row a migration seeds belongs to a registered key (Trov ticket 189).

A stored `feature_flags` row for a key REGISTRY does not declare is never
read, and the admin flags API 404s on it, so nobody can see or clear it.
`20261206200000_quiz_v2_flag.sql` seeded `quiz_v2` and the key was never
registered on main; nothing noticed until a cleanup. This replays the
migrations in the order a fresh database applies them (file name order):
each `INSERT INTO feature_flags` adds its keys, each `DELETE FROM
feature_flags` removes them, and what is left must be registered. Retiring a
seeded flag therefore needs a migration that deletes its rows."""

from __future__ import annotations

import re
from pathlib import Path

from services.feature_flags import REGISTRY

_MIGRATIONS = Path(__file__).resolve().parents[1] / "db" / "migrations"

_INSERT = re.compile(
    r"INSERT\s+INTO\s+(?:public\.)?feature_flags\s*\(\s*(\w+)[^)]*\)\s*VALUES\s*(.*?)(?:ON\s+CONFLICT|;)",
    re.I | re.S,
)
_DELETE = re.compile(
    r"DELETE\s+FROM\s+(?:public\.)?feature_flags\s+WHERE\s+key\s*(?:=\s*'(\w+)'|IN\s*\(([^)]*)\))",
    re.I | re.S,
)


def _code(sql: str) -> str:
    """The SQL without `--` comments (a rollback recipe in a comment is not run)."""
    return "\n".join(line.split("--", 1)[0] for line in sql.splitlines())


def _seeded_keys() -> tuple[set[str], set[str]]:
    """(keys still stored after every migration, keys ever inserted)."""
    live: set[str] = set()
    ever: set[str] = set()
    for path in sorted(_MIGRATIONS.glob("*.sql")):
        sql = _code(path.read_text(encoding="utf-8"))
        events = [(m.start(), "insert", m) for m in _INSERT.finditer(sql)]
        events += [(m.start(), "delete", m) for m in _DELETE.finditer(sql)]
        for _, kind, m in sorted(events, key=lambda e: e[0]):
            if kind == "insert":
                assert m.group(1).lower() == "key", f"{path.name}: key is not the first column"
                keys = set(re.findall(r"\(\s*'(\w+)'", m.group(2)))
                assert keys, f"{path.name}: could not read the seeded keys"
                live |= keys
                ever |= keys
            else:
                live -= {m.group(1)} if m.group(1) else set(re.findall(r"'(\w+)'", m.group(2)))
    return live, ever


def test_the_replay_reads_the_known_seeds():
    # Guards against a parser that silently finds nothing.
    live, ever = _seeded_keys()
    assert {"product_analytics", "spend_alerts", "quiz_v2"} <= ever
    assert "product_analytics" in live
    assert "quiz_v2" not in live


def test_every_key_a_migration_leaves_stored_is_registered():
    live, _ = _seeded_keys()
    orphans = sorted(live - set(REGISTRY))
    assert not orphans, (
        f"migrations leave rows for unregistered flags {orphans}: register them "
        "or add a migration that deletes their rows"
    )
