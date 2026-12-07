"""Boot-time function-handler registration for the E2E lane (#392).

The #391 seam registers handlers in-process; the browser E2E lane boots the
backend as a separate uvicorn process, so #392 adds `SAPLING_FUNCTION_HANDLERS`
— a module path imported lazily (once) on the first dispatch miss — plus
`agents/function_handlers_e2e.py`, the module the E2E stack points it at.

Also pins the quiz-side gap that made the env module necessary but not
sufficient: a per-request fast/smart model preference must never build a live
model override in any non-real mode.
"""

from __future__ import annotations

import json
import sys

import pytest
from pydantic_ai.models.anthropic import AnthropicModel

import agents._providers as providers
from agents._providers import clear_function_handlers, model_for
from agents.classifier import classifier_agent
from agents.concept_describe import build_message, concept_describe_agent
from agents.concept_extraction import (
    concept_extraction_agent,
    extraction_run_args,
)
from agents.concept_scan import concept_scan_agent
from agents.deps import SaplingDeps
from agents.note_chat import note_chat_agent
from agents.note_concepts import note_concepts_agent
from agents.note_summary import note_summary_agent
from agents.quiz import quiz_agent
from agents.summary import summary_agent
from routes.quiz import (
    _agent_question_to_wire,
    _resolve_model_pref as _resolve_quiz_model_pref,
)


@pytest.fixture(autouse=True)
def _clean_function_registry(monkeypatch):
    """Reset the process-global registry AND the once-only env-module latch so
    each case observes a cold seam (same posture as test_model_mode_seam.py)."""
    clear_function_handlers()
    monkeypatch.setattr(providers, "_ENV_HANDLERS_LOADED", False)
    sys.modules.pop("agents.function_handlers_e2e", None)
    yield
    clear_function_handlers()
    sys.modules.pop("agents.function_handlers_e2e", None)


@pytest.fixture
def e2e_seam(monkeypatch):
    """The E2E boot: function mode, with the E2E handlers module named for the
    once-only autoload (the env the browser lane's backend starts under)."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")


def _deps() -> SaplingDeps:
    return SaplingDeps(
        user_id="e2e-user",
        course_id="e2e-course",
        supabase=None,
        request_id="e2e-req",
        session_id="e2e-session",
    )


# ── SAPLING_FUNCTION_HANDLERS autoload ────────────────────────────────────


def test_unset_env_module_still_raises_pointed_lookup_error(monkeypatch):
    """Without SAPLING_FUNCTION_HANDLERS the #391 posture is unchanged: a
    missing handler is a loud LookupError naming the task — the autoload hook
    must not soften it."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.delenv("SAPLING_FUNCTION_HANDLERS", raising=False)

    with note_chat_agent.override(model=model_for("note_chat")):
        with pytest.raises(Exception) as exc:
            note_chat_agent.run_sync("What is recursion?", deps=_deps())
    assert "note_chat" in str(exc.value)


def test_bad_env_module_path_fails_loudly(monkeypatch):
    """A typo'd module path must surface as ImportError at first dispatch —
    a broken E2E boot fails the run rather than quietly running handler-less."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.no_such_module")

    with note_chat_agent.override(model=model_for("note_chat")):
        with pytest.raises(Exception) as exc:
            note_chat_agent.run_sync("What is recursion?", deps=_deps())
    assert "no_such_module" in str(exc.value)


def test_bad_env_module_path_fails_loudly_on_every_dispatch(monkeypatch):
    """Regression (#434 review): the latch must not cache a FAILED import as
    loaded. Two dispatches within one latch lifetime (no fixture reset in
    between) must BOTH surface the module path — the original code latched
    before importing, so the second dispatch silently downgraded to the
    generic LookupError and the broken-boot story disappeared."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.no_such_module")

    with note_chat_agent.override(model=model_for("note_chat")):
        for attempt in (1, 2):
            with pytest.raises(Exception) as exc:
                note_chat_agent.run_sync("What is recursion?", deps=_deps())
            assert "no_such_module" in str(exc.value), (
                f"dispatch {attempt} lost the bad-module story: {exc.value}"
            )


def test_explicit_registration_wins_over_env_module(e2e_seam):
    """The env module is a dispatch-miss fallback only: a handler registered
    in-process (the pytest pattern) is never shadowed by it."""
    from pydantic_ai.messages import ModelResponse, TextPart

    providers.register_function_handler(
        "note_chat",
        lambda m, i: ModelResponse(parts=[TextPart(content="explicit wins")]),
    )

    with note_chat_agent.override(model=model_for("note_chat")):
        result = note_chat_agent.run_sync("What is recursion?", deps=_deps())
    assert result.output == "explicit wins"


# ── Quiz journey contract (#393) ──────────────────────────────────────────
#
# frontend/e2e/quiz.spec.ts drives the real /quiz UI against a uvicorn booted
# with the two env vars and answers B, C, A expecting a 3/3 score. That is
# only deterministic while the env-registered quiz handler keeps producing
# exactly that quiz — through the REAL quiz_agent (output-tool schema
# validation included) and the REAL routes/quiz.py wire mapping. Pinned here
# so drift in the handler, the Quiz schema, or the wire mapping fails in CI
# instead of mid-browser-run.


def test_env_module_quiz_handler_produces_the_scripted_quiz(e2e_seam):
    """Full E2E-boot contract for the quiz task: function mode + the env-named
    module give a real quiz_agent run the fixed three-question quiz, with no
    handler registered by the test itself."""

    with quiz_agent.override(model=model_for("quiz")):
        result = quiz_agent.run_sync("Generate 5 medium questions.", deps=_deps())

    quiz = result.output
    assert len(quiz.questions) == 3
    # Correct options at indexes 1, 2, 0 → wire labels B, C, A.
    assert [q.options.index(q.correct_answer) for q in quiz.questions] == [1, 2, 0]
    assert all(q.question.startswith("E2E deterministic question") for q in quiz.questions)


def test_quiz_handler_wire_labels_match_the_browser_spec(e2e_seam):
    """Through the route's real wire mapping, the correct labels are exactly
    E2E_QUIZ_CORRECT_LABELS — the click sequence frontend/e2e/quiz.spec.ts
    hardcodes. Changing the ordering means updating the spec in the same PR
    (testids are API, and so is this sequence)."""

    with quiz_agent.override(model=model_for("quiz")):
        result = quiz_agent.run_sync("Generate 5 medium questions.", deps=_deps())

    from agents.function_handlers_e2e import E2E_QUIZ_CORRECT_LABELS

    labels = []
    for i, q in enumerate(result.output.questions):
        wire = _agent_question_to_wire(q, i + 1)
        assert wire is not None  # correct_answer appears verbatim in options
        labels.append(next(o["label"] for o in wire["options"] if o["correct"]))
    assert labels == list(E2E_QUIZ_CORRECT_LABELS)


@pytest.mark.parametrize("format", ["short_answer", "numeric", "symbolic", "mixed"])
def test_quiz_handler_supports_written_format_browser_journeys(e2e_seam, format):
    with quiz_agent.override(model=model_for("quiz")):
        result = quiz_agent.run_sync(f"\nquestion_format: {format}.\n", deps=_deps())
    types = [q.type for q in result.output.questions]
    assert types == (["short_answer", "numeric", "symbolic"] if format == "mixed" else [format] * 3)
    for i, question in enumerate(result.output.questions):
        assert _agent_question_to_wire(question, i + 1) is not None


@pytest.mark.parametrize("n_concepts, tagged", [
    (2, ["n-1", "n-2", "n-1"]),
    (3, ["n-1", "n-2", "n-3"]),
    (6, ["n-1", "n-2", "n-3"]),
])
def test_quiz_handler_tags_a_multi_concept_quiz_across_the_requested_concepts(
    monkeypatch, n_concepts, tagged,
):
    """Spec 8.7: a quiz over several concepts runs with the tagged output
    (`MultiConceptQuiz`), and the handler tags the fixed three questions with
    the requested concepts in turn. It reads the ids off the very lines
    `services/quiz/multi.py::routing_clause` writes, so every tag is one the
    route's own check (`resolve_concept`) accepts — and the questions are
    otherwise the single-concept journey's, correct labels included."""
    from agents.function_handlers_e2e import E2E_QUIZ_CORRECT_LABELS
    from agents.quiz import MultiConceptQuiz
    from services.quiz.multi import QuizConcept, resolve_concept, routing_clause

    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")
    concepts = [
        QuizConcept(f"n-{i}", f"Concept {i}: it's (odd)") for i in range(1, n_concepts + 1)
    ]
    prompt = (
        "Generate 3 medium questions for the student. " + routing_clause(concepts)
        + "\nquestion_format: multiple_choice.\n"
    )

    with quiz_agent.override(model=model_for("quiz")):
        result = quiz_agent.run_sync(prompt, deps=_deps(), output_type=MultiConceptQuiz)

    questions = result.output.questions
    assert [q.concept_node_id for q in questions] == tagged
    assert [resolve_concept(q, concepts).id for q in questions] == tagged
    labels = []
    for i, q in enumerate(questions):
        wire = _agent_question_to_wire(q, i + 1)
        assert wire is not None
        labels.append(next(o["label"] for o in wire["options"] if o["correct"]))
    assert labels == list(E2E_QUIZ_CORRECT_LABELS)


