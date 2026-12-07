"""Quiz selector configuration — the single source of truth (#540 A2).

Both the Pydantic request model (`models.GenerateQuizBody`) and the
`GET /api/quiz/config` endpoint read these constants, so the client can
build its selectors from the endpoint and never again offer a value the
route rejects (the pre-#540 UI offered "15 questions" against a le=10
cap, and an "Adaptive" difficulty the route 400'd).

Standalone constants module: no imports from models/routes/services so
it can be imported from anywhere without cycles.
"""
import logging
import os

logger = logging.getLogger(__name__)


def _positive_int_env(name: str, default: int) -> int:
    """A deployment override for one guard constant, read at import.

    Deliberately fail-SAFE rather than fail-fast: an unparseable or
    non-positive value falls back to the shipped default (the conservative
    one) with a warning, so a stray env var cannot boot the app with a
    disabled guard — or refuse to boot at all. Read once at import time,
    which is also when `routes/quiz.py` binds the value, so a mid-process
    `os.environ` change has no effect.
    """
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        value = int(raw.strip())
    except ValueError:
        logger.warning(
            "quiz_config: %s=%r is not an integer — using the default %d",
            name, raw, default,
        )
        return default
    if value <= 0:
        logger.warning(
            "quiz_config: %s=%d is not positive — using the default %d",
            name, value, default,
        )
        return default
    return value


QUIZ_MIN_QUESTIONS = 1

# The cap is a Gemini structured-output constraint before it is a product
# choice. Measured 2026-08-12 (#540 A2, scripts/bench_quiz_question_cap.py):
# on gemini-2.5-flash-lite a 10-question schema serves at ~5.1s median
# (~260 in / ~1500 out tokens), while 15- and 20-question schemas are
# REJECTED outright — HTTP 400 INVALID_ARGUMENT "too many states for
# serving" — before any generation happens. 10 is therefore the hard
# ceiling for a single structured call on the quiz task's model tier;
# raising it requires a model-tier change or batched generation, which is
# #537 revamp scope. Since 2026-10-19 the cap is no longer declared in the
# schema Gemini compiles (nested array bounds 400'd live after #726): it is
# `agents.quiz.MAX_QUESTIONS`, clipped after the call, and must equal this.
QUIZ_MAX_QUESTIONS = 10

# One quiz over several concepts (spec 8.7, flag `quiz_multi_concept`): how
# many `GenerateQuizBody.concept_node_ids` may name. Not in the config
# payload: no selector offers it, the caller (Graph Mode's lasso) sends the
# concepts the student circled.
QUIZ_MULTI_MIN_CONCEPTS = 2
QUIZ_MULTI_MAX_CONCEPTS = 6

# The selector values the product offers (config endpoint → client).
# Must all sit within [QUIZ_MIN_QUESTIONS, QUIZ_MAX_QUESTIONS].
QUIZ_NUM_QUESTION_OPTIONS = (3, 5, 10)

# Concrete difficulties — what the agent can emit per question and what
# quiz_attempts.difficulty accepted before the adaptive migration.
CONCRETE_DIFFICULTIES = ("easy", "medium", "hard")

# Request-side difficulties: 'adaptive' asks the agent to pick the
# per-question mix itself (A1); the response reports what it chose via
# `resolved_difficulty`.
REQUESTED_DIFFICULTIES = CONCRETE_DIFFICULTIES + ("adaptive",)

# Selectable question formats. "mixed" chooses subject-appropriate concrete
# types; it never appears as an individual question's type.
QUIZ_QUESTION_TYPES = ("multiple_choice", "short_answer", "numeric", "symbolic", "mixed")

# ── Mastery model ───────────────────────────────────────────────────────────
#
# PKG-14b (spec §11.2): the flat per-item delta model (#543 E1) is gone. A
# quiz moves mastery ONLY through graded evidence — one `mc` Evidence per
# question through services/graph_service.py::apply_graph_update (BKT, spec
# §3.1) — for every student, kill switch or not. docs/quiz-mastery-model.md
# records the options #543 weighed.


