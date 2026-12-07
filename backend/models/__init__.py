import math
import re
from datetime import date
from typing import Annotated, Optional, Union, List, Literal
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from services.email_shape import is_email_shape
from services.quiz.config import (
    QUIZ_MAX_QUESTIONS,
    QUIZ_MIN_QUESTIONS,
    QUIZ_MULTI_MAX_CONCEPTS,
    QUIZ_MULTI_MIN_CONCEPTS,
)
from learning.evidence import StudentConfidence
from learning.params import GRADER_ANSWER_MAX_CHARS


# ── Request-body bounds ───────────────────────────────────────────────────────
#
# Every free-text field a client sends is bounded, so one request cannot carry
# megabytes into an encrypted column, a prompt or a room transcript (a 422
# before the handler runs). The limits are generous for real use; where the
# frontend caps an input (`maxLength`), it uses the same number.

#: Any identifier (user, session, course, room, message, document...). Real ids
#: are UUIDs or `user_<google id>`; 256 is far past both.
ID_MAX = 256
#: One tutor chat / note chat message.
CHAT_MESSAGE_MAX = 8000
#: A tutor session's topic as sent on start (a concept or course name).
TOPIC_MAX = 500
#: A tutor session's name when the student renames it (the route's own 400).
SESSION_NAME_MAX = 120
#: Library files one tutor message carries (the composer's "+",
#: services/tutor_attachments.py).
ATTACHED_DOCUMENTS_MAX = 5
#: One study-room message.
ROOM_MESSAGE_MAX = 4000
#: A profile bio.
BIO_MAX = 500
#: Short labels: names, titles, locations, feedback topics.
SHORT_TEXT_MAX = 200
#: Feedback comments and issue-report descriptions.
LONG_TEXT_MAX = 10_000
#: A URL a client sends (screenshots, assets).
URL_MAX = 2048

Id = Annotated[str, Field(max_length=ID_MAX)]
ShortText = Annotated[str, Field(max_length=SHORT_TEXT_MAX)]
LongText = Annotated[str, Field(max_length=LONG_TEXT_MAX)]
Url = Annotated[str, Field(max_length=URL_MAX)]

#: sessions.mode is CHECK-constrained to these (and agents/chat_tutor.py
#: serves exactly these three).
TutorMode = Literal["socratic", "expository", "teachback"]


# ── Learn ─────────────────────────────────────────────────────────────────────

#: Most concepts one Graph Mode context may name (the what-if's own cap,
#: services/graph_mode/limits.py::MAX_PRETEND_IDS).
GRAPH_CONTEXT_MAX_IDS = 25


class GraphContext(BaseModel):
    """What the Graph Mode panel is showing when the student asks Clov.

    Ids only. The server rebuilds every name and number from the student's own
    map (services/tutor/map_context.py); no text from the browser is trusted.
    A tutor turn that carries one is a turn of a "just ask" chat: it grades
    nothing and makes no artifact (services/loop/teach.py).
    """

    kind: Literal["route", "trace", "what_if", "concept", "lens", "lasso"]
    #: route / trace / concept: optional. what_if: the concepts pretended
    #: mastered. lens: the concepts the lens found. lasso: the circled ones.
    node_ids: list[Id] = Field(default_factory=list, max_length=GRAPH_CONTEXT_MAX_IDS)
    #: route: where to. trace / concept: the concept asked about.
    target_id: Optional[Id] = None

    @model_validator(mode="after")
    def _names_its_subject(self) -> "GraphContext":
        if self.kind in ("route", "trace", "concept"):
            if not (self.target_id or self.node_ids):
                raise ValueError(f"a {self.kind} context needs target_id")
        elif not self.node_ids:
            raise ValueError(f"a {self.kind} context needs node_ids")
        return self

    @property
    def subject_id(self) -> str:
        """The one concept a route / trace / concept context is about."""
        return self.target_id or self.node_ids[0]


class LoopGoal(BaseModel):
    """The student confirms concept IDs; prose never silently selects a scope."""
    model_config = ConfigDict(extra="forbid")
    text: str = Field(default="", max_length=500)
    target_node_ids: list[str] = Field(min_length=1, max_length=12)

    @model_validator(mode="after")
    def _distinct_targets(self) -> "LoopGoal":
        if any(not n.strip() for n in self.target_node_ids) or len(set(self.target_node_ids)) != len(self.target_node_ids):
            raise ValueError("target_node_ids must be non-empty and distinct")
        self.text = self.text.strip()
        return self


class LoopGoalBody(BaseModel):
    session_id: str
    user_id: str = "user_andres"
    goal: LoopGoal | None = None


class StartSessionBody(BaseModel):
    user_id: Id = "user_andres"
    topic: str = Field(default="", max_length=TOPIC_MAX)
    mode: TutorMode = "socratic"
    use_shared_context: bool = True
    course_id: Optional[Id] = None  # Direct course_id lookup instead of resolving from topic
    model_pref: Optional[Literal["fast", "smart"]] = None  # "fast" (default, gemini-2.5-flash) or "smart" (gemini-2.5-pro)
    goal: LoopGoal | None = None
    # PKG-14 final fix round (spec §13 A99): the quiz "Ask about this" panel opens a
    # session ABOUT one quiz question. The client names the question by its attempt
    # and index; the server resolves the question's identity (`question_hash`) from
    # the attempt row the student owns — never from a client-supplied hash.
    # #866 K01: "guide_ask" is a study guide's Ask the tutor (services/guide_ask.py);
    # the legacy path ignores it, the loop starts it teaching.
    origin: Optional[Literal["quiz_ask", "guide_ask", "just_ask"]] = None
    quiz_attempt_id: Optional[str] = None
    quiz_question_index: Optional[int] = Field(default=None, ge=0)

    # Send to tutor's note, when the topic is still that note's title: a crisis
    # match then shows the card beside the session (docs/safety/crisis-support.md).
    # Checked against the student's own note; never trusted on its own.
    from_note_id: Optional[Id] = None

    # Tutor hierarchy (owner's call 3): a "Just ask" chat starts on the student's
    # own message, answered as the session's first turn (no canned greeting).
    # Only with origin "just_ask"; screened like a chat message.
    message: Optional[str] = Field(default=None, max_length=CHAT_MESSAGE_MAX)
    # Set by the Graph Mode panel (Clov), with the question the student typed
    # there: that first turn is told what the map is showing, by these ids
    # (services/tutor/map_context.py). Only on a just_ask chat's first message.
    graph_context: Optional[GraphContext] = None
    # The Library files that first message carries (ChatBody.document_ids).
    document_ids: list[Id] = Field(default_factory=list, max_length=ATTACHED_DOCUMENTS_MAX)

    @model_validator(mode="after")
    def _quiz_ask_names_its_question(self) -> "StartSessionBody":
        if self.origin == "quiz_ask" and (not self.quiz_attempt_id or self.quiz_question_index is None):
            raise ValueError("a quiz_ask session names its quiz_attempt_id and quiz_question_index")
        if self.message is not None and self.origin != "just_ask":
            raise ValueError("only a just_ask chat starts on the student's message")
        if self.document_ids and self.message is None:
            raise ValueError("files are attached to a just_ask chat's first message")
        if self.graph_context is not None and self.message is None:
            raise ValueError("a graph_context rides a just_ask chat's first message")
        return self


