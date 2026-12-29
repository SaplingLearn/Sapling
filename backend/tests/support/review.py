"""Shared by the review session tests (#927)."""

from __future__ import annotations

import asyncio
import copy
from contextlib import contextmanager
from datetime import datetime, timezone
from unittest.mock import MagicMock

import pytest

from learning import params
from learning.evidence import PlanningPersistenceUnavailable
from learning.evidence_transaction import EvidenceTransactionConflict
from tests.split_patches import patch_loop, setattr_loop


NOW = datetime(2026, 9, 26, 12, 0, tzinfo=timezone.utc)
USER = "user_andres"
COURSE = "course-1"


def _tables(data: dict):
    """One MagicMock per table name so a test can assert on a specific table's
    update/insert calls (mirrors tests/test_graph_service.py::_cached_mock_table)."""
    handles: dict = {}

    def factory(name):
        if name not in handles:
            m = MagicMock(name=name)
            m.select.return_value = list(data.get(name, []))
            m.insert.return_value = []
            m.update.return_value = []
            m.upsert.return_value = []
            handles[name] = m
        return handles[name]

    return factory, handles


def _item(kind, r, **kw):
    from learning.review import ReviewItem

    base = dict(
        kind=kind,
        id=kw.pop("id", f"{kind}-{r}"),
        node_id=kw.pop("node_id", None),
        course_id=COURSE,
        question_hash=kw.pop("question_hash", None),
        due_at=NOW,
        r=r,
        stability=params.FSRS_S0_GOOD,
        format=kw.pop("format", None),
        difficulty=kw.pop("difficulty", None),
        cost_s=(
            params.REVIEW_SECONDS_PER_CHECK
            if kind == "check"
            else params.REVIEW_SECONDS_PER_FLASHCARD
        ),
        sr_stage="acquire",
        sr_target=params.SR_INITIAL_CRITERION,
    )
    base.update(kw)
    return ReviewItem(**base)


@pytest.fixture(autouse=True)
def _no_review_history(monkeypatch):
    """A23 readers (PKG-07) and the post-test reserve (PKG-04) default to
    "nothing excluded"; the exclusion tests override them. Returns the real
    readers it replaced, so a test that needs them puts them back by name.
    Never `monkeypatch.undo()`: that also drops the conftest hermetic guards
    installed with the same monkeypatch (spec §13 A123 review)."""
    from learning import review

    real = {name: getattr(review, name) for name in ("seen_hashes", "revealed_hashes")}
    monkeypatch.setattr(review, "seen_hashes", lambda user_id: set(), raising=False)
    monkeypatch.setattr(review, "revealed_hashes", lambda user_id: set(), raising=False)
    monkeypatch.setattr(review, "posttest_reserves", lambda items: frozenset(), raising=False)
    return real


class _Store:
    """Stand-in for learning.loop_state_store.update_loop_state (A38 06(q)):
    applies `mutate` to one in-memory LoopState, as the CAS helper does to
    the freshly loaded one, and records the session ids it was called for."""

    def __init__(self, initial=None):
        from learning.policy import LoopState

        self.calls: list[str] = []
        self.state = LoopState(extra=copy.deepcopy(initial or {}))
        self.conflict = False

    def __call__(self, session_id, mutate):
        from learning.loop_state_store import LoadedLoopState, LoopStateConflict

        self.calls.append(session_id)
        if self.conflict:
            raise LoopStateConflict("lost every compare-and-set")
        replaced = mutate(self.state)
        if replaced is not None:
            self.state = replaced
        return LoadedLoopState(self.state, len(self.calls))


@pytest.fixture(autouse=True)
def store(monkeypatch):
    from learning import review

    s = _Store()
    monkeypatch.setattr(review, "update_loop_state", s, raising=False)
    return s


def _option(letter, text, wrong_key):
    opt = MagicMock()
    opt.letter, opt.text, opt.wrong_key = letter, text, wrong_key
    return opt


