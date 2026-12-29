"""Shared by the tutor artifact tests (#927)."""

from __future__ import annotations

from collections import defaultdict


def _matches(row: dict, filters: dict | None) -> bool:
    for col, cond in (filters or {}).items():
        value = row.get(col)
        if cond.startswith("eq."):
            want = cond[3:]
            have = None if value is None else str(value).lower() if isinstance(value, bool) else str(value)
            if have != want:
                return False
        elif cond.startswith("in.("):
            if str(value) not in cond[4:-1].split(","):
                return False
        elif cond == "not.is.null":
            if value is None:
                return False
        else:
            raise AssertionError(f"filter {col}={cond} not modelled")
    return True


class FakeDB:
    def __init__(self):
        self.rows: dict[str, list[dict]] = defaultdict(list, {
            "tutor_artifacts": [], "graph_nodes": [], "quiz_attempts": [], "quiz_responses": [],
        })

    def table(self, name):
        db = self

        class _T:
            def select(self, columns="*", filters=None, order=None, limit=None, **_):
                rows = [dict(r) for r in db.rows[name] if _matches(r, filters)]
                if order:
                    col = order.split(",")[0].split(".")[0]
                    rows.sort(key=lambda r: str(r.get(col) or ""), reverse=".desc" in order)
                return rows[:limit] if limit else rows

            def insert(self, data):
                row = {"created_at": f"2026-11-30T00:00:{len(db.rows[name]):02d}+00:00", **data}
                db.rows[name].append(row)
                return [dict(row)]

            def update(self, data, filters, **_):
                hit = [r for r in db.rows[name] if _matches(r, filters)]
                for r in hit:
                    r.update(data)
                return [dict(r) for r in hit]

            def delete(self, filters):
                gone = [r for r in db.rows[name] if _matches(r, filters)]
                db.rows[name] = [r for r in db.rows[name] if r not in gone]
                return gone

        return _T()


class StubGuard:
    def __init__(self, refused=False, withhold=False):
        self.refused, self.withhold, self.screened = refused, withhold, []

    def screen(self, text):
        self.screened.append(text)
        return not self.withhold

    def screen_each(self, texts):
        self.screened.extend(texts)
        return [not self.withhold] * len(texts)