class ChatBody(BaseModel):
    session_id: Id
    user_id: Id = "user_andres"
    message: str = Field(max_length=CHAT_MESSAGE_MAX)
    mode: TutorMode = "socratic"
    use_shared_context: bool = True
    model_pref: Optional[Literal["fast", "smart"]] = None  # "fast" (default, gemini-2.5-flash) or "smart" (gemini-2.5-pro)
    # #761: client-minted id for ONE student turn, sent unchanged on the
    # stream AND on its JSON fallback/retry. Makes the turn's message writes
    # idempotent and lets a re-send of an already-persisted turn replay the
    # stored reply instead of running the turn twice. Optional: without it a
    # turn is not deduplicated across requests.
    turn_id: Optional[str] = Field(default=None, pattern=r"^[A-Za-z0-9_\-]{8,128}$")
    # #866 K12 (docs/safety/crisis-support.md): the quiz Ask panel's first
    # message QUOTES one quiz question (its stem, options, key and explanation),
    # named as on the session start. The server reads that question off the
    # student's own attempt; only text found there, filling a whole field of
    # the message, is screened as stored material (the card beside the reply).
    # Never trusted on its own: everything else in the message, the answer the
    # student wrote included, is screened as typed.
    quiz_attempt_id: Optional[Id] = None
    quiz_question_index: Optional[int] = Field(default=None, ge=0)
    # Files the student attached to this message from their Library (the
    # composer's "+"): ids only. The server reads each as the student's own
    # live document or refuses the turn (services/tutor_attachments.py).
    document_ids: list[Id] = Field(default_factory=list, max_length=ATTACHED_DOCUMENTS_MAX)
    # Sent by the Graph Mode panel (Clov) on every turn: the turn is told what
    # the map is showing now, by these ids, and makes no artifact. A behaviour
    # of the panel, not stored on the session ("Open in Learn" continues the
    # same chat without it).
    graph_context: Optional[GraphContext] = None

    @model_validator(mode="after")
    def _quotes_a_whole_question(self) -> "ChatBody":
        if (self.quiz_attempt_id is None) != (self.quiz_question_index is None):
            raise ValueError("a quoted quiz question names its quiz_attempt_id and quiz_question_index")
        return self


class EndSessionBody(BaseModel):
    session_id: Id
    user_id: Id = ""  # Required to discard a lazy (not-yet-persisted) session safely


class CloseBody(BaseModel):
    session_id: str
    user_id: str = ""  # PKG-09: resolved from the session cookie when empty, like EndSessionBody


class PosttestStartBody(BaseModel):
    """PKG-14 /api/learn/loop/posttest/start — rung 3 of the evaluation ladder
    (spec §10): the tool-removed, delayed post-test items of one course."""
    course_id: str
    user_id: str = ""  # resolved from the session cookie when empty, like CloseBody


class PosttestAnswerBody(BaseModel):
    """PKG-14 /api/learn/loop/posttest/answer — one post-test answer, graded
    through grade_answer with the ceiling forced to H0 (A16, A33 length bound).
    Spec §13 A126: `hidden_count` / `hidden_s` are the client's page-hidden
    telemetry for the item (hidden periods, total hidden seconds) — untrusted:
    anything that is not a finite number reads as not reported, never a 422,
    and the route clamps the rest (learning_gain.clamp_visibility). The grade
    never reads them."""
    node_id: str
    question_hash: str
    answer: str = Field("", max_length=GRADER_ANSWER_MAX_CHARS)
    selected_option: Optional[str] = Field(None, max_length=GRADER_ANSWER_MAX_CHARS)
    reason: Optional[str] = Field(None, max_length=GRADER_ANSWER_MAX_CHARS)
    idk: bool = False
    user_id: str = ""
    hidden_count: Optional[float] = None
    hidden_s: Optional[float] = None

    @field_validator("hidden_count", "hidden_s", mode="before")
    @classmethod
    def _telemetry_or_none(cls, value):
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return None
        try:
            value = float(value)
        except (OverflowError, ValueError):
            return None
        return value if math.isfinite(value) else None


class PosttestShownBody(BaseModel):
    """Spec §13 A126 /api/learn/loop/posttest/shown — the client shows an open
    post-test item; the server stamps its first display (served_at)."""
    model_config = ConfigDict(extra="forbid")

    node_id: str = Field(..., min_length=1, max_length=128)
    question_hash: str = Field(..., min_length=1, max_length=128)
    user_id: str = ""


class LoopRatingBody(BaseModel):
    """PKG-14 /api/learn/loop/rating — the perceived-difficulty answer the loop
    asks for every ZPD_RATING_EVERY_N_CHECKS checks (spec §3.4, §6 zpd.rating)."""
    session_id: str
    user_id: str = ""  # resolved from the session cookie when empty, like CloseBody
    rating: Literal["too_easy", "appropriate", "too_hard"]


class LoopReportBody(BaseModel):
    """/api/learn/loop/report (spec §13 A113; GitHub #695) — "Report this
    question" on a check item the student was posed: on the loop's check card
    (`surface` loop: the session's step, by `question_hash`) or in Study's
    review queue (`surface` review: today's review session's item, by
    `item_id`, the course scope as /review/answer takes it). The reason is an
    enum and the body takes nothing else: no free text is ever stored.
    Unknown fields are a 422."""
    model_config = ConfigDict(extra="forbid")

    user_id: str = ""  # resolved from the session cookie when empty, like LoopRatingBody
    surface: Literal["loop", "review"]
    session_id: str = Field(..., min_length=1, max_length=128)
    reason: Literal["wrong_answer", "unclear", "not_from_my_course"]
    question_hash: Optional[str] = Field(None, max_length=128)
    item_id: Optional[str] = Field(None, max_length=128)
    course_id: Optional[str] = Field(None, max_length=128)
    # #866 K17: a review report's day is the student's local one (JS getTimezoneOffset)
    tz_offset_min: int = 0

    @model_validator(mode="after")
    def _names_its_item(self) -> "LoopReportBody":
        if self.surface == "loop" and not self.question_hash:
            raise ValueError("a loop report names the posed check's question_hash")
        if self.surface == "review" and not self.item_id:
            raise ValueError("a review report names the served item's item_id")
        return self


class RenameSessionBody(BaseModel):
    user_id: Id
    # The route answers 1-SESSION_NAME_MAX characters (the frontend's
    # maxLength) with its own 400; this only bounds what is parsed at all.
    topic: str = Field(max_length=TOPIC_MAX)


class ActionBody(BaseModel):
    session_id: Id
    user_id: Id = "user_andres"
    # The prompts services/tutor/turns.py::_action_turn knows.
    action_type: Literal["hint", "confused", "skip"] = "hint"
    mode: TutorMode = "socratic"
    use_shared_context: bool = True
    model_pref: Optional[Literal["fast", "smart"]] = None  # "fast" (default, gemini-2.5-flash) or "smart" (gemini-2.5-pro)


# ── Learning loop (PKG-07; spec §9, A16) ──────────────────────────────────────
# No loop body carries model_pref: the loop picks its tier in code (spec A15).
# Free text is bounded by the grader's own answer bound, so an over-long
# submission is a 422 before anything is scanned or graded (HANDOFF-05/06).
# Spec §13 A127: the check, probe and review answer bodies take an optional
# `confidence` — the student's stated confidence, one of
# learning.evidence.StudentConfidence ("guessing" / "fairly_sure" / "sure");
# any other value, and any field the body does not name, is a 422. Absent =
# skipped (recorded as absent, never as a default). The post-test takes none.


class LoopAttemptBody(BaseModel):
    """PKG-07 /api/learn/loop/step/attempt. `attempt_text` is judged by
    learning.gates.is_genuine_attempt for hint unlocking only; never stored,
    never graded."""
    session_id: str
    user_id: str
    question_hash: str
    attempt_text: str = Field("", max_length=GRADER_ANSWER_MAX_CHARS)


class LoopHintBody(BaseModel):
    """PKG-07 /api/learn/loop/hint — moves rung state only; the hint text
    comes from the next tutor turn."""
    session_id: str
    user_id: str
    question_hash: str


