"""The E2E learning-loop tutor handler (PKG-07, PKG-13), its turn constants, the
activity trail and the session close (PKG-09).

`db/e2e_handler_constants.py` reads this file's SOURCE for the `E2E_LOOP_*`
strings the seed and the oracle need, so those stay plain string constants here.
"""

from __future__ import annotations

import json

from pydantic_ai.messages import (
    ModelRequest,
    ModelResponse,
    TextPart,
    ThinkingPart,
    ToolCallPart,
    ToolReturnPart,
    UserPromptPart,
)

from agents._providers import register_function_handler
from agents.e2e_handlers._common import _last_user_prompt_text, _structured_output
from learning.turn_shape import (
    ANSWER_VERDICT_LEADS,
    LOOP_PLAN_OPENER,
    LOOP_PROBE_OPENER,
    TurnTemplate,
    render_turn,
)

# ── Learning loop tutor (PKG-07) ───────────────────────────────────────────
#
# Served for ALL THREE tier slots (the loop route picks the slot per run; spec
# §3.5). The loop agent has no grader tool and this handler scripts no tool call
# (module rule: no tool calls, zero model-driven writes). Since the PKG-07
# unblock (S1) the agent's output is the STRUCTURED turn
# (learning.turn_shape.LoopTurnOut via PromptedOutput), so the handler answers
# with the turn's JSON as one text part — which the streamed seam replays as
# text deltas, exactly the shape stream_structured_turn parses. The turn passes
# the output validator at the TIGHTEST limits (a one-sentence body, H0/H1), so
# no E2E loop turn burns an output retry. E2E_LOOP_TUTOR_REPLY is the RENDERED
# turn (render_turn), the text the route persists and
# frontend/e2e/learn-loop.spec.ts (PKG-13) can assert. Keep in sync with
# tests/test_loop_tutor_agent.py and tests/test_e2e_function_handlers.py.
E2E_LOOP_TUTOR_TURN = {
    "key_idea": (
        "[e2e-function-model] A recursive function needs a base case it is "
        "guaranteed to reach."
    ),
    "body": "Try writing the base case for factorial before anything else.",
    "question": "Which input should stop the recursion?",
}
E2E_LOOP_TUTOR_REPLY = render_turn(E2E_LOOP_TUTOR_TURN)


# ── Learning loop tutor by phase (PKG-13) ──────────────────────────────────
#
# One handler, fixed turns keyed on the PHASE of the run: the hint turn, the
# feedback turn, the answer-check teach turn (spec §13 A121, below), and
# everything else (teach, a quiz-ask session's opener — a probe-phase opener
# is a template and runs no model) the PKG-07 turn above. The phase is read
# off THIS run's user prompt — the prefix
# services/loop/ assembles with agents.loop_tutor.phase_prefix — never off
# the history, where an earlier hint turn's prefix would answer a later teach
# turn with the hint reply. The pattern values are copied verbatim from
# agents/loop_tutor.py::_PHASE_RULES; tests/test_e2e_function_handlers.py pins
# that each is real prompt source, sits in its own phase's prefix only, and is
# absent from the system prompt. Every turn is valid at the tightest limits
# (H0, a one-sentence body, nothing given), so no E2E loop turn burns an output
# retry. The served text can differ from the *_REPLY render: at H0/H1 the route
# serves the key idea of a hint or a correct-verdict feedback from code, at H2
# the hint question, and a released feedback leads with "The answer: …"
# (services/loop/served.py::served_render / released_lead). Asserted verbatim by
# frontend/e2e/learn-loop.spec.ts. Keep in sync.
E2E_LOOP_PHASE_PATTERNS: dict[str, str] = {
    "hint": "the student asked for help with the check item below",
    "feedback": "the student has just submitted an answer to the check",
}
# The body and question reach the student verbatim at H0/H1 (the key idea is
# then code's); the journey asserts these two.
E2E_LOOP_HINT_BODY = "Reread the item and name the one thing it wants you to state."
E2E_LOOP_HINT_QUESTION = "What is the first thing you need before you can answer this?"
E2E_LOOP_HINT_TURN = {
    "key_idea": (
        "[e2e-function-model] Deterministic loop hint: start from what the check "
        "item asks for."
    ),
    "body": E2E_LOOP_HINT_BODY,
    "question": E2E_LOOP_HINT_QUESTION,
}
E2E_LOOP_HINT_REPLY = render_turn(E2E_LOOP_HINT_TURN)
E2E_LOOP_FEEDBACK_BODY = "Look at which part of the item your answer addressed."
E2E_LOOP_FEEDBACK_QUESTION = "How would you check that part yourself next time?"
E2E_LOOP_FEEDBACK_TURN = {
    "key_idea": (
        "[e2e-function-model] Deterministic loop feedback: compare your answer "
        "with what the check item asks for."
    ),
    "body": E2E_LOOP_FEEDBACK_BODY,
    "question": E2E_LOOP_FEEDBACK_QUESTION,
}
E2E_LOOP_FEEDBACK_REPLY = render_turn(E2E_LOOP_FEEDBACK_TURN)

