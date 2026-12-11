"""The mistake log (learning-loop spec §13 A154; closes the quiz's gap G5 for
the Tutor): the multiple-choice questions a student got wrong in their
finished quizzes on a course, newest first, each with the answer they gave,
the right one and the quiz's own explanation.

Only FINISHED attempts are read: an attempt in progress keeps its key
(services/quiz/history.py ships no key until it is closed). Written answers
are left out: their key is a rubric, not a line to show. Loop check items are
never listed: their keys stay course assets the loop poses again.

Read-only. Every line is screened by the integrity guard before it is served,
so a quiz question that happens to state
the key of one of the student's open loop checks is dropped, as a flashcard
stating one is.
"""
from __future__ import annotations

from db.connection import table
from services.encryption import bind, decrypt_json_column
from services.integrity_guard import Guard
from services.tutor_artifacts import kinds
from services.tutor_artifacts.errors import TutorArtifactError

#: Finished attempts read per request, and lines served.
ATTEMPTS_READ = 12
MISTAKES_MAX = 20


def _course_nodes(user_id: str, course_id: str) -> dict[str, str]:
    rows = table("graph_nodes").select("id,concept_name",
                                       filters={"user_id": f"eq.{user_id}", "course_id": f"eq.{course_id}"},
                                       limit=500) or []
    return {r["id"]: r.get("concept_name") or "" for r in rows}


def _option_text(option: dict) -> str:
    label, text = str(option.get("label") or "").strip(), str(option.get("text") or "").strip()
    return f"{label}. {text}" if label and text else text or label


def _line(attempt: dict, question: dict, selected: int | None, concept: str, index: int) -> dict | None:
    """One wrong multiple-choice answer as a log line; None for any other shape."""
    options = question.get("options")
    if question.get("type") not in (None, "", "multiple_choice", "mc") or not isinstance(options, list):
        return None
    if not all(isinstance(o, dict) for o in options) or selected is None or not 0 <= selected < len(options):
        return None
    right = next((o for o in options if o.get("correct") is True), None)
    if right is None or options[selected] is right:
        return None
    return {
        "id": f"{attempt['id']}:{index}",
        "concept": concept,
        "when": attempt.get("completed_at"),
        "question": str(question.get("question") or "").strip(),
        "yours": _option_text(options[selected]),
        "right": _option_text(right),
        "why": str(question.get("explanation") or "").strip() or None,
        # where the miss was made (the log's "· from Quiz"); quizzes are its only source today
        "source": "quiz",
    }


def mistake_log(user_id: str, course_id: str, guard: Guard) -> list[dict]:
    nodes = _course_nodes(user_id, course_id)
    if not nodes:
        return []
    attempts = table("quiz_attempts").select(
        "id,concept_node_id,questions_json,completed_at",
        filters={"user_id": f"eq.{user_id}", "concept_node_id": f"in.({','.join(nodes)})",
                 "completed_at": "not.is.null"},
        order="completed_at.desc", limit=ATTEMPTS_READ,
    ) or []
    if not attempts:
        return []
    wrong = table("quiz_responses").select(
        "attempt_id,question_index,selected_index",
        filters={"attempt_id": f"in.({','.join(a['id'] for a in attempts)})", "is_correct": "eq.false"},
    ) or []
    misses: dict[str, list[tuple[int, int | None]]] = {}
    for r in wrong:
        misses.setdefault(r["attempt_id"], []).append((int(r["question_index"]), r.get("selected_index")))
    lines: list[dict] = []
    for attempt in attempts:
        if attempt["id"] not in misses:
            continue
        questions = decrypt_json_column(attempt.get("questions_json"),
                                        bind=bind("quiz_attempts", "questions_json", attempt["id"])) or []
        for index, selected in sorted(misses[attempt["id"]]):
            if 0 <= index < len(questions) and isinstance(questions[index], dict):
                line = _line(attempt, questions[index], selected, nodes.get(attempt.get("concept_node_id"), ""), index)
                if line and line["question"]:
                    lines.append(line)
    lines = lines[:MISTAKES_MAX]
    keep = guard.screen_each([f"{m['question']}\n{m['right']}\n{m['why'] or ''}" for m in lines])
    return [m for m, ok in zip(lines, keep, strict=True) if ok]


def visible_mistake_log(user_id: str, course_id: str) -> list[dict]:
    """The log as the Tutor's pane reads it: it is the student's quiz misses,
    so it follows Quiz's flag (`kinds.KINDS["mistakes"].hidden_by`) and 404s
    while Quiz is hidden, before anything is read."""
    if kinds.hidden("mistakes", user_id):
        raise TutorArtifactError(404, "Not found")
    from services.tutor_artifacts.generation import open_guard  # generation reads this module

    return mistake_log(user_id, course_id, open_guard(user_id, []))