class LoopCheckAnswerBody(BaseModel):
    """PKG-07 /api/learn/loop/check/answer(/stream) — an explicit answer
    submission, the ONLY loop-chat evidence path (spec A16). Unknown fields are
    a 422 (spec §13 A127).

    ``reasoning`` (W2.3): optional free/teachback "show your reasoning" prose.
    Stored encrypted on the step; never graded and never evidence. Ignored on
    ``mc_reason`` (that format's graded one-sentence field is ``reason``)."""
    model_config = ConfigDict(extra="forbid")

    session_id: str
    user_id: str
    question_hash: str
    answer: str = Field("", max_length=GRADER_ANSWER_MAX_CHARS)
    option: Optional[str] = Field(None, max_length=GRADER_ANSWER_MAX_CHARS)
    reason: str = Field("", max_length=GRADER_ANSWER_MAX_CHARS)
    reasoning: str = Field("", max_length=GRADER_ANSWER_MAX_CHARS)
    idk: bool = False
    confidence: Optional[StudentConfidence] = None  # spec §13 A127; ignored on an idk


class PrequestionAnswerBody(BaseModel):
    """Spec §13 A138: /api/learn/loop/prequestion/answer(/stream) — the student's
    UNGRADED guess at the segment's prequestion: `answer` (a free item),
    `option` with an optional `reason` (a multiple-choice item), or
    `no_idea`. Never graded and never evidence; stored encrypted. Once a guess
    is stored the guess fields are ignored and the explanation is served again
    (a retry). Unknown fields are a 422."""
    model_config = ConfigDict(extra="forbid")

    session_id: str
    user_id: str
    question_hash: str
    answer: str = Field("", max_length=GRADER_ANSWER_MAX_CHARS)
    option: Optional[str] = Field(None, max_length=8)
    reason: str = Field("", max_length=GRADER_ANSWER_MAX_CHARS)
    no_idea: bool = False


class SelfExplainBody(BaseModel):
    """Spec §13 A139: /api/learn/loop/self-explain — the student's reply to the
    open self-explanation prompt (`prompt_id`), or `skip`. Diagnostic only:
    stored encrypted, never graded, never evidence. An empty reply is a skip.
    Unknown fields are a 422."""
    model_config = ConfigDict(extra="forbid")

    session_id: str
    user_id: str
    prompt_id: str = Field(..., min_length=1, max_length=64)
    reply: str = Field("", max_length=GRADER_ANSWER_MAX_CHARS)
    skip: bool = False


class LoopCheckNextBody(BaseModel):
    """PKG-07 /api/learn/loop/check/next ("Check me", spec §9, A27): activates
    the current concept's next check item and returns its pose; no model call."""
    session_id: str
    user_id: str


class LoopChatCheckBody(BaseModel):
    """Tutor hierarchy /api/learn/loop/chat/check ("Check me on <concept>" in a
    just-ask chat): poses ONE check item on the course concept `node_id`; no
    model call. Unknown fields are a 422."""
    model_config = ConfigDict(extra="forbid")

    session_id: str
    user_id: str
    node_id: str = Field(..., min_length=1, max_length=ID_MAX)


class LoopChatCheckSkipBody(BaseModel):
    """Tutor hierarchy /api/learn/loop/chat/check/skip: the student skips the
    chat's open quick check (`question_hash`); nothing is graded. Unknown fields
    are a 422."""
    model_config = ConfigDict(extra="forbid")

    session_id: str
    user_id: str
    question_hash: str = Field(..., min_length=1, max_length=ID_MAX)


# PKG-08 (probe + plan; spec §9). No course_id: the course is the session's
# (services/loop/state.py::_session_scope), never the client's.


class ProbeNextBody(BaseModel):
    """PKG-08 /api/learn/loop/probe/next — the next probe item (no model call)."""
    session_id: str
    user_id: str


#: Tutor plans: a plan's practice exam is a quiz of at most this many
#: questions, taken in the chat (the owner's "Tutor artifacts: what goes
#: where", 2026-12-06): at most this many quizzes, one per concept.
PRACTICE_EXAM_QUESTIONS = 5


class ProbeExamDoneBody(ProbeNextBody):
    """Tutor plans /api/learn/loop/probe/exam-done — the practice exam was
    taken: its quizzes' attempts (the Quiz section's own), in the order taken."""
    model_config = ConfigDict(extra="forbid")
    attempt_ids: list[Annotated[str, Field(pattern=r"^[A-Za-z0-9_\-]{1,128}$")]] = Field(
        ..., min_length=1, max_length=PRACTICE_EXAM_QUESTIONS
    )


class ProbeAnswerBody(BaseModel):
    """PKG-08 /api/learn/loop/probe/answer — an explicit answer to the posed probe
    item, graded through grade_answer (A16). The answer fields are PKG-07's
    LoopCheckAnswerBody's, so the client sends one shape to every loop check;
    above GRADER_ANSWER_MAX_CHARS the body is a 422 and the item stays posed
    (A33: padding is never a skip). Unknown fields are a 422 (spec §13 A127)."""
    model_config = ConfigDict(extra="forbid")

    session_id: str
    user_id: str
    question_hash: str
    answer: str = Field("", max_length=GRADER_ANSWER_MAX_CHARS)
    option: Optional[str] = Field(None, max_length=GRADER_ANSWER_MAX_CHARS)  # mc_reason (A22)
    reason: str = Field("", max_length=GRADER_ANSWER_MAX_CHARS)  # mc_reason (A22)
    idk: bool = False
    confidence: Optional[StudentConfidence] = None  # spec §13 A127; ignored on an idk


class PlanApproveBody(BaseModel):
    """PKG-08 /api/learn/loop/plan/approve — the student's subset of the proposed
    plan, in the order they want it (a reorder is theirs to make)."""
    goal_version: int | None = Field(default=None, ge=0)
    session_id: str
    user_id: str
    concept_ids: List[str] = Field(..., min_length=1)


class ReviewAnswerBody(BaseModel):
    """PKG-12 /api/learn/loop/review/answer — one answer to a served review item
    (spec §3.2, A16, A22, A33). The item, its node and its reference are re-loaded
    on the server by `item_id`; no field names a node, a reference or model_pref.
    Free text is bounded by the grader's own answer bound (an over-long answer is
    a 422 and the item stays due). A check needs `answer` or `selected_option`
    (which of the two its format needs is checked after the item loads); a
    flashcard needs a legacy self-rating 1/2/3. Unknown fields are a 422: a
    client can never pass a node, a reference or a model preference."""
    model_config = ConfigDict(extra="forbid")

    user_id: str
    session_id: str
    course_id: Optional[str] = None
    kind: Literal["flashcard", "check"]
    item_id: str
    answer: Optional[str] = Field(None, max_length=GRADER_ANSWER_MAX_CHARS)
    selected_option: Optional[str] = Field(None, max_length=GRADER_ANSWER_MAX_CHARS)
    reason: Optional[str] = Field(None, max_length=GRADER_ANSWER_MAX_CHARS)
    rating: Optional[int] = None
    # spec §13 A127: a check's stated confidence (optional); a flashcard's own
    # self-rating already says how it went, so a flashcard body takes none
    confidence: Optional[StudentConfidence] = None
    # #866 K17: JS getTimezoneOffset — the review session is the student's
    # local day (clamped server-side; a client that sends none keeps the UTC day)
    tz_offset_min: int = 0

    @model_validator(mode="after")
    def _answer_fits_kind(self):
        if self.kind == "check" and not (self.answer or self.selected_option):
            raise ValueError("a check answer needs answer or selected_option")
        if self.kind == "flashcard" and self.rating not in (1, 2, 3):
            raise ValueError("a flashcard answer needs rating 1, 2 or 3")
        if self.kind == "flashcard" and self.confidence is not None:
            raise ValueError("a flashcard answer takes no confidence")
        return self


