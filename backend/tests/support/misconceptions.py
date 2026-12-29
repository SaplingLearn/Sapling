"""Shared by the misconception tests (#927)."""

from __future__ import annotations

import pathlib
from unittest.mock import MagicMock

from learning.checks import RubricItem, WrongReason
from tests.support.probe_planner import _ci


BACKEND = pathlib.Path(__file__).resolve().parents[2]


def _confront_eval():
    import importlib
    import sys

    evals = BACKEND / "tests" / "evals"
    for p in (str(evals), str(BACKEND)):
        if p not in sys.path:
            sys.path.insert(0, p)
    return importlib.import_module("misconception_confront")


class _FakeJournal:
    """node_mastery_events + check_items as recent_evidence reads them."""

    def __init__(self, rows, items):
        self.rows, self.items, self.calls = rows, items, []

    def __call__(self, name):
        fake = MagicMock()
        if name == "node_mastery_events":
            fake.select.side_effect = lambda cols, **kw: (
                self.calls.append((name, cols, kw)) or [dict(r) for r in self.rows]
            )
        else:
            assert name == "check_items", name
            fake.select.side_effect = lambda cols, **kw: (
                self.calls.append((name, cols, kw)) or [dict(i) for i in self.items]
            )
        return fake


UNASSISTED = {
    "correct": True,
    "idk": False,
    "max_rung": 0,
    "assisted": False,
    "same_session_recheck": False,
}


class FakeMisconceptions:
    """`table("misconceptions")` over in-memory rows: select and the
    conditional update, with the filter ops the store uses (eq, neq, in,
    is.null, gte, an `or=(…)` tree and `select=`). PostgREST semantics: `neq`
    is false on NULL."""

    def __init__(self, rows=()):
        self.rows = [dict(r) for r in rows]
        self.updates: list[dict] = []

    @staticmethod
    def _holds(row, col, cond) -> bool:
        if col == "select":
            return True
        if col == "or":
            parts = cond.strip("()").split(",")
            return any(FakeMisconceptions._holds(row, *p.split(".", 1)) for p in parts)
        op, _, target = cond.partition(".")
        value = row.get(col)
        if op == "eq":
            return value is not None and str(value) == target
        if op == "neq":
            return value is not None and str(value) != target.strip('"')
        if op == "is" and target == "null":
            return value is None
        if op == "in":
            return value in [v.strip('"') for v in target.strip("()").split(",")]
        if op == "gte":
            return value is not None and str(value) >= target
        raise AssertionError(f"unsupported filter {col}={cond}")

    def _matching(self, filters):
        return [r for r in self.rows if all(self._holds(r, c, v) for c, v in filters.items())]

    @staticmethod
    def _project(row, cols):
        return {c: row.get(c) for c in cols.split(",")} if cols and cols != "*" else dict(row)

    def select(self, cols="*", filters=None, **_kw):
        return [self._project(r, cols) for r in self._matching(filters or {})]

    def update(self, data, filters):
        self.updates.append({"data": dict(data), "filters": dict(filters)})
        hit = self._matching(filters)
        for row in hit:
            row.update(data)
        return [self._project(r, filters.get("select", "*")) for r in hit]


KEY = "chains_on_collision"
KEY_TEXT = "Believes the colliding key is kept in a chain attached to the occupied slot"


def _probe_items():
    """Concept A's items, each listing KEY as a common wrong reason; h-A-0 is
    A's post-test reserve, so A-i1..A-i3 are posed."""
    return [
        _ci(
            f"A-i{k}",
            "A",
            "free",
            2,
            f"h-A-{k}",
            rubric=[
                RubricItem(id="r1", text="next free slot"),
                RubricItem(id="r2", text="same table"),
            ],
            common_wrong=[WrongReason(key=KEY, text=KEY_TEXT)],
        )
        for k in range(4)
    ]


def _pose(probe, k: int) -> None:
    probe.store["doc"]["probe"]["current"] = {
        "check_item_id": f"A-i{k}",
        "question_hash": f"h-A-{k}",
        "node_id": "A",
        "difficulty": 2,
        "channel": "free_response",
    }
