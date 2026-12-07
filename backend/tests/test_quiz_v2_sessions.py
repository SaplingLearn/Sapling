"""Generating and running a session (step 17; spec §6.1, §9; handoff §10.3).

The generation pipeline is driven end to end here with the model and the
database replaced by stubs, because the things worth pinning about it are
not what it writes — they are the order things happen in, and what it does
when something goes wrong:

- the session exists, with its whole plan, before any model is called;
- each question is stored as soon as its batch is checked, so the student
  can start on the first while the rest are being written;
- a generation that dies leaves a `failed` row and an `error` frame, never a
  spinner that runs forever — and a reader that joins late is told the same
  story from the row;
- slots dropped by checking are rewritten once, and a session still short is
  served short rather than failed;
- the fourth step says what actually happened, not what we hoped.
"""
from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta

import pytest

from quiz_v2_fixtures import ITEMS
from services.quiz_v2 import checking, grounding, sessions, store
from services.quiz_v2.errors import QuizV2Error, QuizV2ErrorCode
from services.quiz_v2.planner import ConceptNeed


class FakeStore:
    """Enough of `store` to run a generation, and a record of every write."""

    def __init__(self):
        self.sessions: dict[str, dict] = {}
        self.items: list[dict] = []
        self.fail_on_create = False

    def create_session(self, *, session_id, plan=None, **fields):
        if self.fail_on_create:
            raise RuntimeError("postgrest is down")
        self.sessions[session_id] = {
            "id": session_id, "status": store.GENERATING, "plan": plan or {},
            "generation_json": {}, **fields}
        return self.sessions[session_id]

    def get_session(self, session_id, *, user_id):
        found = self.sessions.get(session_id)
        return dict(found) if found else None

    def update_session(self, session_id, *, user_id, only_if_status=None, **fields):
        row = self.sessions.setdefault(session_id, {})
        if only_if_status and row.get("status") not in only_if_status:
            return
        row.update(fields)

    def insert_items(self, rows):
        self.items.extend(rows)

    def item_positions(self, session_id):
        return sorted(
            ({"id": row["id"], "position": row["position"]} for row in self.items),
            key=lambda row: row["position"])

    def item_row(self, item, *, key, hints):
        return {"id": item.id, "position": item.position, "type": item.type,
                "payload": item.payload, "key": key, "hints": hints,
                "source": item.source, "recommended_ms": item.recommended_ms,
                "generation_meta": item.generation_meta}

    def __getattr__(self, name):
        return getattr(store, name)


@pytest.fixture
def fake_store(monkeypatch):
    fake = FakeStore()
    monkeypatch.setattr(sessions, "store", fake)
    return fake


def concept(node_id="n1", name="Meiosis", **kw) -> ConceptNeed:
    return ConceptNeed(node_id=node_id, name=name, **kw)


def source(kind=grounding.GENERAL, chunks=()) -> grounding.Source:
    return grounding.Source(kind=kind, chunks=tuple(chunks))


async def _ground(_concept):
    return source()


def candidate(spec, *, type_key="mc", broken=False, prompt=None):
    fixture = ITEMS[type_key]
    return checking.Candidate(
        slot=spec.position,
        type_key=type_key,
        payload={**fixture["payload"],
                 "prompt": prompt or f"Question {spec.position}?"},
        key={"correct": [99]} if broken else fixture["key"],
        concept_node_id=getattr(spec, "concept_node_id", "n1"),
        hints=("Where do you start?", "Look at the slide.", "What comes next?"),
    )


def writer(*, type_key="mc", broken=(), always_broken=(), calls=None):
    """A stub writer.

    `broken` slots come back with an invalid key the FIRST time they are
    asked for and correctly after that; `always_broken` slots never do.
    """
    asked: dict[int, int] = {}

    async def write_batch(specs, sources, groups=None, templates=None):
        if calls is not None:
            calls.append([spec.position for spec in specs])
        out = []
        for spec in specs:
            asked[spec.position] = asked.get(spec.position, 0) + 1
            bad = spec.position in always_broken or (
                spec.position in broken and asked[spec.position] == 1)
            out.append(candidate(spec, type_key=type_key, broken=bad))
        return out

    return write_batch


def run(gen) -> list[dict]:
    async def drain():
        return [frame async for frame in gen]

    return asyncio.run(drain())


