"""A quiz session, start to finish (spec §6.1, §9).

The handler bodies behind `/api/quiz/v2/sessions*`. The route is the HTTP
surface; the decisions are here, and the pieces they decide with are the
pure modules beside this one — `planner`, `grounding`, `checking`, `retry`,
`usefulness`.

**The session comes first, the questions after** (handoff §10.3).
`open_session` plans the quiz and writes its row without calling a model, so
the student has a session — an id, a URL, a plan to look at — in the time a
database write takes. `build` then writes the questions a batch at a time,
and each one is checked and STORED as soon as its batch is, so the first
question is ready long before the last and the student starts on it while
the rest are still being written.

**What happened is written down, not just said.** The four steps the loading
screen draws — reading, finding key concepts, writing, checking (§6.1) — are
kept on the session row as they finish, and `events` replays them from
there. A reload, a second tab or another replica sees the same generation.
They are reported as they finish, not estimated, so the bar never sits at
90%.

**The session row exists before the first model call.** A generation that
dies leaves a `failed` row an operator can find and a student can be told
about, rather than a request that vanished.

**A short quiz beats a failed one.** Slots dropped by checking are rewritten
once; if the session is still short it is served short and says so. It fails
only below `checking.enough_to_serve` — and never once the student has
started answering, because the questions in front of them are real.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from services import grounding as base_grounding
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

#: How a generation stands, on `generation_json.state`. Separate from the
#: session's `status` because the two move apart on purpose: a session is
#: `ready`, and then `in_progress`, while its later questions are still
#: being written.
RUNNING = "running"
DONE = "done"
FAILED_STATE = "failed"

#: The first writer call is this small so the first question exists sooner
#: (handoff §10.3: the session begins once the first slot is ready). Two,
#: not one: a single question that fails its checks would leave the student
#: waiting for the next full batch anyway.
FIRST_BATCH_ITEMS = 2

#: Spec §6.4: how many writer calls run at once.
MAX_CONCURRENT_BATCHES = 4

#: How often `events` re-reads the session while a generation runs.
EVENTS_POLL_S = 0.5

#: How often a running generation re-stamps its row while it waits on a
#: model, so a reader can tell "slow" from "gone".
BEAT_S = 15.0

#: A generation whose row has not been touched for this long is not slow,
#: it is gone — the process writing it was restarted. Well past the slowest
#: single model call, and several beats.
STALE_AFTER_S = 120.0

#: Spec §9.5: the server's clamp on client-reported time. Thirty minutes on
#: one question is someone who walked away, and counting it would make the
#: session's elapsed time a measure of their lunch break.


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


@dataclass(frozen=True)
class Opened:
    """A session that exists and has a plan, before anything is written.

    What `open_session` hands to `build`. The row is in the database with
    its whole plan, so the preview can be drawn from it and the generation
    can be followed by anyone who knows its id.
    """

    session_id: str
    wanted: int
    planned: planner.Plan
    plan: dict


async def open_session(
    *,
    user_id: str,
    course_id: str | None,
    entry: str,
    length: str,
    preset: str,
    types: list[str],
    concepts: list[planner.ConceptNeed],
    prereq_warmups: bool = False,
    preferences: dict[str, float] | None = None,
    blueprints: list | None = None,
) -> Opened:
    """Plan a session and write its row. No model is called (handoff §10.3).

    The plan is decided BEFORE the row is written, so `plan_json` is
    complete at creation and the store never has to patch it, and so a plan
    that cannot be made costs nothing. It is everything the Session start
    screen draws — the type mix, the concepts and their mastery, the time —
    which is why that screen can show while the questions are still being
    written.

    Raises `QuizV2Error`: nothing has been promised yet, so the caller can
    still answer with a status code.
    """
    session_id = store.new_session_id()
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
        # §6.1's course tips. In the plan rather than in `generation_json`
        # because they name the student's concepts and the plan is the
        # sealed column; a reader that joins late gets them from here.
        "tips": _tips(concepts)[:MAX_TIPS],
    }

    # The writes go through the sync client, so each runs on a worker
    # thread: inline they stalled every other request on the process for a
    # database round trip (`db.sync_on_loop` named this route).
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
    return Opened(session_id=session_id, wanted=wanted, planned=planned, plan=plan)


async def generate(
    *,
    user_id: str,
    course_id: str | None,
    entry: str,
    length: str,
    preset: str,
    types: list[str],
    concepts: list[planner.ConceptNeed],
    prereq_warmups: bool = False,
    preferences: dict[str, float] | None = None,
    write_batch,
    ground,
    gate=None,
    draw=None,
    recent_hashes: frozenset[str] = frozenset(),
    blueprints: list | None = None,
) -> AsyncIterator[dict]:
    """Spec §6.1: open a session and build it, as one stream.

    `open_session` then `build`, for a caller that wants both in one place
    (the tests, a script). The route does the two halves separately: it
    answers with the session id as soon as the row exists and lets the
    build run on after the response.
    """
    opened = await open_session(
        user_id=user_id, course_id=course_id, entry=entry, length=length,
        preset=preset, types=types, concepts=concepts,
        prereq_warmups=prereq_warmups,
        preferences=preferences, blueprints=blueprints,
    )
    async for frame in build(
        opened, user_id=user_id, course_id=course_id, concepts=concepts,
        types=types, write_batch=write_batch, ground=ground, gate=gate,
        draw=draw, recent_hashes=recent_hashes,
    ):
        yield frame


async def build(
    opened: Opened,
    *,
    user_id: str,
    course_id: str | None,
    concepts: list[planner.ConceptNeed],
    types: list[str],
    write_batch,
    ground,
    gate=None,
    draw=None,
    recent_hashes: frozenset[str] = frozenset(),
) -> AsyncIterator[dict]:
    """Write an opened session's questions, as a stream of what has happened.

    `write_batch` and `ground` are injected rather than imported so this can
    be driven in a test without a model or a database: the first takes a list
    of slot specs and returns written items, the second takes a concept and
    returns its `grounding.Source`. The route wires the real ones.

    Every frame is also WRITTEN DOWN (`_Progress`, the item rows), so the
    stream is a convenience and not the record: a reader that joins late,
    or after a reload, is told the same things by `events`.

    Nothing raises out of this function. A generation that fails mid-way
    marks the session `failed` and emits an `error` frame, because a stream
    that simply stops leaves the loading screen spinning forever.
    """
    session_id = opened.session_id
    progress = _Progress(session_id, user_id, wanted=opened.wanted)
    yield event("created", session_id=session_id, wanted=opened.wanted)
    try:
        async for frame in _run(
            session_id=session_id,
            user_id=user_id,
            course_id=course_id,
            wanted=opened.wanted,
            planned=opened.planned,
            tips=list(opened.plan.get("tips") or []),
            concepts=concepts,
            selected_types=list(types),
            write_batch=write_batch,
            draw=draw,
            ground=ground,
            gate=gate,
            recent_hashes=recent_hashes,
            progress=progress,
        ):
            yield frame
    except QuizV2Error as exc:
        # `.value`: a str-Enum's str() is "QuizV2ErrorCode.X"; the frontend maps the machine string.
        code = getattr(exc.code, "value", exc.code)
        await progress.fail(code, retryable=exc.retryable)
        detail = getattr(exc, "machine_detail", None) or {}
        telemetry.generation_failed(user_id=user_id, session_id=session_id, code=code,
                                    dropped=detail.get("dropped") if isinstance(detail, dict) else None)
        yield event("error", code=code, retryable=exc.retryable)
    except Exception:  # noqa: BLE001 - a spinner that never stops is worse
        logger.exception("quiz_v2: generation failed for %s", session_id)
        code = QuizV2ErrorCode.GENERATION_FAILED.value
        retryable = RETRYABLE[QuizV2ErrorCode.GENERATION_FAILED]
        await progress.fail(code, retryable=retryable)
        telemetry.generation_failed(
            user_id=user_id, session_id=session_id, code=code)
        yield event("error", code=code, retryable=retryable)


class _Progress:
    """What a generation has done so far, kept on the session row.

    `generation_json` is the record a late reader replays (`events`): which
    of the four steps are done and what each said, how many questions are
    ready, and how it ended. One object writes it, whole, each time — so
    there is no read-modify-write and two steps cannot overwrite each other.

    Plaintext enums, counts and ISO times only (invariant 14). The tips name
    the student's concepts, which is why they live in the sealed plan.

    A write that fails is logged and the generation carries on. Losing a
    progress line costs a reader one step of a progress bar; failing the
    quiz over it would cost the student the quiz.
    """

    def __init__(self, session_id: str, user_id: str, *, wanted: int):
        self.session_id = session_id
        self.user_id = user_id
        self.doc: dict = {"state": RUNNING, "steps": {}, "wanted": wanted,
                          "served": 0}

    async def save(self, **changes) -> None:
        self.doc.update(changes)
        self.doc["beat"] = _iso(_now())
        await self._write(generation_json=dict(self.doc, steps=dict(self.doc["steps"])))

    async def step(self, step: str, detail: str) -> None:
        self.doc["steps"][step] = detail
        await self.save()

    async def startable(self) -> None:
        """The first question is stored, so the student may begin.

        Only from `generating`: a session that has since been started,
        left or failed keeps the status it has.
        """
        await self._write(status=store.READY, only_if_status=(store.GENERATING,))

    async def fail(self, code: str, *, retryable: bool) -> None:
        self.doc.update(state=FAILED_STATE, error=code, retryable=bool(retryable))
        await self.save()
        # A session the student is already answering stays theirs: the
        # questions they have are real, and taking the quiz away because a
        # later one could not be written would cost them the ones they did.
        await self._write(
            status=store.FAILED,
            only_if_status=(store.GENERATING, store.READY),
        )

    async def abandon(self, doc: dict, code: str, *, retryable: bool) -> None:
        """Mark a generation someone else was running as failed.

        For a reader that found the row gone quiet. It keeps what the
        generation had recorded — the steps it finished are still true —
        and adds how it ended.
        """
        self.doc = {**self.doc, **doc,
                    "steps": dict(doc.get("steps") or {})}
        await self.fail(code, retryable=retryable)

    async def _write(self, **fields) -> None:
        try:
            await asyncio.to_thread(
                store.update_session, self.session_id,
                user_id=self.user_id, **fields)
        except Exception:  # noqa: BLE001 - see the class docstring
            logger.warning("quiz_v2: could not record progress for %s",
                           self.session_id, exc_info=True)


def _batches(specs: list, groups: list | None = None) -> list[list]:
    """The slots, in the writer's batches, in the order they are served.

    The FIRST batch is small on purpose. A student is on the loading screen
    until question one exists, and a call that writes two questions answers
    sooner than one that writes four; every batch after it is the writer's
    full size (§6.4).

    A shared scenario (§4.0) is never split: its members are written from
    one setup, and two calls would write two setups under one group.
    """
    together: dict[int, int] = {}
    for n, (_node_id, positions) in enumerate(groups or []):
        for position in positions:
            together[position] = n
    ordered = sorted(specs, key=lambda spec: spec.position)
    out: list[list] = []
    current: list = []
    for spec in ordered:
        limit = FIRST_BATCH_ITEMS if not out else _writer_batch_size()
        same_scene = (
            current
            and spec.position in together
            and together.get(current[-1].position) == together[spec.position]
        )
        if current and len(current) >= limit and not same_scene:
            out.append(current)
            current = []
        current.append(spec)
    if current:
        out.append(current)
    return out


def _writer_batch_size() -> int:
    """§6.4's batch size, read where it is defined.

    Imported lazily: the writer agent builds its Pydantic models at import,
    and this module is loaded by a flag-off process that never writes a
    question.
    """
    from agents.quiz_v2_writer import MAX_BATCH_ITEMS

    return MAX_BATCH_ITEMS


async def _draw_diagrams(specs, sources, concepts, *, types, draw):
    """Spec §4.16 steps 1–4, over every `label` slot in the plan.

    Returns (the specs to write, the items already finished, the preview's
    substitution notes). No `label` spec is ever among the specs to write:
    a slot is either a finished item with its drawing, or another type.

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

    out, finished, notes = [], [], []
    for spec in specs:
        found = resolved.get(spec.position)
        if spec.type_key != drawing.TYPE_KEY:
            out.append(spec)
            continue
        if found is not None and found.generated:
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
    return out, finished, notes