# The seeded loop check items (db/seed_local_rich.py::seed_learning_loop imports
# these). Every item's PLAINTEXT prompt starts with E2E_LOOP_PROBE_PROMPT (the
# journey asserts the probe card and the check pose show it); the reference
# closes with "Final answer: <E2E_LOOP_FINAL_ANSWER>." (spec §13 A34: the final
# answer is copied verbatim from the reference and never printed by the
# prompt). The E2E grader above grades on E2E_GRADER_CORRECT_TOKEN anywhere in
# its message, which quotes the prompt AND the reference — so neither may hold
# the token, or every answer (a wrong one, an idk) would be graded correct.
E2E_LOOP_PROBE_PROMPT = (
    "[e2e-loop] Check item: type the e2e grader's correct token to be marked correct."
)
E2E_LOOP_FINAL_ANSWER = "the kilo sentinel phrase"
E2E_LOOP_REFERENCE = (
    "A seeded loop item is closed by its fixed sentinel wording. "
    f"Final answer: {E2E_LOOP_FINAL_ANSWER}."
)


# ── Spec §13 A121: the turn template's loop constants ──────────────────────
#
# On by default: the probe-phase session opener is a TEMPLATE (no model run, no
# teaching, no question) — learn-loop.spec.ts asserts it on the check-in card —
# and a teach turn that poses the concept's check is served WITHOUT the question
# the model wrote (E2E_LOOP_CHECK_POSING_REPLY: the PKG-07 turn, question
# dropped). With the `loop_tutor_v2` flag on, a teach turn answering the
# student's reply to the tutor's own question carries the [ANSWER CHECK] line
# (agents/loop_tutor.py::ANSWER_CHECK_LINE; the pattern is copied from it and
# pinned by tests/test_e2e_function_handlers.py), and its turn must fill
# answer_verdict: the seam judges a reply carrying E2E_LOOP_CHAT_ANSWER_TOKEN
# correct and any other reply not_an_answer (a follow-up question, say), so the
# quiz "Ask about this" follow-up still gets the plain teach reply. A correct
# verdict is served as its plain line first, with no "Key idea:" label; a turn
# that also poses a check drops its question (services/loop/served.py::
# served_render) — E2E_LOOP_ANSWER_REPLY. Flag off, no prefix carries the
# pattern, so the seam never answers with a verdict.
E2E_LOOP_PROBE_OPENER = LOOP_PROBE_OPENER
E2E_LOOP_PLAN_OPENER = LOOP_PLAN_OPENER
E2E_LOOP_CHECK_POSING_REPLY = render_turn(E2E_LOOP_TUTOR_TURN, TurnTemplate(question=False))
E2E_LOOP_ANSWER_CHECK_PATTERN = "Your previous turn ended with a question, and the student's"
E2E_LOOP_CHAT_ANSWER_TOKEN = "E2E_CHAT_ANSWER_RIGHT"
E2E_LOOP_ANSWER_LEAD = ANSWER_VERDICT_LEADS["correct"]
E2E_LOOP_ANSWER_TURN = {"answer_verdict": "correct", **E2E_LOOP_TUTOR_TURN}
E2E_LOOP_NOT_AN_ANSWER_TURN = {"answer_verdict": "not_an_answer", **E2E_LOOP_TUTOR_TURN}
#: The answer-check turn as served when it also poses the concept's next check
#: (the flag-on journey's second teach turn): the verdict line, the key idea
#: unlabelled, the body — and no question.
E2E_LOOP_ANSWER_REPLY = render_turn(
    E2E_LOOP_ANSWER_TURN, TurnTemplate(label=True, question=False, answer_check=True)
)


