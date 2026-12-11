"""Which course and which of its offerings a read covers.

The graph keys on the abstract course; documents key on the offering
(0025). The one home of these rules: they came from flashcards'
``_get_course_documents``, whose copy is gone (flashcards read through the
base, ``services/flashcards/context.py``):

- an explicit ``offering_id``: that offering only (a study guide's class);
- a ``semester`` (#141): STRICTLY that term's offering of the course, and a
  term with no offering contributes nothing;
- neither: every offering of the course (``course_offering_ids``), because
  uploads are stamped with the CURRENT term's offering at upload time, so a
  single-offering read loses last term's notes at rollover.

A course named only by ``course_name`` is matched against the courses the
student is ENROLLED in (`enrolled_course_by_name`): a bare name cannot be told
apart from a same-named course elsewhere. An explicit ``course_id`` is used
as given, enrolled or not: a student's own documents stay theirs after they
unenroll. No course at all means no documents, never "every document the
student owns" (that grounded a topic in unrelated courses).

Sync: `academics` is sync. Async callers use the ``a`` twins, which run them
in the threadpool.
"""
from __future__ import annotations

import logging

from starlette.concurrency import run_in_threadpool

from db.connection import table
from services.academics import (
    course_offering_ids,
    offering_course_id,
    resolve_offering,
    term_id_for_label,
    user_enrolled_course_ids,
)

logger = logging.getLogger(__name__)


def enrolled_course_by_name(user_id: str, course_name: str) -> str | None:
    """The abstract id of the course named ``course_name`` that the user is
    enrolled in, or None.

    Catalog names are not unique (0020: `courses` is the abstract catalog,
    with no user_id column), so the match is restricted to the user's
    enrolled courses and, if several same-named ones remain, the lowest id
    wins: deterministic, one bounded read, no per-candidate lookups."""
    enrolled = user_enrolled_course_ids(user_id)
    if not enrolled or not course_name:
        return None
    rows = table("courses").select(
        "id",
        filters={
            "course_name": f"eq.{course_name}",
            "id": f"in.({','.join(sorted(enrolled))})",
        },
        order="id.asc",
        limit=1,
    ) or []
    return rows[0]["id"] if rows else None


def course_for(
    user_id: str,
    *,
    course_id: str | None = None,
    offering_id: str | None = None,
    course_name: str | None = None,
) -> str | None:
    """The abstract course a read is about: ``course_id`` as given, else the
    offering's course, else the enrolled course named ``course_name``."""
    if course_id:
        return course_id
    if offering_id:
        return offering_course_id(offering_id)
    if course_name:
        return enrolled_course_by_name(user_id, course_name)
    return None


def offering_ids_for(
    course_id: str | None,
    *,
    offering_id: str | None = None,
    semester: str | None = None,
) -> list[str]:
    """The offerings a documents read covers (rules in the module docstring).
    [] when there is no course or nothing could be resolved."""
    if offering_id:
        return [offering_id]
    if not course_id:
        return []
    if semester:
        term_id = term_id_for_label(semester)
        one = resolve_offering(course_id, term_id, fallback=False) if term_id else None
        return [one] if one else []
    # None = could not tell (logged by academics); [] = no offerings.
    return course_offering_ids(course_id) or []


async def acourse_for(user_id: str, **kwargs) -> str | None:
    return await run_in_threadpool(course_for, user_id, **kwargs)


async def aoffering_ids_for(course_id: str | None, **kwargs) -> list[str]:
    return await run_in_threadpool(offering_ids_for, course_id, **kwargs)
