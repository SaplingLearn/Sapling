"""The quiz route-flow harness: /generate, /attempts/{id}/answer and /submit
run end to end on the E2E function-mode quiz handler against in-memory tables
(`_flow`), and the context patches that make a generation request a pure
function of its inputs (`_context_patches`). Shared by the quiz learning
route tests (tests/test_quiz_learning_routes.py)."""

from __future__ import annotations

import hashlib
import json
import re
from contextlib import ExitStack
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from main import app
from tests.split_patches import patch_quiz
from tests.db_fakes import with_async_twins

client = TestClient(app)

# ── the generation request ──────────────────────────────────────────────────

#: The fixed course material every captured request is grounded on.
_MATERIAL_BLOCK = "COURSE CATALOG (official BU course data):\n\nCS 111: recursion and loops."

def _sha(value) -> str:
    raw = value if isinstance(value, str) else json.dumps(value, sort_keys=True, default=str)
    return hashlib.sha256(raw.encode()).hexdigest()


def _context_patches(stack: ExitStack, *, material: bool, recent: bool, exam_days):
    """Fix every context read `_quiz_via_agent` gathers, so the request is a
    pure function of the variant."""
    from services.quiz.grounding import CourseMaterial, CourseRow
    from services.quiz_v2.shared.repetition import RecentQuestion
    from services.quiz.signals import QuizSignals

    course = CourseRow(code="CS111", name="Intro to CS")
    mat = (
        CourseMaterial(block=_MATERIAL_BLOCK, chunk_ids=("chunk-1",), k_chunks=1, has_catalog=True)
        if material
        else CourseMaterial()
    )
    stack.enter_context(patch_quiz("_course_row", return_value=course))
    stack.enter_context(patch_quiz("course_offering_ids", return_value=["off-1"]))
    stack.enter_context(patch_quiz("_course_material", return_value=mat))
    stack.enter_context(
        patch_quiz(
            "recent_question_identities",
            return_value=[RecentQuestion("h1", "What is a base case?")] if recent else [],
        )
    )
    stack.enter_context(patch_quiz("days_until_next_exam", return_value=exam_days))
    stack.enter_context(
        patch_quiz(
            "gather_signals",
            return_value=QuizSignals(times_studied=3, velocity_per_day=0.02),
        )
    )
    stack.enter_context(patch_quiz("_log_rag_uncovered"))


_TS = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[+-]\d{2}:\d{2}|Z)?")
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


