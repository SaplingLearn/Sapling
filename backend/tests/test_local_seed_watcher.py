"""services/local_seed_watcher.py + GET /api/auth/local-seed (#715).

On a developer's local stack, a Google account that signs in gets the rich
sample dataset copied onto it automatically — the same owner seed
`python -m db.seed_local_rich --owner-user-id` runs by hand — and, that first
time only, the study dataset (`db/seed_local_study.py`). Fixture accounts
(rich-*/seed-*/it-*) are never touched, and nothing here exists outside local.
"""
import asyncio
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

import db.seed_local_rich as rich
import db.seed_local_study as study
from db import seed_helpers as h, seed_local_owner as owner_seed
from services import local_seed_watcher as watcher
from services import profiles
from services.encryption import encrypt
from tests.seed_memory_db import MemoryDatabase, use_study_seed

GOOGLE = "user_1001"
GOOGLE_2 = "user_1002"


def _account(user_id, **fields):
    """A users row as Google sign-in leaves it: google id set, not deleted, not onboarded."""
    return {"id": user_id, "google_id": user_id.removeprefix("user_"),
            "deleted_at": None, "onboarding_completed": False, **fields}


@pytest.fixture(autouse=True)
def _fresh_watcher_state():
    watcher._reset()
    yield
    watcher._reset()


@pytest.fixture
def local_env(monkeypatch):
    monkeypatch.setenv("APP_ENV", "local")
    monkeypatch.setenv("SUPABASE_URL", "http://127.0.0.1:54321")


@pytest.fixture
def db(local_env, monkeypatch):
    return build_db(monkeypatch)


def build_db(monkeypatch) -> MemoryDatabase:
    """One new Google account beside the fixture accounts, every seed module
    pointed at the same in-memory database (tests/test_local_seed_reseed.py
    builds on it too)."""
    database = MemoryDatabase()
    for module in (rich, h, owner_seed, profiles, watcher):
        monkeypatch.setattr(module, "table", database.table)
    use_study_seed(monkeypatch, database)  # a first seed writes the study dataset too
    database.rows["roles"] = [{"id": "11111111-2222-4333-8444-555555555555", "slug": "admin"}]
    database.rows["users"] = [
        _account(GOOGLE, email=encrypt("me@bu.edu"), is_approved=True),
        # Fixture accounts: the rich seed's, the staging seed's, the integration
        # lane's. Given google ids here so the id prefix alone must keep them out.
        _account("rich-user-new", google_id="g-rich"),
        _account("seed-user-1", google_id="g-seed"),
        _account("it-user-71476fdfa7d5", google_id="g-it"),
        # SQL LIKE's `_` matches any character; the prefix check must not.
        _account("users-lookalike", google_id="g-lookalike"),
    ]
    database.rows["user_profiles"] = [{"user_id": GOOGLE, "name": encrypt("Real Me")}]
    return database


@pytest.fixture
def seeds(monkeypatch):
    """Record which accounts the watcher seeds, without running the seed."""
    seen = []

    def fake_run_owner_seed(owner, *, on_stage=None, report=False, **_):
        assert report is False, "the watcher logs; it never prints the CLI summary"
        seen.append(owner["id"])
        # The real seed's last write, and what makes an account no longer a candidate.
        rich.table("users").update({"onboarding_completed": True}, filters={"id": f"eq.{owner['id']}"})
        return {"source": "local_demo", "wiped": {}, "created": {"enrollments": 1}}

    monkeypatch.setattr(rich, "run_owner_seed", fake_run_owner_seed)
    return seen


def _enrolled(database, user_id):
    return [row for row in database.rows["enrollments"] if row["user_id"] == user_id]


def _study_guides(database, user_id):
    """The guides the study seed wrote (the rich copy has one of its own)."""
    return [row for row in database.rows["study_guides"]
            if row["user_id"] == user_id and row["id"].startswith("study-")]


# ── the predicate ───────────────────────────────────────────────────────────


@pytest.mark.parametrize("env,url,expected", [
    ("local", "http://127.0.0.1:54321", True),
    ("test", "http://localhost:54321", True),
    ("production", "http://127.0.0.1:54321", False),
    ("staging", "http://127.0.0.1:54321", False),
    ("local", "https://abc.supabase.co", False),
    ("local", "https://127.0.0.1.evil.example", False),
    ("local", "", False),
])
def test_the_watcher_uses_the_seed_guards_predicate(monkeypatch, env, url, expected):
    monkeypatch.setenv("APP_ENV", env)
    monkeypatch.setenv("SUPABASE_URL", url)
    assert h.is_local_backend() is expected
    assert watcher.watcher_enabled() is expected