# ── Quiz ──────────────────────────────────────────────────────────────────────

class GenerateQuizBody(BaseModel):
    question_format: Literal["multiple_choice", "short_answer", "numeric", "symbolic", "mixed"] = "multiple_choice"
    user_id: Id = "user_andres"
    # Exactly one of `concept_node_id` and `concept_node_ids` is sent (the
    # validator below). After validation `concept_node_id` is always set: for
    # a multi-concept request it holds the FIRST id of `concept_node_ids`,
    # which is what `quiz_attempts.concept_node_id` stores for that attempt.
    concept_node_id: Id = ""
    # Spec 8.7: one quiz over 2 to 6 distinct concepts (flag
    # `quiz_multi_concept`; services/quiz/multi.py). Each question is tagged
    # with the concept it tests, and grading moves that concept's mastery.
    concept_node_ids: Optional[list[Id]] = None
    # Bounds come from services/quiz_config.py — the same constants
    # GET /api/quiz/config serves, so the client can't offer a value
    # this model rejects (#540 A2).
    num_questions: int = Field(default=5, ge=QUIZ_MIN_QUESTIONS, le=QUIZ_MAX_QUESTIONS)
    difficulty: str = Field(default="medium", max_length=32)
    use_shared_context: bool = True
    # Mirrors the Learn-route fast/smart toggle so quiz generation has
    # the same per-request model-quality choice as chat tutoring.
    # "fast" → gemini-2.5-flash, "smart" → gemini-2.5-pro. None falls
    # through to whatever SAPLING_MODEL_QUIZ resolves to (default
    # gemini-2.5-flash-lite per ADR 0008).
    model_pref: Optional[Literal["fast", "smart"]] = None
    # W7.8: Practice (learning evidence path) vs Exam Twin (score-only,
    # tool-light). Default practice keeps every pre-W7.8 caller byte-identical
    # on the evidence path. Stored on the attempt; submit trusts the row, not
    # a later client flip. See learning/quiz_session_mode.py.
    session_mode: Literal["practice", "exam_twin"] = "practice"
    # The student asked for practice on THIS concept by name (a practice set
    # the Tutor made in a chat, docs/design/tutor-artifacts-in-chat.md): quiz
    # it as asked, never W7.6's weak prerequisite instead. Default false keeps
    # every other caller (the plan's and the loop's own practice, /quiz) on
    # the prerequisite rule.
    explicit_concept: bool = False
    # G5 (#537): "practise the ones you missed" — the attempt whose missed
    # questions should be RE-SERVED verbatim instead of regenerated. The
    # server derives which items those were from that attempt's own
    # `quiz_responses` rows, so the client only has to name the attempt.
    source_attempt_id: Optional[Id] = None
    # Optional override for that derivation: the identities
    # (`services/quiz_identity.py::question_hash`) to re-serve. Hashes are
    # internal — the client projection strips them — so nothing sends this
    # today; it exists for a caller that has already decided which items it
    # wants back. Validated against the source attempt (anything that
    # attempt never held is simply not recoverable), and capped at one
    # quiz's worth, which is the most an attempt can hold.
    missed_question_hashes: Optional[list[Id]] = Field(
        default=None, max_length=QUIZ_MAX_QUESTIONS,
    )
    # DEPRECATED (#541 C3; default flipped false #546 — 2026-08-23).
    #
    # THE canonical account of this flag's lifecycle: every other site that
    # touches it points here rather than restating it, because six copies of
    # this paragraph is six things to update when the flag finally goes.
    #
    # When true, the response's per-option dicts carry `correct` booleans —
    # the full answer key, client-side. The #537 client already grades
    # through POST /api/quiz/attempts/{id}/answer and has sent
    # `include_answer_key: false` on every generate since it shipped, so the
    # flag now defaults to the keyless shape that client has been using all
    # along. The true branch stays accepted for one release for any
    # straggler caller before the parameter itself is deleted.
    #
    # That deletion is gated on telemetry, not on a calendar: every generate
    # that opts in emits `quiz.answer_key_served`, and every one that omits
    # the field entirely emits `quiz.answer_key_flag_omitted`, both countable
    # in the #375 admin-analytics by_event_type rollup. When the served count
    # is zero across a release, the parameter goes. See
    # routes/quiz.py::_record_answer_key_flag for why the two populations get
    # separate event types.
    include_answer_key: bool = False

    @model_validator(mode="after")
    def _one_concept_target(self) -> "GenerateQuizBody":
        """Exactly one of `concept_node_id` and `concept_node_ids`, and a list
        of 2 to 6 distinct ids. Checked here, not as `min_length`/`max_length`
        on the field, so all three refusals are one readable 422."""
        ids = self.concept_node_ids
        # "Sent", not "truthy": an empty `concept_node_id` is still a request
        # for one concept, and answers 404 at the lookup as it always has.
        single = "concept_node_id" in self.model_fields_set
        if ids is None:
            if not single:
                raise ValueError("Send concept_node_id or concept_node_ids.")
            return self
        if single:
            raise ValueError(
                "Send concept_node_id or concept_node_ids, not both."
            )
        if not QUIZ_MULTI_MIN_CONCEPTS <= len(ids) <= QUIZ_MULTI_MAX_CONCEPTS:
            raise ValueError(
                f"concept_node_ids takes {QUIZ_MULTI_MIN_CONCEPTS} to "
                f"{QUIZ_MULTI_MAX_CONCEPTS} concepts."
            )
        if any(not i for i in ids) or len(set(ids)) != len(ids):
            raise ValueError("concept_node_ids must be distinct concept ids.")
        self.concept_node_id = ids[0]
        return self

    @model_validator(mode="after")
    def _hashes_need_a_source(self) -> "GenerateQuizBody":
        """Hashes without a source attempt are a request that cannot mean
        anything: identities are only ever resolved against the named
        attempt's own stored questions, so with no attempt there is nothing
        to resolve them against and every hash would be silently ignored.

        Rejecting says so. Accepting-and-ignoring is how a caller ends up
        debugging why its carefully chosen items were regenerated."""
        if self.missed_question_hashes and not self.source_attempt_id:
            raise ValueError(
                "missed_question_hashes needs a source_attempt_id — hashes are "
                "resolved against that attempt's own questions."
            )
        return self


class AnswerQuestionBody(BaseModel):
    """One answer for POST /api/quiz/attempts/{attempt_id}/answer (#541 C1).

    Indexes are 0-based positions into the attempt's stored questions and
    the question's options. The wire questions carry 1-based `id`s (what
    /submit keys on), so `question_index = id - 1` — two addressing schemes
    for one question. `question_id` is the guard against confusing them:
    send the id you displayed and the route rejects a mismatch instead of
    silently grading the neighbouring question (which the idempotency rule
    would then lock in). The response echoes both either way.

    `confidence` (learning-loop spec §13 A132) is the student's optional
    stated confidence, A127's label ("guessing" / "fairly_sure" / "sure");
    any other value, a number included, is a 422. Absent = skipped (stored as
    absent, never as a default level); an idk written answer states none."""

    question_index: int = Field(ge=0)
    selected_index: Optional[int] = Field(default=None, ge=0)
    answer_text: Optional[str] = Field(default=None, min_length=1, max_length=2000)
    question_id: Optional[int] = None
    time_ms: Optional[int] = Field(default=None, ge=0)
    confidence: Optional[StudentConfidence] = None

    @model_validator(mode="after")
    def one_answer(self):
        if (self.selected_index is None) == (self.answer_text is None):
            raise ValueError("Supply either an answer choice or a written answer.")
        if self.answer_text is not None and not self.answer_text.strip():
            raise ValueError("The answer must not be blank.")
        return self


