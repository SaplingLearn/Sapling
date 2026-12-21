"""`_LoopOpener`: the session opener (A27, A121) and the quiz-ask state it
carries.
"""
from __future__ import annotations

import logging
import threading
import uuid
from services.loop.errors import HTTPException
from starlette.requests import Request
from learning.goals import encode_goal
from learning.turn_shape import (
    LOOP_GUIDE_ASK_OPENER,
    LOOP_PLAN_OPENER,
    LOOP_PROBE_OPENER,
    LOOP_QUIZ_ASK_OPENER,
)
from models import StartSessionBody
from services.tutor import _get_course_id_for_topic_sync as _get_course_id_for_topic
from services.tutor_sessions import stash_pending
from services import academics
from services.academics import require_course_enrollment, resolve_offering
from services.check_item_drafting import draft_missing_for_course
from services.graph_service import get_graph
from services.guide_ask import GUIDE_ASK_ORIGIN, guide_ask_node, guide_ask_state
from services.just_ask import JUST_ASK_ORIGIN, just_ask_state
from services.quiz_ask import QUIZ_ASK_ORIGIN, open_quiz_ask

from services.loop.constants import _LOOP_OPENER_TEMPLATE
from services.loop.flags import OPEN_QUESTION_KEY
from services.loop.state import _arm_for, _budget_data, _loop_phase, _now_s, _request_id
from services.loop.context import _materials_grounded, _note_retrieval_failure
from services.loop.planning import (
    _plan_states,
    _probe_course_has_items,
    _validate_goal,
    _with_goal_context,
)
from services.loop.probe import _quiz_hidden, practice_exam_greeting
from services.loop.turn import _LoopTurn

#: Every module of the package logs as the route always did (the ops-log
#: mirror and the tests key on this logger name).
logger = logging.getLogger("routes.learn_loop")


def quiz_ask_state(node_id: str) -> dict:
    """PKG-14 final fix round (spec §13 A99): the loop document a quiz-ask session
    starts with — `teach` on the quiz's concept node, as /plan/approve leaves a
    one-concept plan (cursor 0, counters 0), marked with its origin."""
    return {
        "phase": "teach",
        "origin": QUIZ_ASK_ORIGIN,
        "plan": {"approved": [node_id], "cursor": 0},
        "concept": node_id,
        "teach_turns": 0,
        "concept_checks": 0,
    }


def _probe_opener(course_id: str | None) -> str:
    """Spec §13 A121: the probe-phase opener — the check-in intro, or, for a
    course with no check items (its probe ends at once, `no_check_items`), the
    plan intro. One `limit=1` read; an unreadable bank gets the check-in intro."""
    try:
        has_items = _probe_course_has_items(course_id or "")
    except Exception:  # noqa: BLE001 - an unreadable bank serves the check-in intro rather than failing the opener
        logger.warning("opener: check-item bank unreadable; serving the check-in intro", exc_info=True)
        return LOOP_PROBE_OPENER
    return LOOP_PROBE_OPENER if has_items else LOOP_PLAN_OPENER


