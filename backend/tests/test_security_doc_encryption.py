"""SECURITY.md §3.3 lists exactly the registered encrypted columns (#561).

The table went stale twice while the registry grew. This compares the two, row
keys and stated totals included.
"""

from __future__ import annotations

import re
from pathlib import Path

from services.encryption import ENCRYPTED_COLUMNS

SECURITY = Path(__file__).resolve().parents[2] / "SECURITY.md"


def _documented() -> dict[tuple[str, str], tuple[str, ...]]:
    text = SECURITY.read_text(encoding="utf-8")
    section = text.split("### 3.3 ", 1)[1].split("\n### ", 1)[0]
    rows: dict[tuple[str, str], tuple[str, ...]] = {}
    for line in section.splitlines():
        if not line.startswith("| `"):
            continue
        table, columns, key = (re.findall(r"`([^`]+)`", cell) for cell in line.split("|")[1:4])
        for column in columns:
            assert (table[0], column) not in rows, f"{table[0]}.{column} is listed twice"
            rows[(table[0], column)] = tuple(key)
    return rows


def test_the_table_matches_the_registry():
    assert _documented() == {(s.table, s.column): tuple(s.key) for s in ENCRYPTED_COLUMNS}


def test_the_stated_totals_match_the_registry():
    columns, tables = len(ENCRYPTED_COLUMNS), len({s.table for s in ENCRYPTED_COLUMNS})
    stated = re.findall(r"(\d+) columns (?:across|in) (\d+) tables", SECURITY.read_text(encoding="utf-8"))
    assert len(stated) == 2, "§3.3 and the summary table each state the totals"
    assert set(stated) == {(str(columns), str(tables))}
