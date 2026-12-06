"""
services/course_context_service.py

Builds and caches shared class-level context from real DB data.
Aggregates graph_nodes mastery data and quiz_context across the students in an
offering (a course taught in a term) who share class context (#72 — the
persisted user_settings.share_class_context opt-out is enforced here, at the
write chokepoint). The graph is keyed on the abstract course; analytics are
keyed on the offering.

Stores data in:
- offering_concept_stats: per-concept aggregated metrics (per offering)
- offering_summary: class-wide summary with Gemini-generated text (per offering)
"""

import copy
import json
import hashlib
import logging
import random
import threading
import time
from collections import OrderedDict
from datetime import datetime, timezone

from db.connection import page_all, pg_quote_value, table
from db.scope import runs_as_service
from agents._run import run_agent_sync
from agents.course_summary import course_summary_agent
from agents.usage import record_agent_usage
from services import jobs
from services.encryption import bind, decrypt_json_column
from services.events_service import log_event
from services.feature_flags import flag_on

logger = logging.getLogger(__name__)

#: The job that runs update_course_context on the queue (#116).
COURSE_CONTEXT_JOB = "course_context.refresh"

#: M8: an aggregated mistake (or weak area) reaches classmates' quiz prompts
#: only when at least this many DISTINCT students' quiz notes contain it. With
#: n=1 allowed, one student's written quiz answers could write the "common
#: class mistakes" every classmate's quiz agent reads. Stamped on each stats
#: row as `min_mistake_contributors` (migration
#: 20261116162354_offering_stats_min_contributors.sql); the reader
#: (agents/tools/graph_read.py) serves only rows stamped at or above it, so
#: rows aggregated before this rule are never served.
MIN_MISTAKE_CONTRIBUTORS = 3


def _mistake_key(text: str) -> str:
    """How two students' notes are judged to name the same mistake: case,
    whitespace and trailing punctuation folded."""
    return " ".join((text or "").split()).casefold().rstrip(" .;:!?")


def _generate_data_hash(stats_rows: list) -> str:
    """Generate a hash of the stats data to detect changes."""
    data_str = json.dumps(stats_rows, sort_keys=True, default=str)
    return hashlib.sha256(data_str.encode()).hexdigest()


def _filter_shared_context_users(user_ids: list) -> list:
    """#72: keep only users who share class context.

    The Class Intel toggle used to gate only the READ path (a per-request
    flag); the persisted ``user_settings.share_class_context`` column (0037)
    makes the opt-out durable, and this filter enforces it here — the single
    write chokepoint every class-aggregate refresh funnels through. A user
    with no settings row (or a row predating 0037) is opted IN, matching the
    column default: only an explicit ``false`` excludes them.
    """
    if not user_ids:
        return []
    id_filter = ",".join(user_ids)
    settings_rows = table("user_settings").select(
        "user_id,share_class_context",
        filters={"user_id": f"in.({id_filter})"},
    )
    opted_out = {
        r["user_id"]
        for r in (settings_rows or [])
        if r.get("share_class_context") is False
    }
    if not opted_out:
        return user_ids
    return [uid for uid in user_ids if uid not in opted_out]


def _generate_summary_with_gemini(
    course_code: str,
    course_name: str,
    avg_class_mastery: float,
    top_struggling: list,
    top_mastered: list,
    student_count: int,
) -> str:
    """Generate a natural-language class summary via the course_summary agent.

    The agent owns the analyst persona; the aggregated metrics go in the user
    message. On any agent failure we degrade to a deterministic template string
    (no second LLM call), so a summary is always produced."""
    # M10 audit: concept names are students' graph text, so the two lists go
    # in the untrusted envelope; the course code/name are neutralized scalars.
    from services.prompt_safety import neutralize_delimiters, wrap_untrusted

    def _concepts(names: list, source: str) -> str:
        return wrap_untrusted("\n".join(f"- {c}" for c in names), source=source) or "None identified"

    user_message = (
        f"Course: {neutralize_delimiters(course_code or '')} - "
        f"{neutralize_delimiters(course_name or '')}\n"
        f"Students enrolled: {student_count}\n"
        f"Average class mastery: {avg_class_mastery:.1%}\n\n"
        "Top struggling concepts (needs attention):\n"
        f"{_concepts(top_struggling or [], 'struggling concept names from students graphs')}\n\n"
        "Top mastered concepts (students doing well):\n"
        f"{_concepts(top_mastered or [], 'mastered concept names from students graphs')}"
    )

    try:
        result = record_agent_usage(
            run_agent_sync(course_summary_agent.run(user_message)),
            feature="course_summary", task="course_summary",
        )
        return result.output.summary
    except Exception:
        # Fallback summary if the agent fails
        return (
            f"Class average mastery: {avg_class_mastery:.1%}. "
            f"Students are struggling with: {', '.join(top_struggling[:3]) if top_struggling else 'No major areas identified'}. "
            f"Students have mastered: {', '.join(top_mastered[:3]) if top_mastered else 'No areas identified yet'}."
        )


