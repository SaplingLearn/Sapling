"""Where quiz v2 meets the rest of the app (spec §7).

The service modules beside this one take their collaborators as arguments —
`commit_evidence`, `ground`, `write_batch` — so they can be
tested without a model, a database or the learning system. This module is
where those arguments come from: it holds the real wiring, and nothing else.

Keeping it in one file has a point beyond tidiness. "Who writes mastery"
and "what the grader is allowed to see" are each answerable by reading one
function here, rather than by tracing an import graph — which is the
difference between an invariant that is checked and one that is believed.

Everything below runs the blocking PostgREST and model calls on a worker
thread (`asyncio.to_thread`, #117): these are `async def` handlers, and a
sync database call on the event loop stalls every other request on the
replica.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

from services.quiz_v2 import (
    catalog,
    errors,
    grounding,
    items as item_service,
    mastery_lines,
    misconceptions as misconception_rules,
    passages,
    planner,
    prefs,
    hub_delta as hub_rules,
    retry as retry_rules,
    reveal,
    sessions as session_service,
    spares as spare_writer,
    store,
)

logger = logging.getLogger("routes.quiz_v2")

#: Spec §6.7: how many sessions a student may build in a day. Generation is
#: the expensive half of the product; answering is free.
SESSIONS_PER_DAY = 20


# ── THE LEARNING-SYSTEM SEAM (build manual §1b, override 3) ─────────────────
#
# #985 shipped quiz v2 with this False; #1015 turned it on. Nothing else in
# `services/quiz_v2/` knows the difference, and tests still set it to False
# to pin the "nothing written" path. Off, it reads as **a student with no
# learner state** (a brand-new student): `read_states` answers `{}`, so
# shown mastery is UNMEASURED_SHOWN and the planner builds the quiz it builds
# for someone it knows nothing about. It never covers `get_graph`: that is
# the concept GRAPH, not learner state, and a quiz with no concepts is none.
LEARNING_SYSTEM = True


def _read_states(user_id: str, node_ids):
    """`learning.learner_state.read_states`, or nothing while the seam is off."""
    if not LEARNING_SYSTEM or not node_ids:
        return {}
    from learning.learner_state import read_states

    return read_states(user_id, node_ids)


# ── the single writer (invariant 1) ─────────────────────────────────────────


def _commit_evidence(user_id: str, course_id: str | None):
    """`apply_graph_update` is the only thing that writes belief.

    Returned as a closure so the item service never learns the user id's
    role in a write: it maps a grade to observations and hands them over.
    """
    def commit(mapped) -> list | None:
        # None = nothing written, so the answer does not claim mastery moved.
        if not LEARNING_SYSTEM:
            return None
        from services.graph_service import apply_graph_update

        if not mapped.evidence:
            return None
        # The shown numbers BEFORE the write: afterwards they are gone.
        nodes = [e.node_id for e in mapped.evidence]
        known = mastery_lines.before(_named_concepts, user_id, nodes)
        # A dict literal with exactly one key, and that key is `evidence`.
        # The shape is the point, not a style: `test_learning_evidence_apply`
        # scans every caller for it, so a payload that could carry topology
        # changes alongside a grade cannot reach the writer unnoticed.
        changes = apply_graph_update(user_id, {"evidence": list(mapped.evidence)}, course_id)
        return mastery_lines.after(_read_states, user_id, known, changes)

    return commit


def _void_evidence(user_id: str, course_id: str | None):
    """Spec §19.4 row 4: a reported-bad item's evidence is VOIDED.

    Through `apply_graph_update` like every other belief write (invariant
    1), and append-only: a `learning_evidence_voids` row is added and the
    state recomputed from the non-void journal. Nothing is deleted, so the
    history still says the student answered — only that the answer no
    longer counts, because the question it answered was wrong.
    """
    def void_reported_item(question_hash: str) -> bool:
        # Nothing was written, so there is nothing to void (seam off).
        if not LEARNING_SYSTEM:
            return False
        from services.graph_service import apply_graph_update

        if not question_hash or not course_id:
            # A123 requires the item's course: a void is scoped to the course
            # whose item was bad, and one applied without it could reach a
            # same-hash question in a course nobody reported.
            return False
        # Applied ALONE (A123). `graph_service` refuses it beside anything
        # else, so a void can never ride along with a topology change.
        apply_graph_update(
            user_id, {"void_evidence": {"question_hash": question_hash}},
            course_id,
        )
        return True

    return void_reported_item


def _record_report(user_id: str, course_id: str | None):
    """Spec §19.2.6: the report joins the loop's own ledger.

    Two distinct reporters quarantine the question. The quiz keeps its own
    event row for the per-reason analytics; this is the count that stops a
    bad question being served to anyone, in either surface, because both
    key on the same `question_hash`.
    """
    def record(question_hash: str, reason: str) -> bool:
        from learning.item_reports import record_report

        if not course_id:
            return False
        outcome = record_report(user_id, course_id, question_hash,
                                reason=reason, surface="quiz_v2")
        return bool(outcome.quarantine)

    return record


def _feed_misconceptions(user_id: str):
    """Spec §5.5: record one key, close the rest — through the learning
    system's own store, which stays the only writer."""
    def feed(plan: dict) -> None:
        from learning import misconceptions as store_rules

        node_id = plan.get("node_id")
        if not node_id:
            return
        if plan.get("record"):
            store_rules.record(
                user_id, node_id, plan["item_id"], plan["record"], None,
                question_hash=plan["item_id"].removeprefix(
                    misconception_rules.ID_PREFIX),
            )
        if plan.get("resolve"):
            store_rules.resolve(
                user_id, node_id, plan["resolve"], by_item=plan["item_id"])

    return feed


# ── generation (§6.1) ───────────────────────────────────────────────────────


async def create(*, user_id: str, body: dict) -> dict:
    """Open a session and start writing it; answer with its id (handoff §10.3).

    Everything here is planning and one row: no model is called before the
    answer goes back, so the student is on their session's own page while
    the first question is still being written. The writing carries on
    after the response (`_build`), and `events` is how a screen follows it.

    The rate limit is claimed BEFORE anything expensive and refunded if the
    session cannot be opened or its generation fails (§6.7): a student whose
    quiz died to a provider outage has not used one of their twenty.
    """
    course_id = body.get("course_id")
    claim = await asyncio.to_thread(_claim_generation, user_id)
    if claim.retry_after is not None:
        raise errors.rate_limited(claim.retry_after)

    try:
        # §6.8: a session built from the student's own exam or homework. The
        # paper chose the concepts and the types, so they are read first and
        # the ordinary concept planning is skipped.
        blueprints = await _twin_blueprints(user_id, body.get("source_set_id"))
        if blueprints is not None and not blueprints:
            # The set exists but nothing in it survived — every question was
            # unticked, or none could be read. "Not enough items" is the
            # truth and is already the code the screen knows.
            raise errors.not_enough_items(0)

        concepts, course_id = await asyncio.to_thread(
            _concept_needs, user_id, course_id,
            body.get("concepts") or _concept_ids_of(blueprints),
            # What each concept's material can carry decides which types
            # may be planned for it (§16.2). A paper's twins are planned
            # from the paper, so that read would be paid for and not used.
            with_material=blueprints is None)
        if not concepts and blueprints is None:
            raise errors.not_enough_items(0)

        types = list(body.get("types") or [])
        opened = await session_service.open_session(
            user_id=user_id,
            course_id=course_id,
            entry=catalog.entry_or_default(body.get("entry")),
            length=str(body.get("length") or catalog.DEFAULT_LENGTH),
            preset=str(body.get("preset") or catalog.DEFAULT_PRESET),
            types=types,
            concepts=concepts,
            prereq_warmups=bool(body.get("prereq_warmups", False)),
            preferences=await asyncio.to_thread(_preferences, user_id, course_id),
            blueprints=blueprints,
        )
    except Exception:
        # Nothing was written and no model was asked, so nothing was spent.
        await asyncio.to_thread(_refund_generation, user_id, claim.slot)
        raise

    _launch(_build(opened, user_id=user_id, course_id=course_id,
                   concepts=concepts, types=types, slot=claim.slot,
                   purpose=_purpose_of(body)))
    return {"session_id": opened.session_id, "wanted": opened.wanted}


#: The generations this process is running. A task nothing refers to can be
#: collected mid-flight, so each is held here until it finishes.
_BUILDS: set[asyncio.Task] = set()


def _launch(build) -> None:
    """Run a generation after the response that started it has gone.

    A task on the server's loop rather than part of the request: the
    request is over in a few milliseconds and the generation is not. If the
    process stops first, the row goes quiet and `sessions.events` reports
    the generation as failed rather than leaving its reader waiting.
    """
    task = asyncio.get_running_loop().create_task(build)
    _BUILDS.add(task)
    task.add_done_callback(_BUILDS.discard)


#: The most of the student's "Studying for" choice that is kept. It is
#: their own words or a file name: a title's input, not a document.
MAX_PURPOSE_CHARS = 80


def _purpose_of(body: dict) -> str | None:
    """The create body's `purpose`, as one capped line, or None."""
    raw = body.get("purpose")
    if not isinstance(raw, str):
        return None
    return " ".join(raw.split())[:MAX_PURPOSE_CHARS] or None


async def _build(opened, *, user_id: str, course_id, concepts: list,
                 types: list, slot, purpose: str | None = None) -> None:
    """Write an opened session's questions. Never raises.

    The frames are not sent anywhere: each one is also written to the
    session row and the item rows as it happens, which is what `events`
    reads. Draining them here is what drives the generation.

    The session's title is written beside the questions, not before them:
    it is one short call, and nothing waits on it.
    """
    titling = asyncio.create_task(_title(
        opened.session_id, user_id=user_id, course_id=course_id,
        names=[str(getattr(c, "name", "") or "") for c in concepts],
        purpose=purpose))
    failed = False
    try:
        asked = await asyncio.to_thread(_recently_asked, user_id, concepts)
        recent = _hashes_of(asked)
        async for frame in session_service.build(
            opened,
            user_id=user_id,
            course_id=course_id,
            concepts=concepts,
            types=types,
            write_batch=_write_batch(user_id, course_id, avoid=_stems_of(asked)),
            ground=_ground(user_id, course_id),
            gate=_gate(user_id, course_id, concepts),
            draw=_draw(user_id, course_id),
            recent_hashes=recent,
        ):
            failed = failed or frame.get("event") == "error"
    except Exception:  # noqa: BLE001 - nobody is awaiting this task
        logger.exception("quiz_v2: the build for %s stopped", opened.session_id)
        failed = True
    if failed:
        await asyncio.to_thread(_refund_generation, user_id, slot)
    await titling


async def _title(session_id: str, *, user_id: str, course_id,
                 names: list[str], purpose: str | None) -> None:
    """Write and keep a session's title. Never raises.

    A title that cannot be written leaves the column empty, and the screens
    name the quiz by its concepts: a missing title is a plainer top bar,
    not a failed quiz.
    """
    if not any(n.strip() for n in names) and not purpose:
        return
    try:
        from agents.deps import SaplingDeps
        from agents.quiz_v2_title import build_agent, title_message
        from agents.usage import record_agent_usage

        deps = SaplingDeps(user_id=user_id, course_id=course_id, supabase=None,
                           request_id=f"quiz_v2_title:{session_id}",
                           feature="quiz_v2_title")
        result = await build_agent().run(title_message(names, purpose), deps=deps)
        record_agent_usage(
            result, feature="quiz_v2_title", task="quiz_v2_title",
            user_id=user_id, course_id=course_id,
        )
        await asyncio.to_thread(store.set_title, session_id,
                                user_id=user_id, title=result.output.title)
    except Exception:  # noqa: BLE001 - nobody is awaiting a title
        logger.warning("quiz_v2: no title for %s", session_id, exc_info=True)