def test_quiz_handler_leaves_a_single_concept_quiz_untagged(monkeypatch):
    """The single-concept prompt names its concept inline
    (`(concept_node_id=...)`), never as a target-concept line, so the journey's
    quiz carries no tag."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")
    prompt = (
        "Generate 3 medium questions for the student. The target concept is "
        "'Recursion' (concept_node_id=n-1). Follow the workflow in your system "
        "prompt; pass concept_node_id='n-1' to read_recent_quiz_attempts."
    )
    with quiz_agent.override(model=model_for("quiz")):
        result = quiz_agent.run_sync(prompt, deps=_deps())
    assert all(not hasattr(q, "concept_node_id") for q in result.output.questions)
_PLANNED_PROMPT = (
    "[WRITE QUIZ]\nCONCEPT: Gradient Descent\nFORMAT: {fmt}\n"
    "QUESTION 1: difficulty medium. TARGET: rate_is_loss_value\n"
    "QUESTION 2: difficulty medium.\nQUESTION 3: difficulty medium.\nQUESTION 4: difficulty medium.\n"
    "MISCONCEPTIONS (keys a wrong option may be tagged with):\n"
    "- rate_is_loss_value: Treats the learning rate as the loss.\n"
    "- rate_is_iteration_count: Confuses the rate with iterations.\n"
)


def test_the_planned_quiz_handler_writes_one_item_per_plan_line(e2e_seam):
    """Spec §13 A144: the planned agent rides the quiz slot, told apart by its
    schema; one item per QUESTION line, the correct option at E2E_QUIZ_CORRECT
    _LABELS' position (cycling), its stem carrying the concept marker the quiz
    checks read, distractors tagged only with listed keys — and every item
    lints clean (A132), so its answers can be evidence."""
    from agents.function_handlers_e2e import E2E_CHECK_ITEM_FINAL_ANSWER, E2E_QUIZ_CORRECT_LABELS
    from agents.quiz_planned import quiz_planned_agent
    from learning import quiz_evidence

    with quiz_planned_agent.override(model=model_for("quiz")):
        result = quiz_planned_agent.run_sync(_PLANNED_PROMPT.format(fmt="multiple_choice"), deps=_deps())
    items = result.output.questions
    assert [q.slot for q in items] == [1, 2, 3, 4]
    labels = [*E2E_QUIZ_CORRECT_LABELS, E2E_QUIZ_CORRECT_LABELS[0]]
    for q, label in zip(items, labels, strict=True):
        assert q.options["ABCD".index(label)] == E2E_CHECK_ITEM_FINAL_ANSWER == q.correct_answer
        assert "[e2e-function-model][Gradient Descent]" in q.question
        tags = [t for t in q.option_misconceptions if t]
        assert set(tags) == {"rate_is_iteration_count", "rate_is_loss_value"}
        assert q.option_misconceptions["ABCD".index(label)] == ""
        wire = _agent_question_to_wire(
            quiz_planned_to_plain(q), 1
        )
        assert wire is not None and quiz_evidence.lint_question(wire) == []


def quiz_planned_to_plain(q):
    from agents.quiz import QuizQuestion

    return QuizQuestion(
        question=q.question, type=q.type, difficulty="medium", options=q.options,
        accepted_answers=q.accepted_answers, correct_answer=q.correct_answer,
        explanation=q.explanation, concept="Gradient Descent",
    )


def test_the_planned_quiz_handler_puts_an_unknown_target_on_the_first_distractor(e2e_seam):
    """The seeded loop course's key (`wrong_token`) is no E2E option's: a
    TARGET on it tags the first distractor, option A of slot 1 — the option
    frontend/e2e/quiz-learning.spec.ts picks with "Sure"."""
    from agents.quiz_planned import quiz_planned_agent

    prompt = (
        "[WRITE QUIZ]\nCONCEPT: Binary\nFORMAT: multiple_choice\n"
        "QUESTION 1: difficulty medium. TARGET: wrong_token\nQUESTION 2: difficulty medium.\n"
        "MISCONCEPTIONS (keys):\n- wrong_token: Gives a different answer.\n"
    )
    with quiz_planned_agent.override(model=model_for("quiz")):
        first, second = quiz_planned_agent.run_sync(prompt, deps=_deps()).output.questions
    assert first.option_misconceptions == ["wrong_token", "", "", ""]
    assert first.options.index(first.correct_answer) == 1
    assert second.option_misconceptions == ["", "", "", ""]


def test_the_planned_quiz_handler_writes_short_answers_the_solve_agrees_with(e2e_seam):
    from agents.function_handlers_e2e import E2E_CHECK_ITEM_FINAL_ANSWER
    from agents.quiz_planned import quiz_planned_agent

    with quiz_planned_agent.override(model=model_for("quiz")):
        items = quiz_planned_agent.run_sync(_PLANNED_PROMPT.format(fmt="short_answer"), deps=_deps()).output.questions
    assert [q.type for q in items] == ["short_answer"] * 4
    written = items[1]
    assert written.options == [] and written.option_misconceptions == []
    assert written.correct_answer == E2E_CHECK_ITEM_FINAL_ANSWER
    assert _agent_question_to_wire(quiz_planned_to_plain(written), 1) is not None


@pytest.mark.parametrize("fmt", ["numeric", "symbolic", "mixed"])
def test_the_planned_quiz_handler_serves_the_written_fixture(e2e_seam, fmt):
    """The planned path runs for every quiz, so a numeric, symbolic or mixed
    one is the plain handler's written-answer fixture (quiz-written.spec.ts,
    a11y.spec.ts "quiz: a written answer"): the same stems, types and keys,
    one item per plan line; and the A145 blind solve answers each with its own
    key, which the quiz grader accepts — so the gate keeps them (AGREE)."""
    from agents.check_items_solve import build_solve_prompt, check_items_solve_agent
    from agents.function_handlers_e2e import E2E_WRITTEN_ANSWERS
    from agents.quiz_planned import quiz_planned_agent
    from learning import item_keys, quiz_gates
    from services import quiz_learning

    with quiz_planned_agent.override(model=model_for("quiz")):
        items = quiz_planned_agent.run_sync(_PLANNED_PROMPT.format(fmt=fmt), deps=_deps()).output.questions
    kinds = ["short_answer", "numeric", "symbolic", "short_answer"] if fmt == "mixed" else [fmt] * 4
    assert [(q.slot, q.type) for q in items] == list(enumerate(kinds, 1))
    with quiz_agent.override(model=model_for("quiz")):
        plain = quiz_agent.run_sync(f"\nquestion_format: {fmt}.\n", deps=_deps()).output.questions
    for q, p in zip(items[:3], plain, strict=True):  # the plain handler's first three, verbatim
        assert (q.question, q.type, q.correct_answer, q.accepted_answers) == (
            p.question, p.type, p.correct_answer, p.accepted_answers)
    questions = []
    for q in items:
        assert q.correct_answer == E2E_WRITTEN_ANSWERS[q.type] and q.option_misconceptions == []
        wire = _agent_question_to_wire(quiz_planned_to_plain(q), q.slot)
        assert wire is not None
        questions.append(wire)
    solve = check_items_solve_agent.run_sync(
        build_solve_prompt([], [quiz_learning._solve_item(i, w) for i, w in enumerate(questions, 1)]),
        deps=_deps(),
        model=model_for("quiz_check"),
    ).output
    solved = {s.item: s for s in solve.solutions}
    for i, wire in enumerate(questions, 1):
        s = solved[quiz_gates.item_id(i)]
        assert s.solvable and s.answer == E2E_WRITTEN_ANSWERS[wire["type"]]
        accepted, parsed = quiz_learning._grades(wire, s.answer)
        assert quiz_gates.key_outcome(wire, s, accepted=accepted, parsed=parsed) == item_keys.AGREE


def test_the_planned_quiz_handler_emits_kit_sort_when_prompted(e2e_seam):
    """W7: `KIT: sort` stamps Sort interaction on the first written slot only."""
    from agents.function_handlers_e2e import (
        E2E_KIT_SORT_ANSWER,
        E2E_KIT_SORT_INTERACTION,
        E2E_KIT_SORT_MARKER,
        E2E_CHECK_ITEM_FINAL_ANSWER,
    )
    from agents.quiz_planned import quiz_planned_agent
    from services.quiz.interaction import attach_interaction

    prompt = (
        "[WRITE QUIZ]\nCONCEPT: Cells\nFORMAT: short_answer\nKIT: sort\n"
        "QUESTION 1: difficulty medium.\nQUESTION 2: difficulty medium.\n"
    )
    with quiz_planned_agent.override(model=model_for("quiz")):
        quiz = quiz_planned_agent.run_sync(prompt, deps=_deps()).output
    assert len(quiz.questions) == 2
    first, second = quiz.questions
    # The kit rides the quiz (PlannedQuiz.kit_slot/kit), not the question.
    assert quiz.kit_slot == first.slot == 1
    assert quiz.kit_for(first.slot) == E2E_KIT_SORT_INTERACTION
    assert first.correct_answer == E2E_KIT_SORT_ANSWER
    assert E2E_KIT_SORT_MARKER in first.question
    assert quiz.kit_for(second.slot) is None
    assert second.correct_answer == E2E_CHECK_ITEM_FINAL_ANSWER
    wire = _agent_question_to_wire(quiz_planned_to_plain(first), 1)
    assert wire is not None
    attach_interaction(wire, quiz.kit_for(first.slot))
    assert wire["interaction"] == E2E_KIT_SORT_INTERACTION


def test_the_planned_quiz_handler_emits_no_kit_unprompted(monkeypatch):
    """Without `KIT:` the planned handler's args are the questions alone, so
    every pre-W7 planned fixture is unchanged."""
    from agents.function_handlers_e2e import _e2e_planned

    args = _e2e_planned(_PLANNED_PROMPT.format(fmt="short_answer"))
    assert set(args) == {"questions"}


def test_quiz_check_solve_returns_kit_sort_answer():
    """W7: `[e2e-kit-sort]` in a short-answer solve block yields the Sort key."""
    from agents.function_handlers_e2e import (
        E2E_KIT_SORT_ANSWER,
        E2E_KIT_SORT_MARKER,
        _e2e_solution,
    )

    block = (
        f"STEM: sort organisms [e2e-function-model][Cells] {E2E_KIT_SORT_MARKER}\n"
        "ANSWER: short\n"
    )
    row = _e2e_solution("q1", block)
    assert row["solvable"] is True
    assert row["answer"] == E2E_KIT_SORT_ANSWER


def test_the_quiz_check_handler_answers_the_checks_and_aligns_an_unmarked_question(e2e_seam):
    """Spec §13 A145: one handler for the quiz_check slot — the concept check
    (a marked question tests its marker's concept, an unmarked one the first
    listed: the quizzed concept) and the blind solve."""
    from agents.check_items_solve import SolveItem, build_solve_prompt, check_items_solve_agent
    from agents.check_items_verify import VerifyItem, build_verify_prompt, check_items_verify_agent
    from agents.function_handlers_e2e import E2E_CHECK_ITEM_FINAL_ANSWER

    items = [
        VerifyItem("q1", "mc_reason", "Plain question?", "x", ("y", "z", "w"), ()),
        VerifyItem("q2", "mc_reason", "[e2e-function-model][Loops] Marked?", "x", ("y",), ()),
    ]
    out = check_items_verify_agent.run_sync(
        build_verify_prompt(["Recursion", "Loops"], items), deps=_deps(), model=model_for("quiz_check")
    ).output
    assert {(c.item, c.concept) for c in out.concepts} == {("q1", "Recursion"), ("q2", "Loops")}
    solve = check_items_solve_agent.run_sync(
        build_solve_prompt(
            [],
            [SolveItem("q1", "mc_reason", "Q?", (("A", "other"), ("B", E2E_CHECK_ITEM_FINAL_ANSWER)), "free")],
        ),
        deps=_deps(),
        model=model_for("quiz_check"),
    ).output
    assert [(s.item, s.solvable, s.answer) for s in solve.solutions] == [("q1", True, "B")]


def test_quiz_resolve_model_pref_returns_none_in_function_mode(monkeypatch):
    """The quiz half of the same bypass fixed in routes/learn.py: a fast/smart
    pref must not produce a live GoogleModel override in any non-real mode.
    The quiz UI sends no pref today, but any client that did would silently
    put live Gemini back in the function-mode path."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    assert _resolve_quiz_model_pref("fast") is None
    assert _resolve_quiz_model_pref("smart") is None


def test_quiz_resolve_model_pref_still_builds_override_in_real_mode(monkeypatch):
    """Default lane unchanged: real mode keeps the quiz per-request override."""
    monkeypatch.delenv("SAPLING_MODEL_MODE", raising=False)
    m = _resolve_quiz_model_pref("smart")
    assert isinstance(m, AnthropicModel)
    assert m.model_name == "claude-sonnet-5-5"
    assert _resolve_quiz_model_pref(None) is None


# ── Upload-pipeline handlers (#387) ───────────────────────────────────────


def test_env_module_registers_upload_pipeline_handlers_on_dispatch(e2e_seam):
    """#387's boot contract on the same once-per-process autoload: a real
    classifier run gets the module's scripted structured output — emitted
    through the agent's REAL output tool, so the DocumentClassification
    schema validated it — and that single import also registered the
    parallel workers (summary, concepts)."""

    with classifier_agent.override(model=model_for("classifier")):
        result = classifier_agent.run_sync("week 3 lecture notes", deps=_deps())

    from agents.function_handlers_e2e import E2E_DOC_CATEGORY, E2E_DOC_SHAREABILITY

    assert result.output.category == E2E_DOC_CATEGORY
    # #630: the handler has to answer the shareability field too. An omission
    # would arrive as None and index every lane upload private — which no
    # function-mode assertion could notice, because embedding is disabled below
    # the seam (#439) and nothing is indexed at all.
    assert result.output.shareability == E2E_DOC_SHAREABILITY
    assert result.output.is_syllabus is False
    for task in ("classifier", "summary", "concepts"):
        assert task in providers._FUNCTION_HANDLERS


def test_env_module_summary_handler_passes_real_output_schema(e2e_seam):
    """The scripted summary payload must satisfy the Summary output tool's
    real schema (headline <= 140 chars, 3-8 key points): drift between the
    module constants and the schema fails here, in the hermetic lane, not
    three phases into a browser run."""

    with summary_agent.override(model=model_for("summary")):
        result = summary_agent.run_sync("some document text", deps=_deps())

    from agents.function_handlers_e2e import E2E_DOC_ABSTRACT, E2E_DOC_HEADLINE

    assert result.output.headline == E2E_DOC_HEADLINE
    assert result.output.abstract == E2E_DOC_ABSTRACT
    assert 3 <= len(result.output.key_points) <= 8


