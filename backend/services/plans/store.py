"""`plans` and `plan_sessions`: the Tutor's plans (docs/design/tutor-plans-backend.md).

The only reader and writer of both tables, and the only writer of
`sessions.plan_id`. Sync, `table()` only: the plan routes and the loop's
close are sync handlers that run in the threadpool.

Rows in, wire out. Writers take database-shaped rows (`plans` columns; a
session as `idx`/`kind`/`planned_date`/`concept_ids`/`check_in`, where the
wire names `index` and `date` are accepted too, so a previewed `PlanSession`
can be stored as it is). Readers return wire-shaped dicts, field for field
`models/plans.py::Plan` (`frontend/src/lib/plans/types.ts`), sessions
attached in order with their derived `state`: `done` once `finished_at` is
set, the first one not done is `next`, every later one `upcoming`.

`target.concept_ids` is not stored: a plan keeps every concept and which of
them were added as prerequisites, so the target's concepts read back as the
plan's concepts less those prerequisites (empty for a `custom` target, as the
contract says).

`plans.note` is the one 🔒 column. It is sealed to the row id, which is minted
here (`new_plan_id`) before the insert; a blank note is stored as NULL and
reads back as "".
"""
from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from typing import Any, Iterable, Iterator

import httpx

from db.connection import page_all, pg_quote_value, table
from db.scope import service_scope
from services import encryption
from services.plans.errors import PlanActive, PlanEnded, PlanInvalid, PlanNotFound, PlanSessionLocked

PLANS = "plans"
SESSIONS = "plan_sessions"

_PLAN_COLUMNS = (
    "id,user_id,course_id,target_kind,target_ref,target_title,target_date,status,"
    "concept_ids,prerequisite_ids,note,check_in,practice_exam,"
    "readiness_start,readiness_end,created_at,ended_at"
)
_SESSION_COLUMNS = "plan_id,idx,kind,planned_date,concept_ids,check_in,session_id,finished_at"

#: Every `plans` column an insert may name.
_INSERTABLE = frozenset(_PLAN_COLUMNS.split(","))
#: The columns an update may change. The target is copied once, at creation,
#: and never moves; the owner and course never change either.
_UPDATABLE = frozenset({
    "status", "concept_ids", "prerequisite_ids", "note", "check_in",
    "practice_exam", "readiness_start", "readiness_end", "ended_at",
})
_ENDED = ("finished", "stopped")

#: Plan ids per `in.(…)` read: one query for any realistic student.
_IN_CHUNK = 100
#: Postgres unique_violation. PostgREST answers it with a 409, as it does a
#: foreign-key violation, so only the body's SQLSTATE tells the two apart.
_UNIQUE_VIOLATION = "23505"


def new_plan_id() -> str:
    """A fresh plan id (uuid4 hex), minted before the insert so the note can
    be sealed to it."""
    return uuid.uuid4().hex


# ── helpers ─────────────────────────────────────────────────────────────────


def _note_bind(plan_id: str) -> encryption.Binding:
    return encryption.bind(PLANS, "note", {"id": plan_id})


def _seal_note(note: Any, plan_id: str) -> str | None:
    text = str(note).strip() if note is not None else ""
    return encryption.encrypt_if_present(text or None, bind=_note_bind(plan_id))


def _iso(value: Any) -> Any:
    """A date or datetime as its ISO string; anything else unchanged."""
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    return value


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _is_unique_violation(exc: httpx.HTTPStatusError) -> bool:
    response = exc.response
    if response is None or response.status_code != 409:
        return False
    try:
        body = response.json()
    except ValueError:
        return False
    return isinstance(body, dict) and body.get("code") == _UNIQUE_VIOLATION


def _chunks(items: list[str], size: int) -> Iterator[list[str]]:
    for i in range(0, len(items), size):
        yield items[i:i + size]


def _session_row(plan_id: str, session: dict) -> dict:
    """A session as its `plan_sessions` row. Always the same keys, so a bulk
    insert or upsert never mixes shapes (PostgREST refuses that)."""
    raw_index = session.get("idx", session.get("index"))
    if isinstance(raw_index, bool) or not isinstance(raw_index, int) or raw_index < 1:
        raise PlanInvalid("A plan session needs a 1-based index")
    kind = session.get("kind") or "learn"
    if kind not in ("learn", "practice_exam"):
        raise PlanInvalid(f"Unknown plan session kind {kind!r:.40}")
    planned = session.get("planned_date", session.get("date"))
    return {
        "plan_id": plan_id,
        "idx": raw_index,
        "kind": kind,
        "planned_date": _iso(planned),
        "concept_ids": [str(c) for c in (session.get("concept_ids") or [])],
        "check_in": bool(session.get("check_in", False)),
    }