async def events(session_id: str, *, user_id: str) -> AsyncIterator[dict]:
    """A session's generation, from the start, as the SSE frames the route
    writes out (handoff §10.2).

    The session is looked up BEFORE the stream is returned, so a session
    that is not this student's is a 404 like every other route's, not a 200
    whose first frame says "not found". Once a stream is open its status
    has been sent; the cross-user matrix reads the status.
    """
    await asyncio.to_thread(session_service.require_session, session_id, user_id)
    return session_service.events(session_id, user_id=user_id)


async def ready_items(session_id: str, *, user_id: str) -> dict:
    """The questions that exist so far, for a screen following `events`.

    Smaller than the session view on purpose: it is asked for each time a
    question lands, and the names it leaves out have not moved.
    """
    found = await asyncio.to_thread(
        session_service.ready_items, session_id, user_id=user_id)
    # Not yet answered, so without their explanations (`reveal.py`).
    return {**found, "items": reveal.items_for_client(found["items"], None)}


def _limit_key(user_id: str) -> str:
    return f"quiz_v2_generate:{user_id}"


def _claim_generation(user_id: str):
    """Claim one of the day's sessions, before anything expensive runs.

    A limiter outage ALLOWS the call: the limit exists to bound cost, and
    refusing to let a student study because a counter is unreachable is the
    wrong failure. The claim is a handle, so the refund gives back THIS
    call's slot rather than whichever was recorded last (#760).
    """
    from services.request_limits import RateLimitClaim, claim_rate_limit

    try:
        return claim_rate_limit(
            _limit_key(user_id), limit=SESSIONS_PER_DAY, window_sec=24 * 3600)
    except Exception:  # noqa: BLE001 - a limiter outage must not block study
        logger.warning("quiz_v2: rate limit unavailable", exc_info=True)
        return RateLimitClaim(retry_after=None)


def _refund_generation(user_id: str, slot) -> None:
    """Spec §6.7: a quiz that died to a provider outage has not used one of
    the student's twenty."""
    from services.request_limits import refund_rate_limit

    if slot is None:
        return
    try:
        refund_rate_limit(_limit_key(user_id), slot)
    except Exception:  # noqa: BLE001 - a lost refund costs one quiz, not data
        logger.warning("quiz_v2: could not refund a generation", exc_info=True)


def _concept_needs(user_id: str, course_id, chosen: list, *,
                   fallback: bool = True,
                   with_material: bool = False) -> tuple[list, str | None]:
    """The planner's input: the chosen concepts, what is known of them, and
    the course they belong to.

    Reads the learner model; writes nothing. A concept the student does not
    have is dropped rather than invented — planning a quiz about a node that
    is not on their graph would produce items nothing could ever be evidence
    for.

    `with_material` also reads what each concept's material can support
    (§16.2), which is what lets the planner choose a label, a highlight, a
    calculation, a worked problem or a passage at all. It costs a retrieval,
    so it is off unless asked for: a session being built asks, and the
    picker's tiles and the review card — which plan no types — do not.

    The COURSE comes back because the caller often does not have one. The
    app's deep links address a concept ("Quiz this concept", the hub's Up
    next card), and `buildQuizHref` carries exactly one target, so a quiz
    started from either arrives with no course id at all. A session with no
    course is invisible to the hub's resume card, absent from that course's
    history, and grounded against nothing — and the node the student picked
    knows its course perfectly well.
    """
    from learning.misconceptions import open_for
    from learning.shown_mastery import shown_mastery
    from services.graph_service import get_graph
    from services.quiz_v2 import reviews as review_rules

    graph = get_graph(user_id) or {}
    nodes = {
        str(n["id"]): n
        for n in (graph.get("nodes") or [])
        # A subject root is the COURSE wearing a node's clothes. It has no
        # material of its own, so a quiz about it is a quiz about nothing —
        # and in the picker it reads as a concept the student has never
        # heard of, sitting above the ones they have.
        if n.get("id") and not n.get("is_subject_root")
        and (not course_id or n.get("course_id") == course_id)
    }
    # The planner's fallback is three concepts — enough to build a quiz for
    # a student who named none. The PICKER wants the course, so it asks for
    # no fallback rather than seeing a course of thirty as a course of three.
    wanted = [c for c in chosen if c in nodes] or (
        list(nodes)[:3] if fallback else list(nodes))
    states = _read_states(user_id, wanted)
    # A concept the student already has a logged mix-up on needs more items
    # (§6.3's `need`), so the planner is told rather than left to guess.
    try:
        open_concepts = ({str(r.get("node_id")) for r in open_for(user_id, wanted)}
                         if LEARNING_SYSTEM else set())
    except Exception:  # noqa: BLE001 - a missing signal plans a flatter quiz
        logger.warning("quiz_v2: misconception read failed", exc_info=True)
        open_concepts = set()
    found = course_id or next(
        (str(nodes[node_id]["course_id"]) for node_id in wanted
         if nodes[node_id].get("course_id")), None)
    names = {
        node_id: str(nodes[node_id].get("concept_name") or "")
        for node_id in wanted
    }
    # The course the concepts turned out to belong to, not the one the link
    # carried: "Quiz this concept" arrives with none, and a retrieval with no
    # course retrieves from nothing.
    materials = _session_material(user_id, found, names) if with_material else {}
    now = datetime.now(UTC)
    out = []
    for node_id in wanted:
        state = states.get(node_id)
        out.append(planner.ConceptNeed(
            node_id=node_id,
            name=names[node_id],
            mastery=shown_mastery(state),
            stale=review_rules.is_due_state(state, now),
            has_misconception=node_id in open_concepts,
            material=materials.get(node_id) or planner.Material(),
        ))
    return out, found


def _session_material(user_id: str, course_id, names: dict[str, str]) -> dict:
    """What each concept's material can support (§16.2), by node id.

    ONE retrieval for the whole session, asked about every concept at once,
    and one read of the profiles of what came back. The per-concept
    retrieval that decides what an item is WRITTEN from still happens, in
    `_retrieve_sync`, once the plan exists; doing it here as well would be
    every concept's embedding call made twice, the first time before the
    loading screen has anything to say.

    The price is breadth: the retrieval returns a handful of chunks for the
    session, not for each concept, so a concept whose material did not rank
    is planned as if it had none. That errs the safe way: a type is
    substituted and the preview says so. Which concept a chunk supports is
    the profiler's placement, as `affordances_for_concept` reads it, so an
    affordance the profiler could not place counts for every concept here,
    where the per-concept retrieval would have counted it for one.

    A concept missing from the result has the empty `Material`. That is the
    answer for a library that could not be reached, too: the planner's reply
    to "we could not look" is the quiz an empty library gets, never an
    error, and never a type assumed from a read that did not happen.
    """
    from services.quiz.grounding import _course_material
    from services.quiz_v2 import profiles

    if not names:
        return {}
    try:
        found = _course_material(
            course_id,
            grounding.query_for(" ".join(n for n in names.values() if n)),
            user_id=user_id,
        )
        if found.retrieval_failed:
            return {}
        texts = {
            str(passage["id"]): str(passage.get("text") or "")
            for passage in found.passages
            if passage.get("id")
        }
        stored = profiles.profiles_for(list(texts)) if texts else {}
    except Exception:  # noqa: BLE001 - a flatter plan beats no quiz
        logger.warning("quiz_v2: material read failed for the plan", exc_info=True)
        return {}
    return {
        node_id: profiles.material_for_concept(stored, texts, node_id, name)
        for node_id, name in names.items()
    }


def _recently_asked(user_id: str, concepts: list) -> dict[str, list[tuple[str, str]]]:
    """Spec §6.5 step 4: what this student has already been asked, as
    (question_hash, stem) by concept node id, newest first.

    Two memories, one list. This quiz's own items come first
    (`store.recent_questions`): until they were read here, the guard knew
    only the old quiz's attempts, so a student's second quiz on a concept
    could be their first one again. The old quiz's attempts follow, through
    its repetition helper, so a question it asked last week is still a
    repeat. Per concept, because a repeat only matters within the concept
    it was asked about.

    The SAME entries are the hashes the check refuses and the stems the
    writer is shown, capped together: a question the writer was not told
    about is one it is not dropped for.
    """
    from services.quiz_v2.shared.repetition import recent_question_identities

    try:
        found = store.recent_questions(user_id, [c.node_id for c in concepts])
    except Exception:  # noqa: BLE001 - a repeat is better than an outage
        logger.warning("quiz_v2: repetition read failed", exc_info=True)
        found = {}
    for concept in concepts:
        asked = found.setdefault(concept.node_id, [])
        known = {qhash for qhash, _ in asked}
        try:
            older = recent_question_identities(user_id, concept.node_id)
        except Exception:  # noqa: BLE001 - a repeat is better than an outage
            logger.warning("quiz_v2: repetition read failed", exc_info=True)
            continue
        asked.extend(
            (q.question_hash, q.stem) for q in older
            if q.question_hash and q.question_hash not in known
        )
        del asked[store.RECENT_PER_CONCEPT:]
    return found


def _hashes_of(asked: dict) -> frozenset[str]:
    return frozenset(qhash for entries in asked.values() for qhash, _ in entries)


def _stems_of(asked: dict) -> dict[str, list[str]]:
    return {node_id: [stem for _, stem in entries if stem]
            for node_id, entries in asked.items()}



def _ground(user_id: str, course_id):
    """Spec §6.2: one concept's material, through the quiz's own retrieval.

    Three steps: retrieve, ask which passages teach the concept, decide the
    source. The middle one was missing: every passage stayed `partial`, a
    concept needs two `high` ones to be `material`, and so no question was
    ever written from a student's own files, whatever they had uploaded.
    """
    async def ground(concept) -> grounding.Source:
        found = await asyncio.to_thread(_retrieve_sync, user_id, course_id, concept)
        chunks = await _rerank(found.chunks, concept,
                               user_id=user_id, course_id=course_id)
        source = grounding.source_for(
            chunks, has_catalog=found.has_catalog,
            retrieval_failed=found.retrieval_failed,
        )
        return grounding.Source(
            kind=source.kind, chunks=source.chunks, has_catalog=source.has_catalog,
            affordances=found.affordances or source.affordances,
            retrieval_failed=source.retrieval_failed,
            key_source=_key_source(source),
        )

    return ground


def _key_source(source: grounding.Source) -> str:
    """Trov #175: what a concept's keys are written from. A `material` item
    is written from its kept chunks, which must all be course material; a
    `catalog` item from the course's own description (counts); a `general`
    item from the model's own knowledge (practice)."""
    from services import grounding as base

    if source.kind == grounding.MATERIAL:
        return base.provenance.key_source(c.source_kind for c in source.chunks)
    if source.kind == grounding.CATALOG:
        return base.provenance.KEY_COURSE_MATERIAL
    return base.provenance.KEY_UNGROUNDED