# ── Spec §13 A138 / A139: the teach-phase prompts' loop constants ───────────
#
# Flag-on prompt paths only (`segment_prequestion`, `self_explanation_prompts`);
# no flag-off prefix carries either pattern, so every flag-off E2E reply above
# is unchanged. The patterns are copied from agents/loop_tutor.py's
# PREQUESTION_LINE and SELF_EXPLAIN_ACK_LINE (tests/test_e2e_function_handlers.py
# pins that each is real prompt source and sits only in its own prefix).
#   • A138: the teach turn that explains an answered prequestion — code serves
#     the answer above it ("The answer: …", learning/prequestion.answer_lead),
#     then this turn (E2E_LOOP_PREQUESTION_REPLY, labelled as any default teach
#     turn is). The seeded prequestion items (scripts/seed_learning_teach_prompts.py)
#     are multiple choice with B correct, and B is their OWN sentinel,
#     E2E_LOOP_PREQUESTION_ANSWER — never E2E_LOOP_FINAL_ANSWER, so the
#     learn_loop oracle tells a prequestion's release from a check's (review
#     fix: one shared sentinel let the first answered prequestion count as a
#     release of every check's answer).
#   • A139: the first model turn after a self-explanation reply opens its body
#     with an acknowledgement — the phase's own turn with its body replaced by
#     E2E_LOOP_SELF_EXPLAIN_ACK_BODY. The prompts themselves are code's text
#     (learning/self_explain.py), never the model's.
E2E_LOOP_PREQUESTION_PATTERN = "Before any teaching on this concept the student was asked the"
E2E_LOOP_PREQUESTION_TURN = {
    "key_idea": (
        "[e2e-function-model] Deterministic prequestion explanation: the answer rests "
        "on the one idea the question tests."
    ),
    "body": "Set your guess beside the answer above and find where they part.",
    "question": "What would you check first on a question like this next time?",
}
E2E_LOOP_PREQUESTION_REPLY = render_turn(E2E_LOOP_PREQUESTION_TURN)
E2E_LOOP_PREQUESTION_ANSWER = "the papa sentinel phrase"
E2E_LOOP_SELF_EXPLAIN_ACK_PATTERN = "The student has answered your last 'why' question"
E2E_LOOP_SELF_EXPLAIN_ACK_BODY = "Thanks for putting that step into your own words."


# ── The Tutor's activity trail (docs/design/tutor-activity-trail.md) ───────
#
# A student message carrying E2E_ACTIVITY_TOKEN makes the loop tutor's first
# request of that run reason (E2E_ACTIVITY_THINKING, a ThinkingPart) and call
# its `search_course_materials` read tool once (E2E_ACTIVITY_QUERY); the
# request after the tool round answers with the ordinary turn above. So the
# trail is deterministic: "Thought for 1s" (its text the constant) and
# "Searched your course files" over the seeded student's documents in the
# chat's course. Only on that token: every other E2E turn is one request, as
# before. frontend/e2e/tutor-activity.spec.ts asserts it; keep in sync with
# tests/test_e2e_function_handlers.py.
E2E_ACTIVITY_TOKEN = "E2E_ACTIVITY"
E2E_ACTIVITY_THINKING = (
    "[e2e-function-model] The student asks about recursion; their course files come first."
)
E2E_ACTIVITY_QUERY = "recursion base case"
E2E_ACTIVITY_TOOL = "search_course_materials"

# A student message carrying Library files (the composer's "+",
# services/tutor_attachments.py): the attached files' block opens with this
# header (copied from ATTACHED_HEADER; tests/test_e2e_function_handlers.py
# pins it), and the turn's body says the file was read. Function mode has no
# embeddings, so the block is each file's own text (the fallback), and the
# turn's trail carries "Read your attached files". frontend/e2e/tutor-attach.spec.ts.
E2E_ATTACHED_PATTERN = "FILES THE STUDENT ATTACHED TO THIS MESSAGE"
E2E_ATTACHED_BODY = "I read the file you attached before answering."


def _tool_returned_this_run(messages) -> bool:
    """True once this run (the messages after its last user prompt) has a tool result."""
    start = 0
    for i in range(len(messages) - 1, -1, -1):
        m = messages[i]
        if isinstance(m, ModelRequest) and any(isinstance(p, UserPromptPart) for p in m.parts):
            start = i
            break
    return any(
        isinstance(m, ModelRequest) and any(isinstance(p, ToolReturnPart) for p in m.parts)
        for m in messages[start:]
    )


