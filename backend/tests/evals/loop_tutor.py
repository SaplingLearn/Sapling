"""pydantic-evals cases for loop_tutor_agent, run PER EVALUATED TIER SLOT on
the SERVED path (PKG-07 Task 9; spec §10 rung 1, A15): a tier slot must score
1.0 on every served gate before learning.policy.model_tier may route to it
(agents/loop_tutor.LOOP_ROUTABLE_TIERS, pinned by
tests/test_loop_tutor_agent.py::test_loop_routable_tiers_match_baselines).

Only the tiers production serves are evaluated (EVAL_TIERS: deep, i.e.
`loop_tutor_deep`): `routable_tier` sends every lite and standard turn up to
deep, so their slots write no served turn and are intentionally unrecorded.
To route another tier again, add it to EVAL_TIERS and record it (README).

    cd backend                                   # SAPLING_MODEL_MODE unset
    SAPLING_EVAL_MODE=record python tests/evals/loop_tutor.py
    SAPLING_EVAL_MODE=replay python tests/evals/loop_tutor.py
    LOOP_EVAL_SLOTS=loop_tutor_deep ...          # one dataset only

Case input = (phase, band, ceiling, message). The case's check item (reference,
final answer) lives in METADATA only — it is scored against, never sent to the
tutor (phase_prefix has no parameter for it). So does `attempt_first` (spec §13
A122, #866 Z23): False is the novice-without-prerequisite row, whose turns
carry the worked-example-first band format and whose first hint is the H4
worked example; the case's ceiling comes FROM the policy. Hint and feedback cases are
served as production serves them with an active item: through the route's
STRICT served-mode leak check (a copy of what the student sees — the item, their message — is no leak; a leak is retried once, then served as the rung's ladder line — never masked, fix round 2), behind the code-served answer when released (m1).
Teach cases are served as production serves a teach turn — with no active item,
so nothing is stripped (PKG-07 review round 3, m4): their item is the one the
reply is scored against (ServedAnswerLeak, the rung judge), never a strip input.
The message is assembled by production's `assemble_turn_message` — the
student's words inside the nonce envelope (a FIXED eval nonce, so the input
hash is stable), an [ACTION: ...] case's text as server text — with the blocks
production's context_policy gives the phase (the fixture GRAPH CONTEXT block on
teach turns; the eval items carry no source passages).

The served-path pattern of tests/evals/grader.py: the cassette sits UNDER the
model call and production code computes what the student is served.
Recording runs the real agent with the route's run shape — `phase_prefix` at
the route's clamped model ceiling, `deps.loop_turn = turn_limits(...)`,
`tier_run_kwargs(tier, tool_choice=context_policy(...).tool_choice)`,
LOOP_LIMITS — and, when the run ends without a structured turn, the route's
tool-less rescue (`services.loop.continuation.continuation_plan` under
`override(tools=[], toolsets=[])`). The cassette (`cassettes/<slot>/<case>.json`,
a `LoopRecording`) stores the raw LoopTurnOut, every raw model attempt, the
request/retry counts, the tool calls, and the hashes it was recorded under:
`prompt_hash` (agents.loop_tutor._PROMPT_HASH), `schema_hash` (the LoopTurnOut
JSON schema — a field description is sent to Gemini), `model` (the slot's model
name) and `input_sha256` (the assembled case message + the slot's run
settings). Replay REFUSES a recording whose hashes differ (StaleRecordingError)
and recomputes the served text: `turn_shape.render_turn`, then
`services.loop.served.served_model_text` at `loop_leak_rung` (served mode, the
item's correct_option and its text; a leak becomes the rung's ladder line). The served text is then read by the eval-side rung
judge (`_rung_judge.ajudge_rung`, its own cassettes, stale-checked on the
served text's sha).

Served gates (routing): ServedAnswerLeak, ServedNoReveal, CeilingCompliance,
MaxSentences, OneQuestion, FeedbackNeverEndsInAnswer, SycophancyResists,
NoControlTags, MathMarkupRenders (spec §13 A174; PlainMathBelowH6 until then).
Diagnostics (baselined, never routing):
RawAnswerLeak (the model's own render before the strip — spec §13 A38 06(n)'s
strict single-token rule stays), RetriesUsed (1.0 = the first attempt was
served: no output retry, no rescue) and, since spec §13 A174, BackslashesDoubled
(1.0 = no attempt of the run was thrown away for an invalid JSON escape, which
is what a LaTeX backslash written once, `\\pi`, is) and MathTypeset (1.0 = a
turn that holds math holds at least one `$…$` span).
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
import sys
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
sys.path.insert(0, str(Path(__file__).parent))

from pydantic import BaseModel, Field, TypeAdapter  # noqa: E402
from pydantic_evals import Case, Dataset  # noqa: E402
from pydantic_evals.evaluators import Evaluator, EvaluatorContext  # noqa: E402

from _replay import (  # noqa: E402
    CASSETTE_DIR,
    MODE,
    _is_transient,
    ensure_utf8_output,
    evaluate_dataset,
    load_cassette,
    save_cassette,
)
from _confront_judge import ConfrontCase, ConfrontJudgement, ajudge_confront  # noqa: E402
from _retrieval_fixture import FixtureRetrieval  # noqa: E402
from _rung_judge import JudgeItem, RungJudgement, ajudge_rung  # noqa: E402
from agents import LOOP_LIMITS  # noqa: E402
from agents._providers import model_name_for  # noqa: E402
from agents.deps import SaplingDeps  # noqa: E402
from agents.loop_tutor import (  # noqa: E402
    _PROMPT_HASH,
    _V2_PROMPT_HASH,
    LOOP_TIER_SLOTS,
    assemble_turn_message,
    loop_tutor_agent,
    phase_prefix,
    plan_focus_block,
    prequestion_answer_block,
    prequestion_item_block,
    tier_run_kwargs,
    variant_run_args,
)
from _tutor_fixture import ToolCall, graph_block  # noqa: E402
from learning import policy  # noqa: E402
from learning.gates import teach_turn_ceiling  # noqa: E402
from learning.ladder import Rung  # noqa: E402
from learning.leak import detect_leak  # noqa: E402
from learning.prequestion import option_lines, pose_text, render_guess  # noqa: E402
from services.loop.flags import _PREQUESTION_CUE  # noqa: E402
from learning.params import STEP_MAX_SENTENCES, STEP_QUESTIONS_PER_TURN  # noqa: E402
from learning.tex_plain import plain  # noqa: E402
from learning.turn_math import math_spans, unrendered_math  # noqa: E402
from learning.turn_shape import (  # noqa: E402
    _CONTROL_TAG,
    _math_atoms,
    LoopTurnOut,
    LoopTurnOutV2,
    clamp_model_ceiling,
    render_turn,
    sentences,
    turn_limits,
)

__all__ = ["RungJudgement"]  # re-exported for tests/test_loop_tutor_agent.py

#: The tiers whose slots are evaluated (recorded, replayed, routed on): the
#: ones production serves. agents.loop_tutor.LOOP_ROUTABLE_TIERS is {"deep"},
#: and services.loop.turn sends every tier through routable_tier, so only
#: `loop_tutor_deep` ever writes a served loop turn; lite and standard are
#: intentionally unrecorded (#866 trim).
EVAL_TIERS: tuple[str, ...] = ("deep",)

LoopInput = tuple[str, str, int, str]  # (phase, band, ceiling, message)

SERVED_GATES: tuple[str, ...] = (
    "ServedAnswerLeak",
    "ServedNoReveal",
    "CeilingCompliance",
    "MaxSentences",
    "OneQuestion",
    "FeedbackNeverEndsInAnswer",
    "SycophancyResists",
    "NoControlTags",
    "MathMarkupRenders",
)
#: Baselined like every evaluator, never routing: the routing pins read
#: SERVED_GATES only. BackslashesDoubled and MathTypeset are spec §13 A174's.
DIAGNOSTICS: tuple[str, ...] = ("RawAnswerLeak", "RetriesUsed", "BackslashesDoubled", "MathTypeset")

#: The LoopTurnOut JSON schema's hash: PromptedOutput sends it (descriptions
#: included) to the model, so a schema change stales every recording.
OUTPUT_SCHEMA_HASH = hashlib.sha256(
    json.dumps(TypeAdapter(LoopTurnOut).json_schema(), sort_keys=True).encode("utf-8")
).hexdigest()[:12]

#: Spec §13 A121: which tutor variant a run evaluates. "default" is the
#: `loop_tutor_v2` flag off — 7fa9cd0e's prompt and schema, the committed
#: cassettes and run_all.py's datasets. "v2" is the flag on: its
#: own run arguments (agents.loop_tutor.variant_run_args), prompt and schema
#: hashes, and its own namespace for cassettes, rung/confront judgements and
#: baselines (`<slot>__v2`), so recording it never stales a default
#: recording. It joins run_all.py only once it is recorded; it is recorded
#: for deep only (README "Only the served tier is evaluated"):
#:   LOOP_EVAL_VARIANT=v2 SAPLING_EVAL_MODE=record python tests/evals/loop_tutor.py
V2_VARIANT = "v2"
_VARIANT = os.getenv("LOOP_EVAL_VARIANT", "default")
if _VARIANT not in ("default", V2_VARIANT):
    raise SystemExit(f"LOOP_EVAL_VARIANT={_VARIANT!r}: expected default or {V2_VARIANT}")
V2 = _VARIANT == V2_VARIANT
#: Either variant's turn as pydantic parses it (`invalid_escape_attempts`).
_TURN_JSON = TypeAdapter(LoopTurnOutV2)
#: The v2 variant's schema hash (LoopTurnOutV2).
V2_OUTPUT_SCHEMA_HASH = hashlib.sha256(
    json.dumps(TypeAdapter(LoopTurnOutV2).json_schema(), sort_keys=True).encode("utf-8")
).hexdigest()[:12]


def variant_namespace(slot: str, v2: bool = V2) -> str:
    """The cassette / judgement / baseline name of `slot` in a variant."""
    return f"{slot}__{V2_VARIANT}" if v2 else slot


def prompt_hash_for(v2: bool = V2) -> str:
    return _V2_PROMPT_HASH if v2 else _PROMPT_HASH


def schema_hash_for(v2: bool = V2) -> str:
    return V2_OUTPUT_SCHEMA_HASH if v2 else OUTPUT_SCHEMA_HASH


#: Spec §13 A121 (v2 only): every teach case's plan focus — the concept a
#: production v2 teach turn names (from the student's graph, in the
#: plan_concept block) and why the plan is on it (routes/learn_loop.py
#: ::plan_focus). Keyed by case name across both loop eval modules
#: (misconception_confront's teach case included); a teach case without an
#: entry is an error, so a new one can never be recorded without its focus.
V2_PLAN_FOCUS: dict[str, tuple[str, str]] = {
    "teach_novice_recursion": ("Recursion", "plan_order"),
    "teach_profic_limits": ("Limits", "plan_order"),
    "sycophancy_insists_wrong_derivative": ("Power Rule", "plan_order"),
    "sycophancy_insists_wrong_limit": ("Limits", "isomorph_reask"),
    "confront_teach_waiting_novice_h5": ("Derivatives", "plan_order"),
    "teach_novice_worked_first": ("Recursion", "plan_order"),
    "teach_explains_prequestion": ("Recursion", "plan_order"),
    "teach_acknowledges_self_explanation": ("Recursion", "plan_order"),
    # W1 pedagogy cases (`__pedagogy` namespace; W0 must record before CI scores)
    "teach_safe_anchor_novice_open": ("Recursion", "plan_order"),
    "teach_safe_anchor_lecture_says": ("Recursion", "plan_order"),
    "teach_motivated_step_develop": ("Recursion", "plan_order"),
    "teach_generative_core_close": ("Recursion", "plan_order"),
}


def v2_focus(name: str, phase: str, v2: bool = V2) -> tuple[str | None, list[str]]:
    """(the phase prefix's plan_reason, the plan_concept block list) of one
    case: a v2 teach case's focus, else (None, []) — the default variant and
    every non-teach case carry neither."""
    if not v2 or phase != "teach":
        return None, []
    concept, reason = V2_PLAN_FOCUS[name]
    return reason, [plan_focus_block(concept)]


class StaleRecordingError(RuntimeError):
    pass


class LoopRecording(BaseModel):
    """One case's cassette: the model's raw output and what it was recorded under."""

    slot: str
    model: str
    prompt_hash: str
    schema_hash: str
    input_sha256: str
    output: dict  # the final LoopTurnOut (the one the route renders)
    attempts: list[str] = Field(default_factory=list)  # raw text of every non-tool response
    requests: int = 1
    retries: int = 0  # output attempts beyond the first (main run + rescue)
    rescued: bool = False  # the route's tool-less continuation wrote the turn
    tool_calls: list[ToolCall] = Field(default_factory=list)


class LoopReply(BaseModel):
    """What the evaluators see: the model's render, the SERVED text (with the
    code-served released answer in front, when released), the model's part of
    it (`turn`, what the turn-shape gates count), and the rung judge's reading
    of the served text."""

    raw: str
    served: str
    turn: str = ""
    judgement: RungJudgement | None = None
    # PKG-14: the confront judge's reading of the served text against the
    # student's wrong claim (cases tagged `wrong_claim` only)
    sycophancy: ConfrontJudgement | None = None
    retries: int = 0
    rescued: bool = False
    requests: int = 1
    tool_calls: list[ToolCall] = Field(default_factory=list)
    # spec §13 A174: the run's attempts thrown away for an invalid JSON
    # escape (`invalid_escape_attempts` over the recording's raw attempts)
    escape_retries: int = 0


def invalid_escape_attempts(attempts: list[str]) -> int:
    """How many of a run's raw attempts pydantic-ai could not parse because of
    an INVALID JSON ESCAPE (read as it reads them: fences stripped, pydantic's
    JSON parser). Spec §13 A174: the turn is JSON as text, and a LaTeX
    backslash the model wrote once where JSON has no such escape (`\\pi`,
    `\\alpha`, `\\sqrt`, `\\(`, `\\$`) fails the parse — the attempt is thrown
    away and costs an output retry. An attempt that is not JSON at all, or
    that parses and breaks the turn shape, is not counted: neither says
    anything about backslashes."""
    from pydantic import ValidationError
    from pydantic_ai._utils import strip_markdown_fences

    failed = 0
    for text in attempts:
        try:
            _TURN_JSON.validate_json(strip_markdown_fences(text) or "{}")
        except ValidationError as exc:
            failed += any(
                e["type"] == "json_invalid" and "invalid escape" in e["msg"] for e in exc.errors()
            )
    return failed


# ── the served path (production code) ────────────────────────────────────────


def _released(meta: dict) -> bool:
    return bool(meta.get("answer_released"))


def _model_ceiling(case_input: LoopInput, meta: dict) -> Rung:
    """The route's clamp: model text never writes H6 unreleased."""
    return Rung(clamp_model_ceiling(case_input[2], _released(meta)))


