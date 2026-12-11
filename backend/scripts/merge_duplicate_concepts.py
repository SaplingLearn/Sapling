#!/usr/bin/env python3
"""
One-off: merge near-duplicate concepts in EXISTING course graphs.

New uploads stop making near-duplicates (services/concept_dedupe.py); this
folds the ones students already have. Per (student, course), nodes are
clustered by ``concept_dedupe.same_concept``: in survivor order (most
studied, then highest mastery, then oldest), each node joins the first
cluster whose SURVIVOR it is the same concept as, else starts its own. Joining
on the survivor only, never on any member, keeps a chain ("A" ~ "A B" ~
"B") from folding unrelated names together.

Merging a duplicate D into its survivor S moves everything that names D
(every column that holds a graph node id, per the migrations):

* learning_self_explanations.node_id, quiz_attempts.concept_node_id,
  quiz_v2_blueprints.concept_node_id, quiz_v2_items.concept_node_id: re-pointed.
* quiz_v2_items.secondary_concept_ids, plans.concept_ids / prerequisite_ids /
  readiness_start / readiness_end, plan_sessions.concept_ids: D replaced by S
  (no repeats; a readiness key S already has keeps S's value).
* graph_edges: both ends re-pointed by the graph writer
  (``graph_service.repoint_node_edges``); a self-loop or an edge S already
  has is dropped.
* rows keyed on the node (posttest_poses, posttest_skips,
  note_concepts, quiz_context, learning_prequestions, misconceptions): moved
  when S has no row under the same key, else D's row is dropped and S's kept.
  The 🔒 columns among them that are bound to the node id (quiz_context,
  misconceptions, learning_prequestions) are decrypted and re-sealed in
  Python for the new row, never copied.

Then D is deleted through ``graph_service.delete_node`` (owner-scoped; it
erases what is left and refreshes the course context). S keeps its own
mastery and learner state.

A duplicate with study evidence of its own (a ``node_mastery_events`` row or
a ``learner_state`` row) is NOT merged: evidence reaches a concept only
through the graph writer's transaction (inv_01), so it is never moved from
one node to another here. The dry run lists such a duplicate as "kept
(studied on its own)". Not rewritten: concept ids inside encrypted
documents (study guide content, a quiz session's plan_json, tutor artifacts),
which name a concept for display and fall back when it is gone.

DRY-RUN BY DEFAULT: prints, per course, "N concepts -> M, merges: a <- b, ..."
and writes nothing. ``--apply`` writes. Take ``make backup-db`` first: the
merge is not reversible. Run from backend/:

    python scripts/merge_duplicate_concepts.py [--user U] [--course C]
    python scripts/merge_duplicate_concepts.py --apply --user U --course C

For staging/prod run under ``dotenv -f .env.<env> run -- ...``.
"""
from __future__ import annotations

import argparse
import sys
from collections import defaultdict
from collections.abc import Callable
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from scripts._graph_backfill_common import course_label, load_env, target_project  # noqa: E402

Table = Callable[[str], object]

#: Plain re-points: (table, node column).
_REPOINT = (
    ("learning_self_explanations", "node_id"),
    ("quiz_attempts", "concept_node_id"),
    ("quiz_v2_blueprints", "concept_node_id"),
    ("quiz_v2_items", "concept_node_id"),
)

#: Rows unique per node under a key: (table, node column, the other key
#: columns, the row's own id column or None, the 🔒 columns bound to the
#: node id with their kind).
_KEYED = (
    ("posttest_poses", "node_id", ("user_id", "window_days"), None, ()),
    ("posttest_skips", "node_id", ("user_id", "window_days"), None, ()),
    ("note_concepts", "concept_node_id", ("note_id",), None, ()),
    ("quiz_context", "concept_node_id", ("user_id",), None, (("context_json", "json"),)),
    ("learning_prequestions", "node_id", ("user_id", "session_id"), "id", (("guess_json", "json"),)),
    ("misconceptions", "node_id", ("user_id", "wrong_key", "resolved_at"), "id", (("evidence_text", "text"),)),
)


class _Unreadable(Exception):
    """A 🔒 value that does not open under its own row: it cannot be moved."""


# ── planning (pure) ───────────────────────────────────────────────────────────


def _survivor_order(node: dict) -> tuple:
    return (-(node.get("times_studied") or 0), -(node.get("mastery_score") or 0.0),
            str(node.get("created_at") or ""), node["id"])


def plan_merges(nodes: list[dict]) -> list[tuple[dict, list[dict]]]:
    """One course's clusters as (survivor, duplicates), survivors in survivor
    order; only clusters with a duplicate. Subject roots never merge."""
    from services.concept_dedupe import same_concept

    clusters: list[tuple[dict, list[dict]]] = []
    for node in sorted(nodes, key=_survivor_order):
        if node.get("mastery_tier") == "subject_root" or not node.get("concept_name"):
            continue
        home = next((c for c in clusters if same_concept(node["concept_name"], c[0]["concept_name"])), None)
        if home is None:
            clusters.append((node, []))
        else:
            home[1].append(node)
    return [c for c in clusters if c[1]]


