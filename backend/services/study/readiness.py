"""Readiness for one exam or assignment, today and on its day (spec §13 A159).

The Study hub's readiness band averages each covered concept's skill TODAY.
Skill fades between checks (decay at read toward the prior, `bkt.decayed_p`
along the concept's FSRS curve), so a student who is ready today can be less
ready on exam day. This read serves both: each covered concept's skill now and
its skill read at the exam's date (`learner_state.read_states(now=...)` — the
same decay, only read later), and the mean of each.

- The covered concepts are THE map every reader uses
  (`topic_checklist_service.assessment_concepts`; `services/assessment_links.py`).
- A concept with no graded answer of its own (no learner_state row, or one
  moved only by propagation: `opps == 0`) is Not started: its skill is None and
  it counts as 0 in the means, as the hub counts it — never the prior.
- The exam's day is `assignments.due_date` (a date), read at
  EXAM_HOUR_UTC on that day; a date already past reads at `now` (the band then
  speaks for coverage, not a forecast).

Reads only. 404 when the student has no such item in the course; 503 when the
learner-state read fails (never a readiness it cannot vouch for).
"""
from __future__ import annotations

import logging
from datetime import date, datetime, time, timezone

from fastapi import HTTPException

from db.connection import table
from learning.learner_state import read_states
from services import topic_checklist_service

logger = logging.getLogger("routes.study")

#: The hour (UTC) an exam's date is read at. Mid-day: the date carries no time.
EXAM_HOUR_UTC = 12
#: Digits of a skill on the wire (graph_service.SKILL_WIRE_DIGITS's rounding).
SKILL_DIGITS = 4


def _enrollment(user_id: str, course_id: str) -> str:
    try:
        return topic_checklist_service.resolve_scope(user_id, course_id, None)["enrollment_id"]
    except HTTPException as exc:
        if exc.status_code == 404:
            raise HTTPException(404, "Course not found.") from exc
        raise


def _item(enrollment: str, assessment_id: str) -> dict:
    rows = table("assignments").select(
        "id,title,due_date",
        filters={"enrollment_id": f"eq.{enrollment}", "id": f"eq.{assessment_id}"},
        limit=1,
    ) or []
    if not rows:
        raise HTTPException(404, "Exam or assignment not found.")
    return rows[0]


def exam_moment(due_date, now: datetime) -> datetime:
    """When the exam's skill is read: EXAM_HOUR_UTC on its date, or `now` once
    that has passed (or when the item has no date)."""
    if not due_date:
        return now
    day = date.fromisoformat(str(due_date)[:10])
    at = datetime.combine(day, time(EXAM_HOUR_UTC), tzinfo=timezone.utc)
    return max(at, now)


def _skill(state) -> float | None:
    """A measured concept's decayed belief; None for Not started."""
    if state is None or state.opps <= 0:
        return None
    return round(state.p_known, SKILL_DIGITS)


def _mean(values: list[float | None]) -> float | None:
    if not values:
        return None
    return round(sum(v or 0.0 for v in values) / len(values), SKILL_DIGITS)


def get_readiness(user_id: str, course_id: str, assessment_id: str, now: datetime | None = None) -> dict:
    """``{assessment_id, title, date, exam_at, concepts: [{node_id, skill,
    skill_on_exam_day}], readiness, readiness_on_exam_day}``; the readiness
    figures are None when the item covers no concepts."""
    now = now or datetime.now(timezone.utc)
    enrollment = _enrollment(user_id, course_id)
    item = _item(enrollment, assessment_id)
    covered = topic_checklist_service.assessment_concepts(user_id, course_id, enrollment).get(assessment_id, [])
    at = exam_moment(item.get("due_date"), now)
    try:
        today = read_states(user_id, covered, now=now)
        on_day = read_states(user_id, covered, now=at)
    except Exception as exc:
        logger.warning("study: readiness unavailable (%s)", type(exc).__name__)
        raise HTTPException(503, "Readiness is unavailable right now.") from exc
    concepts = [
        {"node_id": n, "skill": _skill(today.get(n)), "skill_on_exam_day": _skill(on_day.get(n))}
        for n in covered
    ]
    return {
        "assessment_id": assessment_id,
        "title": item.get("title") or "",
        "date": str(item["due_date"])[:10] if item.get("due_date") else None,
        "exam_at": at.isoformat(),
        "concepts": concepts,
        "readiness": _mean([c["skill"] for c in concepts]),
        "readiness_on_exam_day": _mean([c["skill_on_exam_day"] for c in concepts]),
    }
