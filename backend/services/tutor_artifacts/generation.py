"""Make one lesson artifact (learning-loop spec §13 A154): a worked example, a
step-through, a diagram or a cheat sheet, written by the `tutor_artifact`
agent and stored in `tutor_artifacts`. It is written from the course's own
passages when they cover the topic, and from general knowledge when they do
not (`_passages`, `grounding.covers`; issue #1032): the content's `source`
says which, and the chat tells the student.

The order is the flashcard generator's (services/flashcards/generation.py):
the integrity guard on what the student typed first (text quoting an open
loop check never reaches the model), then the course and the shelf, then the
grounding reads, the run, the guard on what came back (an artifact stating an
open check's key is withheld and not stored), and the write.

Spec §13 A156 (owner decision 2026-12-03): an artifact made while one of the
student's checks on the course is open is made all the same, and counts as
help on that check at the hint-ladder step it stands for (`OPEN_CHECK_RUNG`).
The help row is written after the artifact passed the guard and before it is
stored, so nothing is served that was not recorded; when the open checks
cannot be read or the row cannot be written, nothing is made (503).
"""
from __future__ import annotations

import logging

from agents._run import run_agent_sync
from agents.tutor_artifact import KIND_SPECS, ArtifactDeps, tutor_artifact_agent
from agents.usage import record_agent_usage
from learning.help_ledger import record_help
from learning.params import RUNG_NO_CREDIT_MIN
from models.tutor_artifact import KINDS, parse_artifact
from services import grounding, integrity_guard
from services.academics import (
    COURSE_NOT_ENROLLED_DETAIL,
    enrolled_offering_for_course,
    user_offering_ids_for_course,
)
from services.llm_budget import reraise_budget_refusal
from services.prompt_safety import wrap_untrusted
from services.request_context import current_request_id
from services.tutor_artifacts import store
from services.tutor_artifacts.errors import TutorArtifactError
from services.tutor_artifacts.mistakes import mistake_log
from services.tutor_sessions import session_owned_by

logger = logging.getLogger(__name__)

SURFACE = "tutor_artifacts"
TOPIC_MAX = 300
#: What the writer reads of the student's message that asked for the artifact.
REQUEST_MAX = 1500
#: The quiz mistakes a cheat sheet's traps draw on. The passages the writer
#: reads are the `tutor_artifact` grounding profile's (k=6).
SHEET_MISTAKES = 6
FAILED_DETAIL = "Couldn't make that just now. Try again."
#: Spec §13 A156: the hint-ladder step (learning/ladder.py::RUNG_INTENT) each
#: kind stands for when it is made while a check is open. A worked example and
#: a step-through are the ladder's worked example (H4: no unassisted credit);
#: a diagram and a cheat sheet restate the course without solving anything,
#: the ladder's concept pointer (H2: assisted).
#: H2 is `learning.ladder.Rung.H2`, written as its value because the ladder
#: is PKG-06 and stays unimported outside the loop (test_learning_zpd_policy);
#: tests/test_tutor_artifacts.py pins the two together.
OPEN_CHECK_RUNG = {"example": RUNG_NO_CREDIT_MIN, "trace": RUNG_NO_CREDIT_MIN, "diagram": 2, "sheet": 2}


def open_guard(user_id: str, texts: list[str]) -> integrity_guard.Guard:
    """The A125 guard for this surface: one read of the student's posed items
    and the check of what they typed; a refusal is a 409 before anything runs."""
    guard = integrity_guard.open_guard(user_id, surface=SURFACE, texts=texts,
                                       request_id=current_request_id())
    if guard.refused:
        raise TutorArtifactError(409, integrity_guard.REFUSED_DETAIL)
    return guard


def _open_checks(user_id: str, course_id: str) -> list[tuple[str, str]]:
    """(session id, question hash) of the checks the student has open on the
    course, in any of their offerings of it."""
    from services.loop import open_checks  # at call time: the loop's package is not loaded at boot

    return open_checks(user_id, user_offering_ids_for_course(user_id, course_id))


def _charge_open_checks(user_id: str, course_id: str, kind: str) -> dict | None:
    """Spec §13 A156: a 'help' row at the kind's rung on every check the student
    has open on the course right now. Returns what was charged (None when no
    check is open). Fails closed: unreadable checks or a lost row make nothing."""
    rung = OPEN_CHECK_RUNG[kind]
    try:
        found = _open_checks(user_id, course_id)
        for session_id, question_hash in found:
            record_help(user_id, question_hash, rung, source=integrity_guard.SOURCE, session_id=session_id)
    except Exception as exc:
        logger.error("tutor_artifact: open-check help not recorded; nothing made", exc_info=True)
        raise TutorArtifactError(503, FAILED_DETAIL) from exc
    return {"rung": rung, "checks": len(found)} if found else None


