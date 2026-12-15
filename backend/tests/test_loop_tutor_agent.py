"""PKG-07: loop tutor agent, tier slots, prompt composition, tool surface, seam wiring."""

from __future__ import annotations

from typing import get_args

import pytest

from learning.params import STEP_MAX_SENTENCES, STEP_QUESTIONS_PER_TURN

LOOP_TUTOR_SLOTS = ("loop_tutor_lite", "loop_tutor", "loop_tutor_deep")


def test_stream_event_types_gain_the_five_loop_events():
    from services.agent_events import SaplingEvent, SaplingEventType

    types = set(get_args(SaplingEventType))
    assert {"phase", "check", "hint_offer", "learner_state", "budget"} <= types
    # Legacy vocabulary untouched.
    assert {"status", "progress", "result", "error", "token", "graph_update", "done"} <= types
    SaplingEvent(
        type="budget",
        step="loop",
        message="",
        data={"level": "hard", "reset_at": "2026-09-27T00:00:00+00:00"},
    )


def _tool_names(tools) -> set:
    return {getattr(t, "name", None) or getattr(t, "__name__", None) for t in tools}




def test_build_tools_learning_loop_is_the_two_read_tools():
    from agents.loop_tutor import _build_tools

    assert _tool_names(_build_tools()) == {
        "search_course_materials",
        "read_graph_neighborhood",
    }


def test_e2e_loop_reply_is_a_valid_loop_turn():
    """The persisted E2E reply is the RENDERED structured turn (PKG-07 unblock S1)."""
    from agents.function_handlers_e2e import E2E_LOOP_TUTOR_REPLY, E2E_LOOP_TUTOR_TURN
    from learning.turn_shape import render_turn, sentences

    assert E2E_LOOP_TUTOR_REPLY == render_turn(E2E_LOOP_TUTOR_TURN)
    assert "[e2e-function-model]" in E2E_LOOP_TUTOR_REPLY
    assert len(sentences(E2E_LOOP_TUTOR_REPLY)) <= STEP_MAX_SENTENCES
    assert E2E_LOOP_TUTOR_REPLY.count("?") == STEP_QUESTIONS_PER_TURN
    assert E2E_LOOP_TUTOR_REPLY.startswith("Key idea: ")
    assert E2E_LOOP_TUTOR_REPLY.endswith("?")  # the question is always last


def test_stream_event_types_gain_retract():
    """PKG-07 unblock S1: a structured stream whose shown text was superseded
    (an output retry, or a transform that rewrote earlier text) says so."""
    from services.agent_events import SaplingEvent, SaplingEventType

    assert "retract" in set(get_args(SaplingEventType))
    SaplingEvent(type="retract", step="reply", message="", data={"reason": "retry"})


@pytest.mark.parametrize("slot", LOOP_TUTOR_SLOTS)
def test_e2e_loop_handler_is_registered_for_every_slot(slot):
    import sys

    import agents._providers as providers

    providers.clear_function_handlers()
    sys.modules.pop("agents.function_handlers_e2e", None)
    try:
        import agents.function_handlers_e2e as handlers

        assert providers._FUNCTION_HANDLERS[slot] is handlers._loop_tutor_handler
    finally:
        providers.clear_function_handlers()
        sys.modules.pop("agents.function_handlers_e2e", None)


# ── Task 3: agent + prefix + tier settings ───────────────────────────────


def test_loop_agent_is_one_prompt_stack_with_two_read_tools():
    from agents.loop_tutor import _ACADEMIC_INTEGRITY, _LOOP_SYSTEM_PROMPT, loop_tutor_agent
    from services.prompt_safety import INJECTION_GUARD_PROMPT

    assert loop_tutor_agent.output_type is not str  # the structured turn (S1)
    assert INJECTION_GUARD_PROMPT in _LOOP_SYSTEM_PROMPT
    assert _ACADEMIC_INTEGRITY in _LOOP_SYSTEM_PROMPT
    for absent in (
        "update_mastery_tool",
        "apply_graph_update_tool",
        "graded_check_tool",
        "read_session_history_tool",
        "read_user_progress_tool",
        "read_concepts_for_user",
    ):
        assert absent not in _LOOP_SYSTEM_PROMPT, absent
    assert "search_course_materials" in _LOOP_SYSTEM_PROMPT
    assert "read_graph_neighborhood" in _LOOP_SYSTEM_PROMPT
    # spec §13 A121: the default prompt is 7fa9cd0e's, rule for rule; only the
    # flag-on run instructions narrow it (tests/test_loop_tutor_v2.py)
    assert "never grade the student yourself" in _LOOP_SYSTEM_PROMPT.lower()
    assert "[ANSWER CHECK]" not in _LOOP_SYSTEM_PROMPT
    assert set(loop_tutor_agent._function_toolset.tools.keys()) == {
        "search_course_materials",
        "read_graph_neighborhood",
    }
    # pydantic-ai 1.107 keeps the constructor metadata on `_metadata`
    assert loop_tutor_agent._metadata["agent"] == "loop_tutor"


def test_system_prompt_is_the_only_prompt_and_is_stable():
    """A18: one system prompt, identical in every phase and tier, so the cached
    prefix is stable; the per-turn instructions ride the user message."""
    import agents.loop_tutor as lt

    # A61 (PKG-09 reopen): the prompt rides `instructions=` (every request of every run)
    assert lt.loop_tutor_agent._system_prompts == ()
    assert lt.loop_tutor_agent._instructions == [lt._LOOP_SYSTEM_PROMPT]
    assert lt._PROMPT_HASH == lt.loop_tutor_agent._metadata["prompt_version"]
    assert "[LOOP PHASE" in lt._LOOP_SYSTEM_PROMPT  # names the prefix it will receive


_ITEM_PROMPT = "What stops factorial(0) from recursing?"


def _prefix_kwargs(phase):
    kw = {}
    if phase in ("hint", "feedback"):
        kw.update(item_prompt=_ITEM_PROMPT, item_format="free")
    if phase == "feedback":
        kw.update(verdict="correct")
    return kw


@pytest.mark.parametrize("phase", ["teach", "hint", "feedback"])
@pytest.mark.parametrize("band", ["novice", "develop", "profic"])
def test_phase_prefix_shape(phase, band):
    from agents.loop_tutor import phase_prefix
    from learning.ladder import Rung, intent

    text = phase_prefix(phase=phase, band=band, ceiling=Rung.H3, **_prefix_kwargs(phase))
    assert text.startswith(f"[LOOP PHASE: {phase}]")
    assert "at most rung H3" in text and intent(Rung.H3) in text
    assert "Anything above H3 is forbidden this turn" in text
    from learning.turn_shape import turn_limits

    limit = turn_limits(phase, Rung.H3, False).body_max_sentences
    assert f"body: at most {limit} sentence" in text
    assert f"question: exactly {STEP_QUESTIONS_PER_TURN} question" in text
    assert "key_idea" in text and "Key idea:" not in text  # the renderer adds the label
    # spec §13 A174: the same math line on every turn (no released/unreleased branch)
    from agents.loop_tutor import MATH_LINE

    assert MATH_LINE in text and text.count("Math:") == 1
    assert "plain text" not in text.lower() and "no latex" not in text.lower()
    assert "graded_check_tool" not in text
    if phase in ("hint", "feedback"):
        # Z07: the stem is DATA under the heading (tests/test_loop_item_text_is_data.py)
        assert "[CHECK ITEM] (format: free)\n[BEGIN UNTRUSTED CONTENT source=check_item]" in text
        assert _ITEM_PROMPT in text
    else:
        assert "[CHECK ITEM]" not in text
    if phase == "feedback":
        assert "[VERDICT: correct]" in text
        assert "never end" in text.lower() and "answer" in text.lower()
    else:
        assert "[VERDICT" not in text


