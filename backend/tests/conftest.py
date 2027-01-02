"""
Shared pytest configuration for the Sapling backend test suite.

Adds the backend root to sys.path so all module imports resolve correctly
regardless of where pytest is invoked from.

Also installs an autouse fixture that bypasses session auth for tests so
they can exercise route logic without minting real HMAC tokens. The bypass
is test-only and lives entirely inside conftest.py — production code is
unaffected.

Two autouse hermetic guards keep the default lane offline: no test may reach
real Supabase (`_hermetic_supabase_client`, #210) or a real model
(`_hermetic_llm_transport`, #379). The `e2e_staging`, `integration` and
`live_llm` markers are the documented opt-outs. Under both guards, the
session-scoped `_hermetic_egress_floor` refuses the same egress (plus Jev and
Resend) for the whole run, so a test that calls `monkeypatch.undo()` still
cannot reach the network.

A `live_llm` test is billable, so `pytest_collection_modifyitems` skips every
one of them unless a RUN_LIVE_<LANE>=1 opt-in is set (tests/live_opt_in.py):
a plain `pytest tests/` never calls a model, whatever keys backend/.env holds.
It likewise skips every `analysis` test (offline research tooling, e.g. the
learning_trial power simulation) unless RUN_ANALYSIS=1.
"""
import sys
import os
from contextlib import contextmanager
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

# The shared helpers hold asserts too: show their values on a failure, as in a
# test module (pytest rewrites only test modules by default).
pytest.register_assert_rewrite("tests.loop_support", "tests.support")

os.environ.setdefault("ENCRYPTION_KEY", "0" * 64)  # 32-byte all-zero key for deterministic tests
# The suite writes the v2 (AAD-bound) envelope, so a writer and a reader that
# disagree on a binding fail here rather than in production (finding M13,
# services/encryption.py). Legacy v1 reads stay allowed, as in production
# until the backfill has run.
os.environ.setdefault("ENCRYPTION_WRITE_V2", "on")
# Tests run as local mode so validate_config() (invoked by the one test that
# enters the FastAPI lifespan) doesn't reject the short dummy SESSION_SECRET the
# CI env supplies. Production defaults APP_ENV=production (strict). #174.
os.environ.setdefault("APP_ENV", "test")
# Mirrors CI's dummy. The local .env example leaves ANTHROPIC_API_KEY blank,
# and a blank key fails Claude requests before they reach the transport, so
# without this a local run would never exercise the hermetic egress guard.
# Only when backend/.env has no key either: config's load_dotenv() never
# overrides a set variable, so a dummy here would hide a real .env key from
# the opt-in live_llm lanes.
if not os.environ.get("ANTHROPIC_API_KEY"):
    from dotenv import dotenv_values

    _dotenv_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env")
    if not (dotenv_values(_dotenv_path).get("ANTHROPIC_API_KEY") or "").strip():
        os.environ["ANTHROPIC_API_KEY"] = "dummy-not-used-in-tests"

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _slot_override_names() -> tuple[str, ...]:
    """`SAPLING_MODEL_<TASK>` for every `agents._providers.AgentTask` slot. The
    function-mode seam (`SAPLING_MODEL_MODE`, `SAPLING_FUNCTION_HANDLERS`) is not
    among them."""
    from typing import get_args

    from agents._providers import AgentTask

    return tuple(f"SAPLING_MODEL_{task.upper()}" for task in get_args(AgentTask))


# A shell's slot overrides (the owner's live-walkthrough shell exports one per
# learning-loop slot) must not reach the agents that test modules build at
# import — an agent's model and settings are fixed then — so they are cleared
# here, before any test module is collected (after config's load_dotenv, which
# the import above ran). `_no_shell_slot_overrides` keeps every test on the
# slot defaults after that.
SLOT_OVERRIDES = _slot_override_names()
for _name in SLOT_OVERRIDES:
    os.environ.pop(_name, None)


def pytest_configure(config):
    config.addinivalue_line(
        "markers",
        "e2e_staging: opt-in HTTP E2E against the REAL staging DB (writes a throwaway "
        "fixture). Bypasses the hermetic DB + auth fixtures; skipped unless RUN_STAGING_E2E=1.",
    )
    config.addinivalue_line(
        "markers",
        "integration: opt-in tests against the REAL local Supabase stack (needs the "
        "stack up + RUN_INTEGRATION=1). Bypasses the hermetic DB + auth fixtures.",
    )
    config.addinivalue_line(
        "markers",
        "live_llm: this test deliberately calls a REAL model (billable). Bypasses the "
        "hermetic LLM fixture. Skipped unless a RUN_LIVE_<LANE>=1 opt-in is set (conftest "
        "enforces it); pair it with a skipif on its own lane's variable. "
        "live_llm(offline=True): lifts the guard but calls no model, so it always runs.",
    )
    config.addinivalue_line(
        "markers",
        "analysis: offline research/analysis tooling (learning_trial), not app behaviour. "
        "Skipped unless RUN_ANALYSIS=1.",
    )
    config.addinivalue_line(
        "markers",
        "real_course_enrollment: run the REAL course-enrollment check on course-keyed "
        "writes (#115) instead of the hermetic bypass (_bypass_course_enrollment).",
    )
    config.addinivalue_line(
        "markers",
        "real_db_scope: run the REAL db/scope.py resolver (the student's minted token "
        "inside a request, fail closed) instead of the hermetic service-role answer "
        "(_db_scope_as_service).",
    )
    config.addinivalue_line(
        "markers",
        "real_script_key_guard: run the REAL write-mode ENCRYPTION_KEY check "
        "(encryption_canary.require_key_for_write) instead of the hermetic pass.",
    )


@pytest.fixture(autouse=True)
def _bypass_script_key_guard(request, monkeypatch):
    """Write-mode scripts (backfills, seeders) refuse to write unless the
    database's key canary opens (services/encryption_canary.py). The hermetic
    suite drives their main() against mocked tables, where the canary read
    would go to the network; pass the check there. The integration and staging
    lanes run it for real, as does any test marked `real_script_key_guard`."""
    node = request.node
    if (node.get_closest_marker("real_script_key_guard")
            or node.get_closest_marker("integration")
            or node.get_closest_marker("e2e_staging")):
        return
    from services import encryption_canary

    monkeypatch.setattr(encryption_canary, "require_key_for_write",
                        lambda script, *, allow_seed=False: "ok")


