"""Profiling a chunk for the quiz v2 planner (spec §16.1).

One profile per chunk, scheduled when a document finishes indexing
(`services/document_indexing.py`). A chunk is small and the slot is Haiku on
low effort, so a profile is cheap; one task per DOCUMENT would be a single
long-running task that loses a 400-chunk lecture pack to one timeout.

The profiles run in this process, after the indexing pass that wrote the
chunks, on a small bounded pool (`schedule_chunk_profiles`): never on the
request's thread or the event loop. The job queue that used to carry them was
dropped on 2026-12-20 (owner decision: not at that scale), and with no worker
in production nothing had ever profiled a chunk.

Flat beside `services/quiz_v2/` rather than inside it, as
`services/quiz_learning.py` sits beside `services/quiz/`: the package is
pure (no I/O, no model), and this is the opposite of that.

The rules:

- **A re-run is safe**: the write is an upsert on the chunk id, and profiling
  a chunk twice produces the same row.
- **A failure is logged, not raised.** A chunk that cannot be profiled leaves
  the planner with no affordances for it, which routes its concept to
  `general` — a worse quiz, not a broken one.
- **What a process does not finish is not retried**: the app's shutdown drops
  the queued profiles (`shutdown_profile_pool`), and
  `scripts/backfill_chunk_profiles.py` picks up whatever a run left.
"""

from __future__ import annotations

import contextvars
import logging
import sys
import threading
from concurrent.futures import ThreadPoolExecutor

from agents import quiz_v2_profile
from agents._run import run_agent_sync
from agents.deps import SaplingDeps
from agents.usage import record_agent_usage
from db.connection import table
from db.scope import runs_as_service
from services import encryption, llm_budget
from services.academics import offering_course_id
from services.encryption import decrypt_if_present
from services.prompt_safety import wrap_document_input
from services.request_context import acting_for
from services.quiz_v2 import profiles

logger = logging.getLogger(__name__)

#: The `request_id` prefix of a profile's agent run (its llm_usage rows).
PROFILE_RUN = "quiz_v2.profile_chunk"

#: How many of the course's concepts the profiler is shown. A prompt that is
#: mostly a concept list stops being about the passage, and a course with more
#: than this many has a graph too fine for one chunk to be placed in anyway.
CONCEPTS_IN_PROMPT = 60

#: Profiles run at once in one process. Each is one short Haiku call; two keep
#: a big upload's profiles moving without crowding the request threadpool or
#: the check-item drafting pool.
PROFILE_WORKERS = 2

_pool_instance: ThreadPoolExecutor | None = None
_pool_lock = threading.Lock()


def _pool() -> ThreadPoolExecutor:
    global _pool_instance
    with _pool_lock:
        if _pool_instance is None:
            _pool_instance = ThreadPoolExecutor(
                max_workers=PROFILE_WORKERS, thread_name_prefix="chunk-profiles"
            )
        return _pool_instance


def _background_allowed() -> bool:
    """Profiles are scheduled only where they can run: real model mode and not
    under pytest, as the lifespan sweepers decide (services/index_sweeper.py).
    Function mode (the E2E lane) has never profiled a chunk, and its quiz
    journeys are written against unprofiled chunks."""
    from agents._providers import model_mode

    return model_mode() == "real" and "pytest" not in sys.modules


def _profile_for(chunk_id: str, user_id: str, course_id: str | None) -> None:
    """One profile, run on the pool as post-response work for the uploader:
    their llm_usage, never refused by the LLM budget (`background_work`)."""
    with acting_for(user_id), llm_budget.background_work():
        profile_chunk(chunk_id, user_id=user_id, course_id=course_id)


def schedule_chunk_profiles(
    chunk_ids: list[str],
    *,
    user_id: str,
    course_id: str | None = None,
) -> int:
    """Profile each chunk on the pool. Returns how many were scheduled.

    Never raises and never blocks: this runs at the end of an indexing pass a
    student may be watching, and a profile is never worth failing their
    upload. Nothing retries what was not scheduled —
    `scripts/backfill_chunk_profiles.py` picks up whatever a run left, exactly
    as the check-item backfill does.
    """
    if not user_id or not _background_allowed():
        return 0
    scheduled = 0
    for chunk_id in dict.fromkeys(chunk_ids):
        if not chunk_id:
            continue
        try:
            # A fresh context: the pool thread must not inherit the indexing
            # caller's request context.
            _pool().submit(contextvars.Context().run, _profile_for, chunk_id, user_id, course_id)
            scheduled += 1
        except RuntimeError:  # the pool is shutting down with the app
            logger.info("quiz_v2: profile pool closed; %s left for the backfill", chunk_id)
            break
    if scheduled:
        logger.info("quiz_v2: scheduled %d chunk profile(s)", scheduled)
    return scheduled