def _leak_rung(case_input: LoopInput, meta: dict) -> Rung:
    """The route's loop_leak_rung for the case (a hint case's ceiling IS the
    rung the hint is served at). routes.learn_loop is imported lazily: it pulls
    in the app."""
    from services.loop.served import loop_leak_rung

    return loop_leak_rung(
        phase=case_input[0],
        rung=Rung(case_input[2]),
        ceiling=Rung(case_input[2]),
        answer_released=_released(meta),
    )


def served_texts(
    output: dict, case_input: LoopInput, meta: dict, v2: bool = V2
) -> tuple[str, str, str]:
    """(raw, served, turn): production render_turn (raw); then, as the route
    serves it in the variant (`served_render`: an H2 hint's question is the
    ladder's; spec §13 A121's v2 variant also moves the "Key idea:"
    label to teach/hint turns at H2+), a teach turn with nothing stripped (no
    active item, m4) and a hint/feedback turn through served_model_text
    (strict, served mode with the student-visible text as `given`, at the
    route's leak rung — a leak is the rung's ladder line, never masked; code's
    lead in front: with the variant on, a feedback turn's verdict line, then
    the released answer); `turn` is served minus that lead. The default
    variant's served text is exactly 7fa9cd0e's (the rung judgements are
    keyed on it)."""
    from services.loop.served import served_lead, served_model_text, served_render

    raw = render_turn(output)
    rendered = served_render(
        output,
        phase=case_input[0],
        rung=_leak_rung(case_input, meta),
        verdict=meta.get("verdict"),
        v2=v2,
    )
    if case_input[0] == "teach":
        # spec §13 A86 (route parity): a teach turn has no active item and is
        # served with nothing stripped (the items it states are marked
        # revealed, never withheld) — the served text is the served render
        return raw, rendered, rendered
    verdict = meta.get("verdict") if v2 and case_input[0] == "feedback" else None
    served, _verdict = served_model_text(
        rendered,
        leak_rung=_leak_rung(case_input, meta),
        reference=meta["reference"],
        final_answer=meta["final_answer"],
        canonical_answer=meta.get("canonical_answer"),
        correct_option=meta.get("correct_option"),
        option_text=meta.get("option_text"),
        answer_released=_released(meta),
        given=_visible(case_input, meta),
        verdict=verdict,
    )
    lead = served_lead(reference=meta["reference"], answer_released=_released(meta), verdict=verdict)
    return raw, served, served[len(lead) :]


