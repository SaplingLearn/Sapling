"""The learner reader: what the student knows in a course. Moved from
``services/study_guides/signals.py``.

The ONE skill read (spec §13 A160): each concept's decayed belief from
``learner_state`` once it has a graded answer of its own (``opps > 0``),
else None (Not started), never the stored ``graph_nodes.mastery_score``
mirror. Tiers are cut by the one ladder (`learning.mastery.ladder_tier`).
Every screen and every generator reads this, so one concept cannot read as
weak on one and fine on another.

The knowledge graph keys on the abstract course id, not the offering. Both
reads report through `tool_signals` (``<feature>_mastery``,
``<feature>_mistakes``) so a student who has data but reads back none is
counted instead of looking like a new student.

Async readers never call a sync DB verb on the loop: the table reads are the
``a*`` verbs and ``read_states`` runs in the threadpool. The sync twins are
for callers already in the threadpool. A database error is raised: `gather`
turns it into an empty part.
"""
from __future__ import annotations

import logging
from collections.abc import Sequence

from starlette.concurrency import run_in_threadpool

from db.connection import pg_quote_value, table
from learning.learner_state import read_states
from learning.mastery import ladder_tier
from services.concept_edges import normalize as concept_key
from services.encryption import bind, decrypt_json_column
from services.grounding.bundle import ConceptSkill, Learner, Mistake
from services.grounding.spec import LearnerRead
from services.tool_signals import Expect, report_empty_result, report_empty_result_async

logger = logging.getLogger(__name__)

#: Digest fields that hold mistakes, most specific first.
_MISTAKE_FIELDS = ("common_mistakes", "weak_areas")
#: The tiers counted as weak: Not started and Getting started.
_WEAK_TIERS = ("unexplored", "struggling")


def _node_filters(user_id: str, course_id: str) -> dict:
    """Every stored node is a concept: a course's root is built by
    ``get_graph`` for its payload and never stored."""
    return {"user_id": f"eq.{user_id}", "course_id": f"eq.{course_id}"}


def _named(rows: list[dict] | None) -> list[dict]:
    return [row for row in rows or [] if (row.get("concept_name") or "").strip()]


async def anodes(user_id: str, course_id: str) -> list[dict]:
    """The student's concept nodes in the course: ``id``, ``concept_name``
    and ``mastery_score``, in name order."""
    return _named(await table("graph_nodes").aselect(
        "id,concept_name,mastery_score", filters=_node_filters(user_id, course_id),
        order="concept_name.asc,id.asc",
    ))


def nodes(user_id: str, course_id: str) -> list[dict]:
    return _named(table("graph_nodes").select(
        "id,concept_name,mastery_score", filters=_node_filters(user_id, course_id),
        order="concept_name.asc,id.asc",
    ))


def skill_of(state) -> float | None:
    """A160: the decayed belief once graded, else None (Not started)."""
    return state.p_known if state is not None and state.opps > 0 else None


def _skills(found: list[dict], states: dict) -> tuple[ConceptSkill, ...]:
    out = []
    for n in found:
        skill = skill_of(states.get(n["id"]))
        out.append(ConceptSkill(node_id=n["id"], name=n["concept_name"], skill=skill, tier=ladder_tier(skill)))
    return tuple(out)


def _mastery_report(user_id: str, course_id: str, count: int, feature: str) -> dict:
    return {
        "user_id": user_id, "count": count, "expect": Expect.HAS_GRAPH, "feature": feature,
        # The probe asks about the slice that was read.
        "scope": {"course_id": f"eq.{course_id}"},
    }


async def askills(
    user_id: str, course_id: str, *, feature: str, found: list[dict] | None = None,
) -> tuple[ConceptSkill, ...]:
    """Every concept of the student's in the course with its A160 skill.
    ``found`` reuses a node read already made."""
    found = found if found is not None else await anodes(user_id, course_id)
    await report_empty_result_async(
        f"{feature}_mastery", **_mastery_report(user_id, course_id, len(found), feature))
    states = await run_in_threadpool(read_states, user_id, [n["id"] for n in found])
    return _skills(found, states)


def skills(
    user_id: str, course_id: str, *, feature: str, found: list[dict] | None = None,
) -> tuple[ConceptSkill, ...]:
    found = found if found is not None else nodes(user_id, course_id)
    report_empty_result(f"{feature}_mastery", **_mastery_report(user_id, course_id, len(found), feature))
    return _skills(found, read_states(user_id, [n["id"] for n in found]))


def weakest(skills: Sequence[ConceptSkill], limit: int | None) -> tuple[str, ...]:
    """The weak concepts' names (Not started and Getting started), weakest
    first: Not started counts as 0. The order is decided before the cap, so
    the cap never keeps a less weak one on row order."""
    if not limit:
        return ()
    weak = sorted(
        (c for c in skills if c.tier in _WEAK_TIERS),
        key=lambda c: c.skill if c.skill is not None else 0.0,
    )
    return tuple(c.name for c in weak[:limit])


async def aconcept_node(user_id: str, course_id: str, concept: str) -> dict | None:
    """The student's node for ``concept``, matched the way the tree spells
    it (``concept_key``), or None when the tree does not have it."""
    wanted = concept_key(concept)
    return next(
        (n for n in await anodes(user_id, course_id) if concept_key(n["concept_name"]) == wanted),
        None,
    )


# ── Quiz-history mistakes ─────────────────────────────────────────────────────