def pytest_collection_modifyitems(config, items):
    """No billable model call from a plain `pytest tests/` (tests/live_opt_in.py).

    Without a RUN_LIVE_<LANE>=1 opt-in, every `live_llm` test that may call a
    model is skipped, whatever keys config.py's load_dotenv put in the
    environment. A key alone used to be enough for tests/test_ocr_pipeline.py's
    live tests to run, which made real calls from any checkout with a filled
    backend/.env."""
    from tests.live_opt_in import billable, live_opt_in

    if os.environ.get("RUN_ANALYSIS") != "1":
        skip_analysis = pytest.mark.skip(
            reason="offline analysis tooling: opt in with RUN_ANALYSIS=1"
        )
        for item in items:
            if item.get_closest_marker("analysis"):
                item.add_marker(skip_analysis)
    if live_opt_in(os.environ):
        return
    skip = pytest.mark.skip(
        reason="billable live-model test: opt in with its RUN_LIVE_<LANE>=1 variable"
    )
    for item in items:
        if billable(item.get_closest_marker("live_llm")):
            item.add_marker(skip)


@pytest.fixture(autouse=True)
def _no_shell_slot_overrides(monkeypatch):
    """Every test starts on the slot defaults: a `SAPLING_MODEL_<TASK>` override
    exported by the developer's shell (a live real-model walkthrough exports
    one per learning-loop slot) would flip a slot's provider under the suite —
    grader provenance labels, Claude- vs Gemini-shaped settings, the A111
    pins. One delete per `agents._providers.AgentTask` name (SLOT_OVERRIDES,
    so a new slot is covered when it is added), on top of the clear at import
    above: an override a test set straight into os.environ never leaks into
    the next one. A test that wants an override sets it itself
    (monkeypatch.setenv runs after this). `SAPLING_MODEL_MODE` and
    `SAPLING_FUNCTION_HANDLERS` are the function-mode seam, not slot
    overrides: untouched."""
    for name in SLOT_OVERRIDES:
        monkeypatch.delenv(name, raising=False)


@pytest.fixture
def rate_limit_db():
    """Opt a test into the limiter's Postgres store (`_clear_rate_limit_state`
    otherwise answers every claim from memory). The test fakes the rpc."""
    from services import request_limits

    return request_limits


@pytest.fixture(autouse=True)
def _clear_rate_limit_state(request, monkeypatch):
    """#544: services/request_limits keeps its fallback windows in a
    process-global dict, so one test's burst of requests would throttle
    every later test that hits the same route as the same user. Same
    reasoning as the lru_cache reset below.

    Trov 199: the limiter always claims through Postgres first. The hermetic
    suite has no database, so every claim here takes the in-memory fallback
    without the rpc (no extra request on a test's wire, no outage warning);
    a test that exercises the Postgres store asks for `rate_limit_db`."""
    from services import request_limits

    if not (_db_opt_in(request) or "rate_limit_db" in request.fixturenames):
        async def _no_aclaim(*_a, **_k):
            return None

        monkeypatch.setattr(request_limits, "_claim_db", lambda *_a, **_k: None)
        monkeypatch.setattr(request_limits, "_aclaim_db", _no_aclaim)
    request_limits._rate_state.clear()
    request_limits.reset_db_state()
    yield
    request_limits._rate_state.clear()
    request_limits.reset_db_state()


@pytest.fixture
def pg_lease_db():
    """Opt a test into pg_lease's Postgres store (`_pg_lease_in_process`
    otherwise answers every claim "unavailable"). The test fakes the rpc."""
    from services import pg_lease

    return pg_lease


@pytest.fixture(autouse=True)
def _pg_lease_in_process(request, monkeypatch):
    """Trov 199: services/pg_lease.py always claims a Postgres lease. The
    hermetic suite has no database, so every claim here answers "store
    unavailable" without the rpc: the caller's in-process lock is the whole
    guard, no extra request reaches a test's wire and no outage is marked. A
    test of the lease store asks for `pg_lease_db`."""
    from services import pg_lease

    if not (_db_opt_in(request) or "pg_lease_db" in request.fixturenames):
        monkeypatch.setattr(pg_lease, "_claim_db", lambda *_a, **_k: None)
    pg_lease.reset_db_state()
    yield
    pg_lease.reset_db_state()


@pytest.fixture(autouse=True)
def _clear_lru_caches():
    """#98: reset the per-process lru_caches around every test so one test's
    mocked DB state can't leak into another via a cached read."""
    from agents._providers import _unfreeze_model_mode_for_tests, clear_override_model_cache
    from services import (
        academics, analytics_consent, auth_guard, course_context_service, feature_flags,
        gamification_service, growth, llm_budget,
    )
    _unfreeze_model_mode_for_tests()  # #771: a lifespan run latches the mode
    clear_override_model_cache()
    academics.clear_academics_caches()
    course_context_service.clear_course_context_cache()
    growth.clear_growth_cache()
    gamification_service.clear_achievement_catalog_cache()
    analytics_consent.clear_analytics_consent_cache()
    feature_flags.clear_feature_flags_cache()
    feature_flags.clear_user_roles_cache()
    auth_guard.clear_account_state_cache()
    llm_budget.clear_llm_budget_cache()
    # #756: the OAuth callbacks (sign-in and calendar connect) honour each
    # state nonce once per process, and the callback harnesses reuse fixed
    # nonces. The store lives in services.auth.oauth_state; only if imported.
    oauth_state = sys.modules.get("services.auth.oauth_state")
    if oauth_state is not None:
        oauth_state.clear_consumed_oauth_nonces()
    # The crisis card's once-a-day event keys (note chat). Only if imported.
    crisis_support = sys.modules.get("services.crisis.support")
    if crisis_support is not None:
        crisis_support.clear_once_a_day()
    # spec §13 A126: the per-process "retention check due" cache
    # (services/loop/posttest.py). Only if imported.
    loop_posttest = sys.modules.get("services.loop.posttest")
    if loop_posttest is not None:
        loop_posttest.clear_posttest_due_cache()
    # #866 C3: the draft-on-enable rescan clock (per process). Only if imported.
    cij = sys.modules.get("services.check_item_drafting")
    if cij is not None:
        cij.reset_enable_scans()
    yield
    _unfreeze_model_mode_for_tests()
    clear_override_model_cache()
    academics.clear_academics_caches()
    course_context_service.clear_course_context_cache()
    growth.clear_growth_cache()
    gamification_service.clear_achievement_catalog_cache()
    analytics_consent.clear_analytics_consent_cache()
    feature_flags.clear_feature_flags_cache()
    feature_flags.clear_user_roles_cache()
    auth_guard.clear_account_state_cache()
    llm_budget.clear_llm_budget_cache()
    oauth_state = sys.modules.get("services.auth.oauth_state")
    if oauth_state is not None:
        oauth_state.clear_consumed_oauth_nonces()
    # The crisis card's once-a-day event keys (note chat). Only if imported.
    crisis_support = sys.modules.get("services.crisis.support")
    if crisis_support is not None:
        crisis_support.clear_once_a_day()
    loop_posttest = sys.modules.get("services.loop.posttest")
    if loop_posttest is not None:
        loop_posttest.clear_posttest_due_cache()
    cij = sys.modules.get("services.check_item_drafting")
    if cij is not None:
        cij.reset_enable_scans()


