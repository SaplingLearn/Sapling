"""Whether a guide's check questions count toward mastery (Trov #176).

The owner's rule (2026-12): only material the course itself produced
(slides, handouts, readings, syllabus, past exams, instructor notes) may write
answer keys that count toward mastery. A guide is written from the student's
own documents, and its check questions carry no citation of their own, so the
model never says which source a key came from. The rule is therefore read off
the guide's sources as a whole: its check questions count only when EVERY
document it was written from is course material
(`grounding.provenance.document_is_course_material`). One of the student's
own notes, recaps or graded work among them, or a source that cannot be read,
makes the whole guide practice: graded and explained, never evidence.

The quiz-history source (`QUIZ_HISTORY_SOURCE`) is not a document. It steers
which concepts a guide stresses from the student's past mistakes and is not
counted either way; a guide with no document source at all is practice.

Read when a check question is answered and when the guide is shown, never
stored: a document re-classified later (scripts/reclassify_shared_documents.py)
changes what its guides' questions are worth from that moment.
"""
from __future__ import annotations

import logging

from starlette.concurrency import run_in_threadpool

from db.connection import pg_quote_value, table
from models.study_guide import GuideContent
from services import grounding
from services.study_guides.materials import DOCUMENT_PREFIX

logger = logging.getLogger(__name__)

#: What `document_is_course_material` reads. `deleted_at` is NOT read: a
#: document deleted after the guide was written was what the guide was
#: written from, and its label then is the one that counts.
_COLUMNS = "id,shareability,shareability_confidence,share_block_reason,source"


def document_ids(content: GuideContent) -> list[str]:
    """The documents a guide was written from, in its own order."""
    return list(dict.fromkeys(
        source.id.removeprefix(DOCUMENT_PREFIX)
        for source in content.sources
        if source.id.startswith(DOCUMENT_PREFIX) and source.id != DOCUMENT_PREFIX
    ))


def checks_count(user_id: str, content: GuideContent) -> bool:
    """Whether this guide's check questions may move mastery. Never raises:
    a read that fails is an unknown answer, so practice."""
    ids = document_ids(content)
    if not ids:
        return False
    try:
        rows = table("documents").select(
            _COLUMNS,
            filters={
                "user_id": f"eq.{user_id}",
                "id": f"in.({','.join(pg_quote_value(i) for i in ids)})",
            },
        ) or []
    except Exception:  # noqa: BLE001 — unknown provenance is practice, never an error
        logger.warning("study guide: source provenance read failed; checks are practice",
                       exc_info=True)
        return False
    by_id = {row.get("id"): row for row in rows}
    return all(
        grounding.provenance.document_is_course_material(by_id.get(doc_id) or {})
        for doc_id in ids
    )


async def achecks_count(user_id: str, content: GuideContent) -> bool:
    """`checks_count` off the event loop."""
    return await run_in_threadpool(checks_count, user_id, content)