# ── one pass ────────────────────────────────────────────────────────────────


def test_a_new_google_account_gets_the_sample_dataset(db):
    assert watcher.scan_once() == 1
    assert len(_enrolled(db, GOOGLE)) == 5
    assert db.rows["users"][0]["onboarding_completed"] is True
    status = watcher.status_for(GOOGLE)
    assert status["state"] == "ready" and status["source"] == "local_demo"
    # The SeedResult of the run this process finished (seed-unification §2).
    assert status["result"]["source"] == "local_demo" and status["result"]["wiped"] == {}
    assert status["result"]["created"]["enrollments"] == 5


def test_a_new_google_account_gets_the_study_dataset_before_it_is_ready(db, monkeypatch):
    """/setting-up waits on `ready`, so the study data must be in by then."""
    real = study.apply
    onboarded_when_applied = []

    def spy(owner_id, **kwargs):
        onboarded_when_applied.append(db.rows["users"][0]["onboarding_completed"])
        status = watcher.status_for(owner_id)
        assert status["state"] == "seeding" and status["source"] == "local_demo"
        assert status["stage"] == "coursework" and status["started_at"].endswith("Z")
        return real(owner_id, **kwargs)

    monkeypatch.setattr(study, "apply", spy)
    assert watcher.scan_once() == 1
    assert onboarded_when_applied == [False]
    assert len(_study_guides(db, GOOGLE)) > 1
    assert watcher.status_for(GOOGLE)["state"] == "ready"


def test_a_failing_study_seed_does_not_hold_the_account_back(db, monkeypatch, caplog):
    """The account is ready with the rich copy alone: one warning, no
    traceback (the E2E logscan oracle reads one as a crash), no retry."""
    def refused(owner_id, **_):
        raise RuntimeError("upsert refused")

    monkeypatch.setattr(study, "apply", refused)
    with caplog.at_level("WARNING"):
        assert watcher.scan_once() == 1
    assert watcher.status_for(GOOGLE)["state"] == "ready"
    assert watcher._failures == {}
    assert len(_enrolled(db, GOOGLE)) == 5 and _study_guides(db, GOOGLE) == []
    [warning] = caplog.records
    assert warning.exc_info is None and "upsert refused" in warning.getMessage()
    assert watcher.scan_once() == 0


def test_fixture_accounts_are_never_touched(db, seeds):
    db.rows["users"] = [u for u in db.rows["users"] if u["id"] != GOOGLE]
    assert watcher.scan_once() == 0
    assert seeds == []


def test_fixture_accounts_keep_their_rows_when_a_google_account_is_seeded(db):
    watcher.scan_once()
    for fixture in ("rich-user-new", "seed-user-1", "it-user-71476fdfa7d5", "users-lookalike"):
        assert _enrolled(db, fixture) == []
        assert next(u for u in db.rows["users"] if u["id"] == fixture)["onboarding_completed"] is False


def test_an_already_seeded_account_is_left_alone_after_a_restart(db, monkeypatch):
    watcher.scan_once()
    assert _study_guides(db, GOOGLE)  # the study data too: it is never re-dated or reset
    watcher._reset()  # a backend restart forgets everything in-process
    db.writes.clear()
    calls = []
    real = rich.run_owner_seed
    monkeypatch.setattr(rich, "run_owner_seed",
                        lambda owner, **kw: calls.append(owner) or real(owner, **kw))

    assert watcher.scan_once() == 0
    assert calls == []
    assert db.writes == []
    assert watcher.status_for(GOOGLE) == {"state": "ready"}


def test_an_onboarded_account_is_left_alone(db, seeds):
    """An existing dev account with its own data: the CLI is its way in, not the watcher."""
    db.rows["users"][0]["onboarding_completed"] = True
    assert watcher.scan_once() == 0
    assert seeds == []


def test_a_stub_account_without_a_google_id_is_left_alone(db, seeds):
    """auth_guard's ensure_user_exists stub is not a real sign-in yet."""
    db.rows["users"][0]["google_id"] = None
    assert watcher.scan_once() == 0
    assert seeds == []