def _no_diagrams(specs, material_by_node: dict, types):
    """Every `label` slot substituted, because no diagram can be drawn.

    A `label` payload REQUIRES a diagram, and the writer is never shown one
    — §4.16 makes the drawing the server's. Which means a `label` spec that
    reaches the writer produces a payload missing three required fields,
    and `validate_item` drops it.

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
    return out, [], notes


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


class _Round:
    """What the writing has produced so far, and what is still owed.

    The one piece of state the batches share. A batch finishes whenever its
    model call does, so "what has been served", "which slots are still
    empty" and "which questions has this session already asked" have to be
    one object's answer rather than three local lists.
    """

    def __init__(self, specs: list, *, wanted: int, recent_hashes: frozenset[str]):
        self.wanted = wanted
        self.spec_by_slot = {spec.position: spec for spec in specs}
        self.served: list[checking.Checked] = []
        self.dropped: list[checking.Checked] = []
        # The repetition guard's memory PLUS this session's own questions:
        # two batches written apart can write the same question, and the
        # student would be asked it twice in one quiz.
        self.seen = set(recent_hashes)
        #: A batch raised rather than returning nothing. Decides which
        #: failure a session that came up empty reports.
        self.errored = False

    def accept(self, candidates: list) -> list[checking.Checked]:
        """Check one batch; return what may be served, in slot order."""
        passed = []
        filled = {c.candidate.slot for c in self.served}
        for candidate in sorted(candidates, key=lambda c: c.slot):
            result = checking.check(candidate, recent_hashes=frozenset(self.seen))
            if result.servable and candidate.slot in filled:
                # A writer that answered one slot twice. The first is kept:
                # positions are unique per session.
                continue
            if not result.servable:
                self.dropped.append(result)
                continue
            self.seen.add(candidate.hash_of())
            filled.add(candidate.slot)
            passed.append(result)
        self.served.extend(passed)
        return passed

    def holes(self) -> list:
        """The slots nothing servable was written for, in the plan's order.

        Dropped by checking, or never returned at all — a batch that raised
        and a writer that skipped a slot leave the same hole.
        """
        filled = {c.candidate.slot for c in self.served}
        return [spec for position, spec in sorted(self.spec_by_slot.items())
                if position not in filled]

    def outcome(self) -> checking.Outcome:
        return checking.Outcome(
            served=sorted(self.served, key=lambda r: r.candidate.slot),
            dropped=list(self.dropped),
            short_by=max(0, self.wanted - len(self.served)),
        )


async def _ground_all(concepts: list, ground) -> dict:
    """Every concept's material, read at once."""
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
    return sources


