"""Shared by the "ask the tutor" session tests (#927)."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

from tests import loop_support as _routes
from tests.loop_support import client
from tests.split_patches import patch_loop


QH = "quiz-qh-1"
QUESTIONS = [
    {"id": 1, "question": "Q1?", "options": [{"label": "A", "text": "a"}], "question_hash": QH},
    {"id": 2, "question": "Q2?", "options": [{"label": "A", "text": "b"}], "question_hash": "quiz-qh-2"},
]
ASK = {"origin": "quiz_ask", "quiz_attempt_id": "att-1", "quiz_question_index": 0}


def _tables(*, owner="u1", node_course="c-node", questions=QUESTIONS, nodes=True):
    def factory(name):
        m = MagicMock()
        if name == "quiz_attempts":
            m.select.return_value = [
                {"user_id": owner, "concept_node_id": "node-1", "questions_json": questions}
            ]
        elif name == "graph_nodes":
            m.select.return_value = [{"id": "node-1", "course_id": node_course}] if nodes else []
        else:
            m.select.return_value = []
        return m

    return factory


def _opener(path: str, *, agent=None, stream=None, record=None):
    topic_p, offering_p, graph_p = _routes._opener_patches()
    patches = [
        topic_p,
        offering_p,
        graph_p,
        patch("services.quiz_ask.table", side_effect=_tables()),
        patch("services.quiz_ask.record_help", **({"side_effect": record} if record else {})),
    ]
    if agent is not None:
        patches += [
            patch_loop("loop_tutor_agent", agent),
            patch_loop("record_agent_usage", side_effect=lambda r, **k: r),
        ]
    if stream is not None:
        patches.append(patch_loop("stream_structured_turn", stream))
    from contextlib import ExitStack

    with ExitStack() as stack:
        mocks = [stack.enter_context(p) for p in patches]
        r = client.post(path, json={"user_id": "u1", "topic": "Recursion", **ASK})
        return r, mocks[4]
