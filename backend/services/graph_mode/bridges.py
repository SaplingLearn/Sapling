"""Stored concept bridges: the Bridges lens (build spec 7.2 and 8.5).

A bridge is a pair of one student's concepts, in two DIFFERENT courses, that
are the same idea. Bridges come only from the ``concept_bridges`` agent. There
is no name matching to find them and no fallback: until the refresh job has
run for a student, ``get_bridges`` answers an empty list and the lens says
"None found yet".

Two halves:

``refresh_bridges``  the body of the ``graph.bridges.refresh`` job (``jobs.py``).
    For each pair of the student's current-term courses it asks the agent,
    maps the names in the answer back to node ids by EXACT match against the
    two lists the agent was given (``resolve_pairs``), and then replaces the
    student's ``source = 'agent'`` rows with the result.
``get_bridges``      the read behind the map payload: the stored rows, turned
    so each runs from the weaker concept (to learn) to the stronger (known),
    widest gap first.

The exact match in ``resolve_pairs`` is not the forbidden name matching: it
only turns the agent's own answer back into ids, inside the two courses that
answer was about. Nothing here compares names across courses.

Storage: ``concept_bridges`` (20261207033159_concept_bridges.sql). ``why`` is
🔒, sealed to the row id, so every row's id is minted here before the line is
encrypted. A pair is stored once, with the smaller node id in ``a_node_id``;
the direction the lens draws is not stored, because it follows mastery.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from itertools import combinations
from typing import Iterable

from starlette.concurrency import run_in_threadpool

from agents import WORKER_LIMITS
from agents.concept_bridges import MAX_PAIRS, build_message, concept_bridges_agent
from agents.deps import SaplingDeps
from agents.usage import record_agent_usage
from db.connection import pg_quote_value, table
from services import encryption
from services.academics import current_term
from services.graph_service import aget_graph
from services.tool_signals import Expect, report_empty_result_async

from .model import GraphModel
from .skill import apply_skill

logger = logging.getLogger(__name__)

TABLE = "concept_bridges"
#: The only source today. A refresh replaces exactly these rows, so a source
#: added later (a bridge the student draws, say) survives every run.
SOURCE_AGENT = "agent"

#: Most concepts of one course sent to the model in one call. A course's graph
#: is usually 20 to 60 concepts and the edges agent reads about 110 at once;
#: past this a longer list buys little (the prompt grows, the matching gets
#: worse) and a runaway graph could not otherwise be told from a normal one.
#: A larger course sends its most-mastered concepts, because a bridge is drawn
#: toward a side the student already knows.
MAX_CONCEPTS_PER_COURSE = 100

#: Most course pairs one refresh asks about: one model call each. Ten is every
#: pair of five courses, the largest semester the catalog packs model. The job
#: runs after every upload, so this is what keeps one student's refresh to a
#: fixed, small spend however many courses they hold; with more, the courses
#: with the most concepts are paired first.
MAX_COURSE_PAIRS = 10

#: The most rows one student can hold, so the read can be capped outright.
MAX_ROWS = MAX_COURSE_PAIRS * MAX_PAIRS


@dataclass(frozen=True)
class BridgeConcept:
    id: str
    name: str
    description: str | None = None
    mastery: float = 0.0


@dataclass(frozen=True)
class CourseConcepts:
    """One course's side of a model call."""

    course_id: str
    label: str
    concepts: list[BridgeConcept] = field(default_factory=list)


# ── what a refresh asks about (pure) ────────────────────────────────────────


def courses_from(nodes: Iterable[dict]) -> list[CourseConcepts]:
    """The courses of a graph payload that have concepts, each capped at
    ``MAX_CONCEPTS_PER_COURSE``, largest first.

    Reads the raw ``aget_graph`` nodes: a concept's name is ``concept_name``
    there, and a description is passed on where a node carries one.
    """
    labels: dict[str, str] = {}
    by_course: dict[str, list[BridgeConcept]] = {}
    for n in nodes:
        course_id = n.get("course_id")
        if not course_id:
            continue
        if n.get("is_subject_root"):
            labels[course_id] = n.get("concept_name") or n.get("subject") or ""
            continue
        name = n.get("concept_name")
        if not isinstance(name, str) or not name.strip() or not n.get("id"):
            continue
        description = n.get("description")
        by_course.setdefault(course_id, []).append(BridgeConcept(
            id=n["id"],
            name=name,
            description=description if isinstance(description, str) else None,
            mastery=float(n.get("mastery_score") or 0.0),
        ))
    out: list[CourseConcepts] = []
    for course_id, concepts in by_course.items():
        if len(concepts) > MAX_CONCEPTS_PER_COURSE:
            logger.warning(
                "graph mode bridges: course %s has %d concepts; sending the %d most mastered",
                course_id, len(concepts), MAX_CONCEPTS_PER_COURSE,
            )
            concepts = sorted(
                concepts, key=lambda c: (-c.mastery, c.name.casefold(), c.id)
            )[:MAX_CONCEPTS_PER_COURSE]
        # Name order, so the prompt does not move when mastery does.
        concepts = sorted(concepts, key=lambda c: (c.name.casefold(), c.id))
        out.append(CourseConcepts(course_id, labels.get(course_id, ""), concepts))
    out.sort(key=lambda c: (-len(c.concepts), c.course_id))
    return out