class _LoopOpener(_LoopTurn):
    """The session opener (spec Behaviour 15): a fresh session, `teach` with no
    item and the BKT_L0 band, the catalog context (the opener only), and the
    legacy lazy-session contract — `complete` stashes the pending session
    (`stash_pending`: process memory, or the table with
    `stateless_tutor_sessions` on, #117) and
    persists and counts nothing (no sessions row exists yet). Spec §13 A121:
    while the session is in the probe phase (every session but a quiz-ask one)
    the opener is a template — a neutral welcome and the check-in's intro, no
    model run, no teaching, no question — at every budget level. Tutor plans:
    a plan's practice exam session (`practice_exam`, its start says so) opens
    on the exam's own template instead, the exam standing in for the
    check-in — unless Quiz is hidden from the student, when no exam runs."""

    def __init__(
        self,
        *,
        body: StartSessionBody,
        request: Request,
        session_id: str | None = None,
        practice_exam: bool = False,
    ):
        self.start = body
        self.user_id, self.session_id = body.user_id, session_id or str(uuid.uuid4())
        self.mode = body.mode
        self.kind, self.persist_user_row = "opener", False
        self.refused = False
        self.request_id = _request_id(request)
        self.arm = _arm_for(body.user_id, request)  # PKG-14 (A20), as _LoopTurn
        # A99: a quiz-ask session names its quiz question; the help row is written
        # here, before any tutor text exists (a failed write is a 503)
        if body.goal is not None and body.origin in ("quiz_ask", GUIDE_ASK_ORIGIN, JUST_ASK_ORIGIN):
            raise HTTPException(status_code=422, detail="Choose a goal in a course learning session")
        # Tutor redesign: an ungraded chat
        self.just_ask = body.origin == JUST_ASK_ORIGIN
        self.quiz_ask = open_quiz_ask(body, session_id=self.session_id)
        # A106 (review m2): a quiz-ask session runs on the quiz node's course only
        # (resolve_quiz_ask 422s when it has none) — never the client's course_id
        self.course_id = (
            self.quiz_ask.course_id
            if self.quiz_ask is not None
            else body.course_id or _get_course_id_for_topic(body.topic, body.user_id)
        )
        # #115: a course the session names — the client's, or a quiz-ask's node
        # course (main's legacy opener names that one on the body too) — passes
        # the enrollment gate first (404 unless the student is enrolled), and
        # the session keys on the offering the gate returns. A topic-derived
        # course lands on the offering the student is enrolled in when there is
        # one (after a term rollover that is last term's, where their documents
        # and class stats for the course live; resolving the current term
        # instead minted an offering nobody is enrolled in and filed the
        # session there), and only a course they hold no enrollment in keeps
        # the current-term resolution.
        if self.course_id and (self.quiz_ask is not None or body.course_id):
            self.offering_id = require_course_enrollment(self.user_id, self.course_id)
        elif self.course_id:
            # Through the module, as `require_course_enrollment` reads it: one
            # patch of `academics.enrolled_offering_for_course` covers both.
            self.offering_id = (
                academics.enrolled_offering_for_course(self.user_id, self.course_id)
                or resolve_offering(self.course_id, create=True)
            )
        else:
            self.offering_id = ""
        if body.goal is not None:
            _validate_goal(body.goal, _plan_states(self.user_id, self.course_id or ""))
        if self.course_id:
            # Draft on enable (PR #866 C3): the student's uploads here that the
            # loop never drafted (made while it was behind its flag) are scheduled
            # now, claimed `pending` first, so the probe says "preparing" (A128)
            # rather than "no check items". Throttled, off this thread, never
            # raises.
            draft_missing_for_course(self.user_id, self.course_id)
        # routes/learn.py::_start_session_agent (:540–543)'s cue, as server text;
        # the topic is the student's and rides the envelope (review round 3, C1(a))
        self.message = body.topic or ""
        self.trusted = False
        self.instruction = (
            "The student opened a session; the topic they typed is below. Begin the "
            "session with a warm greeting and your first question or explanation."
        )
        # A99: a quiz-ask session skips the probe and the plan — it teaches the
        # quiz's concept from the first turn (the materialised row keeps this doc)
        # #866 K01: a study guide's Ask teaches from its first turn too, on the
        # concept it names when the student has it in this course
        self.guide_ask = body.origin == GUIDE_ASK_ORIGIN
        if self.quiz_ask is not None:
            self.state = quiz_ask_state(self.quiz_ask.node_id)
        elif self.guide_ask:
            self.state = guide_ask_state(guide_ask_node(self.user_id, self.course_id, body.topic))
        elif self.just_ask:
            self.state = just_ask_state()
        else:
            self.state = {}
        if body.goal is not None:
            self.state["goal"] = encode_goal(body.goal, self.session_id)
            self.state["goal_version"] = 1
        self.exam_greeting = (
            practice_exam_greeting(self.user_id, body.goal.target_node_ids)
            if practice_exam and body.goal is not None and not _quiz_hidden(self.user_id)
            else None
        )
        self._derive(None)

    def history(self) -> list:
        return _with_goal_context([], self.state, self.user_id, self.session_id)

    def _probing(self) -> bool:
        """The new session opens in the probe phase (every session but a quiz-ask
        one, which teaches from its first turn, A99)."""
        return _loop_phase(self.state) == "probe"

    def _template_only(self) -> bool:
        # Spec §13 A121: the probe-phase opener is a template at every budget
        # level — the check-in is a pretest, so nothing may be taught before it.
        # A just-ask session's too: the student asks first (no model run, and
        # no greeting: its text is empty and nothing is saved for it).
        return self._probing() or self.just_ask

    def _deterministic_text(self, *, hard: bool) -> str | None:
        if self._probing():
            return self.exam_greeting or _probe_opener(self.course_id)
        if self.just_ask:
            return ""  # Tutor hierarchy: a chat starts on the student's message
        if not hard:
            return None
        # the opener is never paused: at the hard level it is a template (A27). A
        # quiz-ask session has no check-in, so its template never promises one
        if self.quiz_ask is not None:
            return LOOP_QUIZ_ASK_OPENER
        return LOOP_GUIDE_ASK_OPENER if self.guide_ask else _LOOP_OPENER_TEMPLATE

    def complete(self, reply: str, merged: dict, mastery: list) -> dict:
        self._now = _now_s()
        with self.__dict__.setdefault("_scan_lock", threading.Lock()):
            # A88 (M2): no session row — durable in learning_reveals now; A105: whole
            self._scan_served(reply, whole=True)
            self._record_served()
        if self.reveal_fallback is not None:
            raise RuntimeError("the opener's reveals could not be recorded")  # never served unrecorded
        self._emit_reveal()
        if self.tier != "none" and not self._probing() and self.quiz_ask is None and not self.guide_ask and not self.just_ask:
            # Spec §13 A121: a model opener ends with the tutor's own question,
            # as any served teach turn does, so the student's reply to it is
            # judged like any other. A template opener asks nothing and leaves
            # the key unset. So does a quiz-ask session's opener (A99, K39): its
            # one client, the quiz's Ask panel, never shows the greeting and
            # sends the student's own question about the quiz item first — that
            # message answers nothing the student saw. A study guide's Ask (K01)
            # is the same: its first message is the student's own question.
            self.state[OPEN_QUESTION_KEY] = True
        # A128: no session row yet — the lazy document carries the concept's
        # mark into the row the first turn materialises
        if self.retrieval_failed:
            _note_retrieval_failure(self.state, self.concept_node)
        payload = {
            "user_id": self.user_id,
            "mode": self.mode,
            "topic": self.start.topic,
            "course_id": self.course_id,  # abstract — graph + shared-context key
            "offering_id": self.offering_id,  # term-scoped — the session-row key
            "use_shared_context": self.start.use_shared_context,
            # Tutor hierarchy: a just-ask chat saves no greeting — its first
            # row is the student's own message (materialisation writes none)
            "assistant_reply": None if self.just_ask else reply,
            "graph_update": merged or {},
            "loop": True,
        }
        if self.state:  # Preserve a private goal while the session is still lazy.
            payload["loop_state"] = dict(self.state)
        stash_pending(self.session_id, payload)  # #117: the table, flag on
        return {
            "reply": reply,
            "session_id": self.session_id,
            "graph_state": get_graph(self.user_id),
            "tier": self.tier,
            "phase": self.phase,
            "budget": _budget_data(self.planned) if self.planned.level == "hard" else None,
            **_materials_grounded({"materials_grounded": self.materials_grounded}),
        }
