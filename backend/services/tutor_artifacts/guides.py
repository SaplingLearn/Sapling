"""A study guide the Tutor makes in a conversation ("make me a study guide",
"a study guide for the midterm", "a study guide on recursion"), through the
Study guide section's own maker (the owner's "Tutor artifacts: what goes
where", 2026-12-06).

Nothing here writes a guide. The maker is `services.study_guides`:

- `aget_options`: what the New study guide modal offers for the class (its
  exams and assignments, and the materials it pre-selects for each);
- `acreate_guide`: the modal's create, with its checks and its hourly limit
  on new guides. It inserts a normal `study_guides` row, still to be written,
  which the Study page lists like any other;
- the generation run (its own limit and claim) starts when the guide is first
  opened in the reader, here the panel beside the chat, as in Study.

What the guide is for is decided from the topic the student named (`_achoose`,
issue #1032):

- none: the whole course, from the materials the modal would pre-select;
- an exam or assignment of the class ("Midterm 2"): that one, the same way;
- the class itself, or an exam it does not list: the whole course, and the
  tutor is told to say so;
- anything else is a subject: a guide on that topic, from the student's
  documents that cover it (`grounding.covers`). When none does, no guide is
  made and the student is told, never a whole-course guide in its place.

The `tutor_artifacts` row is a REFERENCE (`GuideRef`): it ties the guide to
the session that asked for it, and holds only its id.
"""
from __future__ import annotations

import asyncio
import logging
import re
from dataclasses import dataclass

from db.connection import table
from models.study_guide import GuideOptions, GuideRequest, ScopeKind, ScopeOption
from models.tutor_artifact import GuideRef
from services import grounding
from services.study_guides import GuideInvalid, GuideNotFound, GuideRateLimited, acreate_guide, aget_options
from services.tutor_artifacts import store
from services.tutor_artifacts.chat import _norm_words, match_concept
from services.tutor_artifacts.components import MakeRequest
from services.tutor_artifacts.errors import TutorArtifactError

logger = logging.getLogger(__name__)

#: Why no guide was made: the class has nothing it could be written from, or
#: nothing on the topic asked for.
NO_MATERIALS = "no_materials"
OFF_TOPIC = "off_topic"
TITLE = "Study guide"
#: A guide on a topic is never written from the syllabus, which lists topics
#: and teaches none (an exam's suggested materials leave it out too).
_SYLLABUS = "syllabus"
#: Words that say an assessment is meant, not a subject.
_ASSESSED = frozenset(
    "assignment essay exam final finals homework hw lab midterm paper problem project ps pset quiz test".split()
)
#: Words of a course's name that a student leaves out of it.
_NAME_FILLER = frozenset("i ii iii intro introduction introductory the to of and".split())


@dataclass(frozen=True)
class _Choice:
    """What the guide is for and made from. `topic` is set for a guide on one."""

    kind: ScopeKind
    id: str | None
    title: str
    material_ids: list[str]
    topic: str = ""
    #: `chat._ALSO`: what the student is told about it.
    also: str | None = None


def pick_scope(options: GuideOptions, topic: str) -> ScopeOption | None:
    """The exam or assignment `topic` names, or None. A title is matched as a
    concept is, but a topic that only shares words with one ("Recursion", with
    a "Homework 3: Recursion" in the class) names it only when it says an
    assessment is meant. Pure."""
    named = {s.id: s.title for s in options.scopes if s.id and s.title}
    found = match_concept(topic, named) if topic else None
    if found is None:
        return None
    meant = _ASSESSED & set(re.findall(r"[a-z]+", topic.lower()))
    if not meant and _norm_words(topic) != _norm_words(found[1]):
        return None
    return next(s for s in options.scopes if s.id == found[0])


def _of(scope: ScopeOption, also: str | None = None) -> _Choice:
    return _Choice(scope.kind, scope.id, scope.title, scope.suggested_material_ids, also=also)


def is_course_name(topic: str, name: str, code: str) -> bool:
    """Whether `topic` is the course itself: its name ("Algorithms", of
    "Introduction to Algorithms") or its code ("cs111", of "CAS CS 111"). Pure."""
    def parts(text: str) -> set[str]:
        return set(re.findall(r"[a-z]+|\d+", (text or "").lower())) - _NAME_FILLER

    said = parts(topic)
    number = {p for p in said if p.isdigit()}
    return bool(said) and (said == parts(name) or (bool(number) and said <= parts(code)))


