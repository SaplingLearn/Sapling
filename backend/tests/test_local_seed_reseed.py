"""Reseeding a local account (docs/design/seed-unification.md §4).

`POST /api/auth/local-seed` fills the caller's own account again — the local
demo (wipe, rich copy, study layer) or a major pack (the admin seed) — on a
worker thread, and `GET /api/auth/local-seed` reports that run (seeding with
its stage, then ready with its SeedResult, or failed) though the account is
onboarded. `GET /api/auth/local-seed/sources` lists what may be asked for.
All of it is local only and takes the account-operation lock the admin
Seed / Wipe take.
"""
import threading
import time

import pytest
from fastapi.testclient import TestClient

import db.seed_local_rich as rich
from services import account_ops_lock, local_seed_watcher as watcher
from services.account_seed import seeder, sources
from tests.test_local_seed_watcher import GOOGLE, build_db


@pytest.fixture(autouse=True)
def _fresh_watcher_state():
    watcher._reset()
    yield
    watcher._reset()


@pytest.fixture
def db(monkeypatch):
    monkeypatch.setenv("APP_ENV", "local")
    monkeypatch.setenv("SUPABASE_URL", "http://127.0.0.1:54321")
    return build_db(monkeypatch)

#: The tables the real wipe keeps (account, profile, settings, social).
_KEPT = {"users", "user_profiles", "user_settings", "roles", "rooms", "room_members",
         "room_messages", "room_summaries", "schools", "courses", "course_offerings",
         "offering_concept_stats"}


def _wipe_in(database):
    """services/account_wipe.wipe_account_data, over the in-memory rows: the
    account's study rows and what cascades from them go; the account stays."""
    def wipe(user_id):
        enrollments = {e["id"] for e in database.rows["enrollments"] if e["user_id"] == user_id}
        counts = {}
        for name, rows in database.rows.items():
            if name in _KEPT:
                continue
            kept = [r for r in rows if r.get("user_id") != user_id
                    and r.get("uploader_id") != user_id
                    and r.get("enrollment_id") not in enrollments]
            if len(kept) != len(rows):
                counts[name] = len(rows) - len(kept)
            database.rows[name] = kept
        alive = {name: {r.get("id") for r in database.rows[name]}
                 for name in ("graph_nodes", "sessions", "quiz_attempts")}
        for name, key, parent in (("node_mastery_events", "node_id", "graph_nodes"),
                                  ("messages", "session_id", "sessions"),
                                  ("quiz_responses", "attempt_id", "quiz_attempts")):
            database.rows[name] = [r for r in database.rows[name] if r.get(key) in alive[parent]]
        return counts
    return wipe


@pytest.fixture
def wipe(db, monkeypatch):
    import services.account_wipe as account_wipe

    calls = []
    real = _wipe_in(db)
    monkeypatch.setattr(account_wipe, "wipe_account_data",
                        lambda user_id: calls.append(user_id) or real(user_id))
    return calls


@pytest.fixture
def client():
    from main import app
    return TestClient(app)


def _post(client, body, user_id=GOOGLE):
    return client.post(f"/api/auth/local-seed?user_id={user_id}", json=body)


def _status(client, user_id=GOOGLE):
    return client.get(f"/api/auth/local-seed?user_id={user_id}").json()


