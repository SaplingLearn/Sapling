"""Reading a student's format record out of the mastery journal (Q6).

`format_profile.py` is pure: hand it rows, it tells you which question
formats this student is strong and weak at. This is the half that fetches
the rows, kept separate so the arithmetic stays testable without a database
and so the pure module can sit in the invariant suite's PURE_MODULES.

**Only the journal.** The rows are `node_mastery_events` — the same evidence
the learner model is built from, carrying A162's `surface_type` — so the
format record and the belief it sits beside were computed from one history.
A second source would be a second answer to "how did this student do", and
the two would drift.

**Structured data only, never text** (invariant 8, invariant 14). What comes
back is counts and accuracies per format key. Nothing a student wrote
reaches this module, so nothing a student wrote can reach the brief that
reads it.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta

from db.connection import table
from learning.format_profile import FormatStat, profile
from learning.void_store import voided_event_ids

logger = logging.getLogger("learning.format_profile")

#: How far back a format record looks. A term's worth: far enough that a
#: student who has answered twelve `mc` items has a record, recent enough
#: that last semester's struggle is not still shaping this semester's quiz.
WINDOW_DAYS = 120

#: A hard cap on the read. A student with thousands of answers has a record
#: long before this, and an unbounded select on the journal is the kind of
#: query that is fine until the one account where it is not.
MAX_ROWS = 2000


def read_profile(user_id: str, *, course_id: str | None = None,
                 days: int = WINDOW_DAYS) -> dict[str, FormatStat]:
    """This student's per-format record, or {} when there is nothing to say.

    **Scope.** With a `course_id` the record is that course's alone (owner-
    and course-scoped through the graph_nodes embed, like the journal's
    other readers): both callers are per-course surfaces, and being weak at
    `calc` in one course says little about another. `None` reads every
    course the student has.

    **Void rows are left out** (spec §13 A123): an answer graded against an
    item staff retired is no evidence of anything. If the void read fails
    the record is {} rather than one that may count void rows.

    **The newest `MAX_ROWS`** of the window, so a long history is cut at its
    old end. `profile` orders the rows itself, so the order of the read only
    decides which rows the cap keeps.

    Never raises. A format record is a nicety on every surface that reads it
    — the brief drops its line, the planner keeps the preset's order — and
    none of them should fail because this read did.
    """
    since = (datetime.now(UTC) - timedelta(days=days)).isoformat()
    filters = {
        "graph_nodes.user_id": f"eq.{user_id}",
        "event_type": "eq.evidence",
        "surface_type": "not.is.null",
        "created_at": f"gte.{since}",
    }
    if course_id:
        filters["graph_nodes.course_id"] = f"eq.{course_id}"
    try:
        rows = table("node_mastery_events").select(
            "id,created_at,question_hash,correct,max_rung,surface_type,"
            "student_confidence,assisted,same_session_recheck,"
            "graph_nodes!inner(user_id,course_id)",
            filters=filters,
            order="created_at.desc,id.desc",
            limit=MAX_ROWS,
        ) or []
        voided = voided_event_ids(user_id=user_id) if rows else set()
    except Exception as exc:  # noqa: BLE001 - a missing record is not a failure
        logger.warning("format_profile read failed: %s", type(exc).__name__)
        return {}
    return profile([row for row in rows if row.get("id") not in voided])


__all__ = ["MAX_ROWS", "WINDOW_DAYS", "read_profile"]
