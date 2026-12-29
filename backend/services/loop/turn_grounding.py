"""Whether a tutor turn had course material, as one event (#636).

`services/loop/context.py` builds the turn's context and calls this once per
turn that searches the course's material. Telemetry only, and apart from that
module on purpose: this counts chunks, it never resolves an item's sources.
"""
from __future__ import annotations

from services import events_service
from services.grounding import course_chunk_coverage
from services.rag_service import Retrieval

#: `category` of a BU catalog row in `course_chunks`: a course description,
#: not course material.
_CATALOG_CATEGORY = "catalog"


def _ungrounded_reason(got: Retrieval | None, material_chunks: int | None) -> str:
    """Why a turn that asked for course passages ran without any. The quiz's
    words (`quiz.rag_uncovered`, services/quiz/grounding.py) where it has one."""
    if got is None:
        return "course_unresolved"
    if got.failed:
        return "retrieval_failed"
    if got.skipped:
        return "retrieval_off"
    if material_chunks is None:
        return "coverage_unknown"
    return "no_match_for_concept" if material_chunks else "no_chunks_for_course"


def log_turn_grounding(
    got: Retrieval | None, *, user_id: str, course_id: str, bu_code: str | None, described: bool
) -> None:
    """One `learn.turn_grounding` per planned model turn that searches the
    course's material (teach turns and the opener): grounded, ungrounded or
    failed, and why. Telemetry only: the prompt is the same either way.

    The turns that ran grounded are counted too, or the ungrounded ones would
    have no denominator. A turn that does not search (a hint or feedback turn,
    which gets its item's own passages, or one whose material is withheld)
    logs nothing. `got` None: the course has no chunk partition to search.

    A catalog row can rank into the results, but it only describes the course,
    so it neither grounds the turn nor counts as the course having material;
    `course_description` says a description was in the prompt. Course chunks
    are counted only when a search that ran found none (one bounded read)."""
    rows = [r for r in got.chunks if r.get("chunk_text")] if got is not None else []
    material = [r for r in rows if r.get("category") != _CATALOG_CATEGORY]
    course_chunks = None
    if bu_code and got is not None and not (material or got.failed or got.skipped):
        course_chunks = course_chunk_coverage(bu_code, user_id, include_catalog=False)
    outcome, reason = "grounded", None
    if not material:
        outcome = "failed" if got is not None and got.failed else "ungrounded"
        reason = _ungrounded_reason(got, course_chunks)
    events_service.log_event(
        "learn.turn_grounding",
        # the server's fact about a turn, not the student's activity: the usage
        # rollups leave "system" out, or every such turn would count twice
        category=events_service.SYSTEM_CATEGORY,
        user_id=user_id,
        payload={
            "course_id": course_id or None,
            "outcome": outcome,
            "reason": reason,
            "k_chunks": len(material),
            "course_chunks": course_chunks,
            "course_description": described or len(rows) > len(material),
        },
    )
