"""Shared by the encryption backfill tests (#927)."""

from __future__ import annotations

import hashlib

from db import backfill_encryption_aad as bf


class FakeDB:
    """Just enough PostgREST for the backfill: keyset select + the swap RPC."""

    def __init__(self, tables: dict[str, list[dict]]):
        self.tables = tables
        self.selects = 0
        self.swaps: list[dict] = []
        self.nested_swaps: list[dict] = []
        self.before_swap = None  # hook: simulate a concurrent app write

    def table(self, name):
        db = self

        class _T:
            def select(self, cols, filters=None, order=None, limit=None):
                db.selects += 1
                rows = db.tables.get(name, [])
                pk = order.split(".")[0]
                out = []
                for r in sorted(rows, key=lambda r: str(r[pk])):
                    ok = True
                    for col, f in (filters or {}).items():
                        if f == "not.is.null" and r.get(col) is None:
                            ok = False
                        elif f == "neq.{}" and r.get(col) in (None, {}):
                            ok = False
                        elif f.startswith("gt.") and not str(r[col]) > f[3:]:
                            ok = False
                    if ok:
                        out.append({c: r.get(c) for c in cols.split(",")})
                return out[:limit]

        return _T()

    def rpc(self, fn, params):
        if fn == bf.SWAP_NESTED_FN:
            return self.swap_nested(params)
        assert fn == bf.SWAP_FN
        if params["p_table"] == "encryption_key_check":
            self.probes = getattr(self, "probes", 0) + 1  # _probe_swap: no such row
            return False
        if self.before_swap:
            self.before_swap(params)
        self.swaps.append(params)
        for r in self.tables.get(params["p_table"], []):
            if str(r[params["p_pk_column"]]) == params["p_pk"]:
                cur = r[params["p_column"]]
                if hashlib.md5(str(cur).encode()).hexdigest() != params["p_old_md5"]:
                    return False
                r[params["p_column"]] = params["p_new"]
                return True
        return False


    def swap_nested(self, params):
        """encryption_aad_swap_nested (20261118195701): one value inside the
        row's loop_state, compared by md5; sessions also bump loop_state_rev."""
        pk = {"sessions": "id", "tutor_pending_sessions": "session_id"}[params["p_table"]]
        for r in self.tables.get(params["p_table"], []):
            if str(r[pk]) != params["p_pk"]:
                continue
            if self.before_swap:
                self.before_swap(params)
            self.nested_swaps.append(params)
            *parents, last = params["p_path"]
            node = r["loop_state"]
            for key in parents:
                node = node.get(key) if isinstance(node, dict) else None
            cur = node.get(last) if isinstance(node, dict) else None
            if not isinstance(cur, str) or hashlib.md5(cur.encode()).hexdigest() != params["p_old_md5"]:
                return False
            node[last] = params["p_new"]
            if "loop_state_rev" in r:
                r["loop_state_rev"] += 1
            return True
        return False