async def _run(
    *,
    session_id: str,
    user_id: str,
    course_id: str | None,
    wanted: int,
    planned: planner.Plan,
    tips: list[str],
    concepts: list[planner.ConceptNeed],
    selected_types: list[str],
    write_batch,
    ground,
    gate,
    draw,
    recent_hashes: frozenset[str],
    progress: _Progress,
) -> AsyncIterator[dict]:
    """The four steps. Split out so `build` is only error handling."""
    from services.quiz_v2 import drawing

    # 1 — reading. Concurrently: a deep session plans twenty concepts, each
    # retrieval is a network round trip, and doing them in turn would make
    # the student watch twenty of them end to end for no reason — nothing
    # about one concept's material depends on another's.
    sources = await _ground_all(concepts, ground)
    slides = sum(s.chunks and len(s.chunks) or 0 for s in sources.values())
    grounded = sum(1 for s in sources.values() if s.chunks)
    await progress.step(STEP_READ, _read_detail(slides))
    yield status_event(STEP_READ, _read_detail(slides))

    # 2 — the plan (decided before the row was written; reported here,
    # where the loading screen is waiting for it)
    concept_count = len({i.concept_node_id for i in planned.items})
    await progress.step(STEP_CONCEPTS, _concept_detail(concept_count))
    yield status_event(STEP_CONCEPTS, _concept_detail(concept_count))
    for tip in tips[:MAX_TIPS]:
        yield event("tip", text=tip)

    # 3 — writing, and 4 — checking, a batch at a time. Each batch is
    # written, gated, checked and STORED on its own, so the first question
    # exists as soon as the first batch does and the student starts on it
    # while the rest are still being written (handoff §10.3).
    #
    # §4.0's shared scenarios ride along as per-slot instructions: the
    # writer composes the setup from the material, because a stem invented
    # here would be a scenario with nothing behind it.
    stems = group_rules.stems_for(getattr(planned, "groups", []))
    blueprints = {item.position: item.blueprint_id
                  for item in planned.items if item.blueprint_id}
    round_ = _Round(planned.items, wanted=wanted, recent_hashes=recent_hashes)
    limit = asyncio.Semaphore(MAX_CONCURRENT_BATCHES)

    async def written(specs: list) -> list:
        """One batch: written, then gated (§6.5 step 3). Without the gate
        every candidate would carry `checking.Candidate`'s default —
        `verified` — and items would be served as evidence-eligible having
        passed no check at all."""
        async with limit:
            candidates = await write_batch(specs, sources, stems)
            if gate is not None and candidates:
                candidates = await gate(candidates)
            return candidates

    def as_another_type(specs: list) -> list:
        """What the writer is given for these slots: a slot that became
        another type is written, and retried, as what it became."""
        for spec in specs:
            round_.spec_by_slot[spec.position] = spec
        return specs

    async def labelled(specs: list) -> list:
        """§4.16: a `label` item IS its diagram, so the diagram is resolved
        BEFORE the writer and the writer never sees the slot. It is drawn,
        verified and finished here, so it never enters a batch; one that
        cannot be drawn takes another type the student chose. Its own
        task, so a diagram being drawn does not hold up the questions that
        need none."""
        to_write, drawn, _notes = await _draw_diagrams(
            specs, sources, concepts, types=selected_types, draw=draw)
        to_write = as_another_type(to_write)
        candidates = await written(to_write) if to_write else []
        if gate is not None and drawn:
            drawn = await gate(drawn)
        return [*candidates, *drawn]

    label_specs = [s for s in planned.items if s.type_key == drawing.TYPE_KEY]
    plain_specs = [s for s in planned.items if s.type_key != drawing.TYPE_KEY]
    tasks = [asyncio.ensure_future(written(batch))
             for batch in _batches(plain_specs, getattr(planned, "groups", []))]
    if label_specs:
        tasks.append(asyncio.ensure_future(labelled(label_specs)))

    try:
        async for frame in _collect(
                tasks, round_, session_id=session_id, sources=sources,
                blueprints=blueprints, progress=progress):
            yield frame

        # One top-up for the slots that are still empty (§6.5 step 5). The
        # holes, not the last N of the plan: taking the tail rewrote slots
        # that had already passed and left the real holes unfilled.
        # A `label` hole is a drawing a later check refused. The writer
        # cannot write one (it is never shown a diagram), so the slot takes
        # another type here rather than costing a write that must be
        # dropped.
        holes, _drawn, _notes = _no_diagrams(
            round_.holes(),
            {c.node_id: getattr(c, "material", None) for c in concepts},
            selected_types)
        holes = as_another_type(holes)
        if holes and checking.MAX_TOPUP_ROUNDS:
            tasks = [asyncio.ensure_future(written(batch))
                     for batch in _batches(holes, getattr(planned, "groups", []))]
            async for frame in _collect(
                    tasks, round_, session_id=session_id, sources=sources,
                    blueprints=blueprints, progress=progress):
                yield frame
    finally:
        # A stream that is closed early must not leave model calls running
        # for a session nobody is building any more.
        for task in tasks:
            if not task.done():
                task.cancel()

    async for frame in _finish(
            round_, session_id=session_id, user_id=user_id, wanted=wanted,
            concept_count=concept_count, grounded=grounded,
            progress=progress):
        yield frame


