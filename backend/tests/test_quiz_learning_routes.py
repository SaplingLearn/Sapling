"""The quiz in the learning system (learning-loop spec §13
A143-A147): the plan endpoint, planned questions, the item gates, the
misconception record and resolve, and the results block — through the real
route on the function-mode handlers (tests/quiz_flow_harness.py's
flow harness), and the service's reads on fakes."""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

import pytest

from learning import params, quiz_plan
from services import quiz_learning as ql
from tests.quiz_flow_harness import _flow, client

NOW = datetime(2026, 11, 8, 12, 0, tzinfo=timezone.utc)
SURE = params.STUDENT_CONFIDENCE_LEVELS["sure"]


def _plan(count, requested, question_format, *, open_keys=(("rate_is_loss_value", 2),), p=0.5):
    keys = quiz_plan.misconception_keys(
        list(open_keys),
        [
            ("rate_is_iteration_count", "Confuses the learning rate with the number of iterations."),
            ("rate_is_loss_value", "Treats the learning rate as the loss being minimised."),
        ],
    )
    specs = quiz_plan.question_specs(count, requested=requested, p_known=p, keys=keys, question_format=question_format)
    return ql.GenerationPlan(specs=specs, keys=keys, p_known=p, source=quiz_plan.difficulty_source(requested))


@pytest.fixture
def service_reads():
    """The service's database reads, faked: the plan's state, the concept
    names, the journal before the submit and the skill meters."""
    with (
        patch.object(ql, "generation_plan", side_effect=lambda *a, **k: _plan(k["count"], k["requested"], k["question_format"])) as plan,
        patch.object(ql, "course_concept_names", return_value=["Recursion", "Loops"]),
        patch.object(ql, "exposure_before", return_value=ql.Exposure(frozenset(), False)) as exposure,
        patch.object(ql, "skill_snapshot", return_value=None),
        patch("learning.misconceptions.record", return_value={"id": "m1", "count": 1}) as record,
        patch("learning.misconceptions.resolve", return_value=[]) as resolve,
    ):
        yield {"plan": plan, "exposure": exposure, "record": record, "resolve": resolve}


def _stored(flow):
    (insert,) = [w for w in flow["written"] if w[0] == "insert" and w[1] == "quiz_attempts"]
    return insert[2]["questions_json"]["enc"]


# ── A143: the concept plan ──────────────────────────────────────────────────


def test_the_plan_returns_the_learner_models_order(monkeypatch):
    concepts = [{"node_id": "n1", "reason": "due"}]
    with patch.object(ql, "concept_plan", return_value=concepts) as plan:
        r = client.get("/api/quiz/plan", params={"user_id": "user_andres", "course_id": "c1"})
    assert r.status_code == 200 and r.json() == {"concepts": concepts}
    plan.assert_called_once_with("user_andres", "c1")


def test_an_unreadable_plan_is_503(monkeypatch):
    with patch.object(ql, "concept_plan", side_effect=RuntimeError("down")):
        r = client.get("/api/quiz/plan", params={"user_id": "user_andres"})
    assert r.status_code == 503


def test_concept_plan_assembles_states_misconceptions_and_edges():
    nodes = [ql._Node("a", "Alpha", "c1"), ql._Node("b", "Beta", "c1"), ql._Node("c", "Gamma", "c1")]
    states = {
        "a": MagicMock(p_known=0.96, p_at_evidence=0.96, opps=3, fsrs_s=2.0, fsrs_last_review_at=NOW - timedelta(days=10), fsrs_due_at=NOW - timedelta(days=1)),
        "b": MagicMock(p_known=0.40, p_at_evidence=0.40, opps=1, fsrs_s=None, fsrs_last_review_at=None, fsrs_due_at=None),
    }
    with (
        patch.object(ql, "_nodes", return_value=nodes),
        patch.object(ql, "read_states", return_value=states),
        patch.object(ql, "_open_misconceptions", return_value=[{"node_id": "c", "wrong_key": "k_a", "count": 1}]),
        patch.object(ql, "_prereq_edges", return_value=[("b", "c")]),
    ):
        plan = ql.concept_plan("u", "c1", now=NOW)
    assert [(c["node_id"], c["reason"], c["concept_name"]) for c in plan] == [
        ("a", "due", "Alpha"),
        ("c", "misconception", "Gamma"),
        ("b", "ready", "Beta"),
    ]
    # c has no state row: ranked from the prior, sent as Not started (no skill).
    assert plan[1]["p_known"] is None and plan[1]["band"] is None and plan[1]["measured"] is False
    assert plan[2]["p_known"] == 0.4 and plan[2]["band"] == "develop" and plan[2]["measured"] is True
    assert plan[0]["due_at"].startswith("2026-11-07")


def test_concept_plan_caps_each_course_on_its_own():
    """With no course named, the plan spans every course and the cap is per
    course: a course whose concepts rank after another's full list keeps them."""
    cap = params.QUIZ_PLAN_MAX_CONCEPTS
    nodes = [ql._Node(f"a{i:03d}", f"A{i}", "c1") for i in range(cap + 5)] + [
        ql._Node("b1", "B1", "c2"),
        ql._Node("b2", "B2", "c2"),
    ]
    # every c1 concept at 0.7 ranks before the c2 ones at 0.4 (the fringe is p-descending)
    states = {n.id: MagicMock(p_known=0.7 if n.course_id == "c1" else 0.4, p_at_evidence=0.7, opps=1, fsrs_s=None,
                              fsrs_last_review_at=None, fsrs_due_at=None) for n in nodes}
    with (
        patch.object(ql, "_nodes", return_value=nodes) as read_nodes,
        patch.object(ql, "read_states", return_value=states),
        patch.object(ql, "_open_misconceptions", return_value=[]),
        patch.object(ql, "_prereq_edges", return_value=[]),
    ):
        plan = ql.concept_plan("u", None, now=NOW)
    read_nodes.assert_called_once_with("u", None)
    courses = [c["course_id"] for c in plan]
    assert courses.count("c1") == cap
    assert [c["node_id"] for c in plan if c["course_id"] == "c2"] == ["b1", "b2"]


# ── W7.6: prereq guidance (prefer_pose + banner) ────────────────────────────


