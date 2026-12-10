"""#725: what a COLD flag read costs, and which way it fails.

Two bounds on the one read a cold cache needs:

* single-flight (#771): N concurrent cold callers cost ONE store read, on the
  threadpool and from the event loop alike, and the waiting never happens on
  the loop;
* a wall-clock deadline (#725): the leader's whole fill — the version row and
  every page of both config tables — spends one STORE_DEADLINE_S budget, after
  which it is an outage, not a longer wait.

Both fail CLOSED, to variants[0] ("off"). That is the safe side for a flag
gating an unfinished feature, and `last_known_flag_on` is the one documented
exception, for a flag whose "on" IS the protection (`crisis_support`): the
tests below pin that a deadline-exceeded fill still looks like an outage to
it, because answering it as plain configuration would silently drop the
crisis card.
"""
import asyncio
import threading
import time
from unittest.mock import MagicMock, patch

import httpx
import pytest

from services import feature_flags as ff

KEY = "hide_quiz"  # registry: ("off", "on"), client_visible


def _row(default="off"):
    return {"key": KEY, "default_variant": default, "rollout_percent": 0,
            "rollout_variant": None, "updated_at": None, "updated_by": None}


@pytest.fixture(autouse=True)
def _fresh_warnings():
    """`_warned` is process-wide and survives `clear_feature_flags_cache`, so
    a warn-once assertion here must not inherit another test's outage."""
    ff._warned.clear()
    yield
    ff._warned.clear()


@pytest.fixture
def clock(monkeypatch):
    """A frozen monotonic clock that only the reads below move, so "a slow
    store" is a number, not a sleep."""
    now = [1000.0]
    monkeypatch.setattr(ff.time, "monotonic", lambda: now[0])
    return now


def _store(clock, *, version=None, costs=None, pages=0):
    """table() factory recording (table, timeout) per read and charging the
    frozen clock `costs[table]` seconds for it. `pages`: how many FULL pages
    `feature_flag_targets` answers with before the short one that ends
    `page_all`; 0 (the default) is a one-read table."""
    reads: list[tuple[str, float | None]] = []
    costs = costs or {}

    def factory(name):
        m = MagicMock()

        def charge(k):
            reads.append((name, k.get("timeout")))
            clock[0] += costs.get(name, 0.0)

        if name == "feature_flags_version":
            def select(*a, **k):
                charge(k)
                return [{"version": version}] if version is not None else []
            m.select.side_effect = select
        elif name == "feature_flags":
            def swc(*a, **k):
                charge(k)
                return ([_row("on")] if not k.get("offset") else []), 1
            m.select_with_count.side_effect = swc
        elif name == "feature_flag_targets":
            def swc(*a, **k):
                charge(k)
                # A FULL page keeps page_all going; `pages` of them, then one
                # short page ends it.
                offset, limit = k.get("offset") or 0, k.get("limit") or 1000
                if offset // limit < pages:
                    return [{"flag_key": "unrelated", "target_type": "user",
                             "target_id": str(i), "variant": "off"}
                            for i in range(limit)], 0
                return [], 0
            m.select_with_count.side_effect = swc
        else:
            m.select.return_value = []
        return m

    return factory, reads


# ── the wall-clock deadline ─────────────────────────────────────────────────


def test_a_healthy_fill_still_gets_the_full_per_read_bound(clock):
    """The deadline must not tighten a fill that is answering: every read
    still gets STORE_TIMEOUT_S, which is what the per-read contract says."""
    factory, reads = _store(clock, version=3)
    with patch("services.feature_flags.table", side_effect=factory):
        assert ff.flag_variant(KEY, "u1") == "on"
    assert [n for n, _ in reads] == ["feature_flags_version", "feature_flags",
                                     "feature_flag_targets"]
    assert all(t == ff.STORE_TIMEOUT_S for _, t in reads)
    assert not ff.store_unreadable()


