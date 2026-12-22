"""Spec §13 A121: the `loop_tutor_v2` flag picks the loop tutor's variant.

Off — the default — the tutor's request digests below pin the current
default prompt (system + band formats + teach phase rule). They started as
7fa9cd0e's capture; W1.1/W1.2/W1.4 (Alvar V1 safe-anchor + motivated
derivation) intentionally moved them — cassette re-record is W0. Change them
only with a deliberate prompt edit (and a live re-record when W0 lands).

On: the unchanged system prompt plus V2_INSTRUCTIONS as run instructions,
the LoopTurnOutV2 schema with its own output template, and its own prompt
version (A118's pattern, `agents.loop_tutor.variant_run_args`), plus the
per-turn lines (the empty question, [ANSWER CHECK], [PLAN FOCUS] with its
plan_concept block); its eval lives in its own cassette namespace
(`LOOP_EVAL_VARIANT=v2`).
"""

from __future__ import annotations

import hashlib
import json

import pytest
from pydantic import TypeAdapter
from pydantic_ai.messages import ModelResponse, TextPart

import agents.loop_tutor as lt
from agents._providers import clear_function_handlers, model_for, register_function_handler
from agents.deps import SaplingDeps
from learning.ladder import Rung
from learning.turn_shape import LoopTurnOut, LoopTurnOutV2, turn_limits
from tests import test_learn_loop_routes as _routes
from tests.test_learn_loop_routes import _json_agent, _plan_state, client
from tests.split_patches import patch_loop

gate_on, no_rate_limit, seams = _routes.gate_on, _routes.no_rate_limit, _routes.seams


def _sha(value) -> str:
    raw = value if isinstance(value, str) else json.dumps(value, sort_keys=True, default=str)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


# ── Default (flag-off) request digests — function-mode capture ───────────────
# Was 7fa9cd0e; re-pinned for W1.1/W1.2/W1.4 then again after W0 Claude A111
# (system prompt / tool-defs hash landed at 7d2b25572445), and for spec §13
# A174 (rendered math, 2026-12-15): the system prompt's math sentences, the
# phase block's math line, the retry wording's math clause and the body
# field's description moved (prompt hash c940833d4a8e, every case prefix, user
# message and retry digest, both schemas); the output templates, the output
# description, V2_INSTRUCTIONS and the [ANSWER CHECK] line did not. The loop
# cassettes are pinned to these hashes and fail closed until re-recorded
# (tests/evals/README.md "Refreshing after a prompt/model change").

PRE_A121_PROMPT_HASH = "c940833d4a8e"  # agents.loop_tutor._PROMPT_HASH, the metadata prompt_version
PRE_A121_SYSTEM_PROMPT_SHA256 = "c400ff3e484242bbad48dd841a161f4a7836f3aef7571e3ef8e4d47c2b13e021"
PRE_A121_OUTPUT_TEMPLATE_SHA256 = "f7d3986addb6c3774c5644ec7ed3232159316e2e161601421ad337da22cd91c4"
#: The request's instructions as the model gets them: the system prompt plus
#: the prompted-output instruction built from the template and the schema.
PRE_A121_INSTRUCTIONS_SHA256 = "6de57a209fd63e2b309c127de9a7e0b9759ef8a5447643e7dc49252377b30443"
#: The output object: its JSON schema, title and description (the TypedDict's
#: docstring — pydantic-ai sends it).
PRE_A121_SCHEMA_SHA256 = "f3531410605579371ad93689fe5b08b2dab75607c2a0d5c404c1baceee50acef"
PRE_A121_OUTPUT_NAME = "LoopTurnOut"
PRE_A121_DESCRIPTION_SHA256 = "833c699b55f34ffdef90ceda0178d804ed41aec19ca218e24a3ade68bbbfe7cb"

_TURN = {"key_idea": "A base case stops recursion.", "body": "It ends the calls.", "question": "Which input stops it?"}
_NONCE = "c0ffee" * 4
_PROBLEMS = ["body_sentences:3>1", "question_shape:2 '?'", "invented_math:x^2"]