def test_prereq_guidance_redirects_to_the_weak_parent():
    nodes = [ql._Node("p", "Foundations", "c1"), ql._Node("c", "Matrices", "c1")]
    states = {
        "p": MagicMock(p_known=0.25, p_at_evidence=0.25),
        "c": MagicMock(p_known=0.40, p_at_evidence=0.40),
    }
    with (
        patch.object(ql, "_nodes", return_value=nodes),
        patch.object(ql, "read_states", return_value=states),
        patch.object(ql, "_prereq_edges", return_value=[("p", "c")]),
    ):
        got = ql.prereq_guidance("u", "c", "c1")
    assert got is not None
    assert got.pose_node_id == "p"
    assert got.banner == {
        "prereq_id": "p",
        "prereq_name": "Foundations",
        "dependent_id": "c",
        "dependent_name": "Matrices",
        "course_id": "c1",
        "redirected": True,
    }


def test_prereq_guidance_is_inert_with_empty_edges():
    nodes = [ql._Node("alone", "Alone", "c1")]
    with (
        patch.object(ql, "_nodes", return_value=nodes),
        patch.object(ql, "read_states", return_value={"alone": MagicMock(p_known=0.2, p_at_evidence=0.2)}),
        patch.object(ql, "_prereq_edges", return_value=[]),
    ):
        got = ql.prereq_guidance("u", "alone", "c1")
    assert got == ql.PrereqGuidance(pose_node_id="alone", banner=None)


def test_prereq_guidance_degrades_on_a_failed_read():
    with patch.object(ql, "_nodes", side_effect=RuntimeError("down")):
        assert ql.prereq_guidance("u", "c", "c1") is None


# ── A144: planned questions ─────────────────────────────────────────────────


def test_planned_questions_carry_the_plan_and_its_tags_and_serve_none_of_it(monkeypatch, service_reads):
    flow = _flow(monkeypatch, question_format="multiple_choice")
    stored = _stored(flow)
    assert [q["planned"]["slot"] for q in stored] == [1, 2, 3]
    assert {q["planned"]["difficulty_source"] for q in stored} == {"learner_model"}
    # the plan's difficulty (p = 0.5: develop → medium) and the attempt's concept
    assert {q["difficulty"] for q in stored} == {"medium"} and {q["concept_tested"] for q in stored} == {"Recursion"}
    # the held key is targeted first, then the bank's
    assert [q["planned"]["target"] for q in stored] == ["rate_is_loss_value", "rate_is_iteration_count", None]
    # tags only on distractors, only the plan's keys
    first = stored[0]["options"]
    assert [o.get("misconception") for o in first] == ["rate_is_iteration_count", None, "rate_is_loss_value", None]
    assert stored[0]["provenance"]["prompt_version"] != flow["generate"]["questions"][0].get("prompt_version")
    for question in flow["generate"]["questions"]:
        assert "planned" not in question and "gate" not in question
        assert all(set(o) == {"label", "text"} for o in question["options"])
    # the gates ran too (always on): every planned question verified, every answer evidence
    assert all(q["gate"]["status"] == "verified" for q in stored)
    assert len(flow["evidence"][0]["update"]["evidence"]) == 3


def test_the_planned_request_tells_the_model_what_to_write_and_nothing_else(monkeypatch):
    from agents._providers import clear_function_handlers, model_for, register_function_handler
    from agents.quiz_planned import build_message, quiz_planned_agent

    plan = _plan(3, "adaptive", "multiple_choice")
    message = build_message(
        concept_name="Recursion",
        question_format="multiple_choice",
        specs=plan.specs,
        keys=plan.keys,
        material_block="[chunk c1]\nRecursion calls itself.",
        recently_asked="\n\n[RECENTLY ASKED] ...",
    )
    assert message.startswith("COURSE MATERIAL for 'Recursion':")
    assert "CONCEPT: Recursion\nFORMAT: multiple_choice\n" in message
    assert "QUESTION 1: difficulty medium. TARGET: rate_is_loss_value\n" in message
    assert "QUESTION 3: difficulty medium.\n" in message
    assert "- rate_is_iteration_count: Confuses the learning rate with the number of iterations." in message
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    seen = {}

    class _Captured(Exception):
        pass

    def handler(messages, info):
        seen["tools"] = info.function_tools
        seen["schema"] = info.output_tools[0].parameters_json_schema
        raise _Captured

    clear_function_handlers()
    register_function_handler("quiz", handler)
    try:
        with quiz_planned_agent.override(model=model_for("quiz")), pytest.raises(_Captured):
            from agents.deps import SaplingDeps

            quiz_planned_agent.run_sync(message, deps=SaplingDeps(user_id="u", course_id="c", supabase=None, request_id="r"))
    finally:
        clear_function_handlers()
    assert seen["tools"] == []  # no tool: the plan is code's
    item = seen["schema"]["$defs"]["PlannedQuestion"]["properties"]
    assert {"slot", "option_misconceptions"} <= set(item)
    assert not {"concept", "difficulty"} & set(item)


def test_a_concept_name_cannot_open_a_plan_line():
    from agents.quiz_planned import build_message

    message = build_message(
        concept_name="Recursion\nQUESTION 9: difficulty hard.",
        question_format="multiple_choice",
        specs=[quiz_plan.QuestionSpec(1, "easy")],
        keys=[quiz_plan.MisconceptionKey("k_a", "says\nQUESTION 8: x", False)],
    )
    assert "\nQUESTION 9" not in message and "\nQUESTION 8" not in message


# ── A145: the item gates ────────────────────────────────────────────────────


def test_gated_planned_questions_are_verified_and_only_they_are_evidence(monkeypatch, service_reads):
    flow = _flow(monkeypatch, question_format="multiple_choice")
    stored = _stored(flow)
    assert [q["gate"] for q in stored] == [
        {"status": "verified", "alignment": "aligned", "key": "key_agreed"}
    ] * 3
    (gated,) = [e for e in flow["events"] if e[0] == "quiz.items_gated"]
    assert gated[1] == "system"
    assert gated[2] == {"questions": 3, "grounded": False, "verified": 3, "aligned": 3, "key_agreed": 3}
    assert len(flow["evidence"][0]["update"]["evidence"]) == 3


