"""Boot-time function-handler registration for the E2E lane (#392).

The #391 seam registers handlers in-process; the browser E2E lane boots the
backend as a separate uvicorn process, so #392 adds `SAPLING_FUNCTION_HANDLERS`
— a module path imported lazily (once) on the first dispatch miss — plus
`agents/function_handlers_e2e.py`, the module the E2E stack points it at.

Also pins the route-side gap that made the env module necessary but not
sufficient: `routes.learn._resolve_model_pref` used to build a live
GoogleModel for the browser's fast/smart preference, silently bypassing the
seam on every tutor turn (the ModelToggle default is "fast", so the browser
ALWAYS sends a pref). In any non-real mode it must return None.
"""

from __future__ import annotations

import json
import sys

import pytest
from pydantic_ai.models.anthropic import AnthropicModel

import agents._providers as providers
from agents._providers import clear_function_handlers, model_for
from agents.chat_tutor import socratic_agent
from agents.classifier import classifier_agent
from agents.concept_describe import build_message, concept_describe_agent
from agents.concept_scan import concept_scan_agent
from agents.deps import SaplingDeps
from agents.note_chat import note_chat_agent
from agents.note_concepts import note_concepts_agent
from agents.note_summary import note_summary_agent
from agents.quiz import quiz_agent
from agents.summary import summary_agent
from routes.learn import _resolve_model_pref
from routes.quiz import (
    _agent_question_to_wire,
    _resolve_model_pref as _resolve_quiz_model_pref,
)
from tests.split_patches import patch_tutor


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


def _deps() -> SaplingDeps:
    return SaplingDeps(
        user_id="e2e-user",
        course_id="e2e-course",
        supabase=None,
        request_id="e2e-req",
        session_id="e2e-session",
    )


# ── SAPLING_FUNCTION_HANDLERS autoload ────────────────────────────────────


def test_env_module_registers_chat_tutor_handler_on_dispatch(monkeypatch):
    """The full E2E-boot contract: function mode + the env-named module give a
    real chat_tutor agent run the module's fixed deterministic reply — through
    the real agent wiring, with no handler registered by the test itself."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

    with socratic_agent.override(model=model_for("chat_tutor")):
        result = socratic_agent.run_sync("What is recursion?", deps=_deps())

    from agents.function_handlers_e2e import E2E_TUTOR_REPLY

    assert result.output == E2E_TUTOR_REPLY


def test_unset_env_module_still_raises_pointed_lookup_error(monkeypatch):
    """Without SAPLING_FUNCTION_HANDLERS the #391 posture is unchanged: a
    missing handler is a loud LookupError naming the task — the autoload hook
    must not soften it."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.delenv("SAPLING_FUNCTION_HANDLERS", raising=False)

    with socratic_agent.override(model=model_for("chat_tutor")):
        with pytest.raises(Exception) as exc:
            socratic_agent.run_sync("What is recursion?", deps=_deps())
    assert "chat_tutor" in str(exc.value)


def test_bad_env_module_path_fails_loudly(monkeypatch):
    """A typo'd module path must surface as ImportError at first dispatch —
    a broken E2E boot fails the run rather than quietly running handler-less."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.no_such_module")

    with socratic_agent.override(model=model_for("chat_tutor")):
        with pytest.raises(Exception) as exc:
            socratic_agent.run_sync("What is recursion?", deps=_deps())
    assert "no_such_module" in str(exc.value)


def test_bad_env_module_path_fails_loudly_on_every_dispatch(monkeypatch):
    """Regression (#434 review): the latch must not cache a FAILED import as
    loaded. Two dispatches within one latch lifetime (no fixture reset in
    between) must BOTH surface the module path — the original code latched
    before importing, so the second dispatch silently downgraded to the
    generic LookupError and the broken-boot story disappeared."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.no_such_module")

    with socratic_agent.override(model=model_for("chat_tutor")):
        for attempt in (1, 2):
            with pytest.raises(Exception) as exc:
                socratic_agent.run_sync("What is recursion?", deps=_deps())
            assert "no_such_module" in str(exc.value), (
                f"dispatch {attempt} lost the bad-module story: {exc.value}"
            )