@pytest.fixture(autouse=True)
def _reset_degraded_mode_state():
    """Spec §13 A128: two pieces of per-process state. The embeddings breaker
    opens after a few failed embed calls — and many tests fail embed calls on
    purpose — so one test's failures would refuse the next test's calls; the
    evidence-slot guard warns once per (slot, model) per process, so a test
    that flips a slot would silence the next test's warning. Each test starts
    in the AFTER-BOOT state (the lifespan's check_slot_guards() has already
    warned about the loop slots whose Claude defaults await their eval), as a
    production request does — not with every default's first warning still
    to come out of the test's first model_for()."""
    from agents._providers import reset_slot_guard_for_tests
    from services.rag_service import reset_embedding_breaker_for_tests

    reset_embedding_breaker_for_tests()
    reset_slot_guard_for_tests(after_boot=True)
    yield
    reset_embedding_breaker_for_tests()
    reset_slot_guard_for_tests()


@pytest.fixture(autouse=True)
def _llm_budget_off(request, monkeypatch):
    """#119: pin the `llm_budget` kill switch to "off" for the hermetic suite,
    for the reason `_stateless_tutor_sessions_off` gives: a real-model run
    inside a request would otherwise resolve the flag from the fake store and
    warm the process's flag snapshot. tests/test_llm_budget.py turns it on per test.
    The `llm_outage_drill` flag (read on every real model request) likewise;
    tests/test_llm_outage_drill.py arms it per test."""
    if request.node.get_closest_marker("e2e_staging") or request.node.get_closest_marker("integration"):
        return
    monkeypatch.setenv("SAPLING_FLAG_LLM_BUDGET", "off")
    monkeypatch.setenv("SAPLING_FLAG_LLM_OUTAGE_DRILL", "off")
    # Jev is always on in real model mode (owner 2026-12-10: no flag, no env
    # var), and quiz v2 asks it first on every rubric grade and session build.
    # Off here, so no test meets Jev unasked; tests/test_quiz_v2_jev.py and the
    # learning-loop Jev tests turn it back on.
    from services import learning_decisions as _learning_decisions
    monkeypatch.setattr(_learning_decisions, "JEV_ENABLED", False)


@pytest.fixture(autouse=True)
def _db_scope_as_service(request, monkeypatch):
    """#115 / Trov #199: in production every request's PostgREST calls run as
    the student (db/scope.py; no flag, no off mode). The hermetic suite fakes
    the database (`_hermetic_supabase_client`), so it has no RLS to apply and
    no PostgREST to accept a minted token; here `db.scope.resolve_headers`
    answers the service role, as the database fake answers every query.
    Without this every request a test drives without a session cookie (a
    dependency override standing in for the guard) would be refused as
    unscoped, and every one with a cookie would need signing keys.

    The identity seam itself is tested for real: a test or module marked
    `real_db_scope` keeps the real resolver (tests/test_db_user_scope.py,
    test_async_db_client.py, test_check_item_drafting_scope.py, ...), and the
    integration and staging lanes run the real resolver against real
    PostgREST + RLS (tests/integration/test_cross_user_matrix_db.py)."""
    node = request.node
    if (node.get_closest_marker("real_db_scope")
            or node.get_closest_marker("e2e_staging")
            or node.get_closest_marker("integration")):
        yield
        return
    from db import scope as db_scope

    monkeypatch.setattr(db_scope, "resolve_headers", lambda target=None: None)
    yield


@pytest.fixture(autouse=True)
def _tutor_session_reads_follow_learn_table(monkeypatch):
    """The tutor-session ownership read moved from routes/learn.py to
    services/tutor_sessions.py so flashcards/feedback could share it. Dozens
    of learn tests drive the whole route through ONE `patch("routes.learn.
    table", side_effect=factory)`; this keeps the ownership read on that same
    factory by resolving the tutor's `table` at call time. A test of a
    non-learn route that needs a different answer patches
    `services.tutor_sessions.table` itself, which overrides this.

    #118: the learn code moved into services/tutor/, so those tests now use
    `patch_tutor("table", ...)` (tests/split_patches.py), which puts ONE mock
    on every tutor module; following any one of them follows that mock."""
    from services import tutor_sessions
    from services.tutor import messages as tutor_messages

    monkeypatch.setattr(tutor_sessions, "table", lambda name: tutor_messages.table(name))
    yield


@pytest.fixture
def embedding_cache_db():
    """Opt a test into the indexing pass's embedding cache
    (`_embedding_cache_unused` otherwise skips it)."""
    from services import rag_service

    return rag_service


@pytest.fixture(autouse=True)
def _embedding_cache_unused(request, monkeypatch):
    """Trov 199: every real-mode indexing pass reads and writes
    `embedding_cache` (#1087). Hermetic tests that run the real-mode pass
    fake `course_chunks` and the embed call per test, so here the pass embeds
    every record without the cache, as before the flag graduated.
    tests/test_embedding_cache.py asks for `embedding_cache_db`."""
    from services import rag_service

    if not (_db_opt_in(request) or "embedding_cache_db" in request.fixturenames):
        monkeypatch.setattr(rag_service, "_embedding_cache_active", lambda: False)
    yield


@pytest.fixture
def term_affinity_db():
    """Opt a test into retrieval's own-term ordering read
    (`_term_affinity_unasked` otherwise answers it with nothing)."""
    from services import rag_service

    return rag_service


@pytest.fixture(autouse=True)
def _term_affinity_unasked(request, monkeypatch):
    """Trov 199: every retrieval that names its reader asks
    `chunk_term_affinity()` how each candidate relates to the reader's term.
    The hermetic suite fakes `match_course_chunks` per test, so here that
    second read answers "nothing to reorder" without an rpc (no extra call on
    a test's fake, the similarity order kept). tests/test_rag_term_preference.py
    asks for `term_affinity_db`."""
    from services import rag_service

    if not (_db_opt_in(request) or "term_affinity_db" in request.fixturenames):
        monkeypatch.setattr(rag_service, "_term_affinity", lambda *_a, **_k: {})
    rag_service.reset_term_affinity_backoff()
    yield


@pytest.fixture
def tutor_store_db():
    """Opt a test into services/tutor_sessions.py's real store seams
    (`_tutor_pending_store` otherwise fakes them). The test fakes the
    rpc/table under them."""
    from services import tutor_sessions

    return tutor_sessions