async def _finish(round_: _Round, *, session_id: str, user_id: str, wanted: int,
                  concept_count: int, grounded: int,
                  progress: _Progress) -> AsyncIterator[dict]:
    """Decide whether what was written is a quiz, and say how it ended."""
    outcome = round_.outcome()
    served = outcome.served
    if not checking.enough_to_serve(served, wanted):
        # A student who has already begun keeps the quiz they are in: the
        # questions in front of them are real and checked, and failing the
        # session now would take those away with the ones we could not
        # write. Anyone still on the loading screen is told.
        if not await asyncio.to_thread(_begun, session_id, user_id):
            if round_.errored and not served:
                # Nothing came back because the writer was unreachable, not
                # because this mix cannot be written: worth trying again.
                raise errors.generation_failed()
            raise errors.not_enough_items(len(served), outcome.counts)

    await asyncio.to_thread(
        store.update_session, session_id, user_id=user_id,
        # §3.1: the time the SERVED items are budgeted. Nothing displays it
        # now the timer is gone (build manual §1b); kept so the column stays
        # truthful and PR 3 has it if a pacing hint ever returns.
        budget_ms=sum(_recommended_ms(r.candidate.type_key) for r in served),
    )
    await progress.step(STEP_WRITE, _written_detail(len(served)))
    yield status_event(STEP_WRITE, _written_detail(len(served)))
    detail = _check_detail(len(served), outcome.counts)
    progress.doc["steps"][STEP_CHECK] = detail
    await progress.save(
        state=DONE,
        served=len(served),
        dropped=outcome.counts,
        # Spec §13: the admin's per-type drop rate reads this. Written
        # beside the per-reason counts rather than instead of them — "why
        # did items drop" and "which types drop" are different questions
        # and the answers do not reconstruct each other.
        dropped_by_type=outcome.counts_by_type,
        concepts=concept_count,
        gates=gating.counts([r.candidate for r in served]),
    )
    await progress.startable()
    telemetry.ready(
        user_id=user_id, session_id=session_id, served=len(served),
        wanted=wanted, dropped=outcome.counts, grounded=grounded, ms=0,
    )
    yield status_event(STEP_CHECK, detail)
    yield event("ready", session_id=session_id, items=len(served),
                short=len(served) < wanted)