class AnswerItem(BaseModel):
    question_id: Union[int, Id]
    selected_label: ShortText


class SubmitQuizBody(BaseModel):
    quiz_id: Id
    answers: list[AnswerItem] = Field(max_length=QUIZ_MAX_QUESTIONS * 4)
    # #866 K17: the results' due count reads Study's review session, which is
    # one per the student's LOCAL day (JS getTimezoneOffset; clamped where read)
    tz_offset_min: int = 0


# ── Calendar ──────────────────────────────────────────────────────────────────

#: Assignments one save may carry (a syllabus lists far fewer).
ASSIGNMENTS_PER_SAVE_MAX = 500

#: assignments.assignment_type is CHECK-constrained to these. The same six are
#: `services/assignment_types.ASSIGNMENT_TYPES` (the write-side guard for rows
#: no request model saw); tests/test_assignment_types.py pins the two together.
AssignmentType = Literal["homework", "exam", "reading", "project", "quiz", "other"]

_ISO_DAY = re.compile(r"\d{4}-\d{2}-\d{2}(?:[T ].*)?")


def iso_day(value: str) -> str:
    """A due date as the DATE column stores it: ``YYYY-MM-DD``, the day of an
    ISO date or datetime. Blank stays blank (each caller decides what no date
    means). Anything else raises, so the request is a 422 rather than a
    Postgres date error on the write."""
    text = value.strip()
    if not text:
        return ""
    if not _ISO_DAY.fullmatch(text):
        raise ValueError("must be an ISO date (YYYY-MM-DD)")
    try:
        return date.fromisoformat(text[:10]).isoformat()
    except ValueError:
        raise ValueError("must be a real calendar date (YYYY-MM-DD)") from None


#: A client-sent `assignments.due_date`, normalised by `iso_day`.
IsoDay = Annotated[str, Field(max_length=64), AfterValidator(iso_day)]


class AssignmentItem(BaseModel):
    title: str = Field(max_length=500)
    course_id: Id = ""  # Changed from course_name to course_id
    due_date: IsoDay  # "" = no date: the save drops the row uncounted
    assignment_type: AssignmentType = "other"
    notes: Optional[str] = Field(default=None, max_length=LONG_TEXT_MAX)


class SaveAssignmentsBody(BaseModel):
    user_id: Id = "user_andres"
    assignments: list[AssignmentItem] = Field(max_length=ASSIGNMENTS_PER_SAVE_MAX)


class StudyBlockBody(BaseModel):
    user_id: Id = "user_andres"


class SyncBody(BaseModel):
    user_id: Id = "user_andres"


class ImportSaveBody(BaseModel):
    """
    Used when the user selects Google Calendar events they want saved
    as Sapling assignments. The frontend maps Google event fields to
    AssignmentItem shape before posting here.
    """
    assignments: list[AssignmentItem] = Field(max_length=ASSIGNMENTS_PER_SAVE_MAX)


class UpdateCalendarAssignmentBody(BaseModel):
    """PATCH /api/calendar/assignments/{id}: the fields a student may change.
    Omitted fields are left alone; ``due_date: ""`` clears the date."""
    user_id: Optional[Id] = None
    title: Optional[str] = Field(default=None, max_length=500)
    due_date: Optional[IsoDay] = None
    assignment_type: Optional[AssignmentType] = None


# ── Graph (Courses) ─────────────────────────────────────────────────────────

class AddCourseBody(BaseModel):
    """Body for enrolling a user in a course.

    ``course_id`` is the abstract catalog course id; enrollment resolves it to a
    current-term offering (see services/academics.resolve_offering).
    """
    course_id: Id
    color: Optional[str] = Field(default=None, max_length=64)
    nickname: Optional[ShortText] = None


class UpdateCourseColorBody(BaseModel):
    """Body for updating a course enrollment's color."""
    color: str = Field(max_length=64)


# ── Social ────────────────────────────────────────────────────────────────────

class CreateRoomBody(BaseModel):
    user_id: Id = "user_andres"
    room_name: ShortText = "Study Room"
    # #405 semantics: optional labeling + the public flag (false = invite-only).
    topic: ShortText | None = None
    course: ShortText | None = None
    is_public: bool = False


class PublicJoinBody(BaseModel):
    """Body for the invite-less join of a public room (#405)."""
    user_id: Id


class JoinRoomBody(BaseModel):
    user_id: Id = "user_andres"
    invite_code: str = Field(max_length=64)


class MatchBody(BaseModel):
    user_id: Id = "user_andres"


class LeaveRoomBody(BaseModel):
    user_id: Id


# The Supabase Storage bucket the Social chat uploads room images to
# (frontend Social.tsx `supa.storage.from("chat-images")`), and the public-URL
# path its getPublicUrl() returns under the project origin.
ROOM_IMAGE_BUCKET = "chat-images"
_ROOM_IMAGE_PATH_PREFIX = f"/storage/v1/object/public/{ROOM_IMAGE_BUCKET}/"
ROOM_IMAGE_URL_MAX = 2048


def room_image_url_error(url: str) -> Optional[str]:
    """Why ``url`` may not be a room message's image, or None when it may.

    A room's transcript renders every message's ``image_url`` as an <img> for
    every member, so an arbitrary URL is a tracking pixel: each member's
    browser would fetch it (IP, user agent, read time) from wherever the
    sender chose. Only the app's own public room-image bucket on its own
    Supabase project is accepted — exactly what the upload flow produces.
    Read off ``config`` at call time so a test can point it elsewhere; an
    unconfigured ``SUPABASE_URL`` accepts nothing (fail closed).
    """
    import config  # local: models is imported before config in some entry points
    from urllib.parse import urlsplit

    base = (getattr(config, "SUPABASE_URL", "") or "").strip().rstrip("/")
    if not base:
        return "image uploads are not configured"
    if len(url) > ROOM_IMAGE_URL_MAX:
        return "image_url is too long"
    if any(c.isspace() or ord(c) < 0x20 for c in url) or "\\" in url:
        return "image_url must be a room image upload"
    try:
        want = urlsplit(base)
        got = urlsplit(url)
    except ValueError:
        return "image_url must be a room image upload"
    if (
        got.scheme.lower() != want.scheme.lower()
        or got.netloc.lower() != want.netloc.lower()
        or not got.path.startswith(_ROOM_IMAGE_PATH_PREFIX)
        or len(got.path) == len(_ROOM_IMAGE_PATH_PREFIX)
        or any(seg in {"..", "."} for seg in got.path.split("/"))
        or "%2e" in got.path.lower()
        or "%2f" in got.path.lower()
    ):
        return "image_url must be a room image upload"
    return None


class SendMessageBody(BaseModel):
    user_id: Id
    # Ignored: the sender's name is resolved server-side from their profile
    # (services/social/messages.py::send_room_message), so a member cannot post
    # under someone else's name. Still accepted so older clients keep working.
    user_name: Optional[ShortText] = None
    text: Optional[str] = Field(default=None, max_length=ROOM_MESSAGE_MAX)
    image_url: Optional[str] = None

    @field_validator("image_url")
    @classmethod
    def _room_image_only(cls, v: Optional[str]) -> Optional[str]:
        if v is None or v == "":
            return v
        problem = room_image_url_error(v)
        if problem:
            raise ValueError(problem)
        return v
    # Intrinsic pixel size of image_url, measured client-side at upload (#315).
    # Optional: older clients omit them and the UI falls back to unreserved
    # layout, exactly as before.
    #
    # BOUNDED, because these are client-supplied and the transcript renders
    # them as an aspect-ratio directly. Unbounded, any room member could post
    # width=1/height=2000000000 — inside Postgres INTEGER range, so it inserts
    # cleanly — and blow out that room's transcript for everyone, with no edit
    # path to recover. 20000 is comfortably past any real image (8K is 7680)
    # while keeping the ratio sane.
    image_width: Optional[int] = Field(default=None, gt=0, le=20000)
    image_height: Optional[int] = Field(default=None, gt=0, le=20000)
    reply_to_id: Optional[Id] = None