def _retrieve_sync(user_id: str, course_id, concept) -> grounding.Source:
    """Step 1: the passages nearest one concept, not yet judged.

    Returned as a `general` source carrying its chunks, which is what they
    are until the rerank has spoken.

    Read through the grounding base (`grounding.profiles.quiz_passages`,
    k = §6.2's eight, because the rerank then throws some away), not the old
    quiz's `_course_material`: that one returns each passage's text and
    drops its similarity, and similarity is the `relevance` part of an
    item's usefulness (§16.3). A material question would have scored 0 there
    and been dropped.
    """
    from services import grounding as base
    from services.quiz.grounding import _resolve_bu_code
    from services.quiz_v2 import profiles

    try:
        lookup = _resolve_bu_code(course_id)
        if not lookup.code:
            return grounding.Source(kind=grounding.GENERAL,
                                    retrieval_failed=lookup.failed)
        found = base.read_passages(
            user_id,
            base.profiles.quiz_passages(
                grounding.query_for(concept.name,
                                    section=(concept.sections or (None,))[0]),
                k=grounding.TOP_K, coverage=False,
            ),
            course_code=lookup.code, feature=base.profiles.QUIZ_V2,
        )
        chunks = grounding.cap_per_document([
            grounding.Chunk(
                chunk_id=p.id,
                text=p.text,
                doc_id=p.doc_id,
                similarity=float(p.similarity or 0.0),
                source_kind=p.source_kind,
            )
            # A catalog row can rank into the results (the base drops one
            # that repeats the catalog block); it is the course's
            # description, not the student's material.
            for p in found.passages
            if p.id and p.category != "catalog"
        ])
        # The profiles decide what the material SUPPORTS; the rerank decides
        # what is on topic.
        stored = profiles.profiles_for([c.chunk_id for c in chunks])
        affordances = profiles.affordances_for_concept(stored, concept.node_id)
    except Exception:  # noqa: BLE001 - general practice beats no practice
        logger.warning("quiz_v2: grounding failed for %s", concept.node_id,
                       exc_info=True)
        return grounding.Source(kind=grounding.GENERAL, retrieval_failed=True)
    return grounding.Source(
        kind=grounding.GENERAL, chunks=tuple(chunks), has_catalog=bool(found.catalog),
        affordances=affordances, retrieval_failed=found.failed,
    )


async def _rerank(chunks, concept, *, user_id: str, course_id) -> list:
    """Step 2: which of one concept's passages teach it.

    A rerank that fails leaves every passage `partial`, so the concept is
    written as general or catalog practice. That is the honest fallback:
    an unjudged passage cited as the source of a question is how an item
    ends up pointing at a slide that does not support it.
    """
    chunks = list(chunks)
    if not chunks:
        return chunks
    from agents.deps import SaplingDeps
    from agents.quiz_v2_relevance import build_agent, rerank_message, verdicts_for
    from agents.usage import record_agent_usage

    deps = SaplingDeps(user_id=user_id, course_id=course_id, supabase=None,
                       request_id=f"quiz_v2_relevance:{concept.node_id}",
                       feature="quiz_v2_relevance")
    message = rerank_message(
        concept.name, [c.text for c in chunks],
        section=(concept.sections or (None,))[0],
    )
    try:
        result = await build_agent().run(message, deps=deps)
    except Exception:  # noqa: BLE001 - unjudged is not material
        logger.warning("quiz_v2: rerank unavailable for %s", concept.node_id,
                       exc_info=True)
        return chunks
    record_agent_usage(
        result, feature="quiz_v2_relevance", task="quiz_v2_relevance",
        user_id=user_id, course_id=course_id,
    )
    return grounding.apply_rerank(chunks, verdicts_for(result.output, len(chunks)))


def _gate(user_id: str, course_id, concepts: list):
    """Spec §6.5 step 3: both item gates, on `quiz_check`.

    A model OTHER than the writer's (A145) — a model asked to check its own
    work agrees with itself, which is the one thing these checks must not
    do.

    Both loop agents are BATCH calls (`verify_items`, `solve_items`), so
    this runs each once for the whole session and hands `gating` a lookup
    rather than calling per item. Per item would be two model calls times
    twelve, which is the cost that made the old quiz's verifier unusable.

    Wherever Jev can be built (owner decision 2026-12-09), Jev is
    asked both closed questions first, one small call per item
    (`services/quiz_v2/jev.py::gate_all`); the two Claude batches then run
    only over the checks Jev did not settle, and not at all when it settled
    every one.
    """
    names = {c.node_id: c.name for c in concepts}
    by_name = {v: k for k, v in names.items()}

    async def gate(candidates):
        from services.quiz_v2 import gating

        aligned, solved = await _jev_gates(candidates, names,
                                           user_id=user_id, course_id=course_id)
        aligned |= await _align_all(
            [c for c in candidates if str(c.slot) not in aligned], names, by_name,
            user_id=user_id, course_id=course_id)
        solved |= await _solve_all(
            [c for c in candidates if str(c.slot) not in solved],
            user_id=user_id, course_id=course_id)

        async def check_alignment(candidate, _names):
            return aligned.get(str(candidate.slot))

        async def solve_blind(candidate):
            return solved.get(str(candidate.slot))

        return await gating.gate_batch(
            candidates,
            check_alignment=check_alignment,
            solve_blind=solve_blind,
            concept_names=names,
        )

    return gate


async def _jev_gates(candidates, names, *, user_id, course_id) -> tuple[dict, dict]:
    """The gate answers Jev settled, as (slot -> node id, slot -> letter);
    two empty maps when Jev cannot be built (function mode). Never raises."""
    from services.quiz_v2 import jev

    if not candidates or not await jev.serving(user_id):
        return {}, {}
    from agents.deps import SaplingDeps

    deps = SaplingDeps(user_id=user_id, course_id=course_id, supabase=None,
                       request_id="quiz_v2_gate_jev", feature="quiz_check")
    try:
        found = await jev.gate_all(candidates, names, deps)
    except Exception:  # noqa: BLE001 - Claude answers every check instead
        logger.warning("quiz_v2: jev gates unavailable", exc_info=True)
        return {}, {}
    return dict(found.aligned), dict(found.solved)


async def _align_all(candidates, names, by_name, *, user_id, course_id) -> dict:
    """A119 for the whole batch: slot -> the node id the checker named.

    A slot the run did not answer is absent, which `gating` reads as
    `alignment_unverified` — not `misaligned`. Treating a timeout as "this
    question is about the wrong thing" would drop good items whenever the
    checker was slow.
    """
    from agents.check_items_verify import VerifyItem, verify_items
    from agents.deps import SaplingDeps

    if not candidates or not names:
        return {}
    from services.quiz_v2 import gating

    items = [
        VerifyItem(
            id=str(c.slot),
            # Always `free`: the options are part of what `reads` returns,
            # and the checker is not told which of them is right.
            format="free",
            prompt=gating.reads(c.payload),
            correct_option=None,
            other_options=(),
            criteria=(),
        )
        for c in candidates
    ]
    deps = SaplingDeps(user_id=user_id, course_id=course_id, supabase=None,
                       request_id="quiz_v2_gate_align", feature="quiz_check")
    try:
        out = await verify_items(list(names.values()), items, deps=deps,
                                 flex=False)
    except Exception:  # noqa: BLE001 - unavailable is practice, not dropped
        logger.warning("quiz_v2: concept check unavailable", exc_info=True)
        return {}
    concepts = getattr(out, "concepts", None)
    if concepts is None:
        return {}
    found = {}
    for verdict in concepts:
        node_id = by_name.get(verdict.concept)
        if node_id:
            found[str(verdict.item)] = node_id
        else:
            # Named a concept that is not the course's, or NONE. A119
            # rejects both, and so does the gate: MISALIGNED, which drops.
            found[str(verdict.item)] = gating.NO_CONCEPT
    return found


async def _solve_all(candidates, *, user_id, course_id) -> dict:
    """A124 for the whole batch: slot -> the answer an independent model
    reached reading only what the student reads."""
    from agents.check_items_solve import SolveItem, solve_items
    from agents.deps import SaplingDeps

    from services.quiz_v2 import gating

    # Only the items whose key a solve can be compared with. The rest are
    # absent from the map: unverified, so served and never evidence.
    asked = [c for c in candidates if gating.can_solve(c)]
    if not asked:
        return {}
    items = []
    for c in asked:
        options = gating.solve_options(c)
        items.append(SolveItem(
            id=str(c.slot),
            format="mc_reason" if options else "free",
            # The whole question, as the student reads it. The options go
            # by letter below, so they are left out of the text.
            prompt=gating.reads(c.payload, skip=("options",)),
            options=tuple(
                (chr(ord("A") + i), text) for i, text in enumerate(options)),
            answer_kind="numeric" if c.type_key in gating.NUMERIC_TYPES else "text",
        ))
    deps = SaplingDeps(user_id=user_id, course_id=course_id, supabase=None,
                       request_id="quiz_v2_gate_solve", feature="quiz_check")
    try:
        # No passages: the solve reads the QUESTION, which is what a student
        # reads. Handing it the chunks the item was written from would let
        # it recover the answer from the source rather than the question.
        out = await solve_items([], items, deps=deps, flex=False)
    except Exception:  # noqa: BLE001 - unavailable is practice
        logger.warning("quiz_v2: blind solve unavailable", exc_info=True)
        return {}
    solutions = getattr(out, "solutions", None)
    if solutions is None:
        # CheckItemsUnavailable: the solve did not answer. Absent from the
        # map, which `gating` reads as unverified — served, never evidence.
        return {}
    return {str(s.item): str(s.answer) for s in solutions}


def _write_batch(user_id: str, course_id, *, avoid: dict | None = None):
    """Spec §6.4: the writer agent, batched and run concurrently.

    `groups` is §4.0's stem map, supplied per call by the session service —
    it is the one caller that has the plan. `avoid` is the do-not-repeat
    list by concept (`_recently_asked`), the same for every batch.
    """
    async def write(specs, sources, groups=None):
        from services.quiz_v2.writing import write_items

        return await write_items(
            specs, sources, user_id=user_id, course_id=course_id,
            groups=groups, avoid=avoid)

    return write


def _preferences(user_id: str, course_id) -> dict[str, float]:
    """Spec §6.3 (Q6): the learned per-type nudges.

    A format the student is WEAK at is nudged UP — the quiz's job is to move
    mastery, and practising what you are already good at moves none. The
    planner clamps this again and only REORDERS within the types the student
    selected, so a nudge can never add a type they turned off. {} on any
    failure: a quiz with the preset's own order is a quiz.
    """
    from learning.format_profile import planner_preferences
    from learning.format_profile_store import read_profile

    if not LEARNING_SYSTEM:
        return {}
    try:
        return planner_preferences(read_profile(user_id, course_id=course_id))
    except Exception:  # noqa: BLE001 - the preset's order is a fine default
        logger.warning("quiz_v2: format preferences unavailable", exc_info=True)
        return {}


def _draw(user_id: str, course_id):
    """Spec §4.16: the drawing stage, with its two real model calls.

    The drawer and the solver are DIFFERENT slots on purpose (`quiz_v2_diagram`
    draws on Haiku, `quiz_check` solves on Sonnet, A145). A model asked
    whether its own drawing can be labelled says yes, and the one check that
    has to be independent would be the one that is not.
    """
    async def draw(specs, sources):
        from services.quiz_v2 import drawing

        return await drawing.resolve_all(
            specs, sources,
            draw_one=_draw_one(user_id, course_id),
            solve_blind=_solve_diagram(user_id, course_id),
            material_for=_material_for,
        )

    return draw


