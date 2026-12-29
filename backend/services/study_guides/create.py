"""Make a new guide from the New study guide modal's choices: check them
against the student's own class and insert the row, with the outline those
choices plan (`plan.aplanned`, recomputed here from the request, never taken
from the client). Nothing is written yet; the reader starts the generation
when it opens the guide, and it writes exactly that outline.
"""
from __future__ import annotations

import logging

from models.study_guide import GuideContent, GuideRequest, PlanSection
from services.study_guides import cards, limits, materials, plan, scopes, store
from services.study_guides.errors import GuideInvalid
from services.study_guides.legacy import UNTITLED
from services.study_guides.scopes import Scope

logger = logging.getLogger(__name__)

NO_MATERIALS_DETAIL = "Choose at least one of this class's materials."
NOTHING_TO_READ_DETAIL = "None of these materials can be read yet."

# The strict lengths of ``GuideContent.title`` and ``scope_label``.
_TITLE_MAX = 120
_LABEL_MAX = 200


async def _aclass_material_ids(user_id: str, offering_id: str, chosen: list[str]) -> list[str]:
    """The chosen ids that are the class's materials, oldest first. An id from
    another class, another student or a deleted document is left out.
    ``GuideInvalid`` when none is left, or none of them can be read."""
    wanted = set(chosen)
    mine = await materials.alist_materials(user_id, offering_id)
    kept = [material.id for material in mine if material.id in wanted]
    if not kept:
        raise GuideInvalid(NO_MATERIALS_DETAIL)
    # A guide made only from documents with no text yet could never be
    # written, so it is not made.
    if not await materials.aload_sources(user_id, offering_id, kept):
        raise GuideInvalid(NOTHING_TO_READ_DETAIL)
    return kept


async def _atitle(scope: Scope, course_id: str) -> str:
    """The guide's title until the outline names it: what it is for, or the
    course's name for a whole-course guide."""
    if scope.kind != "course":
        return scope.title or UNTITLED
    names = await cards.acourse_names({course_id})
    return names.get(course_id) or UNTITLED


async def _aplan(user_id: str, request: GuideRequest, offering_id: str, material_ids: list[str]) -> list[PlanSection] | None:
    """The outline the modal showed for these choices. None when it cannot be
    planned now: the modal then said so too, and the guide is outlined by the
    agent, as one from before the plan was kept."""
    try:
        return await plan.aplanned(
            user_id, request.course_id, offering_id, material_ids,
            depth=request.depth, use_history=request.use_history,
        )
    except Exception:  # noqa: BLE001 — a guide is still made without its plan
        logger.warning("study guide: the outline could not be planned at create", exc_info=True)
        return None


async def acreate_guide(user_id: str, request: GuideRequest, *, topic: str = "") -> str:
    """Insert the guide and return its id. ``topic`` (the Tutor's, for a
    course-scope request) makes it a guide on that one topic: titled and
    labelled with it, and with no plan, since a plan has a section for every
    concept its materials name; the agent outlines it inside the topic. ``GuideNotFound`` when the class or
    the exam is not the student's, ``GuideInvalid`` when the scope's kind and
    id disagree, none of the chosen materials is the class's or none of them
    has anything to read, ``GuideRateLimited`` past the hourly limit on new
    guides (a refused request is not counted)."""
    offering_id = await scopes.aresolve_offering(user_id, request.course_id, request.semester)
    scope = await scopes.ascope_of(user_id, offering_id, request.scope_kind, request.scope_id)
    material_ids = await _aclass_material_ids(user_id, offering_id, request.material_ids)
    topic = topic.strip()[:_LABEL_MAX] if scope.kind == "course" else ""
    title = topic or await _atitle(scope, request.course_id)
    content = GuideContent(
        title=title[:_TITLE_MAX], scope_label=topic or scope.title[:_LABEL_MAX], topic=topic,
        plan=None if topic else await _aplan(user_id, request, offering_id, material_ids),
    )
    charge = await limits.acharge(user_id, action="create", limit=limits.STUDY_GUIDE_CREATE_LIMIT)
    try:
        return await store.ainsert_guide(
            user_id=user_id,
            offering_id=offering_id,
            # The kind the row reads as now, which is not always the one sent.
            scope_kind=scope.kind,
            exam_id=scope.id,
            goal=request.goal,
            depth=request.depth,
            use_history=request.use_history,
            material_ids=material_ids,
            content=content,
        )
    except Exception:
        # No guide was made, so none is counted.
        charge.refund()
        raise
