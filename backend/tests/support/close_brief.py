"""Shared by the session close and brief tests (#927)."""

from __future__ import annotations

import json
from unittest.mock import MagicMock

from fastapi.testclient import TestClient

from main import app
from tests.split_patches import setattr_loop


def _evidence(node: str, before: float, after: float, correct: bool = True) -> dict:
    return {
        "node_id": node,
        "p_before": before,
        "p_after": after,
        "correct": correct,
        "channel": "free_response",
    }


def _draft():
    from learning.session_close import build_close

    return build_close(
        [
            {"role": "user", "content": "I think the base case is n == 1"},
            {"role": "assistant", "content": "What happens at n == 0?"},
        ],
        [_evidence("n1", 0.35, 0.62)],
        ["off_by_one"],
        measured_before={"n1"},
        concept_names={"n1": "Base Case"},
    )


def _close_row(
    summary: str, if_then: str, keys: list[str] | None = None, concepts: list | None = None
) -> dict:
    return {
        "id": "s",
        "started_at": "2026-09-20T00:00:00+00:00",
        "close_phase": "close",
        "close_json": {
            "summary": summary,
            "self_eval": "SELF-EVAL-SENTINEL",
            "if_then": if_then,
            "concepts": [
                {"node_id": n, "p_before": b, "p_after": a} for n, b, a in (concepts or [])
            ],
            "misconceptions": keys or [],
            "model_written": True,
        },
    }


def _wire_brief(
    monkeypatch,
    *,
    closes,
    states,
    nodes,
    exam_days=None,
    offerings=("off-1",),
    course_keys=None,
    open_rows=(),
    resolved_keys=(),
):
    """`course_keys`: the course's check-item concept keys (fix round 2); None = every
    node name in `nodes` is a course concept. `open_rows`: the student's open rows in
    the misconceptions table (PKG-10's `open_for`). `resolved_keys`: keys no longer
    held (spec §13 A127's `open_keys` leaves them out); every other key is open."""
    import learning.learner_brief as lb

    calls: list[tuple] = []
    keys = (
        {" ".join(n["concept_name"].split()).casefold() for n in nodes}
        if course_keys is None
        else set(course_keys)
    )

    def factory(name):
        m = MagicMock()

        def select(cols, filters=None, **kw):
            calls.append((name, cols, dict(filters or {}), kw))
            if name == "sessions":
                return closes
            if name == "graph_nodes":
                return nodes
            if name == "check_items":
                return [{"concept_key": k} for k in sorted(keys)]
            return []

        m.select.side_effect = select
        return m

    monkeypatch.setattr(lb, "table", factory)
    monkeypatch.setattr(lb, "open_for", lambda user_id, node_ids: [dict(r) for r in open_rows])
    monkeypatch.setattr(
        lb, "open_keys", lambda user_id, keys: {k for k in keys if k not in set(resolved_keys)}
    )
    monkeypatch.setattr(lb, "decrypt_json_column", lambda v, **_: v)  # rows are plaintext dicts
    monkeypatch.setattr(lb, "days_until_next_exam", lambda user_id, course_id: exam_days)
    monkeypatch.setattr(
        lb, "course_offering_ids", lambda course_id: None if offerings is None else list(offerings)
    )
    monkeypatch.setattr(
        lb,
        "read_states",
        lambda user_id, node_ids: {s.node_id: s for s in states if s.node_id in node_ids},
    )
    return lb, calls


client = TestClient(app)
UID = "user_andres"


def _gate(monkeypatch, value: bool):
    from services import ai_budget

    monkeypatch.setattr(ai_budget, "rate_limited", lambda uid: False)
    monkeypatch.setattr(
        ai_budget, "_rate_limit_decision", lambda uid: (None, None)
    )  # the inline A20 check (enforce_rate_limit_for)


