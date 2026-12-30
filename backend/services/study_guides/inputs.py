"""What the writers read for one guide: its materials and their text, the
student's concepts and, with history on, their mastery and quiz mistakes,
all through the grounding base's ``study_guide`` profile (`materials`,
`signals`); and for each section, passages of those materials retrieved for
its concept (`asection_passages`).

A generation run and a block rewrite read the same things, so a block
written later is held to the same sources as the section around it.
"""
from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass

from starlette.concurrency import run_in_threadpool

from agents.deps import SaplingDeps
from models.study_guide import Section
from services import academics
from services.request_context import current_request_id
from services.study_guides import materials, scopes, signals, verify, writer
from services.study_guides.errors import GuideInvalid, GuideNotFound
from services.study_guides.materials import SourcePassage
from services.study_guides.prompts import Brief
from services.study_guides.store import GuideRow

NO_SOURCES_DETAIL = "None of this guide's materials can be read."


@dataclass(frozen=True)
class Inputs:
    """What the writers read for one guide, and who they run for."""

    brief: Brief
    deps: SaplingDeps


async def amaterial_ids(guide: GuideRow) -> list[str]:
    """The documents the guide is made from, oldest first. A guide from
    before the redesign recorded none: it was made from all of the class's,
    and still is."""
    if guide.material_ids:
        return guide.material_ids
    return [m.id for m in await materials.alist_materials(guide.user_id, guide.offering_id)]


async def anew_lectures(guide: GuideRow) -> list[str]:
    """The class's lecture documents added since the guide was made."""
    lectures = await materials.alist_lecture_docs(guide.user_id)
    return materials.new_material_ids(
        lectures,
        offering_id=guide.offering_id,
        material_ids=guide.material_ids,
        since=guide.generated_at,
    )


async def aload_inputs(guide: GuideRow, material_ids: list[str]) -> Inputs:
    """The sources, the student's concepts and, with history on, their
    mastery and quiz mistakes. `GuideInvalid` when no source can be read.

    Past the source budget the last of `material_ids` are the ones read."""
    sources = await materials.aload_sources(guide.user_id, guide.offering_id, material_ids)
    if not sources:
        raise GuideInvalid(NO_SOURCES_DETAIL)
    # The graph is keyed on the abstract course. The lookup is cached, but its
    # first call per offering reads the database.
    course_id = await run_in_threadpool(academics.offering_course_id, guide.offering_id)
    # The skill every screen shows (spec §13 A160): the outline's tiers and
    # shares match the rest of the app, and Not started reads as unexplored.
    scores = await signals.askills(guide.user_id, course_id) if course_id else {}
    taught = [name for source in sources for name in source.concepts]
    history = guide.use_history and bool(scores)
    due_date = None
    if guide.exam_id and guide.scope_kind != "course":
        try:
            scope = await scopes.ascope_of(guide.user_id, guide.offering_id, guide.scope_kind, guide.exam_id)
            due_date = scope.due_date
        except GuideNotFound:
            # The original assignment can be removed after a guide is saved.
            pass
    brief = Brief(
        due_date=due_date,
        scope_kind=guide.scope_kind,
        scope_label=guide.content.scope_label,
        topic=guide.content.topic,
        goal=guide.goal,
        depth=guide.depth,
        sources=sources,
        concepts=list(scores),
        tiers=signals.tiers(scores) if history else {},
        mistakes=await signals.amistakes(guide.user_id, course_id, taught) if history else [],
    )
    deps = SaplingDeps(
        user_id=guide.user_id,
        course_id=course_id,
        supabase=None,
        # Captured here, in the request: a stream runs after its context.
        request_id=current_request_id() or str(uuid.uuid4()),
        feature=writer.FEATURE,
    )
    return Inputs(brief=brief, deps=deps)


def section_query(section: Section) -> str:
    """What a section's passages are retrieved for: its concept (or its
    title) and its main idea."""
    return ": ".join(part for part in (section.concept or section.title, section.one_line) if part)


async def asection_passages(brief: Brief, deps: SaplingDeps, section: Section) -> list[SourcePassage]:
    """Passages of the guide's sources for one section, from the student's
    own chunks of those documents only. [] when retrieval is off or fails:
    the section is then written from the sources alone."""
    if not brief.sources:
        return []
    return await materials.aload_passages(deps.user_id, brief.sources, section_query(section))


def facts_for(
    brief: Brief, section: Section, passages: Sequence[SourcePassage] = (),
) -> verify.Facts:
    """What `verify` holds a section of this guide to. A passage counts as
    its source's text: a citation of it names the source, and a chart that
    cites the source may plot its numbers."""
    texts = {source.source.id: source.text for source in brief.sources}
    for passage in passages:
        if passage.source_id in texts:
            texts[passage.source_id] += "\n\n" + passage.text
    return verify.Facts(
        sources=texts,
        mistakes=brief.mistakes_for(section),
        concepts=brief.concepts,
    )
