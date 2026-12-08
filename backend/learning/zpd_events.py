"""Typed emit helpers for the zpd.* events (spec §6). Payloads carry ids,
counts, enums and bools only — never student or tutor text.

Keyword-only thin wrappers over `services.events_service.log_event`. Like
log_event they never raise into a request: a payload that cannot be built, or
that holds a string longer than params.EVENT_PAYLOAD_STR_MAX or a value that
is not None/bool/int/float/str/list/dict (a caller bug that could log student
or tutor text into the plaintext events table), is dropped with a log line.
The payload's `request_id` (zpd.leak) is exempt from the length cap: it is the
same value as the events row's request_id column (request_context accepts up
to 128 chars). Emitted by nobody in PKG-06; PKG-07, PKG-08 and PKG-10 call
them; zpd.band_adjust and zpd.wheelspin are emitted by the check route's
graded-check path (spec §13 A122: services/loop/checkpoint.py::_emit_band_verdict).
zpd.step's `earnest_blocked` key (spec §13 A109) is read by
`learning.earnest_revise`, outside this layer (the admin KPI and the nightly
metrics script must not import a PKG-06 module); zpd.attempt (spec §13 A133,
A134: one hint-unlocking attempt's signals) by `learning.help_abuse`, for the
same reason. The leak family's one event
outside zpd.*, learn.outside_leak (spec §13 A125: the integrity guard of the AI
surfaces outside the loop), is emitted here too, through the same text guard.
"""

from __future__ import annotations

import logging
from typing import Any, Callable, Literal

from learning import params
from learning.evidence import Channel, GraderBackend  # spec §5 (A22/A24, A116): one list
from learning.ladder import Rung
from learning.leak import Detector
from learning.arms import Variant
# BandTrigger: policy's (spec §13 A122), the one list policy.BAND_TRIGGERS maps verdicts onto
from learning.policy import Band, BandAction, BandTrigger, CeilingReason, Tier
from services.events_service import log_event

logger = logging.getLogger("sapling.learning.zpd_events")

Phase = Literal["probe", "plan", "teach", "check", "feedback", "close", "posttest"]  # A8: posttest
Rating = Literal["too_easy", "appropriate", "too_hard"]
#: Spec §13 A128: a step whose concept was taught with a failed course-material
#: retrieval. The only value: a step with nothing to report omits the key.
Retrieval = Literal["failed"]


def _is_plain(value: object) -> bool:
    """ids, counts, enums and bools only: short strings, numbers, None, and
    lists / string-keyed dicts of them."""
    if value is None or isinstance(value, (bool, int, float)):
        return True
    if isinstance(value, str):
        return len(value) <= params.EVENT_PAYLOAD_STR_MAX
    if isinstance(value, list):
        return all(_is_plain(v) for v in value)
    if isinstance(value, dict):
        return all(isinstance(k, str) and _is_plain(k) and _is_plain(v) for k, v in value.items())
    return False


def _emit(
    event_type: str,
    category: str,
    user_id: str,
    request_id: str | None,
    build: Callable[[], dict[str, Any]],
) -> None:
    try:
        payload = build()
    except Exception:  # noqa: BLE001 - best effort: an event whose payload cannot be built is dropped, not raised
        logger.warning("%s: payload could not be built; event dropped", event_type, exc_info=True)
        return
    # The request id is the events row's own column value too: never capped.
    checked = {
        k: v
        for k, v in payload.items()
        if not (k == "request_id" and isinstance(request_id, str) and v == request_id)
    }
    if not _is_plain(checked):
        logger.warning("%s: payload is not ids/counts/enums/bools only; event dropped", event_type)
        return
    log_event(
        event_type, category=category, user_id=user_id, request_id=request_id, payload=payload
    )