def test_env_module_concepts_handler_carries_resolvable_prerequisites(e2e_seam):
    """Spec §13 A118: the relations come through the REAL ConceptList schema
    and every one resolves against the scripted concepts with zero drops — so
    the lane's upload writes exactly E2E_DOC_PREREQUISITES
    (frontend/e2e/upload.spec.ts asserts that edge) and logs no drop warning."""
    from services.concept_prereqs import resolve_prerequisites

    with concept_extraction_agent.override(model=model_for("concepts")):
        result = concept_extraction_agent.run_sync(
            **extraction_run_args("some document text"), deps=_deps(),
        )

    from agents.function_handlers_e2e import E2E_DOC_CONCEPTS, E2E_DOC_PREREQUISITES

    assert [c.name for c in result.output.concepts] == [n for n, _, _ in E2E_DOC_CONCEPTS]
    relations = [(r.prerequisite, r.dependent) for r in result.output.prerequisites]
    assert relations == E2E_DOC_PREREQUISITES
    resolved = resolve_prerequisites(
        relations,
        document_concepts=[(c.name, c.importance) for c in result.output.concepts],
        course_concepts=[n for n, _, _ in E2E_DOC_CONCEPTS],
    )
    assert resolved.dropped == ()
    assert list(resolved.edges) == E2E_DOC_PREREQUISITES


# ── Concept description (#446) ────────────────────────────────────────────
#
# routes/graph.py's POST /api/graph/{user}/concept-description runs
# concept_describe_agent (tool-less, structured `ConceptDescription` output).
# Before #446 this module registered six tasks but not `concept_describe`, so
# function mode's dispatch raised LookupError and the route 500'd. This is
# the constants-sync contract test: frontend/e2e/tutor.spec.ts asserts
# E2E_CONCEPT_DESCRIPTION verbatim.


def test_env_module_registers_concept_describe_handler_on_dispatch(e2e_seam):
    """Full E2E-boot contract for concept_describe: function mode + the
    env-named module give a real concept_describe_agent run the module's
    fixed description — through the REAL structured output tool, with no
    handler registered by the test itself."""

    with concept_describe_agent.override(model=model_for("concept_describe")):
        result = concept_describe_agent.run_sync(
            build_message("Recursion", "CS 101"), deps=_deps()
        )

    from agents.function_handlers_e2e import E2E_CONCEPT_DESCRIPTION

    assert result.output.description == E2E_CONCEPT_DESCRIPTION
    assert "concept_describe" in providers._FUNCTION_HANDLERS


def test_concept_describe_handler_passes_real_output_schema(e2e_seam):
    """The scripted description must satisfy ConceptDescription's real schema
    (max_length=400) — drift between the module constant and the schema fails
    here, in the hermetic lane, not mid-browser-run."""

    with concept_describe_agent.override(model=model_for("concept_describe")):
        result = concept_describe_agent.run_sync(
            build_message("Recursion", None), deps=_deps()
        )

    from agents.function_handlers_e2e import E2E_CONCEPT_DESCRIPTION

    assert result.output.description == E2E_CONCEPT_DESCRIPTION
    assert len(E2E_CONCEPT_DESCRIPTION) <= 400


# ── Concept scan (#151b) ──────────────────────────────────────────────────
#
# routes/documents.py's POST /doc/{id}/scan-concepts and
# /course/{id}/scan-concepts run concept_scan_agent (tool-less, structured
# NewConcepts output — names only). Request-path: the route drives the agent
# via run_agent_sync and performs the graph write itself, so registering it
# is correct (the concept_describe reasoning). Unregistered, a function-mode
# scan raised UnregisteredHandlerError — which the route's #151b best-effort
# degrade would mask as {"concepts": [], "added": 0, ...}, silently hiding
# real scan coverage from the browser lane.


def test_env_module_registers_concept_scan_handler_on_dispatch(e2e_seam):
    """Full E2E-boot contract for concept_scan: function mode + the env-named
    module give a real concept_scan_agent run the module's fixed new-concept
    names — through the REAL structured output tool (NewConcepts caps the
    list at 15), with no handler registered by the test itself."""

    with concept_scan_agent.override(model=model_for("concept_scan")):
        result = concept_scan_agent.run_sync(
            'Course: "CS 101"\nConcepts already in the graph:\n- Recursion',
            deps=_deps(),
        )

    from agents.function_handlers_e2e import E2E_SCAN_NEW_CONCEPTS

    assert result.output.concepts == E2E_SCAN_NEW_CONCEPTS
    assert 0 < len(E2E_SCAN_NEW_CONCEPTS) <= 15
    assert "concept_scan" in providers._FUNCTION_HANDLERS


# ── Graph Mode bridges ────────────────────────────────────────────────────
#
# The `graph.bridges.refresh` job runs concept_bridges_agent in the worker
# (E2E_WORKER=1 boots this same module there). The caller keeps a pair only
# when both names are EXACTLY concepts of the two courses it sent, so the
# handler answers with the first concept of each course from the request and a
# constant `why` and `strength`.


def _bridges_message():
    from agents.concept_bridges import build_message as bridges_message

    return bridges_message(
        "MA 242 - Linear Algebra", [("Basis", None), ("Eigenvalues", "Scaling factors.")],
        "CS 506 - Data Science", [("Principal Components", None), ("Variance", None)],
    )


def test_env_module_registers_concept_bridges_handler_on_dispatch(monkeypatch):
    """Function mode + the env-named module give a real concept_bridges_agent
    run one pair, through the REAL structured output (ConceptBridges), with no
    handler registered by the test itself."""
    from agents.concept_bridges import concept_bridges_agent

    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

    with concept_bridges_agent.override(model=model_for("concept_bridges")):
        result = concept_bridges_agent.run_sync(_bridges_message(), deps=_deps())

    from agents.function_handlers_e2e import E2E_BRIDGE_STRENGTH, E2E_BRIDGE_WHY

    [pair] = result.output.pairs
    assert (pair.a, pair.b) == ("Basis", "Principal Components")
    assert (pair.why, pair.strength) == (E2E_BRIDGE_WHY, E2E_BRIDGE_STRENGTH)
    assert "concept_bridges" in providers._FUNCTION_HANDLERS


def test_concept_bridges_constants_survive_the_agents_local_bounds():
    """A constant the output model would clip or clamp would no longer be the
    value a journey reads back."""
    from agents.concept_bridges import MAX_WHY_CHARS
    from agents.function_handlers_e2e import E2E_BRIDGE_STRENGTH, E2E_BRIDGE_WHY

    assert 0 < len(E2E_BRIDGE_WHY) <= MAX_WHY_CHARS
    assert 0.0 <= E2E_BRIDGE_STRENGTH <= 1.0


def test_concept_bridges_handler_answer_resolves_to_a_stored_pair(e2e_seam):
    """The handler's names are the caller's own, so the pair survives
    `resolve_pairs` (an invented name would be dropped and the lens stay
    empty in every E2E run)."""
    from agents.concept_bridges import concept_bridges_agent
    from agents.function_handlers_e2e import E2E_BRIDGE_STRENGTH, E2E_BRIDGE_WHY
    from services.graph_mode.bridges import BridgeConcept, CourseConcepts, resolve_pairs

    first = CourseConcepts("math", "MA 242 - Linear Algebra", [
        BridgeConcept(id="n-basis", name="Basis"),
        BridgeConcept(id="n-eig", name="Eigenvalues", description="Scaling factors."),
    ])
    second = CourseConcepts("stats", "CS 506 - Data Science", [
        BridgeConcept(id="n-pca", name="Principal Components"),
        BridgeConcept(id="n-var", name="Variance"),
    ])

    with concept_bridges_agent.override(model=model_for("concept_bridges")):
        result = concept_bridges_agent.run_sync(_bridges_message(), deps=_deps())

    assert resolve_pairs(result.output.pairs, first, second) == [{
        "a_node_id": "n-basis", "b_node_id": "n-pca",
        "why": E2E_BRIDGE_WHY, "strength": E2E_BRIDGE_STRENGTH,
    }]


def test_concept_bridges_handler_answers_no_pairs_for_an_empty_course(e2e_seam):
    from agents.concept_bridges import build_message as bridges_message
    from agents.concept_bridges import concept_bridges_agent


    with concept_bridges_agent.override(model=model_for("concept_bridges")):
        result = concept_bridges_agent.run_sync(
            bridges_message("A", [("Limits", None)], "B", []), deps=_deps()
        )

    assert result.output.pairs == []


# ── Flashcards ────────────────────────────────────────────────────────────
#
# One agent (task "flashcard", output `Flashcards`) serves /generate and the
# import flow's generate / cleanup / cloze / photo. None had a handler, so in
# function mode each answered 502 (UnregisteredHandlerError) — and the
# Flashcards page now generates on arriving with `start=1`.


def test_env_module_registers_flashcard_handler_on_dispatch(e2e_seam):
    """Function mode + the env-named module give a real flashcard_agent run
    the module's fixed cards, through the REAL `Flashcards` output tool."""
    from agents.flashcard import flashcard_agent

    with flashcard_agent.override(model=model_for("flashcard")):
        result = flashcard_agent.run_sync("Generate exactly 5 flashcards about recursion.")

    from agents.function_handlers_e2e import E2E_FLASHCARDS

    assert [c.model_dump() for c in result.output.cards] == E2E_FLASHCARDS
    assert len(E2E_FLASHCARDS) == 3
    assert all(c["front"].startswith("[e2e-function-model] ") and c["back"] for c in E2E_FLASHCARDS)
    assert "flashcard" in providers._FUNCTION_HANDLERS


def test_every_flashcard_model_call_is_served_by_the_one_handler(e2e_seam, monkeypatch):
    """Generate, import-generate, cleanup, cloze and the photo split all run
    the same agent with the same output model, so the one constant must come
    back from each of the functions the routes call."""
    from agents.flashcard import flashcard_agent
    from services.flashcards import importing

    monkeypatch.setattr(importing.extraction_service, "extract_text_from_file",
                        lambda *_a, **_k: "Q: what is recursion? A: a function calling itself")
    with flashcard_agent.override(model=model_for("flashcard")):
        answers = {
            "generate": importing.generate_flashcards(topic="Recursion", count=5),
            "import_generate": importing.gemini_generate_cards("notes", count=5, difficulty="recall"),
            "cleanup": importing.gemini_cleanup_cards([{"front": "q", "back": "a"}]),
            "cloze": importing.gemini_cloze("Every recursive function needs a base case."),
            "ocr": importing.extract_cards_from_image(b"png-bytes", filename="page.png"),
        }

    from agents.function_handlers_e2e import E2E_FLASHCARDS

    assert answers == {name: E2E_FLASHCARDS for name in answers}


def test_generate_route_stores_the_scripted_cards_in_function_mode(e2e_seam):
    """`POST /api/flashcards/generate` end to end on the seam: 200 with the
    scripted cards (it was a 502), filed and returned as the route does."""
    from fastapi.testclient import TestClient

    from agents.flashcard import flashcard_agent
    from agents.function_handlers_e2e import E2E_FLASHCARDS
    from main import app
    from tests.split_patches import patch_flashcards

    sys.modules.pop("agents.function_handlers_e2e", None)  # the import above registered early
    clear_function_handlers()
    with flashcard_agent.override(model=model_for("flashcard")), \
         patch_flashcards("_get_course_documents", return_value=[]), \
         patch_flashcards("_get_weak_concepts", return_value=[]), \
         patch_flashcards("table") as table, \
         patch_flashcards("check_achievements"):
        r = TestClient(app).post("/api/flashcards/generate", json={
            "user_id": "e2e-user", "topic": "Recursion", "count": 5,
        })

    assert r.status_code == 200, r.text
    cards = r.json()["flashcards"]
    assert [{"front": c["front"], "back": c["back"]} for c in cards] == E2E_FLASHCARDS
    assert {c["topic"] for c in cards} == {"Recursion"}
    assert table.return_value.insert.call_count == len(E2E_FLASHCARDS)