#: Upper bound on how stale a cached course context can be (#771). The clear
#: hook below only reaches THIS process: another worker's
#: `update_course_context` used to leave this one serving its old copy for
#: as long as the process lived. Each entry expires on its own clock, at a
#: jittered 90-100% of this TTL from when it was read, so every worker
#: converges within one TTL without all offerings refetching at the same
#: instant; a same-process update still clears at once.
COURSE_CONTEXT_TTL_S = 60.0
_TTL_JITTER = 0.1
#: Entries kept per process; expired entries go first, then least recently used.
COURSE_CONTEXT_CACHE_MAX = 512

# offering_id -> (expires_at monotonic, context). LRU order, newest last.
_cache: "OrderedDict[str, tuple[float, dict]]" = OrderedDict()
_cache_lock = threading.Lock()
#: Bumped by every clear: a read that began before a clear must not store its
#: (pre-update) result after it.
_cache_generation = 0


@runs_as_service  # #115: a class aggregate shared through a per-process cache: the fill must not depend on which student asked first
def _read_course_context(offering_id: str) -> dict:
    """Uncached read. Raises on a store error (the caller answers {} and
    caches nothing, so a transient failure never pins an empty context)."""
    summary_rows = table("offering_summary").select(
        "*",
        filters={"offering_id": f"eq.{offering_id}"},
    )
    if not summary_rows:
        return {}

    summary = summary_rows[0]

    # Get concept stats for this offering
    stats_rows = table("offering_concept_stats").select(
        "*",
        filters={"offering_id": f"eq.{offering_id}"},
    )

    return {
        "course_summary": {
            "offering_id": summary["offering_id"],
            "student_count": summary["student_count"],
            "avg_class_mastery": summary["avg_class_mastery"],
            "top_struggling_concepts": summary.get("top_struggling_concepts", []),
            "top_mastered_concepts": summary.get("top_mastered_concepts", []),
            "summary_text": summary.get("summary_text", ""),
            "updated_at": summary["updated_at"],
        },
        "concept_stats": stats_rows or [],
    }


def get_course_context(offering_id: str) -> dict:
    """
    Return the cached class context for an offering: summary + concept stats.
    Offering-scoped (one class instance in one term). Returns {} if not found.

    Cached per-process (#98), invalidated by ``update_course_context`` (which
    runs after graph updates) in this process and by COURSE_CONTEXT_TTL_S in
    every other (#771). Returns a deep copy so callers can't mutate the shared
    cached value. A failed read returns {} and is not cached.
    """
    if not offering_id:
        return {}
    now = time.monotonic()
    with _cache_lock:
        hit = _cache.get(offering_id)
        if hit is not None and hit[0] > now:
            _cache.move_to_end(offering_id)
            return copy.deepcopy(hit[1])
        generation = _cache_generation
    try:
        value = _read_course_context(offering_id)
    except Exception:
        return {}
    ttl = COURSE_CONTEXT_TTL_S * (1.0 - random.uniform(0.0, _TTL_JITTER))
    with _cache_lock:
        if generation == _cache_generation:
            _cache[offering_id] = (time.monotonic() + ttl, value)
            _cache.move_to_end(offering_id)
            _evict_locked()
    return copy.deepcopy(value)


