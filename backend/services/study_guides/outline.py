"""A guide's outline as its content: how many sections it may have, which
written ones an update keeps, and each section's id, tier and share.

A guide made from the New study guide modal carries the outline the modal
showed (`GuideContent.plan`, planned by the server: `plan.aplanned`). It is
written as exactly those sections, in that order, with those tiers and
shares: the outline agent only titles each one and states its main idea,
and names the guide (`planned_content_sections`). A guide with no plan (made
before the plan was kept, or from materials that name no concept) is
outlined by the agent, which picks its sections from the source text; the
server still decides each section's id, tier and share (`planned_sections`).
"""
from __future__ import annotations

import re
from itertools import count
from typing import Any

from agents.study_guide import MAX_OUTLINE_SECTIONS, OutlineSection
from models.study_guide import (
    QUIZ_HISTORY_SOURCE,
    Depth,
    GuideContent,
    PlanSection,
    Section,
    Source,
)
from services.study_guides import plan, verify, writer
from services.study_guides.inputs import Inputs
from services.study_guides.prompts import Brief
from services.study_guides.signals import concept_key
from services.study_guides.store import GuideRow

_SECTION_NUMBER = re.compile(r"s(\d+)")


def written(content: GuideContent) -> list[Section]:
    return [section for section in content.sections if section.status == "written"]


def unwritten(content: GuideContent) -> list[Section]:
    return [section for section in content.sections if section.status != "written"]


# ── How many sections ─────────────────────────────────────────────────────────


def section_range(depth: Depth, *, room_for: int = 0) -> tuple[int, int]:
    """`(fewest, most)` sections the outline may plan: up to the depth's
    count. An update needs `room_for` the sections it could keep plus one per
    new lecture."""
    most = min(max(plan.SECTION_COUNT[depth], room_for), MAX_OUTLINE_SECTIONS)
    return max(1, most - 2), most


def _keepable(guide: GuideRow, updating: bool) -> list[Section]:
    """The sections an update may keep as written. No other run keeps any."""
    return written(guide.content) if updating else []


def plan_range(
    guide: GuideRow, *, updating: bool, new_labels: list[str], planned: list[PlanSection] | None = None,
) -> tuple[int, int]:
    """The section range the guide's next outline is asked for: exactly the
    planned sections when there are some."""
    if planned:
        return len(planned), len(planned)
    keepable = _keepable(guide, updating)
    room_for = len(keepable) + len(new_labels) if keepable else 0
    fewest, most = section_range(guide.depth, room_for=room_for)
    if guide.content.topic and keepable:
        # A new lecture may have nothing on the guide's topic: it never forces a section.
        fewest = min(fewest, len(keepable))
    return fewest, most


# ── The outline as sections ───────────────────────────────────────────────────


def _highest_number(sections: list[Section]) -> int:
    used = [int(m.group(1)) for s in sections if (m := _SECTION_NUMBER.fullmatch(s.id))]
    return max(used, default=0)


def last_number(content: GuideContent) -> int:
    """The highest section number the guide has ever used: its stored mark,
    or a higher id among its sections (content from before the mark)."""
    return max(content.last_section_number, _highest_number(content.sections))


def _new_section(section_id: str, planned: OutlineSection, brief: Brief) -> Section:
    concept = verify.tree_name(planned.concept, brief.concepts)
    return Section(
        id=section_id,
        title=planned.title,
        concept=concept,
        tier=brief.tiers.get(concept, "unexplored"),
        one_line=planned.one_line,
    )


def planned_sections(
    outline: list[OutlineSection],
    current: list[Section],
    brief: Brief,
    *,
    updating: bool,
    use_history: bool,
    used: int = 0,
) -> list[Section]:
    """The outline as the guide's sections. The server decides ids, tiers and
    weights. On an update, a section the outline keeps (`keep_id` names a
    written section of `current`, once) stays exactly as it is. Every other
    one is new, `queued`, and numbered after every id `current` uses and
    after `used`, the highest number the guide used before (its sections
    dropped by an earlier update included). A regenerate keeps none, and
    numbers the same way: an id is never used again, so an answer or a read
    mark sent for an old section (by a tab still showing it) cannot land on
    a new one."""
    keepable = [section for section in current if updating and section.status == "written"]
    kept = {section.id: section for section in keepable}
    numbers = count(max(used, _highest_number(current)) + 1)
    sections = [
        kept.pop(planned.keep_id, None) or _new_section(f"s{next(numbers)}", planned, brief)
        for planned in outline
    ]
    shares = plan.weights([section.tier for section in sections], use_history=use_history)
    return [
        section.model_copy(update={"weight": share}) for section, share in zip(sections, shares, strict=True)
    ]


# ── A planned outline as sections ─────────────────────────────────────────────

#: `Section.title`'s strict length.
_TITLE_MAX = 120


def taught(content: GuideContent) -> list[str]:
    """The concept each section of `content` teaches: its plan's, when the
    plan is the one its sections were written from (one plan entry per
    section), else the section's own concept, else its title."""
    sections = content.sections
    if content.plan and len(content.plan) == len(sections):
        return [entry.title for entry in content.plan]
    return [section.concept or section.title for section in sections]