class _Tables:
    """A per-name table fake: `rows[name]` answers select; writes are recorded."""

    def __init__(self, rows: dict[str, list[dict]]):
        self.rows, self.calls = rows, []

    def __call__(self, name):
        tables = self

        class _T:
            def select(self, cols, filters=None, **kw):
                tables.calls.append(("select", name, cols, dict(filters or {}), kw))
                rows = [dict(r) for r in tables.rows.get(name, [])]
                mode = (filters or {}).get("mode", "")
                if mode.startswith("neq."):  # PostgREST's NOT_REVIEW, honoured
                    rows = [r for r in rows if r.get("mode") != mode[len("neq.") :]]
                return rows

            def insert_ignore_duplicates(self, row, on_conflict="id"):
                tables.calls.append(("insert", name, row))
                if any(r.get("id") == row.get("id") for r in tables.rows.setdefault(name, [])):
                    return []
                tables.rows[name].append({**row, "close_json": None})
                return [row]

            def update(self, row, filters=None):
                tables.calls.append(("update", name, row, dict(filters or {})))
                if (filters or {}).get("close_json") == "is.null":  # the conditional store
                    live = [r for r in tables.rows.get(name, []) if r.get("close_json") is None]
                    if not live:
                        return []
                    for r in live:
                        r.update(row)
                return [row]

            def upsert(self, *a, **k):
                raise AssertionError("never upsert sessions (A11)")

        return _T()

    def writes(self, kind: str, name: str) -> list:
        return [c for c in self.calls if c[0] == kind and c[1] == name]


def _loop_store(monkeypatch, doc: dict | None):
    """PKG-06's store in memory (the compare-and-set runs for real on it)."""
    from learning.loop_state_store import LoadedLoopState, SaveOutcome
    from learning.policy import LoopState

    store = {"doc": doc, "rev": 0}

    def load(_sid):
        if store["doc"] is None:
            return LoadedLoopState(LoopState(), 0)
        return LoadedLoopState(
            LoopState.from_json(json.loads(json.dumps(store["doc"]))), store["rev"]
        )

    def save(_sid, state, *, expected_rev):
        if store["doc"] is None and not store.get("row", True):
            return SaveOutcome.MISSING
        store["doc"] = json.loads(json.dumps(state.to_json()))
        store["rev"] += 1
        return SaveOutcome.SAVED

    monkeypatch.setattr("learning.loop_state_store.load_loop_state", load)
    monkeypatch.setattr("learning.loop_state_store.save_loop_state", save)
    setattr_loop(monkeypatch, "load_loop_state", load)
    return store


def _wire_close(
    monkeypatch,
    *,
    msgs=(),
    evidence=(),
    loop_state=None,
    session=True,
    close_json=None,
    names=(),
    open_rows=(),
):
    import learning.session_close as sc
    from services import events_service

    _gate(monkeypatch, True)
    events: list = []
    monkeypatch.setattr(
        events_service,
        "log_event",
        lambda et, **kw: events.append((et, kw)) if et.startswith("learn.") else None,
    )
    sess = {
        "id": "s1",
        "user_id": UID,
        "loop_state": loop_state,
        "close_json": close_json,
        "close_phase": "teach" if close_json else None,
    }
    tables = _Tables(
        {
            "sessions": [sess] if session else [],
            "messages": [dict(m) for m in msgs],
            "node_mastery_events": [dict(e) for e in evidence],
            "graph_nodes": [dict(n) for n in names],
        }
    )
    setattr_loop(monkeypatch, "table", tables)
    # PKG-10: the session's open misconception keys come from the store
    setattr_loop(monkeypatch, "open_for", lambda uid, ids: [dict(r) for r in open_rows])
    monkeypatch.setattr(sc, "table", tables)
    monkeypatch.setattr(sc, "encrypt_json", lambda v, **_: "CIPHER")
    setattr_loop(monkeypatch, "decrypt_if_present", lambda v, **_: v)
    store = _loop_store(monkeypatch, loop_state)
    # K04: a stored close ends the session through the legacy end body; the
    # route tests record that hand-off instead of running it.
    tables.ended = []

    def legacy_end(body, request):
        tables.ended.append((body.session_id, body.user_id))
        return {"summary": {}, "achievements_earned": [{"id": "deep-focus"}]}

    monkeypatch.setattr("services.loop.closing._legacy_end", legacy_end)
    return tables, events, store


def _fake_run(out=None, runs=None, sessions=None):
    async def run(draft, *, user_id, request_id, session_id=None, course_id=None):
        if runs is not None:
            runs.append((draft, user_id))
        if sessions is not None:
            sessions.append(session_id)
        return out

    return run


def _close_out():
    from agents.session_close import SessionClose

    return SessionClose(
        summary="We checked the base case.",
        self_eval_prompt="Which step were you least sure of?",
        if_then_plan="If a, then b.",
        open_misconception_keys=[],
    )


EVIDENCE_N1 = {"node_id": "n1", "p_before": 0.35, "p_after": 0.62, "correct": True}
