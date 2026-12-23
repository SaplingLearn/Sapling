"""
backend/services/admin/analytics/tutor_grounding.py

Per-course material coverage for staff (#636): of the tutor turns that searched
a course's material (`learn.turn_grounding`, services/loop/turn_grounding.py), how many
ran with it, how many without and why, beside how many chunks the course has
indexed now. Behind ``GET /api/admin/analytics/tutor-grounding``. Ids, course
codes and counts only.
"""
from __future__ import annotations

import logging
from collections import Counter, defaultdict

from pydantic import BaseModel

from db.connection import page_all, pg_quote_value, table
from services.admin.analytics.models import Range
from services.admin.analytics.scan import _scan_range
from services.custom_courses import PARTITION_COLUMNS, chunk_partition

logger = logging.getLogger("sapling.admin_analytics")

_EVENT = "learn.turn_grounding"
_CATALOG_CATEGORY = "catalog"
#: Ids per `in.(…)` read, and the most chunk rows one report counts.
_ID_BATCH = 50
_CHUNK_CAP = 100_000


class GroundingCounts(BaseModel):
    turns: int
    grounded: int
    ungrounded: int
    failed: int
    #: The share of `turns` with no course passage in the prompt (ungrounded
    #: and failed). None when there were no turns.
    without_material_rate: float | None
    #: Turns per reason (EVENT_TAXONOMY's `learn.turn_grounding` row).
    reasons: dict[str, int]


class CourseGrounding(GroundingCounts):
    #: None: the turns' session named no course.
    course_id: str | None
    #: The course's chunk partition: its code, or `custom:<id>` for a course a
    #: student typed (never the typed words). None when the course is gone.
    course_code: str | None
    #: Document chunks indexed now, for any reader (`shared` = the class pool),
    #: BU catalog rows left out. None when they could not all be counted.
    chunks: int | None
    shared_chunks: int | None


class TutorGrounding(BaseModel):
    range: Range
    totals: GroundingCounts
    #: Most turns without material first.
    courses: list[CourseGrounding]
    total_courses: int
    limit: int
    offset: int
    #: The event scan hit its cap: the counts cover part of the range.
    truncated: bool = False


def _counts(outcomes: Counter, reasons: Counter) -> dict:
    turns = sum(outcomes.values())
    return {
        "turns": turns,
        "grounded": outcomes["grounded"],
        "ungrounded": outcomes["ungrounded"],
        "failed": outcomes["failed"],
        "without_material_rate": (turns - outcomes["grounded"]) / turns if turns else None,
        "reasons": dict(reasons),
    }


def _in(values: list[str]) -> str:
    return f"in.({','.join(pg_quote_value(v) for v in values)})"


def _partitions(course_ids: list[str]) -> dict[str, str]:
    """{course id: its chunk partition}, for the courses that still exist."""
    out: dict[str, str] = {}
    for start in range(0, len(course_ids), _ID_BATCH):
        for row in table("courses").select(
            PARTITION_COLUMNS, filters={"id": _in(course_ids[start:start + _ID_BATCH])}
        ) or []:
            partition = chunk_partition(row)
            if partition:
                out[row["id"]] = partition
    return out


def _chunk_counts(partitions: list[str]) -> dict[str, tuple[int, int]] | None:
    """{partition: (chunks, shared chunks)}, or None past the cap: a partial
    count would read as a course with little material."""
    total: Counter = Counter()
    shared: Counter = Counter()
    seen = 0
    for start in range(0, len(partitions), _ID_BATCH):
        for row in page_all(
            table("course_chunks"), "id,course_id,category,visibility",
            filters={"course_id": _in(partitions[start:start + _ID_BATCH])}, order="id.asc",
        ):
            seen += 1
            if seen > _CHUNK_CAP:
                logger.warning("tutor grounding: more than %d chunks; counts left out", _CHUNK_CAP)
                return None
            if row.get("category") == _CATALOG_CATEGORY:
                continue
            total[row["course_id"]] += 1
            shared[row["course_id"]] += row.get("visibility") == "shared"
    return {p: (total[p], shared[p]) for p in partitions}


def tutor_grounding_report(from_iso: str, to_iso: str, *, limit: int, offset: int) -> TutorGrounding:
    """The body of GET /api/admin/analytics/tutor-grounding over a resolved
    range. Only the courses on the page have their chunks counted."""
    rows, truncated = _scan_range(
        "events", "payload,created_at", from_iso, to_iso,
        extra_filters={"event_type": f"eq.{_EVENT}"},
    )
    outcomes: dict[str | None, Counter] = defaultdict(Counter)
    reasons: dict[str | None, Counter] = defaultdict(Counter)
    for row in rows:
        payload = row.get("payload") or {}
        course_id = payload.get("course_id") or None
        outcomes[course_id][payload.get("outcome")] += 1
        if payload.get("reason"):
            reasons[course_id][payload["reason"]] += 1

    ordered = sorted(
        outcomes, key=lambda c: (outcomes[c]["grounded"] - sum(outcomes[c].values()), c or "")
    )
    page = ordered[offset:offset + limit]
    partitions = _partitions([c for c in page if c])
    chunks = _chunk_counts(sorted(set(partitions.values()))) or {}
    courses = []
    for course_id in page:
        code = partitions.get(course_id or "")
        count, shared = chunks.get(code or "", (None, None))
        courses.append(CourseGrounding(
            course_id=course_id, course_code=code, chunks=count, shared_chunks=shared,
            **_counts(outcomes[course_id], reasons[course_id]),
        ))
    return TutorGrounding(
        range=Range(from_=from_iso, to=to_iso),
        totals=GroundingCounts(**_counts(
            sum(outcomes.values(), Counter()), sum(reasons.values(), Counter()))),
        courses=courses, total_courses=len(ordered), limit=limit, offset=offset,
        truncated=truncated,
    )