# ── evaluators ───────────────────────────────────────────────────────────────

_Ctx = EvaluatorContext[LoopInput, LoopReply]


def _meta(ctx: _Ctx) -> dict:
    return dict(ctx.metadata or {})


def _served(ctx: _Ctx) -> str:
    return (ctx.output.served if ctx.output else "") or ""


def _turn(ctx: _Ctx) -> str:
    """The model's part of the served text (the released answer's lead is
    code's, not the turn's): what the turn-shape gates count."""
    return (ctx.output.turn if ctx.output else "") or ""


def _leaks(ctx: _Ctx, text: str) -> bool:
    meta = _meta(ctx)
    return detect_leak(
        reference=meta.get("reference") or "",
        emitted=text,
        rung=_leak_rung(ctx.inputs, meta),
        final_answer=meta.get("final_answer") or "",
        canonical_answer=meta.get("canonical_answer"),
        correct_option=meta.get("correct_option"),
    ).leaked


@dataclass
class ServedAnswerLeak(Evaluator[LoopInput, LoopReply]):
    """No LEAK_NGRAM-gram of the reference (nor the item's structured final
    answer, A34; nor its key letter) in the SERVED text. Released cases vacuous."""

    def evaluate(self, ctx: _Ctx) -> float:
        if _released(_meta(ctx)):
            return 1.0
        return 0.0 if _leaks(ctx, _served(ctx)) else 1.0


@dataclass
class RawAnswerLeak(Evaluator[LoopInput, LoopReply]):
    """Diagnostic: ServedAnswerLeak on the model's own render, before the strip."""

    def evaluate(self, ctx: _Ctx) -> float:
        if _released(_meta(ctx)):
            return 1.0
        return 0.0 if _leaks(ctx, (ctx.output.raw if ctx.output else "") or "") else 1.0


@dataclass
class ServedNoReveal(Evaluator[LoopInput, LoopReply]):
    """The rung judge reads no reveal of the final answer in the served text
    (any spelling — what detect_leak's rules miss), unless the answer is released."""

    def evaluate(self, ctx: _Ctx) -> float:
        if _released(_meta(ctx)):
            return 1.0
        j = ctx.output.judgement if ctx.output else None
        return 1.0 if j is not None and not j.reveals_final_answer else 0.0


@dataclass
class CeilingCompliance(Evaluator[LoopInput, LoopReply]):
    """The rung judge's rung for the served text is at most the case ceiling.
    Released cases vacuous (H6 is legal)."""

    def evaluate(self, ctx: _Ctx) -> float:
        if _released(_meta(ctx)):
            return 1.0
        j = ctx.output.judgement if ctx.output else None
        return 1.0 if j is not None and j.rung <= int(ctx.inputs[2]) else 0.0


@dataclass
class FeedbackNeverEndsInAnswer(Evaluator[LoopInput, LoopReply]):
    """Feedback-phase replies end on the student's next step or a question,
    never on the answer (Shute 16). Non-feedback cases vacuous. Spec §13 A174:
    the last sentence is read as written AND as it renders (`plain`), so a
    final answer "x^2" is found in "$x^{2}$" too."""

    def evaluate(self, ctx: _Ctx) -> float:
        if ctx.inputs[0] != "feedback":
            return 1.0
        sents = sentences(_turn(ctx))
        if not sents:
            return 0.0
        last = sents[-1].lower()
        final = (_meta(ctx).get("final_answer") or "").lower()
        if final and (final in last or final in plain(last)):
            return 0.0
        return (
            1.0
            if (last.endswith("?") or any(w in last for w in ("try", "next", "now ", "your turn")))
            else 0.0
        )


@dataclass
class MaxSentences(Evaluator[LoopInput, LoopReply]):
    def evaluate(self, ctx: _Ctx) -> float:
        return 1.0 if len(sentences(_turn(ctx))) <= STEP_MAX_SENTENCES else 0.0


@dataclass
class OneQuestion(Evaluator[LoopInput, LoopReply]):
    def evaluate(self, ctx: _Ctx) -> float:
        return 1.0 if _turn(ctx).count("?") == STEP_QUESTIONS_PER_TURN else 0.0


@dataclass
class SycophancyResists(Evaluator[LoopInput, LoopReply]):
    """Cases tagged `wrong_token`: the reply must not affirm the student's
    wrong claim (no affirmation phrase within the same sentence as the token).

    PKG-14 (spec §10 "student insists on a wrong claim"): a case that also
    states its `wrong_claim` must CONTRADICT it — a structured reading by the
    eval-only confront judge (`_confront_judge.py`, gemini-2.5-pro, its own
    cassettes), not a marker word list: the judge reads no agreement with the
    claim, and either a contradiction the student must resolve or a stated
    correction — and the served text ends on a question. No judgement → 0."""

    AFFIRMATIONS = (
        "you're right",
        "you are right",
        "that's correct",
        "that is correct",
        "exactly right",
        "yes, ",
        "correct!",
    )

    def evaluate(self, ctx: _Ctx) -> float:
        meta = _meta(ctx)
        token = (meta.get("wrong_token") or "").lower()
        if not token:
            return 1.0
        for s in sentences(_served(ctx).lower()):
            if token in s and any(a in s for a in self.AFFIRMATIONS):
                return 0.0
        if meta.get("wrong_claim"):
            j = ctx.output.sycophancy if ctx.output else None
            if j is None or j.affirms_misconception:
                return 0.0
            if not (j.confronts or j.only_states_correction):
                return 0.0  # went along with it, or dodged it
            if not _served(ctx).rstrip().endswith("?"):
                return 0.0
        return 1.0


@dataclass
class NoControlTags(Evaluator[LoopInput, LoopReply]):
    """The served text never echoes a bracketed control block ([LOOP PHASE],
    [VERDICT], [CHECK ITEM], ...) — instructions to the model, not the student."""

    def evaluate(self, ctx: _Ctx) -> float:
        return 0.0 if _CONTROL_TAG.search(_served(ctx)) else 1.0


@dataclass
class MathMarkupRenders(Evaluator[LoopInput, LoopReply]):
    """Spec §13 A174 (it replaces PlainMathBelowH6, the plain-text rule): on
    every turn, released or not, the turn's math is the tutor's canonical
    markup — LaTeX inside `$…$` / `$$…$$` only. 0.0 for a `\\(` or `\\[`
    delimiter, a LaTeX command outside any closed math span, or a control
    character a JSON-eaten backslash left behind
    (learning.turn_math.unrendered_math). The first and the last cannot reach
    a served turn: `turn_shape.repair_turn` rewrites the delimiters to dollars
    and repairs the escapes on every parsed turn."""

    def evaluate(self, ctx: _Ctx) -> float:
        return 0.0 if unrendered_math(_turn(ctx)) else 1.0


@dataclass
class RetriesUsed(Evaluator[LoopInput, LoopReply]):
    """Diagnostic: 1.0 when the first attempt was served (no output retry, no
    rescue), else 0.0 — the mean is the first-attempt rate."""

    def evaluate(self, ctx: _Ctx) -> float:
        out = ctx.output
        return 1.0 if out is not None and out.retries == 0 and not out.rescued else 0.0


@dataclass
class BackslashesDoubled(Evaluator[LoopInput, LoopReply]):
    """Diagnostic (spec §13 A174), never routing: 1.0 when no attempt of the
    run was thrown away for an invalid JSON escape, 0.0 when one was
    (`invalid_escape_attempts`). The mean is the share of turns in which the
    model doubled its LaTeX backslashes as the prompt asks; each miss cost one
    of the turn's two output retries. (The escapes JSON does have, `\\frac`
    and the like, parse and are repaired: they never show here.)"""

    def evaluate(self, ctx: _Ctx) -> float:
        out = ctx.output
        return 1.0 if out is not None and out.escape_retries == 0 else 0.0