def _evict_locked() -> None:
    """Hold the size bound: drop expired entries, then the least recently
    used. Caller holds _cache_lock."""
    if len(_cache) <= COURSE_CONTEXT_CACHE_MAX:
        return
    now = time.monotonic()
    for key in [k for k, (exp, _) in _cache.items() if exp <= now]:
        del _cache[key]
    while len(_cache) > COURSE_CONTEXT_CACHE_MAX:
        _cache.popitem(last=False)


def clear_course_context_cache() -> None:
    """Drop the per-process course-context cache. Called whenever the underlying
    aggregates change (``update_course_context``) and from test setup."""
    global _cache_generation
    with _cache_lock:
        _cache.clear()
        _cache_generation += 1

def _purge_offering_aggregates(offering_id: str, reason: str) -> None:
    """Unpublish an offering's aggregates: delete both rows, drop the cache.

    Every exit that cannot stand behind a published rollup goes through here.
    #595/F1: two of them used to ``return`` bare, which left the PREVIOUS
    refresh's `offering_concept_stats`/`offering_summary` rows standing — data
    that nothing in the current state of the class backs any more — and the
    reader kept serving them indefinitely.
    """
    table("offering_concept_stats").delete({"offering_id": f"eq.{offering_id}"})
    table("offering_summary").delete({"offering_id": f"eq.{offering_id}"})
    clear_course_context_cache()  # #98: aggregates changed -> drop cached read
    logger.info(
        "course context: unpublished offering %s aggregates (%s)", offering_id, reason,
    )


#: Concept names per `in.(…)` delete, as elsewhere in the repo (chunked so one
#: course with very many concepts cannot build an unbounded URL).
_NAME_BATCH = 80


def _prune_dropped_concepts(offering_id: str, live_names: set) -> int:
    """Delete this offering's stats rows for concepts the refresh no longer
    aggregates; return how many went.

    #595/F1 — and the privacy half of #72. The per-concept upsert only ever
    touches concepts present in THIS refresh, so a concept that dropped out
    kept its row forever: the last node holding it was deleted, or — the case
    that matters — its only holders opted out of sharing class context, and
    their mastery numbers (and whatever misconception text had been published
    for that concept) stayed in the class aggregate after their consent was
    withdrawn. Rebuilding from scratch is only a purge for rows the rebuild
    still writes; this is what makes the rest of them go.

    Contrast `services/chunk_visibility.py`: `course_chunks` needs the
    `course_chunk_contributors` ledger because a deduped shared row SURVIVES
    the next index and `uploader_id` names only its last writer, so "whose
    row is this" is otherwise unanswerable. This rollup needs no ledger — it
    is recomputed from the live `graph_nodes`/`quiz_context` rows of exactly
    the students who still consent, so every published number is answerable
    from the current state of the class. The gap was never the contributors;
    it was the rows nothing recomputed.

    Paged (not one `not.in.(<live names>)` delete): a silently truncated read
    would leave an orphan standing, which is the bug, and concept names are
    students' graph text — unbounded in length and not ours to characterise,
    so each one is quoted for the `in.(…)` list.
    """
    stored = {
        r["concept_name"]
        for r in page_all(
            table("offering_concept_stats"),
            "concept_name",
            filters={"offering_id": f"eq.{offering_id}"},
            # Total order, as page_all requires: UNIQUE (offering_id,
            # concept_name) and offering_id is pinned by the filter above.
            order="concept_name",
        )
        if r.get("concept_name")
    }
    stale = sorted(stored - set(live_names))
    for i in range(0, len(stale), _NAME_BATCH):
        chunk = stale[i : i + _NAME_BATCH]
        table("offering_concept_stats").delete({
            "offering_id": f"eq.{offering_id}",
            "concept_name": f"in.({','.join(pg_quote_value(n) for n in chunk)})",
        })
    if stale:
        logger.info(
            "course context: offering %s dropped %s concept row(s) no longer "
            "aggregated (nodes gone, or their holders opted out)",
            offering_id, len(stale),
        )
    return len(stale)


#: Graph node ids per `quiz_context` read. `quiz_context` is UNIQUE (user_id,
#: concept_node_id) and a node has one owner, so a chunk this size comes back
#: well under PostgREST's 1000-row cap.
_NODE_BATCH = 80


