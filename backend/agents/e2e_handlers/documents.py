"""The E2E document handlers: the upload pipeline (classifier, summary, concepts;
#387), the concept description (#446) and the concept scan (#151b).
"""

from __future__ import annotations

from pydantic_ai.messages import (
    ModelResponse,
    ToolCallPart,
)

from agents._providers import register_function_handler
from agents.e2e_handlers._common import _last_user_prompt_text, _structured_output

# ── Document upload pipeline (#387) ─────────────────────────────────────────
#
# The SSE /api/documents/upload journey runs: classifier → (summary ∥
# concepts) → graph merge → persist. The classifier is scripted as a
# NON-syllabus category so syllabus extraction never runs and no assignment
# side effects fire.
#
# These agents have structured `output_type`s, so each handler emits its
# fixed payload through the agent's OUTPUT tool (`info.output_tools[0]`) —
# the same channel a Gemini structured response uses, validated by the real
# output schema. That stays within this module's no-tool-calls constraint:
# no *function* tools are invoked and the model drives zero writes; the
# route itself performs the graph merge and persistence.

E2E_DOC_CATEGORY = "lecture_notes"
# #630: the handler must answer the shareability field too. The lane's fixture
# stands for the INSTRUCTOR's lecture notes, which are the course's material,
# so this keeps the lane's uploads SHARED — which is what the pre-#630 lane
# did, so no spec assertion moves. (Nothing is actually indexed in function
# mode: embedding is disabled below the seam per #439.)
E2E_DOC_SHAREABILITY = "course_material"
# Trov #173: who wrote a document decides course_material, not what it covers.
# An upload whose text says a student (or an AI tool, for them) wrote it is
# answered `personal_notes`, as the real classifier is told to, so a lane that
# uploads "my notes from lecture 7" exercises the private path. The trigger is
# the share screen's own STUDENT_AUTHORED rules: one deterministic definition.
E2E_DOC_STUDENT_SHAREABILITY = "personal_notes"
E2E_DOC_STUDENT_RATIONALE = "Scripted E2E classification: the student's own notes."
E2E_DOC_HEADLINE = "Deterministic E2E lecture notes on gradient descent."
# Asserted (as a substring, rendered + decrypted-readback) by
# frontend/e2e/upload.spec.ts. Keep the literals in sync.
E2E_DOC_ABSTRACT = (
    "These lecture notes introduce gradient descent as an iterative "
    "optimization procedure. They define the loss surface, derive the "
    "parameter update rule, and discuss how the learning rate governs "
    "convergence. The treatment is deterministic fixture content for the "
    "E2E upload journey."
)
E2E_DOC_KEY_POINTS = [
    "Gradient descent iteratively steps against the gradient of the loss.",
    "The learning rate controls the size of each update step.",
    "Convergence behavior depends on the shape of the loss surface.",
]
E2E_DOC_CONCEPTS = [
    ("Gradient Descent", "Iterative optimization that steps against the loss gradient.", 0.9),
    ("Learning Rate", "Step-size hyperparameter governing each descent update.", 0.7),
]
# Spec §13 A118: the scripted (prerequisite, dependent) relations — the step
# size only means something once the descent it scales is understood. Every
# name is one of E2E_DOC_CONCEPTS, so services/concept_prereqs.py resolves the
# set with zero drops (tests/test_e2e_function_handlers.py pins that). One
# payload serves both extraction variants: the flag-off output schema (the
# pre-A118 BaseConceptList) ignores the key, the flag-on ConceptList reads it.
# Written as a prerequisite edge only behind the upload_prereq_edges flag:
# frontend/e2e/upload.spec.ts asserts none with the flag off (the lane's
# default) and exactly this one, oriented, with it on. Keep all three in sync.
E2E_DOC_PREREQUISITES = [("Gradient Descent", "Learning Rate")]


_E2E_CLASSIFICATION = {
    "category": E2E_DOC_CATEGORY,
    "is_syllabus": False,
    "confidence": 0.95,
    "shareability": E2E_DOC_SHAREABILITY,
    "rationale": "Scripted E2E classification: the instructor's narrative notes, no schedule.",
}


def _student_authored(text: str) -> bool:
    """The share screen's STUDENT_AUTHORED rules fire on the upload's text
    (the wrapped prompt: the envelope's own markers are not those rules)."""
    from services.share_screen import student_authorship

    return student_authorship(text) is not None


def _classifier_handler(messages, info) -> ModelResponse:
    """The scripted classification, or `personal_notes` for a document that
    says a student or an AI tool wrote it (Trov #173)."""
    args = dict(_E2E_CLASSIFICATION)
    if _student_authored(_last_user_prompt_text(messages)):
        args.update(
            shareability=E2E_DOC_STUDENT_SHAREABILITY, rationale=E2E_DOC_STUDENT_RATIONALE,
        )
    return ModelResponse(parts=[ToolCallPart(tool_name=info.output_tools[0].name, args=args)])


register_function_handler("classifier", _classifier_handler)
register_function_handler(
    "summary",
    _structured_output({
        "headline": E2E_DOC_HEADLINE,
        "abstract": E2E_DOC_ABSTRACT,
        "key_points": E2E_DOC_KEY_POINTS,
    }),
)
register_function_handler(
    "concepts",
    _structured_output({
        "concepts": [
            {"name": name, "description": desc, "importance": imp}
            for name, desc, imp in E2E_DOC_CONCEPTS
        ],
        "prerequisites": [
            {"prerequisite": pre, "dependent": dep}
            for pre, dep in E2E_DOC_PREREQUISITES
        ],
    }),
)
# ── Concept description (#446) ──────────────────────────────────────────────
#
# `POST /api/graph/{user}/concept-description` (routes/graph.py) runs
# concept_describe_agent, a tool-less agent with a structured
# `ConceptDescription` output (a single `description` field — see
# agents/concept_describe.py). Request-path, not a post-response
# BackgroundTask, so registering it is safe (unlike `quiz_context`, which
# stays deliberately unregistered — see the quiz section above).

# Asserted verbatim by frontend/e2e/tutor.spec.ts (rendered concept-blurb
# text). Keep the two literals in sync.
E2E_CONCEPT_DESCRIPTION = (
    "[e2e-function-model] Deterministic concept blurb: recursion is when a "
    "function calls itself on a smaller version of the same problem."
)

register_function_handler(
    "concept_describe",
    _structured_output({"description": E2E_CONCEPT_DESCRIPTION}),
)


# ── Concept scan (#151b) ────────────────────────────────────────────────────
#
# routes/documents.py's POST /doc/{id}/scan-concepts and
# /course/{id}/scan-concepts run concept_scan_agent — tool-less, structured
# `NewConcepts` output (names only, max 15 — see agents/concept_scan.py).
# Request-path: the route drives the agent via run_agent_sync and performs
# the graph write itself, so registering it is correct (the concept_describe
# reasoning; quiz_context stays deliberately unregistered — see the quiz
# section above). Unregistered, function mode's dispatch raised
# UnregisteredHandlerError, which the route's best-effort degrade (#151b)
# masked as an empty scan — hiding real scan coverage from the browser lane.
#
# Constants continue the upload fixture's gradient-descent theme so a scan
# after the scripted upload reads coherently in the UI. Backend contract
# test: tests/test_e2e_function_handlers.py. Keep them in sync.

E2E_SCAN_NEW_CONCEPTS = ["Momentum Optimization", "Convex Loss Surfaces"]

register_function_handler(
    "concept_scan",
    _structured_output({"concepts": E2E_SCAN_NEW_CONCEPTS}),
)