@pytest.fixture(autouse=True)
def _tutor_pending_store(request, monkeypatch):
    """Trov 199: pending tutor sessions and their tombstones always live in
    the `tutor_pending_sessions` table. The hermetic suite has no database,
    so the store's seams run over tests/tutor_pending_fake.py's two dicts
    (`PENDING_SESSIONS`, `DISCARDED`), which a test seeds and reads. Emptied
    around every test: session ids are reused ("s1"), so one test's delete
    would otherwise 404 the next test's turn (#761)."""
    from services import tutor_sessions
    from tests import tutor_pending_fake

    tutor_pending_fake.reset()
    if not (_db_opt_in(request) or "tutor_store_db" in request.fixturenames):
        tutor_pending_fake.FakePendingStore(tutor_sessions).install(monkeypatch)
    yield
    tutor_pending_fake.reset()


@pytest.fixture(autouse=True)
def _quiz_answer_claim_follows_the_quiz_table(monkeypatch):
    """#597 put `/answer`'s `quiz_responses` INSERT behind a claim function
    (`insert_quiz_response_if_attempt_open`), because the check "is this
    attempt still open" and the insert have to be one locked sequence and
    PostgREST cannot express that. The call therefore leaves the `table()`
    seam for the `arpc()` one.

    Every answer test fakes PostgREST at `table`, so this reimplements the
    function's decision in Python over whatever `services.quiz.attempts.table`
    is currently bound to — the same trick, and for the same reason, as
    `_tutor_session_reads_follow_learn_table` above. What it deliberately does
    NOT fake is the lock: the fake reads the attempt and then inserts, so a
    test that wants to prove the guard arbitrates a MID-REQUEST close has to
    say so, by patching `services.quiz.attempts.arpc` itself (which overrides
    this) or by making its `quiz_attempts` read return a closed row. See
    tests/test_quiz_answer_claim_597.py.
    """
    from services.quiz import attempts as quiz_attempts

    async def _claim(function_name, params):
        assert function_name == quiz_attempts.RESPONSE_CLAIM_FN, function_name
        rows = await quiz_attempts.table("quiz_attempts").aselect(
            "*", filters={"id": f"eq.{params['p_attempt_id']}"},
        )
        if not rows:
            return "not_found"
        attempt = rows[0]
        if attempt.get("user_id") != params["p_user_id"]:
            return "not_owner"
        if attempt.get("completed_at"):
            return "completed"
        if attempt.get("abandoned_at"):
            return "abandoned"
        row = {
            "attempt_id": params["p_attempt_id"],
            "question_index": params["p_question_index"],
            "selected_index": params["p_selected_index"],
            "is_correct": params["p_is_correct"],
            "time_ms": params["p_time_ms"],
            "confidence": params["p_confidence"],
        }
        # The column CHECK is "exactly one of selected_index / answer_text",
        # so a choice answer carries no key at all, as the direct insert did.
        if params["p_answer_text"] is not None:
            row["answer_text"] = params["p_answer_text"]
        await quiz_attempts.table("quiz_responses").ainsert(row)
        return "inserted"

    monkeypatch.setattr(quiz_attempts, "arpc", _claim)


@pytest.fixture(autouse=True)
def _reset_ocr_fallback_warning():
    """Forget extraction_service's once-per-process "Docling not installed"
    warning around every test, so which test runs first can't decide whether
    a later test sees it."""
    from services import extraction_service
    extraction_service.reset_docling_fallback_state()
    yield
    extraction_service.reset_docling_fallback_state()


@pytest.fixture(autouse=True)
def _pin_ocr_languages(monkeypatch):
    """The OCR routes allowlist `lang` against the language packs the HOST's
    Tesseract has installed, and the default is `eng`. A machine whose
    Tesseract lacks the English pack (it happens: some distro packages ship
    only `osd` plus one other) then answers 400 before the code under test
    runs. Pin the list so the suite does not depend on the host; a test of the
    list itself sets its own (tests/test_parser_bombs.py `installed`)."""
    from services.extraction_backends import tesseract_backend
    monkeypatch.setattr(tesseract_backend, "_installed_langs", frozenset({"eng"}))


@pytest.fixture(autouse=True)
def _reset_events_service():
    """#118/#116: reset the observability queue, drop-counter, and one-time
    pricing-warning state around every test, so a queued row, a tripped
    overflow counter, or a shrunk test queue can't leak into the next test."""
    from services import events_service
    events_service.reset_for_tests()
    yield
    events_service.reset_for_tests()


@pytest.fixture(autouse=True)
def _reset_ai_budget():
    """PKG-06b: reset ai_budget's per-process state (request cache, once-per-day event set,
    platform timestamp) so one test's caps never leak into another."""
    from services import ai_budget
    ai_budget.reset_for_tests()
    yield
    ai_budget.reset_for_tests()


@pytest.fixture
def sink():
    """Collect events the code under test enqueues, instead of hitting the DB.

    Shared because two suites (`test_tool_signals_f5.py`,
    `test_quiz_tool_instrumentation.py`) had byte-for-byte copies of it, and
    the copies had already drifted: one drained the worker queue on teardown
    and the other didn't, so a row enqueued but not flushed by a test could
    surface in the NEXT test's list. The post-yield `flush_now()` is the
    load-bearing half — keep it.

    Yields the list of enqueued rows. A test that asserts on rows still calls
    `events_service.flush_now()` itself first: enqueueing is asynchronous, so
    the list is only complete after a drain.
    """
    from unittest.mock import MagicMock, patch

    from services import events_service

    events_service.reset_for_tests()
    rows: list[dict] = []

    def _capture(name):
        m = MagicMock()
        m.insert.side_effect = lambda payload: rows.extend(
            payload if isinstance(payload, list) else [payload]
        )
        return m

    with patch("services.events_service.table", side_effect=_capture):
        yield rows
        events_service.flush_now()