def options(**kw) -> dict:
    out = {
        "user_id": "u1",
        "course_id": "c1",
        "entry": "builder",
        "length": "quick",
        "preset": "learn",
        "types": ["mc"],
        "concepts": [concept()],
        "write_batch": writer(),
        "ground": _ground,
    }
    out.update(kw)
    return out


def generate(fake_store, **kw):
    return run(sessions.generate(**options(**kw)))


def follow(session_id, **kw) -> list[dict]:
    async def no_wait(_seconds):
        raise AssertionError("the generation was finished; nothing to wait for")

    return run(sessions.events(session_id, user_id="u1",
                               sleep=kw.pop("sleep", no_wait), **kw))


def only_session(fake_store) -> dict:
    (session,) = fake_store.sessions.values()
    return session


# ── the session comes first (handoff §10.3) ─────────────────────────────────


def test_a_session_is_opened_without_calling_a_model(fake_store):
    """The fast half: a plan and a row, so the student has somewhere to be."""
    calls = []
    kw = options(write_batch=writer(calls=calls))
    kw.pop("write_batch"), kw.pop("ground")
    opened = asyncio.run(sessions.open_session(**kw))
    session = fake_store.sessions[opened.session_id]
    assert calls == []
    assert session["status"] == store.GENERATING
    assert len(session["plan"]["slots"]) == opened.wanted == 5


def test_the_plan_carries_what_session_start_draws(fake_store):
    """Type, concept and difficulty for every slot — before any question."""
    kw = options()
    kw.pop("write_batch"), kw.pop("ground")
    opened = asyncio.run(sessions.open_session(**kw))
    slot = fake_store.sessions[opened.session_id]["plan"]["slots"][0]
    assert {"position", "type", "concept_node_id", "difficulty"} <= set(slot)


def test_a_session_that_cannot_be_opened_raises_rather_than_streaming(fake_store):
    fake_store.fail_on_create = True
    with pytest.raises(QuizV2Error) as caught:
        generate(fake_store)
    assert caught.value.code is QuizV2ErrorCode.GENERATION_FAILED


def test_a_session_row_exists_before_the_first_model_call(fake_store):
    """So a generation that dies leaves something an operator can find."""
    seen = []

    async def write_batch(specs, sources, groups=None, templates=None):
        seen.append(len(fake_store.sessions))
        return await writer()(specs, sources)

    generate(fake_store, write_batch=write_batch)
    assert seen and seen[0] == 1


# ── the four steps (§6.1) ───────────────────────────────────────────────────


def test_the_steps_arrive_in_the_order_the_loading_screen_draws_them(fake_store):
    frames = generate(fake_store)
    steps = [f["step"] for f in frames if f["event"] == "status"]
    assert list(dict.fromkeys(steps)) == list(sessions.STEPS)


def test_the_writing_step_counts_up_while_it_runs(fake_store):
    """"3 of 5", so the bar moves with the work rather than jumping at the end."""
    frames = generate(fake_store)
    details = [f["detail"] for f in frames
               if f["event"] == "status" and f["step"] == sessions.STEP_WRITE]
    assert "2 of 5" in details and details[-1] == "5 questions"


def test_a_finished_generation_says_it_is_ready(fake_store):
    frames = generate(fake_store)
    assert frames[-1]["event"] == "ready"
    assert frames[-1]["session_id"] in fake_store.sessions


def test_the_session_is_marked_ready_and_counted(fake_store):
    frames = generate(fake_store)
    session = fake_store.sessions[frames[-1]["session_id"]]
    assert session["status"] == store.READY
    assert session["generation_json"]["state"] == sessions.DONE
    assert session["generation_json"]["served"] == frames[-1]["items"]


# ── a question at a time (handoff §10.3) ────────────────────────────────────


def test_each_question_is_announced_as_it_is_stored(fake_store):
    frames = generate(fake_store)
    told = [f for f in frames if f["event"] == "question_ready"]
    assert sorted(f["position"] for f in told) == [0, 1, 2, 3, 4]
    assert {f["item_id"] for f in told} == {row["id"] for row in fake_store.items}