def _fetch_quiz_context_rows(offering_id: str, node_ids: list) -> tuple[list, bool]:
    """Every `quiz_context` row for these nodes, and whether the read was COMPLETE.

    #595/F2: the old form answered a bare ``[]`` on any error, which is
    indistinguishable from "these concepts genuinely have no quiz notes yet" —
    and the caller then published that emptiness over the previous refresh's
    real arrays. The second element is the missing half of the signal: False
    means rows are missing, which is a reason to leave the stored arrays
    alone rather than overwrite them with what this pass could see.
    """
    if not node_ids:
        return [], True
    out: list = []
    complete = True
    for i in range(0, len(node_ids), _NODE_BATCH):
        chunk = node_ids[i : i + _NODE_BATCH]
        node_filter = ",".join(pg_quote_value(nid) for nid in chunk)
        try:
            rows = table("quiz_context").select(
                # user_id: half of the context_json binding (AAD).
                "user_id,concept_node_id,context_json",
                filters={"concept_node_id": f"in.({node_filter})"},
            )
        except Exception:
            # WARNING, not silence: a transient PostgREST error here used to
            # read exactly like "no quiz context exists".
            logger.warning(
                "course context: quiz_context read failed for offering %s "
                "(%s node ids); misconception arrays will be left as stored",
                offering_id, len(chunk), exc_info=True,
            )
            complete = False
            continue
        out.extend(rows or [])
    return out, complete


def _parse_quiz_context_to_arrays(
    ctx_rows: list, node_owner: dict,
) -> tuple[list, list, bool, int]:
    """(misconceptions, weak areas, every row read, legacy-shaped values skipped).

    `node_owner` maps a graph node id to the student who owns it.
    """
    # #572 (canonical telling — other mentions of this drop point back
    # here): `quiz_context.context_json` never carries an
    # `effective_explanations` key — `agents/quiz_context.py::QuizContext`
    # writes exactly `weak_areas`/`common_mistakes`/`questions_seen_summary`/
    # `recommended_difficulty`/`notes` (every stored row also carries a
    # server-stamped `schema_version`, added by
    # `services/quiz_context_service.py::save_quiz_context`, not by the
    # model). A prior version of this function read `effective_explanations`
    # here too, which meant `offering_concept_stats.effective_explanations`
    # always persisted an empty array — indistinguishable from "this class
    # produced no effective explanations". Only the dead read is gone; the
    # column itself stays. Its DB default (`'{}'`) covers a fresh INSERT,
    # but the upsert below runs `on_conflict="offering_id,concept_name"` —
    # a merge-duplicates UPDATE on an existing row — and never mentions
    # this column in its payload, so an existing row's value (including
    # anything written out-of-band) is left untouched, not reset.
    # M8: each entry is counted once per DISTINCT student (a student's
    # notes on one concept can vouch for a mistake only once), and only
    # entries at least MIN_MISTAKE_CONTRIBUTORS students share are kept.
    # A row whose owner cannot be told is not counted at all.
    mistakes: dict = {}  # key -> {"text": first spelling, "students": set}
    weak: dict = {}
    complete = True
    legacy = 0

    def _count(bucket: dict, value, student) -> None:
        text = value.strip() if isinstance(value, str) else ""
        key = _mistake_key(text)
        if not key:
            return
        entry = bucket.setdefault(key, {"text": text, "students": set()})
        entry["students"].add(student)

    def _entries(cj: dict, key: str) -> list:
        """The list under `key`; [] for a legacy value that is not a list.

        #595/F4: `agents/tools/quiz_history.py::_coerce_summary` guards this
        same `context_json` shape, because legacy free-form rows can hold a
        string (or a dict) under a list-shaped key. Iterating one element-wise
        sprayed single-character "misconceptions" into the class aggregate (a
        dict yields its keys instead). Skipping the value is the tolerant
        read; the count returned alongside is what keeps it from being
        silently wrong — a row skipped here is a row that did not vote, which
        can hold an entry below the MIN_MISTAKE_CONTRIBUTORS floor.
        """
        nonlocal legacy
        raw = cj.get(key)
        if raw is None:
            return []
        if not isinstance(raw, list):
            legacy += 1
            return []
        return raw

    for ctx in ctx_rows:
        student = node_owner.get(ctx.get("concept_node_id"))
        if not student:
            continue
        cj = ctx.get("context_json") or {}
        # Outside the try: a row without its key is a select bug, not a
        # corrupt value to skip quietly.
        where = bind("quiz_context", "context_json", ctx)
        try:
            cj = decrypt_json_column(cj, bind=where) or {}
        except Exception:
            # #595/F2: a value that would not open is not "this student wrote
            # nothing" — it is a row we could not read, so the caller keeps
            # the stored arrays instead of publishing an aggregate missing it.
            logger.warning(
                "course context: quiz_context.context_json would not decrypt; "
                "misconception arrays will be left as stored", exc_info=True,
            )
            complete = False
            continue
        if not isinstance(cj, dict):
            # A whole legacy row stored as a bare string or list: no keys to read.
            legacy += 1
            continue

        for m in _entries(cj, "common_mistakes"):
            _count(mistakes, m, student)
        for w in _entries(cj, "weak_areas"):
            _count(weak, w, student)

    def _shared(bucket: dict) -> list:
        kept = [e for e in bucket.values() if len(e["students"]) >= MIN_MISTAKE_CONTRIBUTORS]
        kept.sort(key=lambda e: -len(e["students"]))  # most widely shared first
        return [e["text"] for e in kept]

    return _shared(mistakes)[:20], _shared(weak)[:20], complete, legacy