async def _names_course(course_id: str, topic: str) -> bool:
    if grounding.names_class(topic):
        return True
    rows = await table("courses").aselect("course_name,course_code", filters={"id": f"eq.{course_id}"}, limit=1)
    row = (rows or [{}])[0]
    return is_course_name(topic, row.get("course_name") or "", row.get("course_code") or "")


async def _amaterials_on(req: MakeRequest, options: GuideOptions, topic: str) -> list[str]:
    """The class's documents that cover `topic`, oldest first: by their
    summary and key concepts, or by their own passages closest to it. Raises
    when there is none, saying whether nothing could be read, the class has
    nothing on the topic, or the read failed (which is no answer)."""
    ids = [m.id for m in options.materials if m.category != _SYLLABUS]
    if not options.materials:
        raise TutorArtifactError(422, "None of this course's files can be read yet.", reason=NO_MATERIALS)
    found = await grounding.agather(req.user_id, req.course_id, grounding.profiles.study_guide_topic(topic, ids))
    said: dict[str, list[tuple[str, float | None]]] = {i: [] for i in ids}
    for source in found.sources:
        texts = [source.summary, *(f"{name}: {about}" for name, about in source.notes)]
        said.setdefault(source.id, []).extend((text, None) for text in texts)
    for passage in found.passages:
        said.setdefault(passage.doc_id or "", []).append((passage.text, passage.similarity))
    chosen = [i for i in ids if grounding.covers(topic, said[i])]
    if chosen:
        return chosen[-grounding.profiles.STUDY_GUIDE_MAX_SOURCES:]
    if found.diagnostics.documents_failed or found.diagnostics.passages_failed:
        raise TutorArtifactError(503, "Couldn't make that just now. Try again.")
    if ids and not found.sources and not found.passages:
        raise TutorArtifactError(422, "None of this course's files can be read yet.", reason=NO_MATERIALS)
    logger.info("tutor_artifact: no document covers the topic; no guide made (read=%d)", len(found.sources))
    raise TutorArtifactError(422, "None of this course's files covers that topic.", reason=OFF_TOPIC)


async def _achoose(req: MakeRequest, options: GuideOptions) -> _Choice:
    whole, topic = options.scopes[0], req.asked.strip()
    if not topic:
        return _of(whole)
    named = pick_scope(options, topic)
    if named is not None:
        return _of(named)
    if await _names_course(req.course_id, topic):
        return _of(whole, also="whole_course")
    return _Choice("course", None, topic, await _amaterials_on(req, options, topic), topic=topic)


async def _acreate(req: MakeRequest) -> tuple[str, _Choice]:
    choice = await _achoose(req, await aget_options(req.user_id, req.course_id, None))
    request = GuideRequest(course_id=req.course_id, scope_kind=choice.kind, scope_id=choice.id,
                           material_ids=choice.material_ids)
    return await acreate_guide(req.user_id, request, topic=choice.topic), choice


def make_guide(req: MakeRequest) -> dict:
    """Create the guide with Study's maker and store the reference row. Sync:
    it runs in the chat turn's worker thread (no event loop there), so the
    Study guide section's async maker runs on a loop of its own."""
    store.assert_room(req.user_id, req.course_id)
    try:
        guide_id, choice = asyncio.run(_acreate(req))
    except GuideNotFound as exc:
        raise TutorArtifactError(404, exc.detail) from exc
    except GuideRateLimited as exc:
        raise TutorArtifactError(429, exc.detail) from exc
    except GuideInvalid as exc:  # the class has no material that can be read yet
        raise TutorArtifactError(422, exc.detail, reason=NO_MATERIALS) from exc
    whole = choice.kind == "course" and not choice.topic
    title = TITLE if whole else f"{TITLE}: {choice.title}"[:80]
    made = store.create(req.user_id, course_id=req.course_id, session_id=req.session_id, kind="guide",
                        title=title, topic=choice.title, content=GuideRef(guide_id=guide_id).model_dump())
    return {**made, "also": choice.also}