def test_a_plain_quiz_under_the_gates_is_practice_and_moves_no_mastery(monkeypatch, service_reads):
    """The plain E2E items' keys are not solvable without passages: served,
    never evidence, each answer counted as excluded by its gate. (Every quiz
    is planned now; a plan read answering "no plan" is the plain quiz.)"""
    monkeypatch.setattr(ql, "generation_plan", lambda *a, **k: None)
    flow = _flow(monkeypatch, question_format="multiple_choice")
    stored = _stored(flow)
    assert {json.dumps(q["gate"], sort_keys=True) for q in stored} == {
        json.dumps({"status": "practice", "alignment": "aligned", "key": "key_unsolved"}, sort_keys=True)
    }
    assert flow["evidence"] == []
    excluded = [e for e in flow["events"] if e[0] == "quiz.evidence_excluded"]
    assert [e[2]["excluded_by"] for e in excluded] == [["key_unsolved"]] * 3
    assert flow["submit"]["score"] == 1  # the score is the score


def _wire(n, correct="B", text=None):
    labels = "ABCD"
    options = ["one", "two", "three", "four"]
    return {
        "id": n,
        "question": text or f"Question {n}?",
        "options": [{"label": labels[i], "text": t, "correct": labels[i] == correct} for i, t in enumerate(options)],
        "question_hash": f"h{n}",
    }


def _gate(questions, *, verify=None, solve=None, match=None, passages=(), independent=True):
    from agents.check_items_key_match import KeyMatches
    from agents.check_items_solve import Solution, Solutions
    from agents.check_items_verify import AlignmentChecks, ConceptCheck

    outs = {
        ql.VERIFY_FEATURE: verify
        if verify is not None
        else AlignmentChecks(criteria=[], concepts=[ConceptCheck(item=f"q{i}", asks="x", concept="Recursion") for i in range(1, len(questions) + 1)]),
        ql.SOLVE_FEATURE: solve
        if solve is not None
        else Solutions(solutions=[Solution(item=f"q{i}", basis="x", solvable=True, answer="B") for i in range(1, len(questions) + 1)]),
        ql.MATCH_FEATURE: match if match is not None else KeyMatches(matches=[]),
    }
    calls = []

    async def run(agent, prompt, **kw):
        calls.append((kw["feature"], kw["task"], prompt))
        return outs[kw["feature"]]

    with (
        patch("agents.check_items.run_drafting", side_effect=run),
        patch.object(ql, "checks_independent", return_value=independent),
        patch("services.events_service.log_event"),
    ):
        result = asyncio.run(
            ql.gate_questions(
                questions,
                user_id="u",
                course_id="c",
                concept_name="Recursion",
                concept_names=["Recursion", "Loops"],
                passages=list(passages),
                request_id="r",
            )
        )
    return result, calls


def test_a_misaligned_or_disputed_question_is_dropped_before_it_is_served():
    from agents.check_items_solve import Solution, Solutions
    from agents.check_items_verify import AlignmentChecks, ConceptCheck

    qs = [_wire(1), _wire(2), _wire(3), _wire(4)]
    verify = AlignmentChecks(
        criteria=[],
        concepts=[
            ConceptCheck(item="q1", asks="x", concept="Recursion"),
            ConceptCheck(item="q2", asks="x", concept="Loops"),  # another concept
            ConceptCheck(item="q3", asks="x", concept="Recursion"),
            ConceptCheck(item="q4", asks="x", concept="Recursion"),
        ],
    )
    solve = Solutions(
        solutions=[
            Solution(item="q1", basis="x", solvable=True, answer="B"),
            Solution(item="q2", basis="x", solvable=True, answer="B"),
            Solution(item="q3", basis="x", solvable=True, answer="C"),  # disputes the key
            Solution(item="q4", basis="x", solvable=False, answer=""),  # passages do not settle it
        ]
    )
    run, calls = _gate(qs, verify=verify, solve=solve, passages=[{"id": "c1", "text": "passage"}])
    assert [q["question_hash"] for q in run.kept] == ["h1"]
    assert run.kept[0]["gate"]["status"] == "verified"
    assert run.dropped == 3
    assert {(f, t) for f, t, _ in calls} == {(ql.VERIFY_FEATURE, "quiz_check"), (ql.SOLVE_FEATURE, "quiz_check")}
    # the solve reads the options under their served letters, never the key
    solve_prompt = next(p for f, _, p in calls if f == ql.SOLVE_FEATURE)
    assert "OPTION A: one\nOPTION B: two\nOPTION C: three\nOPTION D: four\n" in solve_prompt
    assert "CORRECT OPTION" not in solve_prompt  # the concept check's marked key never reaches it
    assert "> passage" in solve_prompt  # the passages the questions were written from


def test_an_ungrounded_unsolved_question_is_practice_not_dropped():
    from agents.check_items_solve import Solution, Solutions

    run, _ = _gate([_wire(1)], solve=Solutions(solutions=[Solution(item="q1", basis="x", solvable=False, answer="")]))
    assert run.dropped == 0 and run.kept[0]["gate"]["status"] == "practice"


def test_an_unavailable_check_leaves_its_questions_practice():
    from agents.check_items import CheckItemsUnavailable

    run, _ = _gate([_wire(1)], solve=CheckItemsUnavailable(reason="ModelHTTPError"))
    assert run.kept[0]["gate"] == {"status": "practice", "alignment": "aligned", "key": "key_unverified"}
    run, _ = _gate([_wire(1)], verify=CheckItemsUnavailable(reason="ModelHTTPError"))
    assert run.kept[0]["gate"]["alignment"] == "alignment_unverified" and run.kept[0]["gate"]["status"] == "practice"


def test_a_solve_on_the_writers_own_model_verifies_no_key():
    run, calls = _gate([_wire(1)], independent=False)
    assert run.kept[0]["gate"] == {"status": "practice", "alignment": "aligned", "key": "key_not_independent"}
    assert [f for f, _, _ in calls] == [ql.VERIFY_FEATURE]  # no solve is run


def test_independence_compares_the_two_slots_resolved_models(monkeypatch):
    import agents._providers as providers

    monkeypatch.setattr(providers, "model_mode", lambda: "real")
    assert ql.checks_independent()  # defaults: Sonnet checks, Haiku writer
    monkeypatch.setenv("SAPLING_MODEL_QUIZ_CHECK", "claude-haiku-5-5")
    assert not ql.checks_independent()
    monkeypatch.setenv("SAPLING_MODEL_QUIZ_CHECK", "gemini-2.5-flash-lite")
    assert ql.checks_independent()