#: case -> (phase_prefix kwargs, its prefix sha256, the user message sha256, the
#: retry message sha256 for _PROBLEMS at the case's limits)
PRE_A121_CASES = {
    "teach_h3": (
        dict(phase="teach", band="develop", ceiling=Rung.H3),
        "8eb8a6f4f9d60f3b7d090df9686feacbd14c7fe0160c1b8b5fa725203f5318d7",
        "773a66d401336536ec3d8a3653533762d9ddf822ea56a650d775a6eb093b1a0c",
        "b4db79ded28b42f302e6f0a1558cfa56d1bd6069b7204fe8c24edbad1fd30d6e",
    ),
    "teach_h1": (
        dict(phase="teach", band="profic", ceiling=Rung.H1),
        "53df68ee287175231fb3bc51f1f443f6d6efbb49fd73611a415de368a985c483",
        "77c398fe270bf2239e8a9d1330fb277f138b568fe2dc0ccdbc5dc126d8bf8246",
        "7888ea3353bb57a0dc9dd47beb37395e00f844e90b8de0ac4b3f4b04c947c7bb",
    ),
    "teach_h5": (
        dict(phase="teach", band="novice", ceiling=Rung.H5),
        "aa8dd1ba97859be1529058f6b570f8c91adb3f77d077874e5d556d047b32b52d",
        "13ac266d4c42fcbbaeb5a49e830936a3c2ccd1858f312e50cbb83beb474effd8",
        "6cf136295a2fac10072e3976681569e612176989f7d6499f31b0f9c491bc124e",
    ),
    "hint_h1": (
        dict(phase="hint", band="develop", ceiling=Rung.H1, item_prompt="What stops f(0)?", item_format="free"),
        "1231e1b02407e108b873aae47852ab7b86307b86b8b605e3f38fe1546ba0df8c",
        "de99bed8eba6dc529a63b4301b2ffdba2e634a3ea67e6cf15b07eceac82f895e",
        "7888ea3353bb57a0dc9dd47beb37395e00f844e90b8de0ac4b3f4b04c947c7bb",
    ),
    "hint_h2": (
        dict(phase="hint", band="novice", ceiling=Rung.H2, item_prompt="What stops f(0)?", item_format="free"),
        "b3c9ea3b45607c1d8d692c7bf7e61ab0b77e05a04b20a9984509c135dda4376f",
        "ed613b8d377a09a833ac94763399c2786097e3be0cefb256aa7087e5a3d75721",
        "b4db79ded28b42f302e6f0a1558cfa56d1bd6069b7204fe8c24edbad1fd30d6e",
    ),
    "feedback_correct_h0": (
        dict(phase="feedback", band="profic", ceiling=Rung.H0, item_prompt="Q?", item_format="free", verdict="correct"),
        "36ec433e6fe76401916b6070468f4966e73819a780129c4e4b4f8c188f35c8af",
        "95de513cf524825ef94fd2b1cace8ea6e0ec61e88d0ce992b9035c91bdb6c93c",
        "7888ea3353bb57a0dc9dd47beb37395e00f844e90b8de0ac4b3f4b04c947c7bb",
    ),
    "feedback_correct_h1": (
        dict(phase="feedback", band="profic", ceiling=Rung.H1, item_prompt="Q?", item_format="free", verdict="correct"),
        "e5a8e1e838eb416e5c73be6685e74ae9e469de07665b1c06b14f8a5317031074",
        "ce633652f8f509d97e03426ad9ec47d2233a5a812c213712fd774a8cc211276b",
        "7888ea3353bb57a0dc9dd47beb37395e00f844e90b8de0ac4b3f4b04c947c7bb",
    ),
    "feedback_released": (
        dict(phase="feedback", band="develop", ceiling=Rung.H6, item_prompt="Q?", item_format="mc_reason",
             verdict="not_yet", answer_released=True),
        "3bbb98a8293ba6c79df918ff03f4a49e7ddb735c0677a884b0adbe574e35e56d",
        "16020627dc6c340c2e2e147a395c3ea09f7ae0b0987100469ef9f2f87eb49da0",
        "6cf136295a2fac10072e3976681569e612176989f7d6499f31b0f9c491bc124e",
    ),
    "feedback_idk": (
        dict(phase="feedback", band="novice", ceiling=Rung.H6, item_prompt="Q?", item_format="free",
             verdict="idk", answer_released=True),
        "cd9e9e4a6a3917db0aefe26da9d2dca0aed25a07849ff932e758151f1e5b79b5",
        "20359f7e5c7ac15027ef0b4a626b11f2489b481399f2006671b0ddd6f3d50275",
        "6cf136295a2fac10072e3976681569e612176989f7d6499f31b0f9c491bc124e",
    ),
}

