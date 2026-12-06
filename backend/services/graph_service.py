from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from functools import partial

import httpx
from starlette.concurrency import run_in_threadpool

from config import (
    MASTERY_LEARNING_MIN,
    MASTERY_MASTERED_MIN,
    MASTERY_STRUGGLING_MIN,
    get_mastery_tier,
)
from db.async_connection import apage_all
from db.connection import page_all, rpc, table
from db.scope import runs_as_service
from services.streak_service import effective_streak, touch_streak_safe
# Module imports, not names: tests patch these on their home modules, and a
# call-time attribute lookup keeps those patches effective (#118 removed the
# function-local imports that hid an ImportError under a broad except).
# course_context_service is the one exception, imported in
# _refresh_touched_course_contexts: see there.
from services import academics, achievement_service
from services.graph_update_model import (  # noqa: F401  (_coerce_unit: re-export, #118)
    GraphUpdate,
    NewEdge,
    NewNode,
    UpdatedNode,
    _coerce_unit,
    clean_concept_name,
)

logger = logging.getLogger(__name__)


def _reshape_enrollment(r: dict) -> dict:
    """Flatten an enrollments→course_offerings→courses/terms join row into the
    legacy flat shape consumers expect:

    - ``course_id`` = the *abstract* course id (the knowledge-graph key),
    - ``courses``   = {course_code, course_name, department, school},
    - plus the new ``offering_id`` and ``term`` (label).
    """
    off = r.get("course_offerings") or {}
    if not isinstance(off, dict):
        off = {}
    course = off.get("courses") or {}
    if not isinstance(course, dict):
        course = {}
    term = off.get("terms") or {}
    if not isinstance(term, dict):
        term = {}
    return {
        "id": r.get("id"),
        "offering_id": r.get("offering_id"),
        "course_id": off.get("course_id"),  # ABSTRACT course id — graph keys on this
        "color": r.get("color"),
        "nickname": r.get("nickname"),
        "enrolled_at": r.get("enrolled_at"),
        "term": term.get("label", ""),
        "courses": {
            "course_code": course.get("course_code", ""),
            "course_name": course.get("course_name", ""),
            "department": course.get("department", ""),
            # Free-text school retired in the academics split; school_id is unpopulated.
            "school": "",
        },
    }


_ENROLLED_COURSES_SELECT = (
    "id,offering_id,color,nickname,enrolled_at,"
    "course_offerings!inner(course_id,"
    "courses!inner(course_code,course_name,department),terms!inner(label))"
)


def _user_enrolled_courses(user_id: str) -> list[dict]:
    """All courses a user is enrolled in, via enrollments → course_offerings →
    courses/terms, reshaped to the legacy flat shape (abstract course_id + nested
    courses dict + offering_id + term label)."""
    try:
        rows = table("enrollments").select(
            _ENROLLED_COURSES_SELECT,
            filters={"user_id": f"eq.{user_id}"},
            order="enrolled_at.asc",
        )
    except Exception:
        return []
    return [_reshape_enrollment(r) for r in (rows or [])]


async def _auser_enrolled_courses(user_id: str) -> list[dict]:
    """Async twin of :func:`_user_enrolled_courses` (#117)."""
    try:
        rows = await table("enrollments").aselect(
            _ENROLLED_COURSES_SELECT,
            filters={"user_id": f"eq.{user_id}"},
            order="enrolled_at.asc",
        )
    except Exception:
        return []
    return [_reshape_enrollment(r) for r in (rows or [])]


def _get_course_nodes(user_id: str, course_id: str) -> list:
    """Get graph nodes for a specific course."""
    return table("graph_nodes").select(
        "*",
        filters={"user_id": f"eq.{user_id}", "course_id": f"eq.{course_id}"},
    ) or []


@runs_as_service  # #115: inserts a users row (service-only)
def ensure_user_exists(user_id: str) -> None:
    """Create a user row if one doesn't exist yet (prevents FK violations).

    Insert only columns that still live on `users` after the 0024 identity split
    — the public profile (incl. `name`) moved to `user_profiles`. A stub user has
    no display name yet; onboarding/oauth populate `user_profiles` separately, so
    we deliberately do NOT create a profile row here.

    The race (two first requests for the same new id) is absorbed by ON CONFLICT
    DO NOTHING, not by a bare `except` (#678 item 1). The old `except Exception:
    pass` was indistinguishable from a swallowed timeout, a 5xx or a schema
    error: the insert "succeeded", the caller carried on, and the FK violation
    this function exists to prevent surfaced somewhere else entirely. Now only
    a genuine duplicate is silent, and anything else propagates to the caller
    that is about to depend on the row.

    DO NOTHING rather than a merge, like `services/profile/users.py`'s
    get-or-create (#674/#676): a DO UPDATE would fire `users`' update triggers
    on the race loser and move a live account's bookkeeping for what is meant
    to be a no-op.
    """
    existing = table("users").select("id", filters={"id": f"eq.{user_id}"})
    if not existing:
        # The SELECT stays as the fast path: this runs on every get_graph, and
        # an unconditional upsert would make a write out of each one.
        table("users").upsert(
            {"id": user_id, "streak_count": 0}, on_conflict="id", ignore_duplicates=True,
        )


@runs_as_service  # #115: inserts a users row (service-only)
async def aensure_user_exists(user_id: str) -> None:
    """Async twin of :func:`ensure_user_exists` (#117) — same DO NOTHING
    upsert, and the same reason it is not a bare `except` (#678 item 1)."""
    existing = await table("users").aselect("id", filters={"id": f"eq.{user_id}"})
    if not existing:
        await table("users").aupsert(
            {"id": user_id, "streak_count": 0}, on_conflict="id", ignore_duplicates=True,
        )


def _event_ts(e: dict) -> str | None:
    """Pull a timestamp off a mastery event row. node_mastery_events rows key on
    ``created_at``; tolerate the legacy ``ts`` key too."""
    return e.get("created_at") or e.get("ts")


def _parse_event_ts(raw: str) -> datetime:
    """Parse a mastery-event timestamp to an aware-UTC datetime.

    Rows in the wild carry three shapes: tz-aware ISO (TIMESTAMPTZ reads via
    PostgREST, and every write after the #248 sweep), legacy naive strings
    (pre-sweep ``utcnow()`` writes — UTC by construction), and Z-suffixed
    strings. Normalize all three to aware UTC so arithmetic against
    ``datetime.now(timezone.utc)`` never mixes naive and aware."""
    ts = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=timezone.utc)
    return ts


def _compute_velocity(events: list) -> float:
    """Mastery gained per day over the last 14 days. Returns 0.0 if insufficient data.

    Operates on ``node_mastery_events`` rows ({delta, created_at, ...}); the legacy
    JSON-blob ``ts`` key is still accepted via ``_event_ts``.
    """
    if not events:
        return 0.0
    cutoff = datetime.now(timezone.utc) - timedelta(days=14)
    recent = []
    for e in events:
        try:
            if _parse_event_ts(_event_ts(e)) > cutoff:
                recent.append(e)
        except Exception:
            pass
    if not recent:
        return 0.0
    positive_gain = sum(e.get("delta", 0) for e in recent if e.get("delta", 0) > 0)
    if positive_gain == 0:
        return 0.0
    try:
        first_ts = _parse_event_ts(_event_ts(recent[0]))
        days = max(1, (datetime.now(timezone.utc) - first_ts).days)
    except Exception:
        days = 1
    return round(positive_gain / days, 4)