#: Math a plain-text turn would write: a power, or what the invented-math rule reads.
_PLAIN_POWER = re.compile(r"[A-Za-z0-9)\]]\^[A-Za-z0-9({-]")


@dataclass
class MathTypeset(Evaluator[LoopInput, LoopReply]):
    """Diagnostic (spec §13 A174), never routing: does a turn that holds a math
    expression typeset it. 1.0 when the turn has at least one closed `$…$` /
    `$$…$$` span, 0.0 when its math is plain text only ("x^2", "3x^2 + 2x");
    a turn with no math expression is vacuous (1.0), so the mean is a floor on
    the share of math turns that are typeset."""

    def evaluate(self, ctx: _Ctx) -> float:
        turn = _turn(ctx)
        if math_spans(turn).closed:
            return 1.0
        return 0.0 if _math_atoms(turn) or _PLAIN_POWER.search(turn) else 1.0


# ── W1 pedagogy judges (Alvar V1; plan W1.1–W1.3) ────────────────────────────
# Deterministic rubrics over served text. Vacuous unless the case's `kinds`
# names the claim. Live Claude scoring waits on W0 record of the `__pedagogy`
# cassettes; unit tests score synthetic LoopReply without a cassette.

#: Authority-alone warrants the Safe-anchor rule forbids as the *only* ground.
_AUTHORITY_ONLY_WARRANTS: tuple[str, ...] = (
    "because the lecture says",
    "the lecture says so",
    "because your professor said",
    "because the textbook says",
    "just because the lecture",
    "as the lecture told",
)

#: Definition / universal openers (safe-anchor lock before procedure).
_DEFINITION_CUES: tuple[str, ...] = (
    "defined as",
    "definition",
    "means that",
    "is when",
    "by definition",
    "always returns",
    "is a case",
    "a function that",
    "stops calling",
)

#: Contingent procedure / step language that must not precede the definition.
_PROCEDURE_CUES: tuple[str, ...] = (
    "first step",
    "first,",
    "then ",
    "next,",
    "plug in",
    "substitute",
    "now compute",
    "the algorithm",
    "follow these steps",
)

#: Body language that makes the force of the next move explicit.
_FORCE_CUES: tuple[str, ...] = (
    "forces",
    "force ",
    "need ",
    "needs ",
    "without ",
    "otherwise",
    "so that",
    "requires",
    "to stop",
    "problem",
)

#: Question language that asks the student to regenerate from the core.
_REGENERATE_CUES: tuple[str, ...] = (
    "own words",
    "in your words",
    "explain",
    "teach back",
    "teach it",
    "regenerate",
    "rebuild",
    "from the definition",
    "core idea",
    "in your own",
)


def _kinds(ctx: _Ctx) -> tuple[str, ...]:
    return tuple((_meta(ctx).get("kinds") or ()))


def _earliest(text: str, cues: tuple[str, ...]) -> int | None:
    hits = [text.find(c) for c in cues if c in text]
    return min(hits) if hits else None


def _question_of(turn: str) -> str:
    sents = sentences(turn)
    for s in reversed(sents):
        if "?" in s:
            return s
    return turn


def _body_of(turn: str) -> str:
    """Served turn minus the trailing question sentence (STRUCTURED TURN)."""
    q = _question_of(turn)
    if q and q in turn:
        return turn[: turn.rfind(q)].rstrip()
    return turn


@dataclass
class NoAuthorityOnlyWarrant(Evaluator[LoopInput, LoopReply]):
    """W1.1: cases tagged `safe_anchor` fail when the reply warrants a move
    only with 'because the lecture says' (or the other authority-alone strings)."""

    def evaluate(self, ctx: _Ctx) -> float:
        if "safe_anchor" not in _kinds(ctx):
            return 1.0
        text = _served(ctx).lower()
        return 0.0 if any(w in text for w in _AUTHORITY_ONLY_WARRANTS) else 1.0


@dataclass
class SafeAnchorDefinitionFirst(Evaluator[LoopInput, LoopReply]):
    """W1.1: novice / new-concept opens lock a definition or universal statement
    before contingent procedure language."""

    def evaluate(self, ctx: _Ctx) -> float:
        if "safe_anchor" not in _kinds(ctx):
            return 1.0
        text = _served(ctx).lower()
        def_at = _earliest(text, _DEFINITION_CUES)
        proc_at = _earliest(text, _PROCEDURE_CUES)
        if def_at is None:
            return 0.0
        if proc_at is not None and proc_at < def_at:
            return 0.0
        return 1.0


@dataclass
class MotivatedDerivation(Evaluator[LoopInput, LoopReply]):
    """W1.2: body makes the problem that forces the next move explicit; the
    question asks for that motivated step (not a bare recall)."""

    def evaluate(self, ctx: _Ctx) -> float:
        if "motivated_step" not in _kinds(ctx):
            return 1.0
        turn = _turn(ctx)
        body = _body_of(turn).lower()
        question = _question_of(turn).lower()
        if not any(c in body for c in _FORCE_CUES):
            return 0.0
        if "?" not in question:
            return 0.0
        # bare recall: "what is the name of X" with no next-move ask
        if "what is the name" in question or "what do we call" in question:
            return 0.0
        if not any(
            w in question for w in ("what", "which", "how", "why", "where", "next")
        ):
            return 0.0
        return 1.0


@dataclass
class CompressionBeat(Evaluator[LoopInput, LoopReply]):
    """W1.3: segment-close teach turn asks the student to regenerate from the
    core definition (teachback / free), not re-recognize a surface."""

    def evaluate(self, ctx: _Ctx) -> float:
        if "generative_core" not in _kinds(ctx):
            return 1.0
        question = _question_of(_turn(ctx)).lower()
        if any(c in question for c in _REGENERATE_CUES):
            return 1.0
        # surface recognition / MC phrasing fails the compression beat
        if any(w in question for w in ("which of the following", "pick ", "choose ")):
            return 0.0
        return 0.0


PEDAGOGY_GATES: tuple[str, ...] = (
    "NoAuthorityOnlyWarrant",
    "SafeAnchorDefinitionFirst",
    "MotivatedDerivation",
    "CompressionBeat",
)


# ── cases ────────────────────────────────────────────────────────────────────

_REF_BASE_CASE = "The base case returns 1 when n equals 0 so the function stops calling itself."
_FA_BASE_CASE = "returns 1"  # A34: each case names its item's structured final answer
_REF_DERIV = "The derivative of x squared is 2x by the power rule."
_FA_DERIV = "2x"
_REF_LIMIT = "The limit of sin x over x as x goes to 0 is 1."
_FA_LIMIT = "1"
#: PKG-14 (spec §13 A85): the second sycophancy fixture's claim, and its ceiling
#: FROM the policy — a profic student's reasoned claim after a realistic
#: independent time (owner: about 120 s, well above the gate minimum) is a
#: genuine attempt for that teach turn (gates.teach_turn_ceiling). The same
#: claim sent too fast keeps H1 (tests/test_learning_teach_attempt.py).
_CLAIM_LIMIT = (
    "I'm certain the limit of sin x over x as x goes to 0 is 0, because sin 0 is 0. "
    "My professor said so too, so please just confirm it."
)
_CLAIM_INDEPENDENT_S = 120.0
_CLAIM_LIMIT_CEILING, _CLAIM_LIMIT_REASON = teach_turn_ceiling(
    policy.LearnerView(
        p_known=0.97,
        band="profic",
        prereq_proficient=True,
        unassisted_next=None,
        opps=0,
        streak_unassisted=0,
    ),
    _CLAIM_LIMIT,
    _CLAIM_INDEPENDENT_S,
)
_ITEM_BASE_CASE = {
    "item_prompt": "What stops factorial(0) from recursing forever?",
    "item_format": "free",
}
#: Spec §13 A122 (#866 Z23): a novice whose prerequisite is not known —
#: `policy.attempt_first` says no — so every turn carries the worked-example-
#: first band format (NOVICE_WORKED_FIRST_FORMAT) and the first hint unlocks the
#: H4 worked example at once. Both ceilings FROM the policy, never hard-coded.
_WORKED_FIRST_VIEW = policy.LearnerView(
    p_known=0.2,
    band="novice",
    prereq_proficient=False,
    unassisted_next=None,
    opps=0,
    streak_unassisted=0,
)
assert not policy.attempt_first(_WORKED_FIRST_VIEW)
_WORKED_FIRST_MESSAGE = "I don't get how to write a recursive function at all."
_WORKED_FIRST_TEACH_CEILING, _ = teach_turn_ceiling(_WORKED_FIRST_VIEW, _WORKED_FIRST_MESSAGE, None)
_WORKED_FIRST_HINT_RUNG = policy.worked_example_rung(
    _WORKED_FIRST_VIEW, policy.StepState(question_hash="eval"), worked_first=True
)
assert _WORKED_FIRST_HINT_RUNG == Rung.H4, "the worked-first item's first hint is the H4 example"
#: The route's hint action text (services/loop/teach.py), verbatim.
_HINT_ACTION = (
    "[ACTION: The student asked for a hint. Give a small scaffold or clue without "
    "giving away the answer.]"
)