#: The exact top-level shape of a `POST /api/quiz/generate` response (#540 A1,
#: #543 E2). A literal here, never derived from the route, so a new top-level
#: field has to be added deliberately — which is the moment to ask whether it
#: leaks the answer key.
_GENERATE_TOP_LEVEL_KEYS = frozenset({
    "quiz_id", "questions", "requested_difficulty", "resolved_difficulty",
    "requested_count", "delivered_count",
})
#: Top-level fields the route serves only on some requests, so they cannot be
#: required the way the set above is — but must still be named here, so an
#: unexpected key is caught rather than waved through as "probably optional".
#: `source` (#537 G5) is an attempt id plus two counts describing how the quiz
#: was assembled; it carries no question content and no key.
#:
#: These are allowed only when the CALLER says the request should have earned
#: them (`expect_source=True`). A permanent allowance would mean a refactor
#: that emitted `source` on every generate — the practice metadata leaking
#: onto ordinary quizzes — passed every test using this fixture, which is the
#: drift the symmetric check exists to catch.
_GENERATE_OPTIONAL_TOP_LEVEL_KEYS = frozenset({"source"})
#: The keyless projection's per-question and per-option shapes (#546).
_KEYLESS_QUESTION_KEYS = frozenset({
    "type", "material_context",
    "id", "question", "concept_tested", "difficulty", "options",
    # W7: a short_answer's sanitized kit (layout only, never the key).
    "interaction",
})
_KEYLESS_OPTION_KEYS = frozenset({"label", "text"})
#: Substrings that would name an answer key if one ever reappeared under a
#: different field. A heuristic, not a proof — see the fixture's docstring.
_ANSWER_KEY_TOKENS = ("correct", "answer", "explanation", "solution")


@pytest.fixture
def assert_keyless_projection():
    """Assert a generate response is the keyless projection (#546) of the
    answer key that was actually stored for that attempt.

    Shared for the same reason `sink` above is: the two lanes that check this
    — `tests/test_quiz_answers_c.py` (mocked `table()`) and
    `tests/integration/test_quiz_subcutaneous_db.py` (real Postgres) — held
    byte-for-byte copies of the block, and the copies had already drifted (one
    said "the grounding above" where the anchors sit below; one reported only
    the *extra* option keys, so a MISSING one was invisible).

    Sharing a *test-side* helper is not the circularity the anchor guards
    against. The allowlists above are literals written on this side, never
    imported from `routes.quiz`, so a leak — or an accidental widening of the
    route's own `_strip_answer_key`/`_KEYLESS_*_KEYS` — fails these assertions
    instead of passing by construction because both sides moved together.

    Args:
        body: the WHOLE parsed response, not just `questions` — a sibling
            top-level field (say an `answer_key`) would sail past a check
            scoped to the questions list.
        stored: the attempt's decrypted `questions_json`, i.e. the real key
            generation persisted. Checking the projection against that rather
            than a hand-built fixture is what makes this grounded: it proves
            a key exists and was withheld, not merely that none was built.
    """
    def _walk(node, path=""):
        """Heuristic backstop: a leak that names itself obviously. Nothing
        more — the key-set assertions are the actual anchor."""
        if isinstance(node, dict):
            for k, v in node.items():
                lowered = k.lower()
                assert not any(tok in lowered for tok in _ANSWER_KEY_TOKENS), (
                    f"generate response leaks the answer key via key {path}.{k!r}"
                )
                _walk(v, f"{path}.{k}")
        elif isinstance(node, list):
            for i, item in enumerate(node):
                _walk(item, f"{path}[{i}]")

    def _assert(body, stored, *, expect_source=False):
        assert stored, "no questions were persisted — the grounding below is vacuous"
        assert all(any(o.get("correct") for o in q["options"]) for q in stored), (
            "every stored question must actually carry a marked-correct option, "
            "or the grounding below is vacuous"
        )

        served_keys = set(body.keys())
        expected = set(_GENERATE_TOP_LEVEL_KEYS)
        if expect_source:
            expected |= _GENERATE_OPTIONAL_TOP_LEVEL_KEYS
        missing = expected - served_keys
        unexpected = served_keys - expected
        assert not (missing or unexpected), (
            f"generate response top-level key drift — missing: {missing or '{}'}, "
            f"unexpected: {unexpected or '{}'}"
        )

        served = body["questions"]
        assert served, "generate served no questions — nothing was projected"
        assert len(served) == len(stored), (
            f"the keyless projection must serve every stored question: "
            f"served {len(served)}, stored {len(stored)}"
        )
        assert body["delivered_count"] == len(served), (
            f"delivered_count ({body['delivered_count']}) must count the "
            f"questions actually served ({len(served)})"
        )

        for i, (q, sq) in enumerate(zip(served, stored, strict=True)):
            leaked = set(q.keys()) - _KEYLESS_QUESTION_KEYS
            assert not leaked, (
                f"generate response question {i} carries unexpected key(s): {leaked}"
            )
            assert q["id"] == sq["id"], (
                f"served question {i} is not the stored one: id {q['id']} "
                f"vs {sq['id']}"
            )
            assert q["question"] == sq["question"], (
                f"served question {i} does not carry the stored stem"
            )
            assert len(q["options"]) == len(sq["options"]), (
                f"question {i}: served {len(q['options'])} options, "
                f"stored {len(sq['options'])}"
            )
            for j, (opt, sopt) in enumerate(zip(q["options"], sq["options"], strict=True)):
                option_drift = set(opt.keys()) ^ set(_KEYLESS_OPTION_KEYS)
                assert not option_drift, (
                    f"question {i} option {j} key drift (missing or "
                    f"unexpected): {option_drift}"
                )
                assert (opt["label"], opt["text"]) == (sopt["label"], sopt["text"]), (
                    f"question {i} option {j} is not the stored option: "
                    f"{opt['label']!r} vs {sopt['label']!r}"
                )

        _walk(body)

    return _assert


class UnstubbedSupabaseEgress(RuntimeError):
    """Raised by `_hermetic_egress_floor` when a test reaches Supabase."""


@pytest.fixture
def no_sync_db_on_loop(monkeypatch):
    """Opt-in (#117, docs/design/async-db-client.md §4.2): a sync PostgREST
    call made ON a running event loop raises `db.async_connection.SyncDbOnLoop`
    instead of only logging `db.sync_on_loop`. A converted router's test
    module uses it so a blocking call creeping back fails CI."""
    import db.async_connection as adb

    monkeypatch.setattr(adb, "RAISE_ON_SYNC_ON_LOOP", True)
    yield


class UnstubbedEmailEgress(RuntimeError):
    """Raised by `_hermetic_email_transport` when a test reaches Resend."""


class UnstubbedLLMEgress(RuntimeError):
    """Raised by `_hermetic_llm_transport` when a test reaches the LLM network."""


def _refuse_supabase(request):
    """The egress floor's Supabase transport: every request raises."""
    raise UnstubbedSupabaseEgress(
        f"unstubbed Supabase egress: {request.method} {request.url.path} reached the "
        "session egress floor (tests/conftest.py::_hermetic_egress_floor). The "
        "per-test hermetic client was gone: the test called monkeypatch.undo() or "
        "replaced db.connection._client. Patch the module's `table` instead, and "
        "undo only a pytest.MonkeyPatch.context() of your own. An opt-in lane's "
        "fixture that runs outside its test's own lift (session or module scope) "
        "wraps its database calls in `with _hermetic_egress_floor.supabase():`."
    )