def _semester_course_ids(user_id: str, semester: str | None) -> set[str] | None:
    """Optional semester scope (Path A): the courses the user is enrolled in for
    that term. ``None`` means "all terms"; an unresolved label is the empty set.
    Sync (services/academics.py): the async readers hop it off the loop."""
    if not semester:
        return None
    from services.academics import term_id_for_label, user_course_ids_for_term
    term_id = term_id_for_label(semester)
    return user_course_ids_for_term(user_id, term_id) if term_id else set()


def _scope_nodes(nodes_raw: list | None, allowed_course_ids: set[str] | None) -> list:
    nodes = nodes_raw or []
    if allowed_course_ids is not None:
        nodes = [n for n in nodes if n.get("course_id") in allowed_course_ids]
    return nodes


#: Mastery events live in the append-only node_mastery_events table (the
#: graph_nodes.mastery_events JSONB column was dropped in 0023). Read EVERY
#: event of this user's nodes, paged past PostgREST's max_rows, then group by
#: node id: an unpaged oldest-first read would cut off the NEWEST events, which
#: are exactly the ones mastery_events (the last five), learning velocity (the
#: last 14 days) and week_delta (the last 7) are computed from.
_NODE_EVENTS_SELECT = "node_id,delta,reason,created_at"
#: Offset paging needs a total order: `id` breaks created_at ties.
_NODE_EVENTS_ORDER = "created_at.asc,id.asc"


def _node_events_filters(nodes: list) -> dict | None:
    node_ids = {n["id"] for n in nodes}
    return {"node_id": f"in.({','.join(node_ids)})"} if node_ids else None


def _node_events_failed(exc: Exception) -> None:
    logger.warning(
        "graph: mastery events could not be read (%s); velocity and "
        "mastery_events fall back to empty, week_delta is left off",
        type(exc).__name__,
    )


def _node_events(nodes: list) -> list | None:
    """Every event of ``nodes``, oldest first. ``None`` when the read fails,
    so the caller can tell "no events" from "events unknown"."""
    filters = _node_events_filters(nodes)
    if filters is None:
        return []
    try:
        return list(page_all(
            table("node_mastery_events"), _NODE_EVENTS_SELECT,
            filters=filters, order=_NODE_EVENTS_ORDER,
        ))
    except Exception as exc:
        _node_events_failed(exc)
        return None


async def _anode_events(nodes: list) -> list | None:
    """Async twin of :func:`_node_events` (#117)."""
    filters = _node_events_filters(nodes)
    if filters is None:
        return []
    try:
        return [row async for row in apage_all(
            table("node_mastery_events"), _NODE_EVENTS_SELECT,
            filters=filters, order=_NODE_EVENTS_ORDER,
        )]
    except Exception as exc:
        _node_events_failed(exc)
        return None


#: `week_delta` (the Study hub's "+N% this week") covers a ROLLING window: the
#: events created in the last 7 days, as of the read.
WEEK_DELTA_DAYS = 7


def _week_cutoff() -> datetime:
    return datetime.now(timezone.utc) - timedelta(days=WEEK_DELTA_DAYS)


def _sum_week_deltas(event_rows: list, cutoff: datetime) -> dict[str, float]:
    """node id -> the summed ``delta`` of its events at or after ``cutoff``.
    A node with none is absent. Rows without a readable timestamp or delta
    are skipped, as ``_compute_velocity`` skips them."""
    out: dict[str, float] = {}
    for ev in event_rows:
        try:
            if _parse_event_ts(_event_ts(ev)) < cutoff:
                continue
            delta = float(ev.get("delta") or 0.0)
        except Exception:
            continue
        out[ev.get("node_id")] = out.get(ev.get("node_id"), 0.0) + delta
    return out


def _week_deltas(event_rows: list | None, cutoff: datetime) -> dict[str, float] | None:
    """Each node's mastery change since ``cutoff``, over EVERY event of the
    window (``event_rows`` is the complete, paged history). ``None`` when that
    read failed: an unread history would report a wrong number, so the caller
    sends none."""
    if event_rows is None:
        return None
    return _sum_week_deltas(event_rows, cutoff)


#: The STORED streak_count is only reset on the student's next activity, so a
#: lapsed streak would still display; effective_streak reads it as of today
#: (#767).
_STREAK_SELECT = "streak_count,last_active_date"


def get_graph(user_id: str, semester: str | None = None) -> dict:
    ensure_user_exists(user_id)
    enrolled_courses = _user_enrolled_courses(user_id)
    allowed_course_ids = _semester_course_ids(user_id, semester)
    nodes = _scope_nodes(
        table("graph_nodes").select("*", filters={"user_id": f"eq.{user_id}"}),
        allowed_course_ids,
    )
    edges_raw = table("graph_edges").select("*", filters={"user_id": f"eq.{user_id}"})
    event_rows = _node_events(nodes)
    week_deltas = _week_deltas(event_rows, _week_cutoff())
    user_rows = table("users").select(_STREAK_SELECT, filters={"id": f"eq.{user_id}"})
    return _assemble_graph(
        user_id, enrolled_courses, allowed_course_ids, nodes, edges_raw, event_rows or [],
        user_rows,
        week_deltas=week_deltas,
    )


async def _none() -> None:
    """An awaitable None, for a gather slot with nothing to read."""
    return None


async def aget_graph(user_id: str, semester: str | None = None) -> dict:
    """Async twin of :func:`get_graph` (#117): the same reads through the
    ``a*`` seam, the academics term lookup hopped off the loop. The user row
    is ensured first (the streak read depends on it); the five independent
    reads then run concurrently, and the node-events read follows the nodes."""
    await aensure_user_exists(user_id)
    user_filter = {"user_id": f"eq.{user_id}"}
    enrolled_courses, allowed_course_ids, nodes_raw, edges_raw, user_rows = await asyncio.gather(
        _auser_enrolled_courses(user_id),
        run_in_threadpool(_semester_course_ids, user_id, semester) if semester else _none(),
        table("graph_nodes").aselect("*", filters=user_filter),
        table("graph_edges").aselect("*", filters=user_filter),
        table("users").aselect(_STREAK_SELECT, filters={"id": f"eq.{user_id}"}),
    )
    nodes = _scope_nodes(nodes_raw, allowed_course_ids)
    event_rows = await _anode_events(nodes)
    week_deltas = _week_deltas(event_rows, _week_cutoff())
    return _assemble_graph(
        user_id, enrolled_courses, allowed_course_ids, nodes, edges_raw, event_rows or [],
        user_rows,
        week_deltas=week_deltas,
    )