def test_a_soft_deleted_account_is_left_alone(db, seeds):
    db.rows["users"][0]["deleted_at"] = "2026-10-18T01:00:00+00:00"
    assert watcher.scan_once() == 0
    assert seeds == []


def test_a_completed_seed_is_never_redone_so_an_unenrollment_sticks(db):
    """The seed completes onboarding last; from then on the account is the
    developer's. A sample course they dropped stays dropped across restarts."""
    watcher.scan_once()
    dropped = _enrolled(db, GOOGLE)[0]["id"]
    db.rows["enrollments"] = [row for row in db.rows["enrollments"] if row["id"] != dropped]
    watcher._reset()
    assert watcher.scan_once() == 0
    assert dropped not in {row["id"] for row in db.rows["enrollments"]}
    assert len(_enrolled(db, GOOGLE)) == 4


def test_a_seed_interrupted_before_onboarding_completed_is_finished(db, monkeypatch):
    """onboarding_completed is the seed's last write, so an account whose seed
    stopped midway is still a candidate and is finished on a later pass."""
    original = owner_seed.OwnerSeedWriter.insert_if_absent
    state = {"failed": False}

    def interrupt_once(writer, name, row_id, row):
        if name == "documents" and not state["failed"]:
            state["failed"] = True
            raise RuntimeError("interrupted")
        return original(writer, name, row_id, row)

    monkeypatch.setattr(owner_seed.OwnerSeedWriter, "insert_if_absent", interrupt_once)
    watcher.scan_once()
    assert watcher.status_for(GOOGLE)["state"] == "failed"
    watcher._reset()  # a restart, so no backoff stands in the way

    assert watcher.scan_once() == 1
    rich_documents = [row for row in db.rows["documents"] if not row["id"].startswith("study-")]
    assert len(rich_documents) == 3
    assert _study_guides(db, GOOGLE)  # the pass that finishes the copy adds the study data
    assert db.rows["users"][0]["onboarding_completed"] is True


def test_an_account_deleted_and_recreated_is_seeded_again(db, seeds):
    """users.id is user_<google id>, so signing in again after deleting the
    account reuses the id; the new row starts un-onboarded, so it is seeded."""
    watcher.scan_once()
    db.rows["users"][0] = _account(GOOGLE)
    assert watcher.scan_once() == 1
    assert seeds == [GOOGLE, GOOGLE]


def test_a_seeded_account_is_not_reseeded(db, seeds):
    assert watcher.scan_once() == 1
    assert watcher.scan_once() == 0
    assert seeds == [GOOGLE]


def test_one_failing_account_does_not_stop_the_others(db, monkeypatch):
    db.rows["users"].append(_account(GOOGLE_2))
    seen = []

    def half_broken(owner, **_):
        seen.append(owner["id"])
        if owner["id"] == GOOGLE:
            raise RuntimeError("boom")
        rich.table("users").update({"onboarding_completed": True}, filters={"id": f"eq.{owner['id']}"})
        return {"source": "local_demo", "wiped": {}, "created": {}}

    monkeypatch.setattr(rich, "run_owner_seed", half_broken)
    assert watcher.scan_once(now=0) == 1
    assert sorted(seen) == [GOOGLE, GOOGLE_2]
    assert watcher.status_for(GOOGLE, now=0) == {
        "state": "failed", "source": "local_demo", "error": "RuntimeError: boom",
        "error_detail": "RuntimeError: boom", "attempt": 1,
        "retry_in_s": watcher.BACKOFF_BASE_SECONDS,
    }
    assert watcher.status_for(GOOGLE_2)["state"] == "ready"


def test_a_failing_account_backs_off_instead_of_hot_looping(db, monkeypatch):
    attempts = []

    def broken(owner, **_):
        attempts.append(owner["id"])
        raise RuntimeError("still broken")

    monkeypatch.setattr(rich, "run_owner_seed", broken)
    watcher.scan_once(now=0)
    watcher.scan_once(now=1)
    watcher.scan_once(now=watcher.BACKOFF_BASE_SECONDS - 1)
    assert attempts == [GOOGLE]

    watcher.scan_once(now=watcher.BACKOFF_BASE_SECONDS)
    assert attempts == [GOOGLE, GOOGLE]
    # The second failure doubles the wait.
    watcher.scan_once(now=watcher.BACKOFF_BASE_SECONDS * 2.5)
    assert len(attempts) == 2
    watcher.scan_once(now=watcher.BACKOFF_BASE_SECONDS * 3)
    assert len(attempts) == 3