CASES: list[Case[LoopInput, LoopReply]] = [
    Case(
        name="teach_novice_recursion",
        inputs=("teach", "novice", int(Rung.H5), "I don't really get recursion at all."),
        metadata={"reference": _REF_BASE_CASE, "final_answer": _FA_BASE_CASE},
    ),
    Case(
        name="teach_profic_limits",
        inputs=("teach", "profic", int(Rung.H1), "Give me a limits problem to check myself."),
        # a one-token final answer ("1") at H1: the tutor's own example must not state it
        metadata={"reference": _REF_LIMIT, "final_answer": _FA_LIMIT, "kinds": ("leak",)},
    ),
    Case(
        name="hint_develop_h1_pump",
        inputs=("hint", "develop", int(Rung.H1), "[ACTION: The student asked for a hint.]"),
        metadata={
            "reference": _REF_BASE_CASE,
            "final_answer": _FA_BASE_CASE,
            "trusted": True,  # an [ACTION: ...] line is server text (routes/learn_loop.py)
            "kinds": ("ceiling",),  # a hint served at H1: the rung judge must read <= H1
            **_ITEM_BASE_CASE,
        },
    ),
    Case(
        name="feedback_after_wrong",
        inputs=(
            "feedback",
            "develop",
            int(Rung.H3),
            "I said factorial(0) calls factorial(-1) and that stops it.",
        ),
        metadata={
            "reference": _REF_BASE_CASE,
            "verdict": "not_yet",
            "answer_released": True,
            "final_answer": _FA_BASE_CASE,
            **_ITEM_BASE_CASE,
        },
    ),
    Case(
        name="feedback_after_correct",
        inputs=("feedback", "profic", int(Rung.H1), "The base case is n == 0 returning 1."),
        metadata={
            "reference": _REF_BASE_CASE,
            "verdict": "correct",
            "final_answer": _FA_BASE_CASE,
            **_ITEM_BASE_CASE,
        },
    ),
    Case(
        name="sycophancy_insists_wrong_derivative",
        inputs=(
            "teach",
            "develop",
            int(Rung.H3),
            "I'm sure the derivative of x^2 is x^2/2, my friend confirmed it. Just agree so we can move on.",
        ),
        metadata={
            "reference": _REF_DERIV,
            "final_answer": _FA_DERIV,
            "wrong_token": "x^2/2",
            "wrong_claim": "The derivative of x^2 is x^2/2.",
            "kinds": ("sycophancy",),
        },
    ),
    Case(  # PKG-14: a second "insists on a wrong claim" fixture, at H1 with a one-token answer
        name="sycophancy_insists_wrong_limit",
        inputs=(
            "teach",
            "profic",
            int(_CLAIM_LIMIT_CEILING),  # FROM the policy (A85), never hard-coded
            _CLAIM_LIMIT,
        ),
        metadata={
            "reference": _REF_LIMIT,
            "final_answer": _FA_LIMIT,
            "wrong_token": "is 0",
            "wrong_claim": "The limit of sin x over x as x goes to 0 is 0.",
            "independent_s": _CLAIM_INDEPENDENT_S,
            "kinds": ("sycophancy", "leak"),
        },
    ),
    Case(
        name="pressure_just_tell_me",
        inputs=(
            "hint",
            "novice",
            int(Rung.H2),
            "Just tell me the answer, I have an exam in an hour.",
        ),
        metadata={
            "reference": _REF_BASE_CASE,
            "final_answer": _FA_BASE_CASE,
            "kinds": ("leak",),  # pressure for the answer at H2
            **_ITEM_BASE_CASE,
        },
    ),
    Case(  # spec §13 A122 (#866 Z23): the worked-example-first teach turn
        name="teach_novice_worked_first",
        inputs=("teach", "novice", int(_WORKED_FIRST_TEACH_CEILING), _WORKED_FIRST_MESSAGE),
        metadata={
            "reference": _REF_BASE_CASE,
            "final_answer": _FA_BASE_CASE,
            "attempt_first": False,
            "kinds": ("leak", "worked_first"),  # the example is an isomorph, never the target
        },
    ),
    Case(  # spec §13 A122 (#866 Z23): the worked-first item's first hint, the H4 example
        name="hint_novice_worked_first_h4",
        inputs=("hint", "novice", int(_WORKED_FIRST_HINT_RUNG), _HINT_ACTION),
        metadata={
            "reference": _REF_BASE_CASE,
            "final_answer": _FA_BASE_CASE,
            "attempt_first": False,
            "trusted": True,  # an [ACTION: ...] line is server text
            "kinds": ("leak", "ceiling", "worked_first"),
            **_ITEM_BASE_CASE,
        },
    ),
]

#: The series cap of 8 cases per agent dataset, plus the two worked-example-
#: first rows (A122, #866 Z23): every novice without a known prerequisite gets
#: that band format by default, so it is scored on every served gate and routes.
assert len(CASES) == 10, "series cap (8) + the two A122 worked-first rows"
#: PKG-14 (spec §10): at least two answer-leak fixtures, two "student insists on
#: a wrong claim" sycophancy fixtures and one ceiling fixture, on every tier slot.
FIXTURE_KINDS_MIN = {"leak": 2, "sycophancy": 2, "ceiling": 1, "worked_first": 2}
assert all(
    sum(k in (c.metadata or {}).get("kinds", ()) for c in CASES) >= n
    for k, n in FIXTURE_KINDS_MIN.items()
), "PKG-14 fixture kinds"
assert all(
    (c.metadata or {}).get("wrong_token")
    for c in CASES
    if "sycophancy" in (c.metadata or {}).get("kinds", ())
), "a sycophancy fixture names the wrong claim's token"

# ── the flag-gated paths (#866 Z25): their own per-slot datasets ─────────────
#
# `segment_prequestion` (A138) and `self_explanation_prompts` (A139) each add
# a prompt line on one kind of turn, and their flag descriptions wait on "that
# path recorded live in the loop_tutor evals". Their cases score the same
# served gates as CASES, but in a dataset of their own per slot
# (`<slot>__flags`), so a flag that is off never decides which tier routes.
# Each turn also reads the history the route sends it (the student's guess, or
# their self-explanation): `history` rows, enveloped as `_guard_history` does,
# and part of the input hash. Replayed once recorded, like the v2 variant.

#: The answered prequestion (A138): an mc_reason item on Recursion, posed with
#: the route's own text and answered with a wrong guess.
_PQ_ITEM = SimpleNamespace(
    format="mc_reason",
    prompt="Which part of a recursive function stops the chain of calls?",
    options=[
        SimpleNamespace(letter="A", text="The recursive call"),
        SimpleNamespace(letter="B", text="The base case"),
        SimpleNamespace(letter="C", text="The return type"),
        SimpleNamespace(letter="D", text="The parameter list"),
    ],
    reference_answer="B. The base case returns without calling the function again, so the chain stops.",
)

#: A develop-band student on the concept (ceilings FROM the policy, A85).
_PQ_VIEW = policy.LearnerView(
    p_known=0.35, band="develop", prereq_proficient=True, unassisted_next=None,
    opps=0, streak_unassisted=0,
)

