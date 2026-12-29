"""Shared by the tutor session store tests (#927)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

from tests.db_fakes import add_async_twins, match_filters


def _now() -> datetime:
    return datetime.now(timezone.utc)


class _FakeDB:
    """tutor_pending_sessions + sessions + messages, and the three functions."""

    def __init__(self):
        self.rows: dict[str, list[dict]] = {
            "tutor_pending_sessions": [], "sessions": [], "messages": [],
        }
        self.rpcs: list[str] = []
        self.touched: set[str] = set()
        self.reads: list[str] = []

    # ── table() ──
    def table(self, name):
        self.touched.add(name)
        rows = self.rows.setdefault(name, [])
        m = MagicMock(name=f"table({name})")

        def select(_cols="*", filters=None, limit=None, **_k):
            self.reads.append(name)
            out = [dict(r) for r in rows if match_filters(r, filters)]
            return out[:limit] if limit else out

        def update(data, filters=None, **_k):
            hit = [r for r in rows if match_filters(r, filters)]
            for r in hit:
                r.update(data)
            return [dict(r) for r in hit]

        def _with_defaults(row):
            if name == "sessions":  # the column defaults the table has
                return {"started_at": _now().isoformat(), "ended_at": None, **row}
            return dict(row)

        def insert(row, **_k):
            rows.extend(_with_defaults(r) for r in (row if isinstance(row, list) else [row]))
            return []

        def upsert(row, on_conflict="id", **_k):
            if not any(r.get(on_conflict) == row.get(on_conflict) for r in rows):
                rows.append(_with_defaults(row))
            return []

        def delete(filters=None, **_k):
            gone = [dict(r) for r in rows if match_filters(r, filters)]  # Prefer: return=representation
            rows[:] = [r for r in rows if not match_filters(r, filters)]
            return gone

        m.select.side_effect = select
        m.update.side_effect = update
        m.insert.side_effect = insert
        m.upsert.side_effect = upsert
        m.delete.side_effect = delete
        return add_async_twins(m)

    def store(self, sid=None) -> dict | None:
        rows = self.rows["tutor_pending_sessions"]
        return next((r for r in rows if r["session_id"] == sid), None)

    # ── rpc() ──
    def rpc(self, fn, p, **_k):
        self.rpcs.append(fn)
        return getattr(self, fn)(p)

    def stash_tutor_session(self, p):
        rows, now = self.rows["tutor_pending_sessions"], _now()
        rows[:] = [r for r in rows if not (
            (r["state"] == "pending"
             and datetime.fromisoformat(r["stashed_at"]) < now - timedelta(seconds=p["p_ttl_seconds"]))
            or (r["state"] != "pending" and datetime.fromisoformat(r["discarded_at"])
                < now - timedelta(seconds=p["p_tombstone_ttl_seconds"])))]
        pending = sorted((r for r in rows if r["state"] == "pending"),
                         key=lambda r: r["stashed_at"], reverse=True)
        doomed = {r["session_id"] for r in pending[p["p_max_entries"] - 1:]}
        rows[:] = [r for r in rows if r["session_id"] not in doomed]
        # tutor_pending_sessions_pending_shape_check (20261206010106): no
        # greeting only for a learning-loop session
        assert p["p_assistant_reply"] is not None or p.get("p_loop_state") is not None
        rows.append({
            "session_id": p["p_session_id"], "user_id": p["p_user_id"], "state": "pending",
            "mode": p["p_mode"], "topic": p["p_topic"], "course_id": p["p_course_id"],
            "offering_id": p["p_offering_id"], "use_shared_context": p["p_use_shared_context"],
            "assistant_reply": p["p_assistant_reply"], "graph_update": p["p_graph_update"],
            "loop_state": p.get("p_loop_state"),
            "stashed_at": now.isoformat(), "discarded_at": None,
        })
        return True

    def materialize_tutor_session(self, p):
        r, now = self.store(p["p_session_id"]), _now()
        if r is None:
            return [{"outcome": "none"}]
        if r["state"] != "pending":
            fresh = datetime.fromisoformat(r["discarded_at"]) >= now - timedelta(
                seconds=p["p_tombstone_ttl_seconds"])
            ok = r["user_id"] == p["p_user_id"] and fresh
            return [{"outcome": r["state"] if ok else "none"}]
        if datetime.fromisoformat(r["stashed_at"]) < now - timedelta(seconds=p["p_ttl_seconds"]):
            return [{"outcome": "none"}]
        if r["user_id"] != p["p_user_id"]:
            return [{"outcome": "foreign"}]
        if not any(s["id"] == r["session_id"] for s in self.rows["sessions"]):
            self.rows["sessions"].append({
                "id": r["session_id"], "user_id": r["user_id"], "mode": r["mode"],
                "topic": r["topic"], "offering_id": r["offering_id"] or None,
                "loop_state": r.get("loop_state") or {},
                "started_at": now.isoformat(), "ended_at": None,
            })
        if r["assistant_reply"] is not None:  # 20261206010106: a just-ask chat has no greeting
            self.rows["messages"].append({
                "id": f"m-{len(self.rows['messages'])}", "session_id": r["session_id"],
                "role": "assistant", "content": r["assistant_reply"],
                "graph_update_json": r["graph_update"],
                "created_at": p["p_created_at"] or now.isoformat(),
            })
        self.rows["tutor_pending_sessions"].remove(r)
        return [{"outcome": "materialized", "session_mode": r["mode"],
                 "session_topic": r["topic"], "session_offering_id": r["offering_id"]}]

    def claim_tutor_session(self, p):
        """claim_tutor_session: the caller's own live pending row, returned as
        it was and turned into an "ended" tombstone, in one step."""
        r, now = self.store(p["p_session_id"]), _now()
        if not (r and r["user_id"] == p["p_user_id"] and r["state"] == "pending"
                and datetime.fromisoformat(r["stashed_at"]) >= now - timedelta(seconds=p["p_ttl_seconds"])):
            return []
        claimed = dict(r)
        r.update(state="ended", discarded_at=now.isoformat(), mode=None, topic=None,
                 course_id=None, offering_id=None, assistant_reply=None,
                 graph_update=None, loop_state=None)
        return [claimed]

    def discard_tutor_session(self, p):
        r, now = self.store(p["p_session_id"]), _now()
        was = bool(r and r["state"] == "pending" and datetime.fromisoformat(r["stashed_at"])
                   >= now - timedelta(seconds=p["p_ttl_seconds"]))
        if p["p_only_if_pending"] and not was:
            return False
        if r is not None:
            self.rows["tutor_pending_sessions"].remove(r)
        self.rows["tutor_pending_sessions"].append({
            "session_id": p["p_session_id"], "user_id": p["p_user_id"],
            "state": p["p_reason"], "discarded_at": now.isoformat(),
            "stashed_at": now.isoformat(), "mode": None, "topic": None,
            "assistant_reply": None, "graph_update": None, "loop_state": None,
        })
        return was