def _session_rows(plan_id: str, sessions: Iterable[dict]) -> list[dict]:
    rows = [_session_row(plan_id, s) for s in sessions]
    indexes = [r["idx"] for r in rows]
    if len(set(indexes)) != len(indexes):
        raise PlanInvalid("Plan session indexes must be distinct")
    return sorted(rows, key=lambda r: r["idx"])


def _wire_sessions(rows: list[dict]) -> list[dict]:
    """The sessions in order, each with its state (done, next, upcoming)."""
    out: list[dict] = []
    next_given = False
    for row in sorted(rows, key=lambda r: int(r.get("idx") or 0)):
        if row.get("finished_at"):
            state = "done"
        elif not next_given:
            state, next_given = "next", True
        else:
            state = "upcoming"
        out.append({
            "index": int(row["idx"]),
            "kind": row.get("kind") or "learn",
            "state": state,
            "date": _iso(row.get("planned_date")),
            "concept_ids": list(row.get("concept_ids") or []),
            "check_in": bool(row.get("check_in")),
            "session_id": row.get("session_id"),
            "finished_at": _iso(row.get("finished_at")),
        })
    return out


def _wire(row: dict, session_rows: list[dict]) -> dict:
    """A stored plan (and its session rows) as the wire's `Plan`."""
    plan_id = row["id"]
    concept_ids = list(row.get("concept_ids") or [])
    prerequisite_ids = list(row.get("prerequisite_ids") or [])
    kind = row.get("target_kind")
    added = set(prerequisite_ids)
    return {
        "id": plan_id,
        "course_id": row.get("course_id"),
        "target": {
            "kind": kind,
            "ref_id": row.get("target_ref"),
            "title": row.get("target_title") or "",
            "date": _iso(row.get("target_date")),
            "concept_ids": [] if kind == "custom" else [c for c in concept_ids if c not in added],
        },
        "status": row.get("status") or "active",
        "concept_ids": concept_ids,
        "prerequisite_ids": prerequisite_ids,
        "note": encryption.decrypt_if_present(row.get("note"), bind=_note_bind(plan_id)) or "",
        "sessions": _wire_sessions(session_rows),
        "readiness_start": dict(row.get("readiness_start") or {}),
        "readiness_end": row.get("readiness_end"),
        "created_at": _iso(row.get("created_at")),
        "ended_at": _iso(row.get("ended_at")),
    }


def _sessions_of(plan_ids: list[str]) -> dict[str, list[dict]]:
    """plan id -> its session rows, in index order: one read for any
    realistic number of plans."""
    out: dict[str, list[dict]] = {pid: [] for pid in plan_ids}
    unique = list(dict.fromkeys(pid for pid in plan_ids if pid))
    for chunk in _chunks(unique, _IN_CHUNK):
        flt = (f"eq.{chunk[0]}" if len(chunk) == 1
               else f"in.({','.join(pg_quote_value(pid) for pid in chunk)})")
        for row in page_all(table(SESSIONS), _SESSION_COLUMNS, filters={"plan_id": flt},
                            order="plan_id.asc,idx.asc"):
            out.setdefault(row["plan_id"], []).append(row)
    return out


def _one(filters: dict) -> dict | None:
    rows = table(PLANS).select(_PLAN_COLUMNS, filters=filters, limit=1) or []
    if not rows:
        return None
    row = rows[0]
    return _wire(row, _sessions_of([row["id"]])[row["id"]])


# ── reads ───────────────────────────────────────────────────────────────────


def get_plan(user_id: str, plan_id: str) -> dict | None:
    """The student's plan, decrypted, its sessions attached in order; None
    when it does not exist or is not theirs."""
    return _one({"id": f"eq.{plan_id}", "user_id": f"eq.{user_id}"})


def list_plans(user_id: str, course_id: str | None) -> list[dict]:
    """Every plan of the student's (one course's with `course_id`): active
    first, then ended, newest first within each. Two reads: the plans, then
    all their sessions."""
    filters = {"user_id": f"eq.{user_id}"}
    if course_id:
        filters["course_id"] = f"eq.{course_id}"
    rows = list(page_all(table(PLANS), _PLAN_COLUMNS, filters=filters,
                         order="created_at.desc,id.desc"))
    # Stable: the newest-first order survives inside each group.
    rows.sort(key=lambda r: r.get("status") != "active")
    sessions = _sessions_of([r["id"] for r in rows])
    return [_wire(r, sessions.get(r["id"], [])) for r in rows]


def active_plan(user_id: str, course_id: str) -> dict | None:
    """The student's active plan for the course, or None."""
    return _one({"user_id": f"eq.{user_id}", "course_id": f"eq.{course_id}",
                 "status": "eq.active"})