def test_showcase_module_registers_a_flashcard_handler_too(monkeypatch):
    """The gallery lane runs function mode with its own handlers module (the
    #484 lesson: the second module is the one that gets missed)."""
    from agents.flashcard import flashcard_agent

    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_showcase")
    sys.modules.pop("agents.function_handlers_showcase", None)
    try:
        with flashcard_agent.override(model=model_for("flashcard")):
            result = flashcard_agent.run_sync("Generate exactly 5 flashcards about recursion.")
        showcase = sys.modules["agents.function_handlers_showcase"]
    finally:
        sys.modules.pop("agents.function_handlers_showcase", None)

    assert [c.model_dump() for c in result.output.cards] == showcase.SHOWCASE_FLASHCARDS


# ── Notetaker agent actions (F5a) ─────────────────────────────────────────
#
# routes/notes.py's summarize / extract-concepts / chat run note_summary,
# note_concepts, and note_chat — all request-path (the route awaits the agent
# and returns its output to the user). Before F5a this module registered
# seven tasks but none of these three, so function mode's dispatch raised
# UnregisteredHandlerError and each route 500'd. These are the boot +
# constants-sync contract tests: note_summary/note_concepts flow through the
# REAL structured output tools, note_chat through a plain-text response.


def test_env_module_registers_note_summary_handler_on_dispatch(e2e_seam):
    """note_summary has a structured output (NoteSummary.summary): a real agent
    run gets the module's fixed summary through the REAL output tool, with no
    handler registered by the test itself."""

    with note_summary_agent.override(model=model_for("note_summary")):
        result = note_summary_agent.run_sync(
            "Title: Recursion\n\nBody:\nA function that calls itself.",
            deps=_deps(),
        )

    from agents.function_handlers_e2e import E2E_NOTE_SUMMARY

    assert result.output.summary == E2E_NOTE_SUMMARY
    assert "note_summary" in providers._FUNCTION_HANDLERS


def test_env_module_registers_note_concepts_handler_on_dispatch(e2e_seam):
    """note_concepts has a structured output (NoteConcepts.concepts, a list of
    Title-Case names, 0–15 entries): the real agent returns the module's fixed
    list through the REAL output tool, and it satisfies that schema bound."""

    with note_concepts_agent.override(model=model_for("note_concepts")):
        result = note_concepts_agent.run_sync(
            "Title: Recursion\n\nBody:\nA function that calls itself.",
            deps=_deps(),
        )

    from agents.function_handlers_e2e import E2E_NOTE_CONCEPTS

    assert result.output.concepts == E2E_NOTE_CONCEPTS
    assert all(isinstance(c, str) and c.strip() for c in result.output.concepts)
    assert len(result.output.concepts) <= 15
    assert "note_concepts" in providers._FUNCTION_HANDLERS


def test_env_module_registers_note_chat_handler_on_dispatch(e2e_seam):
    """note_chat returns plain str, so its handler emits a text ModelResponse
    (like chat_tutor): the real agent run yields the module's fixed reply with
    none of its function tools (read_active_note, ...) fired."""

    with note_chat_agent.override(model=model_for("note_chat")):
        result = note_chat_agent.run_sync("What is a base case?", deps=_deps())

    from agents.function_handlers_e2e import E2E_NOTE_CHAT_REPLY

    assert result.output == E2E_NOTE_CHAT_REPLY
    assert "note_chat" in providers._FUNCTION_HANDLERS


# ── #149 guard: the e2e tutor handler stays tool-free ─────────────────────


# ── Lane pacing (#356) ─────────────────────────────────────────────────────
#
# The env module sets the streamed-replay pacing knob at import, so a streamed
# turn on the lane arrives in paced chunks (a journey that acts mid-stream,
# e.g. learn-loop.spec.ts's session switch, has a window to act in).


def test_env_module_import_sets_stream_pacing(e2e_seam):
    """Importing the module opts the lane into streamed-replay pacing (150ms
    between chunked deltas) so mid-stream journeys have a window to act in.
    In-process tests stay unpaced: the autouse registry reset
    (clear_function_handlers) zeroes the knob again after each case."""

    with note_chat_agent.override(model=model_for("note_chat")):
        note_chat_agent.run_sync("What is recursion?", deps=_deps())

    from agents._providers import function_stream_delay_ms

    assert function_stream_delay_ms() == 150


# ── Check items (learning loop PKG-04) ────────────────────────────────────


def test_env_module_registers_check_items_handler_on_dispatch(e2e_seam):
    """PKG-04: the check_items generator is a REQUEST-PATH agent in function
    mode (the upload hook runs it synchronously there), so it must have a
    handler that passes the real flat output schema and code validation —
    one free and one teachback item for each function-mode upload concept,
    and CHECK_ITEM_MC_MIN_PER_CONCEPT mc_reason items, so a function-mode pass
    leaves no concept below the A37 floor and makes no top-up call."""
    from agents.check_items import check_items_agent
    from learning.checks import validate_draft
    from learning.params import CHECK_ITEM_FORMATS
    with check_items_agent.override(model=model_for("check_items")):
        result = check_items_agent.run_sync("Concepts: Gradient Descent; Learning Rate", deps=_deps())

    from agents.function_handlers_e2e import (
        E2E_CHECK_ITEM_FINAL_ANSWER,
        E2E_CHECK_ITEM_MC_WRONG_KEYS,
        E2E_CHECK_ITEM_MC_WRONG_TEXTS,
        E2E_CHECK_ITEM_OPTIONS,
        E2E_CHECK_ITEM_REFERENCE,
        E2E_CHECK_ITEM_WRONG_KEY,
        E2E_CHECK_ITEM_WRONG_TEXT,
        E2E_DOC_CONCEPTS,
    )
    from learning.checks import WrongReason, common_wrong, lettered_options, repair_draft
    from learning.params import (
        CHECK_ITEM_DIFFICULTIES,
        CHECK_ITEM_MC_MIN_PER_CONCEPT,
        CHECK_ITEM_MC_OPTIONS,
    )

    items = result.output.items
    first = CHECK_ITEM_DIFFICULTIES[0]
    mc_levels = CHECK_ITEM_DIFFICULTIES[:CHECK_ITEM_MC_MIN_PER_CONCEPT]
    assert [(i.concept, i.format, i.difficulty) for i in items] == [
        pair
        for name, _, _ in E2E_DOC_CONCEPTS
        for pair in [
            *((name, fmt, first) for fmt in CHECK_ITEM_FORMATS if fmt != "mc_reason"),
            *((name, "mc_reason", level) for level in mc_levels),
        ]
    ]
    for name, _, _ in E2E_DOC_CONCEPTS:
        mc = [i for i in items if i.concept == name and i.format == "mc_reason"]
        assert len(mc) == CHECK_ITEM_MC_MIN_PER_CONCEPT, "a function-mode pass needs no top-up"
    assert len({i.prompt for i in items}) == len(items), "prompts must differ so hashes differ"
    for i in items:
        assert i.reference_answer == E2E_CHECK_ITEM_REFERENCE
        assert i.answer_kind == "free" and i.stepwise is False
        # A34: every item states its final answer (validate_draft checks it occurs
        # in the reference, not in the prompt, and is the correct option's text)
        assert i.final_answer == E2E_CHECK_ITEM_FINAL_ANSWER
        assert validate_draft(i) == [], validate_draft(i)
        assert repair_draft(i) == (i, []), "the constants need no repair"
    for i in (i for i in items if i.format == "mc_reason"):
        # A37: option objects, no letters — code letters them and places the key
        assert [o.model_dump() for o in i.options] == E2E_CHECK_ITEM_OPTIONS
        assert len(i.options) == CHECK_ITEM_MC_OPTIONS
        (correct,) = [o for o in i.options if o.is_correct]
        assert correct.text == E2E_CHECK_ITEM_FINAL_ANSWER
        assert (correct.misconception_key, correct.misconception_text) == (None, None)
        distractors = [o for o in i.options if not o.is_correct]
        assert [o.misconception_key for o in distractors] == E2E_CHECK_ITEM_MC_WRONG_KEYS
        assert [o.misconception_text for o in distractors] == E2E_CHECK_ITEM_MC_WRONG_TEXTS
        # A37 round 4: each distractor states its own misconception, the item
        # lists none, and code takes its common wrong reasons from the options
        assert i.wrong_keys == [] and i.wrong_texts == []
        assert common_wrong(i) == [
            WrongReason(key=k, text=t)
            for k, t in zip(E2E_CHECK_ITEM_MC_WRONG_KEYS, E2E_CHECK_ITEM_MC_WRONG_TEXTS, strict=True)
        ]
        stored, letter = lettered_options(i, slot_key=b"any server secret")
        assert [o.letter for o in stored if o.wrong_key is None] == [letter]
        assert [o.wrong_key for o in stored if o.wrong_key] == E2E_CHECK_ITEM_MC_WRONG_KEYS
    for i in (i for i in items if i.format != "mc_reason"):
        assert i.options == []
        assert common_wrong(i) == [
            WrongReason(key=E2E_CHECK_ITEM_WRONG_KEY, text=E2E_CHECK_ITEM_WRONG_TEXT)
        ]
    assert "check_items" in providers._FUNCTION_HANDLERS


def test_the_mc_reason_top_up_rides_the_check_items_handler(e2e_seam):
    """A37 (coordinator's ruling, 2026-09-28): the top-up is its own agent on
    the check_items model slot, so function mode answers it with the
    check_items handler — no handler of its own, no UnregisteredHandlerError.
    Code keeps only the concept's mc_reason drafts (check_item_service)."""
    from agents.check_items_topup import check_items_topup_agent
    from agents.function_handlers_e2e import E2E_DOC_CONCEPTS

    with check_items_topup_agent.override(model=model_for("check_items")):
        result = check_items_topup_agent.run_sync("Concept: Gradient Descent", deps=_deps())
    concepts = {i.concept for i in result.output.items}
    assert concepts == {name for name, _, _ in E2E_DOC_CONCEPTS}


def test_env_module_alignment_check_keeps_every_e2e_item_as_drafted(e2e_seam):
    """Spec §13 A119: in function mode the alignment check runs on the upload's
    request path after the drafting call, and an unavailable check stores
    nothing — so the lane registers a handler, and it must leave every item
    the check_items handler drafts exactly as drafted: every criterion asked,
    each item testing the concept it was drafted for. Run through the REAL
    agent, schema, prompt builder, parse and rules."""
    from agents.check_items import check_items_agent
    from agents.check_items_verify import (
        VerifyItem,
        build_verify_prompt,
        check_items_verify_agent,
        verdicts,
    )
    from agents.function_handlers_e2e import (
        E2E_DOC_CONCEPTS,
        E2E_VERIFY_ASKS,
        E2E_VERIFY_WHY,
    )
    from learning.item_alignment import align, concept_key

    with check_items_agent.override(model=model_for("check_items")):
        drafts = check_items_agent.run_sync("Concepts: e2e", deps=_deps()).output.items
    items = [
        VerifyItem(
            str(n),
            d.format,
            d.prompt,
            next((o.text for o in d.options if o.is_correct), None),
            tuple(o.text for o in d.options if not o.is_correct),
            tuple(d.rubric),
        )
        for n, d in enumerate(drafts, start=1)
    ]
    names = [name for name, _, _ in E2E_DOC_CONCEPTS]
    with check_items_verify_agent.override(model=model_for("check_items_verify")):
        out = check_items_verify_agent.run_sync(build_verify_prompt(names, items), deps=_deps()).output
    assert {c.why for c in out.criteria} == {E2E_VERIFY_WHY}
    assert {c.asks for c in out.concepts} == {E2E_VERIFY_ASKS}
    found = verdicts(out)
    scope = {concept_key(n): n for n in names}
    for item, draft in zip(items, drafts, strict=True):
        result = align(len(draft.rubric), concept_key(draft.concept), found[item.id], scope)
        assert result.reject is None and result.flags == (), (draft.concept, draft.format)
        assert result.keep == tuple(range(len(draft.rubric)))
        assert result.concept_key == concept_key(draft.concept)
    assert "check_items_verify" in providers._FUNCTION_HANDLERS