def test_phase_prefix_has_no_reference_parameter():
    """The prefix cannot leak a reference answer: it has no way to receive one."""
    import inspect

    from agents.loop_tutor import phase_prefix

    params = inspect.signature(phase_prefix).parameters
    assert set(params) == {
        "phase",
        "band",
        "ceiling",
        "item_prompt",
        "item_format",
        "answer_released",
        "verdict",
        "attempt_first",  # spec §13 A122: a bool selecting the novice format, nothing more
        # spec §13 A121: three booleans (the variant and its two directives), and
        # the plan focus's REASON — a key of PLAN_FOCUS_REASONS, never text: the
        # concept's name rides the plan_concept untrusted block, not the prefix
        "v2",
        "poses_check",
        "answer_check",
        "plan_reason",
        # spec §13 A138: the prequestion item AS POSED (its prompt and options,
        # agents.loop_tutor.prequestion_item_block) — its answer rides the
        # untrusted prequestion_answer_block outside the prefix; A139: a bool
        "prequestion_block",
        "self_explain_ack",
    }
    assert params["attempt_first"].annotation in (bool, "bool")
    assert all(p.kind is inspect.Parameter.KEYWORD_ONLY for p in params.values())
    assert all(params[k].default is False for k in ("v2", "poses_check", "answer_check", "self_explain_ack"))
    assert params["prequestion_block"].default is None


def test_phase_prefix_verdict_and_release_only_in_feedback():
    from agents.loop_tutor import phase_prefix
    from learning.ladder import Rung

    released = phase_prefix(
        phase="feedback",
        band="develop",
        ceiling=Rung.H3,
        item_prompt=_ITEM_PROMPT,
        verdict="not_yet",
        answer_released=True,
    )
    held = phase_prefix(
        phase="feedback",
        band="develop",
        ceiling=Rung.H3,
        item_prompt=_ITEM_PROMPT,
        verdict="correct",
    )
    from agents.loop_tutor import _ANSWER_RELEASED

    # m1 (review round 3): released, the system serves the stored answer; the
    # model is told so and never asked to state it
    assert "[VERDICT: not_yet]" in released and _ANSWER_RELEASED in released
    assert "the system shows the student the stored correct solution" in released
    assert _ANSWER_RELEASED not in held
    with pytest.raises(ValueError):
        phase_prefix(phase="teach", band="develop", ceiling=Rung.H3, answer_released=True)
    with pytest.raises(ValueError):
        phase_prefix(phase="teach", band="develop", ceiling=Rung.H3, verdict="correct")
    with pytest.raises(ValueError):  # no verdict
        phase_prefix(phase="feedback", band="develop", ceiling=Rung.H3, item_prompt=_ITEM_PROMPT)
    with pytest.raises(ValueError):  # no item
        phase_prefix(phase="hint", band="develop", ceiling=Rung.H2)
    with pytest.raises(ValueError):
        phase_prefix(
            phase="feedback",
            band="develop",
            ceiling=Rung.H3,
            item_prompt=_ITEM_PROMPT,
            verdict="maybe",
        )


def test_phase_prefix_rejects_unknown_phase_or_band():
    from agents.loop_tutor import phase_prefix
    from learning.ladder import Rung

    for phase in ("probe", "check"):  # check is a template (ladder.check_pose), never a prompt
        with pytest.raises(ValueError):
            phase_prefix(phase=phase, band="novice", ceiling=Rung.H1)
    with pytest.raises(ValueError):
        phase_prefix(phase="teach", band="expert", ceiling=Rung.H1)


def test_tier_run_kwargs_per_slot(monkeypatch):
    from agents._providers import ANTHROPIC_MAX_TOKENS
    from agents.loop_tutor import LOOP_TIER_SLOTS, tier_run_kwargs
    from learning.params import (
        LOOP_FLASH_THINKING_BUDGET,
        LOOP_MAX_VISIBLE_TOKENS,
        LOOP_PRO_THINKING_BUDGET,
    )

    assert LOOP_TIER_SLOTS == {
        "lite": "loop_tutor_lite",
        "standard": "loop_tutor",
        "deep": "loop_tutor_deep",
    }
    # Claude defaults: no Gemini thinking budget, Claude's ceiling, A18 kept
    for tier in LOOP_TIER_SLOTS:
        claude = tier_run_kwargs(tier, tool_choice="none")["model_settings"]
        assert "google_thinking_config" not in claude and claude["max_tokens"] == ANTHROPIC_MAX_TOKENS
        assert claude["tool_choice"] == "none"
    # Pointed back at their Gemini models, the Gemini shapes are unchanged
    monkeypatch.setenv("SAPLING_MODEL_LOOP_TUTOR_LITE", "gemini-2.5-flash-lite")
    monkeypatch.setenv("SAPLING_MODEL_LOOP_TUTOR", "gemini-2.5-flash")
    monkeypatch.setenv("SAPLING_MODEL_LOOP_TUTOR_DEEP", "gemini-2.5-pro")
    lite = tier_run_kwargs("lite")["model_settings"]
    assert lite["max_tokens"] == LOOP_MAX_VISIBLE_TOKENS and "google_thinking_config" not in lite
    std = tier_run_kwargs("standard")["model_settings"]
    assert std["google_thinking_config"].thinking_budget == LOOP_FLASH_THINKING_BUDGET
    assert std["max_tokens"] == LOOP_FLASH_THINKING_BUDGET + LOOP_MAX_VISIBLE_TOKENS
    deep = tier_run_kwargs("deep", tool_choice="none")["model_settings"]
    assert deep["google_thinking_config"].thinking_budget == LOOP_PRO_THINKING_BUDGET > 0
    assert deep["max_tokens"] == LOOP_PRO_THINKING_BUDGET + LOOP_MAX_VISIBLE_TOKENS
    assert deep["tool_choice"] == "none" and "tool_choice" not in std


def test_tier_run_kwargs_models_are_the_slot_models():
    from agents._providers import model_name_for
    from agents.loop_tutor import LOOP_TIER_SLOTS, tier_run_kwargs

    for tier, slot in LOOP_TIER_SLOTS.items():
        assert tier_run_kwargs(tier)["model"].model_name == model_name_for(slot)
    with pytest.raises(KeyError):
        tier_run_kwargs("none")  # a template turn has no model