def _normal(value):
    """Timestamps and uuids out (the claim stamp, now() and the attempt id
    differ run to run)."""
    if isinstance(value, dict):
        return {k: _normal(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_normal(v) for v in value]
    if isinstance(value, str):
        return _UUID.sub("<uuid>", _TS.sub("<ts>", value))
    return value


class _Tables:
    """Every table the quiz route opens, in memory, recording each write."""

    def __init__(self, written: list):
        self.written = written
        self.attempt: dict | None = None
        self.responses: list[dict] = []
        self.claims: set[str] = set()

    def __call__(self, name):
        mock = MagicMock()
        written = self.written

        if name == "graph_nodes":
            mock.select.return_value = [
                {
                    "id": "node1",
                    "user_id": "user_andres",
                    "course_id": "course1",
                    "concept_name": "Recursion",
                    "mastery_score": 0.35,
                    "times_studied": 2,
                }
            ]
        elif name == "quiz_attempts":

            def insert(row, **_):
                written.append(("insert", name, row))
                self.attempt = {**row, "completed_at": None, "abandoned_at": None, "created_at": "2026-11-08T10:00:00+00:00"}
                return [row]

            def update(values, filters=None, **_):
                written.append(("update", name, values, filters))
                if self.attempt is not None:
                    self.attempt.update(values)
                return [{"id": "quiz-fixed", **values}]

            mock.insert.side_effect = insert
            mock.update.side_effect = update
            mock.select.side_effect = lambda *a, **k: [dict(self.attempt)] if self.attempt else []
        elif name == "quiz_responses":

            def insert(row, **_):
                written.append(("insert", name, row))
                self.responses.append(dict(row))
                return [row]

            def select(cols="*", filters=None, **_):
                index = (filters or {}).get("question_index")
                rows = self.responses
                if index:
                    rows = [r for r in rows if f"eq.{r['question_index']}" == index]
                return [dict(r) for r in rows]

            mock.insert.side_effect = insert
            mock.select.side_effect = select
        elif name == "quiz_evidence_claims":

            def claim(rows, on_conflict=None):
                fresh = [r for r in rows if r["question_hash"] not in self.claims]
                self.claims |= {r["question_hash"] for r in fresh}
                written.append(("claim", name, sorted(r["question_hash"] for r in fresh)))
                return fresh

            mock.insert_ignore_duplicates.side_effect = claim
            mock.update.return_value = []
        else:
            mock.select.return_value = []
            mock.insert.return_value = []
            mock.update.return_value = []
        return mock


def _flow(monkeypatch, *, question_format: str, difficulty: str = "adaptive", state_confidence: bool = True, submit_extra: dict | None = None) -> dict:
    """/generate → /answer (each question, the first answered "Sure" unless
    `state_confidence` is False) → /submit on the E2E quiz handler, every write
    and response recorded."""
    from agents._providers import clear_function_handlers, model_for, register_function_handler
    from agents.function_handlers_e2e import _quiz_check_handler, _quiz_handler
    from agents.quiz import quiz_agent
    from agents.quiz_planned import quiz_planned_agent

    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    written: list = []
    tables = _Tables(written)
    evidence_calls: list = []

    # #849: the route hands the class-aggregate refresh to `defer`; the fake
    # writes nothing there, so no digest below moves.
    def apply(user_id, update, course_id=None, *, defer=None):
        evidence_calls.append({"user_id": user_id, "update": update, "course_id": course_id})
        return [
            {"node_id": e["node_id"], "before": 0.35, "after": 0.4 + 0.01 * i}
            for i, e in enumerate(update.get("evidence") or [])
        ]

    clear_function_handlers()
    register_function_handler("quiz", _quiz_handler)
    register_function_handler("quiz_check", _quiz_check_handler)
    try:
        with ExitStack() as stack:
            _context_patches(stack, material=True, recent=False, exam_days=None)
            stack.enter_context(quiz_agent.override(model=model_for("quiz")))
            stack.enter_context(quiz_planned_agent.override(model=model_for("quiz")))
            stack.enter_context(patch_quiz("table", side_effect=with_async_twins(tables)))
            # finding M13: every seal and open now names its cell (bind=); the
            # stand-in ignores it, so the flow digests are unchanged by it
            stack.enter_context(patch_quiz("encrypt_json", side_effect=lambda v, **_: {"enc": v}))
            stack.enter_context(
                patch_quiz(
                    "decrypt_json_column",
                    side_effect=lambda v, **_: v.get("enc") if isinstance(v, dict) and "enc" in v else v,
                )
            )
            # main (#117): the route claims through the async limiter twin
            stack.enter_context(patch_quiz("aclaim_rate_limit", new=AsyncMock(return_value=(None, 1.0))))
            stack.enter_context(patch_quiz("_daily_spend_exceeded", return_value=False))
            stack.enter_context(patch_quiz("apply_graph_update", side_effect=apply))
            stack.enter_context(patch_quiz("max_help_many", return_value={}))
            stack.enter_context(patch_quiz("get_quiz_context", return_value={}))
            stack.enter_context(patch_quiz("save_quiz_context"))
            stack.enter_context(
                patch(
                    "services.quiz.submission.quiz_context_agent.run",
                    new=AsyncMock(return_value=SimpleNamespace(output=SimpleNamespace(model_dump=lambda: {}))),
                )
            )
            stack.enter_context(patch_quiz("get_display_name", return_value="Andres"))
            stack.enter_context(patch_quiz("award_xp_safe", return_value=None))
            stack.enter_context(patch_quiz("me_snapshot", return_value={"total_xp": 10}))
            events = stack.enter_context(patch("services.events_service.log_event"))

            generated = client.post(
                "/api/quiz/generate",
                json={
                    "user_id": "user_andres",
                    "concept_node_id": "node1",
                    "num_questions": 3,
                    "difficulty": difficulty,
                    "question_format": question_format,
                    "use_shared_context": False,
                },
            )
            assert generated.status_code == 200, generated.text
            quiz_id = generated.json()["quiz_id"]
            answers = []
            stored = tables.attempt["questions_json"]["enc"]
            for i, question in enumerate(stored):
                body = {"question_index": i, "question_id": question["id"], "time_ms": 1000}
                if i == 0 and state_confidence:
                    body["confidence"] = "sure"
                if question.get("type") in ("short_answer", "numeric", "symbolic"):
                    body["answer_text"] = question["correct_answer"] if i % 2 == 0 else "wrong"
                else:
                    body["selected_index"] = 1 if i % 2 == 0 else 0
                answers.append(client.post(f"/api/quiz/attempts/{quiz_id}/answer", json=body))
            submitted = client.post("/api/quiz/submit", json={"quiz_id": quiz_id, "answers": [], **(submit_extra or {})})
            assert submitted.status_code == 200, submitted.text
    finally:
        clear_function_handlers()
    return _normal(
        {
            "generate": generated.json(),
            "answers": [a.json() for a in answers],
            "submit": submitted.json(),
            "written": written,
            "evidence": evidence_calls,
            "events": [
                [c.args[0], c.kwargs.get("category"), c.kwargs.get("payload")]
                for c in events.call_args_list
                if c.args
            ],
        }
    )


#: Captured at 50e9ded8: sha256 of json.dumps(_flow(...)) per part (sort_keys).


@pytest.fixture
def unplanned_generation(monkeypatch):
    """The quiz's generation tests that predate the learning system (A143-A147)
    mock only the plain quiz agent. Since 2026-11-30 every /generate plans its
    questions (A144, the planned agent) and gates them (A145, the quiz_check
    slot); this pins the plan read to "no plan" and the gate hook to none, so
    those tests keep exercising generation, grounding and storage on the plain
    agent. tests/test_quiz_learning_routes.py covers the planned, gated path."""
    from services import quiz_learning
    from services.quiz import generation

    monkeypatch.setattr(quiz_learning, "generation_plan", lambda *a, **k: None)
    monkeypatch.setattr(generation, "_item_gate", lambda *a, **k: None)