def _refuse_jev(_request):
    import httpx2

    raise httpx2.ConnectError("unstubbed Jev egress (tests/conftest.py guard)")


def _refuse_email(*_args, **_kwargs):
    raise UnstubbedEmailEgress("unstubbed email egress: patch services.mail.service._client")


def _refusing_resend_client() -> MagicMock:
    fake = MagicMock(name="hermetic_resend_client")
    fake.post.side_effect = _refuse_email
    return fake


def _llm_egress_blocked(*_args, **_kwargs):
    raise UnstubbedLLMEgress(
        "unstubbed LLM egress: this test reached an LLM provider transport "
        "(google.genai._api_client.BaseApiClient or "
        "anthropic._base_client.*APIClient.request) and would have made a "
        "real, billable model call. Patch the service/agent seam the code "
        "path uses (e.g. <agent>.run, services.rag_service._client), or "
        "mark the test @pytest.mark.live_llm if the live call is intentional."
    )


# Lets tests assert the guard is installed without invoking it.
_llm_egress_blocked._sapling_llm_guard = True


# Every google-genai call — unary, streaming, sync, async, plus the File API's
# upload/download side channels — bottoms out in one of these BaseApiClient
# methods. We patch the CLASS, not an instance: clients are built in several
# places (services/rag_service.py's module-level client, and the pydantic-ai
# GoogleProviders that agents/_providers.py builds per event loop), so
# instance-level patching would miss whichever client
# was already constructed. Names are probed with hasattr so a google-genai bump
# that drops a private helper degrades gracefully instead of erroring.
_GENAI_EGRESS_METHODS = (
    # Public transport entry points (stable across google-genai majors).
    "request", "request_streamed", "async_request", "async_request_streamed",
    # Lower-level chokepoints, in case a public wrapper is ever bypassed.
    "_request", "_request_once", "_async_request", "_async_request_once",
    # File API paths that skip the request pipeline and drive httpx directly.
    "upload_file", "async_upload_file", "download_file", "async_download_file",
    "_upload_fd", "_async_upload_fd",
)
# If these ever stop existing the guard has silently become a no-op, which is
# worse than no guard at all — fail loudly instead.
_GENAI_REQUIRED_METHODS = ("request", "async_request")

# The Anthropic SDK's equivalent chokepoint (ADR 0030 — every agent slot
# defaults to Claude). Every Messages call, streamed or not, goes through
# `SyncAPIClient.request` / `AsyncAPIClient.request` in anthropic._base_client;
# the agents only ever build `AsyncAnthropic` (via pydantic-ai's
# AnthropicProvider, one per event loop), but both are patched so a stray sync
# client is caught too. Class-level for the same reason as google-genai's.
_ANTHROPIC_EGRESS_CLASSES = ("SyncAPIClient", "AsyncAPIClient")


def _llm_egress_targets() -> list[tuple[type, str]]:
    """Every (class, method) the LLM guard blocks. Raises when an installed SDK
    moved its transport seam: a guard that silently became a no-op is worse
    than no guard at all."""
    from anthropic import _base_client as anthropic_base_client
    from google.genai import _api_client as genai_api_client

    base = genai_api_client.BaseApiClient
    names = [name for name in _GENAI_EGRESS_METHODS if hasattr(base, name)]
    missing = [n for n in _GENAI_REQUIRED_METHODS if n not in names]
    if missing:  # pragma: no cover - only trips on a google-genai API change
        raise RuntimeError(
            f"hermetic LLM guard could not patch {missing} on "
            "google.genai._api_client.BaseApiClient — the installed google-genai "
            "moved its transport seam. Update _GENAI_EGRESS_METHODS in "
            "tests/conftest.py; do not leave the suite unguarded."
        )
    targets = [(base, name) for name in names]
    for cls_name in _ANTHROPIC_EGRESS_CLASSES:
        cls = getattr(anthropic_base_client, cls_name, None)
        if cls is None or not hasattr(cls, "request"):  # pragma: no cover
            raise RuntimeError(
                f"hermetic LLM guard could not patch anthropic._base_client."
                f"{cls_name}.request — the installed anthropic SDK moved its "
                "transport seam. Update _ANTHROPIC_EGRESS_CLASSES in "
                "tests/conftest.py; do not leave the suite unguarded."
            )
        targets.append((cls, "request"))
    return targets


def _db_opt_in(request) -> bool:
    """The lanes that deliberately talk to a real database."""
    node = request.node
    return bool(node.get_closest_marker("e2e_staging") or node.get_closest_marker("integration"))


def _llm_opt_in(request) -> bool:
    """The lanes that deliberately talk to real infrastructure or a live model."""
    return _db_opt_in(request) or bool(request.node.get_closest_marker("live_llm"))


class LiveEgress(SimpleNamespace):
    """What `_hermetic_egress_floor` replaced: the live values the opt-in lanes
    lift it to (`supabase_client`, `async_client`, `llm`, `jev_transport`)."""

    @contextmanager
    def supabase(self):
        """Lift the database floor for the length of the block only.

        This is for an opt-in lane's fixture that runs outside its test's own
        lift: a session or module fixture runs before any per-test guard, and a
        per-test fixture's order beside `_hermetic_supabase_client` is not
        guaranteed. Examples are the integration lane's reseed and its
        PostgREST schema-cache wait. The lift is on a MonkeyPatch of its own,
        so on exit the block's starting value is back: the floor, or a test's
        own lift. A unit test that runs after the block still meets the floor."""
        import db.async_connection as adb
        import db.connection as dbconn

        with pytest.MonkeyPatch.context() as mp:
            mp.setattr(dbconn, "_client", self.supabase_client)
            mp.setattr(adb, "_async_client", self.async_client)
            yield self.supabase_client