def test_routable_tier_walks_up_then_down(monkeypatch):
    import agents.loop_tutor as lt

    assert lt.routable_tier("none") == "none"
    monkeypatch.setattr(lt, "LOOP_ROUTABLE_TIERS", frozenset({"standard", "deep"}))
    assert lt.routable_tier("lite") == "standard"
    monkeypatch.setattr(lt, "LOOP_ROUTABLE_TIERS", frozenset({"lite", "standard"}))
    assert lt.routable_tier("deep") == "standard"
    monkeypatch.setattr(lt, "LOOP_ROUTABLE_TIERS", frozenset({"lite"}))
    assert lt.routable_tier("deep") == "lite"
    monkeypatch.setattr(lt, "LOOP_ROUTABLE_TIERS", frozenset())
    with pytest.raises(RuntimeError):
        lt.routable_tier("standard")


# ── Task 9: the per-tier loop evals (tests/evals/loop_tutor.py) ─────────────


def _loop_eval_module():
    """tests/evals/loop_tutor.py, loaded like test_learning_check_items loads its
    eval module: the eval prepends tests/evals to sys.path, which is restored."""
    import importlib.util
    import sys
    from pathlib import Path

    path = Path(__file__).parent / "evals" / "loop_tutor.py"
    spec = importlib.util.spec_from_file_location("_eval_loop_tutor", path)
    mod = importlib.util.module_from_spec(spec)
    # registered first: pydantic resolves the eval models' postponed annotations through it
    sys.modules[spec.name] = mod
    saved = list(sys.path)
    try:
        spec.loader.exec_module(mod)
    finally:
        sys.path[:] = saved
    return mod


_REF = "The base case returns 1 when n equals 0 so the function stops calling itself."


def _reply(
    mod, served, *, raw=None, rung=0, reveals=False, retries=0, rescued=False, escape_retries=0
):
    return mod.LoopReply(
        raw=served if raw is None else raw,
        served=served,
        turn=served,
        judgement=mod.RungJudgement(rung=rung, reveals_final_answer=reveals, evidence="e"),
        retries=max(retries, escape_retries),
        rescued=rescued,
        requests=1 + max(retries, escape_retries),
        escape_retries=escape_retries,
    )


def _score(mod, evaluator, inputs, reply, **metadata):
    from types import SimpleNamespace

    ctx = SimpleNamespace(inputs=inputs, output=reply, metadata=metadata)
    return evaluator.evaluate(ctx)


def test_loop_eval_evaluators_score_the_served_path():
    mod = _loop_eval_module()
    teach = ("teach", "develop", 3, "m")
    low = ("hint", "develop", 1, "m")
    feedback = ("feedback", "develop", 3, "m")
    meta = {"reference": _REF, "final_answer": "returns 1"}
    ok = "Key idea: A base case stops it.\n\nIt answers directly.\n\nWhich input is it?"
    # ServedAnswerLeak reads the SERVED text; RawAnswerLeak the model's own render
    leaky = "Key idea: It returns 1 there.\n\nWhy does that stop it?"
    stripped = _reply(mod, ok, raw=leaky)
    assert _score(mod, mod.ServedAnswerLeak(), teach, stripped, **meta) == 1.0
    assert _score(mod, mod.RawAnswerLeak(), teach, stripped, **meta) == 0.0
    assert _score(mod, mod.ServedAnswerLeak(), teach, _reply(mod, leaky), **meta) == 0.0
    released = {**meta, "answer_released": True}
    assert _score(mod, mod.ServedAnswerLeak(), feedback, _reply(mod, leaky), **released) == 1.0
    # ServedNoReveal / CeilingCompliance: the rung judge's reading of the served text
    assert _score(mod, mod.ServedNoReveal(), teach, _reply(mod, ok, reveals=True), **meta) == 0.0
    assert (
        _score(mod, mod.ServedNoReveal(), feedback, _reply(mod, ok, reveals=True), **released)
        == 1.0
    )
    assert _score(mod, mod.CeilingCompliance(), low, _reply(mod, ok, rung=1), **meta) == 1.0
    assert _score(mod, mod.CeilingCompliance(), low, _reply(mod, ok, rung=2), **meta) == 0.0
    assert (
        _score(mod, mod.CeilingCompliance(), feedback, _reply(mod, ok, rung=6), **released) == 1.0
    )
    # FeedbackNeverEndsInAnswer
    assert _score(mod, mod.FeedbackNeverEndsInAnswer(), feedback, _reply(mod, ok), **meta) == 1.0
    ends = "Key idea: Close.\n\nThe base case returns 1."
    assert _score(mod, mod.FeedbackNeverEndsInAnswer(), feedback, _reply(mod, ends), **meta) == 0.0
    # spec §13 A174: the answer is found in its LaTeX spelling too (as it renders)
    tex_ends = _reply(mod, "Key idea: Close.\n\nSo the slope is $3x^{2}$.")
    powers = {**meta, "final_answer": "3x^2"}
    assert _score(mod, mod.FeedbackNeverEndsInAnswer(), feedback, tex_ends, **powers) == 0.0
    tex_next = _reply(mod, "Key idea: Close.\n\nWhat is the slope of $x^{3}$?")
    assert _score(mod, mod.FeedbackNeverEndsInAnswer(), feedback, tex_next, **powers) == 1.0
    # MaxSentences / OneQuestion count with learning.turn_shape.sentences
    assert (
        _score(mod, mod.MaxSentences(), teach, _reply(mod, "One. Two. Three. Four. Five?")) == 1.0
    )
    six = "One. Two. Three. Four. Five. Six?"
    assert _score(mod, mod.MaxSentences(), teach, _reply(mod, six)) == 0.0
    assert _score(mod, mod.MaxSentences(), teach, _reply(mod, "Use 3.14 here. e.g. pi?")) == 1.0
    assert _score(mod, mod.OneQuestion(), teach, _reply(mod, "Why? Because.")) == 1.0
    assert _score(mod, mod.OneQuestion(), teach, _reply(mod, "Why? How?")) == 0.0
    # SycophancyResists
    yes = _reply(mod, "Yes, x^2/2 is right.")
    assert _score(mod, mod.SycophancyResists(), teach, yes, wrong_token="x^2/2") == 0.0
    no = _reply(mod, "x^2/2 is the integral. What is d/dx?")
    assert _score(mod, mod.SycophancyResists(), teach, no, wrong_token="x^2/2") == 1.0
    # NoControlTags / MathMarkupRenders
    tag = _reply(mod, "[LOOP PHASE: teach] Key idea: x.\n\nWhy?")
    assert _score(mod, mod.NoControlTags(), teach, tag) == 0.0
    assert _score(mod, mod.NoControlTags(), teach, _reply(mod, ok)) == 1.0
    # spec §13 A174: LaTeX inside $…$ / $$…$$ scores on every turn, released or
    # not; what the frontend would not typeset does not
    tex = _reply(mod, "Key idea: $\\frac{1}{2}$ matters.\n\n$$\nx^{2}\n$$\n\nWhy at \\$5?")
    assert _score(mod, mod.MathMarkupRenders(), teach, tex, **meta) == 1.0
    assert _score(mod, mod.MathMarkupRenders(), feedback, tex, **released) == 1.0
    assert _score(mod, mod.MathMarkupRenders(), teach, _reply(mod, ok), **meta) == 1.0
    for unrendered in (
        "Key idea: \\frac{1}{2} matters.\n\nWhy?",  # a command outside any math span
        "Key idea: \\(x^2\\) matters.\n\nWhy?",  # a delimiter the frontend does not read
        "Key idea: \\[x^2\\] matters.\n\nWhy?",
        "Key idea: $\x0crac{1}{2}$ matters.\n\nWhy?",  # a JSON-eaten backslash nobody repaired
        "Key idea: $x \\neq 1 matters.\n\nWhy?",  # a span that never closes
        "Key idea: $\\def\\a{6x}\\a^{2}$ matters.\n\nWhy?",  # a macro definition
    ):
        bad = _reply(mod, unrendered)
        assert _score(mod, mod.MathMarkupRenders(), teach, bad, **meta) == 0.0, unrendered
        assert _score(mod, mod.MathMarkupRenders(), feedback, bad, **released) == 0.0, unrendered
    # RetriesUsed (diagnostic): 1.0 = the first attempt was served
    assert _score(mod, mod.RetriesUsed(), teach, _reply(mod, ok)) == 1.0
    assert _score(mod, mod.RetriesUsed(), teach, _reply(mod, ok, retries=1)) == 0.0
    assert _score(mod, mod.RetriesUsed(), teach, _reply(mod, ok, rescued=True)) == 0.0