def _assemble_graph(
    user_id: str,
    enrolled_courses: list[dict],
    allowed_course_ids: set[str] | None,
    nodes: list,
    edges_raw: list,
    event_rows: list,
    user_rows: list | None,
    *,
    week_deltas: dict[str, float] | None,
) -> dict:
    """The pure half of :func:`get_graph` / :func:`aget_graph`: no I/O.

    ``week_deltas`` (:func:`_week_deltas`) becomes each concept node's
    ``week_delta``: its summed mastery deltas over the last
    ``WEEK_DELTA_DAYS`` days, 0.0 when it had none. ``None`` (the window
    could not be read) leaves the key off, and the client estimates from
    ``mastery_events``."""
    if allowed_course_ids is not None:
        enrolled_courses = [
            c for c in enrolled_courses if c.get("course_id") in allowed_course_ids
        ]
    node_ids = {n["id"] for n in nodes}

    edges = [
        {
            "id": e["id"],
            "source": e["source_node_id"],
            "target": e["target_node_id"],
            "strength": e["strength"],
            "relationship_type": e.get("relationship_type", "related"),
        }
        for e in edges_raw
        if e["source_node_id"] in node_ids and e["target_node_id"] in node_ids
    ]

    events_by_node: dict[str, list] = {}
    for ev in event_rows:
        events_by_node.setdefault(ev.get("node_id"), []).append(ev)

    # Enrich each node with learning velocity; trim event history for API response
    for n in nodes:
        events = events_by_node.get(n["id"], [])
        n["learning_velocity"] = _compute_velocity(events)
        n["mastery_events"] = events[-5:]  # keep last 5 for UI; full history lives in DB
        if week_deltas is not None:
            # Summed over the whole week, not the five kept above.
            n["week_delta"] = round(week_deltas.get(n["id"], 0.0), 4) + 0.0  # never -0.0

    mastered   = sum(1 for n in nodes if n["mastery_tier"] == "mastered")
    learning   = sum(1 for n in nodes if n["mastery_tier"] == "learning")
    struggling = sum(1 for n in nodes if n["mastery_tier"] == "struggling")
    unexplored = sum(1 for n in nodes if n["mastery_tier"] == "unexplored")

    velocities = [n["learning_velocity"] for n in nodes if n["learning_velocity"] > 0]
    avg_velocity = round(sum(velocities) / len(velocities), 4) if velocities else 0.0

    streak = effective_streak(user_rows[0] if user_rows else None)

    stats = {
        "total_nodes": len(nodes),
        "mastered": mastered,
        "learning": learning,
        "struggling": struggling,
        "unexplored": unexplored,
        "streak": streak,
        "avg_learning_velocity": avg_velocity,
    }

    # Build a course_id → color + name lookup from enrollments
    course_color_map: dict[str, str | None] = {}
    course_name_map: dict[str, str] = {}
    for enrollment in enrolled_courses:
        cid = enrollment["course_id"]
        course = enrollment.get("courses", {}) if isinstance(enrollment.get("courses"), dict) else {}
        course_color_map[cid] = enrollment.get("color")
        course_name_map[cid] = course.get("course_name", "")

    # Stamp each node's subject from its course_id so the frontend has a
    # consistent key, and attach the enrollment color directly. The per-node
    # `color` override (if set) is left in place so the UI can prefer it.
    for n in nodes:
        cid = n.get("course_id")
        if cid and cid in course_name_map:
            n["subject"] = course_name_map[cid]
        if cid and cid in course_color_map:
            n["course_color"] = course_color_map[cid]

    # Build subject root hubs from enrolled courses — one root per DISTINCT
    # abstract course, not per enrollment. A user can hold two offerings of the
    # same abstract course (e.g. re-taking it, or two sections); the graph stays
    # keyed on the abstract course_id, so without this dedup the synthesized
    # subject_root node (and its hub-spoke edges) would be duplicated once per
    # extra enrollment (#355).
    subject_nodes = []
    subject_edges = []
    seen_course_ids: set[str] = set()

    for enrollment in enrolled_courses:
        course_id = enrollment["course_id"]
        if course_id in seen_course_ids:
            continue
        seen_course_ids.add(course_id)
        course = enrollment.get("courses", {}) if isinstance(enrollment.get("courses"), dict) else {}
        course_code = course.get("course_code", "")
        course_name = course.get("course_name", "")

        # Use "Course Code - Course Name" as the subject label
        subject_label = f"{course_code} - {course_name}" if course_code else course_name

        # Find all nodes belonging to this course
        subj_nodes = [n for n in nodes if n.get("course_id") == course_id]

        root_id = f"subject_root__{course_id}"
        if subj_nodes:
            avg_mastery = sum(n["mastery_score"] for n in subj_nodes) / len(subj_nodes)
        else:
            avg_mastery = 0.0

        subject_nodes.append({
            "id": root_id,
            "user_id": user_id,
            "concept_name": subject_label,
            "mastery_score": round(avg_mastery, 4),
            "mastery_tier": "subject_root",
            "course_id": course_id,
            "subject": course_name,
            "course_color": course_color_map.get(course_id),
            "times_studied": sum(n.get("times_studied", 0) for n in subj_nodes),
            "last_studied_at": None,
            "is_subject_root": True,
        })

        for n in subj_nodes:
            subject_edges.append({
                "id": f"subject_edge__{root_id}__{n['id']}",
                "source": root_id,
                "target": n["id"],
                "strength": 0.7,
                "relationship_type": "related",
            })

    return {"nodes": nodes + subject_nodes, "edges": edges + subject_edges, "stats": stats}


# ── Course management ──────────────────────────────────────────────────────────

def get_courses(user_id: str) -> list:
    """
    Return the user's enrolled courses, collapsed to ONE row per **abstract**
    ``course_id``.

    A user can hold the same abstract course across multiple terms (e.g. CS101 in
    Fall 2025 *and* Spring 2026 = two enrollments/offerings sharing one abstract
    ``course_id``). This list is consumed as *abstract courses* — the dashboard
    course count, the /tree filter chips, and the quiz / study / notetaker /
    upload course pickers all key on ``course_id`` — so the old per-enrollment
    fan-out surfaced the same course twice (#449, findings F1/F3). We collapse
    here instead of leaving every consumer to de-dupe.

    Collapse rule: one row per ``course_id``; the **most recent** enrollment
    (latest ``enrolled_at`` — rows arrive ordered ``enrolled_at.asc``, so the
    last occurrence wins) is the representative for
    ``enrollment_id``/``color``/``nickname``/``term``/``enrolled_at``.
    ``node_count`` is the graph-node count for the abstract course (the graph
    keys on ``course_id``), counted **once** — never doubled across offerings.
    Per-enrollment detail is preserved, not dropped: ``enrollment_ids`` and
    ``terms`` carry every offering the user holds for the course. (Gradebook /
    analytics still resolve per-enrollment/term via their own enrollment-keyed
    endpoints, not this abstract-course list.)

    Returns list of dicts with: enrollment_id, course_id (abstract), course_code,
    course_name, school, department, color, nickname, term, node_count,
    enrolled_at, enrollment_ids, terms.
    """
    return [
        _course_entry(group, len(_course_node_ids(user_id, group[0])))
        for group in _collapse_enrollments(_user_enrolled_courses(user_id))
    ]


