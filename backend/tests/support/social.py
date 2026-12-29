"""Shared by the friend request tests (#927)."""


def _match(row: dict, filters: dict | None) -> bool:
    for col, expr in (filters or {}).items():
        val = row.get(col)
        if expr == "is.null":
            ok = val is None
        elif expr == "not.is.null":
            ok = val is not None
        elif expr.startswith("not.in.("):
            ok = str(val) not in expr[len("not.in.("):-1].split(",")
        elif expr.startswith("in.("):
            ok = str(val) in expr[len("in.("):-1].split(",")
        elif expr.startswith("neq."):
            ok = _norm(val) != expr[4:]
        elif expr.startswith("eq."):
            ok = _norm(val) == expr[3:]
        else:  # pragma: no cover - a filter this fake does not model
            raise AssertionError(f"unmodelled filter {col}={expr}")
        if not ok:
            return False
    return True


def _norm(val) -> str:
    if isinstance(val, bool):
        return "true" if val else "false"
    return str(val)


class FakeTable:
    def __init__(self, db: "FakeDB", name: str):
        self.db, self.name = db, name

    @property
    def rows(self) -> list[dict]:
        return self.db.data.setdefault(self.name, [])

    def select(self, columns="*", filters=None, order=None, limit=None, **_):
        out = [dict(r) for r in self.rows if _match(r, filters)]
        if order:
            for part in reversed(order.split(",")):
                col, _, direction = part.partition(".")
                out.sort(key=lambda r: (r.get(col) is None, r.get(col) or ""),
                         reverse=direction.startswith("desc"))
        return out[:limit] if limit else out

    def insert(self, data):
        rows = data if isinstance(data, list) else [data]
        self.rows.extend(dict(r) for r in rows)
        return [dict(r) for r in rows]

    def update(self, data, filters, **_):
        hit = [r for r in self.rows if _match(r, filters)]
        for r in hit:
            r.update(data)
        return [dict(r) for r in hit]

    def upsert(self, data, on_conflict="id", *, ignore_duplicates=False, **_):
        keys = on_conflict.split(",")
        out = []
        for row in (data if isinstance(data, list) else [data]):
            existing = next((r for r in self.rows if all(r.get(k) == row.get(k) for k in keys)), None)
            if existing is None:
                self.rows.append(dict(row))
                out.append(dict(row))
            elif not ignore_duplicates:
                existing.update(row)
                out.append(dict(existing))
        return out

    def delete(self, filters):
        hit = [r for r in self.rows if _match(r, filters)]
        self.db.data[self.name] = [r for r in self.rows if r not in hit]
        return hit


class FakeDB:
    def __init__(self, **tables):
        self.data = {k: [dict(r) for r in v] for k, v in tables.items()}

    def table(self, name):
        return FakeTable(self, name)

    def rows(self, name):
        return self.data.get(name, [])