def _material_for(spec, sources) -> str:
    """The text §4.16 step 3 checks the labels against.

    The passages the item would have been written from — so "are these
    parts the course actually teaches" is asked of the same material the
    question would cite, not of the whole course.
    """
    source = sources.get(spec.concept_node_id)
    if source is None:
        return ""
    return " ".join(text for _chunk_id, text in grounding.passages_for(source))


def _draw_one(user_id: str, course_id):
    """One diagram from the drawing agent, or None.

    None for any failure, which `drawing` reads as a refusal rather than an
    error: a provider timeout and a model that returned nonsense both mean
    we have no diagram we can check, and §4.16 is fail-closed about that.
    """
    async def draw_one(spec, *, material="", parts=None, retry_reason=None):
        from agents.deps import SaplingDeps
        from agents.quiz_v2_diagram import as_payload, build_agent, draw_message
        from agents.usage import record_agent_usage

        deps = SaplingDeps(user_id=user_id, course_id=course_id, supabase=None,
                           request_id=f"quiz_v2_diagram:{spec.position}",
                           feature="quiz_v2_diagram")
        message = draw_message(
            spec.concept_name,
            parts=parts,
            passages=[("material", material)] if material else None,
            retry_reason=retry_reason,
        )
        try:
            result = await build_agent().run(message, deps=deps)
        except Exception:  # noqa: BLE001 - no diagram is a substituted type
            logger.warning("quiz_v2: drawing %s failed", spec.concept_name,
                           exc_info=True)
            return None
        record_agent_usage(
            result, feature="quiz_v2_diagram", task="quiz_v2_diagram",
            user_id=user_id, course_id=course_id,
        )
        return as_payload(result.output)

    return draw_one


def _solve_diagram(user_id: str, course_id):
    """§4.16 step 3's blind solve: the chips placed from the drawing alone.

    Hands over the shapes and the chips and nothing else. `None` on any
    failure — an unavailable solver is not a pass, the same rule A124 uses
    on a check item's key.
    """
    async def solve(drawn_spec, chips):
        from agents.deps import SaplingDeps
        from agents.quiz_v2_diagram_solve import (
            as_placement,
            build_agent,
            solve_message,
        )
        from agents.usage import record_agent_usage

        deps = SaplingDeps(user_id=user_id, course_id=course_id, supabase=None,
                           request_id="quiz_v2_diagram_solve",
                           feature="quiz_check")
        try:
            result = await build_agent().run(
                solve_message(drawn_spec, chips), deps=deps)
        except Exception:  # noqa: BLE001 - unavailable is not a pass
            logger.warning("quiz_v2: diagram blind solve unavailable",
                           exc_info=True)
            return None
        # The TASK is the slot it ran on — `quiz_check`, the independent
        # one (A145) — because that is what the cost rolls up by. The
        # feature says which of that slot's three callers this was.
        record_agent_usage(
            result, feature="quiz_v2_diagram_solve", task="quiz_check",
            user_id=user_id, course_id=course_id,
        )
        return as_placement(result.output)

    return solve


async def report(item_id: str, *, user_id: str, reason: str,
                 note: str | None = None) -> dict:
    """A reported problem, with the real void and the real ledger."""
    found = await asyncio.to_thread(store.get_item, item_id, user_id=user_id)
    if found is None:
        raise errors.item_not_found()
    course_id = (found.get("session") or {}).get("course_id")
    return await asyncio.to_thread(
        item_service.report,
        item_id,
        user_id=user_id,
        reason=reason,
        note=note,
        void_evidence=_void_evidence(user_id, course_id),
        record_report=_record_report(user_id, course_id),
    )


async def source_passages(item_id: str, *, user_id: str) -> dict:
    """The material a question was written from (spec §9.2's drawer).

    Scoped twice: `get_item` proves the session is the caller's, and the
    chunk ids come off that item rather than from the request — so nobody
    can ask for a passage by id and be shown one that was never theirs.

    Never the key. The item's `key_json` is not even read here, and the
    chunks are the ones already named on the public `source_json`.
    """
    found = await asyncio.to_thread(store.get_item, item_id, user_id=user_id)
    if found is None:
        raise errors.item_not_found()
    node_id = found.get("concept_node_id")
    named = await asyncio.to_thread(
        _named_concepts, user_id, [str(node_id)] if node_id else [])
    concept = named[0]["name"] if named else None
    return await asyncio.to_thread(passages.drawer_for, found, concept=concept)


def _concept_ids_of(blueprints: list | None) -> list[str]:
    """The concepts a twin session is about, from the paper itself.

    §6.8 does not ask the student to pick concepts — their exam already
    did — so the grounding and the gates still need to be told which ones
    they are working with.
    """
    if not blueprints:
        return []
    return list(dict.fromkeys(b.concept_node_id for b in blueprints if b.concept_node_id))


async def _twin_blueprints(user_id: str, set_id) -> list | None:
    """§6.8's blueprint rows, or None when this is an ordinary session.

    None and `[]` mean different things and the caller acts on both: None
    is "no set was named", `[]` is "a set was named and it has nothing to
    write from". Collapsing them would turn an empty set into a normal
    quiz about nothing in particular.
    """
    if not set_id:
        return None
    from services.quiz_v2 import sources

    found = await asyncio.to_thread(sources.read_set, str(set_id), user_id=user_id)
    names = await asyncio.to_thread(
        _named_concepts, user_id,
        [str(q.get("concept_node_id")) for q in found["questions"]
         if q.get("concept_node_id")],
    )
    by_id = {str(c["concept_id"]): str(c["name"]) for c in names}
    return [
        planner.Blueprint(
            id=str(q["id"]),
            position=int(q.get("position") or 0),
            type_key=str(q.get("type") or ""),
            concept_node_id=str(q.get("concept_node_id") or ""),
            concept_name=by_id.get(str(q.get("concept_node_id") or ""), ""),
            skill=str(q.get("skill") or ""),
            stem_summary=str(q.get("stem_summary") or ""),
            include=bool(q.get("include", True)),
        )
        for q in found["questions"]
    ]


# ── answering (§7) ──────────────────────────────────────────────────────────


async def answer(item_id: str, *, user_id: str, body: dict) -> dict:
    """One graded attempt, with the real writer and feed."""
    found = await asyncio.to_thread(store.get_item, item_id, user_id=user_id)
    if found is None:
        raise errors.item_not_found()
    course_id = (found.get("session") or {}).get("course_id")
    _check_version(found["session"], body.get("version"))
    answered = await asyncio.to_thread(
        item_service.answer,
        item_id,
        user_id=user_id,
        body=body,
        # Already read, above: handing it over saves the answer path a
        # second round trip and a second decrypt of the same payload.
        item=found,
        grade_with_ai=_grade_with_ai(user_id, course_id),
        commit_evidence=_commit_evidence(user_id, course_id),
        feed_misconceptions=_feed_misconceptions(user_id),
    )
    # §19.3.1: the answer is already recorded, so adapting what comes NEXT
    # cannot change what just happened. Failing here loses the adaptation,
    # never the answer.
    await asyncio.to_thread(_adapt_next, found, answered, user_id=user_id)
    answered["version"] = await asyncio.to_thread(
        _moved_on, found["session"], user_id=user_id)
    if _is_final_miss(body, answered):
        # §9.3: the retry round asks a NEW version of a missed question.
        # Started now, while the student carries on, so it is usually
        # written by the time they reach the retry intro.
        _launch(_write_spares(str(found["session_id"]), [found],
                              user_id=user_id, course_id=course_id))
    return answered


def _check_version(session: dict, sent) -> None:
    """Refuse a write from a tab the session has left behind (handoff §3.6).

    A client that sends no number is not checked: the number is how a tab
    says what it last saw, and one that never read it has nothing to be
    stale against.
    """
    if sent is None:
        return
    current = int(session.get("version") or 0)
    try:
        seen = int(sent)
    except (TypeError, ValueError):
        raise errors.stale(current) from None
    if seen != current:
        raise errors.stale(current)


def _moved_on(session: dict, *, user_id: str) -> int:
    """Count this answer or skip, and say what the session is at now.

    Never raises. The answer is recorded; a count that could not be
    written leaves both tabs on the old number, which is the state before
    this check existed.
    """
    current = int(session.get("version") or 0)
    try:
        return store.bump_version(
            str(session["id"]), user_id=user_id, seen=current)
    except Exception:  # noqa: BLE001 - see above
        logger.warning("quiz_v2: version not moved for %s", session.get("id"),
                       exc_info=True)
        return current


#: The largest draft kept, as JSON. A written answer stops at 2,000
#: characters and a drawing is a few hundred points; past this it is not a
#: draft of any question type.
MAX_DRAFT_BYTES = 32_000


def save_progress(session_id: str, *, user_id: str, body: dict) -> dict:
    """`PATCH /sessions/{id}/progress`: keep the answer being written.

    Saved every few seconds and when the tab is hidden, so a refresh or a
    Leave restores it (handoff §6.9, §9.2). One draft per session, for the
    question it names. A draft with nothing in it clears the stored one.
    """
    import json

    session = store.get_session(session_id, user_id=user_id)
    if session is None:
        raise errors.session_not_found()
    if session["status"] not in (store.IN_PROGRESS, store.RETRY):
        # Finished, left or not begun: there is no question being answered.
        return {"saved": False, "version": int(session.get("version") or 0)}
    _check_version(session, body.get("version"))
    draft = body.get("draft")
    item_id = str(body.get("item_id") or "")
    if not item_id or not isinstance(draft, dict) or not draft:
        store.save_draft(session_id, user_id=user_id, draft=None)
        return {"saved": False, "version": int(session.get("version") or 0)}
    if len(json.dumps(draft)) > MAX_DRAFT_BYTES:
        raise errors.answer_shape_invalid()
    store.save_draft(session_id, user_id=user_id, draft={
        "item_id": item_id,
        "draft": draft,
        "wager": body.get("wager") if isinstance(body.get("wager"), str) else None,
        "saved_at": datetime.now(UTC).isoformat(),
    })
    return {"saved": True, "version": int(session.get("version") or 0)}


def _is_final_miss(body: dict, answered: dict) -> bool:
    """A main-round question the student has finished and got wrong."""
    return (
        str(body.get("round") or store.MAIN) == store.MAIN
        and answered.get("outcome") == "wrong"
        and not answered.get("can_try_again")
    )


#: Spares being written right now, by the missed question's id, so the
#: retry intro waits for one already on its way instead of writing a second.
_SPARES: dict[str, asyncio.Task] = {}

#: How long the retry intro waits for the new versions (§9.3). The student
#: is looking at a screen; past this the misses still without one go to
#: Quick Reviews, which is where every miss went before spares existed.
SPARE_WAIT_S = 20.0


