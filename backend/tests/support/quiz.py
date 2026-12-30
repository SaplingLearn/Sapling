"""Shared by the quiz generate and submit tests (#927)."""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

from fastapi.testclient import TestClient

from main import app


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
]


def _recent() -> str:
    """A created_at inside the abandon TTL — relative, so the suite doesn't
    rot as wall-clock time passes the fixture date."""
    return (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()


def _attempt_row(**overrides) -> dict:
    row = {
        "id": "quiz1",
        "user_id": "user_andres",
        "concept_node_id": "node1",
        "difficulty": "medium",
        "questions_json": QUESTIONS,
        "score": None,
        "total": None,
        "completed_at": None,
        "abandoned_at": None,
        "mastery_before": None,
        "mastery_after": None,
        "created_at": _recent(),
    }
    row.update(overrides)
    return row


client = TestClient(app)


def _generate_factory():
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
            mock.insert.return_value = [{"id": "quiz-generated"}]
        else:
            mock.select.return_value = []
            mock.insert.return_value = []
        return mock

    return factory


LOOP_QUESTIONS = [
    {
        "id": 1,
        "question": "What does a for-loop do?",
        "options": [
            {"label": "A", "text": "iterates", "correct": True},
            {"label": "B", "text": "allocates", "correct": False},
        ],
        "explanation": "A.",
        "question_hash": "deadbeefdeadbeef",
    },
    {
        "id": 2,
        "question": "What is a function?",
        "options": [
            {"label": "C", "text": "a repeating loop", "correct": False},
            {"label": "D", "text": "a reusable block", "correct": True},
        ],
        "explanation": "D.",
    },
]


def _loop_table(questions=LOOP_QUESTIONS, tables: list | None = None):
    def factory(name):
        if tables is not None:
            tables.append(name)
        mock = MagicMock()
        if name == "quiz_attempts":
            mock.select.return_value = [{
                "id": "quiz1",
                "user_id": "user_andres",
                "concept_node_id": "node1",
                "difficulty": "medium",
                "questions_json": questions,
            }]
        elif name == "graph_nodes":
            mock.select.return_value = [{
                "mastery_score": 0.5,
                "concept_name": "Loops",
                "course_id": "course1",
            }]
        elif name == "quiz_evidence_claims":
            # spec §13 A100: every hash is fresh — the insert claims it
            mock.insert_ignore_duplicates.side_effect = lambda rows, on_conflict=None: list(rows)
            mock.update.return_value = []
            return mock
        else:
            mock.select.return_value = []
        mock.update.return_value = [{"id": "updated"}]
        return mock
    return factory


def _noop_ctx_agent():
    return AsyncMock(
        return_value=SimpleNamespace(output=SimpleNamespace(model_dump=lambda: {}))
    )


SAMPLE_QUESTIONS = [
    {
        "id": 1,
        "text": "What does a for-loop do?",
        "options": [
            {"label": "A", "correct": True},
            {"label": "B", "correct": False},
        ],
        "explanation": "A is correct.",
    },
]


def _submit_factory():
    def factory(name):
        mock = MagicMock()
        if name == "quiz_attempts":
            mock.select.return_value = [{
                "id": "quiz1",
                "user_id": "user_andres",
                "concept_node_id": "node1",
                "difficulty": "medium",
                "questions_json": SAMPLE_QUESTIONS,
            }]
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

    return factory