def shutdown_profile_pool() -> None:
    """Drop the queued profiles and let the pool go without waiting (the app's
    shutdown hook): a deploy's SIGTERM must not wait on a lecture pack's worth
    of model calls. A profile already running finishes or dies with the
    process. Idempotent; a later indexing pass builds a new pool."""
    global _pool_instance
    with _pool_lock:
        pool, _pool_instance = _pool_instance, None
    if pool is not None:
        pool.shutdown(wait=False, cancel_futures=True)
        logger.info("quiz_v2: chunk profile pool shut down; queued profiles dropped")


def _chunk_text(chunk_id: str) -> tuple[str, str | None, str | None] | None:
    """One chunk's plaintext, its document title and its course, or None.

    The course is the document's (its offering's abstract course, the key
    `graph_nodes` is on). Not the chunk row's `course_id`: that holds the
    course CODE, which no concept is keyed on.

    Read as service: the profiler describes the chunk for the planner, and
    who may be SERVED that chunk is decided by `chunk_visibility` on the
    chunk itself when a quiz is generated — not here, where nothing is shown
    to anyone.
    """
    rows = table("course_chunks").select(
        "id,chunk_text,doc_id", filters={"id": f"eq.{chunk_id}"}, limit=1
    ) or []
    if not rows:
        return None
    row = rows[0]
    text = decrypt_if_present(
        row.get("chunk_text"), bind=encryption.bind("course_chunks", "chunk_text", row)
    )
    if not text or not text.strip():
        return None
    title = None
    course_id = None
    if row.get("doc_id"):
        docs = table("documents").select(
            "id,file_name,offering_id", filters={"id": f"eq.{row['doc_id']}"}, limit=1
        ) or []
        title = (docs[0].get("file_name") if docs else None) or None
        offering_id = docs[0].get("offering_id") if docs else None
        course_id = offering_course_id(str(offering_id)) if offering_id else None
    return text, title, course_id


def _course_concepts(course_id: str | None, user_id: str) -> list[tuple[str, str]]:
    """(id, name) for the course's graph nodes, so the profiler returns ids
    rather than names someone then has to match back."""
    if not course_id:
        return []
    rows = table("graph_nodes").select(
        "id,concept_name",
        filters={"course_id": f"eq.{course_id}", "user_id": f"eq.{user_id}"},
        limit=CONCEPTS_IN_PROMPT,
    ) or []
    return [
        (str(r["id"]), str(r["concept_name"]))
        for r in rows
        if r.get("id") and r.get("concept_name")
    ]


@runs_as_service
def profile_chunk(
    chunk_id: str,
    *,
    user_id: str,
    course_id: str | None = None,
) -> bool:
    """Profile one chunk and store it. Returns whether a row was written.

    Shared by the pool and the backfill, so there is one definition of what
    profiling a chunk means. Never raises: a chunk that cannot be profiled
    leaves the planner with no affordances for it, which routes its concept
    to `general` — a worse quiz, not a broken one.
    """
    try:
        found = _chunk_text(chunk_id)
        if found is None:
            logger.info("quiz_v2: %s has no text to profile", chunk_id)
            return False
        text, title, doc_course_id = found
        # The indexer sends no course (it does not resolve one), so the
        # chunk's own document decides it. Without it every profile
        # carried no concepts and read as fitting every concept (§16.2).
        course_id = course_id or doc_course_id
        concepts = _course_concepts(course_id, user_id)
        deps = SaplingDeps(
            user_id=user_id,
            course_id=course_id,
            supabase=None,
            request_id=f"{PROFILE_RUN}:{chunk_id}",
            feature="quiz_v2_profile",
        )
        agent = quiz_v2_profile.build_agent()
        result = run_agent_sync(
            agent.run(
                wrap_document_input(
                    quiz_v2_profile.chunk_message(
                        text, concepts=concepts, doc_title=title
                    )
                ),
                deps=deps,
            )
        )
        record_agent_usage(
            result,
            feature="quiz_v2_profile",
            task="quiz_v2_profile",
            user_id=user_id,
            course_id=course_id,
        )
        profile = quiz_v2_profile.clip(
            result.output, known_ids=frozenset(node_id for node_id, _ in concepts)
        )
        return profiles.save(
            chunk_id,
            quiz_v2_profile.stored_rows(profile),
            model=profiler_model(),
        )
    except Exception:  # noqa: BLE001 - an unprofiled chunk is `general`, not an error
        logger.warning("quiz_v2: profiling %s failed", chunk_id, exc_info=True)
        return False


def profiler_model() -> str | None:
    """Which model wrote a profile, for the re-profile sweep.

    Best effort: the column exists so a model change can find the rows the
    old one wrote, and a missing name is better than a failed profile.
    """
    try:
        from agents._providers import model_name_for

        return model_name_for("quiz_v2_profile")
    except Exception:  # noqa: BLE001 - provenance is not worth a failure
        return None


__all__ = [
    "CONCEPTS_IN_PROMPT",
    "PROFILE_RUN",
    "PROFILE_WORKERS",
    "profiler_model",
    "profile_chunk",
    "schedule_chunk_profiles",
    "shutdown_profile_pool",
]