def _activity_request(messages, info, prompt: str) -> ModelResponse | None:
    """The activity token's first request: think, then search the course files."""
    offered = {t.name for t in (getattr(info, "function_tools", None) or [])}
    if E2E_ACTIVITY_TOKEN not in prompt or E2E_ACTIVITY_TOOL not in offered:
        return None
    if _tool_returned_this_run(messages):
        return None
    return ModelResponse(parts=[
        ThinkingPart(content=E2E_ACTIVITY_THINKING),
        ToolCallPart(
            tool_name=E2E_ACTIVITY_TOOL,
            args={"query": E2E_ACTIVITY_QUERY},
            tool_call_id="e2e-activity-search",
        ),
    ])


def _loop_tutor_handler(messages, info) -> ModelResponse:
    prompt = _last_user_prompt_text(messages)
    if (activity := _activity_request(messages, info, prompt)) is not None:
        return activity
    if E2E_LOOP_PHASE_PATTERNS["hint"] in prompt:
        turn = E2E_LOOP_HINT_TURN
    elif E2E_LOOP_PHASE_PATTERNS["feedback"] in prompt:
        turn = E2E_LOOP_FEEDBACK_TURN
    elif E2E_LOOP_ANSWER_CHECK_PATTERN in prompt:
        turn = (
            E2E_LOOP_ANSWER_TURN
            if E2E_LOOP_CHAT_ANSWER_TOKEN in prompt
            else E2E_LOOP_NOT_AN_ANSWER_TURN
        )
    elif E2E_LOOP_PREQUESTION_PATTERN in prompt:
        turn = E2E_LOOP_PREQUESTION_TURN
    else:
        turn = E2E_LOOP_TUTOR_TURN
    if E2E_LOOP_SELF_EXPLAIN_ACK_PATTERN in prompt:
        turn = {**turn, "body": E2E_LOOP_SELF_EXPLAIN_ACK_BODY}
    elif E2E_ATTACHED_PATTERN in prompt:
        turn = {**turn, "body": E2E_ATTACHED_BODY}
    return ModelResponse(parts=[TextPart(content=json.dumps(turn))])


# One handler for the three tier slots (spec §13 A15): the tier is chosen in
# code per run, so the scripted reply never depends on it.
for _slot in ("loop_tutor_lite", "loop_tutor", "loop_tutor_deep"):
    register_function_handler(_slot, _loop_tutor_handler)


# ── Session close (PKG-09) ─────────────────────────────────────────────────
# The close agent runs on POST /api/learn/loop/close and the loop end_session
# when the session has evidence (spec §13 A25). Its structured output passes
# agents.session_close.served_close unchanged: one question, an "If …, then …"
# plan, no key it was not given. PKG-13's journey asserts E2E_CLOSE_IF_THEN in
# the rendered close. Keep in sync with tests/test_e2e_function_handlers.py.
E2E_CLOSE_SUMMARY = (
    "[e2e-function-model] Deterministic session close: the student checked "
    "recursion base cases and moved from unsure to mostly sure; the off-by-one "
    "boundary is still open."
)
E2E_CLOSE_SELF_EVAL = (
    "[e2e-function-model] Which step of the base-case argument were you least sure of?"
)
E2E_CLOSE_IF_THEN = (
    "If the next session opens with a recursion check, then write the base case "
    "before the recursive step."
)
E2E_CLOSE_MISCONCEPTIONS: list[str] = []

register_function_handler(
    "session_close",
    _structured_output({
        "summary": E2E_CLOSE_SUMMARY,
        "self_eval_prompt": E2E_CLOSE_SELF_EVAL,
        "if_then_plan": E2E_CLOSE_IF_THEN,
        "open_misconception_keys": E2E_CLOSE_MISCONCEPTIONS,
    }),
)


# ── the screenshot record (agents/screenshot_note.py) ───────────────────
#
# Written once per upload, and what every turn AFTER the owning one reads in
# place of the picture. It lives beside the tutor handlers because that is
# whose memory it becomes.
#
# The constant continues the upload fixture's gradient-descent theme so a
# screenshot sent in a seeded session reads coherently. Asserted by
# tests/test_e2e_function_handlers.py and frontend/e2e/learn-screenshots.spec.ts;
# keep the three in sync.
E2E_SCREENSHOT_NOTE = (
    "[e2e-function-model] Deterministic screenshot record: a worked gradient "
    "descent problem. The page reads \"Compute the update for w after one step "
    "with learning rate 0.1\", and the student has written the update rule "
    "under it, with the final line circled."
)


def _screenshot_note_handler(messages, info) -> ModelResponse:
    return ModelResponse(parts=[TextPart(content=E2E_SCREENSHOT_NOTE)])


register_function_handler("screenshot_note", _screenshot_note_handler)