async def _write_spares(session_id: str, missed: list[dict], *,
                        user_id: str, course_id) -> None:
    """One new version per missed question, stored as spares. Never raises."""
    mine = asyncio.current_task()
    todo = [item for item in missed
            if spare_writer.can_spare(item) and str(item["id"]) not in _SPARES]
    for item in todo:
        if mine is not None:
            _SPARES[str(item["id"])] = mine
    try:
        if not todo:
            return
        names = {
            c["concept_id"]: c["name"]
            for c in await asyncio.to_thread(
                _named_concepts, user_id,
                list(dict.fromkeys(str(i["concept_node_id"]) for i in todo)))
        }
        concepts = [planner.ConceptNeed(node_id=node, name=name)
                    for node, name in names.items()]
        asked = await asyncio.to_thread(_recently_asked, user_id, concepts)
        recent = _hashes_of(asked)
        await spare_writer.write(
            session_id, [i for i in todo if str(i["concept_node_id"]) in names],
            names=names,
            write_batch=_write_batch(user_id, course_id, avoid=_stems_of(asked)),
            ground=_ground(user_id, course_id),
            gate=_gate(user_id, course_id, concepts),
            recent_hashes=recent,
        )
    except Exception:  # noqa: BLE001 - nobody is awaiting this task
        logger.warning("quiz_v2: spares for %s stopped", session_id, exc_info=True)
    finally:
        for item in todo:
            if _SPARES.get(str(item["id"])) is mine:
                _SPARES.pop(str(item["id"]), None)


async def _spares_ready(session_id: str, wanted: list[dict], *,
                        user_id: str, course_id) -> None:
    """Have a spare for each of these misses, or run out of time trying.

    Waits for the ones already being written, writes the rest, and gives
    up at `SPARE_WAIT_S`: the writing carries on, but the retry round is
    built from what exists.
    """
    have = await asyncio.to_thread(spare_writer.spare_positions, session_id)
    owed = spare_writer.missing(wanted, have)
    if not owed:
        return
    waiting = {_SPARES[str(i["id"])] for i in owed if str(i["id"]) in _SPARES}
    fresh = [i for i in owed if str(i["id"]) not in _SPARES]
    if fresh:
        task = asyncio.get_running_loop().create_task(
            _write_spares(session_id, fresh, user_id=user_id, course_id=course_id))
        _BUILDS.add(task)
        task.add_done_callback(_BUILDS.discard)
        waiting.add(task)
    # `wait`, not `wait_for`: a timeout must leave the writing running.
    await asyncio.wait(waiting, timeout=SPARE_WAIT_S)


def _adapt_next(found: dict, answered: dict, *, user_id: str) -> None:
    """Swap the next planned item for an easier or harder one (§19.3.1).

    Best effort by design. A session whose plan did not adapt is a slightly
    worse quiz; a session whose ANSWER failed because the adaptation did is
    a lost measurement, and the student would have to do it again.
    """
    from services.quiz_v2 import adaptivity

    try:
        if not answered.get("mastery", {}).get("moved"):
            # Nothing was measured, so there is no new verdict to act on.
            return
        session = found.get("session") or {}
        plan = (session.get("plan") or {}).get("slots") or []
        if not plan:
            return
        slots = [
            adaptivity.Slot(
                position=int(s.get("position") or 0),
                concept_node_id=str(s.get("concept_node_id") or ""),
                type_key=str(s.get("type") or "mc"),
                difficulty=str(s.get("difficulty") or "medium"),
                is_prereq_warmup=bool(s.get("is_prereq_warmup")),
            )
            for s in plan
        ]
        verdict = _band_verdict(user_id, found.get("concept_node_id"))
        if verdict is None:
            return
        position = int(found.get("position") or 0)
        nxt = adaptivity.next_slot_on(
            slots, str(found.get("concept_node_id") or ""), after=position)
        if nxt is None:
            return
        swap = adaptivity.decide(verdict, nxt)
        if swap.changed:
            logger.info("quiz_v2: adapted slot %s (%s)",
                        swap.slot.position if swap.slot else None, swap.reason)
    except Exception:  # noqa: BLE001 - never lose an answer to an adaptation
        logger.warning("quiz_v2: could not adapt the next item", exc_info=True)


def _band_verdict(user_id: str, node_id):
    """The loop's own band controller on this concept, after the answer."""
    if not node_id:
        return None
    from learning.policy import band_verdict

    states = _read_states(user_id, [str(node_id)])
    state = states.get(str(node_id))
    if state is None:
        return None
    return band_verdict(
        [],
        p_known=float(getattr(state, "p_known", 0.0) or 0.0),
        opps=int(getattr(state, "opps", 0) or 0),
        max_streak_unassisted=int(getattr(state, "max_streak_unassisted", 0) or 0),
    )


def _grade_with_ai(user_id: str, course_id):
    """Spec §5.3: the rubric grader finishes what the parsers could not.

    It is shown the rubric and the student's answer, never the student's
    opinion of their answer (invariant 8: student words never steer the
    grader).
    """
    def finish(found, key, answer_body, provisional):
        from services.quiz_v2.grading.ai import finish_grade

        return finish_grade(
            found, key, answer_body, provisional,
            user_id=user_id, course_id=course_id,
        )

    return finish


# ── the rest of the surface ─────────────────────────────────────────────────


def _session_concept_ids(items: list) -> list[str]:
    """The concepts a session asks about, in the order it asks about them.

    Ordered rather than sorted because this list is read out loud on the
    preview screen: a student who chose Recursion first should see it first,
    not wherever the alphabet puts it.
    """
    seen: dict[str, None] = {}
    for item in items:
        node_id = item.get("concept_node_id")
        if node_id:
            seen.setdefault(str(node_id), None)
    return list(seen)


def _view_concept_ids(rendered: dict) -> list[str]:
    """A session's concepts, including the ones not written about yet.

    The questions arrive one at a time, and Session start is drawn from the
    plan before any of them exists. Naming only the concepts that already
    have a question would make its focus list grow while the student read
    it. The plan's order comes first: it is the order they were chosen in.
    """
    planned = [str(c) for c in
               ((rendered.get("session") or {}).get("plan") or {}).get("concepts")
               or [] if c]
    seen = dict.fromkeys([*planned, *_session_concept_ids(rendered["items"])])
    return list(seen)


def _named_concepts(user_id: str, node_ids: list[str]) -> list[dict]:
    """Name and current mastery for a session's concepts.

    An item carries a node id and nothing else — §3.2 keeps text out of the
    item rows on purpose — so without this the preview and the summary would
    have to show a student `rich-node-cs-recursion`. The graph is the one
    place a concept's own name lives, and `shown_mastery` is the one number
    the app is allowed to display (Q10).

    A concept that is no longer on the student's graph is DROPPED rather
    than named from the session: a deleted course's node has no mastery to
    report, and inventing a row for it would put a number next to a concept
    the learner model no longer knows.
    """
    from learning.shown_mastery import shown_mastery
    from services.graph_service import get_graph

    if not node_ids:
        return []
    graph = get_graph(user_id) or {}
    nodes = {str(n["id"]): n for n in (graph.get("nodes") or []) if n.get("id")}
    known = [node_id for node_id in node_ids if node_id in nodes]
    states = _read_states(user_id, known)
    return [
        {
            "concept_id": node_id,
            "name": str(nodes[node_id].get("concept_name") or ""),
            "mastery": shown_mastery(states.get(node_id)),
        }
        for node_id in known
    ]


async def session_view(session_id: str, *, user_id: str) -> dict:
    """Spec §7 `GET /sessions/{id}`, plus the names its screens need.

    The names ride ALONGSIDE the session rather than inside its items, so
    the item rows stay what §3.2 says they are. They are also the only part
    of this payload that may fail without the screen failing: a quiz whose
    focus list is short still asks its questions, so a graph read that
    throws costs the preview a section rather than costing the student
    their session.
    """
    rendered = await asyncio.to_thread(
        session_service.render, session_id, user_id=user_id)
    try:
        rendered["concepts"] = await asyncio.to_thread(
            _named_concepts, user_id, _view_concept_ids(rendered))
    except Exception:  # noqa: BLE001 - a nameless focus list, never a 500
        logger.warning("quiz_v2: concept names unavailable", exc_info=True)
        rendered["concepts"] = []
    # The student's own settings ride with the session, so the Skip key
    # knows whether it is locked without a request of its own.
    rendered["prefs"] = await asyncio.to_thread(prefs.read, user_id)
    if (rendered.get("session") or {}).get("status") == store.COMPLETED:
        # A finished session is opened to read its summary.
        rendered["items"] = _with_retry_answers(
            rendered["items"],
            await asyncio.to_thread(_retry_answers, session_id))
    # Last, and on the way out only: a question the student can still earn
    # credit on leaves without its explanation or its marks (invariant 6).
    rendered["items"] = reveal.items_for_client(
        rendered["items"], rendered.get("session"))
    return rendered


def skip(item_id: str, *, user_id: str, hints_taken: int, last_position: int,
         version=None) -> dict:
    """Skip, under the student's own "Hints and skip" setting (handoff §6.5).

    Read here, at the press, and not when the session was built: a student
    who changes the setting mid-quiz has changed this quiz.
    """
    found = store.get_item(item_id, user_id=user_id)
    if found is None:
        raise errors.item_not_found()
    _check_version(found["session"], version)
    skipped = item_service.skip(
        item_id, user_id=user_id, hints_taken=hints_taken,
        last_position=last_position, anytime=prefs.skip_anytime(user_id),
    )
    return {**skipped, "version": _moved_on(found["session"], user_id=user_id)}


def _resume_details(user_id: str, session_id: str) -> dict:
    """What the hub's resume card says beyond the session row itself.

    The row knows the quiz's length but not how far in the student got, and
    it knows node ids but not names — which are the two facts the card is
    for. "Question 9 of 12, Recursion" is a decision a student can make at a
    glance; a session id is not.
    """
    items = store.session_items(session_id)
    answers = store.responses_for([str(item["id"]) for item in items])
    return {
        "progress": {
            "answered": sum(1 for i in items if answers.get(str(i["id"]))),
            "total": len(items),
        },
        "concepts": _named_concepts(user_id, _session_concept_ids(items)),
    }


async def resume(*, user_id: str, course_id) -> dict:
    """Spec §9.6: the newest session the student can walk back into.

    `plan_json` is dropped on the way out. It is the session's ciphertext
    and the card has no use for it — sending a column the browser cannot
    read and must not need is how a payload grows a dependency nobody
    intended.
    """
    found = await asyncio.to_thread(
        session_service.resumable, user_id, course_id=course_id)
    if not found:
        return {"session": None}
    session = {key: value for key, value in found.items() if key != "plan_json"}
    try:
        details = await asyncio.to_thread(
            _resume_details, user_id, str(found["id"]))
    except Exception:  # noqa: BLE001 - a plainer card, never a broken hub
        logger.warning("quiz_v2: resume details unavailable", exc_info=True)
        details = {"progress": {"answered": 0, "total": 0}, "concepts": []}
    return {"session": session, **details}


def _units_for(user_id: str, course_id) -> dict[str, dict]:
    """Which unit each concept belongs to, and which exams cover it.

    Read from the course outline the Study hub's roadmap already groups by,
    so a shelf in the Quiz Builder is the SAME shelf the student knows from
    the roadmap. A second grouping of the same concepts — alphabetical, or
    by mastery — would be a second mental model of one course.

    Best effort by design. A course with no outline yet still has concepts
    worth quizzing, and they come back under one unnamed shelf rather than
    not at all.
    """
    if not course_id:
        return {}
    try:
        from services.topic_checklist_service import get_checklist

        checklist = get_checklist(user_id, course_id)
    except Exception:  # noqa: BLE001 - one shelf is a worse screen, not a broken one
        logger.warning("quiz_v2: course outline unavailable", exc_info=True)
        return {}
    by_id = {str(t.get("id")): t for t in (checklist.get("topics") or [])}
    out: dict[str, dict] = {}
    for topic in by_id.values():
        node_id = topic.get("node_id")
        if not node_id:
            continue
        parent = by_id.get(str(topic.get("parent_id") or ""))
        out[str(node_id)] = {
            "unit": str((parent or topic).get("name") or ""),
            "exams": [
                str(a.get("title") or "")
                for a in (topic.get("assessments") or [])
                if a.get("title")
            ],
        }
    return out