#: Per-course node-count reads in flight at once in :func:`aget_courses`.
_COURSE_COUNT_CONCURRENCY = 8


async def aget_courses(user_id: str) -> list:
    """Async twin of :func:`get_courses` (#117): the per-course node counts
    run concurrently (at most ``_COURSE_COUNT_CONCURRENCY`` at a time), in
    the same order."""
    gate = asyncio.Semaphore(_COURSE_COUNT_CONCURRENCY)

    async def entry(group) -> dict:
        async with gate:
            node_rows = await table("graph_nodes").aselect(
                "id", filters=_course_nodes_filters(user_id, group[0]),
            ) or []
        return _course_entry(group, len(node_rows))

    groups = _collapse_enrollments(await _auser_enrolled_courses(user_id))
    return list(await asyncio.gather(*(entry(g) for g in groups)))


def _collapse_enrollments(
    rows: list[dict],
) -> list[tuple[str, dict, list[str], list[str]]]:
    """Collapse enrollments to one representative row per abstract course_id,
    preserving first-seen order, while accumulating every enrollment id / term.
    Returns ``(course_id, representative, enrollment_ids, terms)`` groups."""
    order: list[str] = []
    reps: dict[str, dict] = {}
    enrollment_ids: dict[str, list[str]] = {}
    terms: dict[str, list[str]] = {}
    for r in rows:
        course_id = r.get("course_id")  # abstract
        if not course_id:
            continue
        if course_id not in reps:
            order.append(course_id)
            enrollment_ids[course_id] = []
            terms[course_id] = []
        reps[course_id] = r  # last (most recent enrolled_at) wins as representative
        eid = r.get("id")
        if eid and eid not in enrollment_ids[course_id]:
            enrollment_ids[course_id].append(eid)
        term_label = r.get("term")
        if term_label and term_label not in terms[course_id]:
            terms[course_id].append(term_label)
    return [(cid, reps[cid], enrollment_ids[cid], terms[cid]) for cid in order]


def _course_nodes_filters(user_id: str, course_id: str) -> dict:
    # Count nodes for this course (graph keys on the abstract course id).
    # Counted once per distinct course — the fan-out used to run this per
    # enrollment, double-counting the same abstract course's nodes.
    return {"user_id": f"eq.{user_id}", "course_id": f"eq.{course_id}"}


def _course_node_ids(user_id: str, course_id: str) -> list:
    return table("graph_nodes").select(
        "id", filters=_course_nodes_filters(user_id, course_id),
    ) or []


def _course_entry(group: tuple[str, dict, list[str], list[str]], node_count: int) -> dict:
    course_id, r, enrollment_ids, terms = group
    course = r.get("courses", {}) if isinstance(r.get("courses"), dict) else {}
    return {
        "enrollment_id": r["id"],
        "course_id": course_id,
        "course_code": course.get("course_code", ""),
        "course_name": course.get("course_name", ""),
        "school": course.get("school", ""),
        "department": course.get("department", ""),
        "color": r.get("color"),
        "nickname": r.get("nickname"),
        "term": r.get("term", ""),
        "node_count": node_count,
        "enrolled_at": r.get("enrolled_at"),
        "enrollment_ids": enrollment_ids,
        "terms": terms,
    }


def add_course(
    user_id: str,
    course_id: str,
    color: str | None = None,
    nickname: str | None = None,
    term: str | None = None,
) -> dict:
    """
    Enroll a user in a course. ``course_id`` is the abstract catalog course id;
    the enrollment is created against an offering of that course (created if the
    catalog lacks one).

    ``term`` is an optional semester **label** (e.g. "Fall 2026") — the semester
    the caller is enrolling into (the active tab in the Courses & Semesters hub).
    When given and resolvable it picks that term's offering, so the course shows
    up under the tab the user was viewing instead of being silently dropped into
    the date-derived current term. Omitted, it is the term new enrollments
    default to (``academics.onboarding_term``); a label that names no term is
    an error, never a silent fallback.

    Single return contract: ``{course_id, already_existed, ...}`` —
    ``already_existed=True`` carries ``term`` (the label the course is already
    taken in; "" when unknown), ``already_existed=False`` means a fresh
    enrollment was created — or ``{course_id, error}`` when the course/term
    can't be resolved. The up-front no-retake check is the only
    already-existed path: ``resolve_offering``'s conflict retry (migration
    0036) makes a lost create race land on the winner's offering.
    """
    # Verify the abstract course exists in the catalog
    course_check = table("courses").select("id", filters={"id": f"eq.{course_id}"})
    if not course_check:
        return {"course_id": course_id, "error": "Course not found in catalog"}

    from services.academics import (
        latest_term_offering,
        onboarding_term,
        resolve_offering,
        user_offering_ids_for_course,
        term_for_offering,
        term_id_for_label,
    )

    # No-retake rule: a course already enrolled in ANY term can't be added again.
    # (Broadens the old current-term-only check so cross-semester duplicates are
    # rejected instead of silently creating a second enrollment.)
    existing_offerings = user_offering_ids_for_course(user_id, course_id)
    if existing_offerings:
        existing_term = term_for_offering(
            latest_term_offering(existing_offerings) or existing_offerings[0]
        ) or {}
        return {
            "course_id": course_id,
            "already_existed": True,
            "term": existing_term.get("label", ""),
        }

    # Resolve the requested semester label → term id. A label that names no
    # term is refused: it used to fall through to the current term, so a client
    # asking for a semester that was not seeded yet got a success and an
    # enrollment filed under a different one.
    if term:
        term_id = term_id_for_label(term)
        if not term_id:
            return {"course_id": course_id, "error": "Unknown semester"}
    else:
        # No term named: the one a student signing up today would enroll into
        # (the current term, or the upcoming one once the current has ended),
        # the same answer onboarding uses and GET /api/semesters reports as
        # `enroll_term_id`.
        enroll = onboarding_term()
        term_id = enroll["id"] if enroll else None
    offering_id = resolve_offering(course_id, term_id=term_id, create=True)
    if not offering_id:
        return {"course_id": course_id, "error": "No term available to enroll into"}

    table("enrollments").insert({
        "id": str(uuid.uuid4()),
        "user_id": user_id,
        "offering_id": offering_id,
        "color": color,
        "nickname": nickname,
    })
    try:
        from services.course_context_service import refresh_course_context
        refresh_course_context(offering_id, user_id=user_id)
    except Exception:
        # Best-effort: the course is added either way, but a refresh that
        # keeps failing leaves the tutor on stale context, so say so.
        logger.warning("course context refresh failed (offering=%s)", offering_id, exc_info=True)
    return {"course_id": course_id, "already_existed": False}


