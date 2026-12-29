"""Shared by the onboarding and custom course tests (#927)."""

import httpx

from services.legal import PRIVACY_VERSION, TERMS_VERSION


VALID_PAYLOAD = {
    "user_id": "user_123",
    "first_name": "Jose",
    "last_name": "Cruz",
    "year": "junior",
    "majors": ["Computer Science"],
    "minors": ["Mathematics"],
    "course_ids": ["cid-cs111", "cid-ma225"],
    "learning_style": "visual",
    "accepted_terms_version": TERMS_VERSION,
    "accepted_privacy_version": PRIVACY_VERSION,
}

TERM = {
    "id": "fall-2026", "label": "Fall 2026",
    "start_date": "2026-09-01", "end_date": "2026-12-20", "sort_key": 20263,
}
WRITES = ("insert", "upsert", "update", "delete")


def _pg_error(status: int, code: str) -> httpx.HTTPStatusError:
    """A PostgREST error the way db/connection.py raises it."""
    request = httpx.Request("POST", "https://example.supabase.co/rest/v1/x")
    response = httpx.Response(status, json={"code": code, "message": "boom"}, request=request)
    return httpx.HTTPStatusError(f"{status}", request=request, response=response)


def _unquote(v: str) -> str:
    return v[1:-1] if len(v) >= 2 and v[0] == v[-1] == '"' else v


def _match(row: dict, col: str, cond: str) -> bool:
    op, _, val = cond.partition(".")
    cur = row.get(col)
    if op == "eq":
        return cur is not None and str(cur) == val
    if op == "is":
        return cur is None if val == "null" else str(cur).lower() == val
    if op == "in":
        return str(cur) in {_unquote(v) for v in val[1:-1].split(",")}
    if op == "ilike":  # a like_literal value: equality, any case
        return cur is not None and str(cur).lower() == val.replace("\\", "").lower()
    raise AssertionError(f"filter op {op!r} not modelled")


class FakeDB:
    """Just enough PostgREST for the onboarding route: rows per table, the
    filters it sends, and an ordered log of every write ("table.op").

    ``enrollments`` enforces UNIQUE (user_id, offering_id) the way PostgREST
    reports it (409, SQLSTATE 23505). ``fail[table.op]`` raises instead of
    writing, to drive a failure part-way."""

    def __init__(self, *, onboarded=False, courses=("cid-cs111", "cid-ma225")):
        self.rows: dict[str, list[dict]] = {
            "users": [{"id": "user_123", "onboarding_completed": onboarded}],
            "courses": [{"id": c} for c in courses],
            "course_offerings": [],
            "enrollments": [],
        }
        self.log: list[str] = []
        self.calls: list[tuple[str, str, object, dict]] = []
        self.fail: dict[str, Exception] = {}

    def of(self, name, **match):
        return [r for r in self.rows.get(name, []) if all(r.get(k) == v for k, v in match.items())]

    def writes(self):
        return [entry for entry in self.log if entry.split(".")[1] in WRITES]

    def table(self, name):
        db = self

        def hits(filters):
            return [r for r in db.rows.get(name, [])
                    if all(_match(r, k, v) for k, v in (filters or {}).items())]

        def record(op, data=None, **kw):
            db.log.append(f"{name}.{op}")
            db.calls.append((name, op, data, kw))
            if f"{name}.{op}" in db.fail:
                raise db.fail[f"{name}.{op}"]

        class _T:
            def select(self, columns="*", filters=None, order=None, limit=None, **_):
                record("select", filters=filters)
                out = [dict(r) for r in hits(filters)]
                return out[:limit] if limit else out

            def insert(self, data):
                record("insert", data)
                if name == "enrollments" and db.of(
                    "enrollments", user_id=data["user_id"], offering_id=data["offering_id"],
                ):
                    raise _pg_error(409, "23505")
                db.rows.setdefault(name, []).append(dict(data))
                return [dict(data)]

            def upsert(self, data, on_conflict="id", *, ignore_duplicates=False, columns=None):
                record("upsert", data, on_conflict=on_conflict, ignore_duplicates=ignore_duplicates)
                keys = on_conflict.split(",")
                out = []
                for row in data if isinstance(data, list) else [data]:
                    existing = db.of(name, **{k: row[k] for k in keys})
                    if existing:
                        if not ignore_duplicates:
                            existing[0].update(row)
                            out.append(dict(existing[0]))
                        continue
                    db.rows.setdefault(name, []).append(dict(row))
                    out.append(dict(row))
                return out

            def update(self, data, filters, **_):
                record("update", data, filters=filters)
                rows = hits(filters)
                for r in rows:
                    r.update(data)
                return [dict(r) for r in rows]

        return _T()