def course_pairs(
    courses: list[CourseConcepts],
) -> list[tuple[CourseConcepts, CourseConcepts]]:
    """Every pair of courses, at most ``MAX_COURSE_PAIRS``. One course has no
    pairs. ``courses`` is largest first, so a cut drops the smallest."""
    pairs = list(combinations(courses, 2))
    if len(pairs) > MAX_COURSE_PAIRS:
        logger.warning(
            "graph mode bridges: %d course pairs; asking about the first %d",
            len(pairs), MAX_COURSE_PAIRS,
        )
    return pairs[:MAX_COURSE_PAIRS]


def resolve_pairs(
    pairs: Iterable, first: CourseConcepts, second: CourseConcepts
) -> list[dict]:
    """The agent's answer as ``{a_node_id, b_node_id, why, strength}`` rows.

    Each name must be EXACTLY a concept name of one of the two courses the
    agent was given, and the two must be in different courses. Anything else
    is dropped: a name the model reworded or invented, a pair inside one
    course, a pair with no ``why``. The model may answer a pair the other way
    round (second course first); that still resolves. A pair is kept once, the
    first time it appears (the prompt asks for the surest first).
    """
    in_first = {c.name: c.id for c in first.concepts}
    in_second = {c.name: c.id for c in second.concepts}
    out: dict[tuple[str, str], dict] = {}
    dropped = 0
    for pair in pairs:
        one, other = in_first.get(pair.a), in_second.get(pair.b)
        if one is None or other is None:
            one, other = in_first.get(pair.b), in_second.get(pair.a)
        why = (pair.why or "").strip()
        if one is None or other is None or one == other or not why:
            dropped += 1
            continue
        low, high = sorted((one, other))
        out.setdefault((low, high), {
            "a_node_id": low,
            "b_node_id": high,
            "why": why,
            "strength": round(float(pair.strength), 4),
        })
    if dropped:
        logger.info(
            "graph mode bridges: dropped %d pair(s) that did not resolve to two "
            "courses' concepts", dropped,
        )
    return list(out.values())


# ── refresh (the job's body) ────────────────────────────────────────────────


async def _current_semester() -> str | None:
    """The current term's label: the ``semester`` the map is opened with."""
    term = await run_in_threadpool(current_term)
    if not term:
        return None
    return term.get("label") or term.get("id")


async def _ask(user_id: str, first: CourseConcepts, second: CourseConcepts) -> list[dict]:
    """One model call for one pair of courses, as resolved rows."""
    deps = SaplingDeps(
        user_id=user_id, course_id=None, supabase=None, request_id=str(uuid.uuid4()),
    )
    message = build_message(
        first.label, [(c.name, c.description) for c in first.concepts],
        second.label, [(c.name, c.description) for c in second.concepts],
    )
    result = record_agent_usage(
        await concept_bridges_agent.run(message, deps=deps, usage_limits=WORKER_LIMITS),
        feature="graph_mode", task="concept_bridges", user_id=user_id,
    )
    return resolve_pairs(result.output.pairs, first, second)


def _sealed_row(user_id: str, found: dict, now: str) -> dict:
    """One row to write: a fresh id, and ``why`` sealed to it."""
    row = {
        "id": str(uuid.uuid4()),
        "user_id": user_id,
        "a_node_id": found["a_node_id"],
        "b_node_id": found["b_node_id"],
        "strength": found["strength"],
        "source": SOURCE_AGENT,
        "created_at": now,
    }
    row["why"] = encryption.encrypt_if_present(
        found["why"], bind=encryption.bind(TABLE, "why", row)
    )
    return row


#: Ids per delete: PostgREST puts an ``in.(…)`` list in the URL.
_DELETE_CHUNK = 50