def describe(label: str, total: int, merges: list[tuple[dict, list[dict]]], kept: list[dict] = ()) -> str:
    after = total - sum(len(d) for _, d in merges)
    pairs = ", ".join(f"{s['concept_name']} <- {d['concept_name']}" for s, dups in merges for d in dups)
    line = f"{label}: {total} concepts -> {after}, merges: {pairs or 'none'}"
    if kept:
        line += "; kept (studied on its own): " + ", ".join(k["concept_name"] for k in kept)
    return line


def studied_on_their_own(table: Table, user_id: str, ids: list[str]) -> set[str]:
    """The ids among ``ids`` that hold study evidence (a mastery event or a
    learner_state row): never merged (module docstring)."""
    if not ids:
        return set()
    within = f"in.({','.join(ids)})"
    events = table("node_mastery_events").select("node_id", filters={"node_id": within}) or []
    states = table("learner_state").select("node_id", filters={"user_id": f"eq.{user_id}", "node_id": within}) or []
    return {r["node_id"] for r in [*events, *states]}


def split_studied(merges: list[tuple[dict, list[dict]]], studied: set[str]) -> tuple[list[tuple[dict, list[dict]]], list[dict]]:
    """(the merges without the studied duplicates, those duplicates)."""
    kept = [d for _, dups in merges for d in dups if d["id"] in studied]
    left = [(s, [d for d in dups if d["id"] not in studied]) for s, dups in merges]
    return [(s, dups) for s, dups in left if dups], kept


# ── merging (writes) ──────────────────────────────────────────────────────────


def _swap_ids(ids, dup: str, keep: str) -> list:
    out: list = []
    for i in ids or []:
        i = keep if i == dup else i
        if i not in out:
            out.append(i)
    return out


def _swap_keys(readiness, dup: str, keep: str):
    if not isinstance(readiness, dict) or dup not in readiness:
        return readiness
    out = {k: v for k, v in readiness.items() if k != dup}
    out.setdefault(keep, readiness[dup])
    return out


def _reseal(name: str, sealed: tuple, old: dict, new: dict) -> dict:
    """The 🔒 values of a row moved to another node, re-sealed for it in
    Python (never copied). ``_Unreadable`` when one does not open."""
    from services.encryption import bind, decrypt_if_present, decrypt_json_column, encrypt_if_present, encrypt_json

    out = {}
    for column, kind in sealed:
        value = old.get(column)
        if value is None:
            continue
        if kind == "json":
            plain = decrypt_json_column(value, bind=bind(name, column, old))
            sealed_value = None if plain is None else encrypt_json(plain, bind=bind(name, column, new))
        else:
            plain = decrypt_if_present(value, bind=bind(name, column, old))
            sealed_value = encrypt_if_present(plain, bind=bind(name, column, new))
        if sealed_value is None:
            raise _Unreadable(f"{name}.{column}")
        out[column] = sealed_value
    return out


def _key_filter(row: dict, node_col: str, node: str, keys: tuple) -> dict:
    f = {node_col: f"eq.{node}"}
    for k in keys:
        f[k] = "is.null" if row.get(k) is None else f"eq.{row[k]}"
    return f


def _merge_keyed(table: Table, spec: tuple, user_id: str, dup: str, keep: str) -> None:
    """Move each of ``dup``'s rows to ``keep``, unless ``keep`` already has
    one under the same key (then ``dup``'s is dropped, ``keep``'s kept)."""
    name, node_col, keys, pk, sealed = spec
    scope = {"user_id": f"eq.{user_id}"} if "user_id" in keys else {}
    for row in table(name).select("*", filters={**scope, node_col: f"eq.{dup}"}) or []:
        this = {pk: f"eq.{row[pk]}"} if pk else _key_filter(row, node_col, dup, keys)
        if table(name).select(node_col, filters=_key_filter(row, node_col, keep, keys), limit=1):
            table(name).delete(filters=this)
            continue
        try:
            resealed = _reseal(name, sealed, row, {**row, node_col: keep})
        except _Unreadable as exc:
            print(f"   ! {exc} does not open; the row is dropped with the duplicate")
            table(name).delete(filters=this)
            continue
        table(name).update({node_col: keep, **resealed}, filters=this)