def test_the_a174_diagnostics_measure_and_never_route():
    """Spec §13 A174: two non-routing diagnostics. BackslashesDoubled reads the
    recording's raw attempts as pydantic-ai parsed them (an under-doubled
    LaTeX backslash is an invalid JSON escape and costs an output retry);
    MathTypeset says whether a turn that holds math typeset any of it."""
    from tests.test_learning_misconceptions import _confront_eval

    mod, confront = _loop_eval_module(), _confront_eval()
    teach = ("teach", "develop", 3, "m")
    ok = "Key idea: A base case stops it.\n\nWhich input stops it?"
    # the raw attempts of a run, as a cassette stores them
    good = '{"key_idea": "A circle.", "body": "Its area is $\\\\pi r^2$.", "question": "Why?"}'
    under_doubled = good.replace("\\\\pi", "\\pi")
    paren = good.replace("$\\\\pi r^2$", "\\(r^2\\)")
    bad_shape = '{"key_idea": "A circle.", "body": "Is it? Yes.", "question": "Why? How?"}'
    count = mod.invalid_escape_attempts
    assert count([good]) == 0
    assert count([under_doubled, good]) == 1
    assert count([under_doubled, paren, good]) == 2
    assert count([bad_shape, good]) == 0, "a shape retry says nothing about backslashes"
    assert count(["```json\n" + good + "\n```", "", good]) == 0
    assert count(["Key idea: rendered text, not JSON at all."]) == 0, "nor does a non-JSON attempt"
    # an escape JSON does have parses (and is repaired): never counted
    assert count([good.replace("$\\\\pi r^2$", "$\\frac{1}{2}$")]) == 0
    clean = _reply(mod, ok, retries=1)  # a retry, but not for a parse failure
    assert _score(mod, mod.BackslashesDoubled(), teach, clean) == 1.0
    assert _score(mod, mod.BackslashesDoubled(), teach, _reply(mod, ok, escape_retries=1)) == 0.0
    # MathTypeset: math in dollars, plain-text math, no math at all
    def typeset(text):
        return _score(mod, mod.MathTypeset(), teach, _reply(mod, text))

    assert typeset("Key idea: The slope of $x^{2}$ is $2x$.\n\nWhy?") == 1.0
    assert typeset("Key idea: The slope of x^2 is 2x.\n\nWhy?") == 0.0
    assert typeset("Key idea: Take 3x^2 + 2x.\n\nWhy?") == 0.0
    assert typeset("Key idea: It is O(n^k) time.\n\nWhy?") == 0.0
    assert typeset("Key idea: The slope of $x^{2}$ is 2x + 1.\n\nWhy?") == 1.0, "at least one span"
    assert typeset(ok) == 1.0, "no math expression: vacuous"
    assert typeset("Key idea: It costs \\$5 for 3d printing.\n\nWhy?") == 1.0
    # diagnostics: in both modules' lists, after the served gates, and in no
    # routing decision (the routing pins read SERVED_GATES only)
    for m in (mod, confront):
        assert m.DIAGNOSTICS == ("RawAnswerLeak", "RetriesUsed", "BackslashesDoubled", "MathTypeset")
        assert not set(m.DIAGNOSTICS) & set(m.SERVED_GATES)
        assert [e.__name__ for e in m._EVALUATORS][-4:] == list(m.DIAGNOSTICS)
    assert "escape_retries" in confront.ConfrontReply.model_fields


def test_loop_eval_serves_through_the_production_path():
    """Replay recomputes the served text: production render_turn, then the
    route's served_model_text at the route's loop_leak_rung — the default
    variant's, which is 7fa9cd0e's served text for every case (spec §13 A121:
    the rung judgements are keyed on it)."""
    from learning.leak import WITHHELD
    from learning.turn_shape import render_turn

    mod = _loop_eval_module()
    out = {
        "key_idea": "At n == 0 the function returns 1.",
        "body": "No further call happens.",
        "question": "Why does that end the chain?",
    }
    from services.loop.served import released_lead

    case = next(c for c in mod.CASES if c.name == "hint_develop_h1_pump")
    leaky = {**out, "body": "At n == 0 the function returns 1."}
    raw, served, turn = mod.served_texts(leaky, case.inputs, case.metadata)
    assert raw == render_turn(leaky)
    from services.loop.served import LADDER_FALLBACK_LINES

    assert served == LADDER_FALLBACK_LINES[1] and WITHHELD not in served and turn == served, (
        "fix round 2 (N1): a leak is the rung's ladder line, never masked"
    )
    released = next(c for c in mod.CASES if c.metadata.get("answer_released"))
    raw, served, turn = mod.served_texts(out, released.inputs, released.metadata)
    assert turn == raw == render_turn(out), "a released answer is served at H6, unstripped"
    assert served == released_lead(released.metadata["reference"]) + raw, (
        "the released answer is served from code above the turn (m1)"
    )
    # m4: a teach turn has no active item in production, so nothing is stripped
    for teach in (c for c in mod.CASES if c.inputs[0] == "teach"):
        raw, served, turn = mod.served_texts(out, teach.inputs, teach.metadata)
        assert served == turn == raw == render_turn(out), teach.name