def test_explicit_registration_wins_over_env_module(monkeypatch):
    """The env module is a dispatch-miss fallback only: a handler registered
    in-process (the pytest pattern) is never shadowed by it."""
    from pydantic_ai.messages import ModelResponse, TextPart

    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )
    providers.register_function_handler(
        "chat_tutor",
        lambda m, i: ModelResponse(parts=[TextPart(content="explicit wins")]),
    )

    with socratic_agent.override(model=model_for("chat_tutor")):
        result = socratic_agent.run_sync("What is recursion?", deps=_deps())
    assert result.output == "explicit wins"


def test_start_session_json_route_serves_tutor_handler_in_function_mode(monkeypatch):
    """#151a: the JSON /start-session route now runs chat_tutor_agent (task
    "chat_tutor") — so in function mode the SAME env-registered chat_tutor
    handler covers the session opener by task dispatch, with no new handler
    registration. Route-level: the greeting the route returns IS
    E2E_TUTOR_REPLY (the constant frontend/e2e/tutor.spec.ts asserts), and
    the lazy PENDING_SESSIONS contract holds. /action dispatches the same
    task, so this one route-level proof covers the whole by-task claim."""

    from fastapi.testclient import TestClient

    from main import app
    from routes.learn import PENDING_SESSIONS

    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

    PENDING_SESSIONS.clear()
    client = TestClient(app)
    try:
        with (
            socratic_agent.override(model=model_for("chat_tutor")),
            patch_tutor("_get_course_id_for_topic", return_value=""),
            patch_tutor("get_graph", return_value={"nodes": [], "edges": []}),
        ):
            r = client.post("/api/learn/start-session", json={
                "user_id": "e2e-user", "topic": "Recursion", "mode": "socratic",
            })

        from agents.function_handlers_e2e import E2E_TUTOR_REPLY

        assert r.status_code == 200
        data = r.json()
        assert data["initial_message"] == E2E_TUTOR_REPLY
        assert data["session_id"] in PENDING_SESSIONS
        assert PENDING_SESSIONS[data["session_id"]]["assistant_reply"] == E2E_TUTOR_REPLY
    finally:
        PENDING_SESSIONS.clear()


# ── routes.learn model_pref override respects the mode ────────────────────


def test_resolve_model_pref_returns_none_in_function_mode(monkeypatch):
    """In function mode the browser's fast/smart pref must NOT produce a live
    GoogleModel override — that would put real Gemini back in the path the
    seam exists to remove (the browser always sends a pref)."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    assert _resolve_model_pref("fast") is None
    assert _resolve_model_pref("smart") is None


def test_resolve_model_pref_still_builds_override_in_real_mode(monkeypatch):
    """Default lane unchanged: real mode keeps the per-request override."""
    monkeypatch.delenv("SAPLING_MODEL_MODE", raising=False)
    m = _resolve_model_pref("fast")
    assert isinstance(m, AnthropicModel)
    assert m.model_name == "claude-haiku-5-5"
    assert _resolve_model_pref(None) is None


# ── Quiz journey contract (#393) ──────────────────────────────────────────
#
# frontend/e2e/quiz.spec.ts drives the real /quiz UI against a uvicorn booted
# with the two env vars and answers B, C, A expecting a 3/3 score. That is
# only deterministic while the env-registered quiz handler keeps producing
# exactly that quiz — through the REAL quiz_agent (output-tool schema
# validation included) and the REAL routes/quiz.py wire mapping. Pinned here
# so drift in the handler, the Quiz schema, or the wire mapping fails in CI
# instead of mid-browser-run.


def test_env_module_quiz_handler_produces_the_scripted_quiz(monkeypatch):
    """Full E2E-boot contract for the quiz task: function mode + the env-named
    module give a real quiz_agent run the fixed three-question quiz, with no
    handler registered by the test itself."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

    with quiz_agent.override(model=model_for("quiz")):
        result = quiz_agent.run_sync("Generate 5 medium questions.", deps=_deps())

    quiz = result.output
    assert len(quiz.questions) == 3
    # Correct options at indexes 1, 2, 0 → wire labels B, C, A.
    assert [q.options.index(q.correct_answer) for q in quiz.questions] == [1, 2, 0]
    assert all(q.question.startswith("E2E deterministic question") for q in quiz.questions)


