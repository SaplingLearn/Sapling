"""Evidence model (spec §5, §13 A1) and §3.1 observation weights.

The only input shape apply_graph_update accepts on the loop path. Weights
are DERIVED from the flags here: the `weight` a caller passes is replaced by
evidence_weight(ev) at validation, and apply_graph_update journals that
number. No LLM, no db: this module is data + arithmetic.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    StrictStr,
    field_validator,
    model_serializer,
    model_validator,
)

from learning.params import (
    CHANNELS,
    EVIDENCE_MIN_PARTS,
    GRADER_LOW_CONFIDENCE,
    LADDER_MAX_RUNG,
    PROPAGATION_CHANNEL,
    PROBE_DIFFICULTY_SHIFT,
    RUNG_ASSISTED_MIN,
    RUNG_NO_CREDIT_MIN,
    SITTING_WINDOW_HOURS,
    STRONG_CHANNELS,
    NEAR_CREDIT_MIN,
    STUDENT_CONFIDENCE_LEVELS,
    SURFACE_TYPE_MAX_CHARS,
    WEIGHT_ASSISTED,
    WEIGHT_LOW_CONFIDENCE,
    WEIGHT_MULTI_CONCEPT,
    WEIGHT_NEAR,
    WEIGHT_PART_MIN,
    WEIGHT_SAME_SESSION_RECHECK,
    WEIGHT_SAME_SITTING,
)

#: The item's channel (spec §5). §13 A1: there is no "idk" channel; an
#: explicit "I don't know" is `idk=True` on the item's channel. Equal to
#: params.CHANNELS and fsrs.RATING_CHANNELS (pinned by test).
Channel = Literal["free_response", "mc_reasoned", "mc", "teachback_llm", "chat_turn"]

#: Which backend produced an evidence verdict (spec §5, §13 A22). "jev" is PKG-15's.
#: A model verdict names the provider of the grader slot whose run it stands on,
#: `_second` for grader_second (spec §13 A116: agents.grader.run_backend).
#: Equal to the node_mastery_events.grader_backend CHECK list (pinned by test).
GraderBackend = Literal[
    "deterministic", "gemini", "gemini_second", "claude", "claude_second", "jev"
]

#: PKG-10 (spec §3.3): the slip / misconception / novice rule's verdict on one
#: graded attempt — the six §3.3 verdicts plus "none" for a plain correct
#: answer with nothing to diagnose. learning.misconceptions.Verdict is this.
MisconceptionVerdict = Literal[
    "none", "unknown", "slip", "misconception", "gap", "not_known", "novice"
]

#: Spec §13 A127: the student's stated confidence on a check, probe or review
#: answer — the labels of params.STUDENT_CONFIDENCE_LEVELS (pinned by test), the
#: answer bodies' enum. Optional everywhere: a skip is absent, never a default.
StudentConfidence = Literal["guessing", "fairly_sure", "sure"]


def stated_confidence(label: str | None, *, idk: bool = False) -> float | None:
    """Spec §13 A127: a stated confidence label on the §3.3 rule's 0..1 scale
    (params.STUDENT_CONFIDENCE_LEVELS). None for no label — a skipped control
    is absent, never a default — and for an idk: "I don't know" states no
    confidence in an answer. An unknown label raises KeyError (the body models
    refuse one first)."""
    if idk or label is None:
        return None
    return STUDENT_CONFIDENCE_LEVELS[label]


class PlanningPersistenceUnavailable(RuntimeError):
    """A durable learning-readiness write/read failed; retry, never guess."""


class PlanningProvenance(BaseModel):
    """Trusted item/route provenance, attached only after the final help read."""

    model_config = ConfigDict(extra="forbid", strict=True)
    check_item_id: StrictStr = Field(min_length=1)
    difficulty: StrictInt
    synthetic_idk: StrictBool
    previously_seen: StrictBool

    @field_validator("difficulty")
    @classmethod
    def _known_difficulty(cls, value):
        if value not in PROBE_DIFFICULTY_SHIFT:
            raise ValueError("unknown diagnostic difficulty")
        return value


class PlanningObservation(PlanningProvenance):
    """IDs/flags only; an append-only record of the final actual Evidence."""

    node_id: StrictStr = Field(min_length=1)
    question_hash: StrictStr = Field(min_length=1)
    channel: Channel
    correct: StrictBool
    idk: StrictBool
    assisted: StrictBool
    max_rung: StrictInt = Field(ge=0, le=LADDER_MAX_RUNG)
    same_session_recheck: StrictBool
    independent: StrictBool

    @model_validator(mode="after")
    def _consistent(self):
        if self.idk and self.correct:
            raise ValueError("idk cannot be correct")
        if self.synthetic_idk and not self.idk:
            raise ValueError("synthetic idk must be an unknown outcome")
        if self.assisted != (self.max_rung >= RUNG_ASSISTED_MIN):
            raise ValueError("help flags disagree")
        expected = not (
            self.max_rung
            or self.assisted
            or self.same_session_recheck
            or self.synthetic_idk
            or self.previously_seen
        )
        if self.independent is not expected:
            raise ValueError("independence disagrees with final provenance")
        return self


#: node_mastery_events.event_type for rows written by the evidence path (spec §4).
EVIDENCE_EVENT_TYPE = "evidence"
#: graph_edges.relationship_type the propagation walks (spec §3.1).
PREREQ_RELATIONSHIP_TYPE = "prerequisite"

__all__ = [
    "EVIDENCE_EVENT_TYPE",
    "NEAR_CREDIT_MIN",  # re-exported from params: one name, one value
    "PREREQ_RELATIONSHIP_TYPE",
    "PROPAGATION_CHANNEL",  # re-exported from params: one name, one value
    "Channel",
    "Evidence",
    "GraderBackend",
    "MisconceptionVerdict",
    "StudentConfidence",
    "WeightFactor",
    "evidence_weight",
    "flush_pending",
    "in_same_sitting",
    "is_strong_channel",
    "stated_confidence",
    "weight_factors",
]


class Evidence(BaseModel):
    node_id: str
    channel: Channel  # the ITEM's channel
    idk: bool = False  # §13 A1: explicit "I don't know" → incorrect, S_IDK, channel's G
    correct: bool
    assisted: bool = False  # any rung H1..H3 used before the answer
    max_rung: int = Field(default=0, ge=0, le=LADDER_MAX_RUNG)
    weight: float = Field(default=1.0, ge=0.0, le=1.0)  # derived: evidence_weight(self)
    session_id: str | None = None
    check_item_id: str | None = None
    question_hash: str | None = None
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)  # grader confidence
    # Spec §13 A127: the STUDENT's stated confidence (stated_confidence of the
    # answer's label), journaled as node_mastery_events.student_confidence for
    # the metacognitive calibration report. Never the grader's `confidence`
    # above, never a weight (evidence_weight does not read it); None = none
    # stated (a skip, an idk, the post-test). The quiz states one since §13
    # A132 (learning/quiz_evidence.py).
    student_confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    same_session_recheck: bool = False
    # Spec §13 A141: the observation is a multi-concept item's, recorded on its
    # apex concept — evidence_weight applies WEIGHT_MULTI_CONCEPT. The journal
    # keeps the derived weight (as for every factor) and, since migration
    # 20261108205812, the flag itself: node_mastery_events.multi_concept is
    # true on such a row and NULL on every other (graph_service names the key
    # only then), because the item's own row can be withdrawn or retired.
    # Absent from the dump, so from the fingerprint, when False.
    multi_concept: bool = False
    # Spec §13 A171 (quiz v2 §8.2): how many parts the item this answer came
    # from has. One part of a five-part case is one observation at a fifth of
    # the weight, floored at WEIGHT_PART_MIN, so the case is worth about one
    # observation rather than five. None (the default) is an item with no
    # parts, and dumps nothing, so every evidence row written before A171 —
    # and every one the loop writes now — has the dict it always had.
    part_of: int | None = Field(default=None, ge=EVIDENCE_MIN_PARTS)
    # Spec §13 A161 (quiz v2 §8.2): a structured answer at or above
    # NEAR_CREDIT_MIN but short of full marks. Counted as a CORRECT
    # observation at half weight: treating "one adjacent swap" as a miss
    # would lower belief for a student who has the idea. Refused on a wrong
    # answer and on any channel but mc_reasoned (the structured types').
    near: bool = False
    # Spec §13 A162 (quiz v2 §3.6, §19.4 Q3): which of the 26 quiz v2 question
    # types produced this observation, and which part of it. Journaled as
    # plaintext columns on node_mastery_events so the per-type item statistics
    # (A131) and the format profile keep working after the item's own row is
    # gone. NULL on every row the loop writes, so nothing it journals changed.
    surface_type: str | None = Field(default=None, max_length=SURFACE_TYPE_MAX_CHARS)
    part_index: int | None = Field(default=None, ge=0)
    # Spec §13 A168 (quiz v2 §5.2, §19.4 Q9): the written answer quotes a run
    # of text the student was SHOWN for this item. Still graded and still
    # scored; for EVIDENCE it is assisted, because copying the passage into
    # the box says nothing about whether they understood it. Derived in code
    # from the copy check, never passed by a caller — like `assisted` itself,
    # which this sets. Absent from the dump when False.
    copied: bool = False
    # Spec §13 A157 (same sitting): a later graded answer on this concept in
    # the same sitting (learning.evidence.in_same_sitting) — evidence_weight applies
    # WEIGHT_SAME_SITTING. Set by the single writer only (graph_service), like
    # a writer-forced recheck; the journal keeps the derived weight, which is
    # what the A123 replay reads. Absent from the dump when False.
    same_sitting: bool = False
    grader_backend: GraderBackend | None = None  # A22 provenance; PKG-05 reopen of PKG-03
    # PKG-10 reopen of PKG-03 (spec §5): the rule's verdict (None when it did not
    # run) and the key the student's reason matched (A22). No column journals
    # them (spec §4): the durable record is the `misconceptions` row.
    verdict: MisconceptionVerdict | None = None
    wrong_key: str | None = None
    # NULL/absent for legacy, quiz, review and posttest evidence. Never infer it.
    planning_provenance: PlanningProvenance | None = None
    # A route-owned grading claim, never supplied by a model or a client.
    # One flush batch uses one identity for transactional replay/reconciliation.
    operation_id: str | None = None
    # Trusted route time for replayable grades; absent keeps commit-order semantics.
    observed_at: datetime | None = None

    @field_validator("observed_at")
    @classmethod
    def _observed_time(cls, value):
        if value is not None:
            if value.tzinfo is None or value.utcoffset() is None:
                raise ValueError("Evidence observation time must include a timezone")
            return value.astimezone(timezone.utc)
        return value

    @field_validator("operation_id")
    @classmethod
    def _operation_identity(cls, value):
        if value is None:
            return value
        try:
            canonical = str(UUID(value))
        except (ValueError, TypeError, AttributeError):
            raise ValueError("Invalid evidence operation identity") from None
        if canonical != value:
            raise ValueError("Evidence operation identity must be a canonical UUID")
        return value

    @model_validator(mode="after")
    def _consistency(self) -> Evidence:
        if self.idk and self.correct:
            raise ValueError("idk evidence cannot be correct")
        # §13 A161: `near` is a softening of a CORRECT answer on a structured
        # item. On a wrong answer it would invent credit, and on a free text
        # or teach-back answer there is no "nearly the right order" to soften.
        if self.near:
            if not self.correct:
                raise ValueError("near evidence must be correct")
            if self.channel != "mc_reasoned":
                raise ValueError("near applies only to the structured channel")
        # §13 A168: a copied answer is an assisted one. Set BEFORE the rung
        # reconciliation below, so a copied answer with no hint still reads
        # as H1 and `evidence_weight` halves it exactly once — copying and
        # taking a hint are the same amount of help, not two.
        if self.copied and self.correct:
            self.assisted = True
        # §13 A162: a part index with no part count names a part of nothing,
        # and would journal a part number the item statistics cannot read.
        if self.part_index is not None:
            if self.part_of is None:
                raise ValueError("part_index needs the item's part_of")
            if self.part_index >= self.part_of:
                raise ValueError("part_index is past the end of the item")
        if self.max_rung >= RUNG_ASSISTED_MIN:
            # Rungs unlock in order (PKG-06 gates), so any rung means H1 was used.
            self.assisted = True
        elif self.assisted:
            # And assisted means a rung H1..H3 was used (spec §5), so an
            # assisted answer with no rung is read as H1: fsrs.rating_for keys
            # on max_rung (Hard) and must agree with the assisted BKT weight.
            self.max_rung = RUNG_ASSISTED_MIN
        self.weight = evidence_weight(self)
        if self.planning_provenance is not None and (
            self.check_item_id != self.planning_provenance.check_item_id or not self.question_hash
        ):
            raise ValueError("planning provenance does not bind this check item")
        return self

    @model_serializer(mode="wrap")
    def _dump(self, handler):
        """Spec §13 A141, A157, A161, A162, A168, A171: `multi_concept`,
        `same_sitting`, `part_of`, `near`, `surface_type`, `part_index` and
        `copied` are dumped only when set, so every other observation's dict — the
        pending evidence a grade checkpoint seals, its fingerprint, its
        receipt — is exactly what it was before the field existed (an older
        sealed checkpoint reads the default)."""
        data = handler(self)
        if isinstance(data, dict):
            if not self.multi_concept:
                data.pop("multi_concept", None)
            if self.part_of is None:
                data.pop("part_of", None)
            if not self.near:
                data.pop("near", None)
            if self.surface_type is None:
                data.pop("surface_type", None)
            if self.part_index is None:
                data.pop("part_index", None)
            if not self.copied:
                data.pop("copied", None)
            # Spec §13 A157: the same for `same_sitting`, which only the writer sets.
            if not self.same_sitting:
                data.pop("same_sitting", None)
        return data


def planning_observation(ev: Evidence) -> dict | None:
    """Derive from final Evidence, after refloor and writer-forced rechecks."""
    provenance = ev.planning_provenance
    if provenance is None:
        return None
    return PlanningObservation(
        **provenance.model_dump(),
        node_id=ev.node_id,
        question_hash=ev.question_hash,
        channel=ev.channel,
        correct=ev.correct,
        idk=ev.idk,
        assisted=ev.assisted,
        max_rung=ev.max_rung,
        same_session_recheck=ev.same_session_recheck,
        independent=not (
            ev.max_rung
            or ev.assisted
            or ev.same_session_recheck
            or provenance.synthetic_idk
            or provenance.previously_seen
        ),
    ).model_dump()


def is_strong_channel(channel: str) -> bool:
    """Spec §3.1 channel table, `strong?` column (params.STRONG_CHANNELS).
    An unknown channel, "idk" included, raises ValueError."""
    if channel not in CHANNELS:
        raise ValueError(f"unknown channel {channel!r}")
    return channel in STRONG_CHANNELS


def evidence_weight(ev: Evidence) -> float:
    """Product of the applicable §3.1 weights, from the flags only.

    0.0 means "no upward BKT evidence" (spec §3.3: correct after H4–H6);
    apply_graph_update then leaves p_known untouched and lets FSRS record
    the Again rating. A wrong answer (idk included) at any rung is a standard
    incorrect observation: WEIGHT_ASSISTED applies to correct answers only.
    A multi-concept item's observation on its apex (spec §13 A141) is a
    partial one either way: WEIGHT_MULTI_CONCEPT for a correct and a wrong
    answer alike. So is one part of a multi-part item (A171): a part of a
    wrong answer is still only a part.
    """
    if ev.correct and ev.max_rung >= RUNG_NO_CREDIT_MIN:
        return 0.0
    w = 1.0
    for factor in weight_factors(ev):
        w *= _factor_weight(factor, ev)
    return w


#: #866 K07: the §3.1 factors that reduce an observation's weight, by name —
#: what a verdict says a correct answer counted only partly for.
WeightFactor = Literal[
    "hint", "recheck", "low_confidence", "multi_concept", "part", "near", "same_sitting"
]

_FACTOR_WEIGHT: dict[str, float] = {
    "hint": WEIGHT_ASSISTED,
    "recheck": WEIGHT_SAME_SESSION_RECHECK,
    "low_confidence": WEIGHT_LOW_CONFIDENCE,
    "multi_concept": WEIGHT_MULTI_CONCEPT,
    "near": WEIGHT_NEAR,
    "same_sitting": WEIGHT_SAME_SITTING,
}


def _factor_weight(factor: WeightFactor, ev: Evidence) -> float:
    """The multiplier for one factor. Every factor but `part` is a constant;
    `part` is 1/part_of, floored at WEIGHT_PART_MIN (§13 A171), so it is the
    one that has to read the observation."""
    if factor == "part":
        return max(1.0 / float(ev.part_of or 1), WEIGHT_PART_MIN)
    return _FACTOR_WEIGHT[factor]


def weight_factors(ev: Evidence) -> list[WeightFactor]:
    """The reduced-weight factors evidence_weight multiplies for `ev`, in its
    order: a correct answer after H1..H3 (`hint`), a same-session re-check
    (A76, `recheck`), a low-confidence grade (`low_confidence`), a
    multi-concept apex (A141, `multi_concept`), one part of a multi-part item
    (A171, `part`), a nearly-right structured answer (A161, `near`) and a
    later answer on the concept in the same sitting (A157, `same_sitting`).
    Empty for a full-weight observation, and for a correct answer after
    H4..H6, whose weight is 0 for the rung alone (§3.3)."""
    if ev.correct and ev.max_rung >= RUNG_NO_CREDIT_MIN:
        return []
    factors: list[WeightFactor] = []
    if ev.correct and ev.assisted:
        factors.append("hint")
    if ev.same_session_recheck:
        factors.append("recheck")
    if ev.confidence is not None and ev.confidence < GRADER_LOW_CONFIDENCE:
        factors.append("low_confidence")
    if ev.multi_concept:
        factors.append("multi_concept")
    if ev.part_of:
        factors.append("part")
    if ev.near:
        factors.append("near")
    if ev.same_sitting:
        factors.append("same_sitting")
    return factors


def in_same_sitting(last_review_at: datetime | None, now: datetime) -> bool:
    """Spec §13 A157: the concept already had a graded answer of its own in
    this sitting — its last one (learner_state.fsrs_last_review_at, which
    only a graded observation moves, never a neighbour's propagation) is less
    than SITTING_WINDOW_HOURS before `now`. An earlier answer in the same
    operation shares `now`, so it counts."""
    if last_review_at is None:
        return False
    return timedelta(0) <= now - last_review_at < timedelta(hours=SITTING_WINDOW_HOURS)


def flush_pending(deps, course_id: str | None) -> list:
    """Persist `deps.pending_evidence` through the single graph writer, once.

    Called by the ROUTE after grade_answer (PKG-07's /check/answer, A16), never
    by grade_answer itself. Empty list → `[]` and no call. Otherwise ONE
    apply_graph_update call with a snapshot of the list; errors propagate, and
    the list is cleared only after a successful write so the route can decide
    whether to retry or report. Returns apply_graph_update's changes.
    """
    if not deps.pending_evidence:
        return []
    # Local import: services.graph_service imports this module (PKG-03), so a
    # module-level import here would be circular.
    from services.graph_service import apply_graph_update

    changes = apply_graph_update(deps.user_id, {"evidence": list(deps.pending_evidence)}, course_id)
    deps.pending_evidence.clear()
    return changes