def test_independence_is_against_the_model_that_wrote_this_request(monkeypatch):
    """The quiz's fast/smart preference can put the writer on the checks' own
    model: then no key is verified, whatever the slots say."""
    import agents._providers as providers
    from services.quiz import generation as quiz_route  # #118: the body's home (A149)

    monkeypatch.setattr(providers, "model_mode", lambda: "real")
    monkeypatch.setattr(providers, "_model_mode", lambda: "real")
    smart = quiz_route._writer_model_name("smart")
    assert smart == "claude-sonnet-5-5"
    assert not ql.checks_independent(smart)  # Sonnet wrote, Sonnet would solve
    assert ql.checks_independent(quiz_route._writer_model_name("fast"))
    assert quiz_route._writer_model_name(None) == providers.model_name_for("quiz")
    assert quiz_route._writer_model_name("unknown") == providers.model_name_for("quiz")
    # Outside real mode the override is never built, so the writer is the slot's.
    monkeypatch.setattr(providers, "_model_mode", lambda: "function")
    assert quiz_route._writer_model_name("smart") == providers.model_name_for("quiz")


def test_the_route_gate_hands_the_writer_model_to_the_checks():
    from services.quiz import generation as quiz_route  # #118: the body's home (A149)

    seen = {}

    async def gate_questions(questions, **kw):
        seen.update(kw)
        return ql.GateRun(kept=list(questions))

    material = quiz_route.CourseMaterial(block="", chunk_ids=(), has_catalog=False)
    with (
        patch.object(ql, "course_concept_names", return_value=["Recursion"]),
        patch.object(ql, "gate_questions", side_effect=gate_questions),
    ):
        gate = quiz_route._item_gate("u", "c", "Recursion", "r", "claude-sonnet-5-5")
        asyncio.run(gate([_wire(1)], material, 30.0))
    assert seen["writer_model"] == "claude-sonnet-5-5"


# #866 Z13: the checks run inside their generation run's QUIZ_GENERATION_TIMEOUT_SEC


def _written(*stems: str, drifted: int = 0):
    """A writer run's output: one multiple-choice question per stem, the last
    `drifted` of them keyed to no option (dropped before the gate)."""
    from agents.quiz import Quiz, QuizQuestion

    return Quiz(questions=[
        QuizQuestion(question=stem, type="multiple_choice", difficulty="easy",
                     options=["one", "two", "three", "four"],
                     correct_answer="NOPE" if i >= len(stems) - drifted else "two",
                     explanation="x", concept="Recursion")
        for i, stem in enumerate(stems)
    ])


def _hanging_gate_run(monkeypatch, *, bound: float, run_took: float | None = None, num_questions: int = 1,
                      runs=None):
    """`_quiz_via_agent` with the real `_item_gate`, a writer that answers at
    once (`runs`, one output per run; one question by default) and a check
    pass that never returns, under a `bound`-second QUIZ_GENERATION_TIMEOUT_SEC;
    `run_took` makes the run's clock say it took that long. Guarded: a
    generation still running 5 s in fails the test instead of hanging it.
    Returns (questions, gated events, checks started, writer runs)."""
    from contextlib import ExitStack
    from types import SimpleNamespace

    from services.quiz import generation as quiz_route
    from tests.split_patches import patch_quiz
    from tests.quiz_flow_harness import _context_patches

    outputs = list(runs or [_written(*(f"Question {n}?" for n in range(1, num_questions + 1)))])
    started, events, calls = [], [], []

    async def writer(*a, **k):
        calls.append(1)
        return SimpleNamespace(output=outputs[min(len(calls), len(outputs)) - 1])

    async def checks(questions, **kw):
        started.append(len(questions))
        await asyncio.sleep(3600)

    def log_event(name, **kw):
        events.append((name, kw.get("payload")))

    with ExitStack() as stack:
        _context_patches(stack, material=False, recent=False, exam_days=None)
        stack.enter_context(patch_quiz("QUIZ_GENERATION_TIMEOUT_SEC", bound))
        stack.enter_context(patch("services.quiz.generation.quiz_agent.run", new=writer))
        stack.enter_context(patch("services.quiz.generation.record_agent_usage", side_effect=lambda r, **k: r))
        stack.enter_context(patch("services.quiz.generation.served_model_name", return_value="m"))
        stack.enter_context(patch.object(ql, "course_concept_names", return_value=["Recursion"]))
        stack.enter_context(patch.object(ql, "gate_questions", side_effect=checks))
        stack.enter_context(patch("services.events_service.log_event", side_effect=log_event))
        if run_took is not None:
            stack.enter_context(patch.object(quiz_route, "_clock", side_effect=[0.0, run_took]))
        out = asyncio.run(asyncio.wait_for(
            quiz_route._quiz_via_agent(
                user_id="u", course_id="c", concept_node_id="n1", concept_name="Recursion",
                num_questions=num_questions, difficulty="easy", use_shared_context=False,
                request_id="r", has_graph=True,
                gate=quiz_route._item_gate("u", "c", "Recursion", "r", "claude-haiku-5-5"),
            ),
            timeout=5,
        ))
    gated = [payload for name, payload in events if name == "quiz.items_gated"]
    return out.questions, gated, started, len(calls)


def test_a_check_pass_that_outlasts_its_runs_bound_is_cut_there_and_served_as_practice(monkeypatch):
    """#866 Z13: the checks used to have no wall-clock bound of their own (three
    120 s attempts on quiz_check, then the key match); now a pass still running
    when its run's QUIZ_GENERATION_TIMEOUT_SEC is spent is cut, and its questions
    are served as practice, as an outage's are (A145 (f)), and counted."""
    questions, gated, started, _ = _hanging_gate_run(monkeypatch, bound=0.3)
    assert started == [1]  # the checks did start, inside the bound
    assert [q["gate"] for q in questions] == [
        {"status": "practice", "alignment": "alignment_unverified", "key": "key_unverified"}
    ]
    assert gated == [{"questions": 1, "grounded": False, "practice": 1, "alignment_unverified": 1,
                      "key_unverified": 1, "unavailable": True}]


def test_a_run_that_spent_its_bound_starts_no_checks(monkeypatch):
    """The checks get only what their run left of the bound: none left, none
    started (a call cut at once would still bill its input)."""
    questions, gated, started, _ = _hanging_gate_run(monkeypatch, bound=0.3, run_took=0.3)
    assert started == []
    assert questions[0]["gate"]["status"] == "practice"
    assert gated[0]["unavailable"] is True