def test_quiz_handler_wire_labels_match_the_browser_spec(monkeypatch):
    """Through the route's real wire mapping, the correct labels are exactly
    E2E_QUIZ_CORRECT_LABELS — the click sequence frontend/e2e/quiz.spec.ts
    hardcodes. Changing the ordering means updating the spec in the same PR
    (testids are API, and so is this sequence)."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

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
def test_quiz_handler_supports_written_format_browser_journeys(monkeypatch, format):
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")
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


def test_env_module_registers_upload_pipeline_handlers_on_dispatch(monkeypatch):
    """#387's boot contract on the same once-per-process autoload: a real
    classifier run gets the module's scripted structured output — emitted
    through the agent's REAL output tool, so the DocumentClassification
    schema validated it — and that single import also registered the
    parallel workers (summary, concepts) and the post-roll course_summary."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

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
    for task in ("classifier", "summary", "concepts", "course_summary"):
        assert task in providers._FUNCTION_HANDLERS


def test_env_module_summary_handler_passes_real_output_schema(monkeypatch):
    """The scripted summary payload must satisfy the Summary output tool's
    real schema (headline <= 140 chars, 3-8 key points): drift between the
    module constants and the schema fails here, in the hermetic lane, not
    three phases into a browser run."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

    with summary_agent.override(model=model_for("summary")):
        result = summary_agent.run_sync("some document text", deps=_deps())

    from agents.function_handlers_e2e import E2E_DOC_ABSTRACT, E2E_DOC_HEADLINE

    assert result.output.headline == E2E_DOC_HEADLINE
    assert result.output.abstract == E2E_DOC_ABSTRACT
    assert 3 <= len(result.output.key_points) <= 8


# ── Concept description (#446) ────────────────────────────────────────────
#
# routes/graph.py's POST /api/graph/{user}/concept-description runs
# concept_describe_agent (tool-less, structured `ConceptDescription` output).
# Before #446 this module registered six tasks but not `concept_describe`, so
# function mode's dispatch raised LookupError and the route 500'd. This is
# the constants-sync contract test: frontend/e2e/tutor.spec.ts asserts
# E2E_CONCEPT_DESCRIPTION verbatim.


def test_env_module_registers_concept_describe_handler_on_dispatch(monkeypatch):
    """Full E2E-boot contract for concept_describe: function mode + the
    env-named module give a real concept_describe_agent run the module's
    fixed description — through the REAL structured output tool, with no
    handler registered by the test itself."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

    with concept_describe_agent.override(model=model_for("concept_describe")):
        result = concept_describe_agent.run_sync(
            build_message("Recursion", "CS 101"), deps=_deps()
        )

    from agents.function_handlers_e2e import E2E_CONCEPT_DESCRIPTION

    assert result.output.description == E2E_CONCEPT_DESCRIPTION
    assert "concept_describe" in providers._FUNCTION_HANDLERS


def test_concept_describe_handler_passes_real_output_schema(monkeypatch):
    """The scripted description must satisfy ConceptDescription's real schema
    (max_length=400) — drift between the module constant and the schema fails
    here, in the hermetic lane, not mid-browser-run."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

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


def test_env_module_registers_concept_scan_handler_on_dispatch(monkeypatch):
    """Full E2E-boot contract for concept_scan: function mode + the env-named
    module give a real concept_scan_agent run the module's fixed new-concept
    names — through the REAL structured output tool (NewConcepts caps the
    list at 15), with no handler registered by the test itself."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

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


