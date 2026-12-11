"""`agather` / `gather`: one spec in, one `Grounding` bundle out.

The readers raise on a database error (a caller that refuses on one, like a
study guide with no readable source, calls them directly). A gather never
does: each failed part comes back empty with its flag in `Diagnostics`, and
generation goes on with what was read.
"""
from __future__ import annotations

import logging

from services.grounding import documents as documents_reader
from services.grounding import learner as learner_reader
from services.grounding import offerings
from services.grounding import passages as passages_reader
from services.grounding.bundle import Diagnostics, Grounding, Learner, Passages, SourceDoc
from services.grounding.spec import GroundingSpec, PassageRead
from services.tool_signals import Expect, report_empty_result, report_empty_result_async

logger = logging.getLogger(__name__)


def _documents_report(
    user_id: str, course_id: str | None, spec: GroundingSpec, count: int, *, narrowed: bool,
) -> dict | None:
    """The silent-empty report for a read of every document of every
    offering of the course, the slice the `HAS_DOCUMENTS` probe asks about.
    None for any other read: an explicit list that matches nothing is the
    caller's to judge, and one offering or one term (``narrowed``) is a
    smaller slice than the probe's, so the probe would cry wolf."""
    if not course_id or spec.documents is None or spec.documents.material_ids is not None or narrowed:
        return None
    feature = spec.feature
    return {
        "user_id": user_id, "count": count, "expect": Expect.HAS_DOCUMENTS, "feature": feature,
        "scope": {"course_offerings.course_id": f"eq.{course_id}"},
    }


def _bundle(
    sources: list[SourceDoc], found: Passages, learned: Learner, failed: dict[str, bool],
) -> Grounding:
    return Grounding(
        sources=tuple(sources),
        passages=found.passages,
        catalog=found.catalog,
        skills=learned.skills,
        weak=learned.weak,
        mistakes=learned.mistakes,
        diagnostics=Diagnostics(
            documents_failed=failed.get("documents", False),
            passages_failed=found.failed,
            passages_skipped=found.skipped,
            learner_failed=failed.get("learner", False),
            bu_code=found.bu_code,
            resolution_failed=found.resolution_failed,
            course_chunks=found.course_chunks,
        ),
    )


def _failed(feature: str, part: str) -> None:
    logger.warning("grounding (%s): the %s read failed; generating without it", feature, part,
                   exc_info=True)


def _passages_read(spec: GroundingSpec, *, narrowed: bool) -> PassageRead | None:
    """``spec.passages``, or None when it is not to be read. A course-wide read is skipped when
    the documents were narrowed to one offering or one term: the course's
    index is keyed on the BU code with no term, so it would hand a deck
    scoped to Fall 2025 another term's passages. A documents-scope read
    follows the narrowed documents and is kept."""
    read = spec.passages
    if read is None or (narrowed and read.scope == "course"):
        return None
    return read


async def agather(
    user_id: str,
    course_id: str | None,
    spec: GroundingSpec,
    *,
    offering_id: str | None = None,
    semester: str | None = None,
) -> Grounding:
    """Everything ``spec`` asks for, for ``user_id`` in the course.

    ``course_id`` is the abstract course (None: the offering's course).
    Documents come from ``offering_id`` alone when given, else the course's
    offering for ``semester`` (strictly), else every offering of the course
    (`offerings.offering_ids_for`). With ``offering_id`` or ``semester`` a
    course-wide passages read is skipped (`_passages_read`)."""
    feature, failed = spec.feature, {}
    if not course_id and offering_id:
        try:
            course_id = await offerings.acourse_for(user_id, offering_id=offering_id)
        except Exception:  # noqa: BLE001 — the offering's own documents can still be read
            _failed(feature, "course")
    sources: list[SourceDoc] = []
    if spec.documents is not None:
        try:
            ids = await offerings.aoffering_ids_for(course_id, offering_id=offering_id, semester=semester)
            sources = await documents_reader.aread_documents(user_id, spec.documents, offering_ids=ids)
            report = _documents_report(user_id, course_id, spec, len(sources),
                                       narrowed=bool(offering_id or semester))
            if report:
                await report_empty_result_async(f"{feature}_documents", **report)
        except Exception:  # noqa: BLE001 — a part degrades, the gather never raises
            _failed(feature, "documents")
            failed["documents"] = True
    found = Passages()
    read = _passages_read(spec, narrowed=bool(offering_id or semester))
    if read is not None:
        found = await passages_reader.aread_passages(
            user_id, read, course_id=course_id,
            document_ids=[s.id for s in sources], feature=feature,
        )
    learned = Learner()
    if spec.learner is not None and course_id:
        try:
            learned = await learner_reader.aread_learner(user_id, course_id, spec.learner, feature=feature)
        except Exception:  # noqa: BLE001
            _failed(feature, "learner")
            failed["learner"] = True
    return _bundle(sources, found, learned, failed)


def gather(
    user_id: str,
    course_id: str | None,
    spec: GroundingSpec,
    *,
    offering_id: str | None = None,
    semester: str | None = None,
) -> Grounding:
    """`agather`, for a caller already in the threadpool (never on the loop)."""
    feature, failed = spec.feature, {}
    if not course_id and offering_id:
        try:
            course_id = offerings.course_for(user_id, offering_id=offering_id)
        except Exception:  # noqa: BLE001
            _failed(feature, "course")
    sources: list[SourceDoc] = []
    if spec.documents is not None:
        try:
            ids = offerings.offering_ids_for(course_id, offering_id=offering_id, semester=semester)
            sources = documents_reader.read_documents(user_id, spec.documents, offering_ids=ids)
            report = _documents_report(user_id, course_id, spec, len(sources),
                                       narrowed=bool(offering_id or semester))
            if report:
                report_empty_result(f"{feature}_documents", **report)
        except Exception:  # noqa: BLE001
            _failed(feature, "documents")
            failed["documents"] = True
    found = Passages()
    read = _passages_read(spec, narrowed=bool(offering_id or semester))
    if read is not None:
        found = passages_reader.read_passages(
            user_id, read, course_id=course_id,
            document_ids=[s.id for s in sources], feature=feature,
        )
    learned = Learner()
    if spec.learner is not None and course_id:
        try:
            learned = learner_reader.read_learner(user_id, course_id, spec.learner, feature=feature)
        except Exception:  # noqa: BLE001
            _failed(feature, "learner")
            failed["learner"] = True
    return _bundle(sources, found, learned, failed)