async def _replace_agent_rows(user_id: str, rows: list[dict]) -> None:
    """Make ``rows`` the student's agent bridges.

    Upsert first, then delete only the agent rows whose pair the new set does
    not hold (read back by id, so only ids this module read go into the
    filter). No new rows: every agent row goes, as before."""
    handle = table(TABLE)
    mine = {"user_id": f"eq.{user_id}", "source": f"eq.{SOURCE_AGENT}"}
    if not rows:
        await handle.adelete(mine)
        return
    await handle.aupsert(rows, on_conflict="user_id,a_node_id,b_node_id")
    kept = {(r["a_node_id"], r["b_node_id"]) for r in rows}
    stored = await handle.aselect("id,a_node_id,b_node_id", filters=mine, order="id.asc") or []
    stale = [
        str(r["id"]) for r in stored
        if r.get("id") and (r.get("a_node_id"), r.get("b_node_id")) not in kept
    ]
    for start in range(0, len(stale), _DELETE_CHUNK):
        part = stale[start:start + _DELETE_CHUNK]
        await handle.adelete(
            {**mine, "id": f"in.({','.join(pg_quote_value(i) for i in part)})"}
        )


async def refresh_bridges(user_id: str) -> dict:
    """Find the student's bridges again and replace their agent rows.

    Every model call is made BEFORE anything is written, so a call that fails
    (a provider outage, the student's token budget) raises with the stored
    rows untouched, and the job's retry starts over. The write is one upsert
    of the new set (it merges on the pair), THEN a delete of the student's
    agent rows whose pair is not in it (``_replace_agent_rows``): a write that
    fails leaves the old set standing rather than none, and running it twice
    ends in the same state. A student with fewer than two courses that have
    concepts ends with no agent rows.

    Returns counts only: ``{"courses", "course_pairs", "bridges"}``.
    """
    if not user_id:
        raise ValueError("refresh_bridges needs a user id")
    graph = apply_skill(await aget_graph(user_id, await _current_semester(), skill=True))
    courses = courses_from(graph.get("nodes") or [])
    pairs = course_pairs(courses)

    found: dict[tuple[str, str], dict] = {}
    for first, second in pairs:
        for row in await _ask(user_id, first, second):
            found.setdefault((row["a_node_id"], row["b_node_id"]), row)

    now = datetime.now(timezone.utc).isoformat()
    rows = [_sealed_row(user_id, row, now) for row in found.values()]

    await _replace_agent_rows(user_id, rows)
    return {"courses": len(courses), "course_pairs": len(pairs), "bridges": len(rows)}


# ── the read behind the map ─────────────────────────────────────────────────


def _open_why(row: dict) -> str | None:
    """The row's line, or None when it does not open in this cell. Strict on
    purpose: a value that fails to decrypt is never shown as it is stored."""
    value = row.get("why")
    if not isinstance(value, str) or not value:
        return None
    try:
        return encryption.decrypt(value, bind=encryption.bind(TABLE, "why", row))
    except Exception:  # noqa: BLE001 - one unreadable row must not cost the rest
        logger.warning("graph mode bridges: row %s did not decrypt; skipped", row.get("id"))
        return None


async def get_bridges(user_id: str, model: GraphModel) -> list[dict]:
    """The student's stored bridges that are on this map, as
    ``[{id, a, b, why, strength}]``.

    Each runs from the weak side (to learn) to the strong side (known):
    ``a`` is the concept with the lower mastery, ``b`` the higher. The list is
    sorted by the gap between the two, widest first (spec 7.2). A row whose
    concepts are not both on the map (another term's courses) is skipped.

    Empty is the ordinary answer before the refresh job has run, so it is only
    reported (``tool_signals``) when it should not be: the student has a
    stored bridge touching a concept on this map, and none came out.
    """
    rows = await table(TABLE).aselect(
        "id,a_node_id,b_node_id,strength,why",
        filters={"user_id": f"eq.{user_id}"},
        order="id.asc",
        limit=MAX_ROWS,
    ) or []
    out: list[tuple[float, dict]] = []
    touching = 0
    for row in rows:
        one = model.concepts.get(row.get("a_node_id"))
        other = model.concepts.get(row.get("b_node_id"))
        if one is not None or other is not None:
            touching += 1
        if one is None or other is None:
            continue
        why = _open_why(row)
        if why is None:
            continue
        weak, strong = (one, other) if one.p <= other.p else (other, one)
        try:
            strength = max(0.0, min(1.0, float(row.get("strength"))))
        except (TypeError, ValueError):
            strength = 0.0
        out.append((strong.p - weak.p, {
            "id": row["id"],
            "a": weak.id,
            "b": strong.id,
            "why": why,
            "strength": round(strength, 4),
        }))
    out.sort(key=lambda item: (-item[0], -item[1]["strength"], item[1]["id"]))
    bridges = [bridge for _, bridge in out]
    if not bridges:
        await report_empty_result_async(
            "get_bridges",
            user_id=user_id,
            count=0,
            expect=Expect.HAS_GRAPH,
            feature="graph_mode",
            # Known here, so no probe read: a stored bridge names a concept
            # that is on this map, yet the lens has nothing to show.
            plausible=touching > 0,
            payload={"stored": len(rows), "on_map": touching},
        )
    return bridges