class EditMessageBody(BaseModel):
    user_id: Id
    text: str = Field(max_length=ROOM_MESSAGE_MAX)


class ToggleReactionBody(BaseModel):
    user_id: Id
    # One emoji, which may be several code points (skin tone, ZWJ sequences).
    emoji: str = Field(min_length=1, max_length=32)


class FriendRequestBody(BaseModel):
    from_user_id: Id
    to_user_id: Id


class ExportBody(BaseModel):
    # No default — caller must always supply the real user_id.
    # Prevents accidental exports under the wrong account.
    user_id: Id
    assignment_ids: list[Id] = Field(max_length=ASSIGNMENTS_PER_SAVE_MAX)


# ── Feedback ──────────────────────────────────────────────────────────────────

class SubmitFeedbackBody(BaseModel):
    user_id: Id
    type: Literal["global", "session"]
    rating: int = Field(ge=1, le=5)
    selected_options: list[ShortText] = Field(default_factory=list, max_length=20)
    comment: Optional[LongText] = None
    session_id: Optional[Id] = None
    topic: Optional[ShortText] = None


#: The most screenshots one issue report carries: the report UI's own cap
#: (ReportIssueFlow's MAX_SCREENSHOTS).
MAX_ISSUE_SCREENSHOTS = 5

#: A storage path exactly as POST /api/issue-reports/screenshot returns it
#: (storage_service.upload_issue_screenshot): `<user id>/<uuid4>.<ext>`, the
#: extension one the upload sniffs. Nothing else (a URL, a `javascript:` or
#: `../` string) can be stored, so a future admin view that renders these can
#: never be handed a link (P1-09). The route also requires the user id segment
#: to be the caller's own.
IssueScreenshotPath = Annotated[str, StringConstraints(
    max_length=ID_MAX + 64,
    pattern=(
        r"^[^/\s]+/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
        r"\.(?:png|jpg|gif|webp)$"
    ),
)]


class SubmitIssueReportBody(BaseModel):
    user_id: Id
    topic: ShortText
    description: LongText
    screenshot_urls: list[IssueScreenshotPath] = Field(
        default_factory=list, max_length=MAX_ISSUE_SCREENSHOTS,
    )


# ── Documents ──────────────────────────────────────────────────────────────────

class UploadDocumentBody(BaseModel):
    """Body for document upload."""
    course_id: Id
    user_id: Id


class UpdateDocumentBody(BaseModel):
    """PATCH /api/documents/doc/{id}. ``category`` stays a bounded string, not
    a Literal, so an unknown one keeps its 400 (the route's contract).

    The redesign's filing fields are bounded here too, so an overlong one is a
    422 before the handler — `tests/test_abuse_limits.py` requires that no
    handler, and so no DB read, runs for an oversized field. Whether a field
    was SENT still matters (a null clears the course, an absent key leaves it),
    so the route reads `model_fields_set`, not the values alone.
    """
    user_id: Optional[Id] = None
    category: Optional[str] = Field(default=None, max_length=64)
    file_name: Optional[str] = Field(default=None, max_length=300)
    course_id: Optional[Id] = None
    folder_id: Optional[Id] = None


class ScanConceptsBody(BaseModel):
    """The two /scan-concepts routes. ``user_id`` is optional here so a
    missing one keeps the route's own 400."""
    user_id: Optional[Id] = None


# ── Onboarding ────────────────────────────────────────────────────────────────

#: The year choices onboarding offers (frontend Onboarding.tsx `YEARS`).
OnboardingYear = Literal["freshman", "sophomore", "junior", "senior", "graduate", "other"]

#: Most courses one onboarding submit may enroll in.
ONBOARDING_MAX_COURSES = 20


class OnboardingBody(BaseModel):
    user_id: Id
    first_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    last_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)]
    year: OnboardingYear
    # Onboarding's studies screen asks for the year and, optionally, up to two
    # majors and two minors. It no longer asks for a learning style, which
    # stays accepted for older clients.
    majors: list[ShortText] = Field(default_factory=list, max_length=20)
    minors: list[ShortText] = Field(default_factory=list, max_length=20)
    # Abstract catalog course ids; enrollment resolves each to an offering of
    # the onboarding term. Empty is allowed: "my courses aren't listed — I'll
    # add them later".
    course_ids: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]] = Field(
        default_factory=list, max_length=ONBOARDING_MAX_COURSES,
    )
    # PKG-14b (spec §11.2): the learning-style step is gone for everyone; an older
    # client that still sends the field is accepted and the value ignored
    # (user_profiles.learning_style stays, dead — ADR 0040).
    learning_style: Optional[str] = Field(default=None, max_length=64)
    # Under-18 students start private: the server applies their privacy
    # settings before onboarding completes (routes/onboarding.py).
    under_18: bool = False
    # The Terms / Privacy Policy versions the student accepted; anything but
    # the current ones (services/legal.py) is a 422 `legal_outdated`.
    accepted_terms_version: ShortText
    accepted_privacy_version: ShortText

    @field_validator("course_ids")
    @classmethod
    def _unique_course_ids(cls, v: list[str]) -> list[str]:
        if len(set(v)) != len(v):
            raise ValueError("course_ids must not repeat a course")
        return v


# ── Profile & Settings ───────────────────────────────────────────────────────

#: A full name as onboarding can store it: an 80-character first name, a
#: space, an 80-character last name.
DISPLAY_NAME_MAX = 161


class UpdateProfileBody(BaseModel):
    # Profile fields live on user_profiles (see migration 0024).
    #
    # `display_name` is the profile `name`: the Settings page's "Display name"
    # field sends it. It was dropped from this body with the user_settings
    # duplicate, and since an unknown field is ignored the page kept answering
    # 200 while saving nothing. A name is required, so "" is a 422, never a
    # cleared name.
    display_name: Optional[
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=DISPLAY_NAME_MAX)]
    ] = None
    username: Optional[str] = Field(default=None, max_length=64)
    bio: Optional[str] = Field(default=None, max_length=BIO_MAX)
    location: Optional[ShortText] = None
    website: Optional[str] = None

    @field_validator("website")
    @classmethod
    def _http_website_only(cls, v: Optional[str]) -> Optional[str]:
        return None if v is None else normalise_website(v)

    @field_validator("display_name")
    @classmethod
    def _one_line_name(cls, v: Optional[str]) -> Optional[str]:
        # One space between words, no line breaks or tabs: the name is shown
        # on one line everywhere.
        return None if v is None else " ".join(v.split())


PROFILE_WEBSITE_MAX = 512
# A bare host (`example.com`, `example.com/me`), which the Settings field has
# always accepted as typed; it is stored as https.
_BARE_HOST = re.compile(r"^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(?:[/?#]|$)", re.IGNORECASE)