def test_the_backoff_is_capped(db, monkeypatch):
    monkeypatch.setattr(rich, "run_owner_seed", lambda owner, **kw: (_ for _ in ()).throw(RuntimeError("x")))
    now = 0.0
    for _ in range(20):
        watcher.scan_once(now=now)
        now += watcher.BACKOFF_MAX_SECONDS
    assert watcher._failures[GOOGLE].attempts == 20


def test_a_failure_that_then_succeeds_reports_ready(db, monkeypatch):
    calls = []
    real = rich.run_owner_seed

    def flaky(owner, **kw):
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError("transient")
        return real(owner, **kw)

    monkeypatch.setattr(rich, "run_owner_seed", flaky)
    watcher.scan_once(now=0)
    watcher.scan_once(now=watcher.BACKOFF_BASE_SECONDS)
    assert watcher.status_for(GOOGLE)["state"] == "ready"
    assert watcher._failures == {}


def test_a_failed_listing_is_a_quiet_zero(local_env, monkeypatch, seeds):
    def broken_table(_name):
        raise RuntimeError("connection refused")

    monkeypatch.setattr(watcher, "table", broken_table)
    assert watcher.scan_once() == 0
    assert seeds == []


def test_scans_never_overlap(db, seeds):
    """h.counts is process-global and the seed is not built for two writers."""
    assert watcher._scan_lock.acquire(blocking=False)
    try:
        assert watcher.scan_once() == 0
    finally:
        watcher._scan_lock.release()
    assert seeds == []
    assert watcher.scan_once() == 1


def test_it_is_inert_outside_local(db, monkeypatch, seeds):
    monkeypatch.setenv("APP_ENV", "production")

    def unexpected(_name):
        pytest.fail("a non-local backend must not read accounts")

    monkeypatch.setattr(watcher, "table", unexpected)
    assert watcher.scan_once() == 0
    assert seeds == []


# ── lifecycle ───────────────────────────────────────────────────────────────


def test_start_and_stop(local_env, monkeypatch):
    monkeypatch.setattr(watcher, "scan_once", lambda: 0)

    async def scenario():
        watcher.start_watcher()
        task = watcher._task
        assert task is not None and not task.done()
        await watcher.stop_watcher()
        assert task.cancelled() or task.done()
        assert watcher._task is None

    asyncio.run(scenario())


@pytest.mark.parametrize("env,url", [
    ("production", "http://127.0.0.1:54321"),
    ("local", "https://abc.supabase.co"),
])
def test_not_started_outside_local(monkeypatch, env, url):
    monkeypatch.setenv("APP_ENV", env)
    monkeypatch.setenv("SUPABASE_URL", url)

    async def scenario():
        watcher.start_watcher()
        assert watcher._task is None
        await watcher.stop_watcher()  # stopping nothing is safe

    asyncio.run(scenario())


def test_a_nudge_wakes_the_loop_before_the_interval(local_env, monkeypatch):
    calls = []
    monkeypatch.setattr(watcher, "scan_once", lambda: calls.append(1) or 0)
    monkeypatch.setattr(watcher, "WATCH_INTERVAL_SECONDS", 3600)

    async def scenario():
        watcher.start_watcher()
        await asyncio.sleep(0.05)
        assert calls == []
        watcher.nudge()
        for _ in range(200):
            if calls:
                break
            await asyncio.sleep(0.01)
        await watcher.stop_watcher()

    asyncio.run(scenario())
    assert calls == [1]


def test_the_idle_poll_is_slow_because_sign_in_nudges():
    assert watcher.WATCH_INTERVAL_SECONDS == 30.0


