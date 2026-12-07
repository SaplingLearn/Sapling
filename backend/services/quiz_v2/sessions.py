"""A quiz session, start to finish (spec §6.1, §9).

The handler bodies behind `/api/quiz/v2/sessions*`. The route is the HTTP
surface; the decisions are here, and the pieces they decide with are the
pure modules beside this one — `planner`, `grounding`, `checking`, `retry`,
`usefulness`.

Generation is an SSE stream because it takes ten seconds and a student is
watching, and the four steps it reports are the four the loading screen
draws: reading, finding key concepts, writing, checking (§6.1). They are
reported as they finish, not estimated, so the bar never sits at 90%.

**The session row exists before the first model call.** A generation that
dies leaves a `failed` row an operator can find and a student can be told
about, rather than a request that vanished. The same row is how a second
tab's duplicate request is recognised.

**A short quiz beats a failed one.** Items dropped by checking are topped up
once; if the session is still short, it is served short and says so. Only
below three items (`checking.MIN_SERVABLE_ITEMS`) does it fail, because at
that point there is nothing to practise.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

from services.quiz_v2 import (
    catalog,
    checking,
    gating,
    groups as group_rules,
    grounding,
    planner,
    store,
    telemetry,
    usefulness,
)
from services.quiz_v2 import errors
from services.quiz_v2.errors import RETRYABLE, QuizV2Error, QuizV2ErrorCode

logger = logging.getLogger(__name__)

#: Spec §6.1: the four steps, in order. Named so the frontend's loading
#: screen and this module cannot drift — a step the client does not know is
#: a progress bar that stops.
STEP_READ = "read"
STEP_CONCEPTS = "concepts"
STEP_WRITE = "write"
STEP_CHECK = "check"
STEPS = (STEP_READ, STEP_CONCEPTS, STEP_WRITE, STEP_CHECK)

#: Spec §6.1: at most this many course tips ride the loading screen.
MAX_TIPS = 3

#: Spec §9.5: the server's clamp on client-reported time. Thirty minutes on
#: one question is someone who walked away, and counting it would make the
#: session's elapsed time a measure of their lunch break.
MAX_ITEM_MS = 30 * 60 * 1000


def _now() -> datetime:
    return datetime.now(UTC)


def _iso(moment: datetime) -> str:
    return moment.isoformat()


def event(name: str, **fields) -> dict:
    """One SSE frame. Plaintext enums, counts and ids only (invariant 14)
    except `tip`, which is written for the student by the planner."""
    return {"event": name, **fields}


def status_event(step: str, detail: str) -> dict:
    return event("status", step=step, detail=detail)


# ── creating and generating ─────────────────────────────────────────────────


async def generate(
    *,
    user_id: str,
    course_id: str | None,
    entry: str,
    length: str,
    preset: str,
    types: list[str],
    concepts: list[planner.ConceptNeed],
    stopwatch_on: bool = True,
    prereq_warmups: bool = False,
    preferences: dict[str, float] | None = None,
    write_batch,
    ground,
    gate=None,
    draw=None,
    recent_hashes: frozenset[str] = frozenset(),
    blueprints: list | None = None,
) -> AsyncIterator[dict]:
    """Spec §6.1: one session, as a stream of what has happened so far.

    `write_batch` and `ground` are injected rather than imported so this can
    be driven in a test without a model or a database: the first takes a list
    of slot specs and returns written items, the second takes a concept and
    returns its `grounding.Source`. The route wires the real ones.

    Nothing after the first yield raises out of this function. A generation
    that fails mid-way marks the session `failed` and emits an `error` frame,
    because an SSE stream that simply stops leaves the loading screen
    spinning forever.
    """
    session_id = store.new_session_id()
    # The plan is decided BEFORE the row is written, so `plan_json` is
    # complete at creation and the store never has to patch it, and so a
    # plan that cannot be made costs nothing.
    # §6.8: a set of files has already decided what is asked and in what
    # form, so the ordinary planner's two judgements — which concepts, which
    # types — are not ours to make. `plan_twins` only decides whether each
    # one can be written.
    planned = (
        planner.plan_twins(
            blueprints,
            limit=catalog.LENGTH_BY_KEY.get(
                length, catalog.LENGTH_BY_KEY["standard"]).items,
            known_types=catalog.BY_KEY,
        )
        if blueprints
        else planner.plan_session(
            concepts, length=length, preset=preset, selected_types=types,
            prereq_warmups=prereq_warmups, preferences=preferences,
        )
    )
    if not planned.items:
        raise errors.not_enough_items(0)
    wanted = len(planned.items)
    plan: dict = {
        "concepts": [c.node_id for c in concepts],
        # Where each concept stood when the quiz was BUILT. The summary's
        # meters and §19.3.6's exits both need a "before", and reading the
        # learner state again at the end would read it after the session's
        # own evidence had already moved it — so every concept would look
        # unchanged and the summary would offer no next step.
        "mastery": {c.node_id: round(float(getattr(c, "mastery", 0.0)), 4)
                    for c in concepts},
        "length": length,
        "preset": preset,
        "types": list(types),
        "slots": [
            {
                "position": item.position,
                "concept_node_id": item.concept_node_id,
                "type": item.type_key,
                "difficulty": item.difficulty,
                "is_prereq_warmup": item.is_prereq_warmup,
                "substituted_from": item.substituted_from,
                "blueprint_id": item.blueprint_id,
            }
            for item in planned.items
        ],
        "notes": list(planned.notes),
    }

    # The writes in this stream go through the sync client, so each runs on
    # a worker thread: inline they stalled every other request on the
    # process for a database round trip (`db.sync_on_loop` named this route).
    try:
        await asyncio.to_thread(
            store.create_session,
            session_id=session_id,
            user_id=user_id,
            course_id=course_id,
            entry=entry,
            plan=plan,
            length=length,
            preset=preset,
            types=types,
            stopwatch_on=stopwatch_on,
            budget_ms=planned.budget_ms,
        )
    except Exception as exc:  # noqa: BLE001 - the student gets a code, not a trace
        logger.exception("quiz_v2: could not open a session")
        raise errors.generation_failed() from exc

    # Logged BEFORE generation (§13): the gap between this and `ready` IS the
    # generation failure rate, and a session counted only on success would
    # make that rate unmeasurable.
    telemetry.session_created(
        user_id=user_id, session_id=session_id, length=length, preset=preset,
        types=len(types), concepts=len(concepts), entry=entry,
    )

    try:
        async for frame in _run(
            session_id=session_id,
            user_id=user_id,
            course_id=course_id,
            wanted=wanted,
            planned=planned,
            concepts=concepts,
            selected_types=list(types),
            write_batch=write_batch,
            draw=draw,
            ground=ground,
            gate=gate,
            recent_hashes=recent_hashes,
        ):
            yield frame
    except QuizV2Error as exc:
        # `.value`, not `str()`: a str-Enum's str() is "QuizV2ErrorCode.X",
        # and the frontend maps the stable machine string.
        code = getattr(exc.code, "value", exc.code)
        await asyncio.to_thread(_fail, session_id, user_id, code)
        telemetry.generation_failed(
            user_id=user_id, session_id=session_id, code=code)
        yield event("error", code=code, retryable=exc.retryable)
    except Exception:  # noqa: BLE001 - a spinner that never stops is worse
        logger.exception("quiz_v2: generation failed for %s", session_id)
        await asyncio.to_thread(
            _fail, session_id, user_id, QuizV2ErrorCode.GENERATION_FAILED.value)
        telemetry.generation_failed(
            user_id=user_id, session_id=session_id,
            code=QuizV2ErrorCode.GENERATION_FAILED.value)
        yield event("error", code=QuizV2ErrorCode.GENERATION_FAILED.value,
                    retryable=RETRYABLE[QuizV2ErrorCode.GENERATION_FAILED])


def _fail(session_id: str, user_id: str, code: str) -> None:
    try:
        store.update_session(
            session_id, user_id=user_id, status=store.FAILED,
            generation_json={"error": code},
        )
    except Exception:  # noqa: BLE001 - already failing; do not fail louder
        logger.warning("quiz_v2: could not mark %s failed", session_id,
                       exc_info=True)


async def _draw_diagrams(specs, sources, concepts, *, types, draw):
    """Spec §4.16 steps 1–4, over every `label` slot in the plan.

    Returns (the specs to write, the curated templates by slot, the items
    already finished, the preview's substitution notes).

    A slot whose diagram could not be verified does not come back empty: it
    comes back as another TYPE the student selected, with a line the preview
    can show. A quiz that silently serves eleven questions when twelve were
    asked for has no way to say why, and "we couldn't draw this" is a better
    answer than a diagram nobody checked.
    """
    from services.quiz_v2 import drawing

    material_by_node = {c.node_id: getattr(c, "material", None) for c in concepts}

    if draw is None:
        return _no_diagrams(specs, material_by_node, types)

    try:
        resolved = await draw(specs, sources)
    except Exception:  # noqa: BLE001 - a quiz without diagrams is a quiz
        logger.warning("quiz_v2: the drawing stage failed", exc_info=True)
        return _no_diagrams(specs, material_by_node, types)

    out, templates, finished, notes = [], {}, [], []
    for spec in specs:
        found = resolved.get(spec.position)
        if found is None:
            out.append(spec)
            continue
        if found.template is not None:
            templates[spec.position] = found.template
            out.append(spec)
            continue
        if found.generated:
            finished.append(checking.Candidate(
                slot=spec.position,
                type_key=drawing.TYPE_KEY,
                payload=_finish_payload(found.payload, spec, sources),
                key=found.key or {},
                concept_node_id=spec.concept_node_id,
                # §4.16 step 3 solved it blind already; the generic A124
                # gate cannot express a chip placement.
                key_verified=True,
            ))
            continue
        replacement, note = drawing.substituted_spec(
            spec, selected=types,
            material=material_by_node.get(spec.concept_node_id),
        )
        notes.append(note)
        if replacement is not None:
            out.append(replacement)
    return out, templates, finished, notes


def _no_diagrams(specs, material_by_node: dict, types):
    """Every `label` slot substituted, because no diagram can be drawn.

    A `label` payload REQUIRES a diagram, and the writer is never shown one
    — §4.16 makes the geometry the server's, so the writer owns the chips
    and nothing else. Which means a `label` spec that reaches the writer
    with no template produces a payload missing three required fields, and
    `validate_item` drops it.

    Silently. The student asked for twelve questions, got eleven, and
    nothing anywhere said why. Both ways the drawing stage can be absent —
    not wired, or raised — used to hand the writer the slot anyway, so the
    one case where a diagram is certainly unavailable was the case that
    skipped §4.16 step 4's substitution. Now it takes the same exit as a
    diagram that failed its blind solve: another type the student chose,
    with a line the preview can show.
    """
    from services.quiz_v2 import drawing

    out, notes = [], []
    for spec in specs:
        if spec.type_key != drawing.TYPE_KEY:
            out.append(spec)
            continue
        replacement, note = drawing.substituted_spec(
            spec, selected=types, material=material_by_node.get(spec.concept_node_id),
        )
        notes.append(note)
        if replacement is not None:
            out.append(replacement)
    return out, {}, [], notes


def _retry_specs(specs: list, outcome) -> list:
    """The specs whose items were dropped, in the plan's order.

    One hole, one retry. A slot that survived is left alone: rewriting it
    would risk replacing a good question with a worse one, and spends the
    single top-up round §6.5 allows on a slot that did not need it.
    """
    holes = {checked.candidate.slot for checked in outcome.dropped}
    return [spec for spec in specs if spec.position in holes]


def _finish_payload(payload: dict, spec, sources: dict) -> dict:
    """The server's facts on a generated label item.

    The same overwrite the writer's items get (`writing._candidate`): the
    concept routes the evidence and the source is what was actually used,
    and neither is the drawing model's to decide.
    """
    source = sources.get(spec.concept_node_id)
    payload = dict(payload)
    payload["concept"] = {"id": spec.concept_node_id,
                          "name": spec.concept_name}
    payload["source"] = (source.citation() if source
                         else {"kind": grounding.GENERAL})
    return payload


async def _run(
    *,
    session_id: str,
    user_id: str,
    course_id: str | None,
    wanted: int,
    planned: planner.Plan,
    concepts: list[planner.ConceptNeed],
    selected_types: list[str],
    write_batch,
    ground,
    gate,
    draw,
    recent_hashes: frozenset[str],
) -> AsyncIterator[dict]:
    """The four steps. Split out so `generate` is only error handling."""
    # 1 — reading. Concurrently: a deep session plans twenty concepts, each
    # retrieval is a network round trip, and doing them in turn would make
    # the student watch twenty of them end to end for no reason — nothing
    # about one concept's material depends on another's.
    grounded_each = await asyncio.gather(
        *(ground(concept) for concept in concepts), return_exceptions=True)
    sources = {}
    for concept, found in zip(concepts, grounded_each, strict=True):
        if isinstance(found, BaseException):
            # One concept's retrieval failing is that concept going to
            # `general`, not the session failing: the other nineteen are
            # fine, and a quiz of nineteen grounded items and one general
            # one is a quiz.
            logger.warning("quiz_v2: grounding %s failed", concept.node_id,
                           exc_info=found)
            found = grounding.Source(kind=grounding.GENERAL,
                                     retrieval_failed=True)
        sources[concept.node_id] = found
    slides = sum(s.chunks and len(s.chunks) or 0 for s in sources.values())
    grounded = sum(1 for s in sources.values() if s.chunks)
    yield status_event(STEP_READ, _read_detail(slides))

    # 2 — the plan (decided before the row was written; reported here,
    # where the loading screen is waiting for it)
    specs = planned.items
    concept_count = len({i.concept_node_id for i in specs})
    yield status_event(STEP_CONCEPTS, _concept_detail(concept_count))
    for tip in _tips(concepts)[:MAX_TIPS]:
        yield event("tip", text=tip)

    # 3 — writing. §4.0's shared scenarios ride along as per-slot
    # instructions: the writer composes the setup from the material, because
    # a stem invented here would be a scenario with nothing behind it.
    stems = group_rules.stems_for(getattr(planned, "groups", []))

    # §4.16: a `label` item IS its diagram, so the diagram is resolved
    # BEFORE the writer. A curated template becomes a brief (the writer
    # fills the labels); a generated one is drawn, verified and finished
    # here, so it never enters a batch; one that cannot be verified takes
    # its slot's type with it.
    specs, templates, drawn, notes = await _draw_diagrams(
        specs, sources, concepts, types=selected_types, draw=draw)
    written = await write_batch(specs, sources, stems, templates)
    written = sorted(written + drawn, key=lambda c: c.slot)
    yield status_event(STEP_WRITE, _written_detail(len(written)))

    # Gate before checking (§6.5 step 3). Without this every candidate would
    # carry `checking.Candidate`'s default — `verified` — and the gates would
    # be a parameter nobody ever set: items served as evidence-eligible
    # having passed no check at all.
    if gate is not None:
        written = await gate(written)

    # 4 — checking, and one top-up if it came up short
    outcome = checking.check_batch(
        written, wanted=wanted, recent_hashes=recent_hashes)
    if outcome.short_by and checking.MAX_TOPUP_ROUNDS:
        # The slots that actually DROPPED, not the last N of the plan.
        # Taking the tail re-wrote slots that had already passed and left
        # the real holes unfilled — so a session short by two could spend a
        # whole top-up round rewriting two good questions.
        extra = await write_batch(
            _retry_specs(specs, outcome), sources, stems, templates)
        more = checking.check_batch(
            extra, wanted=outcome.short_by, recent_hashes=recent_hashes)
        outcome = checking.Outcome(
            served=outcome.served + more.served,
            dropped=outcome.dropped + more.dropped,
            short_by=max(0, wanted - len(outcome.served) - len(more.served)),
        )

    served = checking.keep_best(outcome.served, wanted)
    if not checking.enough_to_serve(served):
        raise errors.not_enough_items(len(served))

    # §9.3's spares: the surplus that survived checking, kept instead of
    # thrown away. They are already the right thing — same run, same
    # sources, already checked and deduped — and they are free, because
    # the model has already been paid for them. Without them the retry
    # round has nothing to serve and every miss falls to the review queue.
    spares = checking.spares_from(outcome.served, wanted)

    await asyncio.to_thread(
        _store_items,
        session_id, served, sources, spares=spares,
        blueprints={
            item.position: item.blueprint_id
            for item in planned.items
            if item.blueprint_id
        },
    )
    await asyncio.to_thread(
        store.update_session,
        session_id, user_id=user_id, status=store.READY,
        generation_json={
            "served": len(served),
            "wanted": wanted,
            "dropped": outcome.counts,
            # Spec §13: the admin's per-type drop rate reads this. Written
            # beside the per-reason counts rather than instead of them —
            # "why did items drop" and "which types drop" are different
            # questions and the answers do not reconstruct each other.
            "dropped_by_type": outcome.counts_by_type,
            "concepts": concept_count,
            "gates": gating.counts([r.candidate for r in served]),
        },
    )
    telemetry.ready(
        user_id=user_id, session_id=session_id, served=len(served),
        wanted=wanted, dropped=outcome.counts, grounded=grounded, ms=0,
    )
    yield status_event(STEP_CHECK, _check_detail(len(served), outcome.counts))
    yield event("ready", session_id=session_id, items=len(served),
                short=len(served) < wanted)


def _recommended_ms(type_key: str) -> int:
    """This type's budgeted time. An unknown key is 0 rather than a raise:
    checking already refused anything that is not a real type, so a surprise
    here means the catalog changed under a stored session, and a zero budget
    is better than a failed render."""
    found = catalog.BY_KEY.get(type_key)
    return found.recommended_ms if found else 0


def _store_items(session_id: str, served: list[checking.Checked], sources: dict,
                 *, spares: list[checking.Checked] | None = None,
                 blueprints: dict[int, str] | None = None) -> None:
    """Write what survived, in served order, then §9.3's spares.

    The spares take positions after the main round's. `position` is unique
    per session and the main render orders by it, so numbering them on
    past the end keeps both reads trivially correct — and a spare's
    position is never shown to anyone, because a spare only ever appears
    once, as the retry round's own first question.
    """
    rows = []
    all_items: list[checking.Checked] = [*served, *(spares or [])]
    for position, result in enumerate(all_items):
        is_spare = position >= len(served)
        candidate = result.candidate
        source = sources.get(candidate.concept_node_id or "")
        rows.append(store.item_row(
            store.ItemRow(
                id=store.new_item_id(),
                session_id=session_id,
                position=position,
                type=candidate.type_key,
                payload=candidate.payload,
                concept_node_id=candidate.concept_node_id,
                source=source.citation() if source else {"kind": "general"},
                question_hash=candidate.hash_of(),
                recommended_ms=_recommended_ms(candidate.type_key),
                is_spare=is_spare,
                # §6.8: the question off the student's own paper this one
                # is a twin of, keyed by the slot it was written for.
                blueprint_id=(blueprints or {}).get(candidate.slot),
                generation_meta={
                    "usefulness": result.usefulness,
                    "gate": candidate.gate_status,
                    "evidence_eligible": result.evidence_eligible,
                    # §16.5: the "Why this question?" popover. Stored rather
                    # than recomputed at read time, because the signals it
                    # was judged on are the ones that existed when it was
                    # planned — a student who has since improved should see
                    # why it was chosen, not why it would be chosen now.
                    "why": (
                        usefulness.why_this_question(candidate.signals)
                        if candidate.signals else []
                    ),
                },
            ),
            key=candidate.key,
            hints=[],
        ))
    store.insert_items(rows)


# ── the detail lines the loading screen reads ───────────────────────────────


def _read_detail(chunks: int) -> str:
    if not chunks:
        return "general practice"
    return f"{chunks} passage" + ("s" if chunks != 1 else "")


def _concept_detail(count: int) -> str:
    return f"{count} concept" + ("s" if count != 1 else "")


def _written_detail(count: int) -> str:
    return f"{count} question" + ("s" if count != 1 else "")


def _check_detail(served: int, dropped: dict) -> str:
    """What the fourth step says.

    "All verified" only when nothing was dropped. A session that quietly
    replaced three broken questions and said "All verified" would be
    reporting the outcome it wanted rather than the one it got.
    """
    if not dropped:
        return "All verified"
    return f"{served} verified, {sum(dropped.values())} replaced"


def _tips(concepts: list[planner.ConceptNeed]) -> list[str]:
    """Spec §6.1: up to three tips drawn from the plan.

    Only things true of THIS student's plan. A generic study tip is the
    client's job (it has a list); the server's tips are the ones that need
    their data, so a tip here is always specific or absent.
    """
    tips: list[str] = []
    for concept in concepts:
        if concept.has_misconception:
            tips.append(
                f"You have a mix-up logged on {concept.name}. This quiz goes "
                "after it."
            )
        elif concept.stale:
            tips.append(f"{concept.name} is due for review.")
    return tips


# ── the rest of a session's life (§9) ───────────────────────────────────────


def start(session_id: str, *, user_id: str, stopwatch_on: bool | None = None) -> dict:
    """Spec §7: mark `in_progress` and stamp `started_at`.

    Idempotent: a session already in progress is returned unchanged rather
    than having its start time reset, because a resumed session that
    restarted its clock would report a 40-minute quiz as a 2-minute one.
    """
    session = _require(session_id, user_id)
    if session["status"] in (store.IN_PROGRESS, store.RETRY):
        return session
    if session["status"] != store.READY:
        # generating, completed, abandoned or failed: none of them can be
        # started, and the student is told the quiz is over rather than
        # being left on a screen whose button does nothing.
        raise errors.session_closed()
    fields: dict = {"status": store.IN_PROGRESS, "started_at": _iso(_now())}
    if stopwatch_on is not None:
        fields["stopwatch_on"] = bool(stopwatch_on)
    store.update_session(session_id, user_id=user_id, **fields)
    return {**session, **fields}


def heartbeat(
    session_id: str,
    *,
    user_id: str,
    elapsed_ms: int,
    per_item: dict[str, int] | None = None,
) -> dict:
    """Spec §9.5: the client counts, the server clamps and stores.

    Clamped to the sum of its per-item times when they are given, because a
    client that reported an elapsed time larger than the work it accounts for
    has a bug or is being edited, and the stored number is the one the
    student's history will show forever.
    """
    _require(session_id, user_id)
    per_item = {k: min(MAX_ITEM_MS, max(0, int(v))) for k, v in (per_item or {}).items()}
    bounded = max(0, int(elapsed_ms))
    if per_item:
        bounded = min(bounded, sum(per_item.values()))
    store.update_session(session_id, user_id=user_id, elapsed_ms=bounded)
    return {"elapsed_ms": bounded, "per_item": per_item}


def abandon(session_id: str, *, user_id: str) -> dict:
    """Spec §9.2 "Leave": progress kept, resumable for seven days."""
    session = _require(session_id, user_id)
    if session["status"] in (store.COMPLETED, store.ABANDONED):
        return session
    fields = {"status": store.ABANDONED, "abandoned_at": _iso(_now())}
    store.update_session(session_id, user_id=user_id, **fields)
    answered, total = store.item_counts(session_id)
    telemetry.abandoned(
        user_id=user_id, session_id=session_id,
        answered=answered, total=total,
    )
    return {**session, **fields}


def complete(session_id: str, *, user_id: str, xp_delta: int = 0) -> dict:
    """Spec §7: finalise. Claim-once.

    Evidence and XP were written per answer, so this writes no belief and
    moves no mastery — it stamps the session and hands back the summary. A
    second call returns the stored row: a double-tapped Finish must not
    award a streak twice.
    """
    session = _require(session_id, user_id)
    if session["status"] == store.COMPLETED:
        return session
    fields = {
        "status": store.COMPLETED,
        "completed_at": _iso(_now()),
        "xp_delta": int(xp_delta),
    }
    store.update_session(session_id, user_id=user_id, **fields)
    return {**session, **fields}


def resumable(user_id: str, *, course_id: str | None = None) -> dict | None:
    """Spec §9.6: the newest session the student can walk back into."""
    since = _iso(_now() - timedelta(days=store.RESUME_DAYS))
    found = store.resumable_sessions(
        user_id, course_id=course_id, since_iso=since, limit=1)
    return found[0] if found else None


def render(session_id: str, *, user_id: str) -> dict:
    """Spec §7 `GET /sessions/{id}`: everything needed to draw or resume.

    Keys are not read, let alone sent: the item read does not select the
    column (invariant 6). A revealed key reaches the client through the
    answer response and nowhere else.
    """
    session = _require(session_id, user_id)
    items = store.session_items(session_id)
    answers = store.responses_for([str(i["id"]) for i in items])
    for item in items:
        item["responses"] = answers.get(str(item["id"]), [])
    first_unanswered = next(
        (i["position"] for i in items if not i["responses"]), None)
    return {
        "session": session,
        "items": items,
        "resume_position": first_unanswered,
    }


def _require(session_id: str, user_id: str) -> dict:
    session = store.get_session(session_id, user_id=user_id)
    if session is None:
        raise errors.session_not_found()
    return session


__all__ = [
    "MAX_ITEM_MS",
    "MAX_TIPS",
    "STEPS",
    "STEP_CHECK",
    "STEP_CONCEPTS",
    "STEP_READ",
    "STEP_WRITE",
    "abandon",
    "complete",
    "event",
    "generate",
    "heartbeat",
    "render",
    "resumable",
    "start",
    "status_event",
]