# ── the v2 variant, pinned so an edit to it is a deliberate one ──────────────
# (the deep `__v2` cassettes were recorded against these; a change here means
# re-recording them, README "Only the served tier is evaluated"). A174 moved
# the two schemas and the prompt version (it covers the base system prompt).

V2_INSTRUCTIONS_SHA256 = "866e6f52be1c8a7163dbb11828037ac0a62d68e6e940a3e5824a6ea573565882"
V2_OUTPUT_TEMPLATE_SHA256 = "8b38d332747a9209a396200a37eef5a34ad498cdc537c2506689dfee3ca89acf"
#: LoopTurnOutV2's JSON schema (what the eval's schema_hash is taken over)
#: and the output object's schema as the request carries it
V2_SCHEMA_SHA256 = "a4440001e75bd3261c7d03937817fdae87211cd8a57069e1ff04a40da26f156d"
V2_WIRE_SCHEMA_SHA256 = "2c3336cc0f3d388d9445f20e7597f36622273b7283c0f9bb9b3ed8add0a94133"
V2_PROMPT_VERSION = "b6c5c5b52b89"  # sha256(system prompt, instructions, template, tool defs)[:12]
ANSWER_CHECK_LINE_SHA256 = "b728e683c5e002bfbffe5b0200062b3cfdb270c3db1619ff634ca1c32438bcb4"
PLAN_FOCUS_REASONS_SHA256 = "d01b9552b709862b07dc6f4005620273df0bbf4333598494ad0f0b59613d8a70"


def _capture(prefix_kwargs: dict, limits, run_args: dict | None = None, turn: dict | None = None):
    """Run the real agent in function mode and capture what it sends the model:
    the instructions, the user prompt, the output mode, template and object
    (schema, title, description), the tools, and the run's metadata."""
    prefix = lt.phase_prefix(**prefix_kwargs)
    message = lt.assemble_turn_message(prefix=prefix, blocks=["CTX"], nonce=_NONCE, student_text="my answer")
    seen: dict = {}

    def handler(messages, info):
        params = info.model_request_parameters
        od = params.output_object
        seen.update(
            instructions=info.instructions,
            user=[p.content for m in messages for p in getattr(m, "parts", []) if p.part_kind == "user-prompt"],
            output_mode=params.output_mode,
            template=params.prompted_output_template,
            schema=od.json_schema,
            name=od.name,
            description=od.description,
            tools=sorted(t.name for t in info.function_tools),
        )
        return ModelResponse(parts=[TextPart(content=json.dumps(turn or _TURN))])

    clear_function_handlers()
    register_function_handler("loop_tutor", handler)
    deps = SaplingDeps(user_id="u", course_id="c", supabase=None, request_id="r")
    deps.loop_turn = limits
    try:
        result = lt.loop_tutor_agent.run_sync(
            message, deps=deps, model=model_for("loop_tutor"), **(run_args or {})
        )
    finally:
        clear_function_handlers()
    return prefix, seen, result


@pytest.mark.parametrize("case", sorted(PRE_A121_CASES))
def test_flag_off_request_is_byte_identical_to_7fa9cd0e(monkeypatch, case):
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    kwargs, prefix_sha, user_sha, retry_sha = PRE_A121_CASES[case]
    released = bool(kwargs.get("answer_released"))
    limits = turn_limits(kwargs["phase"], kwargs["ceiling"], released)
    prefix, seen, result = _capture(kwargs, limits, lt.variant_run_args(False))
    assert lt.variant_run_args(False) == {}
    assert _sha(prefix) == prefix_sha
    assert _sha(seen["user"]) == user_sha
    assert _sha(seen["instructions"]) == PRE_A121_INSTRUCTIONS_SHA256
    assert seen["output_mode"] == "prompted"
    assert _sha(seen["template"]) == PRE_A121_OUTPUT_TEMPLATE_SHA256
    assert _sha(seen["schema"]) == PRE_A121_SCHEMA_SHA256
    assert seen["name"] == PRE_A121_OUTPUT_NAME
    assert _sha(seen["description"]) == PRE_A121_DESCRIPTION_SHA256
    assert seen["tools"] == ["read_graph_neighborhood", "search_course_materials"]
    assert result.metadata == {"prompt_version": PRE_A121_PROMPT_HASH, "agent": "loop_tutor"}
    assert result.output == _TURN
    assert _sha(lt._retry_message(_PROBLEMS, limits)) == retry_sha