def _concept_stats_row(
    offering_id: str, name: str, metrics: dict, now_iso: str, arrays: tuple | None,
) -> dict:
    """One `offering_concept_stats` row.

    `arrays` is this refresh's (misconceptions, prerequisite gaps) when it
    could read every `quiz_context` row behind that concept, and None when it
    could not. #595/F2: in the None case the three array columns are OMITTED
    rather than emptied. The upsert is a merge-duplicates UPDATE, so a column
    the payload never names keeps its stored value — the previous refresh's
    real arrays stand instead of being overwritten with `[]` by a pass that
    could not read the rows behind them. A fresh INSERT gets the column
    defaults (`'{}'`, and a NULL floor, which the reader never serves).

    Deliberate cost: a refresh that cannot read quiz context also cannot carry
    out the array half of an opt-out purge. The mastery numbers below are
    still rewritten from consenting students only, the arrays are anonymised
    text that already needed MIN_MISTAKE_CONTRIBUTORS distinct students to
    appear at all, and the next successful refresh completes the purge —
    whereas publishing `[]` on every transient blip would destroy good class
    data for every class.
    """
    row = {
        "offering_id": offering_id,
        "concept_name": name,
        "student_count": metrics["student_count"],
        "avg_mastery_score": metrics["avg_mastery_score"],
        "pct_mastered": metrics["pct_mastered"],
        "pct_struggling": metrics["pct_struggling"],
        "pct_unexplored": metrics["pct_unexplored"],
        "updated_at": now_iso,
    }
    if arrays is None:
        return row
    misconceptions, gaps = arrays
    return {
        **row,
        "common_misconceptions": misconceptions,
        "prerequisite_gaps": gaps,
        # M8: the distinct-student floor these arrays were built under.
        "min_mistake_contributors": MIN_MISTAKE_CONTRIBUTORS,
    }