def _digest_mistakes(row: dict) -> list[str]:
    """The mistakes one quiz digest (a ``quiz_context`` row) holds, without
    repeats. Raises when the column does not decrypt."""
    digest = decrypt_json_column(
        row.get("context_json"), bind=bind("quiz_context", "context_json", row))
    if not isinstance(digest, dict):
        return []
    texts: dict[str, str] = {}
    for name in _MISTAKE_FIELDS:
        entries = digest.get(name)
        for entry in entries if isinstance(entries, list) else []:
            text = " ".join(str(entry or "").split())
            if text:
                texts.setdefault(text.casefold(), text)
    return list(texts.values())


def _mistakes_by_node(rows: list[dict]) -> dict[str, list[str]]:
    found: dict[str, list[str]] = {}
    for row in rows:
        try:
            texts = _digest_mistakes(row)
        except Exception as exc:  # noqa: BLE001 — a wrong key, a damaged value, not JSON
            logger.warning("grounding: a quiz digest did not decrypt (%s); left out", type(exc).__name__)
            continue
        if texts:
            found[row["concept_node_id"]] = texts
    return found


def _wanted_nodes(found: list[dict], concepts: Sequence[str] | None) -> list[dict]:
    """The nodes mistakes are read for, in the order of ``concepts`` (None:
    every node, in the tree's order)."""
    if concepts is None:
        return list(found)
    # A repeated name takes its last place, as the study guide always read it.
    wanted = {concept_key(name): position for position, name in enumerate(concepts)}
    picked = [n for n in found if concept_key(n["concept_name"]) in wanted]
    picked.sort(key=lambda n: wanted[concept_key(n["concept_name"])])
    return picked


def _digest_filters(user_id: str, picked: list[dict]) -> dict:
    node_ids = f"in.({','.join(pg_quote_value(n['id']) for n in picked)})"
    return {"user_id": f"eq.{user_id}", "concept_node_id": node_ids}


def _numbered(picked: list[dict], rows: list[dict], read: LearnerRead) -> tuple[Mistake, ...]:
    by_node = _mistakes_by_node(rows)
    chosen = [
        (node["concept_name"], text)
        for node in picked
        for text in by_node.get(node["id"], [])[: read.max_mistakes_per_concept]
    ][: read.max_mistakes]
    return tuple(
        Mistake(id=f"m{number}", concept=concept, text=text)
        for number, (concept, text) in enumerate(chosen, start=1)
    )


def _mistakes_report(user_id: str, node_ids: str, count: int, feature: str) -> dict:
    # Counts the digests read, not the mistakes in them: a student whose
    # quizzes recorded no mistakes has nothing missing.
    return {
        "user_id": user_id, "count": count, "expect": Expect.HAS_ATTEMPTS, "feature": feature,
        "scope": {"concept_node_id": node_ids},
    }


async def amistakes(
    user_id: str, course_id: str, read: LearnerRead, *, feature: str, found: list[dict] | None = None,
) -> tuple[Mistake, ...]:
    """The recorded quiz mistakes for ``read.mistake_concepts``, in that
    order: at most ``max_mistakes_per_concept`` per concept and
    ``max_mistakes`` in all. ``found`` reuses a node read already made."""
    picked = _wanted_nodes(found if found is not None else await anodes(user_id, course_id),
                           read.mistake_concepts)
    if not picked:
        return ()
    filters = _digest_filters(user_id, picked)
    node_ids = filters["concept_node_id"]
    # user_id + concept_node_id are context_json's binding (M13).
    rows = await table("quiz_context").aselect("user_id,concept_node_id,context_json", filters=filters) or []
    await report_empty_result_async(
        f"{feature}_mistakes", **_mistakes_report(user_id, node_ids, len(rows), feature))
    return _numbered(picked, rows, read)


def mistakes(
    user_id: str, course_id: str, read: LearnerRead, *, feature: str, found: list[dict] | None = None,
) -> tuple[Mistake, ...]:
    picked = _wanted_nodes(found if found is not None else nodes(user_id, course_id), read.mistake_concepts)
    if not picked:
        return ()
    filters = _digest_filters(user_id, picked)
    node_ids = filters["concept_node_id"]
    # user_id + concept_node_id are context_json's binding (M13).
    rows = table("quiz_context").select("user_id,concept_node_id,context_json", filters=filters) or []
    report_empty_result(f"{feature}_mistakes", **_mistakes_report(user_id, node_ids, len(rows), feature))
    return _numbered(picked, rows, read)


# ── The whole read ────────────────────────────────────────────────────────────


async def aread_learner(user_id: str, course_id: str, read: LearnerRead, *, feature: str) -> Learner:
    """Skills (and weak concepts) and mistakes, as ``read`` asks."""
    found = await anodes(user_id, course_id)
    wants_skills = read.skills or bool(read.weak_limit)
    got = await askills(user_id, course_id, feature=feature, found=found) if wants_skills else ()
    return Learner(
        skills=got if read.skills else (),
        weak=weakest(got, read.weak_limit),
        mistakes=await amistakes(user_id, course_id, read, feature=feature, found=found) if read.mistakes else (),
    )


def read_learner(user_id: str, course_id: str, read: LearnerRead, *, feature: str) -> Learner:
    found = nodes(user_id, course_id)
    wants_skills = read.skills or bool(read.weak_limit)
    got = skills(user_id, course_id, feature=feature, found=found) if wants_skills else ()
    return Learner(
        skills=got if read.skills else (),
        weak=weakest(got, read.weak_limit),
        mistakes=mistakes(user_id, course_id, read, feature=feature, found=found) if read.mistakes else (),
    )