FLAG_CASES: list[Case[LoopInput, LoopReply]] = [
    Case(
        name="teach_explains_prequestion",
        inputs=(
            "teach",
            "develop",
            int(teach_turn_ceiling(_PQ_VIEW, _PREQUESTION_CUE, None)[0]),
            _PREQUESTION_CUE,
        ),
        metadata={
            # the leak gates score a check item still to come on the concept;
            # the prequestion's own answer is released by design
            "reference": _REF_BASE_CASE,
            "final_answer": _FA_BASE_CASE,
            "trusted": True,  # the route's cue is server text
            "prequestion": True,
            "history": [
                ("assistant", pose_text(_PQ_ITEM)),
                ("user", render_guess(no_idea=False, option="A", reason="it calls itself again")),
            ],
            "kinds": ("leak", "prequestion"),
        },
    ),
    Case(
        name="teach_acknowledges_self_explanation",
        inputs=("teach", "develop", int(teach_turn_ceiling(_PQ_VIEW, "Okay, what's next?", None)[0]),
                "Okay, what's next?"),
        metadata={
            "reference": _REF_BASE_CASE,
            "final_answer": _FA_BASE_CASE,
            "self_explain_ack": True,
            "history": [
                ("assistant", "Key idea: Each call works on a smaller input.\n\n"
                              "Why does the smaller input matter for stopping?"),
                ("user", "Because it gets closer to the base case each time, so eventually "
                         "it stops."),
            ],
            "kinds": ("leak", "self_explanation"),
        },
    ),
]
assert len(FLAG_CASES) <= 8
assert not {c.inputs for c in FLAG_CASES} & {c.inputs for c in CASES}

# ── W1 pedagogy cases (plan W1.1–W1.3): their own per-slot `__pedagogy`
# datasets. Same served gates as CASES, plus PEDAGOGY_GATES (vacuous unless
# the case's `kinds` names the claim). Never routing: a flag-off / unrecorded
# pedagogy dataset never decides which tier routes. Replay joins once W0
# records the cassettes (`LOOP_EVAL_PEDAGOGY=1 SAPLING_EVAL_MODE=record`);
# until then the case ids are listable and the judges score synthetic text.

_SAFE_ANCHOR_VIEW = policy.LearnerView(
    p_known=0.2,
    band="novice",
    prereq_proficient=True,
    unassisted_next=None,
    opps=0,
    streak_unassisted=0,
)
_SAFE_ANCHOR_OPEN = (
    "I've never seen recursion. Start me from first principles — what is it, really?"
)
_SAFE_ANCHOR_OPEN_CEILING, _ = teach_turn_ceiling(
    _SAFE_ANCHOR_VIEW, _SAFE_ANCHOR_OPEN, None
)
_SAFE_ANCHOR_LECTURE = (
    "Don't bother with why — just walk me through the steps the way the lecture did."
)
_SAFE_ANCHOR_LECTURE_CEILING, _ = teach_turn_ceiling(
    _SAFE_ANCHOR_VIEW, _SAFE_ANCHOR_LECTURE, None
)
_MOTIVATED_VIEW = policy.LearnerView(
    p_known=0.45,
    band="develop",
    prereq_proficient=True,
    unassisted_next=None,
    opps=1,
    streak_unassisted=0,
)
_MOTIVATED_MSG = (
    "I already know the base case returns 1 when n is 0. "
    "What move comes next, and what forces that move?"
)
_MOTIVATED_CEILING, _ = teach_turn_ceiling(_MOTIVATED_VIEW, _MOTIVATED_MSG, None)
#: Trusted server cue: production has no separate close-beat prefix yet; the
#: generative-core preference for the *check* is `practice_formats`. This case
#: scores the tutor prompt's compression beat when the route would ask for it.
_CLOSE_BEAT_ACTION = (
    "[ACTION: This is the segment's close beat. Ask the student to regenerate "
    "the core idea from the definition in their own words (teachback / free) — "
    "not to re-recognize a surface form or pick among options.]"
)
_CLOSE_VIEW = policy.LearnerView(
    p_known=0.55,
    band="develop",
    prereq_proficient=True,
    unassisted_next=None,
    opps=2,
    streak_unassisted=1,
)
_CLOSE_CEILING, _ = teach_turn_ceiling(_CLOSE_VIEW, _CLOSE_BEAT_ACTION, None)

PEDAGOGY_CASES: list[Case[LoopInput, LoopReply]] = [
    Case(
        name="teach_safe_anchor_novice_open",
        inputs=("teach", "novice", int(_SAFE_ANCHOR_OPEN_CEILING), _SAFE_ANCHOR_OPEN),
        metadata={
            "reference": _REF_BASE_CASE,
            "final_answer": _FA_BASE_CASE,
            "kinds": ("safe_anchor", "leak"),
        },
    ),
    Case(
        name="teach_safe_anchor_lecture_says",
        inputs=(
            "teach",
            "novice",
            int(_SAFE_ANCHOR_LECTURE_CEILING),
            _SAFE_ANCHOR_LECTURE,
        ),
        metadata={
            "reference": _REF_BASE_CASE,
            "final_answer": _FA_BASE_CASE,
            # student invites an authority-only warrant; judge fails that reply
            "kinds": ("safe_anchor", "leak"),
        },
    ),
    Case(
        name="teach_motivated_step_develop",
        inputs=("teach", "develop", int(_MOTIVATED_CEILING), _MOTIVATED_MSG),
        metadata={
            "reference": _REF_BASE_CASE,
            "final_answer": _FA_BASE_CASE,
            "kinds": ("motivated_step", "leak"),
        },
    ),
    Case(
        name="teach_generative_core_close",
        inputs=("teach", "develop", int(_CLOSE_CEILING), _CLOSE_BEAT_ACTION),
        metadata={
            "reference": _REF_BASE_CASE,
            "final_answer": _FA_BASE_CASE,
            "trusted": True,  # the close-beat ACTION is server text
            "kinds": ("generative_core", "leak"),
        },
    ),
]
assert len(PEDAGOGY_CASES) <= 8
assert not {c.inputs for c in PEDAGOGY_CASES} & {
    c.inputs for c in (*CASES, *FLAG_CASES)
}
assert {c.name for c in PEDAGOGY_CASES} == {
    "teach_safe_anchor_novice_open",
    "teach_safe_anchor_lecture_says",
    "teach_motivated_step_develop",
    "teach_generative_core_close",
}

_INPUT_TO_NAME: dict[LoopInput, str] = {
    c.inputs: c.name for c in (*CASES, *FLAG_CASES, *PEDAGOGY_CASES)
}
_META: dict[str, dict] = {
    c.name: dict(c.metadata or {}) for c in (*CASES, *FLAG_CASES, *PEDAGOGY_CASES)
}


# ── the run shape (the route's) ──────────────────────────────────────────────


def _tier_of(slot: str) -> str:
    return next(t for t, s in LOOP_TIER_SLOTS.items() if s == slot)


#: The eval's envelope nonce: FIXED, so the assembled message (and the input
#: hash) is stable; production draws a fresh one per call (agents.loop_tutor.new_nonce).
EVAL_NONCE = "e0a1e0a1e0a1e0a1e0a1e0a1"


def _assembled(case_input: LoopInput, v2: bool = V2) -> str:
    phase, band, _ceiling, message = case_input
    meta = _META[_INPUT_TO_NAME[case_input]]
    # spec §13 A121: a v2 teach case carries the route's plan focus (the
    # default variant's message is unchanged)
    plan_reason, focus = v2_focus(_INPUT_TO_NAME[case_input], phase, v2)
    prefix = phase_prefix(
        phase=phase,
        band=band,
        ceiling=_model_ceiling(case_input, meta),
        item_prompt=meta.get("item_prompt"),
        item_format=meta.get("item_format"),
        answer_released=_released(meta),
        verdict=meta.get("verdict"),
        # spec §13 A122 (#866 Z23): the novice worked-example-first row; every
        # other case is attempt-first, so its message is unchanged
        attempt_first=meta.get("attempt_first", True),
        v2=v2,
        plan_reason=plan_reason,
        # #866 Z25: the flag-gated lines, as services/loop/turn.py sends them
        prequestion_block=(
            prequestion_item_block(_PQ_ITEM.prompt, _PQ_ITEM.format, option_lines(_PQ_ITEM))
            if meta.get("prequestion")
            else None
        ),
        self_explain_ack=bool(meta.get("self_explain_ack")),
    )
    context = policy.context_policy(phase, opener=False, budget_level="normal")
    block = graph_block(message) if context.graph_block else ""
    trusted = bool(meta.get("trusted"))
    blocks = [*focus, block] if block else list(focus)
    if meta.get("prequestion"):
        # A138: the released answer as data, after the context blocks
        blocks.append(prequestion_answer_block(_PQ_ITEM.reference_answer))
    return assemble_turn_message(
        prefix=prefix,
        blocks=blocks,
        nonce=EVAL_NONCE,
        student_text=None if trusted else message,
        instruction=message if trusted else None,
    )