def emit_zpd_step(
    *,
    user_id: str,
    request_id: str | None,
    concept_id: str,
    question_hash: str,
    phase: Phase,
    channel: Channel,
    band: Band,
    ceiling: Rung,
    ceiling_reason: CeilingReason,
    first_attempt_correct: bool,
    n_attempts: int,
    max_rung_used: Rung,
    rungs: list[dict],
    time_to_first_attempt_ms: int | None,
    time_to_correct_ms: int | None,
    independent_time_ms: int | None,
    assisted: bool,
    confidence: float | None,
    fsrs_rating: int,
    p_known_before: float,
    p_known_after: float,
    r_before: float | None,
    item_difficulty: int,
    tier: Tier | None = None,
    grader_backend: GraderBackend | None = None,
    variant: Variant | None = None,
    session_id: str | None = None,
    earnest_blocked: bool = False,
    retrieval: Retrieval | None = None,
) -> None:
    def build() -> dict[str, Any]:
        payload: dict[str, Any] = {
            "concept_id": concept_id,
            "question_hash": question_hash,
            "phase": phase,
            "channel": channel,
            "band": band,
            "ceiling": int(ceiling),
            "ceiling_reason": CeilingReason(ceiling_reason).value,
            "first_attempt_correct": first_attempt_correct,
            "n_attempts": n_attempts,
            "max_rung_used": int(max_rung_used),
            "rungs": [{"rung": int(r["rung"]), "dwell_ms": int(r["dwell_ms"])} for r in rungs],
            "time_to_first_attempt_ms": time_to_first_attempt_ms,
            "time_to_correct_ms": time_to_correct_ms,
            "independent_time_ms": independent_time_ms,
            "assisted": assisted,
            "confidence": confidence,
            "fsrs_rating": int(fsrs_rating),
            "p_known_before": p_known_before,
            "p_known_after": p_known_after,
            "r_before": r_before,
            "item_difficulty": item_difficulty,
            # A109: /hint denied a rung at the ceiling or the H6 gate after a
            # genuine attempt on this step (the earnest-revise gate's numerator)
            "earnest_blocked": bool(earnest_blocked),
        }
        # A15/A24: present only when known — omitted, never zeroed or blanked.
        if tier is not None:
            payload["tier"] = tier
        if grader_backend is not None:
            payload["grader_backend"] = grader_backend
        # PKG-14 (A8): the concept's within-student arm variant, as the route knew it
        if variant is not None:
            payload["variant"] = variant
        # PKG-14 (A82): the loop session, so cost can be attributed per session;
        # omitted when there is none (the post-test), never blanked
        if session_id is not None:
            payload["session_id"] = session_id
        # A128: the step's concept was taught while course material could not
        # be retrieved (an outage, never "nothing matched") — so an analysis
        # can set such steps apart; omitted when no teach turn's retrieval failed
        if retrieval is not None:
            payload["retrieval"] = retrieval
        return payload

    _emit("zpd.step", "usage", user_id, request_id, build)


#: Spec §13 A134: which genuine-attempt rule judged an attempt — the §3.3 rule
#: ("standard", the default) or the strict one (the `help_gate_strict` flag).
AttemptGate = Literal["standard", "strict"]


def emit_zpd_attempt(
    *,
    user_id: str,
    request_id: str | None,
    session_id: str,
    question_hash: str,
    concept_id: str | None,
    band: Band,
    gate: AttemptGate,
    rung: Rung,
    since_pose_ms: int,
    alone_ms: int,
    gate_ms: int,
    novel: bool,
    standard: bool,
    strict: bool,
    counted: bool,
) -> None:
    """Spec §13 A133/A134: one hint-unlocking attempt (POST /step/attempt), as
    judged — the attempt's structured signals, never its text. `rung` is the
    step's rung when the attempt came (a counted attempt unlocks the next one);
    `alone_ms` the time since the latest help on the item (the last rung shown,
    else the pose) and `gate_ms` the band's independent-time gate; `novel` the
    strict rule's novelty verdict; `standard` / `strict` what each rule says
    of it; `counted` whether it counted (the rule `gate` names, at most one
    per rung anchor and never a repeat of a counted attempt). Read by
    learning/help_abuse.py (the admin help-abuse report)."""

    def build() -> dict[str, Any]:
        payload: dict[str, Any] = {
            "session_id": session_id,
            "question_hash": question_hash,
            "band": band,
            "gate": gate,
            "rung": int(rung),
            "since_pose_ms": int(since_pose_ms),
            "alone_ms": int(alone_ms),
            "gate_ms": int(gate_ms),
            "novel": bool(novel),
            "standard": bool(standard),
            "strict": bool(strict),
            "counted": bool(counted),
        }
        if concept_id is not None:  # omitted (never blanked) for an item with no node
            payload["concept_id"] = concept_id
        return payload

    _emit("zpd.attempt", "usage", user_id, request_id, build)


def emit_zpd_offer(*, user_id: str, request_id: str | None, accepted: bool, band: Band) -> None:
    _emit("zpd.offer", "usage", user_id, request_id, lambda: {"accepted": accepted, "band": band})