def _setup_tiles(user_id: str, course_id, chosen: list) -> list[dict]:
    """Every concept the student could quiz on, as the picker draws them.

    The WHOLE course, not the three the planner would fall back to: this
    feeds the Builder, whose entire job is browsing. `need` orders them, so
    the first shelf a student sees is the one the learner model would have
    chosen for them anyway.
    """
    everything, _course = _concept_needs(
        user_id, course_id, [], fallback=False)
    units = _units_for(user_id, course_id)
    by_id = {c.node_id: c for c in everything}
    tiles = [
        {
            "concept_id": c.node_id,
            "name": c.name,
            "mastery": c.mastery,
            "stale": c.stale,
            "need": c.need,
            # §16.4's flag on a tile: a concept the student has a logged
            # mix-up on. The planner already knows; the picker should say
            # so, because "Weak point" is the single most useful reason to
            # choose a concept.
            "misconception": c.has_misconception,
            "unit": units.get(c.node_id, {}).get("unit", ""),
            "exams": units.get(c.node_id, {}).get("exams", []),
        }
        for c in by_id.values()
    ]
    tiles.sort(key=lambda t: -t["need"])
    return tiles


async def reviews(*, user_id: str, course_id) -> dict:
    """§16's quick reviews: what is due to be tested again.

    Reads the same concept needs the picker does — `stale` on a
    `ConceptNeed` IS `reviews.is_due_state` — so "due" is decided in one place
    and the review card and the Builder's tiles can never disagree.
    """
    return await asyncio.to_thread(_reviews_plan, user_id, course_id)


def _reviews_plan(user_id: str, course_id) -> dict:
    from services.quiz_v2 import reviews as review_rules

    concepts, found = _concept_needs(user_id, course_id, [], fallback=False)
    states = _read_states(user_id, [c.node_id for c in concepts])
    return {**review_rules.plan(concepts, states), "course_id": found}


async def setup(*, user_id: str, course_id, concepts: list, entry) -> dict:
    """Spec §7 `GET /setup`: the tiles, read from the learner model.

    `chosen` echoes what the link asked for, so Setup can show those cards
    and the Builder can show them ticked without either having to re-parse
    the URL it was reached by.
    """
    tiles = await asyncio.to_thread(_setup_tiles, user_id, course_id, concepts)
    return {
        "concepts": tiles,
        "chosen": [c for c in concepts if any(t["concept_id"] == c for t in tiles)],
        "presets": catalog.config_payload()["presets"],
        "lengths": catalog.config_payload()["lengths"],
        "entry": entry,
    }


#: A concept is a "Weak point" on the retry intro below this shown mastery:
#: the Struggling tier.
WEAK_BELOW = 0.30


async def retry(session_id: str, *, user_id: str) -> dict:
    """Spec §9.3: up to five missed items, the rest to the review queue."""
    rendered = await asyncio.to_thread(
        session_service.render, session_id, user_id=user_id)
    if (rendered.get("session") or {}).get("status") not in (store.IN_PROGRESS, store.RETRY):
        # A finished, left, failed or unstarted quiz has no retry round to open.
        raise errors.session_closed()
    wrong = [
        item for item in rendered["items"]
        if item.get("responses") and item["responses"][-1].get("outcome") == "wrong"
    ]
    known = await asyncio.to_thread(_known_concepts, user_id, wrong)
    missed = [
        retry_rules.Missed(
            item_id=str(item["id"]),
            concept_node_id=item.get("concept_node_id") or "",
            type_key=str(item["type"]),
            wager=str((item["responses"][-1] or {}).get("wager") or ""),
            mastery=float((known.get(str(item.get("concept_node_id"))) or {})
                          .get("mastery", 0.5)),
        )
        for item in wrong
    ]
    plan = retry_rules.plan_retry(missed)
    # The new versions these misses need, written now if they are not
    # already (most were started when the miss happened).
    by_item = {str(item["id"]): item for item in wrong}
    await _spares_ready(
        session_id, [by_item[m.item_id] for m in plan.retry],
        user_id=user_id, course_id=(rendered.get("session") or {}).get("course_id"))
    # §9.3 / A164: the round serves ISOMORPHS, not the items that were
    # missed. Re-serving a missed item is a memory test — the student has
    # seen its key, so the second answer measures how well they read the
    # feedback — and a revealed item is never evidence, which would make the
    # round worth nothing.
    pool = await asyncio.to_thread(store.session_items, session_id, spares=True)
    spares = _spares_for(rendered, pool, plan.retry)
    # The SPARE's row, not its id. A spare is not in the main round's item
    # list, so a client that was handed ids would have nothing to look them
    # up in — and a second fetch at the retry intro is the wait §9.3 wrote
    # the spares in advance to avoid.
    by_spare_id = {str(row["id"]): row for row in pool}
    served = [
        by_spare_id[spares[m.item_id].item_id]
        for m in plan.retry
        if m.item_id in spares and spares[m.item_id].item_id in by_spare_id
    ]
    # A miss with no isomorph goes to the review queue instead of being
    # re-served: better than serving a question that cannot be evidence.
    unmatched = [m for m in plan.retry if m.item_id not in spares]

    await asyncio.to_thread(
        store.update_session, session_id, user_id=user_id, status=store.RETRY,
        only_if_status=(store.IN_PROGRESS, store.RETRY))
    in_round = [m for m in plan.retry if m.item_id in spares
                and spares[m.item_id].item_id in by_spare_id]
    return {
        # Spares are new questions: not answered, so no explanation yet.
        "items": reveal.items_for_client(served, None),
        # The intro lists what is about to be fixed: the questions the
        # student MISSED, in the round's order, each with why it was picked
        # (handoff §6.7).
        "missed": [_missed_row(by_item[m.item_id], m, known) for m in in_round],
        # "N more questions saved to your Quick Review": questions, where
        # `saved_to_quick_review` below counts their concepts.
        "more_saved": len(missed) - len(in_round),
        # §9.3: the rest are NOT a second list. Their concepts already carry
        # the wrong observation, so FSRS makes them due and the review queue
        # serves them; the intro counts concepts, which is what the student
        # will actually meet there.
        "saved_to_quick_review": len(
            {m.concept_node_id for m in [*plan.to_review_queue, *unmatched]
             if m.concept_node_id}
        ),
    }


def _known_concepts(user_id: str, items: list[dict]) -> dict[str, dict]:
    """Name and shown mastery of each item's concept. Empty on a failed
    read: the retry round is then scored on the default, not refused."""
    ids = list(dict.fromkeys(
        str(i["concept_node_id"]) for i in items if i.get("concept_node_id")))
    try:
        return {str(c["concept_id"]): c for c in _named_concepts(user_id, ids)}
    except Exception:  # noqa: BLE001 - names and a reason chip, not the round
        logger.warning("quiz_v2: retry concepts unavailable", exc_info=True)
        return {}


def _missed_row(item: dict, miss, known: dict[str, dict]) -> dict:
    """One line of the retry intro (handoff §6.7)."""
    concept = known.get(str(item.get("concept_node_id"))) or {}
    if miss.wager in ("fairly", "certain"):
        reason = "sure"
    elif float(concept.get("mastery", 1.0)) < WEAK_BELOW:
        reason = "weak"
    else:
        reason = None
    return {
        "item_id": str(item["id"]),
        "concept": str(concept.get("name") or ""),
        "prompt": str((item.get("payload") or {}).get("prompt") or ""),
        "type": str(item["type"]),
        "reason": reason,
    }


def _spares_for(rendered: dict, pool_rows: list[dict], missed: list) -> dict:
    """One isomorph per miss, from the session's stored spares (§9.3).

    A miss takes the spare that was written FOR it first (`spares`: its
    own position plus the base). That is the one checked against its
    question, and the one whose answer the summary lists on it; matching
    on shape alone could hand two misses of one concept and type each
    other's. Anything left is matched on concept, type and difficulty,
    which is all an older session's spares can be matched on.

    They are read from the store rather than taken from the rendered list,
    which holds the MAIN round only: the main round's own items are either
    answered (and revealed, so never evidence again) or skipped (and owed
    to the student as themselves, not as a stand-in for something else).
    """
    from services.quiz_v2 import isomorphs

    pool = [
        isomorphs.Spare(
            item_id=str(i["id"]),
            concept_node_id=str(i.get("concept_node_id") or ""),
            type_key=str(i["type"]),
            difficulty=str(i.get("difficulty") or "medium"),
            question_hash=str(i.get("question_hash") or ""),
            group_id=i.get("group_id"),
        )
        for i in pool_rows
    ]
    if not pool:
        return {}
    by_id = {str(i["id"]): i for i in rendered["items"]}
    wanted = [
        isomorphs.Missed(
            item_id=m.item_id,
            concept_node_id=m.concept_node_id,
            type_key=m.type_key,
            difficulty=str((by_id.get(m.item_id) or {}).get("difficulty") or "medium"),
            question_hash=str((by_id.get(m.item_id) or {}).get("question_hash") or ""),
            group_id=(by_id.get(m.item_id) or {}).get("group_id"),
        )
        for m in missed
    ]
    by_spare_id = {spare.item_id: spare for spare in pool}
    at = {int(row["position"]): str(row["id"]) for row in pool_rows
          if row.get("position") is not None}
    own = {}
    for miss in missed:
        original = by_id.get(miss.item_id)
        spare_id = at.get(spare_writer.position_for(original)) if original else None
        if spare_id:
            own[miss.item_id] = by_spare_id[spare_id]
    taken = {spare.item_id for spare in own.values()}
    rest = isomorphs.assign(
        [w for w in wanted if w.item_id not in own],
        [spare for spare in pool if spare.item_id not in taken])
    return {**own, **rest}


async def complete(session_id: str, *, user_id: str) -> dict:
    """Spec §7: finalise and hand back the summary."""
    rendered = await asyncio.to_thread(
        session_service.render, session_id, user_id=user_id)
    retried = await asyncio.to_thread(_retry_answers, session_id)
    session = await asyncio.to_thread(
        session_service.complete, session_id, user_id=user_id)
    answered = [i for i in rendered["items"] if i.get("responses")]
    correct = sum(
        1 for i in answered if i["responses"][-1].get("outcome") == "correct")
    concepts = await asyncio.to_thread(
        _named_concepts, user_id, _session_concept_ids(rendered["items"]))
    merged = _with_retry_answers(rendered["items"], retried)
    await asyncio.to_thread(
        _keep_hub_delta, session, merged, concepts, user_id=user_id)
    if session.get("draft"):
        # Nothing is being written any more; a half-written answer is not
        # kept past the quiz it belonged to.
        await asyncio.to_thread(
            store.save_draft, session_id, user_id=user_id, draft=None)
    return {
        "session": session,
        "score": {"correct": correct, "answered": len(answered),
                  "total": len(rendered["items"])},
        "concepts": concepts,
        "handoffs": _summary_handoffs(session, rendered["items"], concepts),
        # Last, after everything above has read the main round's answers
        # as the last ones: the summary draws each question with what
        # happened to it in BOTH rounds.
        "items": reveal.items_for_client(merged, session),
    }