def test_a_gated_generation_and_its_top_up_end_inside_the_clients_ceiling(monkeypatch):
    """#866 K44: the client stops waiting on /generate after GENERATE_TIMEOUT_MS
    (frontend lib/quiz/useQuizSession.ts), sized for at most two runs of
    QUIZ_GENERATION_TIMEOUT_SEC (the run and one top-up). The item checks of
    each run now fit inside those two bounds, so a gated generation whose top-up
    runs and whose checks hang still ends inside them, before the client gives up."""
    import time

    bound = 0.3
    began = time.monotonic()
    questions, _, started, runs = _hanging_gate_run(
        monkeypatch, bound=bound, num_questions=3,
        runs=[_written("A?", "B?", "C?", drifted=2), _written("D?", "E?")],
    )
    elapsed = time.monotonic() - began
    assert runs == 2 and started == [1, 2]  # the top-up ran, and both passes started
    assert elapsed < 2 * bound + 0.25
    assert [q["question"] for q in questions] == ["A?", "D?", "E?"]
    assert {q["gate"]["status"] for q in questions} == {"practice"}


def test_the_clients_generate_ceiling_covers_the_servers_two_bounded_runs():
    """#866 K44: the client's ceiling is a backstop for a request the server has
    lost, never a tighter budget than the server's own: it must exceed the two
    bounded runs (each with its item checks) a generation can take."""
    import pathlib
    import re

    from services.quiz.config import QUIZ_GENERATION_TIMEOUT_SEC

    source = (pathlib.Path(__file__).resolve().parents[2] / "frontend/src/lib/quiz/useQuizSession.ts").read_text()
    (ceiling_ms,) = re.findall(r"export const GENERATE_TIMEOUT_MS = ([\d_]+);", source)
    assert int(ceiling_ms.replace("_", "")) / 1000 > 2 * QUIZ_GENERATION_TIMEOUT_SEC


def test_the_checks_get_what_their_run_left_of_its_bound():
    from services.quiz import generation as quiz_route

    seen = []

    async def gate(questions, material, within_s):
        seen.append(within_s)
        return ql.GateRun(kept=list(questions))

    wire = [_wire(1)]
    with patch.object(quiz_route, "_clock", side_effect=[1000.0]):
        left = quiz_route._time_left(1000.0 - 70.0)  # the run took 70 s of 90
    assert left == pytest.approx(quiz_route.QUIZ_GENERATION_TIMEOUT_SEC - 70.0)
    assert asyncio.run(ql.keep_gated(gate, wire, 0, None, set(), within_s=left)) == 0
    assert seen == [left]


def test_a_cancelled_check_run_still_records_what_it_billed():
    """#866 Z13 (as Z43/Z51): a check cut at its bound is cancelled mid-run; the
    request the provider already answered still reaches llm_usage."""
    from agents import check_items
    from agents.deps import SaplingDeps

    billed = []

    class _BilledThenHangs:
        async def run(self, *a, usage=None, **k):
            usage.requests += 1
            usage.input_tokens += 40
            await asyncio.sleep(3600)  # an output retry, still in flight

    deps = SaplingDeps(user_id="u", course_id="c", supabase=None, request_id="r", feature="quiz")
    with patch.object(check_items, "record_agent_usage", side_effect=lambda r, **k: billed.append((r, k))):
        with pytest.raises(TimeoutError):
            asyncio.run(asyncio.wait_for(
                check_items.run_drafting(_BilledThenHangs(), "p", deps=deps, flex=False,
                                         feature=ql.VERIFY_FEATURE, task="quiz_check"),
                timeout=0.05,
            ))
    assert len(billed) == 1
    run, kw = billed[0]
    assert run.usage().requests == 1 and run.usage().input_tokens == 40
    assert kw["feature"] == ql.VERIFY_FEATURE and kw["task"] == "quiz_check"


def test_a_written_answer_the_grader_rejects_goes_to_one_key_match():
    from agents.check_items_key_match import KeyMatch, KeyMatches
    from agents.check_items_solve import Solution, Solutions

    q = {"id": 1, "type": "short_answer", "question": "Name it.", "options": [], "correct_answer": "base case", "accepted_answers": [], "question_hash": "h1"}
    run, calls = _gate(
        [q],
        solve=Solutions(solutions=[Solution(item="q1", basis="x", solvable=True, answer="the stopping case")]),
        match=KeyMatches(matches=[KeyMatch(item="q1", why="x", same=True)]),
    )
    assert run.kept[0]["gate"]["key"] == "key_agreed"
    match_prompt = next(p for f, _, p in calls if f == ql.MATCH_FEATURE)
    assert "FIRST ANSWER: base case" in match_prompt and "SECOND ANSWER: the stopping case" in match_prompt


# ── A146: misconceptions ────────────────────────────────────────────────────


def _q(n, *, correct="B", tags=None, verified=True, reserved=False):
    q = _wire(n, correct=correct)
    for o in q["options"]:
        if tags and o["label"] in tags:
            o["misconception"] = tags[o["label"]]
    if verified:
        q["gate"] = {"status": "verified", "alignment": "aligned", "key": "key_agreed"}
    if reserved:
        q["provenance"] = {"reserved_from": "a0"}
    return q


def _ev(n, **extra):
    return {"node_id": "node1", "channel": "mc", "correct": True, "question_hash": f"h{n}", **extra}


def _after(questions, results, stated, written, exposure=ql.Exposure(frozenset(), False)):
    resolved_rows = [{"id": "m9", "wrong_key": "k_a", "check_item_id": "quiz:h0", "count": 2}]
    with (
        patch("learning.misconceptions.record", return_value={"id": "m1", "count": 1}) as record,
        patch("learning.misconceptions.resolve", return_value=resolved_rows) as resolve,
        patch("services.events_service.log_event") as log_event,
        patch("learning.misconceptions.log_event") as resolved_event,
    ):
        out = ql.misconceptions_after_submit(
            "u", "node1", questions=questions, results=results, stated=stated,
            written=written, exposure=exposure, request_id="r",
        )
    return out, record, resolve, log_event, resolved_event


def test_a_sure_wrong_answer_on_a_tagged_distractor_records_under_the_quiz_item():
    q = _q(1, tags={"A": "k_a"})
    out, record, _, log_event, _ = _after([q], [{"correct": False, "selected": "A"}], [SURE], [_ev(1, correct=False)])
    assert out["recorded"] == ["k_a"]
    record.assert_called_once_with("u", "node1", "quiz:h1", "k_a", "one", question_hash="h1")
    (event,) = [c for c in log_event.call_args_list if c.args[0] == "quiz.misconception_recorded"]
    assert event.kwargs["payload"] == {"node_id": "node1", "wrong_key": "k_a", "question_hash": "h1", "count": 1}