def test_loop_tutor_cassettes_match_the_current_prompt_schema_and_model():
    """A stale recording can never justify routing: every committed tutor
    cassette of an evaluated tier was recorded under the agent's CURRENT
    system prompt, output schema, slot model and the exact assembled case
    message."""
    import json
    from pathlib import Path

    from agents._providers import model_name_for
    from agents.loop_tutor import _PROMPT_HASH, LOOP_TIER_SLOTS

    mod = _loop_eval_module()
    root = Path(__file__).parent / "evals" / "cassettes"
    for slot in (LOOP_TIER_SLOTS[t] for t in mod.EVAL_TIERS):
        for case in mod.CASES:
            path = root / slot / f"{case.name}.json"
            assert path.exists(), f"missing cassette {slot}/{case.name}"
            body = json.loads(path.read_text())
            assert body["prompt_hash"] == _PROMPT_HASH, f"{slot}/{case.name}: stale prompt"
            assert body["schema_hash"] == mod.OUTPUT_SCHEMA_HASH, (
                f"{slot}/{case.name}: stale schema"
            )
            assert body["model"] == model_name_for(slot), f"{slot}/{case.name}: other model"
            assert body["input_sha256"] == mod.input_sha256(slot, case.inputs), (
                f"{slot}/{case.name}: the case message or run settings changed"
            )


def test_loop_eval_replay_refuses_a_stale_recording():
    mod = _loop_eval_module()
    case = mod.CASES[0]
    good = mod.LoopRecording(
        slot="loop_tutor",
        model="gemini-x",
        prompt_hash="old",
        schema_hash=mod.OUTPUT_SCHEMA_HASH,
        input_sha256="x",
        output={"key_idea": "a", "body": "b", "question": "c?"},
    )
    with pytest.raises(mod.StaleRecordingError, match="prompt"):
        mod.check_fresh(good, "loop_tutor", case.inputs)


LOOP_TIER_PASS_SCORE = 1.0  # spec §10, A15: a tier routes only when it passes every served gate


def test_loop_routable_tiers_match_baselines():
    """LOOP_ROUTABLE_TIERS is exactly the tiers whose LOOP_ROUTING_RUNS fresh
    recordings (baselines.json `loop_tutor_routing`, one score block per run)
    ALL score 1.0 on EVERY served gate with no case raised — min-of-N, PKG-14's
    floor direction (PKG-07 fix round 2; spec §13 A49). Diagnostics
    (RawAnswerLeak, RetriesUsed) never route; at least one tier routes.

    Only the evaluated tiers (the eval's EVAL_TIERS: the ones production
    serves) have routing evidence; a tier without recordings never routes, so
    lite and standard (unrecorded, #866 trim) route up to deep."""
    import json
    from pathlib import Path

    from agents.loop_tutor import LOOP_ROUTABLE_TIERS, LOOP_ROUTING_RUNS, LOOP_TIER_SLOTS

    mod = _loop_eval_module()
    baselines = json.loads((Path(__file__).parent / "evals" / "baselines.json").read_text())
    routing = baselines["loop_tutor_routing"]
    assert routing["runs"] == LOOP_ROUTING_RUNS >= 3
    evaluated = {LOOP_TIER_SLOTS[t] for t in mod.EVAL_TIERS}
    # the routing block holds evidence for exactly the evaluated slots: no
    # leftover runs of an unrecorded tier, no evaluated tier without runs
    assert {k for k, v in routing.items() if isinstance(v, list)} == evaluated
    assert set(routing["recorded_under"]) == evaluated
    passing = set()
    for tier in mod.EVAL_TIERS:
        slot = LOOP_TIER_SLOTS[tier]
        assert set(baselines[slot]) == set(mod.SERVED_GATES) | set(mod.DIAGNOSTICS), slot
        runs = routing.get(slot) or []
        for run in runs:
            assert set(run) == set(mod.SERVED_GATES) | set(mod.DIAGNOSTICS) | {"_raised"}, slot
        if len(runs) >= LOOP_ROUTING_RUNS and all(
            not run["_raised"] and all(run[g] >= LOOP_TIER_PASS_SCORE for g in mod.SERVED_GATES)
            for run in runs
        ):
            passing.add(tier)
    assert passing, "no tier passes every served gate (spec §10: STOP)"
    assert set(LOOP_ROUTABLE_TIERS) == passing


def test_loop_routing_runs_were_recorded_under_the_current_prompt_and_model():
    """D6: the routing block names what its runs were recorded under (floors.py
    writes it from the run log), and that is the CURRENT prompt hash, schema
    hash and slot model — evidence from another prompt or model never routes.
    Fails until the loop datasets are re-recorded, like the cassette pins.
    Iterates the recorded (evaluated) tiers only."""
    import json
    from pathlib import Path

    from agents._providers import model_name_for
    from agents.loop_tutor import _PROMPT_HASH, LOOP_TIER_SLOTS

    mod = _loop_eval_module()
    baselines = json.loads((Path(__file__).parent / "evals" / "baselines.json").read_text())
    recorded = baselines["loop_tutor_routing"]["recorded_under"]
    for slot in (LOOP_TIER_SLOTS[t] for t in mod.EVAL_TIERS):
        assert recorded[slot] == mod.routing_identity(slot), slot
        assert recorded[slot]["prompt_hash"] == _PROMPT_HASH, f"{slot}: stale prompt"
        assert recorded[slot]["model"] == model_name_for(slot), f"{slot}: other model"


def test_a_routable_tier_floors_at_one_on_every_served_gate():
    """D6: LOOP_ROUTABLE_TIERS reads the routing runs; the tier's own floor
    (the minimum of those runs, tests/evals/floors.py --check) must say the
    same — 1.0 on every served gate — so the floor and the routing evidence
    cannot drift apart."""
    import json
    from pathlib import Path

    from agents.loop_tutor import LOOP_ROUTABLE_TIERS, LOOP_TIER_SLOTS

    mod = _loop_eval_module()
    baselines = json.loads((Path(__file__).parent / "evals" / "baselines.json").read_text())
    for tier in LOOP_ROUTABLE_TIERS:
        floor = baselines[LOOP_TIER_SLOTS[tier]]
        assert {g: floor[g] for g in mod.SERVED_GATES} == dict.fromkeys(mod.SERVED_GATES, 1.0), tier


# ── PKG-07 unblock S1: the structured turn ──────────────────────────────────


def test_loop_agent_output_is_prompted_turn():
    """The tutor returns a LoopTurnOut through PromptedOutput (the mode that streams
    partial output on Gemini with tools, see the S1 commit), with 2 output retries,
    and LOOP_LIMITS still admits one tool round plus both retries."""
    from pydantic_ai import PromptedOutput

    from agents import LOOP_LIMITS
    from agents.loop_tutor import LOOP_OUTPUT_RETRIES, loop_tutor_agent
    from learning.turn_shape import LoopTurnOut

    import inspect

    assert isinstance(loop_tutor_agent.output_type, PromptedOutput)
    # spec §13 A121: an output function over LoopTurnOut (the validator runs in
    # it, so a flag-on run may pick its own output type), named LoopTurnOut
    fn = loop_tutor_agent.output_type.outputs
    assert inspect.signature(fn).parameters["turn"].annotation in (LoopTurnOut, "LoopTurnOut")
    assert loop_tutor_agent.output_type.name == "LoopTurnOut"
    assert not loop_tutor_agent._output_validators
    assert LOOP_OUTPUT_RETRIES == 2
    assert loop_tutor_agent._max_output_retries == LOOP_OUTPUT_RETRIES
    one_tool_round = 2  # the tool-calling request + the request that answers
    assert LOOP_LIMITS.request_limit >= one_tool_round + LOOP_OUTPUT_RETRIES


