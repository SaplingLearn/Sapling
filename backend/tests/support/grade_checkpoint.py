"""Shared by the grade checkpoint tests (#927)."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from learning.evidence import Evidence


NOW = datetime(2026, 10, 19, 15, 30, tzinfo=timezone.utc)
PRIVATE = "synthetic-private-learner-text"


def payload(kind="check", *, course_id="course"):
    operation = str(uuid4())
    evidence = Evidence(node_id="node", channel="free_response", correct=False,
        operation_id=operation, session_id="session", question_hash="question-hash", check_item_id="item",
        observed_at=NOW, planning_provenance={"check_item_id": "item", "difficulty": 2,
            "synthetic_idk": False, "previously_seen": False}).model_dump(mode="json")
    continuation = ({"graded": {"graded_at": NOW.timestamp(), "last_correct": False,
        "last_verdict": "not_yet", "max_rung": 0, "assisted": False, "node_id": "node",
        "channel": "free_response", "confidence": None, "grader_backend": None,
        "fsrs_rating": 1, "p_before": .5, "feedback_given": False},
        "correct": False, "genuine": True, "diagnosis": None,
        "rendered": "Review the base case.", "answer": {"question_hash": "question-hash",
            "answer_text": PRIVATE, "selected_option": None, "reason": None, "idk": False},
        "verdict": "not_yet", "refused": False} if kind == "check" else {
        "observation": {"node_id": "node", "question_hash": "question-hash", "difficulty": 2,
                        "channel": "free_response", "correct": False, "idk": False, "independent": True,
                        "max_rung": 0, "same_session_recheck": False, "synthetic_idk": False},
        "correct": False, "check_item_id": "item"})
    return {"kind": kind, "operation_id": operation, "user_id": "owner", "session_id": "session",
            "course_id": course_id, "question_hash": "question-hash", "goal_version": 2,
            "evidence": [evidence], "continuation": continuation}


def bindings(value):
    return {key: value[key] for key in ("kind", "operation_id", "user_id", "session_id", "course_id", "question_hash")}