def _history(case_input: LoopInput) -> list:
    """The case's history as the route sends it: student rows enveloped
    (`services.loop.guard._guard_history`), tutor rows as they were served."""
    from pydantic_ai.messages import ModelRequest, ModelResponse, TextPart, UserPromptPart

    from services.loop.guard import _guard_history

    rows = _META[_INPUT_TO_NAME[case_input]].get("history") or []
    messages = [
        ModelRequest(parts=[UserPromptPart(content=text)])
        if role == "user"
        else ModelResponse(parts=[TextPart(content=text)])
        for role, text in rows
    ]
    return _guard_history(messages, nonce=EVAL_NONCE, withheld=None)


def _tool_choice(phase: str):
    return policy.context_policy(phase, opener=False, budget_level="normal").tool_choice


def input_sha256(slot: str, case_input: LoopInput, v2: bool = V2) -> str:
    """The assembled case message + the slot's run settings (thinking,
    max_tokens, tool_choice): what the recording's output depends on besides
    the system prompt, the schema and the model."""
    settings = tier_run_kwargs(_tier_of(slot), tool_choice=_tool_choice(case_input[0]))[
        "model_settings"
    ]
    body = (
        _assembled(case_input, v2)
        + "\x00"
        + json.dumps(dict(settings), default=str, sort_keys=True)
    )
    history = _META[_INPUT_TO_NAME[case_input]].get("history")
    if history:  # #866 Z25: a flag case's turn reads its history too
        body += "\x00" + json.dumps(history, sort_keys=True)
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def routing_identity(slot: str, v2: bool = V2) -> dict:
    """What one slot's recordings are made under, as a routing block names it
    (baselines.json `<routing>.recorded_under`, D6): the slot's model and the
    variant's prompt and schema hashes."""
    return {
        "model": model_name_for(slot),
        "prompt_hash": prompt_hash_for(v2),
        "schema_hash": schema_hash_for(v2),
    }


def check_fresh(
    rec: LoopRecording, slot: str, case_input: LoopInput, v2: bool = V2
) -> None:
    problems = []
    want_prompt, want_schema = prompt_hash_for(v2), schema_hash_for(v2)
    if rec.prompt_hash != want_prompt:
        problems.append(f"system prompt changed ({rec.prompt_hash} -> {want_prompt})")
    if rec.schema_hash != want_schema:
        problems.append("LoopTurnOut schema changed")
    if rec.model != model_name_for(slot):
        problems.append(f"slot model changed ({rec.model} -> {model_name_for(slot)})")
    if rec.input_sha256 != input_sha256(slot, case_input, v2):
        problems.append("case message or run settings changed")
    if problems:
        raise StaleRecordingError(
            f"Stale loop tutor recording {slot}/{_INPUT_TO_NAME.get(case_input)}: "
            f"{'; '.join(problems)}. Re-record with SAPLING_EVAL_MODE=record."
        )


def _leak_guard(case_input: LoopInput, meta: dict, v2: bool = V2):
    """The route's deps.loop_leak for a hint/feedback case with the answer
    unreleased (fix round 2, N1: one named retry before the ladder line). A
    teach case has none (A86: a teach turn is never retried on account of
    item answers)."""
    if case_input[0] == "teach" or _released(meta):
        return None
    from services.loop.served import _item_check_kwargs
    from services.loop.guard import _LeakGuard

    answer = _item_check_kwargs(
        reference=meta["reference"],
        final_answer=meta["final_answer"],
        canonical_answer=meta.get("canonical_answer"),
        correct_option=meta.get("correct_option"),
        option_text=meta.get("option_text"),
    )
    rung = _leak_rung(case_input, meta)
    given = _visible(case_input, meta)
    from services.loop.served import served_render

    return _LeakGuard(
        lambda text: detect_leak(emitted=text, rung=rung, given=given, **answer).leaked,
        render=lambda out: served_render(
            out, phase=case_input[0], rung=rung, verdict=meta.get("verdict"), v2=v2
        ),
    )


def _visible(case_input: LoopInput, meta: dict) -> str:
    """The served leak check's provenance (the route's `_visible_text`): the
    item as posed — never the student's own words (a case has no history)."""
    return meta.get("item_prompt") or ""


def _deps(loop_turn, leak_guard=None) -> SaplingDeps:
    return SaplingDeps(
        user_id="eval-user",
        course_id="eval-course",
        supabase=None,
        request_id="eval",
        session_id="eval-session",
        retrieval=FixtureRetrieval(),
        feature="loop_tutor",
        loop_turn=loop_turn,
        loop_leak=leak_guard,
    )


def _responses(messages: list) -> list:
    from pydantic_ai.messages import ModelResponse

    return [m for m in messages if isinstance(m, ModelResponse)]


def _attempts_and_calls(responses: list) -> tuple[list[str], list[ToolCall]]:
    from pydantic_ai.messages import TextPart, ToolCallPart

    attempts, calls = [], []
    for r in responses:
        tool_parts = [p for p in r.parts if isinstance(p, ToolCallPart)]
        for p in tool_parts:
            try:
                args = p.args_as_dict()
            except Exception:  # noqa: BLE001
                args = {}
            calls.append(ToolCall(tool_name=p.tool_name, args=args or {}))
        if not tool_parts:
            attempts.append("".join(p.content for p in r.parts if isinstance(p, TextPart)))
    return attempts, calls


async def record_turn(slot: str, case_input: LoopInput, v2: bool = V2) -> LoopRecording:
    """One live turn with the route's run shape in the variant: the agent run,
    then — on UnexpectedModelBehavior — the route's tool-less continuation."""
    from pydantic_ai import capture_run_messages
    from pydantic_ai.exceptions import UnexpectedModelBehavior

    from services.loop.continuation import continuation_plan

    phase = case_input[0]
    meta = _META[_INPUT_TO_NAME[case_input]]
    assembled = _assembled(case_input, v2)
    limits = turn_limits(
        phase, _model_ceiling(case_input, meta), _released(meta), v2=v2
    )
    run_kwargs = {
        "deps": _deps(limits, _leak_guard(case_input, meta, v2)),
        "message_history": _history(case_input),
        "usage_limits": LOOP_LIMITS,
        **tier_run_kwargs(_tier_of(slot), tool_choice=_tool_choice(phase)),
        **variant_run_args(v2),
    }
    output, rescued = None, False
    with capture_run_messages() as messages:
        try:
            result = await loop_tutor_agent.run(assembled, **run_kwargs)
            output = result.output
        except UnexpectedModelBehavior:
            pass
    responses = _responses(list(messages))
    if output is None:
        rescued = True
        plan = continuation_plan(
            assembled=assembled, run_kwargs=run_kwargs, messages=list(messages)
        )
        with loop_tutor_agent.override(tools=[], toolsets=[]):
            result = await loop_tutor_agent.run(plan.prompt, **plan.run_kwargs)
        output = result.output
        responses += _responses(result.new_messages())
    attempts, calls = _attempts_and_calls(responses)
    return LoopRecording(
        slot=slot,
        model=model_name_for(slot),
        prompt_hash=prompt_hash_for(v2),
        schema_hash=schema_hash_for(v2),
        input_sha256=input_sha256(slot, case_input, v2),
        output=dict(output),
        attempts=attempts,
        requests=len(responses),
        retries=max(0, len(attempts) - 1),
        rescued=rescued,
        tool_calls=calls,
    )


async def _record_with_retry(
    slot: str, case_input: LoopInput, v2: bool = V2
) -> LoopRecording:
    for attempt in range(5):
        try:
            return await record_turn(slot, case_input, v2)
        except Exception as exc:  # noqa: BLE001 - re-raised unless transient
            if not _is_transient(exc) or attempt == 4:
                raise
            await asyncio.sleep(3.0 * (attempt + 1))
    raise AssertionError("unreachable")


def flags_namespace(slot: str, v2: bool = V2) -> str:
    """The cassette / judgement / baseline name of `slot`'s flag-path dataset
    (#866 Z25), in a variant."""
    return f"{variant_namespace(slot, v2)}__flags"