def test_the_first_writer_call_is_the_small_one(fake_store):
    """The student waits for question one; a call for two answers sooner
    than a call for four."""
    calls = []
    generate(fake_store, length="standard", write_batch=writer(calls=calls))
    first = next(call for call in calls if 0 in call)
    assert len(first) == sessions.FIRST_BATCH_ITEMS
    assert all(len(call) <= 4 for call in calls)


def test_the_student_can_start_before_the_last_question_is_written(fake_store):
    """The later batches here do not return until the session is `ready`.
    A generation that waited for every batch before saying so would hang."""
    async def write_batch(specs, sources, groups=None, templates=None):
        if 0 not in [spec.position for spec in specs]:
            for _ in range(200):
                if only_session(fake_store)["status"] == store.READY:
                    break
                await asyncio.sleep(0.005)
            else:
                raise AssertionError("never became ready")
        return await writer()(specs, sources)

    frames = generate(fake_store, length="standard", write_batch=write_batch)
    assert frames[-1]["event"] == "ready"
    assert frames[-1]["items"] == 12


def test_a_question_keeps_the_slot_it_was_planned_for(fake_store):
    """Batches finish in any order; the planner's interleaving must not."""
    async def write_batch(specs, sources, groups=None, templates=None):
        # The first batch is the slowest to come back.
        if 0 in [spec.position for spec in specs]:
            await asyncio.sleep(0.02)
        return await writer()(specs, sources)

    generate(fake_store, length="standard", write_batch=write_batch)
    assert sorted(row["position"] for row in fake_store.items) == list(range(12))
    by_position = {row["position"]: row for row in fake_store.items}
    assert by_position[7]["payload"]["prompt"] == "Question 7?"


def test_a_slot_nothing_passed_for_is_a_gap_not_a_renumbering(fake_store):
    generate(fake_store, length="standard", write_batch=writer(always_broken={3}))
    assert sorted(row["position"] for row in fake_store.items) == [
        p for p in range(12) if p != 3]


def test_the_writers_hints_are_stored_with_the_question(fake_store):
    """They were dropped on the way to the store, so Hint answered "not
    available" on every question a model wrote."""
    generate(fake_store)
    assert all(len(row["hints"]) == 3 for row in fake_store.items)


def test_one_quiz_never_asks_the_same_question_twice(fake_store):
    """Two batches written apart can write the same question."""
    async def write_batch(specs, sources, groups=None, templates=None):
        return [candidate(spec, prompt="The same question?") for spec in specs]

    frames = generate(fake_store, write_batch=write_batch)
    assert len(fake_store.items) == 1
    assert frames[-1]["code"] == QuizV2ErrorCode.NOT_ENOUGH_ITEMS.value


# ── what happens when it goes wrong (§11) ───────────────────────────────────


async def explode(_specs, _sources, _groups=None, _templates=None):
    raise RuntimeError("the model went away")


def test_a_writer_that_raises_ends_in_an_error_frame_not_a_hang(fake_store):
    frames = generate(fake_store, write_batch=explode)
    assert frames[-1]["event"] == "error"
    assert frames[-1]["code"] == QuizV2ErrorCode.GENERATION_FAILED.value
    assert frames[-1]["retryable"] is True


def test_a_failed_generation_marks_the_session_failed(fake_store):
    generate(fake_store, write_batch=explode)
    session = only_session(fake_store)
    assert session["status"] == store.FAILED
    assert session["generation_json"]["state"] == sessions.FAILED_STATE
    assert session["generation_json"]["error"] == (
        QuizV2ErrorCode.GENERATION_FAILED.value)


def test_one_batch_failing_costs_that_batch_not_the_quiz(fake_store):
    """§6.4: the other calls' questions are real, and the missing slots get
    their one rewrite."""
    state = {"failed": False}

    async def flaky(specs, sources, groups=None, templates=None):
        if not state["failed"] and 0 in [spec.position for spec in specs]:
            state["failed"] = True
            raise RuntimeError("one call timed out")
        return await writer()(specs, sources)

    frames = generate(fake_store, length="standard", write_batch=flaky)
    assert frames[-1]["event"] == "ready"
    assert frames[-1]["items"] == 12