@pytest.mark.parametrize(
    "question, result, stated, written",
    [
        (_q(1, tags={"A": "k_a"}), {"correct": False, "selected": "A"}, params.STUDENT_CONFIDENCE_LEVELS["fairly_sure"], [_ev(1)]),
        (_q(1, tags={"A": "k_a"}), {"correct": False, "selected": "A"}, None, [_ev(1)]),
        (_q(1, tags={"A": "k_a"}, verified=False), {"correct": False, "selected": "A"}, SURE, [_ev(1)]),
        (_q(1, tags={"A": "k_a"}), {"correct": False, "selected": "A"}, SURE, []),  # its evidence was not written
        (_q(1, tags={"A": "k_a"}), {"correct": False, "selected": "C"}, SURE, [_ev(1)]),  # untagged choice
    ],
)
def test_nothing_else_records(question, result, stated, written):
    out, record, *_ = _after([question], [result], [stated], written)
    assert out["recorded"] == [] and not record.called


def test_a_correct_first_unassisted_answer_closes_what_the_question_lists():
    q = _q(1, tags={"A": "k_a", "C": "k_b"})
    out, _, resolve, _, resolved_event = _after([q], [{"correct": True, "selected": "B"}], [None], [_ev(1)])
    resolve.assert_called_once()
    args, kwargs = resolve.call_args
    assert args[:3] == ("u", "node1", ["k_a", "k_b"]) and kwargs == {"by_item": "quiz:h1"}
    assert out["resolved"] == ["k_a"]
    (event,) = resolved_event.call_args_list
    assert event.kwargs["payload"]["surface"] == "quiz"
    assert event.kwargs["payload"]["check_item_id"] == "quiz:h1"


@pytest.mark.parametrize(
    "question, written, exposure",
    [
        (_q(1, tags={"A": "k_a"}), [_ev(1, max_rung=4, assisted=True)], ql.Exposure(frozenset(), False)),  # asked about it
        (_q(1, tags={"A": "k_a"}), [_ev(1)], ql.Exposure(frozenset({"h1"}), False)),  # graded before
        (_q(1, tags={"A": "k_a"}, reserved=True), [_ev(1)], ql.Exposure(frozenset(), False)),  # re-served
        (_q(1, tags={"A": "k_a"}), [_ev(1)], ql.Exposure(frozenset(), True)),  # after a release
        (_q(1, tags={"A": "k_a"}), [_ev(1)], None),  # the journal was unreadable
        (_q(1, tags={"A": "k_a"}, verified=False), [_ev(1)], ql.Exposure(frozenset(), False)),
        (_q(1), [_ev(1)], ql.Exposure(frozenset(), False)),  # lists no key
    ],
)
def test_nothing_else_resolves(question, written, exposure):
    out, _, resolve, _, _ = _after([question], [{"correct": True, "selected": "B"}], [None], written, exposure)
    assert out["resolved"] == [] and not resolve.called


def test_an_earlier_wrong_answer_in_the_attempt_is_a_release():
    """/answer returned question 1's key; question 2's correct answer is a
    re-check (A76), whatever question 1's gate said."""
    first = _q(1, tags={"A": "k_a"}, verified=False)
    second = _q(2, tags={"A": "k_a"})
    out, _, resolve, _, _ = _after(
        [first, second],
        [{"correct": False, "selected": "A"}, {"correct": True, "selected": "B"}],
        [None, None],
        [_ev(1, correct=False), _ev(2)],
    )
    assert out["resolved"] == [] and not resolve.called


def test_exposure_reads_releases_and_seen_questions():
    rows = {
        "recent": [{"correct": True, "max_rung": 0}, {"correct": True, "max_rung": 5}],
        "seen": [{"question_hash": "h1"}],
    }

    def table(name):
        mock = MagicMock()
        mock.select.side_effect = lambda cols, **kw: rows["seen"] if "question_hash" in kw["filters"] else rows["recent"]
        return mock

    with patch.object(ql, "table", side_effect=table), patch("learning.prequestion_store.releases", return_value=[]):
        got = ql.exposure_before("u", "node1", ["h1", "h2"], NOW)
    assert got == ql.Exposure(frozenset({"h1"}), True)  # the H5 row released the answer
    rows["recent"] = [{"correct": True, "max_rung": 0}]
    with patch.object(ql, "table", side_effect=table), patch("learning.prequestion_store.releases", return_value=[{"at": NOW}]):
        assert ql.exposure_before("u", "node1", ["h1"], NOW).released  # an answered prequestion
    with patch.object(ql, "table", side_effect=table), patch("learning.prequestion_store.releases", return_value=None):
        assert ql.exposure_before("u", "node1", ["h1"], NOW) is None


def test_the_misconception_step_runs_after_the_write_on_the_route(monkeypatch, service_reads):
    flow = _flow(monkeypatch, question_format="multiple_choice")
    # question 1 (answered right, first, unassisted) closes the keys it lists
    (call,) = service_reads["resolve"].call_args_list
    assert call.args[2] == ["rate_is_iteration_count", "rate_is_loss_value"]
    assert call.kwargs == {"by_item": f"quiz:{_stored(flow)[0]['question_hash']}"}
    service_reads["exposure"].assert_called_once()
    assert not service_reads["record"].called  # no "Sure" wrong answer


# ── A147: the results block ─────────────────────────────────────────────────


def test_the_results_block_rides_the_submit_response(monkeypatch):
    block = {"changes": [], "review": {"due_count": 0, "next_due_at": None}, "next_step": "none", "learn": None}
    with (
        patch.object(ql, "skill_snapshot", return_value=ql.SkillSnapshot(("node1",), {"node1": 0.35})) as before,
        patch.object(ql, "results_block", return_value=block) as results,
    ):
        flow = _flow(monkeypatch, question_format="multiple_choice")
    assert flow["submit"]["learning"] == block
    before.assert_called_once_with("user_andres", "node1")
    assert results.call_args.args[1] == {"id": "node1", "course_id": "course1", "concept_name": "Recursion"}
    assert results.call_args.kwargs == {"tz_offset_min": 0}  # no offset sent: the UTC day


