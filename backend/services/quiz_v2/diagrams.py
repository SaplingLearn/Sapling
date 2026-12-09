"""Is this generated diagram fit to label? (spec §4.16 step 3)

Fail-closed, per the learning loop's W4 visual-pipeline spike. A diagram is
the one thing in the quiz a student cannot check: a wrong sentence can be
argued with, a wrong drawing just looks authoritative. So a generated
diagram is served only when four things hold, and a failure drops the item
rather than drawing it and hoping.

1. **Schema** — the typed spec parses (``types/label.py``). Shapes, tokens
   and the path grammar are models, not instructions, so a model that
   ignores the prompt fails here.
2. **Geometry** — slots inside the viewbox, anchored to a real shape, far
   enough apart to tell apart, between three and eight of them.
3. **Relevance** — the labels name parts the material or the concept card
   actually discusses, or parts a curated template lists for the concept
   (`diagram_templates.py`). A part that is correct but was never taught is
   not a fair thing to ask.
4. **Blind solve** — an independent model, given only the shape list and
   the chips, places every chip correctly. If it cannot, a student with the
   same information cannot either, and the item is unanswerable rather than
   hard.

Steps 1 and 2 are the type's own (`shape_verdict` runs them here, before
the blind solve is paid for, so a drawing with a fixable fault is redrawn
rather than dropped later as a bad shape). This module is 3 and 4, plus the
rule that joins them: one regeneration, then the item is dropped and the
type substituted with a preview note (§16.4).

Pure: the blind solve's answer is handed in. The decisions below are a
function of their arguments.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

from services.quiz_v2.shared.text import normalize_text
from services.quiz_v2.types import ItemInvalid, validate_item
from services.quiz_v2.types.label import KEY as LABEL

logger = logging.getLogger("routes.quiz_v2")

#: Spec §4.16 step 3: the blind solve must place EVERY chip. Not most —
#: a diagram where one label is a guess is a diagram with one wrong answer
#: in it, and the student has no way to know which.
BLIND_SOLVE_MUST_BE_PERFECT = True

#: How much of the labelling must be grounded in the material. Not all of
#: it: a heart diagram labelled from a lecture that names three of four
#: chambers is still a fair question, and demanding every label would mean
#: a generated diagram almost never serves.
MIN_GROUNDED_SHARE = 0.6

#: A label this short is not a part name — it is an axis tick or a stray
#: letter, and it makes the question a reading test.
MIN_LABEL_CHARS = 2

#: Why a diagram was refused. Enums: these ride `generation_meta` and the
#: §13 drop counts (invariant 14).
SCHEMA = "diagram_schema"
GEOMETRY = "diagram_geometry"
UNGROUNDED = "diagram_labels_ungrounded"
BLIND_SOLVE = "diagram_blind_solve_failed"
TOO_SHORT = "diagram_label_too_short"
#: Not a fault in a drawing: this concept already has its diagram in the
#: session. A second drawing of one structure names the same parts, so it
#: is the same question, and it would cost a draw and a solve to find out.
ONE_PER_CONCEPT = "diagram_one_per_concept"


@dataclass(frozen=True)
class Verdict:
    """Whether this diagram may be served, and why not."""

    ok: bool
    reason: str | None = None
    #: What to tell the model on the one retry it gets. Written for a model,
    #: never shown to a student.
    retry_hint: str | None = None

    @property
    def retryable(self) -> bool:
        """Whether a second draw could plausibly do better.

        A geometry or schema failure is worth redrawing — the model can be
        told what was wrong. An ungrounded one usually is not: the material
        does not discuss these parts, and asking again produces the same
        parts with the same gap.
        """
        return self.reason in (SCHEMA, GEOMETRY, BLIND_SOLVE, TOO_SHORT)


def _words(text: str) -> set[str]:
    return {w for w in normalize_text(text).split() if len(w) > MIN_LABEL_CHARS}


def grounded_share(labels: list[str], material: str) -> float:
    """What share of the labels the material actually mentions.

    Word overlap rather than a model call: this runs per diagram, the
    question is "does this phrase appear in the lecture", and a model asked
    that returns yes. A multi-word label counts when ANY of its content
    words appears — "left ventricle" is grounded by a lecture that says
    "ventricle", because that is the part the student was taught.
    """
    if not labels:
        return 0.0
    haystack = _words(material)
    if not haystack:
        return 0.0
    hits = sum(1 for label in labels if _words(label) & haystack)
    return hits / len(labels)


def shape_verdict(payload: dict, key: dict) -> Verdict:
    """Steps 1 and 2 of §4.16 on a drawn item: does it parse, and is its
    geometry one the renderer can draw and a student can use?

    The type's own validator decides (`types/label.py`); this turns its
    refusal into a verdict that can be RETRIED, with the validator's own
    sentence as the hint. Without it the same fault was found one stage
    later, where nothing redraws: the item was dropped as a bad shape and
    its slot left empty.
    """
    try:
        validate_item(LABEL, payload, key)
    except ItemInvalid as exc:
        return Verdict(False, GEOMETRY, str(exc))
    return Verdict(True)


def check(
    labels: list[str],
    *,
    material: str = "",
    concept: str = "",
    parts: tuple[str, ...] | list[str] = (),
    blind_solved: dict[str, int] | None = None,
    key: dict[str, int] | None = None,
) -> Verdict:
    """Steps 3 and 4 of §4.16, on a diagram that already parsed.

    `parts` is the curated template's list for this concept, when it has
    one. `blind_solved` is what the independent model placed, `key` is the
    truth. `None` means the solve did not run or did not answer — which
    FAILS, by the same fail-closed rule the item gates use: an unverified
    diagram is not a verified one.
    """
    short = [la for la in labels if len(la.strip()) < MIN_LABEL_CHARS]
    if short:
        return Verdict(False, TOO_SHORT,
                       f"these labels are too short to name a part: {short}")

    # A structure with two of one part (a sarcomere's two Z-discs) is drawn
    # with two slots and one name. A chip answers ONE slot, so the item
    # would be refused as a shape after every other check had passed, with
    # no redraw. Caught here it is a schema fault, which gets its retry.
    names = [normalize_text(la) for la in labels]
    twice = sorted({la for la, name in zip(labels, names, strict=True)
                    if names.count(name) > 1})
    if twice:
        return Verdict(
            False, SCHEMA,
            f"two slots carry the same label: {twice}. Label each part once, "
            "or tell them apart (left, right; outer, inner).",
        )

    # The concept name counts as material, and so does a curated template's
    # part list: a person wrote down what a diagram of "the neuron" labels,
    # which is the one thing known about it on a course with no lecture
    # indexed yet. Refusing those parts would mean a library-less course
    # never sees a diagram at all; accepting ANY part would let the drawer
    # label a neuron with whatever it liked.
    haystack = " ".join([material, concept, *parts]).strip()
    share = grounded_share(labels, haystack)
    if share < MIN_GROUNDED_SHARE:
        return Verdict(
            False, UNGROUNDED,
            "label parts the material discusses; these were not found in it",
        )

    if key is None:
        return Verdict(False, BLIND_SOLVE, "no key to check the solve against")
    if blind_solved is None:
        # Fail-closed: the same rule A124 uses on a check item's key. An
        # unavailable verifier is not a pass.
        return Verdict(False, BLIND_SOLVE, "the blind solve did not answer")
    if BLIND_SOLVE_MUST_BE_PERFECT and blind_solved != key:
        wrong = sorted(
            slot for slot, index in key.items() if blind_solved.get(slot) != index
        )
        return Verdict(
            False, BLIND_SOLVE,
            f"a solver with only the drawing could not place: {wrong}. Make "
            "those parts visually distinguishable.",
        )
    return Verdict(True)


def should_retry(verdict: Verdict, attempt: int, max_attempts: int) -> bool:
    """Spec §4.16 step 3: one regeneration, and only for a fixable fault."""
    return not verdict.ok and verdict.retryable and attempt < max_attempts


def substitution_note(concept: str) -> str:
    """What the preview says when the diagram could not be drawn (§16.4).

    Names the concept and what happened, because "a question was replaced"
    with no reason reads as a bug. It does NOT say the model failed — that
    is our problem, not something to explain to a student mid-quiz.
    """
    return f"We couldn't draw a clear diagram for {concept}, so this is a written question instead."


#: Spec §4.16: what the student is told about a diagram we drew. Shown on
#: every generated one — a student should always know which diagrams came
#: from their course and which came from us.
AI_DRAWN_LABEL = "AI-drawn diagram (simplified)"


__all__ = [
    "AI_DRAWN_LABEL",
    "BLIND_SOLVE",
    "GEOMETRY",
    "MIN_GROUNDED_SHARE",
    "MIN_LABEL_CHARS",
    "ONE_PER_CONCEPT",
    "SCHEMA",
    "TOO_SHORT",
    "UNGROUNDED",
    "Verdict",
    "check",
    "grounded_share",
    "shape_verdict",
    "should_retry",
    "substitution_note",
]