def _write_concept_stats(
    offering_id: str, concept_metrics: dict, node_concept: dict, node_owner: dict,
) -> None:
    """Publish this refresh's per-concept rows and retire the ones that dropped out.

    One chunked `quiz_context` read covering every concept and one batch
    upsert, instead of a read and a write per concept (#595/F11, F12): every
    node id is already known before the loop, and
    `db/connection.py::SupabaseTable.upsert` posts `data` straight through, so
    PostgREST takes a JSON array as a native merge-duplicates batch.
    """
    ctx_rows, quiz_read_complete = _fetch_quiz_context_rows(
        offering_id, [nid for nid in node_concept if nid],
    )
    rows_by_concept: dict = {}
    for ctx in ctx_rows:
        name = node_concept.get(ctx.get("concept_node_id"))
        if name is not None:
            rows_by_concept.setdefault(name, []).append(ctx)

    #: concept -> this refresh's (misconceptions, gaps), or None where it could
    #: not read every row behind them (F2).
    arrays: dict = {}
    legacy_skipped = 0
    for name in concept_metrics:
        misconceptions, gaps, read_whole, legacy = _parse_quiz_context_to_arrays(
            rows_by_concept.get(name, []), node_owner,
        )
        legacy_skipped += legacy
        arrays[name] = (misconceptions, gaps) if (quiz_read_complete and read_whole) else None

    now_iso = datetime.now(timezone.utc).isoformat()
    vouched = [n for n in concept_metrics if arrays[n] is not None]
    kept = [n for n in concept_metrics if arrays[n] is None]
    # Two batches at most, not one per concept — and two rather than one
    # because PostgREST requires every object in a bulk insert to carry the
    # same keys, and the rows that keep their stored arrays carry three fewer.
    if vouched:
        table("offering_concept_stats").upsert(
            [_concept_stats_row(offering_id, n, concept_metrics[n], now_iso, arrays[n])
             for n in vouched],
            on_conflict="offering_id,concept_name",
        )
    if kept:
        table("offering_concept_stats").upsert(
            [_concept_stats_row(offering_id, n, concept_metrics[n], now_iso, None)
             for n in kept],
            on_conflict="offering_id,concept_name",
        )
        logger.warning(
            "course context: offering %s published %s of %s concept row(s) "
            "without their misconception arrays (quiz context unreadable); "
            "the stored arrays were left in place",
            offering_id, len(kept), len(concept_metrics),
        )
        log_event(
            # Not `services/tool_signals.py::report_empty_result` (F5): that
            # seam asks "did THIS STUDENT plausibly have data" and attributes
            # `quiz.tool_empty` to them. This is a service-scoped write path
            # with no student to probe or to attribute an event to, and the
            # remedy here is not to report the empty but to not write it.
            "course_context.quiz_context_degraded",
            category="error",
            payload={
                "offering_id": offering_id,
                "concepts_without_arrays": len(kept),
                "concepts": len(concept_metrics),
            },
        )
    if legacy_skipped:
        logger.warning(
            "course context: offering %s skipped %s legacy-shaped "
            "quiz_context value(s) — a non-list under a list-shaped key",
            offering_id, legacy_skipped,
        )

    _prune_dropped_concepts(offering_id, set(concept_metrics))