def _check_item(node_id, qh, fmt="free", difficulty=2):
    """A decrypted CheckItem stand-in (A2: keyed on course_id/concept_key; the
    student's node is resolved by the caller, never stored on the item)."""
    item = MagicMock()
    item.id = f"ci-{qh}"
    item.course_id = COURSE
    item.concept_key = f"key-{node_id}"
    item.format = fmt
    item.difficulty = difficulty
    item.question_hash = qh
    item.created_at = None
    item.prompt = f"Explain {node_id}"
    item.reference_answer = f"REF-{node_id}"
    item.final_answer = f"FA-{node_id}"  # A34: select_item serves only items that state one
    item.canonical_answer = None
    item.rubric = [{"id": "r1", "text": "x"}, {"id": "r2", "text": "y"}]
    item.common_wrong = [{"key": "w1", "text": "z"}]
    item.options, item.correct_option = None, None
    if fmt == "mc_reason":  # A22: stored options, one correct, distractors keyed
        item.options = [
            _option("A", f"OPT-A-{node_id}", None),
            _option("B", f"OPT-B-{node_id}", "w1"),
        ]
        item.correct_option = "A"
    return item


def _deps():
    """Stand-in for the SaplingDeps the route builds with PKG-07's deps builder."""
    deps = MagicMock()
    deps.user_id, deps.session_id, deps.pending_evidence = (
        USER,
        "sess-1",
        [],
    )
    return deps


def _grade(
    correct=True,
    confidence=0.9,
    unavailable=False,
    feedback="Nice.",
    weight=1.0,
    backend="gemini",
    refused=None,
):
    """Stand-in for PKG-05's grade_answer: like the real helper it appends its one
    Evidence dict to deps.pending_evidence and returns it as outcome.evidence;
    unavailable (or refused, A33) → nothing appended, for either outcome."""
    from agents.tools.check import CHANNEL_FOR_FORMAT

    calls = []
    unavailable = unavailable or refused is not None

    async def _run(item, answer, *, deps, node_id, max_rung=0, same_session_recheck=False):
        out = MagicMock()
        out.unavailable, out.feedback_hint = unavailable, feedback
        out.wrong_key, out.matched_wrong_key, out.refused = None, None, refused
        out.correct = None if unavailable else correct
        out.confidence = None if unavailable else confidence
        out.grader_backend = None if unavailable else backend
        out.evidence = None
        if not unavailable:
            out.evidence = {
                "node_id": node_id,
                "channel": CHANNEL_FOR_FORMAT[item.format],
                "idk": False,
                "correct": correct,
                "assisted": False,
                "max_rung": max_rung,
                "weight": weight,
                "session_id": deps.session_id,
                "check_item_id": item.id,
                "question_hash": item.question_hash,
                "confidence": confidence,
                "same_session_recheck": same_session_recheck,
                "grader_backend": backend,
            }
            deps.pending_evidence.append(out.evidence)
        calls.append(
            {
                "item": item,
                "answer": answer,
                "deps": deps,
                "node_id": node_id,
                "max_rung": max_rung,
                "same_session_recheck": same_session_recheck,
                "outcome": out,
            }
        )
        return out

    return _run, calls


def _grade_check(item, check_item, loop_state, **kw):
    from learning import review

    args = dict(
        answer=None,
        rating=None,
        session_id="sess-1",
        loop_state=loop_state,
        now=NOW,
        request_id="req-1",
        retention=params.FSRS_RETENTION_DEFAULT,
        check_item=check_item,
        deps=_deps(),
    )
    args.update(kw)
    return asyncio.run(review.grade_review(USER, item, **args))


def _serve_check(store, item_id="ci-q", node_id="n1", qh="q", now=NOW):
    from learning import review

    item = _item("check", 0.4, id=item_id, node_id=node_id, question_hash=qh, format="free")
    review.serve(
        item,
        check_item=_check_item(node_id, qh),
        loop_state={"sr": {}},
        session_id="sess-1",
        now=now,
    )
    return item


def _checked(monkeypatch, *, correct=True, **grade_kw):
    from learning import review

    grade, calls = _grade(correct=correct, **grade_kw)
    monkeypatch.setattr(review, "grade_answer", grade)
    applied = []
    monkeypatch.setattr(
        review, "apply_graph_update", lambda uid, gu, **kw: applied.append(gu) or []
    )
    factory, _ = _tables({"learner_state": []})
    monkeypatch.setattr(review, "table", factory)
    monkeypatch.setattr(review, "log_event", lambda *a, **k: None)
    return calls, applied


REVIEW = "/api/learn/loop/review"