def test_concept_bridges_handler_answer_resolves_to_a_stored_pair(monkeypatch):
    """The handler's names are the caller's own, so the pair survives
    `resolve_pairs` (an invented name would be dropped and the lens stay
    empty in every E2E run)."""
    from agents.concept_bridges import concept_bridges_agent
    from agents.function_handlers_e2e import E2E_BRIDGE_STRENGTH, E2E_BRIDGE_WHY
    from services.graph_mode.bridges import BridgeConcept, CourseConcepts, resolve_pairs

    _function_mode(monkeypatch)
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


def test_concept_bridges_handler_answers_no_pairs_for_an_empty_course(monkeypatch):
    from agents.concept_bridges import build_message as bridges_message
    from agents.concept_bridges import concept_bridges_agent

    _function_mode(monkeypatch)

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


def _function_mode(monkeypatch, module="agents.function_handlers_e2e"):
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", module)


def test_env_module_registers_flashcard_handler_on_dispatch(monkeypatch):
    """Function mode + the env-named module give a real flashcard_agent run
    the module's fixed cards, through the REAL `Flashcards` output tool."""
    from agents.flashcard import flashcard_agent

    _function_mode(monkeypatch)
    with flashcard_agent.override(model=model_for("flashcard")):
        result = flashcard_agent.run_sync("Generate exactly 5 flashcards about recursion.")

    from agents.function_handlers_e2e import E2E_FLASHCARDS

    assert [c.model_dump() for c in result.output.cards] == E2E_FLASHCARDS
    assert len(E2E_FLASHCARDS) == 3
    assert all(c["front"].startswith("[e2e-function-model] ") and c["back"] for c in E2E_FLASHCARDS)
    assert "flashcard" in providers._FUNCTION_HANDLERS


def test_every_flashcard_model_call_is_served_by_the_one_handler(monkeypatch):
    """Generate, import-generate, cleanup, cloze and the photo split all run
    the same agent with the same output model, so the one constant must come
    back from each of the functions the routes call."""
    from agents.flashcard import flashcard_agent
    from services.flashcards import importing

    _function_mode(monkeypatch)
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


def test_generate_route_stores_the_scripted_cards_in_function_mode(monkeypatch):
    """`POST /api/flashcards/generate` end to end on the seam: 200 with the
    scripted cards (it was a 502), filed and returned as the route does."""
    from fastapi.testclient import TestClient

    from agents.flashcard import flashcard_agent
    from agents.function_handlers_e2e import E2E_FLASHCARDS
    from main import app
    from tests.split_patches import patch_flashcards

    _function_mode(monkeypatch)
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

    _function_mode(monkeypatch, "agents.function_handlers_showcase")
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


def test_env_module_registers_note_summary_handler_on_dispatch(monkeypatch):
    """note_summary has a structured output (NoteSummary.summary): a real agent
    run gets the module's fixed summary through the REAL output tool, with no
    handler registered by the test itself."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

    with note_summary_agent.override(model=model_for("note_summary")):
        result = note_summary_agent.run_sync(
            "Title: Recursion\n\nBody:\nA function that calls itself.",
            deps=_deps(),
        )

    from agents.function_handlers_e2e import E2E_NOTE_SUMMARY

    assert result.output.summary == E2E_NOTE_SUMMARY
    assert "note_summary" in providers._FUNCTION_HANDLERS


def test_env_module_registers_note_concepts_handler_on_dispatch(monkeypatch):
    """note_concepts has a structured output (NoteConcepts.concepts, a list of
    Title-Case names, 0–15 entries): the real agent returns the module's fixed
    list through the REAL output tool, and it satisfies that schema bound."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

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