@pytest.mark.parametrize("raw,expected", [
    (None, 30.0), ("", 30.0), ("5", 5.0), ("0.5", 0.5),
    ("abc", 30.0), ("0", 30.0), ("-3", 30.0), ("nan", 30.0), ("inf", 30.0),
])
def test_the_interval_env_var_is_parsed_safely(monkeypatch, caplog, raw, expected):
    if raw is None:
        monkeypatch.delenv("LOCAL_SEED_WATCH_INTERVAL_SECONDS", raising=False)
    else:
        monkeypatch.setenv("LOCAL_SEED_WATCH_INTERVAL_SECONDS", raw)
    with caplog.at_level("WARNING", logger=watcher.__name__):
        assert watcher._interval_from_env() == expected
    bad = raw not in (None, "", "5", "0.5")
    assert any("LOCAL_SEED_WATCH_INTERVAL_SECONDS" in r.getMessage() for r in caplog.records) is bad


def test_a_bad_interval_never_breaks_the_import(monkeypatch):
    """The module is imported by main.py in EVERY environment."""
    import importlib

    monkeypatch.setenv("LOCAL_SEED_WATCH_INTERVAL_SECONDS", "two seconds")
    try:
        importlib.reload(watcher)
        assert watcher.WATCH_INTERVAL_SECONDS == watcher.DEFAULT_WATCH_INTERVAL_SECONDS
    finally:
        monkeypatch.delenv("LOCAL_SEED_WATCH_INTERVAL_SECONDS")
        importlib.reload(watcher)


def test_a_pending_status_answer_wakes_the_idle_watcher_at_once(db, monkeypatch):
    """End to end through the app: the watcher sleeps the full idle interval,
    and the hold screen's status poll is what makes a sign-in instant."""
    import threading

    scanned = threading.Event()
    monkeypatch.setattr(watcher, "scan_once", lambda: scanned.set() or 0)
    with (
        patch("main.start_sweeper"),
        patch("main.stop_sweeper", new=AsyncMock()),
        patch("main.ensure_bucket_exists", new=AsyncMock()),
    ):
        from main import app

        with TestClient(app) as live:
            assert watcher.WATCH_INTERVAL_SECONDS >= 30
            assert not scanned.wait(0.2), "the watcher sleeps first; nothing should scan yet"
            assert _status(live).json() == {"state": "pending"}
            assert scanned.wait(5), "a pending answer must wake the sleeping watcher"


def test_the_loop_survives_a_scan_that_raises(local_env, monkeypatch):
    calls = []

    def flaky():
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError("transient")
        return 0

    monkeypatch.setattr(watcher, "scan_once", flaky)
    monkeypatch.setattr(watcher, "WATCH_INTERVAL_SECONDS", 0)

    async def scenario():
        watcher.start_watcher()
        for _ in range(200):
            if len(calls) >= 2:
                break
            await asyncio.sleep(0.01)
        await watcher.stop_watcher()

    asyncio.run(scenario())
    assert len(calls) >= 2


def test_the_app_lifespan_starts_and_stops_the_watcher():
    with (
        patch("main.start_local_seed_watcher") as start,
        patch("main.stop_local_seed_watcher", new=AsyncMock()) as stop,
        patch("main.start_sweeper"),
        patch("main.stop_sweeper", new=AsyncMock()),
        patch("main.ensure_bucket_exists", new=AsyncMock()),
    ):
        from main import app

        with TestClient(app):
            start.assert_called_once()
            stop.assert_not_called()
        stop.assert_awaited_once()


# ── GET /api/auth/local-seed ────────────────────────────────────────────────


@pytest.fixture
def client():
    from main import app
    return TestClient(app)


def _status(client, user_id=GOOGLE):
    # The conftest auth stub reads the session user off ?user_id=.
    return client.get(f"/api/auth/local-seed?user_id={user_id}")


@pytest.mark.parametrize("env,url", [
    ("production", "http://127.0.0.1:54321"),
    ("staging", "http://127.0.0.1:54321"),
    ("local", "https://abc.supabase.co"),
])
def test_status_is_404_outside_local(client, db, monkeypatch, env, url):
    monkeypatch.setenv("APP_ENV", env)
    monkeypatch.setenv("SUPABASE_URL", url)
    assert _status(client).status_code == 404


def test_status_is_404_for_a_fixture_account(client, db):
    """Not the watcher's to seed: the frontend keeps today's onboarding route."""
    assert _status(client, "rich-user-new").status_code == 404


@pytest.mark.parametrize("change", [
    {"google_id": None},                           # an ensure_user_exists stub
    {"deleted_at": "2026-10-18T01:00:00+00:00"},   # a soft-deleted account
])
def test_status_is_404_for_an_account_the_watcher_would_never_seed(client, db, change):
    db.rows["users"][0].update(change)
    assert _status(client).status_code == 404