def _keep_hub_delta(session: dict, items: list[dict], concepts: list[dict],
                    *, user_id: str) -> None:
    """Record what this quiz changed, once, when it ends (handoff §8.6).

    Once: `complete` is claim-once and answers a second call with the
    stored row, and a second snapshot taken later would record a later
    mastery as this quiz's doing. Never raises: without a snapshot the
    hub's update is computed from the plan, and the session still ends.
    """
    if session.get("hub_delta_json"):
        return
    try:
        store.update_session(
            str(session["id"]), user_id=user_id,
            hub_delta_json=hub_rules.snapshot(session, items, concepts))
    except Exception:  # noqa: BLE001 - see above
        logger.warning("quiz_v2: hub delta not recorded for %s", session.get("id"),
                       exc_info=True)


async def hub_delta(session_id: str, *, user_id: str, tz_offset_min: int = 0) -> dict:
    """`GET /sessions/{id}/hub-delta`: what the hub plays after this quiz.

    Only for a finished session: there is nothing to play for a quiz still
    being taken, and the same 404 as a session that is not theirs keeps
    the two indistinguishable.
    """
    rendered = await asyncio.to_thread(
        session_service.render, session_id, user_id=user_id)
    session = rendered["session"]
    if session.get("status") != store.COMPLETED:
        raise errors.session_not_found()
    items = _with_retry_answers(
        rendered["items"], await asyncio.to_thread(_retry_answers, session_id))
    concepts = await asyncio.to_thread(
        _known_concepts, user_id, rendered["items"])
    if not session.get("hub_delta_json"):
        # A session finished before snapshots were kept: the best that can
        # be said is the plan's starting values against mastery now.
        session = {**session, "hub_delta_json": hub_rules.snapshot(
            session, items, list(concepts.values()))}
    today, counted = await asyncio.to_thread(
        _today_minutes, user_id, session, tz_offset_min)
    return hub_rules.view(
        session, items,
        names={cid: str(c.get("name") or "") for cid, c in concepts.items()},
        today_minutes=today, counted_today=counted)


def _today_minutes(user_id: str, session: dict,
                   tz_offset_min: int) -> tuple[int | None, bool]:
    """The hub's minutes for the student's today, and whether this quiz
    ended on that day. `(None, False)` when the read fails: the update
    then leaves the daily goal where it is."""
    from services.study import get_daily, local_date

    try:
        daily = get_daily(user_id, tz_offset_min)
        today = next((d for d in daily["days"] if d["date"] == daily["today"]), None)
        ended = hub_rules.parse_ts(session.get("completed_at"))
        counted = bool(
            ended and local_date(ended, tz_offset_min).isoformat() == daily["today"])
        return (int(today["minutes"]) if today else 0), counted
    except Exception:  # noqa: BLE001 - the concepts still move
        logger.warning("quiz_v2: today's minutes unavailable", exc_info=True)
        return None, False


async def hub_delta_seen(session_id: str, *, user_id: str) -> dict:
    """`POST /sessions/{id}/hub-delta/seen`: the update has been played."""
    def mark() -> None:
        session = store.get_session(session_id, user_id=user_id)
        if session is None or session.get("status") != store.COMPLETED:
            raise errors.session_not_found()
        if not session.get("hub_seen_at"):
            store.update_session(
                session_id, user_id=user_id,
                hub_seen_at=datetime.now(UTC).isoformat())

    await asyncio.to_thread(mark)
    return {"seen": True}


def _retry_answers(session_id: str) -> dict[str, list[dict]]:
    """The retry round's answers, by the spare they were given to.

    Each is keyed twice over in the value: the spare's own position says
    which question it stood in for (`spares.position_for`). Empty on a
    failed read: a summary without its retry squares, never a 500.
    """
    try:
        rows = store.session_items(session_id, spares=True)
        answers = store.responses_for([str(row["id"]) for row in rows])
        return {
            str(int(row["position"]) - spare_writer.SPARE_POSITION_BASE):
                answers[str(row["id"])]
            for row in rows if answers.get(str(row["id"]))
        }
    except Exception:  # noqa: BLE001 - see above
        logger.warning("quiz_v2: retry answers unavailable for %s", session_id,
                       exc_info=True)
        return {}


def _with_retry_answers(items: list[dict],
                        retried: dict[str, list[dict]]) -> list[dict]:
    """Each main-round question with its retry answers after its own.

    The retry round asks a new version, so its answer is recorded against
    that version's row. The summary is about the question the student
    missed: "2 fixed on retry" is a fact about it, not about a row they
    never saw listed.
    """
    return [
        {**item, "responses": [*(item.get("responses") or []),
                               *retried.get(str(item.get("position")), [])]}
        for item in items
    ]


def _summary_handoffs(session: dict, items: list[dict],
                      concepts: list[dict]) -> list[dict]:
    """§19.3.6: the exits this result earns, as the summary's "What next".

    Both halves of this have existed since Phase 2 — `handoffs.for_summary`
    decides them, `learningHandoffs.quizSummaryCtas` gives them labels —
    and nothing called either, so the summary ended at "Back to study hub"
    whatever had just happened. A student who has only now found out which
    concept they are weakest on is the one person in the product with a
    clear next step, and they were the one person not offered it.

    Never raises: the exits are the LAST section of a screen whose job was
    done by the time it drew. A graph read that throws costs a suggestion,
    not the student's summary.
    """
    try:
        from services.quiz_v2 import handoffs

        before = ((session.get("plan") or {}).get("mastery") or {})
        missed, wrong_concept = {}, {}
        for item in items:
            node_id = str(item.get("concept_node_id") or "")
            responses = item.get("responses") or []
            if not node_id or not responses:
                continue
            last = responses[-1]
            if last.get("outcome") in ("correct", "self"):
                continue
            missed.setdefault(node_id, str(item.get("id") or "")) 
            feedback = last.get("feedback") or {}
            if feedback.get("misconception"):
                wrong_concept.setdefault(node_id, str(feedback["misconception"]))

        results = [
            handoffs.ConceptResult(
                node_id=str(row.get("node_id") or ""),
                name=str(row.get("name") or ""),
                before=float(before.get(str(row.get("node_id")), 0.0)),
                after=float(row.get("mastery") or 0.0),
                misconception=wrong_concept.get(str(row.get("node_id"))),
                missed_item_id=missed.get(str(row.get("node_id"))),
            )
            for row in concepts
            if row.get("node_id")
        ]
        # `moved` is §8.2's question — did ANY of this become evidence — and
        # a meter that did not move is how the summary can tell. Offering a
        # next step off a number the quiz never measured would be acting on
        # something we do not have.
        moved = any(abs(r.delta) > 0 for r in results)
        return [
            {
                "key": exit_.key,
                "concept_id": exit_.concept_id,
                "concept_name": exit_.concept_name,
                "course_id": exit_.course_id,
                "isomorph_of": exit_.isomorph_of,
                "confront": exit_.confront,
            }
            for exit_ in handoffs.for_summary(
                results, course_id=session.get("course_id"), moved=moved)
        ]
    except Exception:  # noqa: BLE001 - a summary without exits, never a 500
        logger.warning("quiz_v2: summary handoffs unavailable", exc_info=True)
        return []


#: `GET /history`: how far back it reads, and the most it lists.
HISTORY_DAYS = 365
HISTORY_MAX = 50


async def history(*, user_id: str, course_id, limit: int) -> dict:
    """Spec §7: the student's FINISHED quizzes, newest first.

    Each row is the snapshot taken when the quiz ended (`hub_delta`): its
    score, and each concept's answers and mastery before and after. Nothing
    is read per session, and nothing is worked out here: a session that
    ended before the snapshot kept a number sends None for it.

    The rows are built, not passed through. This used to hand back the
    Resume card's read as it came — unfinished sessions only, each with its
    sealed `plan_json` — so a finished quiz was listed nowhere.
    """
    return {"sessions": await asyncio.to_thread(
        _history_rows, user_id, course_id, limit)}


def _history_rows(user_id: str, course_id, limit: int) -> list[dict]:
    since = (datetime.now(UTC) - timedelta(days=HISTORY_DAYS)).isoformat()
    rows = store.completed_sessions(
        user_id, course_id=course_id, since_iso=since,
        limit=max(1, min(int(limit), HISTORY_MAX)))
    names = _history_names(user_id, rows)
    return [hub_rules.history_row(row, names) for row in rows]


def _history_names(user_id: str, rows: list[dict]) -> dict[str, str]:
    """The name of each concept on the student's graph, in one read.

    Skipped when no row names a concept. Empty on a failed read: the list
    then has ids without names, which is a plainer row and not a 500.
    """
    if not any(hub_rules.history_concept_ids(row) for row in rows):
        return {}
    try:
        from services.graph_service import get_graph

        graph = get_graph(user_id) or {}
        return {str(n["id"]): str(n.get("concept_name") or "")
                for n in (graph.get("nodes") or []) if n.get("id")}
    except Exception:  # noqa: BLE001 - see above
        logger.warning("quiz_v2: history concept names unavailable", exc_info=True)
        return {}


async def history_detail(session_id: str, *, user_id: str) -> dict:
    """One past session with its keys revealed.

    Revealed because the session is over and every item has been answered —
    invariant 6 is about withholding until earned, not forever.
    """
    rendered = await asyncio.to_thread(
        session_service.render, session_id, user_id=user_id)
    # A key only for a question that is over. "Answered" was the rule, and a
    # first attempt that can be tried again is answered: asking for this
    # page mid-quiz handed over the key the answer response had held back.
    session = rendered.get("session")
    answered = [str(i["id"]) for i in rendered["items"]
                if i.get("responses") and not reveal.is_open(i, session)]
    # ONE read for every key, not one per question: a twenty-item session
    # was twenty round trips.
    keys = await asyncio.to_thread(store.item_keys, answered)
    for item in rendered["items"]:
        found = keys.get(str(item["id"]))
        if found is not None:
            item["key"] = found
    rendered["items"] = reveal.items_for_client(rendered["items"], session)
    return rendered


async def dialogue(item_id: str, *, user_id: str, text: str,
                   transcript=None) -> dict:
    """Spec §4.15: one turn, up to six. Never evidence."""
    from services.quiz_v2.dialogue import take_turn

    return await asyncio.to_thread(
        take_turn, item_id, user_id=user_id, text=text, transcript=transcript,
        reply_with=_dialogue_reply(user_id),
    )


def _dialogue_reply(user_id: str):
    """The classmate's reply, from its own agent.

    Wired here rather than inside `dialogue.py` so that module stays
    testable without a model, and so the one place the character meets the
    item's key is visible beside the rest of the wiring.
    """
    def reply(found, text: str, transcript: list[dict]) -> str:
        return _character_turn(found, text, transcript, user_id=user_id)

    return reply


