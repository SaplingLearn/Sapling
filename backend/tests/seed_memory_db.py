"""In-memory PostgREST stand-in shared by the local seed tests."""
from collections import defaultdict
from copy import deepcopy

import db.seed_local_study as study
import services.topic_checklist_service as checklist_service


def _matches(stored, expr: str) -> bool:
    """The PostgREST operators the seed code uses: eq., in.(a,b), like.prefix*,
    is.null and not.is.null. Booleans compare as PostgREST spells them."""
    if expr == "is.null":
        return stored is None
    if expr == "not.is.null":
        return stored is not None
    if isinstance(stored, bool) and expr.startswith("eq."):
        return expr.removeprefix("eq.").lower() == str(stored).lower()
    if expr.startswith("in.(") and expr.endswith(")"):
        return str(stored) in expr[4:-1].split(",")
    if expr.startswith("like."):
        pattern = expr.removeprefix("like.")
        assert pattern.endswith("*") and "*" not in pattern[:-1], pattern
        # SQL LIKE: `_` matches any one character, exactly as PostgREST would.
        prefix = pattern[:-1]
        return isinstance(stored, str) and len(stored) >= len(prefix) and all(
            want in ("_", got) for want, got in zip(prefix, stored, strict=False)
        )
    return str(stored) == expr.removeprefix("eq.")


class MemoryDatabase:
    """Persist writes between CLI runs, rather than echoing mocked payloads."""

    def __init__(self):
        self.rows = defaultdict(list)
        self.writes = []
        self.selects = []  # (table, columns) per select, to pin what reads fetch

    def table(self, name):
        db = self

        class Handle:
            def select(self, columns="*", filters=None, limit=None, offset=None, order=None):
                db.selects.append((name, columns))
                return self._read(filters, limit, offset, order)

            def _read(self, filters=None, limit=None, offset=None, order=None):
                rows = [row for row in db.rows[name] if all(
                    _matches(row.get(key), value) for key, value in (filters or {}).items()
                )]
                if order:
                    rows = sorted(rows, key=lambda row: row.get("id", ""))
                rows = rows[offset or 0:]
                if limit:
                    rows = rows[:limit]
                return deepcopy(rows)

            def select_with_count(self, columns="*", filters=None, limit=None, offset=None, order=None):
                count = len(self._read(filters))
                return self.select(columns, filters=filters, limit=limit, offset=offset, order=order), count

            def insert(self, row):
                if row.get("id"):
                    assert not any(saved.get("id") == row["id"] for saved in db.rows[name])
                db.rows[name].append(deepcopy(row))
                db.writes.append((name, "insert"))
                return [deepcopy(row)]

            def update(self, row, filters):
                matching = self._read(filters)
                for saved in db.rows[name]:
                    if saved in matching:
                        saved.update(deepcopy(row))
                db.writes.append((name, "update"))
                return self._read(filters)

            def upsert(self, row, on_conflict):
                if isinstance(row, list):  # a bulk write: one row at a time
                    return [saved for one in row for saved in self.upsert(one, on_conflict)]
                filters = {key: f"eq.{row[key]}" for key in on_conflict.split(",")}
                if self._read(filters):
                    return self.update(row, filters)
                return self.insert(row)

        return Handle()


def use_study_seed(monkeypatch, database: MemoryDatabase) -> None:
    """Point the study seed (db/seed_local_study.py) at `database`.

    The seed asks two app services that read far more than these tests hold
    (the terms, every source text): which of the account's enrollments a
    class resolves to, and the outline's evidence hash. Both are stood in for.
    """
    def scope(owner_id, course_id):
        offerings = {o["id"] for o in database.rows["course_offerings"] if o["course_id"] == course_id}
        mine = [e for e in database.rows["enrollments"]
                if e["user_id"] == owner_id and e["offering_id"] in offerings]
        # The app takes the current term's enrollment, else the latest one;
        # the rich seed lists a class's terms oldest first.
        return {"enrollment_id": mine[-1]["id"], "offering_id": mine[-1]["offering_id"]} if mine else None

    monkeypatch.setattr(study, "table", database.table)
    monkeypatch.setattr(study, "_scope", scope)
    monkeypatch.setattr(
        checklist_service, "build_snapshot",
        lambda owner_id, scope: {"hash": f"hash-of-{scope['enrollment_id']}"},
    )