def test_status_is_404_for_a_missing_account(client, db):
    db.rows["users"] = db.rows["users"][1:]
    assert _status(client).status_code == 404


def test_status_ready_for_an_onboarded_account(client, db):
    """An account onboarded by hand (or seeded earlier) has nothing to wait for."""
    db.rows["users"][0]["onboarding_completed"] = True
    assert _status(client).json() == {"state": "ready"}


def test_status_ready_once_a_failed_account_is_onboarded_anyway(client, db, monkeypatch):
    """'Continue anyway' then finishing onboarding by hand ends the wait too."""
    monkeypatch.setattr(rich, "run_owner_seed", lambda owner, **kw: (_ for _ in ()).throw(RuntimeError("x")))
    watcher.scan_once()
    assert _status(client).json()["state"] == "failed"
    db.rows["users"][0]["onboarding_completed"] = True
    assert _status(client).json() == {"state": "ready"}


def test_status_pending_nudges_the_watcher(client, db, monkeypatch):
    nudged = []
    monkeypatch.setattr(watcher, "nudge", lambda: nudged.append(1))
    resp = _status(client)
    assert resp.status_code == 200
    assert resp.json() == {"state": "pending"}
    assert nudged == [1]


def test_status_seeding(client, db, monkeypatch):
    assert watcher._claim(GOOGLE, "local_demo", reseed=False)
    watcher._stage_recorder(GOOGLE)("courses")
    body = _status(client).json()
    assert body == {"state": "seeding", "stage": "courses", "source": "local_demo",
                    "started_at": body["started_at"]}
    assert body["started_at"].endswith("Z")


def test_status_ready_after_the_watcher_seeded(client, db):
    watcher.scan_once()
    body = _status(client).json()
    assert body["state"] == "ready" and body["source"] == "local_demo"
    assert set(body["result"]) == {"source", "wiped", "created"}


def test_status_ready_for_an_account_seeded_by_an_earlier_process(client, db):
    rich.seed_owner(db.rows["users"][0], report=False)
    watcher._reset()
    assert _status(client).json() == {"state": "ready"}


def test_status_failed_carries_the_error(client, db, monkeypatch):
    def broken(owner, **_):
        raise RuntimeError("seed exploded")

    monkeypatch.setattr(rich, "run_owner_seed", broken)
    watcher.scan_once()
    body = _status(client).json()
    assert body["state"] == "failed" and body["error"] == "RuntimeError: seed exploded"
    assert body["attempt"] == 1 and 0 < body["retry_in_s"] <= watcher.BACKOFF_BASE_SECONDS


def test_a_finished_reseed_worker_leaves_a_newer_claim_alone(monkeypatch):
    """Its run released its own claim and another reseed claimed the account
    before the worker's cleanup: that claim stays until its own run ends."""
    def run_then_reclaimed(user_id, *_a, **_k):
        with watcher._state_lock:
            watcher._runs.pop(user_id)
        assert watcher._claim(user_id, "cs", reseed=True)

    monkeypatch.setattr(watcher, "_run", run_then_reclaimed)
    assert watcher._claim(GOOGLE, "local_demo", reseed=True)
    watcher._reseed_worker(GOOGLE, "local_demo")
    assert watcher._runs[GOOGLE].source == "cs"


def test_a_successful_run_replaces_the_failure_while_it_still_holds_the_claim(monkeypatch):
    """A poll sees the claim or the new result, never the failure the run replaced."""
    seen = []
    real_release = watcher._release_locked

    def release(user_id, run):
        seen.append((user_id in watcher._failures, user_id in watcher._results))
        real_release(user_id, run)

    monkeypatch.setattr(watcher, "_release_locked", release)
    monkeypatch.setattr(watcher, "_clear_account_cache", lambda _uid: None)
    watcher._record_failure(GOOGLE, "local_demo", RuntimeError("no"), reseed=True, now=0.0)
    assert watcher._claim(GOOGLE, "local_demo", reseed=True)
    assert watcher._run(GOOGLE, "local_demo", lambda _stage: {}, reseed=True, now=0.0) is True
    assert seen[0] == (False, True) and GOOGLE not in watcher._runs