def test_a_slow_version_read_spends_the_budget_and_the_pages_never_start(clock):
    """The version row is the fill's first read, so it spends the same budget:
    a store that answers it slowly enough leaves nothing for the config, and
    the fill gives up instead of waiting out two more bounded reads."""
    factory, reads = _store(clock, version=3,
                            costs={"feature_flags_version": ff.STORE_DEADLINE_S})
    with patch("services.feature_flags.table", side_effect=factory):
        r = ff.explain(KEY, "u1")
    assert (r.variant, r.step, r.detail) == ("off", "fail_closed", ff.STORE_UNREADABLE)
    assert [n for n, _ in reads] == ["feature_flags_version"]
    assert ff.store_unreadable(), "too slow to answer is an outage: take the cooldown"


def test_a_slow_first_page_leaves_the_second_table_unread(clock):
    """The gap #725 names: `read_config`'s reads are SEQUENTIAL, so the
    per-read bound alone let a slow-but-alive store charge one cold read the
    sum of them. One budget covers both tables."""
    factory, reads = _store(clock, version=3,
                            costs={"feature_flags": ff.STORE_DEADLINE_S})
    with patch("services.feature_flags.table", side_effect=factory):
        r = ff.explain(KEY, "u1")
    assert (r.variant, r.step, r.detail) == ("off", "fail_closed", ff.STORE_UNREADABLE)
    assert [n for n, _ in reads] == ["feature_flags_version", "feature_flags"]
    assert ff.store_unreadable()


def test_a_later_read_is_granted_only_what_is_left(clock):
    """A read is never granted more than the budget that remains, so the
    series cannot walk past the deadline one bounded read at a time."""
    spent = ff.STORE_DEADLINE_S - 1.0
    factory, reads = _store(clock, version=3, costs={"feature_flags": spent})
    with patch("services.feature_flags.table", side_effect=factory):
        ff.explain(KEY, "u1")
    assert reads[1] == ("feature_flags", ff.STORE_TIMEOUT_S)
    assert reads[2] == ("feature_flag_targets", 1.0), "clamped to what is left"


def test_paging_cannot_outlast_the_budget(clock):
    """`page_all` takes ONE timeout for every page it reads, so a
    `feature_flag_targets` grown past one page would otherwise be granted the
    per-read bound again per page, for as many pages as the table has. The
    budget is checked before each page, so paging stops with it."""
    factory, reads = _store(clock, version=3, pages=50,
                            costs={"feature_flag_targets": 1.0})
    with patch("services.feature_flags.table", side_effect=factory):
        r = ff.explain(KEY, "u1")
    assert (r.step, r.detail) == ("fail_closed", ff.STORE_UNREADABLE)
    # 7.5 s of budget at a second a page: eight pages read, and the ninth —
    # the first whose turn comes with the budget gone — is never requested,
    # though the table has 50 of them.
    pages = [t for n, t in reads if n == "feature_flag_targets"]
    assert pages == [ff.STORE_TIMEOUT_S] * 8


def test_the_deadline_is_an_outage_not_a_data_bug(clock, caplog):
    """A fill that ran out of time reports as an outage — one warning, the
    cooldown, and `store_unreadable()` so GET /api/flags still says
    `degraded` — and is news again once the store answers."""
    slow, good = (_store(clock, version=3,
                         costs={"feature_flags": ff.STORE_DEADLINE_S})[0],
                  _store(clock, version=3)[0])
    with caplog.at_level("WARNING", logger="sapling.feature_flags"):
        with patch("services.feature_flags.table", side_effect=slow):
            ff.flag_variant(KEY, "u1")
            ff.flag_variant(KEY, "u1")  # same outage: no second read, no second warning
        assert ff.store_unreadable()
        ff._store_down_until = 0.0  # the window passes
        with patch("services.feature_flags.table", side_effect=good):
            assert ff.flag_variant(KEY, "u1") == "on"
        ff.clear_feature_flags_cache()
        with patch("services.feature_flags.table", side_effect=slow):
            ff.flag_variant(KEY, "u1")
    timed_out = [r for r in caplog.records if "did not answer a cold read" in r.getMessage()]
    assert len(timed_out) == 2, [r.getMessage() for r in caplog.records]