def normalise_website(value: str) -> str:
    """A profile website as stored: "" (cleared) or an absolute http(s) URL.

    The public profile renders it as an ``href`` for every viewer, so a
    ``javascript:`` / ``data:`` / relative value would be a stored XSS or
    open-redirect lure. Raises ValueError (a 422 at the route) for anything
    that is not an http(s) URL with a host, longer than PROFILE_WEBSITE_MAX,
    or carrying whitespace/control characters or credentials.
    """
    from urllib.parse import urlsplit

    v = value.strip()
    if not v:
        return ""
    if len(v) > PROFILE_WEBSITE_MAX:
        raise ValueError(f"website must be at most {PROFILE_WEBSITE_MAX} characters")
    if any(c.isspace() or ord(c) < 0x20 or ord(c) == 0x7F for c in v) or "\\" in v:
        raise ValueError("website must be an http(s) URL")
    if "://" not in v and _BARE_HOST.match(v):
        v = f"https://{v}"
    try:
        parts = urlsplit(v)
        host = parts.hostname
    except ValueError:
        raise ValueError("website must be an http(s) URL") from None
    if parts.scheme.lower() not in {"http", "https"} or not host or "@" in parts.netloc:
        raise ValueError("website must be an http(s) URL")
    if len(v) > PROFILE_WEBSITE_MAX:
        raise ValueError(f"website must be at most {PROFILE_WEBSITE_MAX} characters")
    return v


class UpdateSettingsBody(BaseModel):
    profile_visibility: Optional[str] = Field(default=None, max_length=32)
    activity_status_visible: Optional[bool] = None
    notification_email: Optional[bool] = None
    notification_push: Optional[bool] = None
    notification_in_app: Optional[bool] = None
    theme: Optional[str] = Field(default=None, max_length=32)
    font_size: Optional[str] = Field(default=None, max_length=32)
    accent_color: Optional[str] = Field(default=None, max_length=64)
    # #72: Class Intel opt-out (user_settings.share_class_context, 0037)
    share_class_context: Optional[bool] = None
    # ADR 0028: third-party (PostHog) analytics opt-out
    # (user_settings.analytics_opt_out) — the student's own choice, written by
    # the Settings → Data switch only. Do Not Track / Global Privacy Control
    # are honoured per request and are deliberately NOT persisted here.
    analytics_opt_out: Optional[bool] = None


class EquipCosmeticBody(BaseModel):
    slot: str = Field(max_length=64)
    cosmetic_id: Optional[Id] = None


class SetFeaturedRoleBody(BaseModel):
    role_id: Optional[Id] = None


class SetFeaturedAchievementsBody(BaseModel):
    achievement_ids: List[Id] = Field(max_length=5)


class DeleteAccountBody(BaseModel):
    confirmation: str = Field(max_length=SHORT_TEXT_MAX)


class AvatarUploadResponse(BaseModel):
    avatar_url: str


class PublicProfileResponse(BaseModel):
    id: str
    name: str
    username: Optional[str] = None
    bio: Optional[str] = None
    location: Optional[str] = None
    website: Optional[str] = None
    avatar_url: Optional[str] = None
    created_at: Optional[str] = None
    roles: list = []
    featured_achievements: list = []
    equipped_cosmetics: dict = {}
    stats: dict = {}


class SettingsResponse(BaseModel):
    # display_name/username/bio/location/website were dropped from user_settings in
    # migration 0024 (now owned by user_profiles — one source of truth per field).
    user_id: Id
    profile_visibility: str = "public"
    activity_status_visible: bool = True
    notification_email: bool = True
    notification_push: bool = False
    notification_in_app: bool = True
    theme: str = "light"
    font_size: str = "medium"
    accent_color: Optional[str] = None


# ── Roles (Admin) ────────────────────────────────────────────────────────────

class CreateRoleBody(BaseModel):
    name: ShortText
    slug: ShortText
    color: str = Field(max_length=64)
    icon: Optional[Url] = None
    description: Optional[LongText] = None
    is_staff_assigned: bool = True
    is_earnable: bool = False
    display_priority: int = 0


class AssignRoleBody(BaseModel):
    user_id: Id
    role_id: Id


class RevokeRoleBody(BaseModel):
    user_id: Id
    role_id: Id


# ── Achievements (Admin) ─────────────────────────────────────────────────────

class CreateAchievementBody(BaseModel):
    name: ShortText
    slug: ShortText
    description: Optional[LongText] = None
    icon: Optional[Url] = None
    category: ShortText = "milestone"
    rarity: ShortText = "common"
    is_secret: bool = False


#: achievement_triggers.trigger_threshold: an INT column with a CHECK (>= 0,
#: achievement_triggers_trigger_threshold_check). A value outside it is a 422,
#: not a database error.
TriggerThreshold = Annotated[int, Field(ge=0, le=2_147_483_647)]


class CreateAchievementTriggerBody(BaseModel):
    achievement_id: Id
    trigger_type: ShortText
    trigger_threshold: TriggerThreshold


class GrantAchievementBody(BaseModel):
    user_id: Id
    achievement_id: Id


class UpdateAchievementTriggerBody(BaseModel):
    trigger_type: Optional[ShortText] = None
    trigger_threshold: Optional[TriggerThreshold] = None


class LinkAchievementCosmeticBody(BaseModel):
    achievement_id: Id
    cosmetic_id: Id


class LinkRoleCosmeticBody(BaseModel):
    role_id: Id
    cosmetic_id: Id


class AchievementIconBody(BaseModel):
    # A 5 MB image is ~6.7 M base64 characters; 8 M leaves room for a data-URL prefix.
    file_base64: str = Field(max_length=8_000_000)
    content_type: str = Field(max_length=100)


class CosmeticAssetBody(BaseModel):
    """An admin cosmetic image, uploaded through the backend (never the
    browser's anon key) before the cosmetic row that points at it exists.
    Capped like AchievementIconBody: the storage helper allows 5 MB."""
    file_base64: str = Field(max_length=8_000_000)
    content_type: str = Field(max_length=100)


class UpdateXpRuleBody(BaseModel):
    amount: Optional[int] = None
    enabled: Optional[bool] = None


# ── Cosmetics (Admin) ────────────────────────────────────────────────────────

class CreateCosmeticBody(BaseModel):
    type: ShortText
    name: ShortText
    slug: ShortText
    asset_url: Optional[Url] = None
    css_value: Optional[str] = Field(default=None, max_length=LONG_TEXT_MAX)
    rarity: ShortText = "common"
    unlock_source: Optional[ShortText] = None


# PATCH bodies for the admin catalog. Every field is optional; the route sends
# only the ones the client set (``model_dump(exclude_unset=True)``) to the
# service, which keeps its own allow-list and its "No valid fields" 400.

class UpdateRoleBody(BaseModel):
    name: Optional[ShortText] = None
    color: Optional[str] = Field(default=None, max_length=64)
    icon: Optional[Url] = None
    description: Optional[LongText] = None
    is_staff_assigned: Optional[bool] = None
    is_earnable: Optional[bool] = None
    display_priority: Optional[int] = Field(default=None, ge=-1_000_000, le=1_000_000)


class UpdateAchievementBody(BaseModel):
    name: Optional[ShortText] = None
    description: Optional[LongText] = None
    icon: Optional[Url] = None
    icon_url: Optional[Url] = None
    category: Optional[ShortText] = None
    rarity: Optional[ShortText] = None
    is_secret: Optional[bool] = None
    xp_reward: Optional[int] = Field(default=None, ge=0, le=1_000_000)
    sort_order: Optional[int] = Field(default=None, ge=-1_000_000, le=1_000_000)
    # The service answers anything but draft/live with its own 422.
    status: Optional[str] = Field(default=None, max_length=32)


class UpdateCosmeticBody(BaseModel):
    name: Optional[ShortText] = None
    asset_url: Optional[Url] = None
    css_value: Optional[str] = Field(default=None, max_length=LONG_TEXT_MAX)
    rarity: Optional[ShortText] = None
    unlock_source: Optional[ShortText] = None


# ── Gradebook ────────────────────────────────────────────────────────────────