def _passages(user_id: str, course_id: str, topic: str) -> tuple[list[str], bool]:
    """(the course passages for the topic, best first; whether the course was
    read and does not cover it). Through the grounding base (`tutor_artifact`
    profile: the course's index, the class pool plus the student's own rows,
    the student named as the reader).

    Passages that do not cover the topic (`grounding.covers`) are not
    returned: a writer given them writes about them. A failed retrieval
    degrades to none, too: the writer still knows the subject."""
    found = grounding.gather(user_id, course_id, grounding.profiles.tutor_artifact(topic))
    if found.diagnostics.passages_failed or found.diagnostics.resolution_failed:
        logger.warning("tutor_artifact: passage retrieval failed; writing without passages")
        return [], False
    if found.diagnostics.passages_skipped:
        return [], False
    if grounding.covers(topic, [(p.text, p.similarity) for p in found.passages]):
        return [p.text for p in found.passages], False
    logger.info("tutor_artifact: the course does not cover the topic; writing without passages "
                "(retrieved=%d, best=%.3f)", len(found.passages),
                max((p.similarity or 0.0 for p in found.passages), default=0.0))
    return [], True


def _prompt(kind: str, topic: str, passages: list[str], mistakes: list[dict], request: str = "") -> str:
    material = [f"The student asked for: {topic}"]
    if request:
        material.append(f"THEIR MESSAGE, WORD FOR WORD:\n{request}")
    if passages:
        material.append("COURSE PASSAGES:\n" + "\n\n---\n\n".join(passages))
    if mistakes:
        material.append("THE STUDENT'S RECENT QUIZ MISTAKES:\n" + "\n".join(
            f"- {m['question']} They answered {m['yours']}; the answer is {m['right']}." for m in mistakes))
    envelope = wrap_untrusted("\n\n".join(material), source="the student's request and course material")
    return f"TASK: make {KIND_SPECS[kind]}\n\nMATERIAL:\n{envelope}"


def _served_text(title: str, body: dict) -> str:
    """Everything the student would read, for the guard's scan."""
    out: list[str] = [title]

    def walk(value) -> None:
        if isinstance(value, str):
            out.append(value)
        elif isinstance(value, dict):
            for v in value.values():
                walk(v)
        elif isinstance(value, list):
            for v in value:
                walk(v)

    walk(body)
    return "\n".join(out)


def make_artifact(user_id: str, *, course_id: str, kind: str, topic: str,
                  session_id: str | None = None, request: str = "", asked: str = "") -> dict:
    """`topic` is what the artifact is stored under (the course concept's name,
    in a chat); `request`, when given, is the student's message that asked for
    it, which the writer reads for what exactly they want ("convert -37").
    `asked` is the topic before it was matched to a concept ("Quantum
    Computing", matched to "Computing"): the course is searched for it, and
    when the course does not cover it the artifact is made and stored on it.

    The answer's `also` is "general" when no course passage was used."""
    topic = (topic or "").strip()[:TOPIC_MAX]
    asked = (asked or "").strip()[:TOPIC_MAX] or topic
    request = (request or "").strip()[:REQUEST_MAX]
    if kind not in KINDS:
        raise TutorArtifactError(422, "Unknown artifact")
    if not topic:
        raise TutorArtifactError(422, "Say what the artifact is about")
    guard = open_guard(user_id, list(dict.fromkeys(t for t in (topic, asked, request) if t)))
    if not enrolled_offering_for_course(user_id, course_id):
        raise TutorArtifactError(404, COURSE_NOT_ENROLLED_DETAIL)
    store.assert_room(user_id, course_id)
    if session_id and not session_owned_by(session_id, user_id, allow_pending=False):
        session_id = None  # a session that is not theirs (or not saved yet) is dropped, never trusted
    passages, uncovered = _passages(user_id, course_id, asked)
    if uncovered:
        topic = asked
    mistakes = mistake_log(user_id, course_id, guard)[:SHEET_MISTAKES] if kind == "sheet" else []
    try:
        result = run_agent_sync(tutor_artifact_agent.run(_prompt(kind, topic, passages, mistakes, request),
                                                         deps=ArtifactDeps(kind=kind, topic=topic)))
    except Exception as exc:
        reraise_budget_refusal(exc)
        logger.warning("tutor_artifact: the writer failed (kind=%s)", kind, exc_info=True)
        raise TutorArtifactError(502, FAILED_DETAIL) from exc
    record_agent_usage(result, feature="tutor_artifact", task="tutor_artifact", user_id=user_id,
                       session_id=session_id, course_id=course_id)
    title, body = parse_artifact(kind, result.output, fallback_title=topic)
    if kind == "sheet" and not mistakes:
        body["traps_source"] = "general"  # "from your own answers" only when there were answers
    if not guard.screen(_served_text(title, body)):
        raise TutorArtifactError(409, integrity_guard.WITHHELD_DETAIL)
    # the app's word, never the writer's: whether course passages were used
    body["source"] = "course" if passages else "general"
    helped = _charge_open_checks(user_id, course_id, kind)
    made = store.create(user_id, course_id=course_id, session_id=session_id, kind=kind,
                        title=title, topic=topic, content=body)
    # `check_help` {rung, checks}: this make counted as help on an open check (A156)
    return {**made, "check_help": helped, "also": None if passages else "general"}