def update_course_color(user_id: str, course_id: str, color: str) -> dict:
    """Update the color for a user's enrollment(s) of an abstract course."""
    from services.academics import user_offering_ids_for_course
    offering_ids = user_offering_ids_for_course(user_id, course_id)
    if not offering_ids:
        return {"updated": False}
    table("enrollments").update(
        {"color": color},
        filters={"user_id": f"eq.{user_id}", "offering_id": f"in.({','.join(offering_ids)})"},
    )
    return {"updated": True}


def update_course_nickname(user_id: str, course_id: str, nickname: str) -> dict:
    """Update the nickname for a user's enrollment(s) of an abstract course."""
    from services.academics import user_offering_ids_for_course
    offering_ids = user_offering_ids_for_course(user_id, course_id)
    if not offering_ids:
        return {"updated": False}
    table("enrollments").update(
        {"nickname": nickname},
        filters={"user_id": f"eq.{user_id}", "offering_id": f"in.({','.join(offering_ids)})"},
    )
    return {"updated": True}


def delete_node(user_id: str, node_id: str) -> dict:
    """Delete a single graph node and its edges. Owner-scoped.

    Returns 404 if the node doesn't belong to the user.
    """
    rows = table("graph_nodes").select(
        "id,course_id",
        filters={"id": f"eq.{node_id}", "user_id": f"eq.{user_id}"},
        limit=1,
    ) or []
    if not rows:
        return {"error": "Node not found", "deleted": False}
    course_id = rows[0].get("course_id")

    table("graph_edges").delete(filters={"user_id": f"eq.{user_id}", "source_node_id": f"eq.{node_id}"})
    table("graph_edges").delete(filters={"user_id": f"eq.{user_id}", "target_node_id": f"eq.{node_id}"})
    table("graph_nodes").delete(filters={"id": f"eq.{node_id}", "user_id": f"eq.{user_id}"})

    if course_id:
        # course_id from graph_nodes is the abstract course; refresh each of the
        # user's offerings of that course (analytics is offering-scoped).
        from services.course_context_service import refresh_course_context
        from services.academics import user_offering_ids_for_course
        for offering_id in user_offering_ids_for_course(user_id, course_id):
            try:
                refresh_course_context(offering_id, user_id=user_id)
            except Exception:
                logger.warning("course context refresh failed (offering=%s)", offering_id, exc_info=True)
    return {"deleted": True}


def update_node_color(user_id: str, node_id: str, color: str | None) -> dict:
    """Set or clear the per-node color override. Pass None to reset to course default."""
    rows = table("graph_nodes").select(
        "id",
        filters={"id": f"eq.{node_id}", "user_id": f"eq.{user_id}"},
        limit=1,
    ) or []
    if not rows:
        return {"error": "Node not found", "updated": False}
    table("graph_nodes").update(
        {"color": color},
        filters={"id": f"eq.{node_id}", "user_id": f"eq.{user_id}"},
    )
    return {"updated": True}


def delete_course(user_id: str, course_id: str, term: str | None = None) -> dict:
    """
    Drop ONE term's enrollment in an abstract course (#766).

    ``term`` is a semester label (or term id) — the tab the student removed the
    course from. Omitted, it means the current term. Only enrollments in that
    term's offerings are deleted: an enrollment row cascades to its
    assignments, grades, gradescope links and topic checklists (0021/0027 and
    later), so deleting every term's enrollment — the old behavior — erased a
    student's PAST terms' gradebooks to drop this term's class.

    Graph nodes are never touched: the knowledge graph lives on the abstract
    course and mastery is cumulative across terms, so the nodes stay for any
    remaining enrollment and for a later re-enrollment.

    Returns ``{"deleted": bool}``; ``{"deleted": False, "error": ...}`` when the
    term label doesn't resolve, or when no term was given and the student holds
    this course only in other terms (the caller must name which one to drop).
    Nothing to delete in the targeted term is an idempotent ``deleted: False``.
    """
    from services.academics import (
        current_term,
        term_for_offering,
        term_id_for_label,
        user_offering_ids_for_course,
    )
    if term:
        term_id = term_id_for_label(term)
        if not term_id:
            return {"deleted": False, "error": f"Unknown term: {term}"}
    else:
        cur = current_term()
        term_id = cur["id"] if cur else None
    held = user_offering_ids_for_course(user_id, course_id)
    offering_ids = [
        oid for oid in held
        if term_id and (term_for_offering(oid) or {}).get("id") == term_id
    ]
    if not offering_ids:
        if held and not term:
            return {
                "deleted": False,
                "error": "Not enrolled in this course in the current term; "
                         "pass the term to drop",
            }
        return {"deleted": False}
    from services.course_context_service import refresh_course_context
    for offering_id in offering_ids:
        table("enrollments").delete(
            {"user_id": f"eq.{user_id}", "offering_id": f"eq.{offering_id}"}
        )
        try:
            refresh_course_context(offering_id, user_id=user_id)
        except Exception:
            logger.warning("course context refresh failed (offering=%s)", offering_id, exc_info=True)
    return {"deleted": True}


def _normalize_concept(name: str) -> str:
    """Case-fold + collapse whitespace so dedup is tolerant of LLM casing/spacing drift."""
    return " ".join((name or "").split()).casefold()


@runs_as_service  # mastery is server-decided: a student's token cannot write it (audit L6)
def _apply_mastery_delta(user_id: str, row: dict, delta: float) -> tuple[float, float] | None:
    """Apply ``delta`` to one node's mastery ATOMICALLY; return (before, after).

    Service role (schema audit 2026-12, L6): mastery feeds the class
    aggregates classmates read, so the database refuses a student's token
    both the function and the four columns it writes. Ownership is the
    function's own ``user_id = p_user_id`` predicate, with ``user_id`` the id
    the caller checked against the session.

    The ``apply_mastery_delta`` SQL function (migration
    20261106055333_state_machines_audit.sql) locks the row, clamps the
    new score, recomputes the tier from the thresholds passed here (config.py
    stays their one home) and increments ``times_studied`` in one statement,
    so concurrent quiz submits / tutor turns compose instead of the later
    write erasing the earlier (#766). Returns None when the node is gone.

    A backend that lands before the migration (PostgREST 404s an unknown
    function) degrades to the old blind read-modify-write with a warning,
    rather than failing every mastery update until the migration lands.
    """
    try:
        rows = rpc("apply_mastery_delta", {
            "p_node_id": row["id"],
            "p_user_id": user_id,
            "p_delta": delta,
            "p_mastered_min": MASTERY_MASTERED_MIN,
            "p_learning_min": MASTERY_LEARNING_MIN,
            "p_struggling_min": MASTERY_STRUGGLING_MIN,
        })
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code != 404:
            raise
        logger.warning(
            "apply_mastery_delta is missing (migration 20261106055333_state_machines_audit not "
            "applied?); falling back to a NON-atomic mastery update node=%s",
            row["id"],
        )
        before = float(row.get("mastery_score") or 0.0)
        after = max(0.0, min(1.0, before + delta))
        table("graph_nodes").update(
            {
                "mastery_score": after,
                "mastery_tier": get_mastery_tier(after),
                "times_studied": (row.get("times_studied") or 0) + 1,
                "last_studied_at": datetime.now(timezone.utc).isoformat(),
            },
            filters={"id": f"eq.{row['id']}", "user_id": f"eq.{user_id}"},
        )
        return before, after
    if not rows:
        return None
    return float(rows[0]["before_score"]), float(rows[0]["after_score"])