def emit_zpd_band_adjust(
    *,
    user_id: str,
    request_id: str | None,
    direction: BandAction,
    trigger: BandTrigger,
    window_stats: dict,
    ceiling_delta: int | None = None,
) -> None:
    """`ceiling_delta` (spec §13 A122): the rungs the verdict's ceiling clause
    moves the concept's band ceiling (−1 HARDER, +1 EASIER_CHECK_PREREQS, 0
    otherwise); present whenever the band controller emits, omitted only by a
    caller that has none."""

    def build() -> dict[str, Any]:
        payload: dict[str, Any] = {
            "direction": BandAction(direction).value,
            "trigger": trigger,
            "window_stats": dict(window_stats),
        }
        if ceiling_delta is not None:
            payload["ceiling_delta"] = int(ceiling_delta)
        return payload

    _emit("zpd.band_adjust", "usage", user_id, request_id, build)


def emit_zpd_wheelspin(
    *,
    user_id: str,
    request_id: str | None,
    concept_id: str,
    opps: int,
    unassisted_next: float | None,
    htc_k: float | None,
    prerequisite_ids: list[str],
) -> None:
    _emit(
        "zpd.wheelspin",
        "error",
        user_id,
        request_id,
        lambda: {
            "concept_id": concept_id,
            "opps": opps,
            "unassisted_next": unassisted_next,
            "htc_k": htc_k,
            "prerequisite_ids": list(prerequisite_ids),
        },
    )


def emit_zpd_leak(
    *,
    user_id: str,
    request_id: str | None,
    rung_emitted: Rung,
    ceiling: Rung,
    detector: Detector,
) -> None:
    _emit(
        "zpd.leak",
        "error",
        user_id,
        request_id,
        lambda: {
            "rung_emitted": int(rung_emitted),
            "ceiling": int(ceiling),
            "detector": detector,
            "request_id": request_id,
        },
    )


def emit_zpd_rating(
    *, user_id: str, request_id: str | None, rating: Rating, checks_since_last: int
) -> None:
    _emit(
        "zpd.rating",
        "usage",
        user_id,
        request_id,
        lambda: {"rating": rating, "checks_since_last": checks_since_last},
    )


def emit_zpd_reveal(
    *,
    user_id: str,
    request_id: str | None,
    session_id: str | None,
    question_hashes: list[str],
    unscanned: bool,
    phase: str,
) -> None:
    """PKG-14 (spec §13 A88): a SERVED tutor turn stated the answers of these
    open, posed items (they are now revealed: never selected again, no
    unassisted credit), or — `unscanned` — its open items could not be read.
    This is the served-solution count the zero-leak gate reads (m5); zpd.leak is
    a leak CAUGHT on the active item and redacted before it was served."""
    _emit(
        "zpd.reveal",
        "usage",
        user_id,
        request_id,
        lambda: {
            "question_hashes": list(question_hashes),
            "count": len(question_hashes),
            "unscanned": unscanned,
            "phase": phase,
            "session_id": session_id,
        },
    )


#: spec §13 A125: where an AI surface OUTSIDE the loop met the student's
#: posed-and-ungraded items (services/integrity_guard.py)
OutsideStage = Literal["request", "reply", "unscanned"]


def emit_outside_leak(
    *,
    user_id: str,
    request_id: str | None,
    surface: str,
    stage: OutsideStage,
    question_hashes: list[str],
    help_recorded: bool,
) -> None:
    """Spec §13 A125: an AI surface outside the loop (`surface`, an enum of
    services.integrity_guard.SURFACES) met the student's posed items —
    `request`: the student's own text quoted their stems, so the model was not
    called; `reply`: the model's text stated their keys, so it was withheld;
    `unscanned`: the items could not be read (the text was served under an
    'unscanned' marker). `help_recorded`: the A93 help rows were written.

    Its own event, not zpd.leak or zpd.reveal: nothing here was served, so it
    must not move the zero-leak gate (zpd.reveal, A90) nor the launch watch's
    abort criterion and caught-leak count (zpd.leak: the LOOP's active-item
    leak, spec §11.7). Hashes and enums only — never the student's or the
    model's text."""
    _emit(
        "learn.outside_leak",
        "audit",
        user_id,
        request_id,
        lambda: {
            "surface": surface,
            "stage": stage,
            "question_hashes": sorted(question_hashes),
            "count": len(question_hashes),
            "help_recorded": help_recorded,
            "request_id": request_id,
        },
    )