def test_too_few_surviving_items_is_its_own_code(fake_store):
    """Not a generic failure: the screen offers Setup, because retrying the
    same plan fails the same way."""
    frames = generate(fake_store, write_batch=writer(always_broken=range(5)))
    assert frames[-1]["code"] == QuizV2ErrorCode.NOT_ENOUGH_ITEMS.value
    assert frames[-1]["retryable"] is False


def test_a_dropped_slot_is_rewritten_once(fake_store):
    """§6.5 step 5: the holes, not the tail of the plan."""
    calls = []
    frames = generate(fake_store, length="standard",
                      write_batch=writer(broken={2, 9}, calls=calls))
    assert frames[-1]["items"] == 12 and frames[-1]["short"] is False
    assert sorted(calls[-1]) == [2, 9]


def test_a_short_session_is_served_rather_than_failed(fake_store):
    """§11: a few drops shorten the quiz; they do not fail it."""
    frames = generate(fake_store, length="standard",
                      write_batch=writer(always_broken={1, 6}))
    assert frames[-1]["event"] == "ready"
    assert frames[-1]["items"] == 10


def test_a_short_session_says_it_is_short(fake_store):
    """So the client can say "we could only build 10 of 12" rather than
    letting the student wonder."""
    frames = generate(fake_store, length="standard",
                      write_batch=writer(always_broken={1, 6}))
    assert frames[-1]["short"] is True


def test_a_full_session_is_not_marked_short(fake_store):
    frames = generate(fake_store, length="quick")
    assert frames[-1]["short"] is False


def test_under_three_fifths_of_the_quiz_is_not_the_quiz(fake_store):
    """Handoff §10.3: seven of twelve is "we couldn't build this", not a
    quiz the student did not ask for."""
    frames = generate(fake_store, length="standard",
                      write_batch=writer(always_broken=range(7, 12)))
    assert frames[-1]["code"] == QuizV2ErrorCode.NOT_ENOUGH_ITEMS.value


def test_the_minimum_is_three_and_three_fifths():
    def served(n):
        return [object()] * n

    assert checking.enough_to_serve(served(3), 5)
    assert not checking.enough_to_serve(served(2), 5)
    assert checking.enough_to_serve(served(8), 12)
    assert not checking.enough_to_serve(served(7), 12)
    assert checking.enough_to_serve(served(12), 20)
    assert not checking.enough_to_serve(served(11), 20)


def test_a_student_already_answering_keeps_their_quiz(fake_store):
    """The questions in front of them are real. A later batch failing must
    not take the session away, or walk its status back."""
    async def write_batch(specs, sources, groups=None, templates=None):
        if 0 in [spec.position for spec in specs]:
            return await writer()(specs, sources)
        # By the time the rest come back empty, the student has pressed Start.
        only_session(fake_store)["status"] = store.IN_PROGRESS
        return []

    frames = generate(fake_store, length="standard", write_batch=write_batch)
    session = only_session(fake_store)
    assert frames[-1]["event"] == "ready" and frames[-1]["short"] is True
    assert session["status"] == store.IN_PROGRESS
    assert session["generation_json"]["state"] == sessions.DONE


# ── following a generation (handoff §10.2 `events`) ─────────────────────────


def test_a_late_reader_is_told_the_whole_story(fake_store):
    """After a reload there is no stream to have missed: the steps, the
    questions and the ending are read back off the rows."""
    live = generate(fake_store, concepts=[concept(stale=True)])
    replayed = follow(live[-1]["session_id"])
    assert [f["step"] for f in replayed if f["event"] == "status"] == list(
        sessions.STEPS)
    assert [f["text"] for f in replayed if f["event"] == "tip"] == [
        "Meiosis is due for review."]
    assert [f["position"] for f in replayed
            if f["event"] == "question_ready"] == [0, 1, 2, 3, 4]
    assert replayed[-1] == live[-1]


def test_a_reader_waits_while_the_generation_runs(fake_store):
    """And is told about each question as its row appears."""
    kw = options()
    kw.pop("write_batch"), kw.pop("ground")
    opened = asyncio.run(sessions.open_session(**kw))
    session = fake_store.sessions[opened.session_id]
    session["generation_json"] = {
        "state": sessions.RUNNING, "wanted": 5, "steps": {},
        "beat": datetime.now(UTC).isoformat()}
    polls = []

    async def advance(_seconds):
        polls.append(1)
        if len(polls) == 1:
            fake_store.items.append({"id": "qi_a", "position": 0})
        else:
            session["generation_json"]["state"] = sessions.DONE
            session["status"] = store.READY

    frames = follow(opened.session_id, sleep=advance)
    assert [f["event"] for f in frames] == ["question_ready", "ready"]
    assert frames[-1] == {"event": "ready", "session_id": opened.session_id,
                          "items": 1, "short": True}