def add_node(
    user_id: str,
    concept_name: str,
    course_id: str,
    anchor_node_id: str | None = None,
    initial_mastery: float = 0.0,
) -> dict:
    """Create-or-merge one manually named concept (#330).

    A thin wrapper over apply_graph_update so the dedup, edge machinery, and
    offering-analytics refresh stay in one place (routes never write
    graph_nodes/graph_edges directly). The anchor id resolves to its concept
    NAME because apply_graph_update's edge _lookup is name-keyed; a stale or
    out-of-course anchor silently drops the edge, never the node. Returns
    {"node": <canonical row>, "already_existed": bool} so the UI can toast
    merge-vs-create and reconcile its optimistic id.

    Dedup caveat (pre-existing, inherited from apply_graph_update): the
    case/whitespace folding is Python-side, while the 0023 constraint is a
    case-SENSITIVE UNIQUE. Two concurrent adds differing only in case can
    therefore both land, and `already_existed` is computed from a pre-read
    that can go stale under the same race. Sequential use — every path the
    UI offers — dedups correctly. Tracked separately for a citext/functional
    index rather than widened here.
    """
    # #708: the same clean + CONCEPT_NAME_MAX cap the upload path now gets
    # through GraphUpdate, applied here too so the manual route agrees with
    # it. The route's body cap (`models.ShortText`, 200) is what it parses;
    # this is what it STORES, and apply_graph_update below would clean the
    # name anyway — doing it here keeps the pre-read, the dedup key and the
    # read-back below keyed on the name that actually lands in the row.
    name = clean_concept_name(concept_name)
    if not name:
        raise ValueError("concept_name must be non-empty")
    if not course_id:
        raise ValueError("course_id is required")
    norm = _normalize_concept(name)
    scope = {"user_id": f"eq.{user_id}", "course_id": f"eq.{course_id}"}

    pre = table("graph_nodes").select("id,concept_name", filters=scope) or []
    already_existed = any(
        _normalize_concept(r.get("concept_name") or "") == norm for r in pre
    )

    update: dict = {
        "new_nodes": [
            {"concept_name": name, "course_id": course_id, "initial_mastery": initial_mastery},
        ],
    }
    if anchor_node_id:
        # Scoped to the target course as well as the user: apply_graph_update
        # resolves edge endpoints by NAME *within* the course, so an anchor
        # from another course could silently wire to a same-named node here
        # instead of being dropped as stale (PR #485 review).
        anchor_rows = table("graph_nodes").select(
            "id,concept_name",
            filters={
                "id": f"eq.{anchor_node_id}",
                "user_id": f"eq.{user_id}",
                "course_id": f"eq.{course_id}",
            },
        ) or []
        anchor_name = (anchor_rows[0].get("concept_name") if anchor_rows else "") or ""
        if anchor_name and _normalize_concept(anchor_name) != norm:
            update["new_edges"] = [
                {"source": anchor_name, "target": name, "relationship_type": "related", "strength": 0.5},
            ]

    apply_graph_update(user_id, update, course_id=course_id)

    rows = table("graph_nodes").select(
        "id,concept_name,course_id,mastery_score,mastery_tier", filters=scope,
    ) or []
    node = next(
        (r for r in rows if _normalize_concept(r.get("concept_name") or "") == norm),
        None,
    )
    if node is None:
        raise RuntimeError(f"add_node: {name!r} missing after apply_graph_update")
    return {"node": node, "already_existed": already_existed}


@runs_as_service  # the mastery journal is server-written (audit L6); node_id is the caller's own node
def _insert_mastery_event(event_row: dict) -> None:
    """Append one node_mastery_events row without ever taking the caller down.

    Service role, like the mastery move it records (audit L6): a student's
    token cannot insert journal rows. ``node_id`` was resolved from the
    caller's own nodes (``_existing_nodes_by_name`` filters on ``user_id``).

    The scalar mastery on graph_nodes is already written by the time this
    runs; this table is the JOURNAL, and nothing replays it. Losing a journal
    row is a small, observable loss. Letting the insert raise is not: quiz
    submit calls apply_graph_update AFTER its atomic completed_at claim and
    BEFORE it writes score/answers_json, and does not wrap the call — so an
    exception here permanently loses the student's graded attempt, and the
    retry 409s because the claim already landed.

    The one-shot retry without `event_type` targets the specific ordering
    hazard E7 introduces: a deploy that takes this code before migration
    20260814051517 is applied gets a PostgREST 400 for the unknown column.
    Retrying without it degrades to the pre-E7 row rather than costing a
    quiz. Both failures are logged loudly — a silently-dropped write is the
    bug class this whole batch exists to end, so this must never be quiet.
    """
    try:
        table("node_mastery_events").insert(event_row)
        return
    except Exception:
        if "event_type" not in event_row:
            logger.exception(
                "graph: mastery-event insert failed node=%s; the scalar "
                "mastery is written but the journal row is lost",
                event_row.get("node_id"),
            )
            return
        logger.warning(
            "graph: mastery-event insert failed with event_type=%r node=%s; "
            "retrying without it (is migration "
            "20260814051517_node_mastery_events_event_type.sql applied?)",
            event_row.get("event_type"), event_row.get("node_id"),
        )
    fallback = {k: v for k, v in event_row.items() if k != "event_type"}
    try:
        table("node_mastery_events").insert(fallback)
    except Exception:
        logger.exception(
            "graph: mastery-event insert failed node=%s even without "
            "event_type; the scalar mastery is written but the journal row "
            "is lost", event_row.get("node_id"),
        )


def _existing_nodes_by_name(user_id: str, course_id: str | None) -> dict[str, dict]:
    """Normalized name → the user's existing node row (scoped to the course when given).

    The UNIQUE (user_id, course_id, concept_name) constraint from 0023 prevents
    duplicates; this map resolves updated_nodes / new_edges against
    pre-existing rows.
    """
    fetch_filters = {"user_id": f"eq.{user_id}"}
    if course_id:
        fetch_filters["course_id"] = f"eq.{course_id}"
    existing_rows = table("graph_nodes").select(
        "id,concept_name,mastery_score,times_studied,course_id",
        filters=fetch_filters,
    ) or []
    by_name: dict[str, dict] = {}
    for row in existing_rows:
        norm = _normalize_concept(row.get("concept_name") or "")
        if norm:
            by_name[norm] = row
    return by_name