def mastery_event_type(score: int, total: int) -> str:
    """E7: the categorical reading of a graded score, namespaced by producer.

    `node_mastery_events.event_type` has two independent writers and no
    CHECK constraint — the quiz submit and the tutor's `update_mastery_tool`
    (tutor_interaction / tutor_correction / tutor_quiz) — so an unprefixed
    "quiz" or "correct" would leave the column carrying two disjoint
    vocabularies with no way to tell which producer wrote a given row.
    """
    score_ratio = score / total if total > 0 else 0.0
    if score_ratio >= 0.7:
        return "quiz_correct"
    if score_ratio >= 0.4:
        return "quiz_partial"
    return "quiz_confusion"


# ── Cost + abuse guards (#544 F1/F2) ────────────────────────────────────────
#
# Generation is an unbounded LLM call behind a button: before #544 nothing
# stopped a held-down key or a scripted loop from spending real money.
#
# The rate limit is sized for a human: a student comparing difficulties or
# retaking a concept might legitimately generate a handful of quizzes in a
# few minutes; nobody legitimately generates 10 in one.
#
# Both are env-overridable (#537) for one reason: `request_limits._rate_state`
# is a module-level dict, so a whole Playwright run — every spec, every
# worker-shared window — spends ONE 8-per-300s budget that only a backend
# restart clears. The redesigned quiz lane needs ~20 real generations, and a
# function-mode generation costs nothing, so the E2E stacks raise the limit
# (scripts/e2e-up.sh, .github/workflows/e2e.yml). Production sets neither and
# keeps the defaults below.
QUIZ_GENERATE_RATE_LIMIT = _positive_int_env("QUIZ_GENERATE_RATE_LIMIT", 8)
QUIZ_GENERATE_RATE_WINDOW_SEC = _positive_int_env(
    "QUIZ_GENERATE_RATE_WINDOW_SEC", 300,   # 5 minutes
)

# Daily per-user LLM spend ceiling. The SPEND it measures is cross-feature
# (llm_usage records every agent call, not just quiz ones), but the ceiling
# is only ENFORCED on quiz generation — the one unbounded LLM call behind a
# button. Other entry points stay unguarded for now; moving this into a
# shared guard is its own piece of work, not something to imply here.
# A generation on the default flash-lite tier costs well under a cent, so
# this is ~2 orders of magnitude above any real study day — it exists to
# bound a runaway, not to ration normal use. Deliberately fail-OPEN: if the
# usage read errors we serve the quiz rather than denying every student.
QUIZ_DAILY_SPEND_CAP_USD = 2.00

# Wall-clock ceiling on one generation (agent run incl. its tool calls).
# Past this the student is staring at a spinner and would rather be told to
# try again; the request also stops holding a worker slot. Under the item
# gates (learning-loop spec §13 A145) the checks on a run's questions share
# that run's bound (#866 Z13, generation.py `_time_left`).
QUIZ_GENERATION_TIMEOUT_SEC = 90


# ── Generation honesty (#543 E2) ────────────────────────────────────────────
#
# Questions whose correct_answer doesn't match an option verbatim (or that
# repeat one, or fail an A145 item gate) are dropped
# (routes/quiz.py::_agent_question_to_wire). When a drop leaves the quiz short
# of the count asked for, one bounded top-up run refills it — bounded because
# a retry loop on a drifting model burns tokens without converging. (The old
# 1/3 drop ratio served a one-drop quiz short: "5 questions", then 4.)
QUIZ_TOPUP_MAX_RETRIES = 1


# #542 D2: an in-progress attempt older than this is considered abandoned
# (derived status + the lazy per-user sweep that stamps abandoned_at).
# 24h: a quiz is a single sitting — anything paused across a day is not
# coming back, and the resume endpoint stops offering it. Deliberately
# generous vs. a session-length TTL so a student who steps away mid-quiz
# for hours can still resume.
QUIZ_ATTEMPT_ABANDON_TTL_HOURS = 24


def quiz_config_payload() -> dict:
    """The GET /api/quiz/config response body."""
    return {
        "num_questions": {
            "min": QUIZ_MIN_QUESTIONS,
            "max": QUIZ_MAX_QUESTIONS,
            "options": list(QUIZ_NUM_QUESTION_OPTIONS),
        },
        "difficulties": list(REQUESTED_DIFFICULTIES),
        "question_types": list(QUIZ_QUESTION_TYPES),
    }