async def _collect(tasks, round_: _Round, *, session_id: str, sources: dict,
                   blueprints: dict, progress: _Progress) -> AsyncIterator[dict]:
    """Take each batch as it finishes: check it, store it, announce it.

    In completion order, not plan order. The questions are numbered by the
    slot they were written for, so a later batch finishing first costs
    nothing — and waiting for the batches in order would hold four finished
    questions behind one slow call.
    """
    waiting = set(tasks)
    while waiting:
        finished, waiting = await asyncio.wait(
            waiting, timeout=BEAT_S, return_when=asyncio.FIRST_COMPLETED)
        if not finished:
            # Nothing landed in a whole beat. Say we are still here, so a
            # reader does not take a slow model for a dead process.
            await progress.save()
            continue
        # In the order they were started, so two batches that land in the
        # same beat are taken first-slots-first every time.
        for task in [t for t in tasks if t in finished]:
            try:
                candidates = task.result()
            except Exception:  # noqa: BLE001 - a batch costs its batch (§6.4)
                logger.warning("quiz_v2: a batch failed for %s", session_id,
                               exc_info=True)
                round_.errored = True
                continue
            passed = round_.accept(candidates)
            if not passed:
                continue
            rows = await asyncio.to_thread(
                _store_items, session_id, passed, sources,
                blueprints=blueprints,
                difficulties={slot: spec.difficulty
                              for slot, spec in round_.spec_by_slot.items()})
            first = len(round_.served) == len(passed)
            detail = _writing_detail(len(round_.served), round_.wanted)
            progress.doc["steps"][STEP_WRITE] = detail
            await progress.save(served=len(round_.served))
            if first:
                await progress.startable()
            for row in rows:
                yield event("question_ready", item_id=row["id"],
                            position=row["position"],
                            ready=len(round_.served), wanted=round_.wanted)
            yield status_event(STEP_WRITE, detail)