def test_the_admin_path_has_no_deadline(clock):
    """ADR 0029: /admin's fresh read keeps the connection's normal timeout.
    Bounding it would turn a slow admin page into a fail-closed answer for
    the admin who is trying to fix the store."""
    factory, reads = _store(clock, version=3,
                            costs={"feature_flags": ff.STORE_DEADLINE_S * 10})
    with patch("services.feature_flags.table", side_effect=factory):
        assert ff.explain(KEY, "u1", fresh=True).variant == "on"
    assert [n for n, _ in reads] == ["feature_flags_version", "feature_flags",
                                     "feature_flag_targets"]
    assert [t for n, t in reads if n != "feature_flags_version"] == [None, None]


# ── direction of failure, per class of flag ─────────────────────────────────


def test_every_flag_fails_to_its_off_variant(clock, monkeypatch):
    """The whole REGISTRY, not just one flag: a timed-out fill answers
    variants[0] for each — the safe side for a flag that gates an unfinished
    or risky feature, which is what every entry here is."""
    for key in ff.REGISTRY:  # the suite arms some kill switches; an env
        monkeypatch.delenv(f"SAPLING_FLAG_{key.upper()}", raising=False)  # override
    factory, _ = _store(clock, costs={"feature_flags": ff.STORE_DEADLINE_S})
    with patch("services.feature_flags.table", side_effect=factory):
        for key, fd in ff.REGISTRY.items():
            r = ff.explain(key, "u1")
            assert (r.variant, r.step) == (fd.variants[0], "fail_closed"), key
            assert r.detail == ff.STORE_UNREADABLE, key


def test_a_seeded_on_flag_still_answers_from_the_last_snapshot(clock):
    """The one class that must NOT fail off: a flag seeded "on" because its
    "on" is the protection (`crisis_support`, sec2 M11). It reads through
    `last_known_flag_on`, which keys on an outage — so a deadline-exceeded
    fill has to look like one, or the crisis card would silently stop.
    """
    key = "crisis_support"
    warm, _ = _store(clock, version=3)

    def seeded_on(name):
        m = warm(name)
        if name == "feature_flags":
            m.select_with_count.side_effect = lambda *a, **k: (
                ([{**_row("on"), "key": key}] if not k.get("offset") else []), 1)
        return m

    with patch("services.feature_flags.table", side_effect=seeded_on):
        assert ff.last_known_flag_on(key, "u1") is True  # read while the store answers
    clock[0] += ff.snapshot_ttl_s() + 1  # the snapshot goes stale: the next read is cold
    slow, _ = _store(clock, version=3, costs={"feature_flags": ff.STORE_DEADLINE_S})
    with patch("services.feature_flags.table", side_effect=slow):
        assert ff.flag_on(key, "u1") is False, "a plain read fails closed"
        assert ff.last_known_flag_on(key, "u1") is True, "the protection survives"


def test_the_client_sees_degraded_not_a_wall_of_off(clock):
    """A timed-out fill is reported, so the frontend keeps its last-known nav
    flags instead of un-hiding every hidden feature (#771)."""
    factory, reads = _store(clock, version=3,
                            costs={"feature_flags": ff.STORE_DEADLINE_S})
    with patch("services.feature_flags.table", side_effect=factory):
        resolved = ff.resolved_client_flags("u1")
    assert set(resolved.values()) == {"off"}
    assert ff.store_unreadable() is True
    assert len([n for n, _ in reads if n == "feature_flags"]) == 1, "one read for all of them"


# ── single-flight, on the threadpool and on the loop ────────────────────────


def test_waiters_never_outlast_the_leaders_budget(monkeypatch):
    """A waiter's bound is the leader's own deadline, not a separate guess:
    a leader wedged past it releases its waiters instead of holding them."""
    monkeypatch.setattr(ff, "STORE_DEADLINE_S", 0.2)
    monkeypatch.setattr(ff, "FOLLOWER_GRACE_S", 0.05)
    monkeypatch.setenv(ff.VERSION_CHECK_ENV, "0")
    wedged = threading.Event()
    errors: list = []

    def hung_read(**_k):
        wedged.wait(5)  # a read the budget cannot interrupt (httpx owns it)
        return ff.Snapshot(flags={}, targets={})

    def wait_on_it():
        try:
            ff._get_snapshot()
        except BaseException as exc:  # noqa: BLE001 - recording what waiters got
            errors.append(exc)

    with patch("services.feature_flags.read_config", side_effect=hung_read):
        leader = threading.Thread(target=wait_on_it)
        leader.start()
        time.sleep(0.05)
        waiters = [threading.Thread(target=wait_on_it) for _ in range(4)]
        for t in waiters:
            t.start()
        for t in waiters:
            t.join(3)
        assert not any(t.is_alive() for t in waiters), "a waiter outlasted the budget"
        assert len(errors) == 4
        assert all(isinstance(e, ff.StoreUnreadable) for e in errors)
        wedged.set()
        leader.join(3)