# Enrollment / gradebook key on the abstract course_id + an optional `semester`
# (a term label, e.g. "Spring 2026"; default = current term). The route maps
# (course_id, semester) -> the user's enrollment via services.academics.
# `AssignmentType` is defined with the calendar bodies above.


class CategoryItem(BaseModel):
    id: Optional[Id] = None              # null on create
    name: ShortText
    weight: float = Field(ge=0, le=100)
    sort_order: int = 0
    drop_lowest: int = Field(default=0, ge=0)  # gradebook_categories.drop_lowest


class CreateCategoryBody(BaseModel):
    user_id: Id
    semester: Optional[ShortText] = None        # term label; default = current term
    name: ShortText
    weight: float = Field(ge=0, le=100)
    drop_lowest: int = Field(default=0, ge=0)


class BulkUpdateCategoriesBody(BaseModel):
    user_id: Id
    semester: Optional[ShortText] = None
    categories: list[CategoryItem] = Field(max_length=100)  # full replacement set


class CreateAssignmentBody(BaseModel):
    user_id: Id
    course_id: Id
    semester: Optional[ShortText] = None
    title: str = Field(max_length=500)
    category_id: Optional[Id] = None
    points_possible: Optional[float] = Field(default=None, gt=0)
    points_earned: Optional[float] = Field(default=None, ge=0)
    due_date: Optional[IsoDay] = None  # "" or null = no date (the route stores NULL)
    assignment_type: Optional[AssignmentType] = None
    notes: Optional[LongText] = None
    curve_class_mean: Optional[float] = Field(default=None, ge=0, le=1)
    curve_class_sd: Optional[float] = Field(default=None, ge=0, le=1)
    curve_avg_target: Optional[float] = Field(default=None, ge=0, le=1)
    curve_sd_delta: Optional[float] = Field(default=None, ge=0, le=1)


class UpdateAssignmentBody(BaseModel):
    user_id: Id
    title: Optional[str] = Field(default=None, max_length=500)
    category_id: Optional[Id] = None
    points_possible: Optional[float] = Field(default=None, gt=0)
    points_earned: Optional[float] = Field(default=None, ge=0)
    due_date: Optional[IsoDay] = None  # "" or null = no date (the route stores NULL)
    assignment_type: Optional[AssignmentType] = None
    notes: Optional[LongText] = None
    curve_class_mean: Optional[float] = Field(default=None, ge=0, le=1)
    curve_class_sd: Optional[float] = Field(default=None, ge=0, le=1)
    curve_avg_target: Optional[float] = Field(default=None, ge=0, le=1)
    curve_sd_delta: Optional[float] = Field(default=None, ge=0, le=1)


class CurveSettingsBody(BaseModel):
    user_id: Id
    curve_mode: Literal["raw", "curved"] = "raw"
    curve_avg_target: Optional[float] = Field(default=None, ge=0, le=1)
    curve_sd_delta: Optional[float] = Field(default=None, ge=0, le=1)


class LetterScaleTier(BaseModel):
    min: float = Field(ge=0, le=100)
    letter: str = Field(max_length=8)


class SetLetterScaleBody(BaseModel):
    user_id: Id
    semester: Optional[ShortText] = None
    scale: Optional[list[LetterScaleTier]] = Field(default=None, max_length=50)  # null clears the override


class SetCurveBody(BaseModel):
    """Per-enrollment bell-curve policy (enrollments.curve_*)."""
    user_id: Id
    semester: Optional[ShortText] = None
    curve_mode: Literal["raw", "curved"] = "raw"
    curve_avg_target: Optional[float] = None
    curve_sd_delta: Optional[float] = None


class SyllabusApplyBody(BaseModel):
    user_id: Id
    course_id: Id
    semester: Optional[ShortText] = None
    doc_id: Id
    categories: list[CategoryItem] = Field(max_length=100)
    assignments: list[dict] = Field(max_length=ASSIGNMENTS_PER_SAVE_MAX)            # uses the same shape as syllabus extraction

    @field_validator("assignments")
    @classmethod
    def _due_dates_are_days(cls, v: list[dict]) -> list[dict]:
        """The review step lets the student edit each date, and the rows go
        into a DATE column after the categories were already replaced: a date
        Postgres would refuse is a 422 here. Blank means no date. (An
        out-of-list `assignment_type` is the extraction's, not the student's:
        the write coerces it, `services/assignment_types.py`.)"""
        out = []
        for i, item in enumerate(v):
            due = item.get("due_date")
            if due is not None:
                if not isinstance(due, str) or len(due) > 64:
                    raise ValueError(f"assignments[{i}].due_date must be an ISO date (YYYY-MM-DD)")
                try:
                    due = iso_day(due) or None
                except ValueError as e:
                    raise ValueError(f"assignments[{i}].due_date {e}") from None
                item = {**item, "due_date": due}
            out.append(item)
        return out


# ── Newsletter & Allowlist (Admin) ──────────────────────────────────────────

class AllowlistEmailBody(BaseModel):
    """POST /api/admin/allowlist/{approve,revoke}. Lowercased and stripped the
    way the bulk path normalises (#757): the waitlist keeps emails as typed, so
    a raw spelling would miss (or twin) the row sign-in matches."""
    email: str

    @field_validator("email")
    @classmethod
    def _normalize(cls, v: str) -> str:
        email = (v or "").strip().lower()
        if not _email_shape_ok(email):
            raise ValueError("invalid email address")
        return email


# One address, no spaces, a dot in the domain. Deliberately loose (the waitlist
# signup already validated with EmailStr); it only has to stop pasted junk.
# Length-first and linear (services/email_shape.py).
def _email_shape_ok(email: str) -> bool:
    return is_email_shape(email, max_len=254, extra_forbidden=',;<>()"')
ALLOWLIST_BULK_MAX = 500


class AllowlistBulkBody(BaseModel):
    """POST /api/admin/allowlist/approve-bulk. Lowercased, stripped, deduped
    (first occurrence wins), 1..500 addresses."""
    emails: list[str] = Field(min_length=1, max_length=ALLOWLIST_BULK_MAX)

    @field_validator("emails")
    @classmethod
    def _normalize(cls, v: list[str]) -> list[str]:
        seen: dict[str, None] = {}
        bad: list[str] = []
        for raw in v:
            email = (raw or "").strip().lower()
            if not _email_shape_ok(email):
                bad.append(raw)
                continue
            seen.setdefault(email, None)
        if bad:
            raise ValueError(f"invalid email address(es): {', '.join(map(str, bad[:5]))}")
        if not seen:
            raise ValueError("at least one email is required")
        return list(seen)


EMAIL_AUDIENCES = (
    "waitlist_all",
    "waitlist_pending",
    "waitlist_approved_not_joined",
    "users_all",
)


class EmailBroadcastTestBody(BaseModel):
    subject: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=20000)

    @field_validator("subject", "body")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("must not be blank")
        return v

    @field_validator("subject")
    @classmethod
    def _one_line(cls, v: str) -> str:
        return " ".join(v.split())

    @field_validator("subject", "body")
    @classmethod
    def _known_variables(cls, v: str) -> str:
        # Never mail out literal {{braces}}: a typo'd variable is a 422.
        from services.email_variables import unknown_variables, unknown_variables_message
        unknown = unknown_variables(v)
        if unknown:
            raise ValueError(unknown_variables_message(unknown))
        return v


class EmailBroadcastPreviewBody(BaseModel):
    """A draft as it's being typed: blank is fine, it just previews empty."""
    subject: str = Field(default="", max_length=200)
    body: str = Field(default="", max_length=20000)


class EmailBroadcastBody(EmailBroadcastTestBody):
    audience: Literal[
        "waitlist_all",
        "waitlist_pending",
        "waitlist_approved_not_joined",
        "users_all",
    ]