def test_the_submit_passes_the_students_day_to_the_results_block(monkeypatch):
    """#866 K17: the submit body's `tz_offset_min` reaches the results block, so
    its 'Review what's due (N)' peeks Study's review session for the student's
    local day."""
    block = {"changes": [], "review": {"due_count": 0, "next_due_at": None}, "next_step": "none", "learn": None}
    with (
        patch.object(ql, "skill_snapshot", return_value=ql.SkillSnapshot(("node1",), {"node1": 0.35})),
        patch.object(ql, "results_block", return_value=block) as results,
    ):
        _flow(monkeypatch, question_format="multiple_choice", submit_extra={"tz_offset_min": 300})
    assert results.call_args.kwargs == {"tz_offset_min": 300}


def test_results_block_words_the_meters_the_due_count_and_the_next_step():
    # n was Not started before this quiz (spec §13 A160: its 0.35 is the prior,
    # never shown); parent was measured on both sides.
    before = ql.SkillSnapshot(("n", "parent"), {"n": 0.35, "parent": 0.50}, frozenset({"parent"}))
    after = ql.SkillSnapshot(("n", "parent"), {"n": 0.62, "parent": 0.53}, frozenset({"n", "parent"}))
    nodes = [ql._Node("n", "Recursion", "c1"), ql._Node("parent", "Functions", "c1"), ql._Node("due", "Loops", "c1")]
    states = [
        quiz_plan.ConceptState("n", 0.62, fsrs_due_at=NOW + timedelta(days=3)),
        quiz_plan.ConceptState("parent", 0.53),
        quiz_plan.ConceptState("due", 0.97, fsrs_s=3.0, fsrs_last_review_at=NOW - timedelta(days=4), fsrs_due_at=NOW - timedelta(hours=1)),
    ]
    with (
        patch.object(ql, "skill_snapshot", return_value=after),
        patch.object(ql, "_nodes", return_value=nodes),
        patch.object(ql, "_concept_states", return_value=states),
        patch.object(ql, "_prereq_edges", return_value=[("parent", "n")]),
        patch.object(ql, "_servable_due_count", return_value=1),
    ):
        block = ql.results_block("u", {"id": "n", "course_id": "c1", "concept_name": "Recursion"}, before, now=NOW)
    assert block["changes"] == [
        {"concept_id": "n", "concept_name": "Recursion", "before": None, "after": 0.62, "band_before": None, "band_after": "develop"},
        {"concept_id": "parent", "concept_name": "Functions", "before": 0.5, "after": 0.53, "band_before": "develop", "band_after": "develop"},
    ]
    assert block["review"] == {"due_count": 1, "next_due_at": (NOW + timedelta(days=3)).isoformat()}
    assert block["next_step"] == "review"
    assert block["learn"] == {"concept_id": "parent", "concept_name": "Functions", "course_id": "c1"}


def test_results_never_list_a_meter_moved_only_by_propagation():
    """Spec §13 A160: a neighbour moved only by the quizzed concept's
    propagation is still Not started on every screen, so it is no meter."""
    before = ql.SkillSnapshot(("n", "kid"), {"n": 0.5, "kid": 0.35}, frozenset({"n"}))
    after = ql.SkillSnapshot(("n", "kid"), {"n": 0.7, "kid": 0.2}, frozenset({"n"}))
    with (
        patch.object(ql, "skill_snapshot", return_value=after),
        patch.object(ql, "_nodes", return_value=[ql._Node("n", "Recursion", "c1"), ql._Node("kid", "Memo", "c1")]),
        patch.object(ql, "_concept_states", return_value=[quiz_plan.ConceptState("n", 0.7)]),
        patch.object(ql, "_prereq_edges", return_value=[]),
        patch.object(ql, "_servable_due_count", return_value=0),
    ):
        block = ql.results_block("u", {"id": "n", "course_id": "c1", "concept_name": "Recursion"}, before, now=NOW)
    assert [c["concept_id"] for c in block["changes"]] == ["n"]


def _due_block(servable):
    before = ql.SkillSnapshot(("n",), {"n": 0.35})
    nodes = [ql._Node("n", "Recursion", "c1"), ql._Node("due", "Loops", "c1"), ql._Node("due2", "Arrays", "c1")]
    gone = NOW - timedelta(hours=1)
    states = [
        quiz_plan.ConceptState("n", 0.40),
        quiz_plan.ConceptState("due", 0.97, fsrs_s=3.0, fsrs_last_review_at=NOW - timedelta(days=4), fsrs_due_at=gone),
        quiz_plan.ConceptState("due2", 0.97, fsrs_s=3.0, fsrs_last_review_at=NOW - timedelta(days=4), fsrs_due_at=gone),
    ]
    with (
        patch.object(ql, "skill_snapshot", return_value=before),
        patch.object(ql, "_nodes", return_value=nodes),
        patch.object(ql, "_concept_states", return_value=states),
        patch.object(ql, "_prereq_edges", return_value=[]),
        patch.object(ql, "_servable_due_count", return_value=servable) as count,
    ):
        block = ql.results_block("u", {"id": "n", "course_id": "c1", "concept_name": "Recursion"}, before, now=NOW)
    return block, count


def test_the_due_count_is_what_the_study_queue_can_serve():
    """PR #866 K15: 'Review what's due (N)' sends the student to Study's review
    queue, so N is the course's due concepts that queue can serve (a servable
    check item, not paused) — never an FSRS-due concept it would skip."""
    block, count = _due_block(1)
    assert count.call_args.args == ("u", "c1", NOW)
    assert count.call_args.kwargs == {"tz_offset_min": 0}
    assert block["review"]["due_count"] == 1 and block["next_step"] == "review"


def test_nothing_servable_offers_learn_not_an_empty_review():
    """No servable item for any due concept (no check items yet): the results
    never lead to a Study queue that says 'All caught up'."""
    block, _ = _due_block(0)
    assert block["review"]["due_count"] == 0
    assert block["next_step"] == "learn" and block["learn"]["concept_id"] == "n"


def test_an_unreadable_queue_keeps_the_scheduled_count():
    block, _ = _due_block(None)
    assert block["review"]["due_count"] == 2 and block["next_step"] == "review"