def _settled(client, user_id=GOOGLE, timeout=10.0):
    """The status once the reseed's worker thread has finished."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        body = _status(client, user_id)
        if body["state"] != "seeding":
            return body
        time.sleep(0.02)
    pytest.fail("the reseed did not finish")


def _onboarded(database):
    database.rows["users"][0]["onboarding_completed"] = True


# ── local only, own account, valid source ──────────────────────────────────


@pytest.mark.parametrize("env,url", [
    ("production", "http://127.0.0.1:54321"),
    ("staging", "http://127.0.0.1:54321"),
    ("local", "https://abc.supabase.co"),
])
@pytest.mark.parametrize("path", ["", "/sources"])
def test_everything_is_404_outside_local(client, db, monkeypatch, env, url, path):
    monkeypatch.setenv("APP_ENV", env)
    monkeypatch.setenv("SUPABASE_URL", url)
    if path:
        assert client.get(f"/api/auth/local-seed/sources?user_id={GOOGLE}").status_code == 404
    else:
        # 404 before the body is even read: a malformed one changes nothing.
        assert _post(client, {"source": "local_demo"}).status_code == 404
        assert client.post(f"/api/auth/local-seed?user_id={GOOGLE}", content=b"{").status_code == 404
    assert watcher._runs == {}


def test_a_fixture_account_cannot_reseed(client, db):
    assert _post(client, {"source": "local_demo"}, "rich-user-new").status_code == 404
    assert client.get("/api/auth/local-seed/sources?user_id=rich-user-new").status_code == 404


@pytest.mark.parametrize("change", [{"google_id": None}, {"deleted_at": "2026-10-18T01:00:00+00:00"}])
def test_an_account_the_seed_never_fills_cannot_reseed(client, db, change):
    db.rows["users"][0].update(change)
    assert _post(client, {"source": "local_demo"}).status_code == 404


@pytest.mark.parametrize("body", [
    {"source": "nope"}, {"source": ""}, {"source": None}, {"source": 3}, {}, ["local_demo"],
])
def test_an_unknown_source_is_400(client, db, body):
    response = _post(client, body)
    assert response.status_code == 400
    assert watcher._runs == {}


def test_a_malformed_body_is_400(client, db):
    response = client.post(f"/api/auth/local-seed?user_id={GOOGLE}", content=b"not json",
                           headers={"content-type": "application/json"})
    assert response.status_code == 400


def test_a_reseed_is_409_while_a_run_is_going(client, db):
    assert watcher._claim(GOOGLE, "local_demo", reseed=False)  # the watcher's first seed
    assert _post(client, {"source": "local_demo"}).status_code == 409


def test_a_reseed_is_409_while_an_admin_account_operation_runs(client, db):
    with account_ops_lock.account_op(GOOGLE):
        assert _post(client, {"source": "local_demo"}).status_code == 409
    assert watcher._runs == {}


def test_a_reseed_from_another_origin_is_refused(client, db):
    """An unsafe request with the session cookie passes the Origin check
    (services/csrf_origin.py) like every other one."""
    client.cookies.set("sapling_session", "x")
    response = client.post(f"/api/auth/local-seed?user_id={GOOGLE}", json={"source": "local_demo"},
                           headers={"Origin": "https://evil.example"})
    assert response.status_code == 403
    assert watcher._runs == {}


# ── the local demo, end to end ──────────────────────────────────────────────


def test_the_local_demo_wipes_and_puts_everything_back(client, db, wipe):
    watcher.scan_once()  # the first seed
    _onboarded(db)
    before = {name: len(db.rows[name]) for name in
              ("enrollments", "graph_nodes", "documents", "assignments", "study_guides",
               "flashcards", "flashcard_sets", "quiz_attempts", "sessions", "topic_checklists")}
    db.rows["documents"].append({"id": "mine", "user_id": GOOGLE, "file_name": "own.pdf"})

    response = _post(client, {"source": "local_demo"})
    assert response.status_code == 202
    assert response.json() == {"state": "seeding", "source": "local_demo"}
    body = _settled(client)

    assert wipe == [GOOGLE]
    assert body["state"] == "ready" and body["source"] == "local_demo"
    result = body["result"]
    assert result["source"] == "local_demo" and result["wiped"]["documents"] == before["documents"] + 1
    # The rich copy put the enrollments back, so the study layer found its classes.
    assert {name: len(db.rows[name]) for name in before} == before
    assert not any(row["id"] == "mine" for row in db.rows["documents"])
    assert result["created"]["study_guides"] == before["study_guides"]
    assert db.rows["users"][0]["onboarding_completed"] is True


def test_a_reseed_reports_its_stages_and_holds_the_account_lock(client, db, wipe, monkeypatch):
    _onboarded(db)
    at_courses, release = threading.Event(), threading.Event()

    def slow_seed(owner, *, on_stage=None, study=None, wiped=None, **_):
        assert study is True, "a reseed asks for the study layer on an onboarded account"
        on_stage("courses")
        at_courses.set()
        assert release.wait(5)
        on_stage("finish")
        return {"source": "local_demo", "wiped": wiped, "created": {"enrollments": 5}}

    monkeypatch.setattr(rich, "run_owner_seed", slow_seed)
    assert _post(client, {"source": "local_demo"}).status_code == 202
    assert at_courses.wait(5)
    try:
        body = _status(client)
        assert body["state"] == "seeding" and body["stage"] == "courses"
        assert body["source"] == "local_demo" and body["started_at"].endswith("Z")
        assert account_ops_lock.is_busy(GOOGLE)
        assert _post(client, {"source": "cs"}).status_code == 409
        assert watcher.scan_once() == 0  # the watcher waits its turn
    finally:
        release.set()
    body = _settled(client)
    assert body == {"state": "ready", "source": "local_demo",
                    "result": {"source": "local_demo", "wiped": {}, "created": {"enrollments": 5}}}
    assert not account_ops_lock.is_busy(GOOGLE)


def test_the_stages_of_a_local_demo_reseed_are_the_contracts(client, db, wipe, monkeypatch):
    _onboarded(db)
    seen = []
    record = watcher._stage_recorder

    def spy(user_id):
        inner = record(user_id)
        return lambda key: seen.append(key) or inner(key)

    monkeypatch.setattr(watcher, "_stage_recorder", spy)
    assert _post(client, {"source": "local_demo"}).status_code == 202
    assert _settled(client)["state"] == "ready"
    assert seen == ["prepare", "wipe", "courses", "coursework", "study", "finish"]


# ── a major pack ────────────────────────────────────────────────────────────


def test_a_major_runs_the_admin_seed_on_the_caller(client, db, monkeypatch):
    _onboarded(db)
    calls = []

    def seed_account(user_id, major, *, today=None, on_stage=None):
        calls.append((user_id, major))
        on_stage("wipe")
        on_stage("study")
        assert account_ops_lock.is_busy(user_id)
        return {"major": major, "wiped": {"documents": 2}, "created": {"courses": 4}}

    monkeypatch.setattr(seeder, "seed_account", seed_account)
    major = next(iter(seeder.packs()))
    response = _post(client, {"source": major})
    assert response.status_code == 202 and response.json() == {"state": "seeding", "source": major}
    body = _settled(client)
    assert calls == [(GOOGLE, major)]
    assert body == {"state": "ready", "source": major, "result": {
        "source": major, "wiped": {"documents": 2}, "created": {"courses": 4}}}


def test_a_failed_reseed_of_an_onboarded_account_is_reported_and_not_retried(client, db, monkeypatch):
    _onboarded(db)

    def broken(user_id, major, **_):
        raise RuntimeError("No current term\nTraceback: line 2")

    monkeypatch.setattr(seeder, "seed_account", broken)
    assert _post(client, {"source": "cs"}).status_code == 202
    body = _settled(client)
    assert body == {"state": "failed", "source": "cs", "error": "RuntimeError: No current term",
                    "error_detail": "RuntimeError: No current term\nTraceback: line 2",
                    "attempt": 1, "retry_in_s": None}
    assert watcher.scan_once() == 0  # onboarded: never the watcher's again

    def fixed(user_id, major, **_):
        return {"major": major, "wiped": {}, "created": {"courses": 4}}

    monkeypatch.setattr(seeder, "seed_account", fixed)
    assert _post(client, {"source": "cs"}).status_code == 202  # not 409: failed is not going
    assert _settled(client)["state"] == "ready"


def test_retry_now_after_a_failed_first_seed(client, db, wipe, monkeypatch):
    """The hold screen's "Retry now": a failed first seed is not a run going."""
    real = rich.run_owner_seed
    monkeypatch.setattr(rich, "run_owner_seed",
                        lambda owner, **kw: (_ for _ in ()).throw(RuntimeError("first try")))
    watcher.scan_once()
    failed = _status(client)
    assert failed["state"] == "failed" and failed["attempt"] == 1 and failed["retry_in_s"] > 0

    monkeypatch.setattr(rich, "run_owner_seed", real)
    assert _post(client, {"source": "local_demo"}).status_code == 202
    body = _settled(client)
    assert body["state"] == "ready" and body["result"]["created"]["enrollments"] == 5
    assert db.rows["users"][0]["onboarding_completed"] is True