@runs_as_service  # #115: reads every classmate's graph + quiz context; under a user scope it would silently compute class stats from one student
def update_course_context(offering_id: str) -> None:
    """
    Aggregate mastery + quiz data for the students enrolled in an **offering**
    (a course taught in a term) and upsert into offering_concept_stats and
    offering_summary. Offering-scoped. Called automatically after any graph update.
    Students who opted out of sharing (user_settings.share_class_context = false,
    #72) are excluded before any of their graph data is read.

    The knowledge graph is keyed on the *abstract* course id, so we resolve the
    offering → its abstract course to read graph_nodes.
    """
    if not offering_id:
        return

    # ── 1. Get all students enrolled in this offering via enrollments ─────────
    # Paged for the same reason as the node read below: a truncated roster
    # silently drops students, their nodes then fall out of the aggregate, and
    # `_prune_dropped_concepts` deletes the concepts only they held. A large
    # lecture section reaching MAX_ROWS is ordinary. `student_count` published
    # below is this list's length, so a short read would also understate it.
    enrollment_rows = list(page_all(
        table("enrollments"),
        "user_id",
        filters={"offering_id": f"eq.{offering_id}"},
        order="user_id.asc",
    ))
    if not enrollment_rows:
        # No students enrolled — unpublish any stale aggregates.
        _purge_offering_aggregates(offering_id, "no enrollments")
        return

    user_ids = [r["user_id"] for r in enrollment_rows]

    # ── 1b. Respect the persisted Class Intel opt-out (#72) ───────────────────
    user_ids = _filter_shared_context_users(user_ids)
    if not user_ids:
        # Every enrolled student opted out — same treatment as "no students":
        # purge any stale aggregates so previously shared data stops being
        # served, rather than crashing or publishing stats nobody consented to.
        _purge_offering_aggregates(offering_id, "every enrolled student opted out")
        return

    student_count = len(user_ids)

    # ── 2. Resolve the offering → abstract course (graph key) + term label ────
    from services.academics import offering_course_id
    abstract_course_id = offering_course_id(offering_id)
    if not abstract_course_id:
        # The offering no longer resolves to a course, so nothing can
        # recompute — let alone back — what is published for it.
        _purge_offering_aggregates(offering_id, "offering resolves to no course")
        return
    course_rows = table("courses").select(
        "course_code,course_name",
        filters={"id": f"eq.{abstract_course_id}"},
    )
    course_info = course_rows[0] if course_rows else {"course_code": "", "course_name": ""}

    # ── 3. All graph nodes for this (abstract) course across enrolled students ─
    # Build user_id filter for PostgREST
    user_filter = ",".join(user_ids)
    # PAGED, and this one matters more than most. `_prune_dropped_concepts`
    # DELETES every `offering_concept_stats` row whose concept is absent from
    # this read, so a silent 206 at MAX_ROWS does not merely leave stale rows
    # standing (the pre-#595 behaviour) — it deletes the class aggregates for
    # every concept that fell past the cap. A 60-student offering clears 1000
    # nodes easily. Ordered by id so the page boundary is a total order and
    # the set cannot churn between refreshes.
    node_rows = list(page_all(
        table("graph_nodes"),
        "id,concept_name,mastery_score,mastery_tier,user_id",
        filters={"course_id": f"eq.{abstract_course_id}", "user_id": f"in.({user_filter})"},
        order="id.asc",
    ))
    if not node_rows:
        # No graph data for the students who still share class context:
        # the last node was deleted, or everyone who had one opted out.
        # Either way the standing aggregates are nobody's data to publish
        # any more (#595/F1) — and on a class that never had any, this
        # deletes nothing.
        _purge_offering_aggregates(
            offering_id, "no graph nodes for the students who share context")
        return

    # ── 4. Group by concept_name, track per-user scores ───────────────────────
    concept_data: dict = {}

    #: graph node id -> the student who owns it, so a quiz-context row (keyed
    #: on its node) can be counted per distinct student (M8).
    node_owner: dict = {}
    #: graph node id -> its concept, so one quiz_context read for every
    #: node can be grouped back per concept (F11).
    node_concept: dict = {}
    for n in node_rows:
        name = n["concept_name"]
        if name not in concept_data:
            concept_data[name] = {"scores": [], "tiers": [], "node_ids": []}
        concept_data[name]["scores"].append(float(n["mastery_score"] or 0.0))
        concept_data[name]["tiers"].append(n["mastery_tier"] or "unexplored")
        concept_data[name]["node_ids"].append(n["id"])
        node_owner[n["id"]] = n.get("user_id")
        node_concept[n["id"]] = name

    # ── 5. Compute per-concept metrics ────────────────────────────────────────
    concept_metrics: dict = {}
    all_scores: list = []
    
    for name, data in concept_data.items():
        scores = data["scores"]
        tiers = data["tiers"]
        n_s = len(scores)
        
        if n_s == 0:
            continue
            
        avg_mastery = sum(scores) / n_s
        all_scores.extend(scores)
        
        struggling_count = sum(1 for t in tiers if t == "struggling")
        mastered_count = sum(1 for t in tiers if t == "mastered")
        unexplored_count = sum(1 for t in tiers if t == "unexplored")
        
        concept_metrics[name] = {
            "avg_mastery_score": round(avg_mastery, 4),
            "pct_struggling": round(struggling_count / n_s, 4),
            "pct_mastered": round(mastered_count / n_s, 4),
            "pct_unexplored": round(unexplored_count / n_s, 4),
            "student_count": n_s,
            "node_ids": data["node_ids"],
        }

    # ── 6+7. Publish the per-concept rows ──────────────────────────
    _write_concept_stats(offering_id, concept_metrics, node_concept, node_owner)

    # ── 8. Compute course-wide summary metrics ────────────────────────────────
    avg_class_mastery = round(sum(all_scores) / len(all_scores), 4) if all_scores else 0.0
    
    # Sort for top struggling (highest pct_struggling) and top mastered, excluding zeros
    sorted_by_struggling = sorted(
        [(name, m) for name, m in concept_metrics.items() if m["pct_struggling"] > 0.0],
        key=lambda x: x[1]["pct_struggling"],
        reverse=True,
    )
    top_struggling_concepts = [name for name, _ in sorted_by_struggling[:5]]

    sorted_by_mastered = sorted(
        [(name, m) for name, m in concept_metrics.items() if m["pct_mastered"] > 0.0],
        key=lambda x: x[1]["pct_mastered"],
        reverse=True,
    )
    top_mastered_concepts = [name for name, _ in sorted_by_mastered[:5]]

    # Generate data hash to detect changes
    stats_for_hash = [
        {
            "concept": name,
            "avg_mastery": m["avg_mastery_score"],
            "pct_struggling": m["pct_struggling"],
            "pct_mastered": m["pct_mastered"],
        }
        for name, m in concept_metrics.items()
    ]
    current_hash = _generate_data_hash(stats_for_hash)

    # ── 9. Check if summary needs regeneration ─────────────────────────────────
    existing_summary_rows = table("offering_summary").select(
        "summary_hash,summary_text",
        filters={"offering_id": f"eq.{offering_id}"},
    )
    
    existing_hash = existing_summary_rows[0]["summary_hash"] if existing_summary_rows else None
    
    # Regenerate summary only if data changed or no existing summary
    if current_hash != existing_hash or not existing_summary_rows:
        summary_text = _generate_summary_with_gemini(
            course_info.get("course_code", ""),
            course_info.get("course_name", ""),
            avg_class_mastery,
            top_struggling_concepts,
            top_mastered_concepts,
            student_count,
        )
    else:
        summary_text = existing_summary_rows[0].get("summary_text", "")

    # ── 10. Upsert into offering_summary ──────────────────────────────────────
    table("offering_summary").upsert(
        {
            "offering_id": offering_id,
            "student_count": student_count,
            "avg_class_mastery": avg_class_mastery,
            "top_struggling_concepts": top_struggling_concepts,
            "top_mastered_concepts": top_mastered_concepts,
            "summary_text": summary_text,
            "summary_hash": current_hash,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
        on_conflict="offering_id",
    )

    # #98: the aggregates this offering's context reads from just changed.
    clear_course_context_cache()


def refresh_course_context(offering_id: str, *, user_id: str | None = None) -> None:
    """Refresh an offering's class aggregates: the one trigger every caller uses.

    `jobs_queue` flag off (the default) for `user_id`, the student whose action
    triggered the refresh: runs ``update_course_context`` right here, exactly
    as every caller did before (#116). Callers keep their own placement (a
    BackgroundTask, the upload post-roll, or inline) and their own error
    handling, because this raises whatever ``update_course_context`` raises.

    Flag on: enqueues a ``course_context.refresh`` job and returns at once.
    The dedupe key is per offering, so a burst of triggers while one refresh
    waits collapses into that one (the aggregation recomputes from scratch and
    is safe to re-run). The worker (`python -m worker`) runs the same
    ``update_course_context``; with no worker running the job waits in
    ``jobs`` and the aggregates go stale until one starts. If the enqueue
    itself fails (the jobs migration not applied yet, PostgREST down) the
    refresh runs inline instead, so turning the flag on never loses one.

    The cache: ``update_course_context`` clears THIS process's course-context
    cache. On the queue it runs in the worker, so API processes pick the new
    aggregates up within COURSE_CONTEXT_TTL_S (#771) instead of at once.
    """
    if not offering_id:
        return
    if flag_on(jobs.JOBS_QUEUE_FLAG, user_id):
        try:
            jobs.enqueue(
                COURSE_CONTEXT_JOB,
                {"offering_id": offering_id},
                dedupe_key=f"{COURSE_CONTEXT_JOB}:{offering_id}",
            )
            return
        except Exception:
            logger.warning(
                "course context: enqueue failed for offering %s; refreshing inline",
                offering_id, exc_info=True,
            )
    update_course_context(offering_id)


@jobs.job_handler(COURSE_CONTEXT_JOB)
def _run_course_context_job(payload: dict) -> None:
    """Worker side of ``refresh_course_context``."""
    offering_id = (payload or {}).get("offering_id")
    if not isinstance(offering_id, str) or not offering_id:
        raise jobs.PermanentJobError("course_context.refresh: payload has no offering_id")
    update_course_context(offering_id)
