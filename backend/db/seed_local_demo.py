"""The local demo's owner-seed steps and its SeedSource description.

Split out of ``db/seed_local_rich.py`` (the code-size ratchet), which
re-exports every name here and still runs the owner seed
(``seed_local_rich.run_owner_seed`` / ``seed_owner``). The dataset constants
stay in that module; the description reads them lazily, so importing this
module never imports the rich seed.
"""
from __future__ import annotations

import functools
import logging

from db import seed_local_study
from services.encryption import bind, encrypt_if_present

logger = logging.getLogger(__name__)
_MAX_REASON_CHARS = 300


def _seed_owner_chunks(writer, courses, offerings, documents, uploader_id: str) -> None:
    # Synthetic nonzero embeddings exercise local retrieval without billable
    # model calls. They are fixtures, not semantic embeddings of these texts.
    embedding = [1.0] + [0.0] * 767
    # course_chunks keys on the course CODE (what index_document writes and
    # retrieve_chunks filters on), not the courses-table id.
    codes = {cid: code for cid, code, *_ in courses}
    course_code_by_offering = {oid: codes[cid] for oid, cid, *_ in offerings}
    for doc_id, _, off_id, _, category, _, _, _, extracted in documents:
        writer.insert_if_absent("course_chunks", f"{doc_id}-chunk-0", {
            "course_id": course_code_by_offering[off_id],
            "doc_id": doc_id,
            "uploader_id": uploader_id,
            "chunk_index": 0,
            "chunk_text": encrypt_if_present(
                extracted, bind=bind("course_chunks", "chunk_text", f"{doc_id}-chunk-0")),
            "embedding": embedding,
            "category": category,
            "visibility": "private",
            "semester": "current",
        })


def _seed_owner_study(owner_id: str, *, report: bool, stage=None, strict=False) -> dict[str, int]:
    """Add the study dataset to an account's first seed; returns the rows it
    added per table (empty when it failed). Never raises unless ``strict``.

    A new account must not sit on /setting-up for data it can do without, so
    a failure is one warning line and the account goes on with the rich copy
    alone. No traceback: the E2E logscan oracle reads one as a crash. A reseed
    (``strict``) wiped the study rows first: its failure is raised, not Ready.
    """
    created: dict[str, int] = {}
    try:
        written = seed_local_study.apply(owner_id, report=report, on_stage=stage, created=created)
    except Exception as exc:
        if strict:
            raise
        reason = " ".join(f"{type(exc).__name__}: {exc}".split())[:_MAX_REASON_CHARS]
        logger.warning(
            "[local-seed] the study dataset was not written onto %s (%s); the account keeps "
            "the rich sample data. To retry: python -m db.seed_local_study --owner-user-id %s",
            owner_id, reason, owner_id,
        )
        return {}
    logger.info(
        "[local-seed] study dataset written onto %s (%d rows)", owner_id, sum(written.values()),
    )
    return created


LOCAL_DEMO_SOURCE = "local_demo"

# ─── The local demo as a seed source (docs/design/seed-unification.md §1) ────
#
# What a developer's account gets from `run_owner_seed` on its first seed (or
# a local reseed): the rich copy of rich-user-active's rows, then the study
# layer (db/local_study_data). Described from the same constants and the
# same study plan the seed writes, so an edit to either shows up here. No
# database read.

DEMO_BLURB = (
    "A busy term in four sample classes: CS, linear algebra and cell biology "
    "with lectures, quizzes, flashcards, study guides and tutor history, an "
    "exam coming up, plus a writing class and two study rooms."
)


def _owner_courses() -> list[str]:
    """The abstract courses the owner is enrolled in, in enrollment order."""
    from db import seed_local_rich as rich

    by_offering = {oid: cid for oid, cid, *_ in rich._OFFERINGS}
    out: list[str] = []
    for _eid, uid, off_id, *_ in rich._ENROLLMENTS:
        if uid == rich.USER_ACTIVE and by_offering[off_id] not in out:
            out.append(by_offering[off_id])
    return out


def demo_courses() -> list[dict]:
    """The demo's classes as SeedSource ``courses``: ``[{code, name}]``."""
    from db import seed_local_rich as rich

    names = {cid: (code, name) for cid, code, name, *_ in rich._COURSES}
    return [{"code": names[cid][0], "name": names[cid][1]} for cid in _owner_courses()]


def _study_plan(now) -> dict[str, list[dict]]:
    """The study layer's rows for an account in every class of the dataset,
    as `seed_local_study.apply` would plan them (ids aside: nothing here is
    on a tree yet, so concepts are matched by name below)."""
    from db.local_study_data import CLASSES, Enrolled, plan

    enrolled = {c.key: Enrolled(f"demo-enr-{c.key}", f"demo-off-{c.key}") for c in CLASSES}
    return plan(now, "demo-owner", enrolled)


@functools.lru_cache(maxsize=4)
def _demo_contents_on(day: str) -> tuple[tuple[str, int], ...]:
    from datetime import date, datetime, time

    from db import seed_local_rich as rich
    from services.account_seed.sources import is_upcoming

    today = date.fromisoformat(day)
    rows = _study_plan(datetime.combine(today, time(12, 0)).astimezone())
    mine = {"documents": rich._DOCUMENTS, "flashcards": rich._FLASHCARDS, "sessions": rich._SESSIONS}
    owned = {name: [r for r in rows_ if r[1] == rich.USER_ACTIVE] for name, rows_ in mine.items()}
    concepts = {(cid, name) for cid, nodes in rich._GRAPH_NODES.items() for _, name, _ in nodes}
    concepts |= {(n["course_id"], n["concept_name"]) for n in rows["graph_nodes"]}
    due = [a[4] for a in rich._ASSIGNMENTS] + [a["due_date"] for a in rows["assignments"]]
    return tuple({
        "concepts": len(concepts),
        "documents": len(owned["documents"]) + len(rows["documents"]),
        "assignments": len(rich._ASSIGNMENTS) + len(rows["assignments"]),
        "flashcards": len(owned["flashcards"]) + len(rows["flashcards"]),
        "flashcard_sets": len(rows["flashcard_sets"]),
        "quizzes": len(rich._QUIZ_ATTEMPTS) + len(rows["quiz_attempts"]),
        "study_guides": 1 + len(rows["study_guides"]),  # + seed_study_guides' one
        "tutor_sessions": len(owned["sessions"]) + len(rows["sessions"]),
        "upcoming": sum(is_upcoming(date.fromisoformat(str(d)[:10]), today) for d in due),
    }.items())


def demo_contents(today=None) -> dict[str, int]:
    """What the demo writes, by the SeedSource ``contents`` keys (zeros
    included; `sources.local_demo_source` drops them). ``upcoming`` counts
    assignments due in the next 14 days of ``today`` (default: the local
    date), which the study layer dates around the day it runs."""
    from datetime import date

    return dict(_demo_contents_on((today or date.today()).isoformat()))