def test_a_failed_generation_is_replayed_as_its_error(fake_store):
    generate(fake_store, write_batch=writer(always_broken=range(5)))
    frames = follow(only_session(fake_store)["id"])
    assert frames[-1] == {
        "event": "error", "code": QuizV2ErrorCode.NOT_ENOUGH_ITEMS.value,
        "retryable": False}


def test_a_generation_that_went_quiet_is_reported_not_waited_for(fake_store):
    """The process writing it was restarted. Its reader must not spin."""
    kw = options()
    kw.pop("write_batch"), kw.pop("ground")
    opened = asyncio.run(sessions.open_session(**kw))
    session = fake_store.sessions[opened.session_id]
    long_ago = datetime.now(UTC) - timedelta(seconds=sessions.STALE_AFTER_S + 5)
    session["generation_json"] = {
        "state": sessions.RUNNING, "wanted": 5,
        "steps": {sessions.STEP_READ: "general practice"},
        "beat": long_ago.isoformat()}

    frames = follow(opened.session_id)
    assert frames[-1]["event"] == "error" and frames[-1]["retryable"] is True
    assert session["status"] == store.FAILED
    assert session["generation_json"]["steps"] == {
        sessions.STEP_READ: "general practice"}


def test_a_session_that_is_not_yours_is_an_error_frame(fake_store):
    frames = follow("qs_missing")
    assert frames == [{"event": "error", "retryable": False,
                       "code": QuizV2ErrorCode.SESSION_NOT_FOUND.value}]


def test_a_generation_that_failed_under_a_started_quiz_just_ends(fake_store):
    """"No more questions are coming", not "you have no quiz"."""
    generate(fake_store)
    session = only_session(fake_store)
    session["status"] = store.IN_PROGRESS
    session["generation_json"]["state"] = sessions.FAILED_STATE
    frames = follow(session["id"])
    assert frames[-1]["event"] == "ready"


# ── what the fourth step says ───────────────────────────────────────────────


def test_all_verified_is_claimed_only_when_nothing_was_dropped():
    assert sessions._check_detail(5, {}) == "All verified"


def test_a_session_that_replaced_questions_says_so():
    """Reporting "All verified" after quietly replacing three broken
    questions would be reporting the outcome we wanted."""
    detail = sessions._check_detail(5, {checking.SHAPE: 3})
    assert "replaced" in detail and "3" in detail


def test_the_reading_step_counts_passages_not_an_estimate():
    assert sessions._read_detail(42) == "42 passages"
    assert sessions._read_detail(1) == "1 passage"


def test_a_session_with_no_material_says_general_practice():
    """Rather than "0 passages", which reads as a failure to find them."""
    assert sessions._read_detail(0) == "general practice"


# ── tips (§6.1) ─────────────────────────────────────────────────────────────


def test_a_tip_is_about_this_students_plan_or_it_is_not_sent():
    """Generic study tips are the client's job; the server's are the ones
    that need their data."""
    tips = sessions._tips([concept(has_misconception=True)])
    assert tips and "Meiosis" in tips[0]


def test_a_stale_concept_is_worth_a_tip():
    assert "due for review" in sessions._tips([concept(stale=True)])[0]


def test_a_concept_with_nothing_to_say_gets_no_tip():
    assert sessions._tips([concept()]) == []


def test_at_most_three_tips_ride_the_loading_screen(fake_store):
    many = [concept(node_id=f"n{i}", name=f"C{i}", has_misconception=True)
            for i in range(6)]
    frames = generate(fake_store, concepts=many, length="deep")
    assert len([f for f in frames if f["event"] == "tip"]) <= sessions.MAX_TIPS


# ── starting (§7) ───────────────────────────────────────────────────────────


def _session_at(fake_store, status, *, items=0):
    fake_store.sessions["qs_1"] = {"id": "qs_1", "status": status}
    fake_store.items = [{"id": f"qi_{n}", "position": n} for n in range(items)]