def test_servable_due_count_reads_the_study_queues_own_session(monkeypatch):
    """The count is learning.review.summary's due checks for the course, over
    the cross-course session Study's queue serves from (course None)."""
    import httpx

    from learning import review

    seen = {}
    monkeypatch.setattr(review, "peek_review_session", lambda uid, course, now, tz_offset_min=0: seen.setdefault("peek", (uid, course, now)) and {"doc": 1})

    def summary(uid, course, now, *, loop_state, pause_novice, hold_checks):
        seen["summary"] = (uid, course, now, loop_state)
        return {"due": {"check": 4, "flashcard": 9}}

    monkeypatch.setattr(review, "summary", summary)
    monkeypatch.setattr(ql, "_pause_novice", lambda uid: False)
    monkeypatch.setattr(ql, "_grading_capped", lambda uid: False)
    assert ql._servable_due_count("u", "c1", NOW) == 4
    assert seen["peek"] == ("u", None, NOW)
    assert seen["summary"] == ("u", "c1", NOW, {"doc": 1})
    monkeypatch.setattr(review, "summary", lambda *a, **k: (_ for _ in ()).throw(httpx.ConnectError("down")))
    assert ql._servable_due_count("u", "c1", NOW) is None


def test_at_the_grader_cap_the_quiz_counts_no_check_study_holds(monkeypatch):
    """#866 K16 + K15: at the grader cap Study's queue holds every due check
    (nothing can be graded), so the quiz's 'Review what's due (N)' counts the
    same hold — the next step falls through to Learn instead of sending the
    student to a queue that serves no check. The cap is the same read Study
    makes (`ai_budget.check(user, 'grader').level == 'hard'`)."""
    from learning import review
    from services import ai_budget
    from services.ai_budget import BudgetDecision

    monkeypatch.setattr(review, "peek_review_session", lambda *a, **k: {"doc": 1})

    def summary(uid, course, now, *, loop_state, pause_novice, hold_checks):
        return {"due": {"check": 0 if hold_checks() else 2, "flashcard": 0}}

    monkeypatch.setattr(review, "summary", summary)
    monkeypatch.setattr(ql, "_pause_novice", lambda uid: False)
    hard = BudgetDecision(level="hard", tier_ceiling="none", scope="daily_grades", reset_at=None)
    open_ = BudgetDecision(level="normal", tier_ceiling="deep")
    reads = []

    def check(uid, kind, *rest):
        reads.append(kind)
        return hard if capped else open_

    monkeypatch.setattr(ai_budget, "check", check)
    before = ql.SkillSnapshot(("n",), {"n": 0.35})
    nodes = [ql._Node("n", "Recursion", "c1"), ql._Node("due", "Loops", "c1"), ql._Node("due2", "Arrays", "c1")]
    gone = NOW - timedelta(hours=1)
    states = [
        quiz_plan.ConceptState("n", 0.40),
        quiz_plan.ConceptState("due", 0.97, fsrs_s=3.0, fsrs_last_review_at=NOW - timedelta(days=4), fsrs_due_at=gone),
        quiz_plan.ConceptState("due2", 0.97, fsrs_s=3.0, fsrs_last_review_at=NOW - timedelta(days=4), fsrs_due_at=gone),
    ]

    def block():
        with (
            patch.object(ql, "skill_snapshot", return_value=before),
            patch.object(ql, "_nodes", return_value=nodes),
            patch.object(ql, "_concept_states", return_value=states),
            patch.object(ql, "_prereq_edges", return_value=[]),
        ):
            return ql.results_block("u", {"id": "n", "course_id": "c1", "concept_name": "Recursion"}, before, now=NOW)

    capped = True
    out = block()
    assert "grader" in reads
    assert out["next_step"] == "learn" and out["review"]["due_count"] == 0
    capped = False
    out = block()
    assert out["next_step"] == "review" and out["review"]["due_count"] == 2


def test_the_quiz_counts_the_review_session_of_the_students_local_day(monkeypatch):
    """#866 K17: Study's review session is one per the student's LOCAL day, so
    the quiz's count peeks that day's session (the submit's `tz_offset_min`),
    never the UTC day's."""
    from learning import review

    seen = {}

    def peek(uid, course, now, *, tz_offset_min=0):
        seen["peek"] = (uid, course, now, tz_offset_min)
        return {"doc": 1}

    monkeypatch.setattr(review, "peek_review_session", peek)
    monkeypatch.setattr(review, "summary", lambda *a, **k: {"due": {"check": 1}})
    monkeypatch.setattr(ql, "_pause_novice", lambda uid: False)
    monkeypatch.setattr(ql, "_grading_capped", lambda uid: False)
    assert ql._servable_due_count("u", "c1", NOW, tz_offset_min=300) == 1
    assert seen["peek"] == ("u", None, NOW, 300)
    before = ql.SkillSnapshot(("n",), {"n": 0.35})
    with (
        patch.object(ql, "skill_snapshot", return_value=before),
        patch.object(ql, "_nodes", return_value=[ql._Node("n", "Recursion", "c1")]),
        patch.object(ql, "_concept_states", return_value=[]),
        patch.object(ql, "_prereq_edges", return_value=[]),
        patch.object(quiz_plan, "next_step", return_value=quiz_plan.NextStep(quiz_plan.NEXT_REVIEW, 3, None)),
    ):
        ql.results_block("u", {"id": "n", "course_id": "c1"}, before, now=NOW, tz_offset_min=-60)
    assert seen["peek"] == ("u", None, NOW, -60)


def test_no_results_block_without_the_before_read():
    assert ql.results_block("u", {"id": "n", "course_id": "c1"}, None) is None


class TestSkillSnapshotStartsWhereTheWriterDoes:
    """The results' "from" is the belief the evidence started at (#866 K03,
    A150): a concept with no learner state reads its stored map score, not
    the 0.35 prior (a seeded 25% concept read "rose from 35%")."""

    def _snap(self, scores):
        graph = MagicMock()
        graph.select.return_value = [{"id": n, "mastery_score": s} for n, s in scores.items()]
        with (
            patch.object(ql, "read_states", return_value={}),
            patch.object(ql, "table", return_value=graph),
        ):
            return ql.skill_snapshot("u1", "a", ["a", "b"])

    def test_a_studied_concept_starts_from_its_stored_score(self):
        snap = self._snap({"a": 0.25, "b": 0.0})
        assert snap.p_known["a"] == pytest.approx(0.25)
        assert snap.p_known["b"] == pytest.approx(params.BKT_L0)

    def test_a_concept_with_no_row_starts_from_the_prior(self):
        snap = self._snap({})
        assert snap.p_known == {"a": params.BKT_L0, "b": params.BKT_L0}