def test_e2e_alignment_handler_answers_none_for_an_unmarked_item(e2e_seam):
    """An item without the E2E marker: the handler cannot tell what it tests,
    so it says none (the check then rejects it) — it never guesses a concept."""
    from agents.check_items_verify import (
        VerifyItem,
        build_verify_prompt,
        check_items_verify_agent,
        verdicts,
    )

    item = VerifyItem("1", "free", "What is a hash table?", None, (), ("Names buckets.", "Names keys."))
    with check_items_verify_agent.override(model=model_for("check_items_verify")):
        out = check_items_verify_agent.run_sync(
            build_verify_prompt(["Hash Table"], [item]), deps=_deps()
        ).output
    assert verdicts(out)["1"].concept == "none"
    assert dict(verdicts(out)["1"].asked) == {"c1": True, "c2": True}


def test_env_module_key_check_verifies_every_e2e_item(e2e_seam):
    """Spec §13 A124: in function mode the key check runs on the upload's
    request path after the alignment check, and an unavailable check stores
    nothing — so the lane registers a handler on the check_items_solve slot,
    and it must agree with the key of every item the check_items handler
    drafts: each is stored VERIFIED, no free-text pair needs the key match, and
    no E2E item is ever held. Run through the REAL agents, schema, prompt
    builder, letters (the server's slot key), parse and comparison rules."""
    from agents.check_items import check_items_agent
    from agents.check_items_solve import (
        SolveItem,
        build_solve_prompt,
        check_items_solve_agent,
        solutions,
    )
    from agents.function_handlers_e2e import E2E_SOLVE_BASIS
    from learning.item_keys import AGREE, compare
    from services.check_item_service import _draft_key_subject

    with check_items_agent.override(model=model_for("check_items")):
        drafts = check_items_agent.run_sync("Concepts: e2e", deps=_deps()).output.items
    subjects = [_draft_key_subject(d) for d in drafts]
    items = [
        SolveItem(str(n), s.format, s.prompt, s.options, s.answer_kind)
        for n, s in enumerate(subjects, start=1)
    ]
    passages = [{"id": "c1", "text": "Gradient descent steps against the gradient."}]
    with check_items_solve_agent.override(model=model_for("check_items_solve")):
        out = check_items_solve_agent.run_sync(build_solve_prompt(passages, items), deps=_deps()).output
    assert {s.basis for s in out.solutions} == {E2E_SOLVE_BASIS}
    found = solutions(out)
    outcomes = [compare(s, found.get(i.id)) for i, s in zip(items, subjects, strict=True)]
    assert outcomes == [AGREE] * len(drafts), list(zip([d.format for d in drafts], outcomes, strict=True))
    assert {d.format for d in drafts} == {"free", "teachback", "mc_reason"}
    assert "check_items_solve" in providers._FUNCTION_HANDLERS


def test_e2e_key_check_handler_never_guesses(e2e_seam):
    """An item without the E2E marker, an option list without the E2E answer
    or a number to compute: the handler cannot tell, so it says unsolvable
    (the item is then held) — never a guess. The key match on the same slot
    agrees only on the same text."""
    from agents.check_items_key_match import (
        MatchItem,
        build_match_prompt,
        check_items_key_match_agent,
        matches,
    )
    from agents.check_items_solve import (
        SolveItem,
        build_solve_prompt,
        check_items_solve_agent,
        solutions,
    )
    from agents.function_handlers_e2e import E2E_MATCH_WHY

    items = [
        SolveItem("1", "free", "What is a hash table?", (), "free"),
        SolveItem("2", "mc_reason", "Pick one.", (("A", "x"), ("B", "y")), "free"),
        SolveItem("3", "free", "[e2e-function-model][Learning Rate][free] 4/5?", (), "numeric"),
    ]
    with check_items_solve_agent.override(model=model_for("check_items_solve")):
        out = check_items_solve_agent.run_sync(build_solve_prompt([], items), deps=_deps()).output
    assert {k: (v.solvable, v.answer) for k, v in solutions(out).items()} == {
        "1": (False, ""),
        "2": (False, ""),
        "3": (False, ""),
    }
    pairs = [MatchItem("1", "Q?", "The Step Size", " the step  size "), MatchItem("2", "Q?", "a", "b")]
    with check_items_key_match_agent.override(model=model_for("check_items_solve")):
        judged = check_items_key_match_agent.run_sync(build_match_prompt(pairs), deps=_deps()).output
    assert {m.why for m in judged.matches} == {E2E_MATCH_WHY}
    assert matches(judged) == {"1": True, "2": False}


# ── Decision seam (learning loop PKG-05b) ─────────────────────────────────


def test_env_module_registers_decision_handler_on_dispatch(e2e_seam):
    """PKG-05b: the decision agent's E2E handler serves BOTH per-run output
    types off the real schema — the token → "yes" / the first OPTION key,
    else "no" / "none" — at the fixed E2E_DECISION_CONFIDENCE."""
    from agents.learning_decision import DecisionPickOutput, build_decision_message, learning_decision_agent
    from agents.function_handlers_e2e import E2E_DECISION_CONFIDENCE, E2E_DECISION_YES_TOKEN

    opts = [("w_loop", "loop"), ("w_speed", "speed")]
    hit = build_decision_message(f"Q {E2E_DECISION_YES_TOKEN}", [("S", "x")], opts)
    miss = build_decision_message("Q", [("S", "x")], opts)
    with learning_decision_agent.override(model=model_for("learning_decision")):
        picks = [
            learning_decision_agent.run_sync(m, deps=_deps(), output_type=DecisionPickOutput).output
            for m in (hit, miss)
        ]
        yes, no = (learning_decision_agent.run_sync(m, deps=_deps()).output for m in (hit, miss))
    assert [p.choice for p in picks] == ["w_loop", "none"]
    assert (yes.answer, no.answer) == ("yes", "no")
    assert yes.confidence == picks[1].confidence == E2E_DECISION_CONFIDENCE
    # On the request path: the loop's check tool (agents/tools/check.py) grades
    # through services/learning_decisions.py, which runs this agent (e.g.
    # match_wrong_reason without a prior grade), so the E2E lane needs it.
    assert "learning_decision" in providers._FUNCTION_HANDLERS


def test_env_module_serves_session_close(e2e_seam):
    """PKG-09: the close agent is on the request path (POST /api/learn/loop/close
    and the loop end_session), so the E2E lane needs its handler."""
    from agents.session_close import session_close_agent

    with session_close_agent.override(model=model_for("session_close")):
        result = session_close_agent.run_sync("close this session", deps=_deps())

    from agents.function_handlers_e2e import (
        E2E_CLOSE_IF_THEN,
        E2E_CLOSE_MISCONCEPTIONS,
        E2E_CLOSE_SELF_EVAL,
        E2E_CLOSE_SUMMARY,
    )

    assert result.output.summary == E2E_CLOSE_SUMMARY
    assert result.output.self_eval_prompt == E2E_CLOSE_SELF_EVAL
    assert result.output.if_then_plan == E2E_CLOSE_IF_THEN
    assert result.output.open_misconception_keys == E2E_CLOSE_MISCONCEPTIONS
    assert E2E_CLOSE_IF_THEN.startswith("If ") and ", then " in E2E_CLOSE_IF_THEN
    assert E2E_CLOSE_SELF_EVAL.endswith("?") and E2E_CLOSE_SELF_EVAL.count("?") == 1


# ── PKG-10: the misconception path on the E2E lane ─────────────────────────


def test_e2e_grader_wrong_reason_token_matches_the_first_listed_key(e2e_seam):
    """PKG-10 wires decisions.match_wrong_reason on the request path (with the
    grader's result as `prior`, so no decision-agent run). The E2E lane makes
    the matched key deterministic: an answer holding
    E2E_GRADER_WRONG_REASON_TOKEN is graded wrong with the item's FIRST listed
    common wrong reason matched; two such answers on two isomorphs of one
    concept are a misconception (PKG-13's journey types the token)."""
    import asyncio
    from unittest.mock import patch

    from agents.grader import grader_agent
    from agents.tools.check import CheckAnswer, grade_answer
    from learning.misconceptions import confront_of
    from learning.policy import LoopState
    from services import learning_decisions as decisions

    from agents.function_handlers_e2e import (
        E2E_GRADER_CORRECT_TOKEN,
        E2E_GRADER_WRONG_REASON_TOKEN,
    )
    from tests.test_learning_check_tool import _item
    from learning.checks import WrongReason

    wrong = [WrongReason(key="w_loop", text="loops"), WrongReason(key="w_speed", text="speed")]
    items = [
        _item(id=f"ci-{qh}", question_hash=qh, difficulty=2, common_wrong=wrong)
        for qh in ("h1", "h2")
    ]
    deps = SaplingDeps(
        user_id="e2e-user",
        course_id="e2e-course",
        supabase=None,
        request_id="e2e-req",
        session_id="e2e-session",
        loop_state=LoopState().to_json(),
    )
    with (
        grader_agent.override(model=model_for("grader")),
        patch("learning.misconceptions.record", side_effect=AssertionError("route-only")),
        patch.object(decisions, "_run_decision") as run,
    ):
        outs = [
            asyncio.run(
                grade_answer(
                    it,
                    CheckAnswer(
                        question_hash=it.question_hash,
                        answer_text=f"{E2E_GRADER_WRONG_REASON_TOKEN}: it just loops",
                    ),
                    deps=deps,
                    node_id="n1",
                )
            )
            for it in items
        ]
        right = asyncio.run(
            grade_answer(
                items[0],
                CheckAnswer(question_hash="h1", answer_text=f"{E2E_GRADER_CORRECT_TOKEN} stops"),
                deps=deps,
                node_id="n2",
            )
        )
    run.assert_not_called()
    assert [(o.correct, o.wrong_key, o.verdict) for o in outs] == [
        (False, "w_loop", "unknown"),
        (False, "w_loop", "misconception"),
    ]
    assert outs[0].diagnosis["record"] is None
    assert outs[1].diagnosis["record"] == {
        "node_id": "n1",
        "check_item_id": "ci-h2",
        "wrong_key": "w_loop",
    }
    assert confront_of(deps.loop_state)["wrong_key"] == "w_loop"
    assert right.correct is True and right.wrong_key is None and right.matched_wrong_key is None


# ── Learning loop, PKG-13: the phase-aware loop_tutor handler ──────────────
#
# The loop_tutor handler answers by PHASE so frontend/e2e/learn-loop.spec.ts
# can tell a hint turn from a feedback turn from a teach turn. It reads the
# phase off THIS run's user prompt — the prefix routes/learn_loop.py assembles
# with agents.loop_tutor.phase_prefix — never off the history, where an earlier
# turn's prefix would answer a later teach turn with the hint reply. The
# pattern values are copied from agents/loop_tutor.py's phase rules, so a
# prompt rewrite that drops them fails these tests, not the browser lane.

#: (phase, ceiling, answer_released, verdict) — one real prefix per model phase.
_LOOP_PHASE_CASES = {
    "teach": ("teach", 1, False, None),
    "hint": ("hint", 1, False, None),
    "feedback": ("feedback", 6, True, "not_yet"),
}


def _loop_turn_message(phase_key: str, student_text: str = "help me") -> tuple[str, object]:
    """The user message a real loop run carries for `phase_key`, and its limits."""
    from agents.loop_tutor import assemble_turn_message, new_nonce, phase_prefix
    from learning.turn_shape import clamp_model_ceiling, turn_limits

    phase, ceiling, released, verdict = _LOOP_PHASE_CASES[phase_key]
    prefix = phase_prefix(
        phase=phase,
        band="novice",
        ceiling=ceiling,
        item_prompt=None if phase == "teach" else "[e2e-loop] A seeded check item.",
        item_format=None if phase == "teach" else "free",
        answer_released=released,
        verdict=verdict,
    )
    message = assemble_turn_message(
        prefix=prefix, blocks=[], nonce=new_nonce(), student_text=student_text
    )
    return message, turn_limits(phase, clamp_model_ceiling(ceiling, released), released)


def _loop_turn_for(phase_key: str) -> dict:
    import agents.function_handlers_e2e as m

    return {
        "teach": m.E2E_LOOP_TUTOR_TURN,
        "hint": m.E2E_LOOP_HINT_TURN,
        "feedback": m.E2E_LOOP_FEEDBACK_TURN,
    }[phase_key]