def plan_for_session(session_id: str) -> tuple[dict, int] | None:
    """(the plan, the 1-based index of its session) a tutor session runs, or
    None when the session runs no plan session."""
    rows = table(SESSIONS).select("plan_id,idx", filters={"session_id": f"eq.{session_id}"},
                                  limit=1) or []
    if not rows:
        return None
    plan = _one({"id": f"eq.{rows[0]['plan_id']}"})
    if plan is None:
        return None
    return plan, int(rows[0]["idx"])


# ── writes ──────────────────────────────────────────────────────────────────


def insert_plan(row: dict, sessions: list[dict]) -> dict:
    """Store a new plan and its sessions; returns it as the wire's `Plan`.

    `row` holds `plans` columns with the note in plaintext (sealed here); its
    `id` is minted when absent. Raises `PlanActive` when the student already
    has an active plan for the course. Not atomic (PostgREST has no
    transactions): when the sessions cannot be stored, the plan row is deleted
    again before the error propagates."""
    unknown = set(row) - _INSERTABLE
    if unknown:
        raise ValueError(f"insert_plan: not plans columns: {sorted(unknown)}")
    plan_id = row.get("id") or new_plan_id()
    record = {k: _iso(v) for k, v in row.items()}
    record["id"] = plan_id
    record["note"] = _seal_note(row.get("note"), plan_id)
    session_rows = _session_rows(plan_id, sessions)
    try:
        saved = table(PLANS).insert(record) or []
    except httpx.HTTPStatusError as exc:
        if _is_unique_violation(exc):
            raise PlanActive() from exc
        raise
    if session_rows:
        try:
            stored = table(SESSIONS).insert(session_rows) or []
        except Exception:
            table(PLANS).delete(filters={"id": f"eq.{plan_id}"})
            raise
    else:
        stored = []
    plan_row = saved[0] if saved else {"status": "active", "prerequisite_ids": [],
                                       "readiness_start": {}, "created_at": _now(), **record}
    return _wire(plan_row, stored or session_rows)


def update_plan(user_id: str, plan_id: str, fields: dict, *, require_active: bool = False) -> dict:
    """Change the student's plan; returns it as the wire's `Plan`.

    A `note` is sealed here. Ending a plan (`status` finished or stopped)
    stamps `ended_at` unless the caller gives one, so the row always keeps
    "ended iff not active". Raises `PlanNotFound` when the plan is not theirs,
    `PlanActive` when reopening it would make a second active plan.

    `require_active=True` makes the write a compare-and-set on the plan still
    being active (`status=eq.active` in the same PATCH): every write that ends
    a plan or replans it passes it, so a stop and the last session's finish
    can never overwrite each other. A miss on a plan that is the student's
    raises `PlanEnded`."""
    unknown = set(fields) - _UPDATABLE
    if unknown:
        raise ValueError(f"update_plan: not updatable: {sorted(unknown)}")
    data = {k: _iso(v) for k, v in fields.items()}
    if "note" in fields:
        data["note"] = _seal_note(fields["note"], plan_id)
    status = data.get("status")
    if status in _ENDED and "ended_at" not in data:
        data["ended_at"] = _now()
    elif status == "active":
        data["ended_at"] = None
    if not data:
        plan = get_plan(user_id, plan_id)
        if plan is None:
            raise PlanNotFound()
        if require_active and plan.get("status") != "active":
            raise PlanEnded()
        return plan
    filters = {"id": f"eq.{plan_id}", "user_id": f"eq.{user_id}"}
    if require_active:
        filters["status"] = "eq.active"
    try:
        rows = table(PLANS).update(data, filters=filters) or []
    except httpx.HTTPStatusError as exc:
        if _is_unique_violation(exc):
            raise PlanActive() from exc
        raise
    if not rows:
        if require_active and get_plan(user_id, plan_id) is not None:
            raise PlanEnded()
        raise PlanNotFound()
    return _wire(rows[0], _sessions_of([plan_id])[plan_id])