def _paired(outline: list[OutlineSection], planned: list[PlanSection]) -> list[OutlineSection | None]:
    """The outline section that titles each planned one. Matched by concept
    first: an outline section naming a planned concept titles that one (the
    first time it is named). A planned section left unmatched then takes the
    next unused outline section that names no planned concept, in order. A
    planned section with neither is None."""
    planned_keys = [concept_key(entry.title) for entry in planned]
    paired: list[OutlineSection | None] = [None] * len(planned)
    used: set[int] = set()
    for at, section in enumerate(outline):
        key = concept_key(section.concept) if section.concept else None
        if key is None or key not in planned_keys:
            continue
        index = next((i for i, k in enumerate(planned_keys) if k == key and paired[i] is None), None)
        if index is not None:
            paired[index] = section
            used.add(at)
    named = set(planned_keys)
    spare = iter([
        section for at, section in enumerate(outline)
        if at not in used and not (section.concept and concept_key(section.concept) in named)
    ])
    return [section if section is not None else next(spare, None) for section in paired]


def planned_content_sections(
    outline: list[OutlineSection],
    planned: list[PlanSection],
    current: GuideContent,
    brief: Brief,
    *,
    updating: bool,
    used: int = 0,
) -> list[Section]:
    """The guide's sections for a planned outline: one per `planned` section,
    in its order, with its tier and share. The outline section naming a
    planned concept gives it its title and main idea; the rest are matched in
    order (`_paired`). A planned section it left out keeps the concept's name
    as its title; any outline section past the plan is ignored. A planned concept the student's tree
    does not have teaches no tree concept (`concept` None) but is still
    written. On an update, a planned section keeps the written section of
    `current` its `keep_id` names, only when that one teaches the same
    concept (`taught`); every other section is new and numbered as
    `planned_sections` numbers them."""
    keepable = {
        section.id: (section, concept_key(name))
        for section, name in zip(current.sections, taught(current), strict=True)
        if updating and section.status == "written"
    }
    numbers = count(max(used, _highest_number(current.sections)) + 1)
    sections: list[Section] = []
    for entry, written_as in zip(planned, _paired(outline, planned), strict=True):
        kept = keepable.get(written_as.keep_id) if written_as and written_as.keep_id else None
        if kept is not None and kept[1] == concept_key(entry.title):
            keepable.pop(kept[0].id)
            section = kept[0]
        else:
            section = Section(
                id=f"s{next(numbers)}",
                title=(written_as.title if written_as else entry.title.strip())[:_TITLE_MAX],
                concept=verify.tree_name(entry.title, brief.concepts),
                one_line=written_as.one_line if written_as else "",
            )
        sections.append(section.model_copy(update={"tier": entry.tier, "weight": entry.weight}))
    return sections


def guide_sources(brief: Brief, listed: list[Source]) -> list[Source]:
    """What the guide lists as its sources: what the run read, the quiz
    history when there are mistakes to cite, and whatever the guide `listed`
    before (a section an update keeps may cite a document the run had no room
    to read)."""
    sources = [source.source for source in brief.sources]
    if brief.mistakes:
        sources.append(Source(id=QUIZ_HISTORY_SOURCE, name="Your quiz history", kind="Sapling"))
    read = {source.id for source in sources}
    return [*sources, *(source for source in listed if source.id not in read)]


def _as_taught(guide: GuideRow, updating: bool) -> list[Section]:
    """The sections an update may keep, each naming the concept it teaches
    (`taught`), as the planned outline's CURRENT OUTLINE shows them."""
    names = dict(zip((s.id for s in guide.content.sections), taught(guide.content), strict=True))
    return [section.model_copy(update={"concept": names[section.id]}) for section in _keepable(guide, updating)]


async def anew_content(
    guide: GuideRow, inputs: Inputs, *, updating: bool, new_labels: list[str],
    materials_read_at: str | None, planned: list[PlanSection] | None = None,
) -> GuideContent:
    """The guide's content as it is planned now: every section present,
    `queued` unless an update keeps it. With `planned` sections (the plan the
    student was shown, or an Update's or Regenerate's new one), exactly
    those; without, the outline agent's own. `materials_read_at` is when the
    materials it is planned from were chosen or read. Nothing is saved
    here."""
    brief, current = inputs.brief, guide.content
    fewest, most = plan_range(guide, updating=updating, new_labels=new_labels, planned=planned)
    written_as = await writer.awrite_outline(
        brief, low=fewest, high=most, deps=inputs.deps,
        current=_as_taught(guide, updating) if planned else _keepable(guide, updating),
        new_labels=new_labels, planned=planned,
    )
    used = last_number(current)
    if planned:
        sections = planned_content_sections(
            written_as.sections, planned, current, brief, updating=updating, used=used,
        )
    else:
        sections = planned_sections(
            written_as.sections[:most], current.sections, brief,
            updating=updating, use_history=guide.use_history, used=used,
        )
    return GuideContent(
        # An update keeps the name the student knows the guide by.
        title=current.title if updating else written_as.title,
        deck=written_as.deck,
        takeaways=written_as.takeaways,
        sections=sections,
        sources=guide_sources(brief, current.sources if updating else []),
        scope_label=current.scope_label,
        topic=current.topic,
        last_section_number=max(used, _highest_number(sections)),
        materials_read_at=materials_read_at,
        plan=planned or None,
    )


def kept_state(guide: GuideRow, sections: list[Section]) -> dict[str, Any]:
    """The read marks and check answers of `guide` that survive an update to
    `sections`: those on the sections it keeps."""
    had = {section.id for section in guide.content.sections}
    kept = [s for s in sections if s.status == "written" and s.id in had]
    kept_ids = {section.id for section in kept}
    checks = {item.id for section in kept for item in section.items if item.type == "check"}
    return {
        "read_sections": [section_id for section_id in guide.read_sections if section_id in kept_ids],
        "answers": {
            block_id: answer for block_id, answer in guide.answers.items() if block_id in checks
        },
    }