@pytest.mark.parametrize(
    "phase_key,slot",
    [("teach", "loop_tutor"), ("hint", "loop_tutor_deep"), ("feedback", "loop_tutor_lite")],
)
def test_loop_tutor_handler_answers_by_phase_on_every_tier_slot(e2e_seam, slot, phase_key):
    """Spec §13 A15: code picks the tier slot per run (feedback after a correct
    answer runs on loop_tutor_lite), so the scripted reply depends on the PHASE
    of the real prefix, never on the slot — and no turn burns an output retry.
    One slot per phase: the module registers one handler for all three slots."""
    from agents.loop_tutor import loop_tutor_agent
    from learning.turn_shape import render_turn

    message, limits = _loop_turn_message(phase_key)
    deps = _deps()
    deps.loop_turn = limits
    result = loop_tutor_agent.run_sync(message, deps=deps, model=model_for(slot))
    turn = _loop_turn_for(phase_key)
    assert result.output == turn
    assert result.usage().requests == 1  # no output retry
    assert not deps.pending_evidence  # no tool call

    import agents.function_handlers_e2e as m

    reply = {
        "teach": m.E2E_LOOP_TUTOR_REPLY,
        "hint": m.E2E_LOOP_HINT_REPLY,
        "feedback": m.E2E_LOOP_FEEDBACK_REPLY,
    }[phase_key]
    assert render_turn(result.output) == reply


def test_loop_tutor_handler_reads_this_runs_prompt_not_the_history(e2e_seam):
    """A teach turn after a hint turn carries the hint prefix in its HISTORY;
    the handler must still answer it with the teach reply."""
    from pydantic_ai.messages import ModelRequest, ModelResponse, TextPart, UserPromptPart

    from agents.function_handlers_e2e import E2E_LOOP_HINT_REPLY, E2E_LOOP_TUTOR_TURN
    from agents.loop_tutor import loop_tutor_agent

    hint_message, _ = _loop_turn_message("hint")
    teach_message, limits = _loop_turn_message("teach")
    history = [
        ModelRequest(parts=[UserPromptPart(content=hint_message)]),
        ModelResponse(parts=[TextPart(content=E2E_LOOP_HINT_REPLY)]),
    ]
    deps = _deps()
    deps.loop_turn = limits
    result = loop_tutor_agent.run_sync(
        teach_message, deps=deps, model=model_for("loop_tutor"), message_history=history
    )
    assert result.output == E2E_LOOP_TUTOR_TURN


def test_loop_phase_patterns_are_real_and_unique_phase_prompt_text():
    """Each pattern is verbatim prompt source, appears in its own phase's real
    prefix, and in no other phase's prefix nor the system prompt — so it can
    neither be invented nor misfire."""
    import pathlib

    from agents.function_handlers_e2e import E2E_LOOP_PHASE_PATTERNS
    from agents.loop_tutor import _LOOP_SYSTEM_PROMPT, LOOP_OUTPUT_TEMPLATE

    src = (pathlib.Path(__file__).resolve().parents[1] / "agents" / "loop_tutor.py").read_text()
    assert set(E2E_LOOP_PHASE_PATTERNS) == {"hint", "feedback"}
    for phase, pattern in E2E_LOOP_PHASE_PATTERNS.items():
        assert len(pattern) >= 12, (phase, pattern)
        assert pattern in src, f"{phase!r} pattern {pattern!r} is not in agents/loop_tutor.py"
        assert pattern not in _LOOP_SYSTEM_PROMPT + LOOP_OUTPUT_TEMPLATE
        for other in _LOOP_PHASE_CASES:
            message, _ = _loop_turn_message(other)
            assert (pattern in message) == (other == phase), (phase, other)


def _answer_check_message(student_text: str) -> tuple[str, object]:
    """The user message of a real answer-check teach turn (spec §13 A121: the
    `loop_tutor_v2` variant, the only one with an [ANSWER CHECK] line)."""
    from agents.loop_tutor import assemble_turn_message, new_nonce, phase_prefix
    from learning.turn_shape import turn_limits

    prefix = phase_prefix(
        phase="teach",
        band="develop",
        ceiling=3,
        v2=True,
        poses_check=True,
        answer_check=True,
    )
    message = assemble_turn_message(
        prefix=prefix, blocks=[], nonce=new_nonce(), student_text=student_text
    )
    return message, turn_limits(
        "teach", 3, False, question=False, answer_check=True, v2=True
    )


def test_loop_answer_check_pattern_is_real_and_unique_prompt_text():
    """Spec §13 A121: the handler tells an answer-check turn by a verbatim piece
    of agents/loop_tutor.py::ANSWER_CHECK_LINE that only an answer-check prefix
    carries — never the system prompt or the output template (which name the
    line), never another phase's prefix."""
    from agents.function_handlers_e2e import E2E_LOOP_ANSWER_CHECK_PATTERN
    from agents.loop_tutor import (
        ANSWER_CHECK_LINE,
        LOOP_OUTPUT_TEMPLATE,
        LOOP_V2_OUTPUT_TEMPLATE,
        V2_INSTRUCTIONS,
        _LOOP_SYSTEM_PROMPT,
    )

    assert E2E_LOOP_ANSWER_CHECK_PATTERN in ANSWER_CHECK_LINE
    for instructions in (
        _LOOP_SYSTEM_PROMPT,
        LOOP_OUTPUT_TEMPLATE,
        V2_INSTRUCTIONS,
        LOOP_V2_OUTPUT_TEMPLATE,
    ):
        assert E2E_LOOP_ANSWER_CHECK_PATTERN not in instructions
    message, _ = _answer_check_message("slot 8")
    assert E2E_LOOP_ANSWER_CHECK_PATTERN in message
    for phase_key in _LOOP_PHASE_CASES:
        other, _ = _loop_turn_message(phase_key)
        assert E2E_LOOP_ANSWER_CHECK_PATTERN not in other, phase_key


def test_a_v2_plan_focus_never_steers_the_seams_phase_patterns():
    """Spec §13 A121 (v2): every teach turn carries a [PLAN FOCUS] line; none of
    its wordings may contain a pattern the seam picks a scripted turn by, or a
    flag-on teach turn would be answered as a hint, feedback or answer check."""
    from agents.function_handlers_e2e import E2E_LOOP_ANSWER_CHECK_PATTERN, E2E_LOOP_PHASE_PATTERNS
    from agents.loop_tutor import PLAN_FOCUS_REASONS, plan_focus_block, plan_focus_line

    patterns = [E2E_LOOP_ANSWER_CHECK_PATTERN, *E2E_LOOP_PHASE_PATTERNS.values()]
    for reason in PLAN_FOCUS_REASONS:
        text = plan_focus_line(reason) + plan_focus_block("Recursion")
        assert not [p for p in patterns if p in text], reason


def test_loop_tutor_handler_judges_a_reply_by_the_chat_answer_token(e2e_seam):
    """A reply carrying E2E_LOOP_CHAT_ANSWER_TOKEN is judged correct, any other
    reply not_an_answer (a follow-up question — the quiz sheet's), and the turn
    passes the answer-check validator with no retry. The slot does not matter:
    the module registers one handler for all three."""
    import agents.function_handlers_e2e as m
    from agents.loop_tutor import loop_tutor_agent, variant_run_args

    for text, want in (
        (f"working: {m.E2E_LOOP_CHAT_ANSWER_TOKEN}", m.E2E_LOOP_ANSWER_TURN),
        ("Can you give me one more example?", m.E2E_LOOP_NOT_AN_ANSWER_TURN),
    ):
        message, limits = _answer_check_message(text)
        deps = _deps()
        deps.loop_turn = limits
        result = loop_tutor_agent.run_sync(
            message, deps=deps, model=model_for("loop_tutor"), **variant_run_args(True)
        )
        assert result.output == want
        assert result.usage().requests == 1  # no output retry
    assert m.E2E_LOOP_CHAT_ANSWER_TOKEN != m.E2E_GRADER_CORRECT_TOKEN, (
        "the journey's chat answer must never read as a graded check answer"
    )


def test_loop_turn_constants_are_valid_turns_at_the_tightest_limits():
    """Every scripted loop turn passes the output validator — shape, control
    tags, LaTeX and the below-H4 invented-math provenance check — at H0 (a
    one-sentence body), with nothing given, so the served path never retries."""
    from agents.function_handlers_e2e import (
        E2E_LOOP_FEEDBACK_TURN,
        E2E_LOOP_HINT_TURN,
        E2E_LOOP_TUTOR_TURN,
    )
    from learning.turn_shape import turn_limits, validate_turn

    for phase, turn in (
        ("teach", E2E_LOOP_TUTOR_TURN),
        ("hint", E2E_LOOP_HINT_TURN),
        ("feedback", E2E_LOOP_FEEDBACK_TURN),
    ):
        for ceiling in (0, 1, 2, 3):
            assert validate_turn(turn, turn_limits(phase, ceiling, False), source="") == [], (
                phase,
                ceiling,
            )
    # spec §13 A121: the answer-check turns, as a turn that also poses a check
    from agents.function_handlers_e2e import E2E_LOOP_ANSWER_TURN, E2E_LOOP_NOT_AN_ANSWER_TURN

    for turn in (E2E_LOOP_ANSWER_TURN, E2E_LOOP_NOT_AN_ANSWER_TURN):
        for ceiling in (0, 1, 2, 3):
            for question in (True, False):
                limits = turn_limits(
                    "teach", ceiling, False, question=question, answer_check=True, v2=True
                )
                assert validate_turn(turn, limits, source="") == [], (ceiling, question)


def test_loop_constants_do_not_state_a_seeded_answer():
    """A hint or feedback reply carrying the grader's correct token would let the
    journey pass a check it never answered; one carrying the seeded items' final
    answer (or a 6-gram of their reference) would be a real leak."""
    import agents.function_handlers_e2e as m
    from learning.checks import answer_run, find_runs
    from learning.params import LEAK_NGRAM

    texts = (
        m.E2E_LOOP_TUTOR_REPLY,
        m.E2E_LOOP_HINT_REPLY,
        m.E2E_LOOP_FEEDBACK_REPLY,
        m.E2E_LOOP_PROBE_PROMPT,
        # spec §13 A121
        m.E2E_LOOP_CHECK_POSING_REPLY,
        m.E2E_LOOP_ANSWER_REPLY,
        m.E2E_LOOP_PROBE_OPENER,
        m.E2E_LOOP_PLAN_OPENER,
    )
    reference = answer_run(m.E2E_LOOP_REFERENCE)
    grams = {reference[i : i + LEAK_NGRAM] for i in range(len(reference) - LEAK_NGRAM + 1)}
    for text in texts:
        run = answer_run(text)
        assert m.E2E_GRADER_CORRECT_TOKEN not in text
        assert m.E2E_GRADER_WRONG_REASON_TOKEN not in text
        assert m.E2E_GRADER_UNSURE_TOKEN not in text  # #866 K16
        assert not find_runs(run, answer_run(m.E2E_LOOP_FINAL_ANSWER)), text
        assert not {run[i : i + LEAK_NGRAM] for i in range(len(run) - LEAK_NGRAM + 1)} & grams
    # A34: the final answer is copied verbatim from the reference and absent from the prompt.
    assert m.E2E_LOOP_FINAL_ANSWER in m.E2E_LOOP_REFERENCE
    assert not find_runs(answer_run(m.E2E_LOOP_PROBE_PROMPT), answer_run(m.E2E_LOOP_FINAL_ANSWER))
    # The E2E grader grades on the token anywhere in its message, which quotes the
    # reference and the prompt: a token there would grade EVERY answer correct.
    assert m.E2E_GRADER_CORRECT_TOKEN not in m.E2E_LOOP_REFERENCE
    assert m.E2E_LOOP_PROBE_PROMPT.startswith("[e2e-loop]")


