"""Read-side graph tools for Pydantic AI agents.

Per ADR 0004: the agent needs to pull mastery state + course-level
misconceptions when planning a quiz. These are the tool surfaces.
The pure-async functions are callable directly from routes;
the *_tool wrappers register on a Pydantic AI Agent.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Sequence
from typing import Any

from pydantic import BaseModel, Field
from pydantic_ai import RunContext

from agents.deps import SaplingDeps
from db.connection import table
from services import prompt_dimensions
from services.academics import user_offering_ids_for_course
from services.tool_signals import Expect, report_empty_result_async

logger = logging.getLogger(__name__)


# ── read_concepts_for_user ────────────────────────────────────────────────


#: Upper bounds on what the MODEL may ask the read tools for (P4I). The
#: arguments are model-chosen, so a prompt-injected "limit=100000" or a list of
#: every concept name would otherwise widen the read and the tokens handed back
#: (own data only; the turn's UsageLimits still apply). Route and quiz callers
#: of the pure functions are not capped.
MAX_TOOL_ROWS = 50
MAX_SEED_CONCEPTS = 20


def _clamp(value, upper: int) -> int:
    try:
        n = int(value)
    except (TypeError, ValueError):
        return 0
    return max(0, min(n, upper))


class ConceptMastery(BaseModel):
    """Per-concept mastery state for the user in a course."""

    concept_name: str
    mastery: float = Field(ge=0.0, le=1.0)
    last_reviewed_at: str | None = None


async def read_concepts_for_user(
    user_id: str,
    course_id: str | None,
) -> list[ConceptMastery]:
    """Return the user's concept mastery for a course (or globally if
    course_id is None). Sorted by mastery ASC so the weakest concepts
    appear first — quiz_agent uses this ordering to focus on weak areas.

    Pure async, callable from routes. Wraps the underlying sync
    Supabase read in asyncio.to_thread so it doesn't block the loop.

    NOTE: The underlying `graph_nodes` table stores the mastery value as
    `mastery_score` and the timestamp as `last_studied_at`. We map them
    here to the agent-facing names (`mastery`, `last_reviewed_at`) so the
    tool contract stays stable even if storage column names change.
    """

    def _fetch() -> list[dict[str, Any]]:
        filters = {"user_id": f"eq.{user_id}"}
        if course_id:
            filters["course_id"] = f"eq.{course_id}"
        try:
            return (
                table("graph_nodes").select(
                    "concept_name,mastery_score,last_studied_at",
                    filters=filters,
                    order="mastery_score.asc",
                )
                or []
            )
        except Exception:
            logger.exception(
                "read_concepts_for_user failed for user=%s course=%s",
                user_id,
                course_id,
            )
            return []

    rows = await asyncio.to_thread(_fetch)
    return [
        ConceptMastery(
            concept_name=r.get("concept_name") or "",
            mastery=float(r.get("mastery_score") or 0.0),
            last_reviewed_at=r.get("last_studied_at"),
        )
        for r in rows
        if r.get("concept_name")
    ]


async def read_concepts_for_user_tool(
    ctx: RunContext[SaplingDeps],
    limit: int = 25,
) -> list[ConceptMastery]:
    """List the student's tracked concepts, weakest first. Each entry
    carries the mastery score (0-1) and when the concept was last
    reviewed (last_reviewed_at) — use this for review-recency questions
    the GRAPH CONTEXT block can't answer.

    The LLM may choose `limit` (how many concepts to see, capped here on
    the wrapper only — the pure function stays uncapped for route/quiz
    callers). user_id/course_id come from deps, never the model. Fetches
    through the retrieval seam (ADR 0023).
    """
    from agents.tools.retrieval import resolve_retrieval

    from services.prompt_safety import neutralize_delimiters

    rows = await resolve_retrieval(ctx.deps).concept_mastery(
        ctx.deps.user_id, ctx.deps.course_id
    )
    # F5: a student with a populated graph whose concept read comes back
    # empty is a discrepancy, not a new student. Shared with the tutor,
    # which registers this same tool — the fourth instance of this bug class
    # is as likely to land there as in the quiz, hence `feature` off deps
    # rather than a hardcoded name.
    #
    # The probe is scoped to the SAME course the read was scoped to. Probing
    # the whole graph would flag every student who has concepts in one course
    # and none in another — the ordinary case for anyone taking more than one
    # class, and enough false alarms to make the signal worthless.
    await report_empty_result_async(
        "read_concepts_for_user",
        user_id=ctx.deps.user_id,
        count=len(rows),
        expect=Expect.HAS_GRAPH,
        feature=getattr(ctx.deps, "feature", "unknown"),
        scope=(
            {"course_id": f"eq.{ctx.deps.course_id}"} if ctx.deps.course_id else None
        ),
        payload={"course_id": ctx.deps.course_id},
    )
    n = _clamp(limit, MAX_TOOL_ROWS)
    # #150 (PR #471 review): concept names are student-derived text — the
    # seed block neutralizes them and this sibling surface must too.
    return [
        r.model_copy(update={"concept_name": neutralize_delimiters(r.concept_name)})
        for r in rows[:n]
    ]


# ── read_graph_neighborhood (#149) ────────────────────────────────────────


class ConceptNode(BaseModel):
    """One concept in the student's course graph, agent-facing shape.

    Names only — row ids never cross the tool boundary (the LLM has no
    business echoing UUIDs, and every write path resolves by name)."""

    concept_name: str
    mastery: float = Field(ge=0.0, le=1.0)
    mastery_tier: str
    last_reviewed_at: str | None = None


class ConceptEdge(BaseModel):
    """A relationship between two concepts, by NAME (never node ids)."""

    source: str
    target: str
    relationship_type: str = "related"
    strength: float | None = None


class GraphNeighborhood(BaseModel):
    """A depth-1 subgraph around the requested seed concepts."""

    concepts: list[ConceptNode]
    edges: list[ConceptEdge]
    truncated: bool = False


async def read_graph_neighborhood(
    user_id: str,
    course_id: str | None,
    concepts: list[str],
    *,
    limit: int = 20,
) -> GraphNeighborhood:
    """Return the depth-1 neighborhood of `concepts` in the user's course
    graph: the seed concepts that exist (matched via the same
    case/whitespace-insensitive normalization `apply_graph_update` dedups
    on), every concept one edge away, and the edges among them — all by
    concept NAME. Row ids are resolved internally and never returned.

    Course scoping is strict: nodes are read with the course filter, and
    since `graph_edges` carries no course_id, edges are kept only when
    BOTH endpoints resolve to a course-scoped node — an edge into another
    course's concept is dropped rather than leaking its name.

    `limit` caps the total concepts returned (seeds first, then
    neighbors, deterministic order); `truncated=True` signals the cap
    bit. Degrades to an empty neighborhood on any DB error — the tutor
    can always answer without the graph; raising would kill the turn.
    """
    # Local import: graph_service imports config at module load; keep this
    # module's import surface unchanged for non-neighborhood callers.
    from services.graph_service import _normalize_concept

    def _fetch() -> GraphNeighborhood:
        empty = GraphNeighborhood(concepts=[], edges=[], truncated=False)
        try:
            node_filters = {"user_id": f"eq.{user_id}"}
            if course_id:
                node_filters["course_id"] = f"eq.{course_id}"
            nodes = (
                table("graph_nodes").select(
                    "id,concept_name,mastery_score,mastery_tier,last_studied_at",
                    filters=node_filters,
                )
                or []
            )

            by_id: dict[str, dict[str, Any]] = {}
            by_norm: dict[str, dict[str, Any]] = {}
            for n in nodes:
                name = n.get("concept_name") or ""
                node_id = n.get("id")
                if not name or not node_id:
                    continue
                by_id[node_id] = n
                by_norm[_normalize_concept(name)] = n

            seed_ids: list[str] = []
            seen_ids: set[str] = set()
            for raw in concepts:
                row = by_norm.get(_normalize_concept(raw or ""))
                if row and row["id"] not in seen_ids:
                    seed_ids.append(row["id"])
                    seen_ids.add(row["id"])
            if not seed_ids:
                return empty

            # Depth-1 edges touching any seed. PostgREST has no OR across
            # two columns in this client's filter dict (one key per
            # column), so: two in.() reads, merged + deduped.
            ids_csv = ",".join(seed_ids)
            edge_cols = "source_node_id,target_node_id,relationship_type,strength"
            edge_rows: list[dict[str, Any]] = []
            for col in ("source_node_id", "target_node_id"):
                edge_rows.extend(
                    table("graph_edges").select(
                        edge_cols,
                        filters={
                            "user_id": f"eq.{user_id}",
                            col: f"in.({ids_csv})",
                        },
                    )
                    or []
                )

            # Dedup (an edge between two seeds comes back from both reads)
            # and drop any edge whose endpoint is outside the course-scoped
            # node map — that endpoint belongs to another course (or is
            # dangling) and must not leak.
            kept_edges: list[dict[str, Any]] = []
            seen_edges: set[tuple] = set()
            for e in edge_rows:
                src, tgt = e.get("source_node_id"), e.get("target_node_id")
                if src not in by_id or tgt not in by_id:
                    continue
                key = (src, tgt, e.get("relationship_type") or "related")
                if key in seen_edges:
                    continue
                seen_edges.add(key)
                kept_edges.append(e)

            # Selection: seeds first, then neighbors in edge order.
            ordered_ids: list[str] = list(seed_ids)
            ordered_set = set(seed_ids)
            for e in kept_edges:
                for nid in (e["source_node_id"], e["target_node_id"]):
                    if nid not in ordered_set:
                        ordered_ids.append(nid)
                        ordered_set.add(nid)

            cap = max(0, int(limit))
            truncated = len(ordered_ids) > cap
            kept_ids = ordered_ids[:cap]
            kept_id_set = set(kept_ids)

            def _clamp(v: Any) -> float:
                try:
                    return max(0.0, min(1.0, float(v or 0.0)))
                except (TypeError, ValueError):
                    return 0.0

            out_concepts = [
                ConceptNode(
                    concept_name=by_id[nid].get("concept_name") or "",
                    mastery=_clamp(by_id[nid].get("mastery_score")),
                    mastery_tier=by_id[nid].get("mastery_tier") or "unexplored",
                    last_reviewed_at=by_id[nid].get("last_studied_at"),
                )
                for nid in kept_ids
            ]
            out_edges = [
                ConceptEdge(
                    source=by_id[e["source_node_id"]]["concept_name"],
                    target=by_id[e["target_node_id"]]["concept_name"],
                    relationship_type=e.get("relationship_type") or "related",
                    strength=e.get("strength"),
                )
                for e in kept_edges
                if e["source_node_id"] in kept_id_set
                and e["target_node_id"] in kept_id_set
            ]
            return GraphNeighborhood(
                concepts=out_concepts, edges=out_edges, truncated=truncated
            )
        except Exception:
            logger.exception(
                "read_graph_neighborhood failed for user=%s course=%s",
                user_id,
                course_id,
            )
            return empty

    return await asyncio.to_thread(_fetch)


async def read_graph_neighborhood_tool(
    ctx: RunContext[SaplingDeps],
    concepts: list[str],
    limit: int = 20,
) -> GraphNeighborhood:
    """Expand the student's knowledge graph around the named concepts:
    each matched concept plus everything one relationship away, with
    mastery, tier, last_reviewed_at, and the connecting edges
    (prerequisite / builds_on / related).

    The LLM supplies only concept NAMES (and optionally `limit`);
    user_id/course_id come from deps so the model can never aim the read
    at another student or course. Fetches through the retrieval seam
    (ADR 0023).
    """
    from agents.tools.retrieval import resolve_retrieval

    from services.prompt_safety import neutralize_delimiters

    hood = await resolve_retrieval(ctx.deps).graph_neighborhood(
        ctx.deps.user_id, ctx.deps.course_id, list(concepts)[:MAX_SEED_CONCEPTS],
        limit=_clamp(limit, MAX_TOOL_ROWS),
    )
    # #150 (PR #471 review): student-derived concept names, same
    # neutralization as the seed block and the mastery reader above.
    return hood.model_copy(update={
        "concepts": [
            c.model_copy(update={"concept_name": neutralize_delimiters(c.concept_name)})
            for c in hood.concepts
        ],
        "edges": [
            e.model_copy(update={
                "source": neutralize_delimiters(e.source),
                "target": neutralize_delimiters(e.target),
            })
            for e in hood.edges
        ],
    })


# ── read_misconceptions_for_course ────────────────────────────────────────


class Misconception(BaseModel):
    """A class-level misconception observed across student sessions."""

    text: str
    related_concept: str | None = None


#: Envelope label on each aggregated mistake handed to a classmate's agent.
CLASS_MISTAKES_SOURCE = "class quiz mistakes aggregated from several students"

#: Row budget per offering. Applied per-offering rather than shared, so one
#: class cannot starve another when a student holds two offerings of a course.
_ROWS_PER_OFFERING = 20
#: Ceiling on the misconception STRINGS handed to the model. Rows are not the
#: unit that costs prompt tokens; entries are.
_MAX_MISCONCEPTIONS = 40


async def read_misconceptions_for_course(
    offering_ids: Sequence[str] | None,
) -> list[Misconception]:
    """Return aggregated misconception strings for one or more offerings (a
    class in a term). Anonymized (sourced from class-wide patterns, not any
    single student). Returns [] when no offerings are given or the underlying
    table has nothing for them.

    Takes OFFERING ids, plural, and the plural is load-bearing twice over.

    Keyspace (#553): `offering_concept_stats.offering_id` holds
    `course_offerings.id`, which is a different keyspace from the abstract
    `courses.id` the graph and the HTTP boundary carry. This function used to
    be handed the latter, so it matched nothing for every student
    indefinitely. Callers resolve course -> offerings via
    `services/academics.py`; that module owns the resolution.

    Plural: a student can be enrolled in more than one offering of the same
    course (a repeat, or a course spanning terms — the rich seed's active user
    holds CS in two). Scoping to a single "current" offering would silently
    drop the other class's aggregates.

    Source: `offering_concept_stats` rows for the offering. Each row
    represents one concept and carries a `common_misconceptions` array
    (populated by the hash-gated aggregation in
    `services/course_context_service.py`). We flatten each array entry
    into its own Misconception, tagging `related_concept` with the
    concept name so the agent can route distractors per-concept.

    The tool contract (returning Misconception[]) is unchanged.
    """
    # A bare `str` IS a Sequence[str], so an un-guarded comprehension would
    # iterate it PER CHARACTER and build `in.(c,a,s,-,c,s,...)` — a filter that
    # matches nothing while looking entirely well-formed. The same shape
    # already bit this batch once (the quiz_history coercer spraying "- r"/
    # "- e"/"- c" into the prompt), and the whole point of #553 is that a
    # silently-matching-nothing filter can survive for months.
    if isinstance(offering_ids, str):
        offering_ids = [offering_ids]
    ids = [str(o) for o in (offering_ids or []) if o]
    if not ids:
        return []

    from services.course_context_service import MIN_MISTAKE_CONTRIBUTORS

    def _fetch() -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        # One read PER offering rather than one `in.(...)` read over all of
        # them. A single query has to share one LIMIT, and the sort key does
        # not break the tie usefully: `course_context_service` stamps every
        # row of an aggregation pass with the same `updated_at`, so ordering
        # within an offering is arbitrary. An offering with a full window of
        # rows would then starve its sibling completely — reintroducing, per
        # offering, exactly the silent drop that taking a LIST of offerings
        # was meant to prevent. Students hold one or two offerings of a given
        # course, so this is one or two indexed reads.
        for offering_id in ids:
            try:
                rows.extend(
                    table("offering_concept_stats").select(
                        "concept_name,common_misconceptions",
                        filters={
                            "offering_id": f"eq.{offering_id}",
                            # Spend the row budget only on rows that actually
                            # carry text. The aggregation writes a stats row
                            # per concept as soon as a class has activity and
                            # fills this array only when it has something to
                            # say, so text-bearing rows are the rare minority
                            # (0 of 72 rows on staging, 0 of 73 on prod).
                            # Unfiltered, the window fills with empty rows and
                            # the tool returns [] for a class that genuinely
                            # has misconceptions — the very symptom #553 is
                            # about. It also keeps this read asking the same
                            # question the F5 probe asks, so a legitimately
                            # quiet class cannot look like a broken one.
                            "common_misconceptions": "neq.{}",
                            # M8: only arrays built under the distinct-student
                            # floor (at least MIN_MISTAKE_CONTRIBUTORS students
                            # named the mistake); a row aggregated before the
                            # floor existed is NULL here and never served.
                            "min_mistake_contributors": f"gte.{MIN_MISTAKE_CONTRIBUTORS}",
                        },
                        order="updated_at.desc",
                        limit=_ROWS_PER_OFFERING,
                    )
                    or []
                )
            except Exception:
                logger.exception(
                    "read_misconceptions_for_course failed for offering=%s",
                    offering_id,
                )
        return rows

    rows = await asyncio.to_thread(_fetch)
    out: list[Misconception] = []
    seen: set[str] = set()
    for r in rows:
        concept = r.get("concept_name") or None
        for m in r.get("common_misconceptions") or []:
            text = (m or "").strip() if isinstance(m, str) else ""
            if not text:
                continue
            key = text.lower()
            if key in seen:
                continue
            seen.add(key)
            out.append(Misconception(text=text, related_concept=concept))
            # Cap what actually reaches the prompt. The old `limit=20` capped
            # ROWS, and each row carries an unbounded array — so the block's
            # real size was never bounded at all. F6 measured this tool's
            # contribution to the prompt; bounding the unit that costs tokens
            # is what makes that number hold.
            if len(out) >= _MAX_MISCONCEPTIONS:
                return out
    return out


async def read_misconceptions_for_course_tool(
    ctx: RunContext[SaplingDeps],
) -> list[Misconception]:
    """Pydantic AI tool wrapper. Reads from ctx.deps.

    #150 / M8: misconception strings are distilled from OTHER students'
    written quiz answers — peer-derived text. Each one reaches the model
    inside the untrusted envelope (so it reads as data about the class, never
    as an instruction, and cannot forge an END marker); the related concept
    name, a short scalar, gets delimiter neutralization.
    """
    from services.prompt_safety import neutralize_delimiters, wrap_untrusted

    # Class-intel consent, enforced at the tool (#553 review finding 4).
    #
    # This tool is registered on quiz_agent unconditionally and system-prompt
    # step 2 tells the model to call it on EVERY run; `use_shared_context`
    # only ever APPENDED an extra routing sentence when true. That looked
    # correct for as long as the read was keyspace-broken and returned []
    # for everyone — fixing #553 would have quietly started feeding other
    # students' aggregated misconceptions to a student who opted out.
    #
    # Enforced here rather than by editing the prompt or the toolset: a
    # system-prompt instruction is a request to a model, and consent is not
    # something to leave to one. Returning [] (not raising) keeps an opted-out
    # run identical to a class with nothing to share.
    if not getattr(ctx.deps, "share_class_context", True):
        prompt_dimensions.record(misconceptions=0)
        return []

    # #553: resolve course -> the student's offerings BEFORE reading. The
    # stats table is keyed on `course_offerings.id`; `ctx.deps.course_id` is
    # the abstract `courses.id` the graph carries. Handing the second to a
    # filter expecting the first matched nothing for every student since the
    # tool was written, and looked exactly like a class with no misconceptions
    # yet. Verified live 2026-08-22: staging 72/72 stats rows key on an
    # offering id and 0 on a course id (prod 73/73); filtering by course id
    # returned 0 in both, filtering by the student's offerings returned 68+4
    # and 73.
    #
    # The resolution is now unconditional rather than probe-only: it is what
    # the READ needs, not merely what the probe needs. It stays a single
    # `academics` call whose two reads are the price of asking the right
    # question at all.
    offering_ids: list[str] = []
    if ctx.deps.course_id:
        try:
            offering_ids = await asyncio.to_thread(
                user_offering_ids_for_course, ctx.deps.user_id, ctx.deps.course_id
            )
        except Exception:
            # Degrade to "no offerings" rather than raising: this is one
            # optional personalization input, and the agent has others.
            logger.warning(
                "read_misconceptions_for_course: offering resolution failed; "
                "returning no class misconceptions", exc_info=True,
            )

    out = await read_misconceptions_for_course(offering_ids)
    # F5: THE canonical instance of this bug class. The probe asks whether
    # aggregates CARRYING MISCONCEPTION TEXT exist for this student's
    # offerings of this course — not merely whether they are enrolled, and
    # not merely whether stats rows exist.
    #
    # The text qualifier matters as much as the scope. Both live environments
    # today hold stats rows whose `common_misconceptions` arrays are all
    # empty (0 of 72 on staging, 0 of 73 on prod — the aggregation runs, the
    # classes just have no misconception text yet). A probe that fired on
    # "any stats row exists" would therefore report a discrepancy on EVERY
    # generation for EVERY student the moment #553 was fixed — the precise
    # alarm-fatigue failure F5 exists to prevent.
    if not out and offering_ids:
        await report_empty_result_async(
            "read_misconceptions_for_course",
            user_id=ctx.deps.user_id,
            count=len(out),
            expect=Expect.COURSE_HAS_AGGREGATES,
            feature=getattr(ctx.deps, "feature", "unknown"),
            scope={"offering_id": f"in.({','.join(offering_ids)})"},
            payload={"course_id": ctx.deps.course_id},
        )
    # F6: this block's contribution to the prompt.
    prompt_dimensions.record(misconceptions=len(out))
    return [
        Misconception(
            text=wrap_untrusted(m.text, source=CLASS_MISTAKES_SOURCE),
            related_concept=(
                neutralize_delimiters(m.related_concept)
                if m.related_concept
                else m.related_concept
            ),
        )
        for m in out
    ]


# ── read_graph_mode_context (Graph Mode, the "Clov" panel) ────────────────


#: Caps on the whole-map read (spec 8.4). The map is the student's own data,
#: but it is handed back whole and a term's graph runs to hundreds of
#: concepts, so the answer is bounded: the concepts that most need attention
#: are kept and the rest are counted in `not_shown`.
GRAPH_MODE_MAX_CONCEPTS = 80
#: Most names one concept's `needs` / `unlocks` list carries.
GRAPH_MODE_MAX_LINKS = 6
#: Most upcoming exams in one answer, soonest first.
GRAPH_MODE_MAX_EXAMS = 10
#: Longest concept, course or exam name handed back.
GRAPH_MODE_NAME_MAX = 80


class MapConcept(BaseModel):
    """One concept on the student's map, agent-facing: names, never ids."""

    name: str
    #: Graph Mode's own status word (Struggling, Fading, Growing, Ready,
    #: Mastered, Learning, Not Started).
    status: str
    #: Mastery as a whole percent.
    mastery_pct: int
    #: Whole days since it was last studied; None when it never was.
    days_since_studied: int | None = None
    needs: list[str] = Field(default_factory=list)
    unlocks: list[str] = Field(default_factory=list)


class MapExam(BaseModel):
    title: str
    due: str
    days_until: int


class MapCourse(BaseModel):
    course: str
    concepts: list[MapConcept] = Field(default_factory=list)
    exams: list[MapExam] = Field(default_factory=list)


class GraphModeMap(BaseModel):
    """The student's whole map, across every course, in a compact form."""

    courses: list[MapCourse] = Field(default_factory=list)
    #: Concepts on the map, before the cap.
    total_concepts: int = 0
    #: Concepts left out by `GRAPH_MODE_MAX_CONCEPTS` (the most settled ones).
    not_shown: int = 0


def map_name(row: dict) -> str:
    """A map row's display name, safe to hand a model.

    The graph stores it as ``concept_name``. A concept name is generated from
    uploaded documents, so it is made one line, clipped, and its envelope
    delimiters neutralised, like every sibling tool's names.
    """
    from services.prompt_safety import neutralize_delimiters

    name = " ".join(str(row.get("concept_name") or row.get("name") or "").split())
    return neutralize_delimiters(name[:GRAPH_MODE_NAME_MAX])


def map_course_labels(payload: dict) -> dict[str, str]:
    """course id → what the student calls it (its code, else its name)."""
    labels: dict[str, str] = {}
    for n in payload.get("nodes") or []:
        if n.get("is_subject_root") and n.get("course_id"):
            labels[n["course_id"]] = map_name(n)
    for c in payload.get("courses") or []:
        label = c.get("course_code") or c.get("course_name")
        if c.get("course_id") and label:
            labels[c["course_id"]] = map_name({"name": label})
    return labels


def _mastery(row: dict) -> float:
    try:
        return max(0.0, min(1.0, float(row.get("mastery_score") or 0.0)))
    except (TypeError, ValueError):
        return 0.0


def graph_mode_map_from(payload: dict) -> GraphModeMap:
    """Shape ``services.graph_mode.get_map``'s payload for the model.

    Pure. When the map is larger than the cap, the concepts kept are the ones
    Graph Mode itself puts first (Struggling, Fading, Growing, Ready, then the
    rest), weakest first within a status.
    """
    from services.graph_mode import KEY_ORDER, STAGE_NAME, pct

    rows = [
        n for n in payload.get("nodes") or []
        if n.get("id") and not n.get("is_subject_root")
    ]
    names = {n["id"]: map_name(n) for n in rows}
    order = {stage: i for i, stage in enumerate(KEY_ORDER)}
    ranked = sorted(
        rows,
        key=lambda n: (order.get(n.get("stage"), len(order)), _mastery(n), names[n["id"]]),
    )
    kept = ranked[:GRAPH_MODE_MAX_CONCEPTS]

    def links(ids) -> list[str]:
        return [names[i] for i in ids or [] if names.get(i)][:GRAPH_MODE_MAX_LINKS]

    labels = map_course_labels(payload)
    by_course: dict[str, MapCourse] = {}

    def course(course_id) -> MapCourse:
        key = course_id or ""
        if key not in by_course:
            by_course[key] = MapCourse(course=labels.get(key) or "Other")
        return by_course[key]

    for n in kept:
        ago = n.get("ago")
        course(n.get("course_id")).concepts.append(
            MapConcept(
                name=names[n["id"]],
                status=STAGE_NAME.get(n.get("stage"), "Not Started"),
                mastery_pct=pct(_mastery(n)),
                days_since_studied=ago if isinstance(ago, int) else None,
                needs=links(n.get("needs")),
                unlocks=links(n.get("unlocks")),
            )
        )
    for x in (payload.get("exams") or [])[:GRAPH_MODE_MAX_EXAMS]:
        course(x.get("course_id")).exams.append(
            MapExam(
                title=map_name({"name": x.get("title")}),
                due=str(x.get("due") or ""),
                days_until=int(x.get("days") or 0),
            )
        )
    return GraphModeMap(
        courses=list(by_course.values()),
        total_concepts=len(rows),
        not_shown=len(rows) - len(kept),
    )


async def read_graph_mode_context(user_id: str) -> GraphModeMap:
    """The student's whole map: every course, never one course's slice.

    Read-only, and built from the same ``get_map`` the Graph Mode screen draws
    itself from, so what the tutor says and what the map shows cannot
    disagree. Degrades to an empty map on a failed read, like the sibling
    readers: the tutor still answers, it just has no map this turn.
    """
    # Imported here: services.graph_mode pulls in the quiz package, which
    # imports the agents that import this module.
    from services.graph_mode import get_map

    try:
        payload = await get_map(user_id)
    except Exception:
        logger.exception("read_graph_mode_context failed")
        return GraphModeMap()
    return graph_mode_map_from(payload)


async def read_graph_mode_context_tool(ctx: RunContext[SaplingDeps]) -> GraphModeMap:
    """The student's whole knowledge map, across every course: per course,
    each concept's status, mastery percent, days since it was studied and
    what it needs and unlocks, plus the upcoming exams. Use it for anything
    the GRAPH MODE CONTEXT block in the message does not already answer.

    Takes no arguments: the student comes from deps, never from the model.
    Registered on the Graph Mode tutor only.
    """
    found = await read_graph_mode_context(ctx.deps.user_id)
    # F5: a student with a populated graph whose whole map comes back empty
    # is a broken read (or a failed one, above), not a new student.
    await report_empty_result_async(
        "read_graph_mode_context",
        user_id=ctx.deps.user_id,
        count=found.total_concepts,
        expect=Expect.HAS_GRAPH,
        feature="graph_mode",
    )
    return found
