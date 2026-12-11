"""Profiling a chunk on the job queue (spec §16.1, #116).

One job per chunk, enqueued when a document finishes indexing. A chunk is
small and the slot is Haiku on low effort, so a job is cheap; one job per
DOCUMENT would be a single long-running task that loses a 400-chunk lecture
pack to one timeout.

Flat beside `services/quiz_v2/` rather than inside it, as
`services/quiz_learning.py` sits beside `services/quiz/`: the package is
pure (no I/O, no model), and the queue handler is the opposite of that.

Three rules this inherits from the queue:

- **Delivery is at least once**, so the handler is re-runnable: the write is
  an upsert on the chunk id, and profiling a chunk twice produces the same
  row.
- **Payloads are plaintext ids only.** The chunk's text is read back here,
  never put in `jobs.payload`.
- **A failure is logged, not raised**, unless it is worth retrying. A chunk
  that cannot be profiled leaves the planner with no affordances for it,
  which routes its concept to `general` — a worse quiz, not a broken one.
"""

from __future__ import annotations

import logging

from agents import quiz_v2_profile
from agents._run import run_agent_sync
from agents.deps import SaplingDeps
from agents.usage import record_agent_usage
from db.connection import table
from db.scope import runs_as_service
from services import encryption, jobs
from services.academics import offering_course_id
from services.encryption import decrypt_if_present
from services.prompt_safety import wrap_document_input
from services.quiz_v2 import profiles

logger = logging.getLogger(__name__)

PROFILE_CHUNK_JOB = "quiz_v2.profile_chunk"

#: How many of the course's concepts the profiler is shown. A prompt that is
#: mostly a concept list stops being about the passage, and a course with more
#: than this many has a graph too fine for one chunk to be placed in anyway.
CONCEPTS_IN_PROMPT = 60

#: Spec §16.1: profiles are refreshed when a document is re-indexed, so a
#: job is deduped per chunk only while it is still waiting.
def dedupe_key(chunk_id: str) -> str:
    return f"{PROFILE_CHUNK_JOB}:{chunk_id}"


def enqueue_for_chunks(
    chunk_ids: list[str],
    *,
    user_id: str,
    course_id: str | None = None,
) -> int:
    """Queue a profile for each chunk. Returns how many were queued.

    Never raises: this runs at the end of an indexing pass a student may be
    watching, and a queue that is down must not fail their upload. Nothing
    retries what was not queued — `scripts/backfill_chunk_profiles.py` picks
    up whatever a run left, exactly as the check-item backfill does.
    """
    queued = 0
    for chunk_id in dict.fromkeys(chunk_ids):
        if not chunk_id:
            continue
        try:
            jobs.enqueue(
                PROFILE_CHUNK_JOB,
                {"chunk_id": chunk_id, "user_id": user_id, "course_id": course_id},
                dedupe_key=dedupe_key(chunk_id),
            )
            queued += 1
        except Exception:  # noqa: BLE001 - a dead queue must not fail an upload
            logger.warning("quiz_v2: could not queue a profile for %s",
                           chunk_id, exc_info=True)
    if queued:
        logger.info("quiz_v2: queued %d chunk profile(s)", queued)
    return queued


@jobs.job_handler(PROFILE_CHUNK_JOB)
def _run_profile_chunk_job(payload: dict) -> None:
    """Worker side: read the chunk, ask the profiler, store the answer.

    Only a malformed payload raises (as a permanent error, since retrying it
    would fail the same way). Everything else — a deleted chunk, a model
    that would not answer — completes the job: the row simply has no
    profile, which the planner already handles.
    """
    payload = payload or {}
    chunk_id = payload.get("chunk_id")
    user_id = payload.get("user_id")
    if not isinstance(chunk_id, str) or not chunk_id:
        raise jobs.PermanentJobError(f"{PROFILE_CHUNK_JOB}: payload needs chunk_id")
    if not isinstance(user_id, str) or not user_id:
        raise jobs.PermanentJobError(f"{PROFILE_CHUNK_JOB}: payload needs user_id")
    profile_chunk(chunk_id, user_id=user_id, course_id=payload.get("course_id"))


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

    Shared by the job and the backfill, so there is one definition of what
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
        # The queue sends no course (the indexer does not resolve one), so
        # the chunk's own document decides it. Without it every profile
        # carried no concepts and read as fitting every concept (§16.2).
        course_id = course_id or doc_course_id
        concepts = _course_concepts(course_id, user_id)
        deps = SaplingDeps(
            user_id=user_id,
            course_id=course_id,
            supabase=None,
            request_id=f"{PROFILE_CHUNK_JOB}:{chunk_id}",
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
    "PROFILE_CHUNK_JOB",
    "dedupe_key",
    "profiler_model",
    "enqueue_for_chunks",
    "profile_chunk",
]