def _character_turn(found: dict, text: str, transcript: list[dict], *,
                    user_id: str) -> str:
    """One in-character reply (handoff §9.1: "a turn agent seeded with the
    question's misconception that must never state the answer").

    The character is given who it is, its opening line and the belief it
    wrongly holds. It is never given the model answer or the rubric. The
    reply is then checked against the model answer anyway, because a model
    told not to explain something it can work out will sometimes explain
    it: a reply that gives the answer away is replaced by a line that says
    the classmate is still confused.

    Never raises. A provider failure is an empty reply, which the client
    reads as "nothing came back": the student's turn stands and they can
    still give their answer. The turns were never evidence.
    """
    from agents import quiz_v2_dialogue as classmate
    from agents._run import run_agent_sync
    from agents.deps import SaplingDeps
    from agents.usage import record_agent_usage

    payload = found.get("payload") or {}
    try:
        key = store.item_key(str(found["id"]))
        message = classmate.turn_message(
            persona=str(payload.get("persona") or "A classmate"),
            opening=str(payload.get("opening") or ""),
            belief=str(key.get("held_belief") or ""),
            transcript=transcript,
            text=text,
        )
        deps = SaplingDeps(user_id=user_id, course_id=None, supabase=None,
                           request_id=f"quiz_v2_dialogue:{found['id']}",
                           feature="quiz_v2_dialogue")
        result = run_agent_sync(classmate.build_agent().run(message, deps=deps))
        record_agent_usage(result, feature="quiz_v2_dialogue",
                           task="quiz_v2_dialogue", user_id=user_id, course_id=None)
        said = classmate.clip(result.output)
    except Exception:  # noqa: BLE001 - a turn is never worth failing the item
        logger.warning("quiz_v2: no dialogue reply for %s", found.get("id"),
                       exc_info=True)
        return ""
    if not said or _gives_it_away(said, str(key.get("model_answer") or "")):
        return classmate.STILL_CONFUSED
    return said


def _gives_it_away(reply: str, model_answer: str) -> bool:
    """Whether the classmate's line states the answer (invariant 6).

    The loop's own leak detector, at the first rung: the strictest reading,
    since a classmate is not a hint and is owed none of a hint's licence.
    A detector that fails is read as a leak, so the fallback line is said.
    """
    if not model_answer.strip():
        return False
    try:
        from learning import leak  # PKG-06: lazy, as in hints.py
        from learning.ladder import Rung

        return bool(leak.detect_leak(
            reference=model_answer, emitted=reply, rung=Rung(1),
            final_answer=model_answer,
        ).leaked)
    except Exception:  # noqa: BLE001 - unsure is treated as leaked
        logger.warning("quiz_v2: dialogue leak check failed", exc_info=True)
        return True


async def create_source_set(*, user_id: str, body: dict) -> dict:
    """Spec §6.8: open the set, then read each document into blueprint rows.

    The read is awaited rather than backgrounded. A student is looking at
    the Blueprint screen now, and a set that answered `reading` and then
    filled in silently would need a poll the screen does not have — the
    whole flow is "pick files, see what was on them".
    """
    from services.quiz_v2.sources import create_set

    opened = await asyncio.to_thread(create_set, user_id=user_id, body=body)
    questions = await _read_blueprints(
        opened["document_ids"], kind=opened["kind"],
        user_id=user_id, course_id=body.get("course_id"),
    )
    questions = await asyncio.to_thread(_with_concept_ids, user_id, questions)
    await asyncio.to_thread(_store_blueprints, opened["id"], questions)
    # Answered in the shape every other source-set read answers in, so the
    # screen has one thing to hold: the stored set, not a count.
    return await _source_set_view(opened["id"], user_id=user_id)


def _with_concept_ids(user_id: str, questions: list[dict]) -> list[dict]:
    """Tie each question's concept NAME to a node on the student's graph.

    The blueprint agent names the concept in the course's own words and the
    table stores a node id, so without this the column was always empty: the
    screen could not say what a question was about and the twin planner had
    no concept to ground on. A name that matches no node is left unset
    rather than guessed, and the row keeps its skill.
    """
    if not questions:
        return questions
    try:
        from services.graph_service import get_graph

        nodes = (get_graph(user_id) or {}).get("nodes") or []
    except Exception:  # noqa: BLE001 - unnamed concepts, not a failed read
        logger.warning("quiz_v2: graph unavailable for blueprint concepts",
                       exc_info=True)
        return questions
    by_name: dict[str, str] = {}
    for node in nodes:
        name = str(node.get("concept_name") or "").strip().casefold()
        if name and node.get("id"):
            by_name.setdefault(name, str(node["id"]))
    return [
        {**q, "concept_node_id": by_name.get(
            str(q.get("concept") or "").strip().casefold())}
        for q in questions
    ]


def _store_blueprints(set_id: str, questions: list[dict]) -> int:
    from services.quiz_v2.sources import mark_failed, save_blueprints

    if not questions:
        mark_failed(set_id)
        return 0
    return save_blueprints(set_id, questions)


async def _read_blueprints(
    document_ids: list[str], *, kind: str, user_id: str, course_id,
) -> list[dict]:
    """Every question on every document in the set (§6.8).

    One model call per DOCUMENT rather than per set: an exam and a homework
    sheet are different papers, and concatenating them would make the
    blueprint's question numbers meaningless.

    A document that fails to read is skipped rather than failing the set —
    three files of which two are readable is a usable blueprint, and a
    student would rather have it than an error.
    """
    from agents.deps import SaplingDeps
    from agents.quiz_v2_blueprint import (
        build_agent,
        clip,
        looks_broken,
        origin_label,
        read_message,
    )
    from agents.usage import record_agent_usage
    from services.quiz_v2 import sources

    documents = await asyncio.to_thread(sources.read_documents, document_ids)
    concepts = await asyncio.to_thread(_course_concept_names, user_id, course_id)
    agent = build_agent()
    deps = SaplingDeps(user_id=user_id, course_id=course_id, supabase=None,
                       request_id="quiz_v2_blueprint", feature="quiz_v2_blueprint")

    async def read(doc_id, title, text):
        """One document's questions, or None. Read again, once, when the
        model's output came back broken: that read is valid to the schema
        and has lost most of the paper."""
        message = read_message(text, kind=kind, title=title, concepts=concepts)
        for _attempt in range(BLUEPRINT_READS):
            try:
                result = await agent.run(message, deps=deps)
            except Exception:  # noqa: BLE001 - a readable file still makes a set
                logger.warning("quiz_v2: could not read %s into a blueprint",
                               doc_id, exc_info=True)
                return None
            record_agent_usage(result, feature="quiz_v2_blueprint",
                               task="quiz_v2_blueprint", user_id=user_id,
                               course_id=course_id)
            if not looks_broken(result.output):
                return clip(result.output).questions
            logger.warning("quiz_v2: the blueprint read of %s came back broken",
                           doc_id)
        return None

    out: list[dict] = []
    for doc_id, title, text in documents:
        questions = await read(doc_id, title, text)
        # Numbered within its own paper: "Homework 3, Q1" is the first
        # question on Homework 3, wherever that file sits in the set.
        for position, question in enumerate(questions or []):
            out.append({
                "type": question.type,
                "concept": question.concept,
                "points": question.points,
                "skill": question.skill,
                "stem_summary": question.stem_summary,
                "origin": origin_label(kind, position, title),
                "document_id": doc_id,
            })
    return out


#: How many times one document is read before it is skipped.
BLUEPRINT_READS = 2


def _course_concept_names(user_id: str, course_id) -> list[str]:
    """The names on the student's graph for this course, for the reader.

    Empty when the graph cannot be read: the reader then names concepts in
    its own words, as it did before, and the rows keep their skill.
    """
    try:
        from services.graph_service import get_graph

        nodes = (get_graph(user_id) or {}).get("nodes") or []
    except Exception:  # noqa: BLE001 - unnamed concepts, not a failed read
        logger.warning("quiz_v2: graph unavailable for the blueprint reader",
                       exc_info=True)
        return []
    return list(dict.fromkeys(
        str(node["concept_name"]).strip() for node in nodes
        if node.get("concept_name")
        and (not course_id or str(node.get("course_id") or "") == str(course_id))
    ))


async def get_source_set(set_id: str, *, user_id: str) -> dict:
    return await _source_set_view(set_id, user_id=user_id)


async def update_source_set(set_id: str, *, user_id: str, body: dict) -> dict:
    """The Blueprint screen's ticks (spec §6.8).

    Stored rather than held in the browser: the student unticks on one
    screen and generates on the next, and a reload between the two must
    not quietly put back the questions they just removed.
    """
    from services.quiz_v2.sources import set_included

    excluded = [str(b) for b in (body.get("excluded") or [])]
    await asyncio.to_thread(
        set_included, set_id, user_id=user_id, excluded=excluded)
    return await _source_set_view(set_id, user_id=user_id)


async def _source_set_view(set_id: str, *, user_id: str) -> dict:
    """One set as the screen holds it: flat, with each row's concept named.

    `read_set` answers `{set, questions}` for the planner; the screen wants
    the set's own fields and its rows in one object, and a concept's name
    rather than the node id the row stores.
    """
    from services.quiz_v2.sources import read_set

    found = await asyncio.to_thread(read_set, set_id, user_id=user_id)
    row = found["set"]
    ids = list(dict.fromkeys(
        str(q["concept_node_id"]) for q in found["questions"]
        if q.get("concept_node_id")))
    names = await _concept_names(user_id, ids)
    context = await asyncio.to_thread(
        store.source_set_context, user_id, [row], with_practice=False)
    return {
        "id": row["id"],
        "kind": row["kind"],
        "status": row["status"],
        "course_id": row.get("course_id"),
        "document_ids": row.get("document_ids") or [],
        "titles": context.get(str(row["id"]), {}).get("titles", []),
        "created_at": row.get("created_at"),
        "questions": [
            {**q, "set_id": row["id"],
             "concept": names.get(str(q.get("concept_node_id") or ""))}
            for q in found["questions"]
        ],
    }


async def _concept_names(user_id: str, node_ids: list[str]) -> dict[str, str]:
    """Names for some node ids; empty when the graph cannot be read, so a
    set still opens with its rows labelled by skill."""
    if not node_ids:
        return {}
    try:
        named = await asyncio.to_thread(_named_concepts, user_id, node_ids)
    except Exception:  # noqa: BLE001
        logger.warning("quiz_v2: concept names unavailable", exc_info=True)
        return {}
    return {str(c["concept_id"]): str(c["name"]) for c in named}


async def list_source_sets(*, user_id: str, course_id=None) -> dict:
    """Spec §6.8's library: the student's own sets, newest first, each with
    the practice made from it and how far they got.

    Only the student's own: the read filters on `user_id`, so a set id from
    anyone else is not in the answer at all.
    """
    sets = await asyncio.to_thread(
        store.list_source_sets, user_id, course_id=course_id)
    context = await asyncio.to_thread(store.source_set_context, user_id, sets)
    return {"sets": [
        {
            "id": row["id"],
            "kind": row["kind"],
            "status": row["status"],
            "course_id": row.get("course_id"),
            "created_at": row.get("created_at"),
            "question_count": row.get("question_count", 0),
            "included_count": row.get("included_count", 0),
            "points": row.get("points", 0),
            **context.get(str(row["id"]), {"titles": [], "practice": []}),
        }
        for row in sets
    ]}


__all__ = [
    "SESSIONS_PER_DAY",
    "answer",
    "complete",
    "create",
    "create_source_set",
    "dialogue",
    "events",
    "get_source_set",
    "list_source_sets",
    "ready_items",
    "update_source_set",
    "history",
    "history_detail",
    "resume",
    "retry",
    "session_view",
    "setup",
    "skip",
]