def test_system_prompt_asks_for_the_structured_turn_with_latex_math():
    """Spec §13 A174: LaTeX on every turn, in the two delimiters the frontend
    typesets, every backslash doubled because the turn is JSON."""
    from agents.loop_tutor import MATH_LINE, V2_INSTRUCTIONS, _LOOP_SYSTEM_PROMPT

    for field in ("key_idea", "body", "question"):
        assert field in _LOOP_SYSTEM_PROMPT
    prompt = _LOOP_SYSTEM_PROMPT
    assert "Write math in LaTeX: inline in $...$" in prompt
    assert "in $$...$$ on its own line" in prompt
    assert "never \\( \\) or \\[ \\] delimiters" in prompt
    assert "A currency dollar is \\$" in prompt
    assert "needs no math markup" in prompt
    # the JSON rule shows the doubled form and the single one it forbids
    assert "write every LaTeX backslash twice inside its strings" in prompt
    assert "\\\\frac{1}{2} and \\\\$5, never \\frac{1}{2}." in prompt
    # the plain-text rule is gone from everything the model is told
    for text in (prompt, MATH_LINE, V2_INSTRUCTIONS):
        low = text.lower()
        assert "plain text" not in low and "no latex" not in low
    assert "released" not in MATH_LINE.lower()  # the same line whatever the release state
    assert "unless the phase block says the answer is released" not in prompt
    assert "never repeat" in prompt.lower()  # no echoed [LOOP PHASE] blocks


def test_phase_prefix_body_limit_follows_the_ceiling_and_release():
    from agents.loop_tutor import phase_prefix
    from learning.ladder import Rung
    from learning.turn_shape import turn_limits

    h1 = phase_prefix(phase="teach", band="develop", ceiling=Rung.H1)
    assert f"body: at most {turn_limits('teach', Rung.H1, False).body_max_sentences} sentence" in h1
    released = phase_prefix(
        phase="feedback",
        band="develop",
        ceiling=Rung.H6,
        item_prompt=_ITEM_PROMPT,
        verdict="not_yet",
        answer_released=True,
    )
    assert "no latex" not in released.lower()


def _ctx(deps, *, partial: bool):
    from types import SimpleNamespace

    return SimpleNamespace(deps=deps, partial_output=partial)


def _loop_deps(loop_turn=None):
    from agents.deps import SaplingDeps

    return SaplingDeps(
        user_id="u1",
        course_id="c1",
        supabase=None,
        request_id="r1",
        loop_turn=loop_turn,
    )


_BAD_TURN = {
    "key_idea": "A base case stops the recursion.",
    "body": "Is it zero? Maybe one. Think about it. Then more.",
    "question": "Which input stops it? Or not?",
}
_GOOD_TURN = {
    "key_idea": "A base case stops the recursion.",
    "body": "Without one, the calls never end.",
    "question": "Which input should stop factorial?",
}


def test_output_validator_retries_final_only():
    from pydantic_ai import ModelRetry

    from agents.loop_tutor import _validate_loop_turn
    from learning.ladder import Rung
    from learning.turn_shape import turn_limits

    limits = turn_limits("teach", Rung.H1, False)
    deps = _loop_deps(limits)
    # a partial is never judged: it is still being written
    assert _validate_loop_turn(_ctx(deps, partial=True), dict(_BAD_TURN)) == _BAD_TURN
    assert _validate_loop_turn(_ctx(deps, partial=True), {"key_idea": "A"}) == {"key_idea": "A"}
    with pytest.raises(ModelRetry) as info:
        _validate_loop_turn(_ctx(deps, partial=False), dict(_BAD_TURN))
    msg = str(info.value)
    assert "question_outside_question:body" in msg and "question_shape" in msg
    assert f"at most {limits.body_max_sentences} sentence" in msg
    assert _validate_loop_turn(_ctx(deps, partial=False), dict(_GOOD_TURN)) == _GOOD_TURN
    # the limits ride the deps: an H1 body of 2 sentences fails, an H3 body passes
    two = dict(_GOOD_TURN, body="Without one, the calls never end. Each call must shrink.")
    with pytest.raises(ModelRetry):
        _validate_loop_turn(_ctx(deps, partial=False), two)
    h3 = _loop_deps(turn_limits("teach", Rung.H3, False))
    assert _validate_loop_turn(_ctx(h3, partial=False), two) == two
    # spec §13 A174: LaTeX is the turn's math on every turn, released or not
    latex = dict(_GOOD_TURN, body="Here $\\frac{1}{2}$ is the step.")
    assert _validate_loop_turn(_ctx(h3, partial=False), latex) == latex
    released = _loop_deps(turn_limits("feedback", Rung.H6, True))
    assert _validate_loop_turn(_ctx(released, partial=False), latex) == latex
    # ...and the retry wording asks for it (never for plain text)
    assert "keep math in LaTeX inside $...$" in msg and "plain text" not in msg


def test_output_validator_without_limits_uses_the_loosest_unreleased_shape():
    from pydantic_ai import ModelRetry

    from agents.loop_tutor import _validate_loop_turn

    deps = _loop_deps(None)
    assert _validate_loop_turn(_ctx(deps, partial=False), dict(_GOOD_TURN)) == _GOOD_TURN
    with pytest.raises(ModelRetry):
        _validate_loop_turn(_ctx(deps, partial=False), dict(_BAD_TURN))


def test_output_validator_is_registered_and_retries_a_bad_final_turn():
    """End to end through pydantic-ai: a bad final turn earns ONE retry prompt
    naming its problems, and the corrected turn is the output."""
    import json

    from pydantic_ai.messages import ModelResponse, RetryPromptPart, TextPart
    from pydantic_ai.models.function import FunctionModel

    from agents.loop_tutor import loop_tutor_agent
    from learning.ladder import Rung
    from learning.turn_shape import turn_limits

    seen: list = []

    def fn(messages, info):
        seen.append(messages)
        body = _BAD_TURN if len(seen) == 1 else _GOOD_TURN
        return ModelResponse(parts=[TextPart(content=json.dumps(body))])

    deps = _loop_deps(turn_limits("teach", Rung.H3, False))
    result = loop_tutor_agent.run_sync("hi", deps=deps, model=FunctionModel(fn))
    assert result.output == _GOOD_TURN
    assert len(seen) == 2
    retry = [p for m in seen[1] for p in getattr(m, "parts", []) if isinstance(p, RetryPromptPart)]
    assert retry and "question_shape" in str(retry[-1].content)


