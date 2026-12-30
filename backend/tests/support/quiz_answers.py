"""Shared by the written-answer and confidence quiz tests (#927)."""

from unittest.mock import MagicMock

from fastapi.testclient import TestClient

from agents.quiz import Quiz, QuizQuestion
from main import app
from tests.db_fakes import pg_unique_violation


client = TestClient(app)

QUESTIONS = [
    {
        "id": 1,
        "question": "Q1?",
        "options": [
            {"label": "A", "text": "a1", "correct": False},
            {"label": "B", "text": "b1", "correct": True},
        ],
        "explanation": "B is right.",
        "concept_tested": "Loops",
        "difficulty": "medium",
    },
    {
        "id": 2,
        "question": "Q2?",
        "options": [
            {"label": "A", "text": "a2", "correct": True},
            {"label": "B", "text": "b2", "correct": False},
        ],
        "explanation": "A is right.",
        "concept_tested": "Loops",
        "difficulty": "medium",
    },
]


class _ResponsesTable:
    """In-memory quiz_responses double enforcing the UNIQUE."""

    def __init__(self):
        self.rows: list[dict] = []

    def select(self, columns="*", filters=None, order=None, **_):
        filters = filters or {}
        out = self.rows
        for key, expr in filters.items():
            val = expr.split(".", 1)[1] if isinstance(expr, str) else expr
            out = [r for r in out if str(r.get(key)) == str(val)]
        if order and "question_index" in order:
            out = sorted(out, key=lambda r: r["question_index"])
        return list(out)

    def insert(self, payload):
        for r in self.rows:
            if (
                r["attempt_id"] == payload["attempt_id"]
                and r["question_index"] == payload["question_index"]
            ):
                raise pg_unique_violation("quiz_responses_attempt_question_key")
        self.rows.append(dict(payload))
        return [dict(payload)]


def _tables(*, completed_at=None, responses: "_ResponsesTable | None" = None):
    responses = responses or _ResponsesTable()

    def factory(name):
        if name == "quiz_responses":
            return responses
        mock = MagicMock()
        if name == "quiz_attempts":
            mock.select.return_value = [{
                "id": "quiz1",
                "user_id": "user_andres",
                "concept_node_id": "node1",
                "difficulty": "medium",
                "questions_json": QUESTIONS,
                "completed_at": completed_at,
            }]
            mock.update.return_value = [{"id": "quiz1"}]
        elif name == "graph_nodes":
            mock.select.return_value = [{
                "mastery_score": 0.5,
                "concept_name": "Loops",
                "course_id": "course1",
            }]
        else:
            mock.select.return_value = []
            mock.update.return_value = [{"id": "updated"}]
        return mock

    return factory, responses


def _generate_factory():
    captured = {}

    def factory(name):
        mock = MagicMock()
        if name == "graph_nodes":
            mock.select.return_value = [{
                "id": "node1",
                "course_id": "course1",
                "concept_name": "Loops",
                "mastery_score": 0.5,
            }]
        elif name == "quiz_attempts":
            def _capture(payload):
                captured["payload"] = payload
                return [{"id": payload["id"]}]
            mock.insert.side_effect = _capture
        else:
            mock.select.return_value = []
        return mock

    return factory, captured


def _fake_quiz():
    return Quiz(questions=[
        QuizQuestion(
            question="Q?", type="multiple_choice", difficulty="easy",
            options=["w", "x", "y", "z"], correct_answer="x",
            explanation="ok", concept="Loops",
        ),
    ])


def _post_generate(extra):
    """`extra` is spread last, so a test can either omit `include_answer_key`
    entirely or pin it — the distinction the route now reads off
    `model_fields_set`."""
    return client.post("/api/quiz/generate", json={
        "user_id": "user_andres",
        "concept_node_id": "node1",
        "num_questions": 1,
        "difficulty": "easy",
        "use_shared_context": False,
        **extra,
    })