def test_a_long_error_is_summarised_and_its_detail_capped(client, db, monkeypatch):
    _onboarded(db)
    monkeypatch.setattr(seeder, "seed_account",
                        lambda *a, **k: (_ for _ in ()).throw(ValueError("x" * 5000)))
    assert _post(client, {"source": "cs"}).status_code == 202
    body = _settled(client)
    assert len(body["error"]) == 200 and body["error"].startswith("ValueError: xxx")
    assert len(body["error_detail"]) == 2000


def test_a_failed_first_seed_whose_retry_is_due_nudges_the_watcher(client, db, monkeypatch):
    nudged = []
    monkeypatch.setattr(watcher, "nudge", lambda: nudged.append(1))
    monkeypatch.setattr(rich, "run_owner_seed",
                        lambda owner, **kw: (_ for _ in ()).throw(RuntimeError("x")))
    watcher.scan_once(now=time.monotonic() - 10 * watcher.BACKOFF_MAX_SECONDS)
    body = _status(client)
    assert body["state"] == "failed" and body["retry_in_s"] == 0
    assert nudged == [1]


def test_the_watcher_waits_out_an_admin_account_operation(db, seeds_by_run):
    """The admin Seed / Wipe and the watcher take the same lock: a busy
    account is skipped for this pass, with no failure recorded."""
    with account_ops_lock.account_op(GOOGLE):
        assert watcher.scan_once() == 0
    assert watcher._failures == {} and seeds_by_run == []
    assert watcher.scan_once() == 1


@pytest.fixture
def seeds_by_run(monkeypatch):
    seen = []

    def fake(owner, **_):
        seen.append(owner["id"])
        rich.table("users").update({"onboarding_completed": True}, filters={"id": f"eq.{owner['id']}"})
        return {"source": "local_demo", "wiped": {}, "created": {}}

    monkeypatch.setattr(rich, "run_owner_seed", fake)
    return seen


# ── GET /local-seed/sources ─────────────────────────────────────────────────


def test_sources_lists_the_local_sources(client, db, monkeypatch):
    asked = []
    listed = [{"key": "cs"}, {"key": "local_demo"}]
    monkeypatch.setattr(sources, "seed_sources", lambda *, local: asked.append(local) or listed)
    response = client.get(f"/api/auth/local-seed/sources?user_id={GOOGLE}")
    assert response.status_code == 200
    assert response.json() == {"sources": listed}
    assert asked == [True]


def test_every_listed_source_is_one_a_reseed_accepts():
    assert watcher.known_sources() == {"local_demo", *seeder.packs()}
