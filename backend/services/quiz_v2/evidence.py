"""One graded answer → the observations it is evidence of (spec §8.2).

This is the whole of what the quiz tells the learner model, and it is PURE:
it takes a grade and some facts about the item and the student, and returns a
list of ``Evidence``. It reads no database, calls no model, and writes
nothing — ``apply_graph_update`` is the single writer (learning-loop
invariant 1) and the item service hands it this list.

The four decisions it makes, in order:

**1. Is this evidence at all?** (:func:`exclusions`) An item the gates did not
verify, one carrying an evidence-excluding lint flag, one whose key was not
written from course material (Trov #175), a reported item, a
concept the farm guard has already counted today, a re-served revealed item,
a self-assessed "couldn't check": each is scored and shown to the student and
records NOTHING. The reason comes back with the list so the summary can say
why the bar did not move.

**2. Which channel?** (:data:`CHANNEL_FOR_TYPE`) Spec §8.2's table, by how
GUESSABLE the format is. A single pick is ``mc``; a pick that needs a reason,
and every structured type, is ``mc_reasoned``; typed text is
``free_response``; an explanation is ``teachback_llm``. The grader may have
decided a part's channel itself (a compare cell is a choice or free text
depending on the item), and when it did, that wins.

**3. One observation or several?** A multi-part item is one observation per
part, each carrying ``part_of`` so the whole item is worth about one
observation (A171). A ``why`` is two: the answer on ``mc`` and the reason on
``mc_reasoned``.

**4. At what weight?** Never computed here. The flags — assisted, recheck,
near, part_of, multi_concept, low grader confidence — are set from what
happened, and ``evidence_weight`` derives the number (invariant 3).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

from learning.evidence import Channel, Evidence
from learning.params import NEAR_CREDIT_MIN, RUNG_ASSISTED_MIN
from services.quiz_v2.catalog import BY_KEY
from services.quiz_v2.grading.result import CORRECT, Grade, PartMark

#: Spec §8.2's channel table: the channel each type's whole-item observation
#: lands on. Parts can override it (a compare cell, a case part), and the
#: grader says so on the PartMark.
CHANNEL_FOR_TYPE: dict[str, Channel] = {
    # A single pick, guessable at 1/n.
    "mc": "mc",                 # the single-answer form; multi is reasoned
    "tf": "mc",
    "predict": "mc",
    "manip": "mc",
    "data": "mc",               # the single-choice form; parts are reasoned
    # A pick that needs a reason, and every structured answer: much harder to
    # guess, so a correct one says more.
    "why": "mc_reasoned",
    "design": "mc_reasoned",
    "passage": "mc_reasoned",
    "case": "mc_reasoned",
    "sequence": "mc_reasoned",
    "sort": "mc_reasoned",
    "connect": "mc_reasoned",
    "label": "mc_reasoned",
    "build": "mc_reasoned",
    "compare": "mc_reasoned",
    "highlight": "mc_reasoned",
    "position": "mc_reasoned",
    "sketch": "mc_reasoned",
    # Typed, with nothing to pick from.
    "fill": "free_response",
    "short": "free_response",
    "calc": "free_response",
    "steps": "free_response",
    "flaw": "free_response",
    "scenario": "free_response",
    # Explaining it back: the weakest strong-sounding channel, because an
    # explanation can sound right without being right.
    "explain": "teachback_llm",
    "dialogue": "teachback_llm",
}

if set(CHANNEL_FOR_TYPE) != set(BY_KEY):  # pragma: no cover - import-time guard
    raise RuntimeError(
        "quiz v2 evidence channels and catalog disagree: "
        f"{sorted(set(BY_KEY) ^ set(CHANNEL_FOR_TYPE))}"
    )

#: Spec §8.2: these types are structured enough for the `near` flag. The
#: others have no "nearly the right order" to soften.
NEAR_TYPES: frozenset[str] = frozenset(
    {"sequence", "sort", "connect", "label", "highlight", "position", "sketch"}
)

#: Spec §8.2 "Multi-part items", exactly: these and no others write one
#: observation PER PART. The list is explicit rather than derived from "does
#: the grade have parts", because almost every grade has parts — a sort has
#: one per item, a label one per slot — and those are one answer in pieces,
#: not several answers. Getting five of six items into the right bucket is
#: ONE observation about one category boundary (softened by `near`), while
#: answering four sub-questions of a case is four separate things the student
#: did or did not know.
MULTI_PART_TYPES: frozenset[str] = frozenset(
    {"case", "passage", "design", "steps", "data", "why"}
)

#: Why an answer recorded nothing (spec §8.2 "Exclusions"). The summary says
#: it in the student's words through services/quiz/unmoved.py's copy.
Exclusion = Literal[
    "not_verified",      # A145: the item gates did not verify the question
    "lint_excluded",     # A132: a cue could have produced the answer
    "practice_only",     # Trov #175: the key was not written from course material
    "reported",          # the student reported the item
    "farm_guarded",      # A100: this concept already counted in the window
    "revealed",          # a re-served item whose key the student has seen
    "self_assessed",     # §5.4: "I got it" is not a measurement
    "no_concept",        # the concept was deleted mid-session (§11)
    "ungraded",          # the grader could not decide (§5.4)
    "skipped",
]


@dataclass(frozen=True)
class ItemFacts:
    """Everything about the item and the attempt the mapping needs.

    A dataclass rather than the stored row so this module stays pure and
    testable: the item service reads the row, the gates and the ledger, and
    fills this in.
    """

    type_key: str
    concept_node_id: str | None
    #: Spec §3.2: evidence also flows here, at a reduced weight.
    secondary_concept_ids: tuple[str, ...] = ()
    question_hash: str | None = None
    session_id: str | None = None
    #: A145: `verified` is evidence, `practice` is served but never evidence.
    gate_status: str = "verified"
    #: A132: the evidence-excluding lint codes this item carries.
    lint_flags: tuple[str, ...] = ()
    #: Trov #175: the item's key was written from course material (or the
    #: catalog) alone. Only material the course itself produced writes keys
    #: that count; an item written from the student's own notes or work, or
    #: from nothing the course produced, is practice. The item service decides
    #: it from the item's stored `key_source`.
    key_course_material: bool = True
    reported: bool = False
    #: A100: the concept already earned evidence inside the rolling window.
    farm_guarded: bool = False
    #: A revealed item re-served (the retry round serves isomorphs instead).
    revealed: bool = False
    #: The highest ladder rung served on this item, from the help ledger.
    max_rung: int = 0
    #: Attempt 2 after a wrong main-round answer: a same-session re-check.
    same_session_recheck: bool = False
    #: A141: the item combines an apex with its prerequisites.
    multi_concept: bool = False
    #: A168 (spec §5.2): the written answer quoted a run of what the student
    #: was shown. Decided by services/quiz_v2/grading/copy_check.py.
    copied: bool = False
    #: The student's stated confidence, as its 0..1 level. Stored for
    #: calibration and misconceptions; NEVER a weight (spec §9.4).
    student_confidence: float | None = None
    #: The AI grader's confidence, when one ran. Below the loop's threshold
    #: it halves the weight, by the loop's existing rule.
    grader_confidence: float | None = None
    grader_backend: str | None = None
    #: The operation this answer's evidence commits under: the response id,
    #: so a retried POST writes nothing new (spec §8.1).
    operation_id: str | None = None
    observed_at: object | None = None


@dataclass(frozen=True)
class Mapping:
    """The observations an answer produced, and why it produced none."""

    evidence: list[Evidence] = field(default_factory=list)
    excluded: list[Exclusion] = field(default_factory=list)

    @property
    def moved(self) -> bool:
        return bool(self.evidence)


#: A132's codes, read from the loop so there is one list.
def _lint_excluding(flags: tuple[str, ...]) -> bool:
    from learning.quiz_evidence import evidence_exclusion

    return bool(evidence_exclusion(flags))


def exclusions(grade: Grade, facts: ItemFacts) -> list[Exclusion]:
    """Every reason this answer is not evidence, in the order the summary
    reads them. Empty means it counts.

    All of them are collected rather than the first: the summary says "none of
    these could move your mastery, because ..." and a student whose session
    hit two different reasons should see both.
    """
    reasons: list[Exclusion] = []
    if grade.outcome == "skipped":
        reasons.append("skipped")
    if grade.outcome == "ungraded":
        # §5.4: the grader could not decide, so nothing is recorded — for a
        # right answer and a wrong one alike (invariant 28, symmetric
        # missingness). The self-assessment that follows is not a measurement.
        reasons.append("ungraded")
    if facts.concept_node_id is None:
        reasons.append("no_concept")
    if facts.gate_status != "verified":
        reasons.append("not_verified")
    if _lint_excluding(facts.lint_flags):
        reasons.append("lint_excluded")
    if not facts.key_course_material:
        reasons.append("practice_only")
    if facts.reported:
        reasons.append("reported")
    if facts.farm_guarded:
        reasons.append("farm_guarded")
    if facts.revealed:
        reasons.append("revealed")
    return reasons


def _channel_for(facts: ItemFacts, part: PartMark | None, multi: bool) -> Channel:
    """The channel this observation lands on.

    The grader's own answer wins when it gave one: only it knows whether a
    compare cell was a pick or free text, or whether an mc was multi-select.
    """
    if part is not None and part.channel:
        # The grader states one of the loop's channels; narrowing it here
        # rather than annotating PartMark keeps the grading package free of
        # a learning import.
        return part.channel  # type: ignore[return-value]
    if facts.type_key == "mc" and multi:
        return "mc_reasoned"
    return CHANNEL_FOR_TYPE[facts.type_key]


def _observation(
    node_id: str,
    facts: ItemFacts,
    *,
    channel: Channel,
    correct: bool,
    near: bool = False,
    part_of: int | None = None,
    part_index: int | None = None,
) -> Evidence:
    """One Evidence. Every flag comes from what happened; the WEIGHT is
    derived by ``evidence_weight`` and never passed in (invariant 3)."""
    return Evidence(
        node_id=node_id,
        channel=channel,
        correct=correct,
        near=near,
        part_of=part_of,
        part_index=part_index,
        surface_type=facts.type_key,
        # A99 / §8.2: the help floor. A correct answer after any rung is
        # assisted, and the model halves it; a wrong one is a standard
        # incorrect observation at any rung.
        assisted=facts.max_rung >= RUNG_ASSISTED_MIN,
        max_rung=facts.max_rung,
        same_session_recheck=facts.same_session_recheck,
        multi_concept=facts.multi_concept,
        copied=facts.copied,
        session_id=facts.session_id,
        question_hash=facts.question_hash,
        confidence=facts.grader_confidence,
        student_confidence=facts.student_confidence,
        grader_backend=facts.grader_backend,  # type: ignore[arg-type]
        operation_id=facts.operation_id,
        observed_at=facts.observed_at,  # type: ignore[arg-type]
    )


def map_answer(grade: Grade, facts: ItemFacts) -> Mapping:
    """The observations one graded answer is evidence of (spec §8.2).

    Never partially records: either the answer is evidence and every
    observation it produced comes back, or it is not and the reasons do.

    Raises ValueError on a PROVISIONAL grade — one with parts still waiting
    for the rubric grader. Evidence is written once, from the final grade;
    mapping a provisional one would record a case's choice parts as the whole
    answer and then have no way to take it back.
    """
    if not grade.is_final:
        raise ValueError(
            f"{facts.type_key}: evidence from a provisional grade "
            f"(waiting on {grade.needs_ai})"
        )
    reasons = exclusions(grade, facts)
    if reasons or facts.concept_node_id is None:
        return Mapping(excluded=reasons)

    node_id = facts.concept_node_id
    parts = [p for p in grade.parts if p.correct is not None]

    if facts.type_key in MULTI_PART_TYPES and len(parts) > 1:
        # One observation per part, each carrying part_of so the whole item
        # is worth about one observation rather than n (A171).
        evidence = [
            _observation(
                node_id, facts,
                channel=_channel_for(facts, part, _is_multi(grade)),
                correct=bool(part.correct),
                part_of=len(parts),
                part_index=index,
            )
            for index, part in enumerate(parts)
        ]
    else:
        # One observation for the whole item, including every structured
        # type: a sort is one decision about one category boundary, however
        # many chips it has.
        channel = _channel_for(facts, parts[0] if parts else None, _is_multi(grade))
        near = _near_credit(facts, grade)
        correct = grade.outcome == CORRECT or near
        evidence = [_observation(node_id, facts, channel=channel,
                                 correct=correct, near=near and channel == "mc_reasoned")]

    evidence.extend(_secondary(evidence[0], facts))
    return Mapping(evidence=evidence)


def _is_multi(grade: Grade) -> bool:
    """Whether an `mc` was a select-all. The grader says so by putting the
    part on the reasoned channel."""
    return any(p.channel == "mc_reasoned" for p in grade.parts)


def _near_credit(facts: ItemFacts, grade: Grade) -> bool:
    """A structured answer at or above the threshold counts as correct —
    at half weight, which `near` applies."""
    return (
        facts.type_key in NEAR_TYPES
        and NEAR_CREDIT_MIN <= grade.credit < 1.0
    )


#: Spec §3.2: an item's secondary concepts get the same observation at a
#: reduced weight. Expressed as a part of a notional three-part item, because
#: `Evidence` derives every weight from its flags and has no free-form one:
#: 1/3 is the closest the model can express to §3.2's 0.3, and it is derived
#: in code rather than passed in (invariant 3).
SECONDARY_PART_OF = 3


def _secondary(primary: Evidence, facts: ItemFacts) -> list[Evidence]:
    """The same observation on the item's secondary concepts.

    Only the first observation of a multi-part item is echoed: a case with
    five parts and two secondary concepts would otherwise write ten extra
    rows for one answer.
    """
    return [
        _observation(
            node_id, facts,
            channel=primary.channel,
            correct=primary.correct,
            part_of=SECONDARY_PART_OF,
            part_index=0,
        )
        for node_id in facts.secondary_concept_ids
        if node_id and node_id != facts.concept_node_id
    ]


__all__ = [
    "CHANNEL_FOR_TYPE",
    "NEAR_TYPES",
    "SECONDARY_PART_OF",
    "MULTI_PART_TYPES",
    "Exclusion",
    "ItemFacts",
    "Mapping",
    "exclusions",
    "map_answer",
]