def test_env_module_registers_note_chat_handler_on_dispatch(monkeypatch):
    """note_chat returns plain str, so its handler emits a text ModelResponse
    (like chat_tutor): the real agent run yields the module's fixed reply with
    none of its function tools (read_active_note, ...) fired."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

    with note_chat_agent.override(model=model_for("note_chat")):
        result = note_chat_agent.run_sync("What is a base case?", deps=_deps())

    from agents.function_handlers_e2e import E2E_NOTE_CHAT_REPLY

    assert result.output == E2E_NOTE_CHAT_REPLY
    assert "note_chat" in providers._FUNCTION_HANDLERS


# ── #149 guard: the e2e tutor handler stays tool-free ─────────────────────


def test_e2e_tutor_handler_makes_no_tool_calls_and_no_graph_writes(monkeypatch):
    """The chat tutor grew two read tools (#149), but the deterministic E2E
    handler must keep answering in ONE text response: zero ToolCallParts in
    the transcript, and the deps write accumulators (graph_updates /
    mastery_changes) stay empty — the browser journeys' graph oracles
    depend on tutor turns not mutating the graph."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

    deps = _deps()
    with socratic_agent.override(model=model_for("chat_tutor")):
        result = socratic_agent.run_sync("What is recursion?", deps=deps)

    tool_calls = [
        part
        for message in result.all_messages()
        for part in getattr(message, "parts", []) or []
        if type(part).__name__ == "ToolCallPart"
    ]
    assert tool_calls == [], (
        f"E2E tutor handler scripted tool calls: {[p.tool_name for p in tool_calls]}"
    )
    assert deps.graph_updates == []
    assert deps.mastery_changes == []


# ── Slow-stream trigger + lane pacing (#356) ──────────────────────────────
#
# frontend/e2e/streaming.spec.ts needs a mid-stream window to press Stop /
# switch sessions inside. The env module (a) sets the streamed-replay pacing
# knob at import, and (b) serves a LONG deterministic reply when the user
# message carries E2E_SLOW_STREAM_TRIGGER — giving those journeys several
# seconds of real streaming. The default (no trigger) reply must stay
# E2E_TUTOR_REPLY byte-for-byte: tutor.spec.ts asserts it verbatim.


def test_env_module_slow_trigger_returns_slow_reply(monkeypatch):
    """A tutor turn whose message carries the trigger gets the long slow-lane
    constant — through the real agent wiring via the env-autoloaded module."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

    with socratic_agent.override(model=model_for("chat_tutor")):
        result = socratic_agent.run_sync(
            "Walk me through this E2E_SLOW_STREAM please", deps=_deps()
        )

    from agents.function_handlers_e2e import E2E_TUTOR_SLOW_REPLY

    assert result.output == E2E_TUTOR_SLOW_REPLY


def test_env_module_default_reply_unchanged_by_trigger_support(monkeypatch):
    """Regression guard: a normal message (no trigger) still gets the fixed
    E2E_TUTOR_REPLY — the slow lane must never hijack the default journey."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

    with socratic_agent.override(model=model_for("chat_tutor")):
        result = socratic_agent.run_sync("What is recursion?", deps=_deps())

    from agents.function_handlers_e2e import E2E_TUTOR_REPLY

    assert result.output == E2E_TUTOR_REPLY


def test_env_module_import_sets_stream_pacing(monkeypatch):
    """Importing the module opts the lane into streamed-replay pacing (150ms
    between chunked deltas) so mid-stream journeys have a window to act in.
    In-process tests stay unpaced: the autouse registry reset
    (clear_function_handlers) zeroes the knob again after each case."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )

    with socratic_agent.override(model=model_for("chat_tutor")):
        socratic_agent.run_sync("What is recursion?", deps=_deps())

    from agents._providers import function_stream_delay_ms

    assert function_stream_delay_ms() == 150


# ── Graph Mode ("Clov") ───────────────────────────────────────────────────
#
# A tutor turn that carries a `graph_context` runs on the read-only Graph Mode
# agents (agents/chat_tutor.py). They are the same task, `chat_tutor`, so the
# lane needs no second handler: dispatch is by task, and the handler above
# answers them, streamed or not, with the same constants.


@pytest.mark.parametrize("mode", ["socratic", "expository", "teachback"])
def test_graph_mode_tutor_is_served_by_the_chat_tutor_handler(monkeypatch, mode):
    from agents.chat_tutor import agent_for_mode

    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )
    agent = agent_for_mode(mode, graph_mode=True)

    with agent.override(model=model_for("chat_tutor")):
        result = agent.run_sync("GRAPH MODE CONTEXT ...", deps=_deps())

    from agents.function_handlers_e2e import E2E_TUTOR_REPLY

    assert result.output == E2E_TUTOR_REPLY


def test_graph_mode_tutor_streams_the_same_constant(monkeypatch):
    """The Clov panel streams (POST /api/learn/start-session/stream and
    /chat/stream): the seam replays the constant through
    `services.chat_stream.stream_agent_turn`, as it does for /learn."""
    import asyncio

    from agents import TUTOR_LIMITS
    from agents._providers import set_function_stream_delay_ms
    from agents.chat_tutor import agent_for_mode
    from services.chat_stream import stream_agent_turn

    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )
    agent = agent_for_mode("socratic", graph_mode=True)
    deps = _deps()

    async def drive() -> list:
        events = []
        with agent.override(model=model_for("chat_tutor")):
            # Load the env module (it sets the lane's 150ms pacing at import),
            # then stream unpaced: pacing is not what this pins.
            await agent.run("warm-up", deps=deps)
            set_function_stream_delay_ms(0)
            async for ev in stream_agent_turn(
                agent=agent,
                user_message="GRAPH MODE CONTEXT ...",
                run_kwargs={"deps": deps, "message_history": [], "usage_limits": TUTOR_LIMITS},
                deps=deps,
                on_complete=lambda reply, graph_update, mastery_changes: {},
                request_id="e2e-req",
            ):
                events.append(ev)
        return events

    events = asyncio.run(drive())

    from agents.function_handlers_e2e import E2E_TUTOR_REPLY

    assert [e.type for e in events][0] == "status"
    assert events[-1].type == "done"
    assert events[-1].data["reply"] == E2E_TUTOR_REPLY
    assert "".join(e.data["delta"] for e in events if e.type == "token") == E2E_TUTOR_REPLY
    # Read-only: nothing was written, so no graph_update event exists to send.
    assert not [e for e in events if e.type == "graph_update"]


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


def test_env_module_decision_handler_answers_every_router_key(monkeypatch):
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")

    result = _run_router_decision()

    from agents.function_handlers_e2e import E2E_DECISION_ANSWERS
    from services import tutor_router

    assert result.backend == "function"
    assert {a["key"] for a in E2E_DECISION_ANSWERS} == {q.key for q in tutor_router.QUESTIONS}
    assert not any(a.defaulted for a in result.answers.values()), result.answers
    assert result.value("complexity") == "medium"
    assert result.value("needs_retrieval") is True


def test_flashcard_set_suggest_runs_on_the_decision_handler_in_function_mode(monkeypatch):
    """Describe-a-set (services/flashcards/suggest.py) asks the same seam about
    its own keys (c0, c1, ...), which the scripted answers do not cover: each
    falls to its safe default (not included). So the lane gets the concepts
    the description NAMES, from the `function` backend, and never an error or
    a live model."""
    import asyncio

    from agents.decision import decision_agent
    from services.flashcards import suggest

    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")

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


def test_topic_checklist_handler_cites_request_evidence(monkeypatch):
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv(
        "SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e"
    )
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
        "existing_topic_names": [],
    }
    with topic_checklist_agent.override(model=model_for("topic_checklist")):
        result = topic_checklist_agent.run_sync(json.dumps(payload), deps=payload)

    topics = result.output.topics
    assert [t.name for t in topics] == ["Recursion", "Variables and Types"]
    assert [t.source_ids for t in topics] == [["concept:n1"], ["concept:n2"]]
    validate_evidence(result.output, payload)
    assert "topic_checklist" in providers._FUNCTION_HANDLERS


# ── Study guide (redesign) ────────────────────────────────────────────────
#
# services/study_guides runs three agents on the one `study_guide` task: the
# structured outline, the text section writer and the text block rewriter. One
# handler answers all three, and frontend/e2e's study-guide journey reads the
# result, so the constants must stay valid against the real outline schema and
# the real markup parser.


def _study_guide_env(monkeypatch):
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")


def test_study_guide_outline_agent_gets_the_scripted_outline(monkeypatch):
    from agents.study_guide import study_guide_outline_agent

    _study_guide_env(monkeypatch)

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


def test_study_guide_section_agent_gets_the_scripted_section(monkeypatch):
    from agents.study_guide import study_guide_section_agent

    _study_guide_env(monkeypatch)

    with study_guide_section_agent.override(model=model_for("study_guide")):
        result = study_guide_section_agent.run_sync("SECTION: Recursion", deps=_deps())

    from agents.function_handlers_e2e import E2E_STUDY_GUIDE_SECTION_TEXT

    assert result.output == E2E_STUDY_GUIDE_SECTION_TEXT


def _rewrite(monkeypatch, block_text: str) -> str:
    """The block agent's reply, through the seam, to the message
    services/study_guides/prompts.py writes for `block_text`."""
    from agents.study_guide import study_guide_block_agent
    from models.study_guide import GuideContent, Section
    from services.study_guides import prompts

    _study_guide_env(monkeypatch)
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


def test_study_guide_block_agent_gets_the_scripted_block(monkeypatch):
    """Both text agents share the task; only the block agent's message carries
    BLOCK_REWRITE_MARKER, and that is what picks the reply."""
    from agents.function_handlers_e2e import (
        _E2E_STUDY_GUIDE_BLOCKS,
        E2E_STUDY_GUIDE_BLOCK_TEXT,
    )
    from services.study_guides.markup import parse_block

    output = _rewrite(monkeypatch, json.dumps(_E2E_STUDY_GUIDE_BLOCKS["key_terms"]))

    # Byte for byte: the journey asserts this title and these terms.
    assert output == E2E_STUDY_GUIDE_BLOCK_TEXT
    block = parse_block(output, block_id="s1-i6", sources={})
    assert block is not None and block.type == "key_terms"
    assert block.title == "Key terms, rewritten"
    # A regenerate has to be visible: not the section body's own key terms.
    assert block.title != _E2E_STUDY_GUIDE_BLOCKS["key_terms"]["title"]


@pytest.mark.parametrize("kind", ["formula", "worked_example", "comparison", "concept_map"])
def test_study_guide_block_rewrite_answers_with_the_type_it_was_asked_for(monkeypatch, kind):
    """The route refuses a rewrite of another type (502), so regenerating any
    block of the E2E section has to get its own type back, visibly changed."""
    from agents.function_handlers_e2e import _E2E_STUDY_GUIDE_BLOCKS
    from services.study_guides.markup import parse_block

    written = _E2E_STUDY_GUIDE_BLOCKS[kind]
    name = "name" if kind == "formula" else "title"

    output = _rewrite(monkeypatch, json.dumps(written))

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
def test_study_guide_block_rewrite_falls_back_to_key_terms(monkeypatch, block_text):
    from agents.function_handlers_e2e import E2E_STUDY_GUIDE_BLOCK_TEXT

    assert _rewrite(monkeypatch, block_text) == E2E_STUDY_GUIDE_BLOCK_TEXT


def test_study_guide_block_rewrite_reads_the_type_of_a_block_that_is_not_json(monkeypatch):
    """A rejected block reaches the rewriter as the model wrote it."""
    output = _rewrite(monkeypatch, '{"type": "formula", "name": "Cut off')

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
