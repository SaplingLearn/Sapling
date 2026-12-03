"""Generating and running a session (step 17; spec §6.1, §9).

The generation pipeline is driven end to end here with the model and the
database replaced by stubs, because the things worth pinning about it are
not what it writes — they are what it does when something goes wrong:

- a generation that dies leaves a `failed` row and an `error` frame, never a
  spinner that runs forever;
- items dropped by checking are topped up once, and a session still short is
  served short rather than failed;
- the fourth step says what actually happened, not what we hoped.
"""
from __future__ import annotations

import asyncio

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

    def create_session(self, *, session_id, **fields):
        if self.fail_on_create:
            raise RuntimeError("postgrest is down")
        self.sessions[session_id] = {"id": session_id, **fields}
        return self.sessions[session_id]

    def update_session(self, session_id, *, user_id, **fields):
        self.sessions.setdefault(session_id, {}).update(fields)

    def insert_items(self, rows):
        self.items.extend(rows)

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


def writer(*, type_key="mc", broken=0):
    """A stub writer. `broken` of each batch come back with an invalid key."""
    def write(specs, _sources):
        out = []
        for n, spec in enumerate(specs):
            fixture = ITEMS[type_key]
            out.append(checking.Candidate(
                slot=n,
                type_key=type_key,
                payload={**fixture["payload"], "prompt": f"Question {n}?"},
                key={"correct": [99]} if n < broken else fixture["key"],
                concept_node_id=getattr(spec, "concept_node_id", "n1"),
            ))
        return out

    async def write_batch(specs, sources, groups=None, templates=None):
        return write(specs, sources)

    return write_batch


def run(gen) -> list[dict]:
    async def drain():
        return [frame async for frame in gen]

    return asyncio.run(drain())


def generate(fake_store, *, write_batch=None, **kw):
    options = {
        "user_id": "u1",
        "course_id": "c1",
        "entry": "builder",
        "length": "quick",
        "preset": "learn",
        "types": ["mc"],
        "concepts": [concept()],
        "write_batch": write_batch or writer(),
        "ground": _ground,
    }
    options.update(kw)
    return run(sessions.generate(**options))


# ── the four steps (§6.1) ───────────────────────────────────────────────────


def test_the_steps_arrive_in_the_order_the_loading_screen_draws_them(fake_store):
    frames = generate(fake_store)
    steps = [f["step"] for f in frames if f["event"] == "status"]
    assert steps == list(sessions.STEPS)


def test_a_finished_generation_says_it_is_ready(fake_store):
    frames = generate(fake_store)
    assert frames[-1]["event"] == "ready"
    assert frames[-1]["session_id"] in fake_store.sessions


def test_the_session_is_marked_ready_and_counted(fake_store):
    frames = generate(fake_store)
    session = fake_store.sessions[frames[-1]["session_id"]]
    assert session["status"] == store.READY
    assert session["generation_json"]["served"] == frames[-1]["items"]


def test_the_items_are_written_in_served_order(fake_store):
    generate(fake_store)
    assert [row["position"] for row in fake_store.items] == list(
        range(len(fake_store.items)))


def test_a_session_row_exists_before_the_first_model_call(fake_store):
    """So a generation that dies leaves something an operator can find."""
    calls = []

    async def write_batch(specs, sources, groups=None, templates=None):
        calls.append(len(fake_store.sessions))
        return writer()(specs, sources)

    async def never(specs, sources, groups=None, templates=None):
        return await write_batch(specs, sources, groups)

    generate(fake_store, write_batch=never)
    assert calls and calls[0] == 1


# ── what happens when it goes wrong (§11) ───────────────────────────────────


def test_a_writer_that_raises_ends_in_an_error_frame_not_a_hang(fake_store):
    async def explode(_specs, _sources, _groups=None, _templates=None):
        raise RuntimeError("the model went away")

    frames = generate(fake_store, write_batch=explode)
    assert frames[-1]["event"] == "error"
    assert frames[-1]["code"] == QuizV2ErrorCode.GENERATION_FAILED.value
    assert frames[-1]["retryable"] is True


def test_a_failed_generation_marks_the_session_failed(fake_store):
    async def explode(_specs, _sources, _groups=None, _templates=None):
        raise RuntimeError("the model went away")

    generate(fake_store, write_batch=explode)
    assert all(s["status"] == store.FAILED for s in fake_store.sessions.values())


def test_a_session_that_cannot_be_opened_raises_rather_than_streaming(fake_store):
    fake_store.fail_on_create = True
    with pytest.raises(QuizV2Error) as caught:
        generate(fake_store)
    assert caught.value.code is QuizV2ErrorCode.GENERATION_FAILED


def test_too_few_surviving_items_is_its_own_code(fake_store):
    """Not a generic failure: the screen offers Setup, because retrying the
    same plan fails the same way."""
    frames = generate(fake_store, write_batch=writer(broken=99))
    assert frames[-1]["code"] == QuizV2ErrorCode.NOT_ENOUGH_ITEMS.value
    assert frames[-1]["retryable"] is False


def test_a_short_session_is_served_rather_than_failed(fake_store):
    """§11: a few drops shorten the quiz; they do not fail it."""
    frames = generate(fake_store, length="standard", write_batch=writer(broken=2))
    assert frames[-1]["event"] == "ready"
    assert frames[-1]["items"] >= checking.MIN_SERVABLE_ITEMS


def test_a_short_session_says_it_is_short(fake_store):
    """So the client can say "we could only build 9 of 12" rather than
    letting the student wonder."""
    frames = generate(fake_store, length="standard", write_batch=writer(broken=2))
    assert frames[-1]["short"] is True


def test_a_full_session_is_not_marked_short(fake_store):
    frames = generate(fake_store, length="quick")
    assert frames[-1]["short"] is False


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