def test_loop_turn_body_and_question_survive_the_served_path_at_the_journeys_rung():
    """frontend/e2e/learn-loop.spec.ts asserts the model-written body and question
    of the hint (H1) and correct-verdict feedback turns: at H0/H1 the route serves
    the KEY IDEA from code (services.loop.served.served_render), so the journey pins
    the two fields that reach the student verbatim."""
    import agents.function_handlers_e2e as m
    from learning.ladder import Rung
    from services.loop.served import served_render

    for phase, turn, body, question, verdict in (
        ("hint", m.E2E_LOOP_HINT_TURN, m.E2E_LOOP_HINT_BODY, m.E2E_LOOP_HINT_QUESTION, None),
        (
            "feedback",
            m.E2E_LOOP_FEEDBACK_TURN,
            m.E2E_LOOP_FEEDBACK_BODY,
            m.E2E_LOOP_FEEDBACK_QUESTION,
            "correct",
        ),
    ):
        assert (turn["body"], turn["question"]) == (body, question)
        for rung in (Rung.H0, Rung.H1):
            served = served_render(turn, phase=phase, rung=rung, verdict=verdict)
            assert body in served and question in served


# ── PKG-14b (spec §11.4): the lane-aware support constants ──────────────────
#
# The quiz "Ask about this" sheet asserts E2E_LOOP_TUTOR_REPLY, through frontend/e2e/support/
# quiz.ts (re-exported by support/quizStack.ts). inv_13a's sync scan reads the
# support modules too since Z48; these pins also hold quizStack.ts's copy.

_SUPPORT_CONST_RX = r'export const (TUTOR_REPLY|LOOP_TUTOR_REPLY) =\s*((?:"(?:[^"\\]|\\.)*"\s*\+?\s*)+);'


def _ts_consts(rel: str) -> dict:
    import json
    import pathlib
    import re

    src = (pathlib.Path(__file__).resolve().parents[2] / rel).read_text()
    return {
        name: "".join(json.loads(piece) for piece in re.findall(r'"(?:[^"\\]|\\.)*"', expr))
        for name, expr in re.findall(_SUPPORT_CONST_RX, src)
    }


def test_support_ask_panel_constants_match_the_handlers():
    import sys

    import agents._providers as providers

    providers.clear_function_handlers()
    sys.modules.pop("agents.function_handlers_e2e", None)
    try:
        import agents.function_handlers_e2e as handlers

        quiz = _ts_consts("frontend/e2e/support/quiz.ts")
        assert quiz["LOOP_TUTOR_REPLY"] == handlers.E2E_LOOP_TUTOR_REPLY
        stack = _ts_consts("frontend/e2e/support/quizStack.ts")
        if "LOOP_TUTOR_REPLY" in stack:
            assert stack["LOOP_TUTOR_REPLY"] == handlers.E2E_LOOP_TUTOR_REPLY
    finally:
        providers.clear_function_handlers()
        sys.modules.pop("agents.function_handlers_e2e", None)


# ── Typed decision seam / tutor router (#640, ADR 0027) ───────────────────
#
# Function mode turns the decision seam on automatically, and the tutor router
# calls it on every chat turn — so the E2E module registers a `decision`
# handler. Its answers must (a) validate against the real DecisionOutput
# schema, (b) cover every router key, and (c) sit above the default floor so
# the lane exercises the applied-answer path, not the defaults path.


def _run_router_decision():
    import asyncio

    from agents.decision import decision_agent
    from services import decisions, tutor_router

    with decision_agent.override(model=model_for("decision")):
        return asyncio.run(decisions.decide(
            tutor_router.build_state("What is recursion?", []),
            tutor_router.QUESTIONS, feature=tutor_router.FEATURE,
            # What the router runs in function mode with the flag on.
            backend=decisions.JEV,
        ))


def test_env_module_decision_handler_answers_every_router_key(e2e_seam):
    result = _run_router_decision()

    from agents.function_handlers_e2e import E2E_DECISION_ANSWERS
    from services import tutor_router

    assert result.backend == "function"
    assert {a["key"] for a in E2E_DECISION_ANSWERS} == {q.key for q in tutor_router.QUESTIONS}
    assert not any(a.defaulted for a in result.answers.values()), result.answers
    assert result.value("complexity") == "medium"
    assert result.value("needs_retrieval") is True


def test_flashcard_set_suggest_runs_on_the_decision_handler_in_function_mode(e2e_seam, monkeypatch):
    """Describe-a-set (services/flashcards/suggest.py) asks the same seam about
    its own keys (c0, c1, ...), which the scripted answers do not cover: each
    falls to its safe default (not included). So the lane gets the concepts
    the description NAMES, from the `function` backend, and never an error or
    a live model."""
    import asyncio

    from agents.decision import decision_agent
    from services.flashcards import suggest

    class _Graph:
        async def aselect(self, *_a, **_k):
            return [{"concept_name": "Recursion", "course_id": "c1"},
                    {"concept_name": "Pointers and Memory", "course_id": "c1"}]

    async def allow(*_a, **_k):
        return None

    monkeypatch.setattr(suggest, "table", lambda name: _Graph())
    monkeypatch.setattr(suggest, "acheck_rate_limit", allow)
    with decision_agent.override(model=model_for("decision")):
        out = asyncio.run(suggest.suggest_flashcard_set("u1", "recursion for the midterm"))

    assert out["backend"] == "function" and out["considered"] == 2
    assert out["concepts"] == [
        {"name": "Recursion", "course_id": "c1", "source": "named", "confidence": 1.0},
    ]