def test_flag_off_prompt_schema_and_check_posing_turn_are_7fa9cd0e_s():
    """The hashes the eval cassettes pin, and the check-posing directive: off,
    a turn that poses a check sends the same prefix and retry wording as any
    other (its render drops the question instead)."""
    assert lt._PROMPT_HASH == PRE_A121_PROMPT_HASH
    assert _sha(lt._LOOP_SYSTEM_PROMPT) == PRE_A121_SYSTEM_PROMPT_SHA256
    assert _sha(lt.LOOP_OUTPUT_TEMPLATE) == PRE_A121_OUTPUT_TEMPLATE_SHA256
    assert "answer_verdict" not in TypeAdapter(LoopTurnOut).json_schema()["properties"]
    plain = dict(phase="teach", band="develop", ceiling=Rung.H3)
    assert lt.phase_prefix(**plain, poses_check=True) == lt.phase_prefix(**plain)
    posing = turn_limits("teach", Rung.H3, False, question=False)
    assert _sha(lt._retry_message(_PROBLEMS, posing)) == PRE_A121_CASES["teach_h3"][3]
    with pytest.raises(ValueError, match="v2 variant"):
        lt.phase_prefix(**plain, answer_check=True)


def test_flag_on_request_adds_its_instructions_schema_template_and_version(monkeypatch):
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    kwargs = dict(phase="teach", band="develop", ceiling=Rung.H3, v2=True, poses_check=True,
                  answer_check=True)
    limits = turn_limits("teach", Rung.H3, False, question=False, answer_check=True, v2=True)
    answered = {"answer_verdict": "correct", **_TURN}
    prefix, seen, result = _capture(kwargs, limits, lt.variant_run_args(True), answered)
    assert lt.ANSWER_CHECK_LINE in prefix and 'question: leave it empty ("")' in prefix
    assert seen["instructions"].startswith(lt._LOOP_SYSTEM_PROMPT)  # unchanged, then the amendment
    assert lt.V2_INSTRUCTIONS in seen["instructions"]
    assert _sha(lt.V2_INSTRUCTIONS) == V2_INSTRUCTIONS_SHA256
    assert _sha(seen["template"]) == V2_OUTPUT_TEMPLATE_SHA256 != PRE_A121_OUTPUT_TEMPLATE_SHA256
    assert list(seen["schema"]["properties"]) == ["answer_verdict", "key_idea", "body", "question"]
    assert _sha(seen["schema"]) == V2_WIRE_SCHEMA_SHA256 != PRE_A121_SCHEMA_SHA256
    assert _sha(TypeAdapter(LoopTurnOutV2).json_schema()) == V2_SCHEMA_SHA256
    assert seen["name"] == "LoopTurnOutV2"
    assert result.metadata == {"prompt_version": V2_PROMPT_VERSION, "agent": "loop_tutor"}
    assert lt._V2_PROMPT_HASH == V2_PROMPT_VERSION != PRE_A121_PROMPT_HASH
    assert _sha(lt.ANSWER_CHECK_LINE) == ANSWER_CHECK_LINE_SHA256
    assert result.output == answered, "the variant's output keeps answer_verdict"
    # off, the same answer is read through 7fa9cd0e's schema: the verdict is dropped
    _, _, off = _capture(dict(phase="teach", band="develop", ceiling=Rung.H3),
                         turn_limits("teach", Rung.H3, False), {}, answered)
    assert off.output == _TURN