#: The statuses a session has once the student has started on it.
_BEGUN = (store.IN_PROGRESS, store.RETRY, store.COMPLETED, store.ABANDONED)


def _begun(session_id: str, user_id: str) -> bool:
    """Whether the student has started answering this session."""
    try:
        session = store.get_session(session_id, user_id=user_id)
    except Exception:  # noqa: BLE001 - unknown is "not begun": say so plainly
        logger.warning("quiz_v2: could not read %s", session_id, exc_info=True)
        return False
    return bool(session) and session.get("status") in _BEGUN


def _recommended_ms(type_key: str) -> int:
    """This type's budgeted time. An unknown key is 0 rather than a raise:
    checking already refused anything that is not a real type, so a surprise
    here means the catalog changed under a stored session, and a zero budget
    is better than a failed render."""
    found = catalog.BY_KEY.get(type_key)
    return found.recommended_ms if found else 0


def _store_items(session_id: str, passed: list[checking.Checked], sources: dict,
                 *, blueprints: dict[int, str] | None = None,
                 difficulties: dict[int, str] | None = None,
                 spare: bool = False) -> list[dict]:
    """Write one batch's surviving items; return each one's id and position.

    A question's position is the SLOT it was written for, not the order it
    arrived in. Batches finish out of order, so numbering by arrival would
    serve the planner's interleaving — warm-ups first, no two of a type in
    a row — in whatever order the model calls happened to return. A slot
    nothing passed for is a gap in the numbers; the session is read in
    position order and counted, never indexed by position.
    """
    rows = []
    for result in passed:
        candidate = result.candidate
        source = sources.get(candidate.concept_node_id or "")
        rows.append(store.item_row(
            store.ItemRow(
                id=store.new_item_id(),
                session_id=session_id,
                position=candidate.slot,
                type=candidate.type_key,
                # Spec §4: the form the item came out as, read off the
                # payload. The column was always NULL, so nothing could
                # count multi-selects or show a ranking its own caption.
                variant=catalog.variant_of(candidate.type_key, candidate.payload),
                payload=candidate.payload,
                concept_node_id=candidate.concept_node_id,
                source=source.citation() if source else {"kind": "general"},
                question_hash=candidate.hash_of(),
                # The difficulty the slot was PLANNED at. It is what the
                # retry round matches a new version on (§9.3), and an item
                # stored without it reads as "medium" whatever was asked.
                difficulty=(difficulties or {}).get(candidate.slot, "medium"),
                is_spare=spare,
                recommended_ms=_recommended_ms(candidate.type_key),
                # §6.8: the question off the student's own paper this one
                # is a twin of, keyed by the slot it was written for.
                blueprint_id=(blueprints or {}).get(candidate.slot),
                generation_meta={
                    "usefulness": result.usefulness,
                    "gate": candidate.gate_status,
                    "evidence_eligible": result.evidence_eligible,
                    # Trov #175: what the key was written from. Only course
                    # material counts (`items._commit` reads it); an item
                    # with no source decided is ungrounded, never counted.
                    "key_source": ((source.key_source if source else None)
                                   or base_grounding.provenance.KEY_UNGROUNDED),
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
            # The writer's three (§6.4 rule 5). They were dropped on the way
            # here and every generated item was stored with none, so Hint
            # answered "not available" on every question a model wrote.
            hints=list(candidate.hints),
        ))
    store.insert_items(rows)
    return [{"id": row["id"], "position": row["position"]} for row in rows]


# ── following a generation (handoff §10.2 `events`) ─────────────────────────


async def events(
    session_id: str,
    *,
    user_id: str,
    poll_s: float | None = None,
    sleep=asyncio.sleep,
) -> AsyncIterator[dict]:
    """A session's generation, replayed from the start and then followed.

    Read off the session row and the item rows, never off the process that
    is doing the writing — so it says the same thing after a reload, in a
    second tab, and on a replica that is not the one generating. The cost
    is a poll, and a generation is a few seconds long.

    Always ends in `ready` or `error`. A generation that has gone quiet for
    `STALE_AFTER_S` — the process writing it was restarted — is marked
    failed and reported, because otherwise its reader waits forever.
    """
    poll_s = EVENTS_POLL_S if poll_s is None else poll_s
    told_steps: dict[str, str] = {}
    told_items: set[str] = set()
    told_tips = False
    while True:
        snap = await asyncio.to_thread(_snapshot, session_id, user_id)
        if snap is None:
            yield event("error",
                        code=QuizV2ErrorCode.SESSION_NOT_FOUND.value,
                        retryable=False)
            return
        session, positions = snap
        doc = session.get("generation_json") or {}
        wanted = int(doc.get("wanted") or len(positions))

        steps = doc.get("steps") or {}
        for step in STEPS:
            detail = steps.get(step)
            if detail is not None and told_steps.get(step) != detail:
                told_steps[step] = detail
                yield status_event(step, detail)
            if step == STEP_CONCEPTS and step in told_steps and not told_tips:
                told_tips = True
                for tip in ((session.get("plan") or {}).get("tips") or [])[:MAX_TIPS]:
                    yield event("tip", text=tip)

        fresh = [row for row in positions if str(row["id"]) not in told_items]
        for row in fresh:
            told_items.add(str(row["id"]))
            yield event("question_ready", item_id=str(row["id"]),
                        position=int(row["position"]),
                        ready=len(told_items), wanted=wanted)

        ended = _ended(session, doc, len(positions), wanted)
        if ended is not None:
            yield ended
            return

        if _stale(doc, session):
            code = QuizV2ErrorCode.GENERATION_FAILED.value
            retryable = RETRYABLE[QuizV2ErrorCode.GENERATION_FAILED]
            await _Progress(session_id, user_id, wanted=wanted).abandon(
                doc, code, retryable=retryable)
            yield event("error", code=code, retryable=retryable)
            return

        await sleep(poll_s)


def _ended(session: dict, doc: dict, items: int, wanted: int) -> dict | None:
    """The frame a finished generation ends on, or None while it runs."""
    state = doc.get("state")
    status = session.get("status")
    done = event("ready", session_id=session["id"], items=items,
                 short=items < wanted)
    if status in _BEGUN:
        # The student is in the quiz (or has left it). However the
        # generation ended, what it wrote is the quiz: a failure now means
        # "no more questions are coming", not "you have no quiz".
        return done if state in (DONE, FAILED_STATE, None) else None
    if state == FAILED_STATE or status == store.FAILED:
        code = str(doc.get("error") or QuizV2ErrorCode.GENERATION_FAILED.value)
        retryable = doc.get("retryable")
        if retryable is None:
            retryable = code == QuizV2ErrorCode.GENERATION_FAILED.value
        return event("error", code=code, retryable=bool(retryable))
    # A row written before generation kept a `state` has none; it is
    # finished exactly when it stopped being `generating`.
    if state == DONE or (state is None and status != store.GENERATING):
        return done
    return None


def _stale(doc: dict, session: dict) -> bool:
    """Has this generation gone quiet for longer than one could take?"""
    beat = doc.get("beat") or session.get("created_at")
    if not beat:
        return False
    try:
        last = datetime.fromisoformat(str(beat).replace("Z", "+00:00"))
    except ValueError:
        return False
    if last.tzinfo is None:
        last = last.replace(tzinfo=UTC)
    return (_now() - last).total_seconds() > STALE_AFTER_S


def _snapshot(session_id: str, user_id: str) -> tuple[dict, list[dict]] | None:
    """The session row and which of its questions exist. No payload, no
    key, nothing decrypted but the plan the row read already opens."""
    session = store.get_session(session_id, user_id=user_id)
    if session is None:
        return None
    return session, store.item_positions(session_id)


# ── the detail lines the loading screen reads ───────────────────────────────


def _read_detail(chunks: int) -> str:
    if not chunks:
        return "general practice"
    return f"{chunks} passage" + ("s" if chunks != 1 else "")


def _concept_detail(count: int) -> str:
    return f"{count} concept" + ("s" if count != 1 else "")


def _writing_detail(done: int, wanted: int) -> str:
    """The third step WHILE it runs: how far along, not how it ended."""
    return f"{done} of {wanted}"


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


def start(session_id: str, *, user_id: str) -> dict:
    """Spec §7: mark `in_progress` and stamp `started_at`.

    Idempotent: a session already in progress is returned unchanged rather
    than having its start time reset, because a resumed session that
    restarted its clock would report a 40-minute quiz as a 2-minute one.
    """
    session = _require(session_id, user_id)
    if session["status"] in (store.IN_PROGRESS, store.RETRY):
        return session
    if session["status"] == store.ABANDONED:
        # Resumed (§9.2): back in progress, its first start time kept.
        return store.reopen(session, user_id=user_id)
    if not _startable(session):
        # completed, abandoned, failed, or still without a single question:
        # none of them can be started, and the student is told the quiz is
        # over rather than being left on a screen whose button does nothing.
        raise errors.session_closed()
    fields: dict = {"status": store.IN_PROGRESS, "started_at": _iso(_now())}
    store.update_session(session_id, user_id=user_id, **fields)
    return {**session, **fields}


def _startable(session: dict) -> bool:
    """A session the student may begin: it has a question to begin with.

    `ready` says so. A `generating` row is asked directly, because its
    first question is stored a moment BEFORE the row is marked ready, and a
    student told "your first question is here" in that moment must not be
    refused when they press Start.
    """
    if session["status"] == store.READY:
        return True
    return (session["status"] == store.GENERATING
            and bool(store.item_positions(str(session["id"]))))


def abandon(session_id: str, *, user_id: str) -> dict:
    """Spec §9.2 "Leave": progress kept, resumable for seven days."""
    session = _require(session_id, user_id)
    if session["status"] in (store.COMPLETED, store.ABANDONED):
        return session
    fields: dict = {"status": store.ABANDONED, "abandoned_at": _iso(_now())}
    store.update_session(session_id, user_id=user_id, **fields)
    answered, total = store.item_counts(session_id)
    telemetry.abandoned(
        user_id=user_id, session_id=session_id,
        answered=answered, total=total,
    )
    return {**session, **fields}


def complete(session_id: str, *, user_id: str) -> dict:
    """Spec §7: finalise. Claim-once.

    Evidence was written per answer, so this writes no belief and moves no
    mastery — it stamps the session and hands back the summary. A second
    call returns the stored row: a double-tapped Finish stamps nothing
    twice.
    """
    session = _require(session_id, user_id)
    if session["status"] == store.COMPLETED:
        return session
    if session["status"] not in _FINISHABLE:
        # Still being written, never begun, or failed: nothing to finish.
        raise errors.session_closed()
    fields: dict = {"status": store.COMPLETED, "completed_at": _iso(_now())}
    # Conditional on the status read above, in the same statement: of two
    # Finish requests at once, only one stamps `completed_at`.
    store.update_session(session_id, user_id=user_id,
                         only_if_status=_FINISHABLE, **fields)
    stored = _require(session_id, user_id)
    if stored["status"] == store.COMPLETED:
        return stored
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


def ready_items(session_id: str, *, user_id: str) -> dict:
    """The main round's questions that exist so far, in served order.

    Without keys, like `render`. No responses either: a question that has
    only just been written has not been answered.
    """
    _require(session_id, user_id)
    return {"items": store.session_items(session_id)}


# What Finish may close: a quiz under way, in its retry round, or left.
_FINISHABLE = (store.IN_PROGRESS, store.RETRY, store.ABANDONED)


def _require(session_id: str, user_id: str) -> dict:
    session = store.get_session(session_id, user_id=user_id)
    if session is None:
        raise errors.session_not_found()
    return session


def require_session(session_id: str, user_id: str) -> None:
    """Raise the 404 unless this session is this student's."""
    _require(session_id, user_id)


__all__ = [
    "MAX_TIPS",
    "STEPS",
    "STEP_CHECK",
    "STEP_CONCEPTS",
    "STEP_READ",
    "STEP_WRITE",
    "Opened",
    "abandon",
    "build",
    "complete",
    "event",
    "events",
    "generate",
    "open_session",
    "ready_items",
    "render",
    "require_session",
    "resumable",
    "start",
    "status_event",
]