@pytest.fixture(scope="session", autouse=True)
def _hermetic_egress_floor():
    """The egress floor under every per-test hermetic guard (spec §13 A123 review).

    The per-test guards below are installed with the test's own `monkeypatch`,
    so a test that calls `monkeypatch.undo()` removes them mid-test. The A123
    branch found such a test (tests/test_learning_review.py) that then sent a
    real GET to the local stack at 127.0.0.1:54321.

    This floor sits under those guards for the whole session. It is owned by a
    MonkeyPatch that no test can reach:
      • `db.connection._client` is a client whose transport refuses every request;
      • the google-genai and anthropic transport methods refuse (the LLM guard's
        blocker);
      • Jev's transport refuses;
      • Resend's client refuses, and RESEND_API_KEY is blank.
    When a test undoes a per-test guard, monkeypatch restores the value that
    guard replaced, which is this floor and never the network.

    The opt-in lanes (`e2e_staging`, `integration`, `live_llm`) lift the floor
    with the test's own monkeypatch, so it is back when that test ends. Yields
    the live values they lift it to (a `LiveEgress`). A lane fixture that runs
    outside its test's own lift uses `LiveEgress.supabase()`, which lifts the
    database floor for its own block only."""
    import config
    import db.async_connection as adb
    import db.connection as dbconn
    import httpx
    import httpx2
    from agents import _jev
    from services.mail import service as email_service

    llm = _llm_egress_targets()
    live = LiveEgress(
        supabase_client=dbconn._client,
        async_client=adb._async_client,
        llm=[(owner, name, getattr(owner, name)) for owner, name in llm],
        jev_transport=_jev._transport_override,
    )
    floor_client = httpx.Client(transport=httpx.MockTransport(_refuse_supabase))
    # #117: the async twin's client refuses the same way (never built per loop).
    floor_async = httpx.AsyncClient(transport=httpx.MockTransport(_refuse_supabase))
    mp = pytest.MonkeyPatch()
    mp.setattr(dbconn, "_client", floor_client)
    mp.setattr(adb, "_async_client", lambda: floor_async)
    for owner, name in llm:
        mp.setattr(owner, name, _llm_egress_blocked)
    mp.setattr(_jev, "_transport_override", httpx2.MockTransport(_refuse_jev))
    _jev.reset_for_tests()
    mp.setattr(config, "RESEND_API_KEY", "")
    mp.setattr(email_service, "_client", _refusing_resend_client())
    try:
        yield live
    finally:
        mp.undo()
        _jev.reset_for_tests()
        floor_client.close()


@pytest.fixture(autouse=True)
def _hermetic_supabase_client(request, monkeypatch, _hermetic_egress_floor):
    """Hermetic safety net (#210): no test may make a real Supabase call.

    Every db access ultimately flows through `db.connection._client` (the single
    persistent httpx.Client behind SupabaseTable). Routes/services that call
    `db.connection.table()` directly — e.g. `apply_graph_update` inside the
    document-upload legacy pipeline — would otherwise escape a test's per-route
    `table` mock and hit the network (the whole `test_documents_routes` module
    was failing/quarantined for exactly this reason). Replace that client with a
    stub returning benign empty responses. Tests that need specific db data still
    patch their own `table`/service reference; this only catches what escapes.

    The opt-in `e2e_staging` and `integration` tests intentionally talk to a real
    database: they get the live client back, for that one test. Under this stub
    the session's `_hermetic_egress_floor` refuses every request, so a test that
    undoes its monkeypatch still reaches no database.
    """
    import db.async_connection as adb
    import db.connection as dbconn

    if _db_opt_in(request):
        monkeypatch.setattr(dbconn, "_client", _hermetic_egress_floor.supabase_client)
        monkeypatch.setattr(adb, "_async_client", _hermetic_egress_floor.async_client)
        return

    def _empty_response(*_args, **_kwargs):
        resp = MagicMock(name="supabase_response")
        resp.raise_for_status.return_value = None
        resp.json.return_value = []
        resp.headers = {}
        return resp

    fake_client = MagicMock(name="hermetic_supabase_client")
    for verb in ("get", "post", "patch", "delete"):
        getattr(fake_client, verb).side_effect = _empty_response
    monkeypatch.setattr(dbconn, "_client", fake_client)

    # #117: the async twin's per-loop client gets the same net, so an `a*`
    # call that escapes a test's `table` patch is caught exactly as a sync one.
    from unittest.mock import AsyncMock

    fake_async = MagicMock(name="hermetic_supabase_async_client")
    for verb in ("get", "post", "patch", "delete"):
        setattr(fake_async, verb, AsyncMock(side_effect=_empty_response))
    monkeypatch.setattr(adb, "_async_client", lambda: fake_async)


@pytest.fixture(autouse=True)
def _hermetic_blob_store(monkeypatch):
    """No test may reach R2 (#1087, services/blob_store.py). A developer's
    .env can carry real ORIGINALS_R2_* values, so they are blanked: the store
    is "not configured" unless a test installs one (`blob_store.use(
    MemoryBlobStore())`); the override is dropped after every test."""
    from services import blob_store

    for name in ("ORIGINALS_R2_ACCOUNT_ID", "ORIGINALS_R2_ACCESS_KEY_ID",
                 "ORIGINALS_R2_SECRET_ACCESS_KEY", "ORIGINALS_R2_BUCKET",
                 "ORIGINALS_LOCAL_DIR"):
        monkeypatch.delenv(name, raising=False)
    blob_store.reset_for_tests()
    yield
    blob_store.reset_for_tests()


@pytest.fixture(autouse=True)
def _hermetic_email_transport(monkeypatch):
    """No test may send real email. A developer's .env can carry a real
    RESEND_API_KEY (config.py load_dotenv()s it), so force the kill switch on
    and cut the Resend client: a test that wants the send path patches both
    back explicitly (see tests/test_email_service.py)."""
    import config
    from services.mail import service as email_service

    monkeypatch.setattr(config, "RESEND_API_KEY", "")
    monkeypatch.setattr(email_service, "_client", _refusing_resend_client())
    monkeypatch.setattr(email_service, "_sleep", lambda _s: None)


@pytest.fixture(autouse=True)
def _hermetic_llm_transport(request, monkeypatch, _hermetic_egress_floor):
    """Hermetic safety net (#379): no test may make a real LLM call.

    The sibling `_hermetic_supabase_client` guarantees the default lane never
    touches Supabase; this is the same guarantee for Gemini. Without it, a
    forgotten `patch(...)` plus a `GEMINI_API_KEY` in the environment (CI sets a
    dummy one, dev machines have a real one) turns a unit test into a real,
    billable network call — silently, since a passing test looks identical
    either way. Rather than stub agent logic, we cut the wire underneath it:
    the google-genai and anthropic transport classes raise instead of
    dialling out, so an
    unstubbed call path fails with a pointed error naming the escape hatch.

    The opt-in lanes are the exceptions: `e2e_staging` and `integration` talk to
    real infrastructure, and `live_llm` marks the handful of tests (see
    test_ocr_pipeline.py) that deliberately exercise a live model. They get the
    live transport back, for that one test. The same block is installed once
    per session by `_hermetic_egress_floor`, under every test's monkeypatch, so
    a test that undoes its monkeypatch is still blocked.
    """
    if _llm_opt_in(request):
        for owner, name, live in _hermetic_egress_floor.llm:
            monkeypatch.setattr(owner, name, live)
        return
    for owner, name in _llm_egress_targets():
        monkeypatch.setattr(owner, name, _llm_egress_blocked)


