"""The ``graph.bridges.refresh`` job: when it is queued, and the worker side.

Finding a student's bridges is one model call per pair of their courses
(``bridges.refresh_bridges``), so it never runs in a request. It runs on the
Postgres job queue (services/jobs.py, #116), and ONLY there: with the
``jobs_queue`` flag off for the student nothing is enqueued and nothing runs
inline, and the Bridges lens stays empty ("None found yet"). That is the
difference from ``course_context_service.refresh_course_context``, whose
flag-off path does the work in place: class aggregates must not go stale,
while a bridge is an extra the map is whole without.

Queued from the two places a student's set of concepts-per-course changes:
after an upload's concepts land (services/documents/post_roll.py, and the
concept scan) and after a course is added (graph_service.add_course).

The payload is the user id alone, and the dedupe key is per student, so a
burst of uploads while one refresh waits collapses into that one. The handler
is safe to run twice (at-least-once delivery): a run replaces the student's
agent rows with what it found.
"""

from __future__ import annotations

import logging

from agents._run import run_agent_sync
from services import jobs
from services.feature_flags import flag_on
from services.llm_budget import LLMBudgetExceeded
from services.request_context import acting_for

from .bridges import refresh_bridges

logger = logging.getLogger(__name__)

BRIDGES_JOB = "graph.bridges.refresh"

#: The feature the rows are for. Off for a student, nobody can open the lens,
#: so no refresh is queued for them: a run spends their daily model budget.
GRAPH_MODE_FLAG = "graph_mode"


def schedule_bridges_refresh(user_id: str | None) -> bool:
    """Queue a bridges refresh for ``user_id``. True when a job was enqueued
    (or one was already waiting).

    Queued only when both ``graph_mode`` and ``jobs_queue`` are on for the
    student; otherwise nothing happens, here or later. Best-effort and never
    raises: every caller is a side effect of something that already
    succeeded (a saved upload, a new enrollment), and a failed enqueue only
    means the lens waits for the next trigger.
    """
    if not isinstance(user_id, str) or not user_id:
        return False
    try:
        if not flag_on(GRAPH_MODE_FLAG, user_id):
            return False
        if not flag_on(jobs.JOBS_QUEUE_FLAG, user_id):
            return False
        jobs.enqueue(
            BRIDGES_JOB,
            {"user_id": user_id},
            dedupe_key=f"bridges:{user_id}",
        )
        return True
    except Exception:  # noqa: BLE001 - a side effect of work that already succeeded
        # No user id in the message (Engineering Style Guide).
        logger.warning("graph mode: could not queue a bridges refresh", exc_info=True)
        return False


@jobs.job_handler(BRIDGES_JOB)
def _run_bridges_refresh_job(payload: dict) -> None:
    """Worker side of ``schedule_bridges_refresh``.

    The work is the student's: model usage is attributed to them and their
    daily token budget applies (``acting_for``, #119). A student over that
    budget is not an error to retry: the job completes with their stored rows
    as they were, and the next upload queues another. Anything else raises,
    and the queue retries it with backoff; nothing was written, because
    ``refresh_bridges`` makes every model call before its first write.
    """
    user_id = (payload or {}).get("user_id")
    if not isinstance(user_id, str) or not user_id:
        raise jobs.PermanentJobError("graph.bridges.refresh: payload has no user_id")
    with acting_for(user_id):
        try:
            counts = run_agent_sync(refresh_bridges(user_id))
        except LLMBudgetExceeded:
            logger.info("graph.bridges.refresh: over the daily model budget; left as it was")
            return
    logger.info(
        "graph.bridges.refresh: %d bridge(s) from %d course pair(s)",
        counts["bridges"], counts["course_pairs"],
    )
