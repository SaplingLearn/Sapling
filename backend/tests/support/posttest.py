"""Shared by the post-test route tests (#927)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest

from agents.grader import GradeResult
from learning import params
from learning.checks import CheckItem, Option, RubricItem, WrongReason
from learning.loop_state_store import EvidenceSpan
from tests.split_patches import patch_loop


NOW = datetime(2026, 9, 26, tzinfo=timezone.utc)
W1, W2 = params.POSTTEST_WINDOWS_DAYS  # A112: the 1-week and the 4-week window
OLD = NOW - timedelta(days=W1 + 1)  # first evidence: inside the first window

MID = params.CHECK_ITEM_DIFFICULTIES[1]
START = "/api/learn/loop/posttest/start"
ANSWER = "/api/learn/loop/posttest/answer"


def item(key, qh, fmt="free", difficulty=MID, *, final_answer="its lexical scope"):
    options = None
    correct = None
    if fmt == "mc_reason":
        options = [
            Option(letter="A", text="its lexical scope"),
            Option(letter="B", text="a loop", wrong_key="loop"),
            Option(letter="C", text="a class", wrong_key="klass"),
            Option(letter="D", text="a module", wrong_key="mod"),
        ]
        correct = "A"
    return CheckItem(
        id=f"id-{qh}",
        course_id="c",
        concept_key=key,
        format=fmt,
        difficulty=difficulty,
        prompt="What is a closure?",
        reference_answer="A closure is a function with its lexical scope.",
        final_answer=final_answer,
        rubric=[
            RubricItem(id="r1", text="names the function"),
            RubricItem(id="r2", text="its scope"),
        ],
        common_wrong=[WrongReason(key="loop", text="a loop")],
        options=options,
        correct_option=correct,
        source_chunk_ids=["ch"],
        question_hash=qh,
    )


class _Fake:
    def __init__(self, rows):
        self.rows = rows

    def select(self, cols="*", filters=None, order=None, limit=None, **kw):
        out = list(self.rows)
        for col, cond in (filters or {}).items():
            op, _, val = cond.partition(".")
            assert op == "eq", cond
            out = [r for r in out if str(r.get(col)) == val]
        return out[:limit] if limit else out


@pytest.fixture
def tables():
    """The journal's evidence spans, graph_nodes rows (user "u") and CheckItem
    models, served to every read the route makes."""
    t = {
        "spans": {},  # A112: node id → EvidenceSpan (its first and last journaled evidence)
        "graph_nodes": [],
        "check_items": [],
        "poses": {},  # (user, node, window) → pose row
        "claims": [],
        "evidence_since": [],  # A89: the node's evidence journaled after the pose
        "skips": [],  # A126: the skip rows /posttest/start recorded
    }

    def _spans(user_id, course_id):  # the route keeps only its course's nodes itself
        return dict(t["spans"]) if user_id == "u" else {}

    def _items(course_id, keys):
        keys = list(keys)
        return {
            k: [i for i in t["check_items"] if i.course_id == course_id and i.concept_key == k]
            for k in keys
        }

    def _table(name):
        rows = [{"user_id": "u", **r} for r in t["graph_nodes"]] if name == "graph_nodes" else []
        return _Fake(rows)

    def _nodes(user_id, course_id):
        from services.graph_service import _normalize_concept

        return {
            r["id"]: _normalize_concept(r["concept_name"])
            for r in t["graph_nodes"]
            if r.get("course_id") == course_id and user_id == "u"
        }

    # spec §13 A87/A112: posttest_poses, in memory — one row per (user, node,
    # window) — with the route helpers' semantics
    def _read(user_id, course_id):
        out: dict = {}
        for (u, n, w), p in t["poses"].items():
            if u == user_id and p["course_id"] == course_id:
                out.setdefault(n, {})[w] = dict(p)
        return out

    def _record(rows):
        for r in rows:
            t["poses"][(r["user_id"], r["node_id"], r["window_days"])] = dict(r)

    def _node_poses(user_id, node_id):
        return [p for (u, n, _), p in t["poses"].items() if (u, n) == (user_id, node_id)]

    def _claim(user_id, node_id, qh, claim, now):
        t["claims"].append((user_id, node_id, qh))
        ttl = now - timedelta(hours=params.POSTTEST_POSE_TTL_HOURS)
        posed = [  # A89: an expired pose is void
            p
            for p in _node_poses(user_id, node_id)
            if p["question_hash"] == qh
            and not p.get("answered_at")
            and datetime.fromisoformat(p["posed_at"]) >= ttl
        ]
        if not posed:
            return None
        p = min(posed, key=lambda p: (p["posed_at"], p["window_days"]))  # the earliest posed
        if p.get("claim"):
            return None
        p["claim"] = claim
        return dict(p)

    def _answer_pose(
        user_id, node_id, claim, now, *, correct, max_rung, latency_s=None, hidden_count=None, hidden_s=None
    ):
        for p in _node_poses(user_id, node_id):
            if p.get("claim") == claim and not p.get("answered_at"):
                p["claim"], p["answered_at"] = None, now.isoformat()
                p["correct"], p["max_rung"] = correct, max_rung
                # A126: what the answer reports beside its outcome
                p["answer_latency_s"], p["hidden_count"], p["hidden_s"] = latency_s, hidden_count, hidden_s
                return True
        return False

    def _release(user_id, node_id, claim):
        for p in _node_poses(user_id, node_id):
            if p.get("claim") == claim and not p.get("answered_at"):
                p["claim"] = None

    with (
        patch_loop("evidence_spans", side_effect=_spans),
        patch_loop("items_for_concepts", side_effect=_items),
        patch_loop("table", side_effect=_table),
        patch_loop("read_states", return_value={}),
        patch_loop("_course_nodes", side_effect=_nodes),
        patch_loop("_read_poses", side_effect=_read),
        patch_loop("_record_poses", side_effect=_record),
        patch_loop("_record_skips", side_effect=lambda rows: t["skips"].extend(rows)),
        patch_loop("_claim_pose", side_effect=_claim),
        patch_loop("_answer_pose", side_effect=_answer_pose),
        patch_loop("_release_pose", side_effect=_release),
        patch_loop("recent_evidence", side_effect=lambda u, n, *, since: list(t["evidence_since"])),
        patch_loop("unscanned_since", return_value=False),
    ):
        yield t


def _pose(t, node="n1", qh="q1", course="c", answered=None, posed=None, window=W1):
    t["poses"][("u", node, window)] = {
        "user_id": "u",
        "node_id": node,
        "course_id": course,
        "window_days": window,
        "question_hash": qh,
        "posed_at": (posed or NOW - timedelta(hours=1)).isoformat(),
        "answered_at": answered,
        "claim": None,
    }


def _span(first=OLD, last=None, first_id="ev-first"):
    """A112: a concept's journaled evidence — its first row (the anchor) and its
    last evidence time (the first one when not given)."""
    return EvidenceSpan(first_id, first, last or first)


@pytest.fixture
def freeze_now():
    patches = []

    def _freeze(now):
        p = patch_loop("_posttest_now", return_value=now)
        p.start()
        patches.append(p)

    yield _freeze
    for p in patches:
        p.stop()


@pytest.fixture
def seen_revealed():
    state = {"seen": set(), "revealed": set()}
    with (
        patch_loop("seen_hashes", side_effect=lambda u: set(state["seen"])),
        patch_loop("revealed_hashes", side_effect=lambda u: set(state["revealed"])),
    ):

        def _set(seen=None, revealed=None):
            if seen is not None:
                state["seen"] = set(seen)
            if revealed is not None:
                state["revealed"] = set(revealed)

        yield _set


@pytest.fixture
def grader_calls():
    return []


@pytest.fixture
def grader_says(grader_calls):
    active = []

    def _set(*, correct, confidence):
        async def _grade(item, **kw):
            grader_calls.append(kw)
            return GradeResult(all_yes=correct, confidence=confidence, backend="gemini"), "gemini"

        for name in ("_rubric_grade", "_reason_grade"):
            p = patch(f"agents.tools.check.{name}", side_effect=_grade)
            p.start()
            active.append(p)
        p = patch("agents.tools.check.match_wrong_key", return_value=None)
        p.start()
        active.append(p)

    yield _set
    for p in active:
        p.stop()


@pytest.fixture
def applied():
    calls = []

    def _apply(user_id, graph_update, course_id=None, **kw):
        calls.append({"user_id": user_id, "graph_update": graph_update, "course_id": course_id})
        return [{"concept": "k1", "before": 0.35, "after": 0.71}]

    with patch("services.graph_service.apply_graph_update", side_effect=_apply):
        yield calls


def _due(*nodes, first=OLD, last=None):
    """tables["spans"] for nodes whose first graded evidence was at `first`."""
    return {n: _span(first, last, first_id=f"ev-{n}") for n in nodes}


def _answer(**kw):
    return {"user_id": "u", "node_id": "n1", "question_hash": "q1", **kw}


@pytest.fixture
def one_item(tables, freeze_now, seen_revealed):
    freeze_now(NOW)
    tables["spans"] = _due("n1")
    tables["graph_nodes"] = [{"id": "n1", "course_id": "c", "concept_name": "k1"}]
    tables["check_items"] = [item("k1", "q1")]
    _pose(tables)  # A87: the answer grades the open pose
    return tables