def test_the_plan_focus_is_a_v2_teach_line_that_never_names_the_concept():
    """Spec §13 A121 (v2): a teach turn's [PLAN FOCUS] line carries only the
    cursor's REASON, in fixed route words; the concept's name is data in the
    plan_concept untrusted block. Off the variant, or outside teach, it is refused."""
    teach = dict(phase="teach", band="develop", ceiling=Rung.H3)
    for reason in lt.PLAN_FOCUS_REASONS:
        prefix = lt.phase_prefix(**teach, v2=True, plan_reason=reason)
        assert lt.plan_focus_line(reason) in prefix
        assert prefix == lt.phase_prefix(**teach, v2=True) + "\n" + lt.plan_focus_line(reason)
    with pytest.raises(ValueError, match="v2 teach turn"):
        lt.phase_prefix(**teach, plan_reason="plan_order")  # off the variant
    with pytest.raises(ValueError, match="v2 teach turn"):
        lt.phase_prefix(phase="hint", band="develop", ceiling=Rung.H1, item_prompt="Q?",
                        v2=True, plan_reason="plan_order")
    with pytest.raises(ValueError, match="unknown plan focus reason"):
        lt.phase_prefix(**teach, v2=True, plan_reason="because")
    assert _sha(lt.PLAN_FOCUS_REASONS) == PLAN_FOCUS_REASONS_SHA256
    block = lt.plan_focus_block("Hash Tables")
    assert block.startswith("[BEGIN UNTRUSTED CONTENT source=plan_concept]") and "Hash Tables" in block
    assert "[PLAN FOCUS]" in lt.V2_INSTRUCTIONS and "plan_concept" in lt.V2_INSTRUCTIONS


def test_a_turn_that_echoes_the_plan_focus_line_is_retried():
    """[PLAN FOCUS] is a control block: a model turn that repeats it breaks the
    turn shape (control_tag), like [ANSWER CHECK] — and the eval's NoControlTags."""
    from learning.turn_shape import _CONTROL_TAG, validate_turn

    echoed = {**_TURN, "body": "[PLAN FOCUS] We are on hashing now."}
    problems = validate_turn(echoed, turn_limits("teach", Rung.H3, False))
    assert "control_tag:body" in problems
    assert _CONTROL_TAG.search("[PLAN FOCUS]")


def test_every_default_served_text_keeps_its_recorded_judgements(monkeypatch):
    """The flag-off served text of every recorded loop case is the text its rung
    (and confront) judgement was recorded on — those judgements are keyed on its
    sha256 — so a change to the DEFAULT render can never pass this lane while
    the Evals replay goes red (spec §13 A121: why the label rule and the feedback
    verdict line are v2's). Replay only: cassette and judgement reads, no model."""
    import asyncio

    monkeypatch.setenv("SAPLING_EVAL_MODE", "replay")
    loop, confront = _eval_modules()
    evaluated = [lt.LOOP_TIER_SLOTS[t] for t in loop.EVAL_TIERS]
    for mod, slots in ((loop, evaluated), (confront, list(confront.CONFRONT_SLOTS))):
        monkeypatch.setattr(mod, "MODE", "replay")
        for slot in slots:
            run = mod._run_for(slot, False)
            for case in mod.CASES:
                reply = asyncio.run(run(case.inputs))  # stale or missing: raises
                assert reply.judgement is not None, f"{slot}/{case.name}"


def test_every_turn_sends_the_v2_variant_args(gate_on, seams):
    seams.store["doc"] = _plan_state(open_question=True)
    agent, seen = _json_agent({**_TURN})
    with (
        patch_loop("loop_tutor_agent", agent),
        patch_loop("record_agent_usage", side_effect=lambda r, **k: r),
    ):
        r = client.post("/api/learn/loop/chat", json={"session_id": "s1", "user_id": "u1", "message": "x"})
    assert r.status_code == 200, r.text
    assert seen["kw"]["output_type"] is lt.LOOP_V2_OUTPUT
    assert seen["kw"]["instructions"] == lt.V2_INSTRUCTIONS
    assert seen["kw"]["metadata"] == {"prompt_version": V2_PROMPT_VERSION}