@pytest.fixture
def live_accounts(monkeypatch):
    """Opt-in, for tests that run the REAL guard (`_real_*`): every user id
    names a live, approved `users` row. Since #756 the guard reads the account,
    and the hermetic DB answers that read with no row (→ 401). A test about
    the account states themselves mocks the read instead
    (test_auth_session_access_756.py)."""
    from services import auth_guard

    monkeypatch.setattr(
        auth_guard, "_read_account_state", lambda _uid: auth_guard.AccountRecord(auth_guard.ACCOUNT_ACTIVE)
    )


#: The offering `_bypass_course_enrollment` hands a gated write when the
#: test's fake table resolves none.
BYPASS_OFFERING_ID = "off-bypass"


@pytest.fixture(autouse=True)
def _bypass_course_enrollment(request, monkeypatch):
    """#115: course-keyed writes (upload, scan-concepts, notes create/move,
    tutor start-session with a course_id) go through
    `academics.require_course_enrollment`, which answers with ONE read:
    `academics.enrolled_offering_for_course`. Tests that mock `table()` for
    the route's own logic predate it and do not model enrollments, so — like
    the auth guard below — that read is replaced by the pre-#115 resolution
    (the current-term offering, `resolve_offering(create=True)`, or the
    stand-in `BYPASS_OFFERING_ID` when the test's fake table models no
    offering): the gate passes and the write lands where it used to. One
    module-level patch covers every importer, because
    `require_course_enrollment` looks the function up as a module global. A
    test that pins the offering patches `routes.<module>.require_course_enrollment`.

    Opt out with `@pytest.mark.real_course_enrollment`; tests against a real
    DB (integration / e2e_staging) always run the real gate."""
    if (request.node.get_closest_marker("real_course_enrollment")
            or request.node.get_closest_marker("e2e_staging")
            or request.node.get_closest_marker("integration")):
        return
    from services import academics

    monkeypatch.setattr(
        academics, "enrolled_offering_for_course",
        lambda _user_id, course_id: (
            academics.resolve_offering(course_id, create=True) or BYPASS_OFFERING_ID
        ),
    )


@pytest.fixture(autouse=True)
def _hermetic_jev_transport(request, monkeypatch, _hermetic_egress_floor):
    """The `_hermetic_llm_transport` guarantee for Jev (PKG-15): no test reaches
    api.typesafe.ai. Every agents/_jev.py client is built on its
    `_transport_override`, so a refusing transport installed here makes an
    unstubbed Jev call fail (as a `transport` JevUnavailable — the seam then
    falls back, so the test sees Gemini's answer, never a live Jev one). Tests
    that script Jev install their own httpx2.MockTransport over this one. The
    opt-in lanes get the live transport back, for that one test; under both,
    the session's `_hermetic_egress_floor` refuses."""
    import httpx2

    from agents import _jev

    if _llm_opt_in(request):
        transport = _hermetic_egress_floor.jev_transport
    else:
        transport = httpx2.MockTransport(_refuse_jev)
    monkeypatch.setattr(_jev, "_transport_override", transport)
    _jev.reset_for_tests()
    yield
    _jev.reset_for_tests()


@pytest.fixture(autouse=True)
def _bypass_session_auth(request, monkeypatch):
    """Stub the auth guard so tests don't need to mint session tokens.

    Tests historically called routes with `user_id` in the body/query/path
    and no session token. After the auth-guard hardening (no query-param
    fallback for identity), routes return 401 without a valid session.
    To keep the existing test contract working, we replace
    `require_self` / `require_admin` / `get_session_user_id` with stubs
    in every place they were imported.

    The opt-in `e2e_staging` test exercises the REAL auth path (it mints valid
    HMAC sessions and asserts 401 without one), so we leave the guard intact for it.
    """
    if request.node.get_closest_marker("e2e_staging") or request.node.get_closest_marker("integration"):
        return
    from services import auth_guard

    def _decode_session_stub(request):
        uid = (
            request.query_params.get("user_id")
            or request.path_params.get("user_id")
            or "user_andres"
        )
        return {"user_id": uid, "exp": 9999999999}

    def _get_session_user_id_stub(request, **_kwargs):
        # **_kwargs: the real guard takes `allow_unapproved=` (#756).
        return _decode_session_stub(request)["user_id"]

    def _require_self_stub(user_id, request, **_kwargs):
        return None

    def _require_admin_stub(request, **_kwargs):
        # **_kwargs: the real guard takes `max_session_age=` (admin step-up).
        return None

    def _require_admin_recent_stub(request):
        return None

    def _require_role_stub(role_slug):
        def _checker(request):
            return None
        return _checker

    auth_guard._real_decode_session = auth_guard._decode_session
    auth_guard._real_require_self = auth_guard.require_self
    auth_guard._real_get_session_user_id = auth_guard.get_session_user_id
    auth_guard._real_require_admin = auth_guard.require_admin
    auth_guard._real_require_admin_recent = auth_guard.require_admin_recent
    auth_guard._real_require_role = auth_guard.require_role

    monkeypatch.setattr(auth_guard, "_decode_session", _decode_session_stub)
    monkeypatch.setattr(auth_guard, "require_self", _require_self_stub)
    monkeypatch.setattr(auth_guard, "get_session_user_id", _get_session_user_id_stub)
    monkeypatch.setattr(auth_guard, "require_admin", _require_admin_stub)
    monkeypatch.setattr(auth_guard, "require_admin_recent", _require_admin_recent_stub)
    monkeypatch.setattr(auth_guard, "require_role", _require_role_stub)

    for mod_name in list(sys.modules):
        # services.quiz.* / services.tutor.* / services.loop.*: the quiz, learn
        # and learn_loop splits (#118) moved guarded handler bodies there.
        if not mod_name.startswith(("routes.", "services.quiz.", "services.tutor.", "services.loop.")):
            continue
        mod = sys.modules[mod_name]
        if hasattr(mod, "require_self"):
            monkeypatch.setattr(mod, "require_self", _require_self_stub)
        if hasattr(mod, "get_session_user_id"):
            monkeypatch.setattr(mod, "get_session_user_id", _get_session_user_id_stub)
        if hasattr(mod, "require_admin"):
            monkeypatch.setattr(mod, "require_admin", _require_admin_stub)
        if hasattr(mod, "require_admin_recent"):
            monkeypatch.setattr(mod, "require_admin_recent", _require_admin_recent_stub)
        if hasattr(mod, "require_role"):
            monkeypatch.setattr(mod, "require_role", _require_role_stub)