@runs_as_service  # mastery is server-decided (audit L6); pinned to the caller's own, just-created row
def _set_initial_mastery(user_id: str, node_id: str, score: float) -> None:
    """Give a node that was JUST created a non-zero starting mastery.

    A student's token cannot write the mastery columns, so the create in
    ``_upsert_new_nodes`` leaves them at their defaults (0.0 / 'unexplored')
    and this sets the rest as the service role. Every caller passes 0.0
    today; the path exists for a ``GraphUpdate`` that carries a real value.

    Conditional on the row still being untouched (score 0, never studied):
    if the create merged into a concept that already existed, the mastery
    the student earned there is not replaced by a starting value.
    """
    table("graph_nodes").update(
        {"mastery_score": score, "mastery_tier": get_mastery_tier(score)},
        filters={
            "id": f"eq.{node_id}", "user_id": f"eq.{user_id}",
            "mastery_score": "eq.0", "times_studied": "eq.0",
        },
    )


def _upsert_new_nodes(
    user_id: str,
    new_nodes: list[NewNode],
    course_id: str | None,
    by_name: dict[str, dict],
    touched_courses: set,
) -> dict[str, dict]:
    """Create the batch's new concepts; return them keyed by normalized name.

    A concept that already exists (or appeared earlier in the batch) is skipped,
    as is a blank name.
    """
    inserted_in_batch: dict[str, dict] = {}
    for new_node in new_nodes:
        name = new_node.concept_name
        if not name:
            continue
        norm = _normalize_concept(name)
        if norm in by_name or norm in inserted_in_batch:
            continue

        node_course_id = course_id or new_node.course_id
        init_m = new_node.initial_mastery

        new_id = str(uuid.uuid4())
        # UNIQUE-backed upsert (0023) replaces the old select-then-insert. On a
        # pre-existing (user_id, course_id, concept_name) the row is merged rather
        # than duplicated. Read the canonical id back from the representation so
        # later edge/update writes target the surviving row.
        #
        # No mastery columns (audit L6). The student's token cannot write
        # them, and their defaults (0.0 / 'unexplored' / 0 / NULL) are a new
        # concept's starting state. It also means a merge into an existing
        # row no longer resets the mastery that row had earned.
        returned = table("graph_nodes").upsert(
            {
                "id": new_id,
                "user_id": user_id,
                "concept_name": name,
                "course_id": node_course_id,
            },
            on_conflict="user_id,course_id,concept_name",
        )
        canonical_id = new_id
        if returned and isinstance(returned, list) and isinstance(returned[0], dict):
            canonical_id = returned[0].get("id", new_id)
        if init_m > 0 and canonical_id == new_id:
            # Only on the row this call created; _set_initial_mastery also
            # refuses a row that has any mastery of its own.
            _set_initial_mastery(user_id, new_id, init_m)
        # Track in-batch inserts so subsequent updated_nodes / new_edges in the
        # same call resolve against just-created nodes.
        inserted_in_batch[norm] = {
            "id": canonical_id,
            "concept_name": name,
            "mastery_score": init_m,
            "times_studied": 0,
            "course_id": node_course_id,
        }
        if node_course_id:
            touched_courses.add(node_course_id)
    return inserted_in_batch