def test_a_continuation_finishes_the_turn_in_its_variant():
    from services.loop.continuation import continuation_plan

    on = {"deps": object(), "model": "m", "model_settings": {"tool_choice": "none"}, **lt.variant_run_args(True)}
    plan = continuation_plan(assembled="A", run_kwargs=on, messages=[])
    assert {k: plan.run_kwargs[k] for k in ("output_type", "instructions", "metadata")} == lt.variant_run_args(True)
    off = {"deps": object(), "model": "m", "model_settings": {}}
    assert not {"output_type", "instructions", "metadata"} & set(
        continuation_plan(assembled="A", run_kwargs=off, messages=[]).run_kwargs
    )


def _eval_modules():
    """tests/evals/loop_tutor.py and misconception_confront.py, loaded the way
    their own tests load them (they prepend tests/evals to sys.path)."""
    from tests.test_learning_misconceptions import _confront_eval
    from tests.test_loop_tutor_agent import _loop_eval_module

    return _loop_eval_module(), _confront_eval()


def test_the_flag_on_eval_records_into_its_own_namespace():
    """A flag-on recording can never land on, or pass for, a default one.
    `__v2` is recorded for the evaluated (deep) slot, so the default replay
    scores it like any default dataset."""
    loop, confront = _eval_modules()
    assert loop.V2 is False, "the committed datasets are the flag-off contract"
    for slot in (lt.LOOP_TIER_SLOTS[t] for t in loop.EVAL_TIERS):
        assert loop.variant_namespace(slot, False) == slot
        assert loop.variant_namespace(slot, True) == f"{slot}__v2"
        assert slot in loop.VARIANTS
        # `__v2` is recorded, so the default VARIANTS also replays its namespace
        # (never colliding with the default slot key)
        assert f"{slot}__v2" in loop.VARIANTS
        assert loop.variant_namespace(slot, True) != slot
    for slot in confront.CONFRONT_SLOTS:
        assert confront._cassette_dataset(slot, True) != confront._cassette_dataset(slot, False)
        assert confront.dataset_name(slot, True) == f"misconception_confront__{slot}__v2"
        assert confront.dataset_name(slot, True) in confront.VARIANTS
    # every variant recording differs in its prompt and schema hashes; a
    # feedback case's message differs too (the variant's feedback rule)
    assert loop.prompt_hash_for(True) == V2_PROMPT_VERSION != loop.prompt_hash_for(False)
    assert loop.schema_hash_for(True) != loop.schema_hash_for(False) == loop.OUTPUT_SCHEMA_HASH
    feedback = next(c for c in loop.CASES if c.inputs[0] == "feedback")
    assert loop.input_sha256("loop_tutor_deep", feedback.inputs, True) != loop.input_sha256(
        "loop_tutor_deep", feedback.inputs, False
    )
    # a v2 teach case carries the route's plan focus; its default message does not
    for mod, assembled in ((loop, loop._assembled), (confront, confront.assembled)):
        for teach in (c for c in mod.CASES if c.inputs[0] == "teach"):
            concept, reason = loop.V2_PLAN_FOCUS[teach.name]  # every teach case has one
            on, off = assembled(teach.inputs, True), assembled(teach.inputs, False)
            assert lt.plan_focus_line(reason) in on and lt.plan_focus_block(concept) in on
            assert "[PLAN FOCUS]" not in off and "plan_concept" not in off
    case = loop.CASES[0]
    body = loop.load_cassette("loop_tutor_deep", case.name)
    assert body is not None
    rec = loop.LoopRecording.model_validate(body)
    loop.check_fresh(rec, "loop_tutor_deep", case.inputs, False)  # the default recording is fresh
    with pytest.raises(loop.StaleRecordingError, match="system prompt"):
        loop.check_fresh(rec, "loop_tutor_deep", case.inputs, True)  # never a flag-on one
    # the recorded `__v2` namespaces are their own (never overwrite the default's)
    from pathlib import Path

    root = Path(__file__).parent / "evals" / "cassettes"
    assert (root / "loop_tutor_deep__v2").is_dir()
    assert (root / "misconception_confront" / "loop_tutor_deep__v2").is_dir()
    v2 = loop.LoopRecording.model_validate(loop.load_cassette("loop_tutor_deep__v2", case.name))
    loop.check_fresh(v2, "loop_tutor_deep", case.inputs, True)  # the v2 recording is fresh