def replace_open_sessions(plan_id: str, sessions: list[dict]) -> None:
    """Rewrite the plan's open sessions (not started: no `session_id`, no
    `finished_at`) as `sessions`; a started or finished one is never touched.

    Raises `PlanInvalid` when `sessions` names the index of a started or
    finished session. Checked twice: against one read before any write (so
    the usual clash writes nothing), and again by every write, since each is
    conditional on its row still being open: an existing row is rewritten by
    an UPDATE filtered on `session_id is null and finished_at is null` (never
    an upsert, which would overwrite a row a concurrent start has just
    claimed), a new index is INSERTed (a row that appeared meanwhile is a
    unique violation). A clash found by a write stops there: the rows before
    it (in index order) are already rewritten, as open sessions, and nothing
    started is. Then the open rows `sessions` no longer names are deleted, so
    a failure part way leaves the old sessions or the new ones, never none."""
    rows = _session_rows(plan_id, sessions)
    held = table(SESSIONS).select("idx,session_id,finished_at",
                                  filters={"plan_id": f"eq.{plan_id}"}) or []
    held_idx = {int(r["idx"]) for r in held}
    started = {int(r["idx"]) for r in held if r.get("session_id") or r.get("finished_at")}
    clash = sorted({r["idx"] for r in rows} & started)
    if clash:
        raise PlanInvalid(f"Plan session {clash[0]} has started; it is never replanned")
    for row in rows:
        if row["idx"] not in held_idx:
            continue
        rewritten = table(SESSIONS).update(row, filters={
            "plan_id": f"eq.{plan_id}", "idx": f"eq.{row['idx']}",
            "session_id": "is.null", "finished_at": "is.null",
        }) or []
        if not rewritten:
            raise PlanInvalid(f"Plan session {row['idx']} has started; it is never replanned")
    added = [r for r in rows if r["idx"] not in held_idx]
    if added:
        try:
            table(SESSIONS).insert(added)
        except httpx.HTTPStatusError as exc:
            if _is_unique_violation(exc):
                raise PlanInvalid("The plan changed while it was being replanned. Try again.") from exc
            raise
    stale = {"plan_id": f"eq.{plan_id}", "session_id": "is.null", "finished_at": "is.null"}
    if rows:
        stale["idx"] = f"not.in.({','.join(str(r['idx']) for r in rows)})"
    table(SESSIONS).delete(filters=stale)


def set_session_started(plan_id: str, index: int, session_id: str, *, expected: str | None = None) -> str:
    """Claim plan session `index` for tutor session `session_id`; returns the
    tutor session that holds it: `session_id` when this call won, else the
    one a concurrent start claimed first.

    A compare-and-set: the row is claimed only while its `session_id` is still
    `expected` (the value the caller read: None for a session never started,
    or the stale id of a tutor session that ended without finishing it) and
    it is not finished. Only the winner marks its tutor session as the plan's
    (`sessions.plan_id`); a loser's tutor session is left an ordinary one.

    Raises `PlanNotFound` when the plan has no such session and
    `PlanSessionLocked` when it has already finished."""
    claim = expected
    for _ in range(2):
        rows = table(SESSIONS).update(
            {"session_id": session_id},
            filters={
                "plan_id": f"eq.{plan_id}", "idx": f"eq.{index}", "finished_at": "is.null",
                "session_id": "is.null" if claim is None else f"eq.{claim}",
            },
        ) or []
        if rows:
            # sessions.plan_id is server-only (20261206190000 unit); `session_id` is the
            # tutor session the caller just opened for the plan's owner.
            with service_scope():
                table("sessions").update(
                    {"plan_id": plan_id}, filters={"id": f"eq.{session_id}"}, prefer_return_minimal=True,
                )
            return session_id
        held = table(SESSIONS).select(
            "idx,session_id,finished_at",
            filters={"plan_id": f"eq.{plan_id}", "idx": f"eq.{index}"}, limit=1,
        ) or []
        if not held:
            raise PlanNotFound("Plan session not found")
        if held[0].get("finished_at"):
            raise PlanSessionLocked()
        if held[0].get("session_id"):
            return str(held[0]["session_id"])
        claim = None  # the stale claim was released meanwhile: claim the open row once more
    raise PlanSessionLocked()


def release_session_start(plan_id: str, index: int, session_id: str) -> None:
    """Undo `set_session_started` for `session_id` (its start failed after the
    claim): the plan session is open again, the tutor session an ordinary
    one. Only while `session_id` still holds it and it has not finished."""
    table(SESSIONS).update(
        {"session_id": None},
        filters={"plan_id": f"eq.{plan_id}", "idx": f"eq.{index}",
                 "session_id": f"eq.{session_id}", "finished_at": "is.null"},
        prefer_return_minimal=True,
    )
    with service_scope():  # sessions.plan_id is server-only (20261206190000 unit)
        table("sessions").update(
            {"plan_id": None}, filters={"id": f"eq.{session_id}", "plan_id": f"eq.{plan_id}"},
            prefer_return_minimal=True,
        )


def set_session_finished(plan_id: str, index: int, at: datetime) -> None:
    """Mark plan session `index` done at `at`. Idempotent: the first finish
    stands, a repeat changes nothing."""
    table(SESSIONS).update(
        {"finished_at": _iso(at)},
        filters={"plan_id": f"eq.{plan_id}", "idx": f"eq.{index}", "finished_at": "is.null"},
        prefer_return_minimal=True,
    )