def test_a_ready_session_starts(fake_store):
    _session_at(fake_store, store.READY, items=1)
    assert sessions.start("qs_1", user_id="u1")["status"] == store.IN_PROGRESS


def test_a_session_starts_the_moment_its_first_question_is_stored(fake_store):
    """The row is marked ready a write AFTER the question is stored. A
    student told about the question in between must not be refused."""
    _session_at(fake_store, store.GENERATING, items=1)
    out = sessions.start("qs_1", user_id="u1")
    assert out["status"] == store.IN_PROGRESS
    assert fake_store.sessions["qs_1"]["status"] == store.IN_PROGRESS


def test_a_session_with_no_question_yet_cannot_be_started(fake_store):
    _session_at(fake_store, store.GENERATING)
    with pytest.raises(QuizV2Error) as caught:
        sessions.start("qs_1", user_id="u1")
    assert caught.value.code is QuizV2ErrorCode.SESSION_CLOSED


def test_starting_twice_keeps_the_first_start_time(fake_store):
    _session_at(fake_store, store.READY, items=1)
    first = sessions.start("qs_1", user_id="u1")["started_at"]
    fake_store.sessions["qs_1"]["started_at"] = first
    assert sessions.start("qs_1", user_id="u1")["started_at"] == first


# ── the stopwatch (§9.5) ────────────────────────────────────────────────────


def test_time_on_one_item_is_clamped_to_half_an_hour(monkeypatch):
    """Thirty minutes on one question is someone who walked away."""
    monkeypatch.setattr(sessions, "_require", lambda *a, **k: {"id": "qs_1"})
    monkeypatch.setattr(sessions.store, "update_session", lambda *a, **k: None)
    out = sessions.heartbeat("qs_1", user_id="u1", elapsed_ms=10 ** 9,
                             per_item={"qi_1": 10 ** 9})
    assert out["per_item"]["qi_1"] == sessions.MAX_ITEM_MS


def test_elapsed_time_cannot_exceed_the_work_it_accounts_for(monkeypatch):
    """A client reporting more than the sum of its items has a bug or is
    being edited, and the stored number is in their history forever."""
    monkeypatch.setattr(sessions, "_require", lambda *a, **k: {"id": "qs_1"})
    monkeypatch.setattr(sessions.store, "update_session", lambda *a, **k: None)
    out = sessions.heartbeat("qs_1", user_id="u1", elapsed_ms=999_999,
                             per_item={"qi_1": 1000, "qi_2": 2000})
    assert out["elapsed_ms"] == 3000


def test_negative_time_reads_as_zero(monkeypatch):
    monkeypatch.setattr(sessions, "_require", lambda *a, **k: {"id": "qs_1"})
    monkeypatch.setattr(sessions.store, "update_session", lambda *a, **k: None)
    out = sessions.heartbeat("qs_1", user_id="u1", elapsed_ms=-5)
    assert out["elapsed_ms"] == 0


# ── generation does not serialise what it can overlap ───────────────────────


def test_the_concepts_are_grounded_concurrently(fake_store):
    """A deep session plans twenty concepts and each retrieval is a network
    round trip. Doing them in turn would make the student watch twenty of
    them end to end, and nothing about one concept's material depends on
    another's."""
    import asyncio as _asyncio

    in_flight = 0
    peak = 0

    async def slow_ground(_concept):
        nonlocal in_flight, peak
        in_flight += 1
        peak = max(peak, in_flight)
        await _asyncio.sleep(0)
        in_flight -= 1
        return source()

    many = [concept(node_id=f"n{i}", name=f"C{i}") for i in range(6)]
    generate(fake_store, concepts=many, length="deep", ground=slow_ground)
    assert peak > 1, "grounding ran one concept at a time"


def test_one_concepts_retrieval_failing_does_not_fail_the_session(fake_store):
    """Nineteen grounded items and one general one is still a quiz."""
    async def flaky(c):
        if c.node_id == "n1":
            raise RuntimeError("that document is unreachable")
        return source()

    many = [concept(node_id=f"n{i}", name=f"C{i}") for i in range(3)]
    frames = generate(fake_store, concepts=many, length="quick", ground=flaky)
    assert frames[-1]["event"] == "ready"