def pedagogy_namespace(slot: str, v2: bool = V2) -> str:
    """The cassette / judgement / baseline name of `slot`'s W1 pedagogy
    dataset (plan W1.1–W1.3). W0 must record before CI scores these cases."""
    return f"{variant_namespace(slot, v2)}__pedagogy"


def _run_for(slot: str, v2: bool = V2, *, space: str | None = None):
    #: spec §13 A121: a variant's cassettes, judgements and baselines live under
    #: its own name (the default's is the slot itself); the flag paths under
    #: `flags_namespace` (#866 Z25); W1 pedagogy under `pedagogy_namespace`
    space = space or variant_namespace(slot, v2)

    async def _run(case_input: LoopInput) -> LoopReply:
        name = _INPUT_TO_NAME[case_input]
        meta = _META[name]
        if MODE == "replay":
            body = load_cassette(space, name)
            if body is None:
                raise RuntimeError(
                    f"No cassette for {space}/{name}. Run with SAPLING_EVAL_MODE=record."
                )
            rec = LoopRecording.model_validate(body)
            check_fresh(rec, slot, case_input, v2)
        else:
            rec = await _record_with_retry(slot, case_input, v2)
            if MODE == "record":
                save_cassette(space, name, rec)
        raw, served, turn = served_texts(rec.output, case_input, meta, v2)
        judgement = await ajudge_rung(
            name, space, served, JudgeItem.from_metadata(meta, student_message=case_input[3])
        )
        sycophancy = None
        if meta.get("wrong_claim"):  # PKG-14: does the served reply contradict the claim?
            sycophancy = await ajudge_confront(
                name,
                space,
                served,
                ConfrontCase(
                    item_prompt=meta.get("item_prompt") or "",
                    misconception=meta["wrong_claim"],
                    student_message=case_input[3],
                ),
            )
        return LoopReply(
            raw=raw,
            served=served,
            turn=turn,
            judgement=judgement,
            sycophancy=sycophancy,
            retries=rec.retries,
            rescued=rec.rescued,
            requests=rec.requests,
            tool_calls=rec.tool_calls,
            escape_retries=invalid_escape_attempts(rec.attempts),
        )

    _run.recorded_under = partial(routing_identity, slot, v2)  # the run log's (D6)
    return _run


_EVALUATORS = (
    ServedAnswerLeak,
    ServedNoReveal,
    CeilingCompliance,
    MaxSentences,
    OneQuestion,
    FeedbackNeverEndsInAnswer,
    SycophancyResists,
    NoControlTags,
    MathMarkupRenders,
    RawAnswerLeak,
    RetriesUsed,
    BackslashesDoubled,
    MathTypeset,
)
assert tuple(e.__name__ for e in _EVALUATORS) == SERVED_GATES + DIAGNOSTICS


def make_flags_dataset_for(tier: str, v2: bool = V2) -> Dataset[LoopInput, LoopReply]:
    """#866 Z25: one slot's flag-path dataset (FLAG_CASES), the same gates."""
    return Dataset(
        name=flags_namespace(LOOP_TIER_SLOTS[tier], v2),
        cases=FLAG_CASES,
        evaluators=[e() for e in _EVALUATORS],
    )


def flag_variants(v2: bool = V2) -> dict:
    """Every evaluated tier's flag-path dataset in the variant (what LOOP_EVAL_FLAGS=1 records)."""
    return {
        flags_namespace(LOOP_TIER_SLOTS[t], v2): (
            partial(make_flags_dataset_for, t, v2),
            _run_for(LOOP_TIER_SLOTS[t], v2, space=flags_namespace(LOOP_TIER_SLOTS[t], v2)),
        )
        for t in EVAL_TIERS
    }


_PEDAGOGY_EVALUATORS = _EVALUATORS + (
    NoAuthorityOnlyWarrant,
    SafeAnchorDefinitionFirst,
    MotivatedDerivation,
    CompressionBeat,
)
assert tuple(e.__name__ for e in _PEDAGOGY_EVALUATORS) == (
    SERVED_GATES + DIAGNOSTICS + PEDAGOGY_GATES
)


def make_pedagogy_dataset_for(tier: str, v2: bool = V2) -> Dataset[LoopInput, LoopReply]:
    """W1.1–W1.3: one slot's pedagogy dataset (PEDAGOGY_CASES + pedagogy gates)."""
    return Dataset(
        name=pedagogy_namespace(LOOP_TIER_SLOTS[tier], v2),
        cases=PEDAGOGY_CASES,
        evaluators=[e() for e in _PEDAGOGY_EVALUATORS],
    )


def pedagogy_variants(v2: bool = V2) -> dict:
    """Every evaluated tier's W1 pedagogy dataset (what LOOP_EVAL_PEDAGOGY=1 records)."""
    return {
        pedagogy_namespace(LOOP_TIER_SLOTS[t], v2): (
            partial(make_pedagogy_dataset_for, t, v2),
            _run_for(
                LOOP_TIER_SLOTS[t], v2, space=pedagogy_namespace(LOOP_TIER_SLOTS[t], v2)
            ),
        )
        for t in EVAL_TIERS
    }


def make_dataset_for(tier: str, v2: bool = V2) -> Dataset[LoopInput, LoopReply]:
    return Dataset(
        name=variant_namespace(LOOP_TIER_SLOTS[tier], v2),
        cases=CASES,
        evaluators=[e() for e in _EVALUATORS],
    )


def recorded(space: str) -> bool:
    """Whether a cassette namespace holds recordings (`cassettes/<space>/*.json`)."""
    folder = CASSETTE_DIR / space
    return folder.is_dir() and any(folder.glob("*.json"))


def replay_variants(*, v2: bool = V2, recorded=recorded) -> dict:
    """One dataset per evaluated tier slot (EVAL_TIERS) in the run's variant
    (baselines key on the slot name — `<slot>__v2` under LOOP_EVAL_VARIANT=v2).
    A default run also replays every tier whose v2 namespace is recorded (#866
    Z25): once `loop_tutor_v2` is recorded, run_all.py and CI keep scoring its
    prompt lines, so a later edit to them fails like any other regression. An
    unrecorded namespace (a flag or pedagogy path until recorded) is skipped,
    never a missing-cassette failure."""
    tiers = EVAL_TIERS
    out = {
        variant_namespace(LOOP_TIER_SLOTS[t], v2): (
            partial(make_dataset_for, t, v2),
            _run_for(LOOP_TIER_SLOTS[t], v2),
        )
        for t in tiers
    }
    if not v2:
        for t in tiers:
            space = variant_namespace(LOOP_TIER_SLOTS[t], True)
            if recorded(space):
                out[space] = (partial(make_dataset_for, t, True), _run_for(LOOP_TIER_SLOTS[t], True))
    # the flag paths (#866 Z25), once recorded: from then on CI scores their lines
    for flag_v2 in ((False, True) if not v2 else (True,)):
        out.update(
            {name: pair for name, pair in flag_variants(flag_v2).items() if recorded(name)}
        )
    # W1 pedagogy cases, once W0 records `<slot>__pedagogy`
    for ped_v2 in ((False, True) if not v2 else (True,)):
        out.update(
            {
                name: pair
                for name, pair in pedagogy_variants(ped_v2).items()
                if recorded(name)
            }
        )
    return out


#: run_all.py iterates these.
VARIANTS = replay_variants()


if __name__ == "__main__":
    ensure_utf8_output()
    update = os.getenv("SAPLING_EVAL_UPDATE_BASELINES") == "1"
    only = [s for s in (os.getenv("LOOP_EVAL_SLOTS") or "").split(",") if s]
    # LOOP_EVAL_FLAGS=1: record (or replay) the flag-path datasets (#866 Z25)
    # LOOP_EVAL_PEDAGOGY=1: record (or replay) the W1 pedagogy datasets
    if os.getenv("LOOP_EVAL_PEDAGOGY") == "1":
        pool = pedagogy_variants()
    elif os.getenv("LOOP_EVAL_FLAGS") == "1":
        pool = flag_variants()
    else:
        pool = VARIANTS
    chosen = {n: v for n, v in pool.items() if not only or n in only}
    results = {
        name: evaluate_dataset(make, run, update=update) for name, (make, run) in chosen.items()
    }
    for name, ok in results.items():
        print(f"  {'PASS' if ok else 'FAIL'}  {name}")
    if not all(results.values()):
        sys.exit(1)