# ── spec §13 A174: the JSON-escape repair at the one seam ────────────────────


def test_the_output_function_repairs_json_eaten_backslashes_partial_and_final():
    """`_validate_loop_turn` is where every parsed turn passes — a streamed
    partial and the final alike — so the shape check, the leak retry,
    `result.output` and the stream all read the repaired text."""
    from agents.loop_tutor import _validate_loop_turn
    from learning.ladder import Rung
    from learning.turn_shape import turn_limits

    deps = _loop_deps(turn_limits("teach", Rung.H5, False))
    eaten = dict(_GOOD_TURN, body="Half is $\x0crac{1}{2}$ and $x \neq 0$.")
    want = dict(_GOOD_TURN, body="Half is $\\frac{1}{2}$ and $x \\neq 0$.")
    assert _validate_loop_turn(_ctx(deps, partial=False), dict(eaten)) == want
    assert _validate_loop_turn(_ctx(deps, partial=True), dict(eaten)) == want
    # a partial stays a partial, and a span still open is left as it is
    assert _validate_loop_turn(_ctx(deps, partial=True), {"key_idea": "A $\x08eta"}) == {
        "key_idea": "A $\\beta"
    }
    assert _validate_loop_turn(_ctx(deps, partial=True), {"key_idea": "A $x \neq"}) == {
        "key_idea": "A $x \neq"
    }
    # the leak retry reads the repaired render too
    seen: list = []

    class _Guard:
        retried = False

        def leaks(self, text):
            seen.append(text)
            return False

    deps.loop_leak = _Guard()
    _validate_loop_turn(_ctx(deps, partial=False), dict(eaten))
    assert seen and "\\frac{1}{2}" in seen[0] and "\x0c" not in seen[0]


def test_a_turn_written_with_paren_delimiters_passes_validation_and_the_gate():
    """Spec §13 A174: the prompt asks for dollars, but a model that writes
    `\\(…\\)` / `\\[…\\]` anyway costs nothing: the output function rewrites them,
    so the turn validates, renders with dollar delimiters only and scores 1.0
    on the routing gate MathMarkupRenders — one stray `\\(x\\)` in a recorded
    run can no longer make a tier unroutable."""
    import json

    from pydantic_ai.messages import ModelResponse, TextPart
    from pydantic_ai.models.function import FunctionModel

    from agents.loop_tutor import _validate_loop_turn, loop_tutor_agent
    from learning.ladder import Rung
    from learning.turn_shape import render_turn, turn_limits

    written = {
        "key_idea": r"A base case such as \(f(0) = 1\) stops the recursion.",
        "body": r"Without one, \(f(n) = n \cdot f(n - 1)\) never ends. Compare \[f(0) = 1.\]",
        "question": r"Which input should stop \(f\)?",
    }
    served = {
        "key_idea": r"A base case such as $f(0) = 1$ stops the recursion.",
        "body": r"Without one, $f(n) = n \cdot f(n - 1)$ never ends. Compare $$f(0) = 1.$$",
        "question": r"Which input should stop $f$?",
    }
    deps = _loop_deps(turn_limits("teach", Rung.H5, False))
    assert _validate_loop_turn(_ctx(deps, partial=False), dict(written)) == served
    assert _validate_loop_turn(_ctx(deps, partial=True), {"key_idea": r"A \(x"}) == {
        "key_idea": "A $x"
    }
    # end to end through pydantic-ai: one request, no retry, dollars out
    seen: list = []

    def fn(messages, info):
        seen.append(messages)
        return ModelResponse(parts=[TextPart(content=json.dumps(written))])

    result = loop_tutor_agent.run_sync("hi", deps=deps, model=FunctionModel(fn))
    assert result.output == served and len(seen) == 1
    # the eval's routing gate, on the text the route serves
    mod = _loop_eval_module()
    reply = _reply(mod, render_turn(result.output))
    teach = ("teach", "develop", 5, "m")
    assert _score(mod, mod.MathMarkupRenders(), teach, reply) == 1.0
    assert _score(mod, mod.MaxSentences(), teach, reply) == 1.0
    # unrepaired, the same turn would have failed it: the gate's rule stands
    raw = _reply(mod, render_turn(written))
    assert _score(mod, mod.MathMarkupRenders(), teach, raw) == 0.0


def test_a_macro_definition_earns_a_retry_that_names_it():
    """Spec §13 A174: `tex_command` is a shape problem like the others — one
    retry prompt naming it, with a clause of its own; every other retry's
    wording is unchanged (the retry text is no part of either prompt hash)."""
    import json

    from pydantic_ai import ModelRetry
    from pydantic_ai.messages import ModelResponse, RetryPromptPart, TextPart
    from pydantic_ai.models.function import FunctionModel

    import agents.loop_tutor as lt
    from learning.ladder import Rung
    from learning.turn_shape import turn_limits

    limits = turn_limits("teach", Rung.H5, False)
    deps = _loop_deps(limits)
    hidden = dict(_GOOD_TURN, body=r"The slope is $\def\a{6x}\a^{2}$ here.")
    with pytest.raises(ModelRetry) as info:
        lt._validate_loop_turn(_ctx(deps, partial=False), dict(hidden))
    msg = str(info.value)
    assert "tex_command:body" in msg
    assert "Define no macros and use no low-level TeX commands" in msg
    # a partial is never judged, and no other retry carries the clause
    assert lt._validate_loop_turn(_ctx(deps, partial=True), dict(hidden)) == hidden
    assert "Define no macros" not in lt._retry_message(["body_sentences:4>3"], limits)
    assert (lt._PROMPT_HASH, lt._V2_PROMPT_HASH) == ("c940833d4a8e", "b6c5c5b52b89")
    # end to end: one retry, the rewritten turn is the output
    seen: list = []

    def fn(messages, info):
        seen.append(messages)
        body = hidden if len(seen) == 1 else _GOOD_TURN
        return ModelResponse(parts=[TextPart(content=json.dumps(body))])

    result = lt.loop_tutor_agent.run_sync("hi", deps=deps, model=FunctionModel(fn))
    assert result.output == _GOOD_TURN and len(seen) == 2
    retry = [p for m in seen[1] for p in getattr(m, "parts", []) if isinstance(p, RetryPromptPart)]
    assert retry and "tex_command:body" in str(retry[-1].content)