def test_showcase_module_decision_handler_answers_every_router_key(monkeypatch):
    """The gallery lane runs function mode too, so its handlers module needs
    the same registration (the #484 lesson: a second handlers module is the
    one that gets missed)."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_showcase")
    sys.modules.pop("agents.function_handlers_showcase", None)
    try:
        result = _run_router_decision()
        showcase = sys.modules["agents.function_handlers_showcase"]
    finally:
        sys.modules.pop("agents.function_handlers_showcase", None)

    assert result.backend == "function"
    assert not any(a.defaulted for a in result.answers.values()), result.answers
    # ONE list shared through the side-effect-free fixtures module, not a
    # hand-copied literal that can drift from the E2E module's.
    import inspect

    from agents._decision_fixtures import DECISION_ANSWERS

    assert "DECISION_ANSWERS" in inspect.getsource(showcase)
    assert "needs_retrieval" not in inspect.getsource(showcase)
    assert result.value("complexity") == next(
        a["value"] for a in DECISION_ANSWERS if a["key"] == "complexity")


def test_e2e_decision_answers_are_the_shared_fixture():
    import ast
    from pathlib import Path

    from agents._decision_fixtures import DECISION_ANSWERS

    src = Path(__file__).resolve().parents[1] / "agents" / "function_handlers_e2e.py"
    tree = ast.parse(src.read_text(encoding="utf-8"))
    (assign,) = [n for n in tree.body if isinstance(n, ast.Assign)
                 and any(getattr(t, "id", None) == "E2E_DECISION_ANSWERS" for t in n.targets)]
    assert isinstance(assign.value, ast.Name) and assign.value.id == "DECISION_ANSWERS", (
        "E2E_DECISION_ANSWERS must alias the shared fixture, not copy it")
    assert {a["key"] for a in DECISION_ANSWERS} == {
        "needs_retrieval", "needs_rewrite", "complexity",
        "is_graded_work_request", "injection_attempt",
    }


# ── Topic checklist (#716) ────────────────────────────────────────────────
#
# routes/topic_checklist.py's POST .../refresh runs topic_checklist_agent on
# the request path (run_agent_sync inside the sync route), so it is
# registered. frontend/e2e/topic-checklist.spec.ts asserts the "Recursion"
# topic this handler emits; the handler cites source ids taken from the
# request, so the agent's real reference validator (and the service's
# validate_evidence) run on its output rather than being bypassed.


def test_topic_checklist_handler_cites_request_evidence(e2e_seam):
    import json

    from agents.topic_checklist import topic_checklist_agent
    from services.topic_checklist_service import validate_evidence

    payload = {
        "course": {"code": "CS101", "name": "Intro to CS"},
        "sources": [
            {"id": "concept:n1", "label": "Tracked course concept", "text": "Recursion"},
            {"id": "concept:n2", "label": "Tracked course concept", "text": "Variables and Types"},
            {"id": "document:d1", "label": "notes.pdf", "text": "Unrelated text"},
        ],
        "assessments": [],
        "concepts": [{"id": "n1", "name": "Recursion"}, {"id": "n2", "name": "Variables and Types"}],
        "existing_topic_names": [],
    }
    with topic_checklist_agent.override(model=model_for("topic_checklist")):
        result = topic_checklist_agent.run_sync(json.dumps(payload), deps=payload)

    topics = result.output.topics
    assert [t.name for t in topics] == ["Recursion", "Variables and Types"]
    assert [t.source_ids for t in topics] == [["concept:n1"], ["concept:n2"]]
    # The outline links its topics to the graph by the ids it was given.
    assert [t.concept_ids for t in topics] == [["n1"], ["n2"]]
    validate_evidence(result.output, payload)
    assert "topic_checklist" in providers._FUNCTION_HANDLERS


# ── Study guide (redesign) ────────────────────────────────────────────────
#
# services/study_guides runs three agents on the one `study_guide` task: the
# structured outline, the text section writer and the text block rewriter. One
# handler answers all three, and frontend/e2e's study-guide journey reads the
# result, so the constants must stay valid against the real outline schema and
# the real markup parser.


def test_study_guide_outline_agent_gets_the_scripted_outline(e2e_seam):
    from agents.study_guide import study_guide_outline_agent

    with study_guide_outline_agent.override(model=model_for("study_guide")):
        result = study_guide_outline_agent.run_sync("SCOPE: Midterm Exam", deps=_deps())

    from agents.function_handlers_e2e import E2E_STUDY_GUIDE_OUTLINE

    # Through the REAL output tool, so GuideOutline validated the constant.
    assert result.output.model_dump() == E2E_STUDY_GUIDE_OUTLINE
    assert len(result.output.sections) == 3
    assert len(result.output.takeaways) == 3
    assert "study_guide" in providers._FUNCTION_HANDLERS


def test_study_guide_outline_concepts_are_the_rich_seeds_cs101_nodes():
    """Each section's concept must be a graph node the rich seed gives
    rich-user-active in CS101, or the server finds no mastery for it and
    clears it (services/study_guides/verify.py)."""
    from agents.function_handlers_e2e import E2E_STUDY_GUIDE_OUTLINE
    from db import seed_local_rich as seed

    seeded = {name for _, name, _ in seed._GRAPH_NODES[seed.COURSE_CS]}
    concepts = [section["concept"] for section in E2E_STUDY_GUIDE_OUTLINE["sections"]]

    assert concepts == ["Recursion", "Control Flow", "Variables and Types"]
    assert set(concepts) <= seeded


def test_study_guide_section_agent_gets_the_scripted_section(e2e_seam):
    from agents.study_guide import study_guide_section_agent

    with study_guide_section_agent.override(model=model_for("study_guide")):
        result = study_guide_section_agent.run_sync("SECTION: Recursion", deps=_deps())

    from agents.function_handlers_e2e import E2E_STUDY_GUIDE_SECTION_TEXT

    assert result.output == E2E_STUDY_GUIDE_SECTION_TEXT


def _rewrite(block_text: str) -> str:
    """The block agent's reply, through the seam, to the message
    services/study_guides/prompts.py writes for `block_text`."""
    from agents.study_guide import study_guide_block_agent
    from models.study_guide import GuideContent, Section
    from services.study_guides import prompts

    section = Section(id="s1", title="Recursion", one_line="A function calls itself.")
    brief = prompts.Brief(
        scope_kind="course", scope_label="Whole course", goal="review", depth="standard",
        sources=[], concepts=[], tiers={}, mistakes=[],
    )
    message = prompts.block_message(
        brief, GuideContent(title="Recursion", sections=[section]), section,
        block_text=block_text, why=prompts.REWRITE_ASKED,
    )
    with study_guide_block_agent.override(model=model_for("study_guide")):
        return study_guide_block_agent.run_sync(message, deps=_deps()).output


def test_study_guide_block_agent_gets_the_scripted_block(e2e_seam):
    """Both text agents share the task; only the block agent's message carries
    BLOCK_REWRITE_MARKER, and that is what picks the reply."""
    from agents.function_handlers_e2e import (
        _E2E_STUDY_GUIDE_BLOCKS,
        E2E_STUDY_GUIDE_BLOCK_TEXT,
    )
    from services.study_guides.markup import parse_block

    output = _rewrite(json.dumps(_E2E_STUDY_GUIDE_BLOCKS["key_terms"]))

    # Byte for byte: the journey asserts this title and these terms.
    assert output == E2E_STUDY_GUIDE_BLOCK_TEXT
    block = parse_block(output, block_id="s1-i6", sources={})
    assert block is not None and block.type == "key_terms"
    assert block.title == "Key terms, rewritten"
    # A regenerate has to be visible: not the section body's own key terms.
    assert block.title != _E2E_STUDY_GUIDE_BLOCKS["key_terms"]["title"]


@pytest.mark.parametrize("kind", ["formula", "worked_example", "comparison", "concept_map"])
def test_study_guide_block_rewrite_answers_with_the_type_it_was_asked_for(e2e_seam, kind):
    """The route refuses a rewrite of another type (502), so regenerating any
    block of the E2E section has to get its own type back, visibly changed."""
    from agents.function_handlers_e2e import _E2E_STUDY_GUIDE_BLOCKS
    from services.study_guides.markup import parse_block

    written = _E2E_STUDY_GUIDE_BLOCKS[kind]
    name = "name" if kind == "formula" else "title"

    output = _rewrite(json.dumps(written))

    block = parse_block(output, block_id="s1-i2", sources={"S1": "document:d1"})
    assert block is not None and block.type == kind
    assert getattr(block, name) == f"{written[name]}, rewritten"
    again = parse_block(json.dumps(written), block_id="s1-i2", sources={"S1": "document:d1"})
    assert block.model_dump(exclude={name}) == again.model_dump(exclude={name})


@pytest.mark.parametrize(
    "block_text",
    [
        '{"type": "chart", "title": "A chart the section body never has"}',
        '{"type": "mistakes", "title": "Nor this"}',
        '{"type": "check", "question": "Never regenerated"}',
        "{}",
    ],
)
def test_study_guide_block_rewrite_falls_back_to_key_terms(e2e_seam, block_text):
    from agents.function_handlers_e2e import E2E_STUDY_GUIDE_BLOCK_TEXT

    assert _rewrite(block_text) == E2E_STUDY_GUIDE_BLOCK_TEXT


def test_study_guide_block_rewrite_reads_the_type_of_a_block_that_is_not_json(e2e_seam):
    """A rejected block reaches the rewriter as the model wrote it."""
    output = _rewrite('{"type": "formula", "name": "Cut off')

    assert '"type": "formula"' in output and ", rewritten" in output


def test_study_guide_section_constant_parses_into_the_journeys_blocks():
    """The body the Playwright journey reads: two passages and six blocks, no
    reject (so generation never needs the block agent), the first passage
    summarised and cited, and a check the journey can answer."""
    from agents.function_handlers_e2e import (
        E2E_STUDY_GUIDE_OUTLINE,
        E2E_STUDY_GUIDE_SECTION_TEXT,
    )
    from services.study_guides.markup import parse_section

    parsed = parse_section(
        E2E_STUDY_GUIDE_SECTION_TEXT, section_id="s2", sources={"S1": "document:d1"}
    )

    assert parsed.rejected == []
    assert [item.type for item in parsed.items] == [
        "prose",
        "formula",
        "worked_example",
        "prose",
        "comparison",
        "key_terms",
        "concept_map",
        "check",
    ]
    assert [item.id for item in parsed.items] == [f"s2-i{n}" for n in range(1, 9)]

    first, formula, _, second, _, _, concept_map, check = parsed.items
    assert first.summary and second.summary is None
    # The reader draws a summary as plain text: no marks, no math.
    assert "**" not in first.summary and "$" not in first.summary
    assert first.paragraphs[0].citations == ["document:d1"]
    assert "[S1]" not in first.paragraphs[0].text
    assert "**base case**" in first.paragraphs[0].text
    assert formula.source_id == "document:d1"

    concepts = {section["concept"] for section in E2E_STUDY_GUIDE_OUTLINE["sections"]}
    assert {node.concept for node in concept_map.nodes} <= concepts
    assert check.concept in concepts
    assert [option.id for option in check.options] == ["a", "b", "c"]
    assert check.correct_id == "b"
    assert check.explain_correct and check.explain_incorrect


# ── The Tutor's lesson artifacts (§13 A154) ─────────────────────────────────
#
# One text agent (task "tutor_artifact") writes every kind; the handler reads
# the kind off the task line and answers with that kind's fixed artifact,
# which must pass the real output validator (models/tutor_artifact.py).


@pytest.mark.parametrize("kind", ["example", "trace", "diagram", "sheet"])
def test_tutor_artifact_handler_answers_each_kind_with_a_valid_artifact(e2e_seam, kind):
    from agents.function_handlers_e2e import E2E_TUTOR_ARTIFACTS
    from agents.tutor_artifact import KIND_SPECS, ArtifactDeps, tutor_artifact_agent
    from models.tutor_artifact import parse_artifact

    with tutor_artifact_agent.override(model=model_for("tutor_artifact")):
        result = tutor_artifact_agent.run_sync(f"TASK: make {KIND_SPECS[kind]}", deps=ArtifactDeps(kind=kind, topic="t"))
    title, _body = parse_artifact(kind, result.output, fallback_title="t")
    assert title == E2E_TUTOR_ARTIFACTS[kind]["title"]
    assert title.startswith("[e2e-function-model] ")
    assert "tutor_artifact" in providers._FUNCTION_HANDLERS


# ── Artifacts asked for in a chat (docs/design/tutor-artifacts-in-chat.md) ────
#
# The chooser (task "artifact_request") answers by fixed trigger phrases in the
# STUDENT'S message only (the task text names every component), through the
# agent's real output schema; the made component then runs its real maker on
# the tutor_artifact / flashcard handlers above.


@pytest.mark.parametrize(("message", "kind", "topic"), [
    ("Make me a cheat sheet on Gradient Descent.", "sheet", "Gradient Descent"),
    ("flashcards for Learning Rate", "flashcards", "Learning Rate"),
    ("Can I get a worked example on Gradient Descent?", "example", "Gradient Descent"),
    ("Walk me through the update rule on Gradient Descent", "trace", "Gradient Descent"),
    ("Draw a diagram about Learning Rate", "diagram", "Learning Rate"),
    ("Quiz me on Learning Rate", "practice", "Learning Rate"),
    ("Make me a study guide", "guide", ""),
])
def test_artifact_request_handler_picks_the_component_by_trigger_phrase(e2e_seam, message, kind, topic):
    from agents.artifact_request import artifact_request_agent
    from services.tutor_artifacts.chat import _prompt
    from services.tutor_artifacts.components import REGISTRY

    prompt = _prompt(list(REGISTRY.values()), message, "Gradient Descent", "A reply about a cheat sheet.")
    with artifact_request_agent.override(model=model_for("artifact_request")):
        out = artifact_request_agent.run_sync(prompt).output
    assert (out.asks, out.kind, out.topic) == (True, kind, topic)
    assert "artifact_request" in providers._FUNCTION_HANDLERS


def test_artifact_request_handler_asks_which_or_answers_no_ask(e2e_seam):
    from agents.artifact_request import artifact_request_agent
    from agents.function_handlers_e2e import E2E_ARTIFACT_VAGUE_CHOICES
    from services.tutor_artifacts.chat import _prompt
    from services.tutor_artifacts.components import REGISTRY

    with artifact_request_agent.override(model=model_for("artifact_request")):
        vague = artifact_request_agent.run_sync(_prompt(list(REGISTRY.values()), "Make me something for exams", "", "")).output
        plain = artifact_request_agent.run_sync(_prompt(list(REGISTRY.values()), "Make sense of this?", "", "")).output
    assert vague.asks and vague.kind is None and vague.choices == E2E_ARTIFACT_VAGUE_CHOICES
    assert plain.asks is False and plain.kind is None


# ── The Tutor's activity trail (docs/design/tutor-activity-trail.md) ───────
#
# A message carrying E2E_ACTIVITY_TOKEN makes the teach turn think and call
# search_course_materials once before its ordinary reply, so
# frontend/e2e/tutor-activity.spec.ts can assert a deterministic trail; every
# other turn is unchanged (one request, the PKG-07 reply).


class _ActivityRetrieval:
    """search_course_materials' retrieval seam (ADR 0023), with no database."""

    def __init__(self) -> None:
        self.queries: list[str] = []

    async def course_materials(self, course_id, query, limit, *, user_id=None):
        from agents.tools.chat_context import CourseMaterial

        self.queries.append(query)
        return [CourseMaterial(document_id="d1", file_name="Lecture 3.pdf")]


def test_the_activity_token_thinks_and_searches_once_then_answers(e2e_seam):
    from pydantic_ai.messages import ThinkingPart, ToolCallPart

    import agents.function_handlers_e2e as m
    from agents.loop_tutor import loop_tutor_agent
    from services.tutor_activity import TurnActivity

    message, limits = _loop_turn_message("teach", f"why does it stop? {m.E2E_ACTIVITY_TOKEN}")
    deps = _deps()
    deps.loop_turn, deps.retrieval = limits, _ActivityRetrieval()
    result = loop_tutor_agent.run_sync(message, deps=deps, model=model_for("loop_tutor_deep"))
    assert result.output == m.E2E_LOOP_TUTOR_TURN
    assert result.usage.requests == 2  # the tool round, then the turn
    first = result.new_messages()[1]
    assert [type(p) for p in first.parts] == [ThinkingPart, ToolCallPart]
    assert first.parts[0].content == m.E2E_ACTIVITY_THINKING
    assert deps.retrieval.queries == [m.E2E_ACTIVITY_QUERY]
    activity = TurnActivity()
    activity.from_messages(result.new_messages())
    assert [(r["label"], r.get("detail")) for r in activity.rows()] == [
        ("Thought", None), ("Searched your course files", "1 file"),
    ]


def test_without_the_activity_token_a_teach_turn_calls_no_tool(e2e_seam):
    import agents.function_handlers_e2e as m
    from agents.loop_tutor import loop_tutor_agent

    message, limits = _loop_turn_message("teach")
    deps = _deps()
    deps.loop_turn, deps.retrieval = limits, _ActivityRetrieval()
    result = loop_tutor_agent.run_sync(message, deps=deps, model=model_for("loop_tutor"))
    assert result.output == m.E2E_LOOP_TUTOR_TURN and result.usage.requests == 1
    assert deps.retrieval.queries == []


def test_loop_tutor_handler_says_it_read_an_attached_file(e2e_seam):
    """A teach turn whose message carries the attached files' block (the
    composer's "+", services/tutor_attachments.py) answers with
    E2E_ATTACHED_BODY, as a valid turn with no retry; the pattern is the real
    block header, and no other loop prompt carries it."""
    import agents.function_handlers_e2e as m
    from agents.loop_tutor import assemble_turn_message, loop_tutor_agent, new_nonce
    from learning.turn_shape import validate_turn
    from services.prompt_safety import wrap_document_input
    from services.tutor_attachments import ATTACHED_HEADER

    assert ATTACHED_HEADER.startswith(m.E2E_ATTACHED_PATTERN)
    plain, limits = _loop_turn_message("teach")
    assert m.E2E_ATTACHED_PATTERN not in plain
    prefix = plain.split("\n\n")[0]
    block = ATTACHED_HEADER + "\n\n" + wrap_document_input("File: Lecture 3.pdf\n\nStacks.")
    message = assemble_turn_message(prefix=prefix, blocks=[block], nonce=new_nonce(), student_text="explain this")
    deps = _deps()
    deps.loop_turn = limits
    result = loop_tutor_agent.run_sync(message, deps=deps, model=model_for("loop_tutor"))
    assert result.output == {**m.E2E_LOOP_TUTOR_TURN, "body": m.E2E_ATTACHED_BODY}
    assert result.usage().requests == 1
    assert validate_turn(result.output, limits, source="") == []
