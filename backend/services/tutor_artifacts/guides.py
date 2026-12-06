"""A study guide the Tutor makes in a conversation ("make me a study guide",
"a study guide for the midterm"), through the Study guide section's own maker
(the owner's "Tutor artifacts: what goes where", 2026-12-06).

Nothing here writes a guide. The maker is `services.study_guides`:

- `aget_options`: what the New study guide modal offers for the class (its
  exams and assignments, and the materials it pre-selects for each);
- `acreate_guide`: the modal's create, with its checks and its hourly limit
  on new guides. It inserts a normal `study_guides` row, still to be written,
  which the Study page lists like any other;
- the generation run (its own limit and claim) starts when the guide is first
  opened in the reader, here the panel beside the chat, as in Study.

The guide is for the exam or assignment the topic names (the chooser's topic:
"Midterm 2"), else for the whole course, from the materials the modal would
pre-select for it. The `tutor_artifacts` row is a REFERENCE (`GuideRef`): it
ties the guide to the session that asked for it, and holds only its id.
"""
from __future__ import annotations

import asyncio

from models.study_guide import GuideOptions, GuideRequest, ScopeOption
from models.tutor_artifact import GuideRef
from services.study_guides import GuideInvalid, GuideNotFound, GuideRateLimited, acreate_guide, aget_options
from services.tutor_artifacts import store
from services.tutor_artifacts.chat import match_concept
from services.tutor_artifacts.components import MakeRequest
from services.tutor_artifacts.errors import TutorArtifactError

#: Why no guide was made when the class has nothing it could be written from.
NO_MATERIALS = "no_materials"
TITLE = "Study guide"


def pick_scope(options: GuideOptions, topic: str) -> ScopeOption:
    """The exam or assignment `topic` names (by its title, as a concept is
    matched), else the whole course (always the first scope). Pure."""
    named = {s.id: s.title for s in options.scopes if s.id and s.title}
    found = match_concept(topic, named) if topic else None
    return next((s for s in options.scopes if found and s.id == found[0]), options.scopes[0])


async def _acreate(req: MakeRequest) -> tuple[str, ScopeOption]:
    options = await aget_options(req.user_id, req.course_id, None)
    scope = pick_scope(options, req.topic)
    request = GuideRequest(course_id=req.course_id, scope_kind=scope.kind, scope_id=scope.id,
                           material_ids=scope.suggested_material_ids)
    return await acreate_guide(req.user_id, request), scope


def make_guide(req: MakeRequest) -> dict:
    """Create the guide with Study's maker and store the reference row. Sync:
    it runs in the chat turn's worker thread (no event loop there), so the
    Study guide section's async maker runs on a loop of its own."""
    store.assert_room(req.user_id, req.course_id)
    try:
        guide_id, scope = asyncio.run(_acreate(req))
    except GuideNotFound as exc:
        raise TutorArtifactError(404, exc.detail) from exc
    except GuideRateLimited as exc:
        raise TutorArtifactError(429, exc.detail) from exc
    except GuideInvalid as exc:  # the class has no material that can be read yet
        raise TutorArtifactError(422, exc.detail, reason=NO_MATERIALS) from exc
    title = TITLE if scope.kind == "course" else f"{TITLE}: {scope.title}"[:80]
    return store.create(req.user_id, course_id=req.course_id, session_id=req.session_id, kind="guide",
                        title=title, topic=scope.title, content=GuideRef(guide_id=guide_id).model_dump())