def test_concurrent_cold_reads_on_the_loop_read_the_store_once():
    """`explain_off_loop` is the event loop's only way in: the waiting is a
    `threading.Event` inside `asyncio.to_thread`, never a lock held across an
    await — so the loop keeps running tasks while the fill is in flight, and
    the eight turns still cost one read."""
    calls: list[int] = []
    gate = threading.Event()

    def slow_read(**_k):
        calls.append(1)
        gate.wait(5)
        return ff.Snapshot(flags={}, targets={})

    async def scenario():
        ticks = 0

        async def tick():
            nonlocal ticks
            while True:
                ticks += 1
                await asyncio.sleep(0.005)

        ticker = asyncio.create_task(tick())
        resolves = asyncio.gather(*(ff.explain_off_loop(KEY, f"u{i}") for i in range(8)))
        await asyncio.sleep(0.1)  # the loop must be LIVE while the fill blocks
        moved = ticks
        assert moved > 1, "the event loop was blocked by a cold flag read"
        gate.set()
        out = await asyncio.wait_for(resolves, 5)
        ticker.cancel()
        return out

    with patch("services.feature_flags.read_config", side_effect=slow_read):
        results = asyncio.run(scenario())
    assert len(calls) == 1, "eight concurrent cold reads, one store read"
    assert {r.variant for r in results} == {"off"}


def test_the_on_loop_half_never_joins_a_flight():
    """`cached_explain` answers or returns None; it must never wait on the
    leader, which would block the loop for the whole budget."""
    gate = threading.Event()
    started = threading.Event()

    def slow_read(**_k):
        started.set()
        gate.wait(5)
        return ff.Snapshot(flags={}, targets={})

    with patch("services.feature_flags.read_config", side_effect=slow_read):
        leader = threading.Thread(target=ff._get_snapshot)
        leader.start()
        assert started.wait(5)
        began = time.monotonic()
        assert ff.cached_explain(KEY, "u1") is None  # cold: answer later, off-loop
        assert time.monotonic() - began < 0.5, "cached_explain waited on the flight"
        gate.set()
        leader.join(5)


def test_a_timed_out_leader_fails_its_waiters_closed(monkeypatch):
    """The leader's deadline is the waiters' answer too: they get the same
    StoreUnreadable, so nobody re-reads a store that just ran out of time."""
    monkeypatch.setenv(ff.VERSION_CHECK_ENV, "0")
    gate = threading.Event()
    seen: list = []

    def timing_out(**_k):
        gate.wait(5)
        raise ff.StoreDeadlineExceeded("budget gone")

    def call():
        try:
            ff._get_snapshot()
        except BaseException as exc:  # noqa: BLE001 - recording what callers got
            seen.append(exc)

    with patch("services.feature_flags.read_config", side_effect=timing_out) as rc:
        threads = [threading.Thread(target=call) for _ in range(4)]
        for t in threads:
            t.start()
        time.sleep(0.05)
        gate.set()
        for t in threads:
            t.join(5)
    assert rc.call_count == 1
    assert len(seen) == 4 and all(isinstance(e, ff.StoreUnreadable) for e in seen)
    assert ff.store_unreadable(), "the cooldown is taken once, by the leader"
    assert ff.explain(KEY, "u1").detail == ff.STORE_UNREADABLE


def test_a_deadline_exceeded_fill_is_a_store_error_everywhere():
    """`StoreDeadlineExceeded` is a `StoreUnreadable`, so every seam already
    keyed on "the store did not answer" covers it without a change."""
    assert issubclass(ff.StoreDeadlineExceeded, ff.StoreUnreadable)
    assert isinstance(ff.StoreDeadlineExceeded("x"), ff._STORE_ERRORS)
    assert not isinstance(ff.StoreDeadlineExceeded("x"), httpx.HTTPError)