def _mastery_event_row(row: dict, upd: UpdatedNode) -> dict:
    """The node_mastery_events row for one applied mastery move."""
    # Append-only mastery event (fixes the non-atomic read-modify-write, #247).
    event_row = {
        "id": str(uuid.uuid4()),
        "node_id": row["id"],
        "delta": upd.mastery_delta,
        "reason": upd.reason,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    # E7: the caller's categorical read of WHY mastery moved. It was
    # computed and then dropped here for months, so the event log
    # recorded how much mastery moved but never what kind of evidence
    # moved it.
    #
    # TWO producers supply one, and both namespace their values by
    # producer because the column has no CHECK and their vocabularies
    # are otherwise disjoint-but-confusable:
    #   * routes/quiz.py::submit_quiz — quiz_correct / quiz_partial /
    #     quiz_confusion, from the score ratio;
    #   * agents/tools/graph.py::update_mastery_tool (the chat tutor) —
    #     tutor_interaction / tutor_correction / tutor_quiz, and only
    #     when the model actually classified the turn (the tool's field
    #     is nullable and the key is omitted when it is None).
    # Callers that classify nothing at all (the document pipeline, notes
    # extraction, manual adds via add_node) supply no key, and NULL is
    # the honest value for "this writer doesn't classify".
    #
    # Omitted rather than written as an explicit null when absent because
    # naming a column PostgREST's schema cache doesn't have is a hard
    # 400 — so omitting keeps the non-classifying paths working on an
    # environment that took this code before the migration.
    #
    # It does NOT make the two classifying paths safe there, and the
    # blast radius is not cosmetic:
    #   * the TUTOR is the highest-volume writer here (a mastery update
    #     can land on every conversational turn), and it takes the
    #     `_insert_mastery_event` retry — one wasted 400 plus a warning
    #     per classified turn until the migration lands;
    #   * submit_quiz always supplies one, and a code-before-migration
    #     deploy 400s that insert. The retry is what keeps it from
    #     propagating out of apply_graph_update (submit does not wrap the
    #     call), which would land a 500 AFTER the atomic completed_at
    #     claim but BEFORE score/answers are written — losing the graded
    #     attempt, not just its mastery event.
    # The migration
    # (20260814051517_node_mastery_events_event_type.sql) must be
    # applied strictly before this code ships to any environment.
    # (GraphUpdate has already stripped it; blank/non-string is None.)
    if upd.event_type is not None:
        event_row["event_type"] = upd.event_type
    return event_row


def _apply_mastery_updates(
    user_id: str,
    updated_nodes: list[UpdatedNode],
    lookup,
    touched_courses: set,
) -> list:
    """Move mastery on each named concept, journal it, and return the changes."""
    mastery_changes: list = []
    for upd in updated_nodes:
        if not upd.concept_name:
            continue
        row = lookup(upd.concept_name)
        if not row:
            continue

        applied = _apply_mastery_delta(user_id, row, upd.mastery_delta)
        if applied is None:
            continue  # node deleted under us: nothing to log against
        before, after = applied
        # A second update of the same concept in this batch must see this one.
        row["mastery_score"] = after
        row["times_studied"] = (row.get("times_studied") or 0) + 1

        _insert_mastery_event(_mastery_event_row(row, upd))
        mastery_changes.append({"concept": row["concept_name"], "before": before, "after": after})

        cid = row.get("course_id")
        if cid:
            touched_courses.add(cid)
    return mastery_changes


def _upsert_new_edges(user_id: str, new_edges: list[NewEdge], lookup) -> None:
    """Wire each edge whose two endpoints resolve to distinct known concepts."""
    for new_edge in new_edges:
        if not new_edge.source or not new_edge.target:
            continue
        src = lookup(new_edge.source)
        tgt = lookup(new_edge.target)
        if not src or not tgt:
            continue
        if src["id"] == tgt["id"]:
            continue

        # UNIQUE-backed upsert (0023) on (user_id, source, target, relationship_type)
        # replaces the old select-then-insert; the DB dedups, so re-emitted edges
        # are idempotent.
        table("graph_edges").upsert(
            {
                "id": str(uuid.uuid4()),
                "user_id": user_id,
                "source_node_id": src["id"],
                "target_node_id": tgt["id"],
                "strength": new_edge.strength,
                "relationship_type": new_edge.relationship_type,
            },
            on_conflict="user_id,source_node_id,target_node_id,relationship_type",
        )


def _refresh_touched_course_contexts(user_id: str, touched_courses: set) -> None:
    """Refresh the offering-scoped course context of every course the batch touched.

    touched_courses holds abstract course ids (the graph key). Analytics is
    offering-scoped, so refresh each of this user's offerings of those courses.
    Best-effort — the graph is already written — but a failure is logged, not
    swallowed.
    """
    # Function-level on purpose: course_context_service runs the course-summary
    # agent, so a top-level import drags the agents stack into every
    # graph_service importer and closes a loop (agents.tools.graph ->
    # graph_service -> course_context_service -> agents.course_summary). It
    # sits OUTSIDE the try below: an ImportError is a bug and propagates; only
    # the refresh's runtime failure is logged and passed over.
    from services import course_context_service

    for cid in touched_courses:
        for offering_id in academics.user_offering_ids_for_course(user_id, cid):
            try:
                course_context_service.refresh_course_context(offering_id, user_id=user_id)
            except Exception:
                logger.warning(
                    "graph: course-context refresh failed after graph update "
                    "user=%s offering=%s", user_id, offering_id, exc_info=True,
                )


def _dispatch_graph_achievements(user_id: str) -> None:
    """Fire the three graph-driven achievement stats.

    The knowledge graph is the ONLY thing that advances these three stats, so
    this is the only place they can be dispatched from. Without it `rooted`,
    `branching`, `canopy` (concepts_mastered), `web` (graph_nodes_count) and
    `polymath` (courses_with_mastery) are live badges nothing can ever award.
    Dispatched at the end rather than beside the touch_streak_safe call on
    purpose: graph_nodes_count grows when nodes are created, which happens on
    updates that change no mastery at all. Post-commit side effect — the graph
    is already written, so a failure here must not propagate into the caller's
    turn.
    """
    try:
        achievement_service.check_achievements(user_id, "graph_nodes_count", {})
        achievement_service.check_achievements(user_id, "concepts_mastered", {})
        achievement_service.check_achievements(user_id, "courses_with_mastery", {})
    except Exception:
        logger.exception("achievement dispatch failed after graph update user=%s", user_id)


def apply_graph_update(
    user_id: str,
    graph_update: GraphUpdate | dict,
    course_id: str | None = None,
    *,
    defer: Callable[[Callable[[], None]], object] | None = None,
) -> list:
    """
    Apply a graph update to the DB. Returns mastery_changes list.
    If course_id is provided, all new/updated nodes will be associated with that course.

    `defer`: where to run the class-aggregate refresh this update triggers
    (`refresh_course_context` for each touched offering). That refresh can make
    an LLM call (the offering summary, regenerated whenever the stats change),
    and nothing the caller returns depends on it — so a route that can run work
    after its response passes `background_tasks.add_task` here. Omitted, the
    refresh runs inline, as it always has.

    ``graph_update`` is a :class:`services.graph_update_model.GraphUpdate` or the
    legacy dict of that shape (``new_nodes`` / ``updated_nodes`` / ``new_edges``);
    a dict is validated into the model first, as leniently as this function
    always read it (see that module).

    Concept dedup is case- and whitespace-insensitive: "Linear Regression",
    "linear regression", and " Linear  Regression " all resolve to the same node.
    """
    update = GraphUpdate.coerce(graph_update)
    touched_courses: set = set()

    by_name = _existing_nodes_by_name(user_id, course_id)
    inserted_in_batch = _upsert_new_nodes(
        user_id, update.new_nodes, course_id, by_name, touched_courses,
    )

    def _lookup(name: str) -> dict | None:
        norm = _normalize_concept(name)
        return by_name.get(norm) or inserted_in_batch.get(norm)

    mastery_changes = _apply_mastery_updates(
        user_id, update.updated_nodes, _lookup, touched_courses,
    )
    if mastery_changes:
        # services/streak_service.py::touch_streak is the sole writer of
        # streak_count/longest_streak (UTC calendar days); mastery activity
        # legitimately counts as a study day, so this stays a call site, but
        # the maths lives in exactly one place — not duplicated here.
        touch_streak_safe(user_id)

    _upsert_new_edges(user_id, update.new_edges, _lookup)
    if touched_courses:
        refresh = partial(_refresh_touched_course_contexts, user_id, frozenset(touched_courses))
        if defer is not None:
            defer(refresh)
        else:
            refresh()
    _dispatch_graph_achievements(user_id)
    return mastery_changes


def _recommendation_filters(user_id: str, semester: str | None) -> dict | None:
    """The graph_nodes filters for the user's recommendations, or None when the
    semester scope leaves nothing to recommend. Sync: a semester resolves
    through services/academics.py (the async reader hops it off the loop)."""
    filters = {
        "user_id": f"eq.{user_id}",
        "mastery_tier": "in.(struggling,learning,unexplored)",
    }
    if semester:
        allowed = _semester_course_ids(user_id, semester)
        # Unresolved label / no enrollment in that term → no recommendations.
        if not allowed:
            return None
        filters["course_id"] = f"in.({','.join(allowed)})"
    return filters


_RECOMMENDATION_READ = {
    "order": "mastery_score.asc",
    "limit": 5,
}
_RECOMMENDATION_COLUMNS = "concept_name,mastery_score,mastery_tier,course_id"


def get_recommendations(user_id: str, semester: str | None = None) -> list:
    filters = _recommendation_filters(user_id, semester)
    if filters is None:
        return []
    rows = table("graph_nodes").select(
        _RECOMMENDATION_COLUMNS, filters=filters, **_RECOMMENDATION_READ,
    )
    return _recommendations_from(rows)


async def aget_recommendations(user_id: str, semester: str | None = None) -> list:
    """Async twin of :func:`get_recommendations` (#117)."""
    filters = (
        await run_in_threadpool(_recommendation_filters, user_id, semester)
        if semester else _recommendation_filters(user_id, None)
    )
    if filters is None:
        return []
    rows = await table("graph_nodes").aselect(
        _RECOMMENDATION_COLUMNS, filters=filters, **_RECOMMENDATION_READ,
    )
    return _recommendations_from(rows)


def _recommendations_from(rows: list) -> list:
    recs = []
    for r in rows:
        tier = r["mastery_tier"]
        if tier == "unexplored":
            reason = "You haven't studied this yet — a great place to start."
        elif tier == "struggling":
            reason = f"You're struggling here ({int(r['mastery_score']*100)}%) — focus here to improve."
        else:
            reason = f"You're making progress ({int(r['mastery_score']*100)}%) — keep going!"
        recs.append({"concept_name": r["concept_name"], "reason": reason})
    return recs