@pytest.fixture
def client(monkeypatch):
    from fastapi.testclient import TestClient

    from main import app

    # PKG-06b's two reads are pinned: the rate limit never trips and the tutor is
    # below the hard level. test_rate_limit_applies_to_check_answers_only and the
    # summary test cover the two seams themselves.
    monkeypatch.setattr("services.ai_budget.enforce_rate_limit_for", lambda user_id: None)
    setattr_loop(monkeypatch, "_pause_novice", lambda user_id: False)
    setattr_loop(monkeypatch, "_grading_cap", lambda user_id: None)  # #866 K16: grading open
    setattr_loop(monkeypatch, "user_offering_ids_for_course", lambda uid, cid: ["off-1"] if cid == COURSE else [])
    return TestClient(app)


@contextmanager
def _loop():
    with patch_loop("require_self", return_value=None):
        yield


def _sid(course=COURSE):
    from learning import review

    return review.review_session_id(USER, course, datetime.now(timezone.utc))


def _stored_row(store, sid: str, user_id: str = USER) -> dict:
    """Today's `sessions` row as `_read_session` reads it: the in-memory CAS
    store's CURRENT document (what every `_persist_loop_state` write landed in)."""
    return {"id": sid, "user_id": user_id, "loop_state": store.state.to_json()}


def _session(monkeypatch, loop_state=None):
    """The routes read today's review session through the REAL loader
    (load_or_create_review_session → _session_view) over the CAS store's
    document, read at request time: the view a route sees is exactly what the
    store holds — "open" included. (Before spec §13 A115 this helper handed the
    route a hand-built view while `_opened` wrote "open" into the store only,
    which is how the view dropping "open" went unnoticed.) `loop_state`, when
    given, seeds the stored document."""
    from learning import review

    store = review.update_loop_state  # the autouse `store` fixture's CAS stand-in
    assert isinstance(store, _Store), "_session needs the autouse store fixture"
    if loop_state is not None:
        store.state.extra = copy.deepcopy(loop_state)
    # the student is enrolled in COURSE (the routes 404 any other course)
    setattr_loop(monkeypatch, "user_offering_ids_for_course", lambda uid, cid: ["off-1"] if cid == COURSE else [])
    monkeypatch.setattr(
        review, "_read_session", lambda sid, user_id: [_stored_row(store, sid, user_id)]
    )


def _opened(store, key, item_id):
    store.state.extra.setdefault("open", {})[key] = {"item_id": item_id, "served_at": 0.0}


def _check_answer_seams(monkeypatch, item, *, node_id="n-due", deps="DEPS"):
    from learning import review

    setattr_loop(monkeypatch, "get_check_item", lambda item_id: item)
    setattr_loop(monkeypatch, "_node_for_item", lambda user_id, it: node_id)
    setattr_loop(monkeypatch, "_review_deps", lambda *a, **k: deps() if callable(deps) else deps)
    factory, handles = _tables({"learner_state": []})
    monkeypatch.setattr(review, "table", factory)
    return handles


def _committing_journal(monkeypatch, *, ack_lost_first: bool = False):
    """apply_graph_update as the evidence transaction behaves for one
    operation id: the first input under an id commits; the SAME input again
    replays; ANOTHER input under it is refused (EvidenceTransactionConflict).
    `ack_lost_first`: the first commit lands but its acknowledgment is lost
    (PlanningPersistenceUnavailable). Returns the journal {op: evidence}."""
    from learning import review

    journal: dict[str, dict] = {}
    armed = {"lost": ack_lost_first}

    def apply(user_id, update, **kw):
        (ev,) = update["evidence"]
        op = ev.get("operation_id")
        assert op, "review evidence carries its serving's operation id"
        if op in journal:
            if journal[op] != ev:
                raise EvidenceTransactionConflict("Evidence operation input changed")
            return []
        journal[op] = dict(ev)
        if armed["lost"]:
            armed["lost"] = False
            raise PlanningPersistenceUnavailable("Evidence commit acknowledgment unavailable")
        return []

    def committed(user_id, op):
        ev = journal.get(op)
        if ev is None:
            return None
        return [{"node_id": ev["node_id"], "question_hash": ev["question_hash"], "channel": ev["channel"],
                 "correct": ev["correct"], "idk": False, "max_rung": ev["max_rung"]}]

    monkeypatch.setattr(review, "apply_graph_update", apply)
    monkeypatch.setattr(review, "committed_outcome", committed)
    return journal