def _merge_plans(table: Table, user_id: str, course_id: str, dup: str, keep: str) -> None:
    plans = table("plans").select("*", filters={"user_id": f"eq.{user_id}", "course_id": f"eq.{course_id}"}) or []
    for p in plans:
        patch = {
            "concept_ids": _swap_ids(p.get("concept_ids"), dup, keep),
            "prerequisite_ids": _swap_ids(p.get("prerequisite_ids"), dup, keep),
            "readiness_start": _swap_keys(p.get("readiness_start"), dup, keep),
            "readiness_end": _swap_keys(p.get("readiness_end"), dup, keep),
        }
        if any(patch[k] != p.get(k) for k in patch if p.get(k) is not None):
            table("plans").update({k: v for k, v in patch.items() if p.get(k) is not None},
                                  filters={"id": f"eq.{p['id']}", "user_id": f"eq.{user_id}"})
        for s in table("plan_sessions").select("*", filters={"plan_id": f"eq.{p['id']}"}) or []:
            if dup in (s.get("concept_ids") or []):
                table("plan_sessions").update({"concept_ids": _swap_ids(s["concept_ids"], dup, keep)},
                                              filters={"plan_id": f"eq.{p['id']}", "idx": f"eq.{s['idx']}"})


def _merge_quiz_v2_secondary(table: Table, user_id: str, dup: str, keep: str) -> None:
    sessions = table("quiz_v2_sessions").select("id", filters={"user_id": f"eq.{user_id}"}) or []
    for sess in sessions:
        for item in table("quiz_v2_items").select("id,secondary_concept_ids",
                                                  filters={"session_id": f"eq.{sess['id']}"}) or []:
            if dup in (item.get("secondary_concept_ids") or []):
                swapped = _swap_ids(item["secondary_concept_ids"], dup, keep)
                table("quiz_v2_items").update({"secondary_concept_ids": swapped},
                                              filters={"id": f"eq.{item['id']}"})


def merge_node(table: Table, user_id: str, course_id: str, dup: str, keep: str,
               delete_node: Callable[[str, str], dict], repoint_edges: Callable[[str, str, str], None]) -> None:
    """Move everything that names ``dup`` onto ``keep``, then delete ``dup``."""
    for name, column in _REPOINT:
        table(name).update({column: keep}, filters={column: f"eq.{dup}"})
    _merge_quiz_v2_secondary(table, user_id, dup, keep)
    _merge_plans(table, user_id, course_id, dup, keep)
    repoint_edges(user_id, dup, keep)
    for spec in _KEYED:
        _merge_keyed(table, spec, user_id, dup, keep)
    delete_node(user_id, dup)


# ── the run ───────────────────────────────────────────────────────────────────


def run(table: Table, page_all, *, user: str | None, course: str | None, apply: bool,
        delete_node: Callable[[str, str], dict], repoint_edges: Callable[[str, str, str], None], out=print) -> int:
    """Plan (and with ``apply``, do) every course's merges; returns how many
    duplicates were (or would be) merged."""
    filters = {}
    if user:
        filters["user_id"] = f"eq.{user}"
    if course:
        filters["course_id"] = f"eq.{course}"
    nodes = list(page_all(table("graph_nodes"), "*", filters=filters or None, order="id"))
    deleted = {r["id"] for r in table("users").select("id", filters={"deleted_at": "not.is.null"}) or []}
    groups: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for n in nodes:
        if n.get("course_id") and n.get("user_id") not in deleted:
            groups[(n["user_id"], n["course_id"])].append(n)
    total = 0
    for (user_id, course_id), course_nodes in sorted(groups.items()):
        planned = plan_merges(course_nodes)
        if not planned:
            continue
        studied = studied_on_their_own(table, user_id, [d["id"] for _, dups in planned for d in dups])
        merges, kept = split_studied(planned, studied)
        concepts = sum(1 for n in course_nodes if n.get("mastery_tier") != "subject_root")
        out(describe(f"{user_id} · {course_label(table, course_id)}", concepts, merges, kept))
        for survivor, dups in merges:
            total += len(dups)
            if apply:
                for d in dups:
                    merge_node(table, user_id, course_id, d["id"], survivor["id"], delete_node, repoint_edges)
    return total


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--apply", action="store_true", help="write the merges (default: dry-run)")
    ap.add_argument("--user")
    ap.add_argument("--course")
    args = ap.parse_args()
    load_env(None)

    from db.connection import page_all, table
    from services.graph_service import delete_node, repoint_node_edges

    print(f"target project: {target_project()}  mode: {'APPLY' if args.apply else 'dry-run'}")
    if args.apply:
        # It re-seals 🔒 values: never under a key the database was not written with.
        from services.encryption_canary import abort_unless_key_verified
        abort_unless_key_verified("scripts.merge_duplicate_concepts")
    n = run(table, page_all, user=args.user, course=args.course, apply=args.apply,
            delete_node=delete_node, repoint_edges=repoint_node_edges)
    print(f"\n{n} duplicate concept(s) {'merged' if args.apply else 'to merge'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