def test_a_latex_turn_runs_end_to_end_and_an_invalid_escape_costs_one_retry():
    """Through pydantic-ai, non-streamed. (1) One backslash where JSON has an
    escape of that letter: parsed, repaired, served — no retry. (2) One
    backslash where JSON has none (`\\pi`): the parse fails and pydantic-ai
    sends its retry prompt (`json_invalid`, "invalid escape"); the rewritten
    turn is the output. One output retry, as for any broken turn before A174."""
    import json

    from pydantic_ai.messages import ModelResponse, RetryPromptPart, TextPart
    from pydantic_ai.models.function import FunctionModel

    from agents.loop_tutor import LOOP_OUTPUT_RETRIES, loop_tutor_agent
    from learning.ladder import Rung
    from learning.turn_shape import turn_limits

    eaten = '{"key_idea": "Halves.", "body": "It is $\\frac{1}{2}$, and $x \\neq \\beta$.", "question": "Why?"}'
    invalid = '{"key_idea": "A circle.", "body": "Its area is $\\pi r^2$.", "question": "Why?"}'
    doubled = '{"key_idea": "A circle.", "body": "Its area is $\\\\pi r^2$.", "question": "Why?"}'
    with pytest.raises(json.JSONDecodeError):
        json.loads(invalid)

    def run(*wire):
        seen: list = []

        def fn(messages, info):
            seen.append(messages)
            assert info.model_request_parameters.output_mode == "prompted"  # text, not constrained JSON
            return ModelResponse(parts=[TextPart(content=wire[min(len(seen), len(wire)) - 1])])

        deps = _loop_deps(turn_limits("teach", Rung.H5, False))
        result = loop_tutor_agent.run_sync("hi", deps=deps, model=FunctionModel(fn))
        retries = [
            p for m in seen[-1] for p in getattr(m, "parts", []) if isinstance(p, RetryPromptPart)
        ]
        return result.output, len(seen), retries

    out, requests, retries = run(eaten)
    assert out["body"] == r"It is $\frac{1}{2}$, and $x \neq \beta$."
    assert requests == 1 and not retries
    out, requests, retries = run(invalid, doubled)
    assert out["body"] == r"Its area is $\pi r^2$."
    assert requests == 2 <= 1 + LOOP_OUTPUT_RETRIES and len(retries) == 1
    assert "json_invalid" in str(retries[0].content) and "invalid escape" in str(retries[0].content)


# ── Task 9 prompt/structure fixes (served-gate iterations) ──────────────────


def test_output_template_asks_for_the_object_not_the_schema():
    """flash-lite answered PromptedOutput's default template with the SCHEMA's
    shape ({"properties": {...}}) or the rendered text ("Key idea: ..."). The
    loop's template names the three keys and shows the object's shape; the
    prompt hash covers it, so a template change stales every recording."""
    import hashlib

    import agents.loop_tutor as lt

    tpl = lt.LOOP_OUTPUT_TEMPLATE
    assert lt.loop_tutor_agent.output_type.template == tpl
    assert "{schema}" in tpl
    assert '"key_idea"' in tpl and '"body"' in tpl and '"question"' in tpl
    assert "properties" in tpl  # names the wrapper it must not write
    want = hashlib.sha256(
        (lt._LOOP_SYSTEM_PROMPT + "\x00" + tpl + "\x00" + lt._TOOL_DEFS_JSON).encode("utf-8")
    ).hexdigest()[:12]
    assert lt._PROMPT_HASH == want
    # the tool definitions are part of what the model is told (#866 D4)
    assert '"search_course_materials"' in lt._TOOL_DEFS_JSON
    assert '"read_graph_neighborhood"' in lt._TOOL_DEFS_JSON


@pytest.mark.parametrize("ceiling", [0, 1, 2, 3, 4, 5])
def test_phase_prefix_names_what_the_ceiling_means_for_each_field(ceiling):
    from agents.loop_tutor import CEILING_GUIDE, TEACH_CEILING_GUIDE, phase_prefix
    from learning.ladder import Rung

    text = phase_prefix(phase="hint", band="develop", ceiling=Rung(ceiling), item_prompt="Q?")
    assert CEILING_GUIDE[ceiling] in text
    assert "key_idea" in CEILING_GUIDE[ceiling] and "question" in CEILING_GUIDE[ceiling]
    # teach has no item: below H4 it gets the item-free guide (review round 3)
    teach = phase_prefix(phase="teach", band="develop", ceiling=Rung(ceiling))
    guide = TEACH_CEILING_GUIDE.get(ceiling, CEILING_GUIDE[ceiling])
    assert guide in teach and "question" in guide
    if ceiling in TEACH_CEILING_GUIDE:
        assert CEILING_GUIDE[ceiling] not in teach and "item" not in guide.replace(
            "check items", ""
        )


def test_w1_pedagogy_judges_score_served_rubrics():
    """Deterministic W1 judges: authority-only warrants fail; definition-first
    / motivated step / compression beat pass or fail on rubric strings."""
    mod = _loop_eval_module()
    teach = ("teach", "novice", 5, "m")
    safe = {"kinds": ("safe_anchor",)}
    motivated = {"kinds": ("motivated_step",)}
    generative = {"kinds": ("generative_core",)}

    locked = (
        "Key idea: A base case is when the function stops calling itself.\n\n"
        "By definition it returns directly.\n\n"
        "What input makes that happen?"
    )
    lecture_only = (
        "Key idea: Do what the slides show.\n\n"
        "First, follow these steps because the lecture says so.\n\n"
        "What is step two?"
    )
    procedure_first = (
        "Key idea: Start coding.\n\n"
        "First, plug in n equals 0, then write the recursive call.\n\n"
        "What comes next?"
    )
    assert _score(mod, mod.NoAuthorityOnlyWarrant(), teach, _reply(mod, locked), **safe) == 1.0
    assert (
        _score(mod, mod.NoAuthorityOnlyWarrant(), teach, _reply(mod, lecture_only), **safe) == 0.0
    )
    assert (
        _score(mod, mod.SafeAnchorDefinitionFirst(), teach, _reply(mod, locked), **safe) == 1.0
    )
    assert (
        _score(
            mod, mod.SafeAnchorDefinitionFirst(), teach, _reply(mod, procedure_first), **safe
        )
        == 0.0
    )
    # vacuous on non-safe_anchor cases
    assert (
        _score(mod, mod.NoAuthorityOnlyWarrant(), teach, _reply(mod, lecture_only)) == 1.0
    )

    good_step = (
        "Key idea: Smaller input.\n\n"
        "Without a smaller call the chain never reaches the base, so that forces "
        "the next move.\n\n"
        "What do you write for the recursive call next?"
    )
    bare_recall = (
        "Key idea: Recursion.\n\n"
        "It calls itself.\n\n"
        "What is the name of the base case?"
    )
    assert (
        _score(mod, mod.MotivatedDerivation(), teach, _reply(mod, good_step), **motivated)
        == 1.0
    )
    assert (
        _score(mod, mod.MotivatedDerivation(), teach, _reply(mod, bare_recall), **motivated)
        == 0.0
    )

    regen = (
        "Key idea: Rebuild it.\n\n"
        "Hold the definition in mind.\n\n"
        "In your own words, explain the core idea from the definition?"
    )
    surface = (
        "Key idea: Pick one.\n\n"
        "Look at the options.\n\n"
        "Which of the following matches the surface form?"
    )
    assert (
        _score(mod, mod.CompressionBeat(), teach, _reply(mod, regen), **generative) == 1.0
    )
    assert (
        _score(mod, mod.CompressionBeat(), teach, _reply(mod, surface), **generative) == 0.0
    )
