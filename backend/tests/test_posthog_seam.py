"""The PostHog seam (ADR 0028): gating, the one event mirror, the AI-span
allowlist, exception-capture safety, and best-effort account deletion.

Everything here runs hermetically: under pytest the real gate says "off", so
tests that need an "on" seam install a fake client or patch the gate
explicitly, and the no-network tests assert that no socket is ever opened.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import socket
import sys
import time
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import httpx
import pytest
from fastapi import BackgroundTasks, Depends, FastAPI, Request
from fastapi.testclient import TestClient

from services import analytics_consent, events_service, feature_flags, posthog_client
from services.analytics_consent import Consent
from tests.split_patches import patch_flashcards, patch_profile_table

# The shape production actually issues (routes/auth.py: f"user_{google_id}").
# users.id is TEXT, not a UUID — a UUID-only rule would drop every real user.
USER_ID = "user_109876543210987654321"
# Stands in for decrypted student text (a note body, a chat message, a name).
SECRET = "SECRET-student-note-Ada-Lovelace-4471"


# ── Fixtures ────────────────────────────────────────────────────────────────


@pytest.fixture
def fake_client(monkeypatch):
    """Install a fake PostHog client, with the gate saying "on" (under pytest
    the real gate is always off, and it is re-read on every submit)."""
    client = MagicMock(name="PosthogClient")
    monkeypatch.setattr(posthog_client, "disabled_reason", lambda **k: None)
    posthog_client.set_client_for_tests(client)
    try:
        yield client
    finally:
        posthog_client.flush_queue(timeout_seconds=5)
        posthog_client.set_client_for_tests(None)


def _drain():
    """Wait for the PostHog worker to deliver (or drop) everything queued."""
    assert posthog_client.flush_queue(timeout_seconds=5), "PostHog queue did not drain"


_REAL_LOOKUP = analytics_consent._lookup
_REAL_SCHEDULE = posthog_client._schedule_second_pass


@pytest.fixture(autouse=True)
def no_second_delete_timer(monkeypatch):
    """delete_person schedules a real 90 s daemon timer for its second pass;
    record the request instead (TestNoRecreateAfterDelete drives the real one
    with a fake Timer)."""
    scheduled: list[str] = []
    monkeypatch.setattr(posthog_client, "_schedule_second_pass", scheduled.append)
    return scheduled


@pytest.fixture(autouse=True)
def consent_db(monkeypatch):
    """Stand-in for the users/user_settings read behind analytics_consent:
    user id -> Consent. Anything not listed is DENIED, exactly as a missing
    users row is. Records every lookup so tests can count round trips."""
    answers: dict[str, Consent] = {USER_ID: Consent.ALLOWED}
    calls: list[str] = []

    def fake_lookup(uid):
        calls.append(uid)
        answer = answers.get(uid, Consent.DENIED)
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(analytics_consent, "_lookup", fake_lookup)
    analytics_consent.clear_analytics_consent_cache()
    # Start from the request-free defaults (no request scope, no DNT/GPC),
    # as the sweeper or a script does.
    from services.request_context import _PRIVACY_SIGNAL_CTX, _REQUEST_CTX

    scope_token = _REQUEST_CTX.set(None)
    signal_token = _PRIVACY_SIGNAL_CTX.set(False)
    try:
        yield SimpleNamespace(answers=answers, calls=calls)
    finally:
        # Deliver anything still queued against THIS test's fake lookup.
        posthog_client.flush_queue(timeout_seconds=5)
        _PRIVACY_SIGNAL_CTX.reset(signal_token)
        _REQUEST_CTX.reset(scope_token)
        analytics_consent.clear_analytics_consent_cache()


_REAL_PA_ON = posthog_client._product_analytics_on


@pytest.fixture(autouse=True)
def product_analytics_on(monkeypatch):
    """The hermetic DB has no `feature_flags` row, so `product_analytics`
    resolves to its off default (#620); every other test in this module is
    about delivery once the admin switch is on, so default it to on here.
    ``TestProductAnalyticsFlag`` exercises the real gating."""
    monkeypatch.setattr(posthog_client, "_product_analytics_on", lambda actor: True)


@pytest.fixture
def no_network(monkeypatch):
    """Record (and refuse) every outbound socket connect."""
    attempts: list = []

    def _refuse(self, address, *a, **k):
        attempts.append(address)
        raise OSError("network disabled by test")

    monkeypatch.setattr(socket.socket, "connect", _refuse)
    monkeypatch.setattr(socket.socket, "connect_ex", _refuse)
    return attempts


_ON_ENV = {
    "POSTHOG_PROJECT_TOKEN": "phc_test",
    "SAPLING_MODEL_MODE": "real",
    "APP_ENV": "local",
}


# ── 1. Gating ───────────────────────────────────────────────────────────────


def _gate(env, *, under_pytest=False, for_erasure=False):
    """The pure gate, with the mode resolved by the LLM seam itself
    (agents._providers.model_mode) from the env under test."""
    from agents import _providers

    with patch.dict("os.environ", {"SAPLING_MODEL_MODE": env.get("SAPLING_MODEL_MODE", "")}):
        mode = _providers.model_mode()
    return posthog_client._disabled_reason_for(
        env, under_pytest=under_pytest, model_mode=mode, for_erasure=for_erasure,
    )


class TestGate:
    def test_token_set_real_mode_local_is_on(self):
        assert _gate(_ON_ENV) is None

    def test_production_with_token_is_on(self):
        env = {**_ON_ENV, "APP_ENV": "production"}
        assert _gate(env) is None

    @pytest.mark.parametrize(
        "override, expect",
        [
            ({"POSTHOG_PROJECT_TOKEN": ""}, "POSTHOG_PROJECT_TOKEN"),
            ({"POSTHOG_PROJECT_TOKEN": "   "}, "POSTHOG_PROJECT_TOKEN"),
            ({"SAPLING_MODEL_MODE": "function"}, "SAPLING_MODEL_MODE"),
            ({"SAPLING_MODEL_MODE": " Function "}, "SAPLING_MODEL_MODE"),
            ({"APP_ENV": "test"}, "APP_ENV=test"),
        ],
    )
    def test_each_forced_off_rule(self, override, expect):
        env = {**_ON_ENV, **override}
        reason = _gate(env)
        assert reason is not None and expect in reason

    def test_pytest_forces_off_even_when_everything_else_says_on(self):
        reason = _gate(_ON_ENV, under_pytest=True)
        assert reason == "running under pytest"

    def test_real_gate_is_off_in_this_process(self, monkeypatch):
        # The live gate, with a token deliberately present: pytest wins.
        monkeypatch.setenv("POSTHOG_PROJECT_TOKEN", "phc_test")
        monkeypatch.setenv("SAPLING_MODEL_MODE", "real")
        assert posthog_client.disabled_reason() is not None

    def test_there_is_no_posthog_disabled_env_gate(self):
        """The runtime switch is the product_analytics flag (CLAUDE.md: never
        gate with a new env var); the pure gate ignores POSTHOG_DISABLED (a
        truthy leftover only stops initialize_posthog — tested there)."""
        assert _gate({**_ON_ENV, "POSTHOG_DISABLED": "1"}) is None


@pytest.mark.parametrize(
    "override",
    [
        {"POSTHOG_PROJECT_TOKEN": ""},
        {"SAPLING_MODEL_MODE": "function"},
        {"APP_ENV": "test"},
    ],
)
def test_disabled_means_no_client_no_processor_no_network(override, monkeypatch, no_network):
    """Every forced-off rule, evaluated as if NOT under pytest: no Posthog()
    constructed, no AI span processor, and no socket opened by any seam use."""
    env = {**_ON_ENV, **override}
    monkeypatch.setattr(
        posthog_client, "disabled_reason",
        lambda **k: _gate(env, **k),
    )
    with patch("posthog.Posthog") as ctor:
        assert posthog_client.initialize_posthog() is False
        ctor.assert_not_called()
    assert posthog_client._client is None

    events_service.log_event("note.created", category="usage", user_id=USER_ID, payload={})
    posthog_client.capture_exception(ValueError("x"), user_id=USER_ID, request_id=None)
    with patch("httpx.post") as post:
        posthog_client.delete_person(USER_ID)
    if "POSTHOG_PROJECT_TOKEN" not in override:
        post.assert_not_called()
    assert no_network == []


def test_enabled_client_is_constructed_with_privacy_settings(monkeypatch):
    monkeypatch.setattr(posthog_client, "disabled_reason", lambda **k: None)
    monkeypatch.setenv("POSTHOG_PROJECT_TOKEN", "phc_test")
    monkeypatch.delenv("POSTHOG_HOST", raising=False)
    with patch("posthog.Posthog") as ctor:
        try:
            assert posthog_client.initialize_posthog() is True
            client = posthog_client._client
            assert client is ctor.return_value
            kwargs = ctor.call_args.kwargs
            assert kwargs["project_api_key"] == "phc_test"
            assert kwargs["host"] == "https://us.i.posthog.com"  # US cloud default
            assert kwargs["capture_exception_code_variables"] is False
            assert kwargs["enable_exception_autocapture"] is False
            assert kwargs["before_send"] is posthog_client._scrub_event
            # A personal key must never reach the capture client (it would
            # start feature-flag polling = background network).
            assert "personal_api_key" not in kwargs and "secret_key" not in kwargs
            # Idempotent.
            assert posthog_client.initialize_posthog() is True
            assert posthog_client._client is client
            assert ctor.call_count == 1
        finally:
            posthog_client.shutdown_posthog()
    assert posthog_client._client is None


def test_lifespan_under_pytest_builds_no_client():
    """The app's own lifespan runs initialize_posthog; under pytest it must
    leave the client None even with a token in the environment."""
    with patch.dict("os.environ", {"POSTHOG_PROJECT_TOKEN": "phc_test"}), \
         patch("posthog.Posthog") as ctor:
        assert posthog_client.initialize_posthog() is False
        ctor.assert_not_called()


# ── 2. The chokepoint mirror ────────────────────────────────────────────────


class TestMirror:
    def test_log_event_mirrors_same_name_payload_and_uuid(self, fake_client, sink, monkeypatch):
        # Staging and prod share one PostHog project: every event is labelled.
        monkeypatch.setattr(posthog_client.config, "APP_ENV", "staging")
        events_service.log_event(
            "note.created",
            category="usage",
            user_id=USER_ID,
            request_id="req-123",
            payload={"note_id": "n1", "has_body": True},
            content=SECRET,
        )
        _drain()
        fake_client.capture.assert_called_once()
        _drain()
        call = fake_client.capture.call_args
        assert call.args == ("note.created",)
        assert call.kwargs["distinct_id"] == USER_ID
        assert call.kwargs["properties"] == {
            "note_id": "n1", "has_body": True, "event_category": "usage",
            "request_id": "req-123", "environment": "staging",
        }
        # Neither the content nor its fingerprint is forwarded.
        assert SECRET not in json.dumps(call.kwargs, default=str)
        assert "content_fp" not in call.kwargs["properties"]
        # And our own table still got its row.
        events_service.flush_now()
        assert [r["event_type"] for r in sink] == ["note.created"]

    def test_kill_switch_stops_the_mirror_too(self, fake_client, monkeypatch, sink):
        monkeypatch.setenv("EVENTS_LOGGING_ENABLED", "false")
        events_service.log_event("note.created", category="usage", user_id=USER_ID)
        _drain()
        fake_client.capture.assert_not_called()

    def test_no_user_and_no_session_user_sends_nothing(self, fake_client, consent_db, sink):
        """No personless events: sweeper/DBOS-style work that names nobody,
        outside any request, is not sent at all — our own row is kept."""
        events_service.log_event("rag.index_failed", category="error", payload={"doc_id": "d"})
        _drain()
        fake_client.capture.assert_not_called()
        assert consent_db.calls == []
        events_service.flush_now()
        assert [r["event_type"] for r in sink] == ["rag.index_failed"]

    def test_a_failing_client_never_raises_or_costs_the_db_row(self, fake_client, sink):
        fake_client.capture.side_effect = RuntimeError("posthog down")
        events_service.log_event("note.created", category="usage", user_id=USER_ID)
        events_service.flush_now()
        assert [r["event_type"] for r in sink] == ["note.created"]

    def test_no_client_is_a_no_op(self, sink):
        assert posthog_client._client is None
        events_service.log_event("note.created", category="usage", user_id=USER_ID)
        events_service.flush_now()
        assert len(sink) == 1

    def test_real_client_capture_is_non_blocking(self, monkeypatch, no_network):
        """The request thread only enqueues onto OUR queue; our worker hands
        the event to posthog-python, whose own consumer uploads. With every
        socket refused, log_event still returns immediately.

        "Immediately" without a clock: capture is held until log_event has
        returned, so a request thread that sent the event itself, or waited for
        the worker to send it, would never be released."""
        from posthog import Posthog

        monkeypatch.setattr(posthog_client, "disabled_reason", lambda **k: None)
        client = Posthog(
            "phc_test", host="https://us.i.posthog.com", flush_interval=60, max_retries=0,
        )
        try:
            import threading

            threads: list[str] = []
            released: list[bool] = []
            request_returned = threading.Event()
            real_capture = client.capture

            def held_capture(*a, **k):
                threads.append(threading.current_thread().name)
                # The 30 s is a hang guard: the passing path is released at once.
                released.append(request_returned.wait(30))
                return real_capture(*a, **k)

            monkeypatch.setattr(client, "capture", held_capture)
            posthog_client.set_client_for_tests(client)
            events_service.log_event("note.created", category="usage", user_id=USER_ID)
            request_returned.set()
            # Handed to the SDK by OUR worker, not on the request thread.
            _drain()
            assert threads == ["posthog-send"] and released == [True]
        finally:
            posthog_client.set_client_for_tests(None)
            # The consumer's one upload attempt hits the refused socket and
            # gives up (max_retries=0); shutdown then returns promptly.
            client.shutdown()


class TestFlashcardEvents:
    """The two events added to the taxonomy for ADR 0028 are emitted through
    events_service (so both pipelines see them)."""

    def test_generate_emits_flashcard_generated(self, sink):
        from main import app

        from services.flashcards.context import FlashcardGrounding

        material = FlashcardGrounding(documents=[{"x": 1}], weak_concepts=["a", "b"])
        with patch_flashcards("_course_grounding", return_value=material), \
             patch_flashcards("generate_flashcards", return_value=[{"front": SECRET, "back": "b"}]), \
             patch_flashcards("table") as t, \
             patch_flashcards("check_achievements"):
            t.return_value.select.return_value = []
            r = TestClient(app).post("/api/flashcards/generate", json={
                "user_id": USER_ID, "topic": "CS", "count": 1,
            })
        assert r.status_code == 200
        events_service.flush_now()
        rows = [x for x in sink if x["event_type"] == "flashcard.generated"]
        assert len(rows) == 1
        assert rows[0]["user_id"] == USER_ID
        assert rows[0]["payload"] == {
            "card_count": 1, "documents_used": 1, "weak_concepts_used": 2, "via": "topic",
        }
        assert SECRET not in json.dumps(rows[0])

    def test_import_generate_emits_flashcard_generated_once(self, sink):
        """#677 review: AI generation through the import flow emitted nothing.
        /import/generate is the generation; /import/commit only persists the
        kept cards (from any import source), so it must not emit too."""
        from main import app

        cards = [{"front": SECRET, "back": "b"}, {"front": "q", "back": "a"}]
        with patch_flashcards("check_rate_limit", return_value=None), \
             patch_flashcards("gemini_generate_cards", return_value=cards):
            r = TestClient(app).post("/api/flashcards/import/generate", json={
                "user_id": USER_ID, "source": "paste", "text": "notes", "count": 2,
            })
        assert r.status_code == 200
        with patch_flashcards("table"), \
             patch_flashcards("check_achievements"):
            r = TestClient(app).post("/api/flashcards/import/commit", json={
                "user_id": USER_ID, "topic": "CS", "cards": cards, "dedup": False,
            })
        assert r.status_code == 200
        events_service.flush_now()
        rows = [x for x in sink if x["event_type"] == "flashcard.generated"]
        assert [x["payload"] for x in rows] == [{
            "card_count": 2, "documents_used": 0, "weak_concepts_used": 0, "via": "paste",
        }]
        assert SECRET not in json.dumps(rows)

    def test_zero_cards_is_not_a_generation(self, sink):
        """#677 re-review: a generation that yields no cards must not count."""
        from main import app

        with patch_flashcards("check_rate_limit", return_value=None), \
             patch_flashcards("gemini_generate_cards", return_value=[]):
            r = TestClient(app).post("/api/flashcards/import/generate", json={
                "user_id": USER_ID, "source": "paste", "text": "notes", "count": 2,
            })
        assert r.status_code == 200
        events_service.flush_now()
        assert not [x for x in sink if x["event_type"] == "flashcard.generated"]

    def test_rate_emits_flashcard_reviewed(self, sink):
        from main import app

        with patch_flashcards("table") as t, \
             patch_flashcards("check_achievements"):
            t.return_value.select.return_value = [{"id": "c1", "times_reviewed": 2}]
            r = TestClient(app).post("/api/flashcards/rate", json={
                "user_id": USER_ID, "card_id": "c1", "rating": 3,
            })
        assert r.status_code == 200
        events_service.flush_now()
        rows = [x for x in sink if x["event_type"] == "flashcard.reviewed"]
        assert [x["payload"] for x in rows] == [{"card_id": "c1", "rating": 3}]


# ── 3. AI-span allowlist ────────────────────────────────────────────────────


# ── 4. Exception capture ────────────────────────────────────────────────────


class TestExceptionCapture:
    def test_real_sdk_event_has_no_locals_and_no_message(self, monkeypatch):
        """Through the real posthog SDK (send=False): the queued $exception
        event carries type + frames, but not the message or any local."""
        import posthog as posthog_pkg

        captured: list[dict] = []
        real_scrub = posthog_client._scrub_event

        def spy(msg):
            out = real_scrub(msg)
            captured.append(out)
            return out

        monkeypatch.setattr(posthog_client, "_scrub_event", spy)
        monkeypatch.setattr(posthog_client, "disabled_reason", lambda **k: None)
        monkeypatch.setenv("POSTHOG_PROJECT_TOKEN", "phc_test")
        real_ctor = posthog_pkg.Posthog
        monkeypatch.setattr(
            posthog_pkg, "Posthog", lambda **kw: real_ctor(**kw, send=False),
        )
        try:
            posthog_client.initialize_posthog()

            def handler_with_decrypted_locals():
                note_body = SECRET  # noqa: F841 - the local that must not ship
                raise ValueError(f"bad input: {SECRET}")

            try:
                handler_with_decrypted_locals()
            except ValueError as exc:
                posthog_client.capture_exception(exc, user_id=USER_ID, request_id="req-5")
        finally:
            posthog_client.shutdown_posthog()

        # [0] is our enqueue-time scrub of the bare list; [-1] is the SDK's
        # before_send on the real event.
        event = captured[-1]
        assert event["event"] == "$exception"
        assert event["distinct_id"] == USER_ID
        assert event["properties"]["request_id"] == "req-5"
        assert SECRET not in json.dumps(event, default=str)
        exc_list = event["properties"]["$exception_list"]
        assert exc_list[0]["type"] == "ValueError"
        assert exc_list[0]["value"] == "[redacted]"
        frames = exc_list[0]["stacktrace"]["frames"]
        assert frames and all("vars" not in f for f in frames)

    def test_500s_are_unhandled_and_chains_are_linked(self):
        """#677 re-review: the 500 handler is the only caller, so the
        exception escaped every route — UNHANDLED — and a `raise X from Y`
        carries the SDK's chain ids so PostHog groups it as one issue."""
        try:
            try:
                raise KeyError("inner")
            except KeyError as inner:
                raise ValueError("outer") from inner
        except ValueError as exc:
            values = posthog_client._exception_list(posthog_client._exception_summary(exc))
        assert [v["type"] for v in values] == ["ValueError", "KeyError"]
        assert values[0]["mechanism"] == {"type": "generic", "handled": False, "exception_id": 0}
        assert values[1]["mechanism"] == {
            "type": "chained", "handled": False, "exception_id": 1, "parent_id": 0,
        }

    def test_scrub_strips_vars_even_if_present(self):
        msg = {"properties": {"$exception_list": [{
            "type": "KeyError", "value": SECRET,
            "stacktrace": {"frames": [{"function": "f", "vars": {"x": SECRET}}]},
        }]}}
        out = posthog_client._scrub_event(msg)
        assert SECRET not in json.dumps(out)

    def test_500_handler_captures_with_the_session_user(self, fake_client):
        from main import unhandled_exception_handler


        request = SimpleNamespace(
            state=SimpleNamespace(user_id=USER_ID, request_id="rid-1"),
            url=SimpleNamespace(path="/api/notes"),
        )
        exc = RuntimeError("boom")
        resp = asyncio.run(unhandled_exception_handler(request, exc))
        assert resp.status_code == 500
        _drain()
        fake_client.capture.assert_called_once()
        call = fake_client.capture.call_args
        assert call.args == ("$exception",)
        assert call.kwargs["distinct_id"] == USER_ID
        assert call.kwargs["properties"]["request_id"] == "rid-1"
        assert call.kwargs["properties"]["$exception_list"][0]["type"] == "RuntimeError"
        assert call.kwargs["properties"]["$exception_list"][0]["value"] == "[redacted]"

    def test_500_handler_is_inert_when_disabled(self):
        from main import unhandled_exception_handler

        request = SimpleNamespace(
            state=SimpleNamespace(request_id="rid-2"), url=SimpleNamespace(path="/x"),
        )
        resp = asyncio.run(unhandled_exception_handler(request, RuntimeError("x")))
        assert resp.status_code == 500

    def test_a_failing_capture_never_raises(self, fake_client):
        fake_client.capture.side_effect = RuntimeError("down")
        posthog_client.capture_exception(ValueError("x"), user_id=None, request_id=None)


# ── 5. Account deletion ─────────────────────────────────────────────────────


class TestDeletePerson:
    @pytest.fixture
    def on(self, monkeypatch):
        monkeypatch.setattr(posthog_client, "disabled_reason", lambda **k: None)
        monkeypatch.setenv("POSTHOG_PERSONAL_API_KEY", "phx_key")
        monkeypatch.setenv("POSTHOG_PROJECT_ID", "4242")
        monkeypatch.setenv("POSTHOG_HOST", "https://us.i.posthog.com")
        monkeypatch.delenv("POSTHOG_API_HOST", raising=False)

    def test_posts_bulk_delete_to_the_app_host(self, on):
        with patch("httpx.post", return_value=MagicMock(status_code=202)) as post:
            posthog_client.delete_person(USER_ID)
        post.assert_called_once()
        assert post.call_args.args[0] == (
            "https://us.posthog.com/api/projects/4242/persons/bulk_delete/"
        )
        assert post.call_args.kwargs["json"] == {
            "distinct_ids": [USER_ID], "delete_events": True,
        }
        assert post.call_args.kwargs["headers"] == {"Authorization": "Bearer phx_key"}
        assert post.call_args.kwargs["timeout"] > 0

    def test_runs_even_with_no_project_token(self, monkeypatch, on):
        monkeypatch.setattr(
            posthog_client, "disabled_reason",
            lambda *, for_erasure=False: None if for_erasure else posthog_client._NO_TOKEN,
        )
        with patch("httpx.post", return_value=MagicMock(status_code=202)) as post:
            posthog_client.delete_person(USER_ID)
        post.assert_called_once()

    @pytest.mark.parametrize("unset", ["POSTHOG_PERSONAL_API_KEY", "POSTHOG_PROJECT_ID"])
    def test_unconfigured_warns_and_skips(self, on, monkeypatch, caplog, unset):
        monkeypatch.setenv("POSTHOG_PROJECT_TOKEN", "phc_test")  # PostHog WAS configured
        monkeypatch.delenv(unset)
        with patch("httpx.post") as post, caplog.at_level(logging.WARNING, "sapling.posthog"):
            posthog_client.delete_person(USER_ID)
        post.assert_not_called()
        assert "skipped" in caplog.text

    def test_under_pytest_the_real_gate_skips_the_request(self, monkeypatch, caplog):
        monkeypatch.setenv("POSTHOG_PERSONAL_API_KEY", "phx_key")
        monkeypatch.setenv("POSTHOG_PROJECT_ID", "4242")
        with patch("httpx.post") as post, caplog.at_level(logging.WARNING, "sapling.posthog"):
            posthog_client.delete_person(USER_ID)
        post.assert_not_called()
        assert "pytest" in caplog.text

    @pytest.mark.parametrize(
        "outcome",
        [RuntimeError("dns"), MagicMock(status_code=500), MagicMock(status_code=400)],
    )
    def test_failures_never_raise(self, on, outcome, caplog):
        kwargs = {"side_effect": outcome} if isinstance(outcome, Exception) else {"return_value": outcome}
        with patch("httpx.post", **kwargs), caplog.at_level(logging.WARNING, "sapling.posthog"):
            posthog_client.delete_person(USER_ID)
        assert "PostHog person delete" in caplog.text

    def test_account_route_schedules_the_delete_after_the_soft_delete(self):
        from main import app

        order: list[str] = []

        def table_side_effect(name):
            m = MagicMock()
            m.update.side_effect = lambda *a, **k: order.append(f"update:{name}") or [{}]
            return m

        with patch("routes.profile.require_self"), \
             patch_profile_table(side_effect=table_side_effect), \
             patch("services.profile.deletion.delete_posthog_person",
                   side_effect=lambda uid: order.append(f"posthog:{uid}")):
            r = TestClient(app).request(
                "DELETE", f"/api/profile/{USER_ID}/account", json={"confirmation": "DELETE"},
            )
        assert r.status_code == 200 and r.json() == {"deleted": True}
        assert order == ["update:users", f"posthog:{USER_ID}"]

    def test_wrong_confirmation_never_touches_posthog(self):
        from main import app

        with patch("routes.profile.require_self"), \
             patch_profile_table(), \
             patch("services.profile.deletion.delete_posthog_person") as delete:
            r = TestClient(app).request(
                "DELETE", f"/api/profile/{USER_ID}/account", json={"confirmation": "nope"},
            )
        assert r.status_code == 400
        delete.assert_not_called()


# ── 6. Review fixes (PR #677) ───────────────────────────────────────────────
#
# One class per /code-review finding, so each regression is findable.


class TestConsentLookup:
    """analytics_consent: the one read behind every "may this user be named"
    decision — shape, placeholders, deletion, opt-out, failure, caching."""

    def _real(self, monkeypatch, rows=None, exc=None):
        monkeypatch.setattr(analytics_consent, "_lookup", _REAL_LOOKUP)
        t = MagicMock()
        if exc is not None:
            t.return_value.select.side_effect = exc
        else:
            t.return_value.select.return_value = rows
        monkeypatch.setattr("db.connection.table", t)
        return t

    @pytest.mark.parametrize("rows, expect", [
        ([{"id": USER_ID, "deleted_at": None, "user_settings": {"analytics_opt_out": False}}],
         Consent.ALLOWED),
        ([{"id": USER_ID, "deleted_at": None, "user_settings": [{"analytics_opt_out": False}]}],
         Consent.ALLOWED),
        # No settings row yet = the column default (not opted out).
        ([{"id": USER_ID, "deleted_at": None, "user_settings": None}], Consent.ALLOWED),
        ([{"id": USER_ID, "deleted_at": None, "user_settings": {"analytics_opt_out": True}}],
         Consent.DENIED),
        # Soft-deleted: a new event would re-create the deleted person.
        ([{"id": USER_ID, "deleted_at": "2026-09-26T00:00:00Z",
           "user_settings": {"analytics_opt_out": False}}], Consent.DENIED),
        # Unknown id.
        ([], Consent.DENIED),
        # A row that does not answer the question fails closed.
        ([{"id": USER_ID, "deleted_at": None, "user_settings": {}}], Consent.DENIED),
    ])
    def test_row_shapes(self, monkeypatch, rows, expect):
        t = self._real(monkeypatch, rows=rows)
        assert analytics_consent.consent_for(USER_ID) is expect
        t.assert_called_once_with("users")
        cols = t.return_value.select.call_args.args[0]
        assert "deleted_at" in cols and "user_settings(analytics_opt_out)" in cols

    def test_lookup_failure_fails_closed(self, monkeypatch, caplog):
        self._real(monkeypatch, exc=RuntimeError("postgrest down"))
        with caplog.at_level(logging.WARNING, "sapling.analytics_consent"):
            assert analytics_consent.consent_for(USER_ID) is Consent.DENIED
        assert "not sending" in caplog.text

    @pytest.mark.parametrize("uid", [
        None, "", "  ", "anonymous", "Anonymous", "backfill", "system", "unknown",
        "has space", "semi;colon", "x" * 200, 42,
    ])
    def test_placeholders_are_no_user_without_a_lookup(self, uid, consent_db):
        assert analytics_consent.consent_for(uid) is Consent.NO_USER
        assert consent_db.calls == []

    @pytest.mark.parametrize("uid", [
        # Real id shapes in this codebase: production google ids, the seeded
        # e2e/staging users, and a UUID. None of these may be dropped by shape.
        "user_109876543210987654321", "seed-user-demo", "rich-student-1",
        "9b2f6a3e-1c1d-4c55-9a8e-2f1f0e6b7a10",
    ])
    def test_real_id_shapes_are_looked_up(self, uid, consent_db):
        consent_db.answers[uid] = Consent.ALLOWED
        assert analytics_consent.consent_for(uid) is Consent.ALLOWED
        assert consent_db.calls == [uid]

    def test_cached_per_process_and_cleared_by_the_hook(self, consent_db):
        for _ in range(5):
            assert analytics_consent.consent_for(USER_ID) is Consent.ALLOWED
        assert consent_db.calls == [USER_ID]  # one round trip, not five
        consent_db.answers[USER_ID] = Consent.DENIED
        assert analytics_consent.consent_for(USER_ID) is Consent.ALLOWED  # still cached
        analytics_consent.clear_analytics_consent_cache(USER_ID)
        assert analytics_consent.consent_for(USER_ID) is Consent.DENIED
        assert consent_db.calls == [USER_ID, USER_ID]

    def test_entries_expire(self, consent_db, monkeypatch):
        now = [1000.0]
        monkeypatch.setattr(analytics_consent.time, "monotonic", lambda: now[0])
        analytics_consent.consent_for(USER_ID)
        now[0] += analytics_consent._TTL_S + 1
        analytics_consent.consent_for(USER_ID)
        assert consent_db.calls == [USER_ID, USER_ID]


class TestOptOut:
    """Finding 1: the mirror, exceptions and AI spans honour the stored
    opt-out and the DNT / GPC request headers."""

    def test_opted_out_user_is_not_mirrored_but_our_row_is_kept(
        self, fake_client, consent_db, sink,
    ):
        consent_db.answers[USER_ID] = Consent.DENIED
        events_service.log_event("note.created", category="usage", user_id=USER_ID)
        _drain()
        fake_client.capture.assert_not_called()
        events_service.flush_now()
        assert [r["event_type"] for r in sink] == ["note.created"]

    def test_unreadable_consent_sends_nothing(self, fake_client, consent_db, sink):
        consent_db.answers[USER_ID] = RuntimeError("db down")
        events_service.log_event("note.created", category="usage", user_id=USER_ID)
        _drain()
        fake_client.capture.assert_not_called()

    def test_per_event_reads_are_cached(self, fake_client, consent_db, sink):
        for _ in range(20):
            events_service.log_event("note.created", category="usage", user_id=USER_ID)
        _drain()
        assert fake_client.capture.call_count == 20
        assert consent_db.calls == [USER_ID]

    def test_session_user_opt_out_covers_events_without_a_user(
        self, fake_client, consent_db, sink,
    ):
        from services.request_context import _REQUEST_CTX, RequestView

        consent_db.answers[USER_ID] = Consent.DENIED
        token = _REQUEST_CTX.set(RequestView({"state": {"user_id": USER_ID}}))
        try:
            events_service.log_event("rag.index_failed", category="error", payload={})
        finally:
            _REQUEST_CTX.reset(token)
        _drain()
        fake_client.capture.assert_not_called()

    def test_opted_out_exception_is_not_captured(self, fake_client, consent_db):
        consent_db.answers[USER_ID] = Consent.DENIED
        posthog_client.capture_exception(ValueError("x"), user_id=USER_ID, request_id="r")
        _drain()
        fake_client.capture.assert_not_called()

    @pytest.mark.parametrize("headers, signal", [
        ({"Sec-GPC": "1"}, True),
        ({"DNT": "1"}, True),
        ({"DNT": "0"}, False),
        ({"Sec-GPC": "0"}, False),
        ({}, False),
    ])
    def test_privacy_headers_through_the_middleware(
        self, headers, signal, fake_client, sink,
    ):
        """End to end through RequestIDMiddleware: an event logged inside the
        handler, and the middleware's own error.5xx, are both skipped for a
        DNT/GPC request."""
        from fastapi import FastAPI

        from services.request_context import RequestIDMiddleware

        app = FastAPI()
        app.add_middleware(RequestIDMiddleware)

        @app.get("/api/thing/{thing_id}")
        async def thing(thing_id: str, request: Request):
            request.state.user_id = USER_ID  # what auth_guard does
            events_service.log_event("note.created", category="usage", user_id=USER_ID)
            raise RuntimeError("boom")

        r = TestClient(app, raise_server_exceptions=False).get("/api/thing/abc", headers=headers)
        assert r.status_code == 500
        _drain()
        sent = [c.args[0] for c in fake_client.capture.call_args_list]
        assert sent == ([] if signal else ["note.created", "error.5xx"])
        events_service.flush_now()
        # Our own table is unaffected by the browser signal.
        assert {"note.created", "error.5xx"} <= {r["event_type"] for r in sink}

    @pytest.mark.parametrize("headers, captured", [
        ({"Sec-GPC": "1"}, False), ({"DNT": "1"}, False), ({}, True),
    ])
    def test_500_handler_honours_privacy_headers(self, headers, captured, fake_client, sink):
        """The exception handler runs in ServerErrorMiddleware, OUTSIDE
        RequestIDMiddleware (whose contextvar is reset by then) — it must
        read the signal off the request itself."""
        from fastapi import FastAPI

        from main import unhandled_exception_handler
        from services.request_context import RequestIDMiddleware

        app = FastAPI()
        app.add_middleware(RequestIDMiddleware)
        app.add_exception_handler(Exception, unhandled_exception_handler)

        @app.get("/boom")
        async def boom(request: Request):
            request.state.user_id = USER_ID  # what auth_guard does
            raise RuntimeError("boom")

        r = TestClient(app, raise_server_exceptions=False).get("/boom", headers=headers)
        assert r.status_code == 500
        _drain()
        assert fake_client.capture.called is captured

class TestSettingsContract:
    """The shared contract with the frontend (PR #675): PATCH accepts
    analytics_opt_out, GET returns it, and the PATCH invalidates the cache."""

    def _tables(self, row):
        captured: dict = {}

        def table_side_effect(name):
            m = MagicMock()
            if name == "user_settings":
                m.select.return_value = [row]
                m.update.side_effect = (
                    lambda data, filters: captured.update({"data": data}) or [{}]
                )
            else:
                m.select.return_value = []
            return m

        return table_side_effect, captured

    def test_patch_accepts_and_invalidates(self, consent_db):
        from main import app

        analytics_consent.consent_for(USER_ID)  # warm the cache: ALLOWED
        consent_db.answers[USER_ID] = Consent.DENIED  # the DB after the write
        table_side_effect, captured = self._tables({"user_id": USER_ID})
        with patch("routes.profile.require_self"), \
             patch_profile_table(side_effect=table_side_effect):
            r = TestClient(app).patch(
                f"/api/profile/{USER_ID}/settings", json={"analytics_opt_out": True},
            )
        assert r.status_code == 200
        assert captured["data"]["analytics_opt_out"] is True
        # The very next read in this process sees the opt-out.
        assert analytics_consent.consent_for(USER_ID) is Consent.DENIED

    def test_other_fields_do_not_invalidate(self, consent_db):
        from main import app

        table_side_effect, _ = self._tables({"user_id": USER_ID})
        with patch("routes.profile.require_self"), \
             patch_profile_table(side_effect=table_side_effect), \
             patch("routes.profile.clear_analytics_consent_cache") as clear:
            TestClient(app).patch(f"/api/profile/{USER_ID}/settings", json={"theme": "dark"})
        clear.assert_not_called()

    def test_get_selects_and_returns_the_column(self):
        from main import app
        from routes.profile import _SETTINGS_COLS

        assert "analytics_opt_out" in _SETTINGS_COLS.split(",")
        table_side_effect, _ = self._tables({"user_id": USER_ID, "analytics_opt_out": True})
        with patch("routes.profile.require_self"), \
             patch_profile_table(side_effect=table_side_effect):
            r = TestClient(app).get(f"/api/profile/{USER_ID}/settings")
        assert r.status_code == 200 and r.json()["analytics_opt_out"] is True

    def test_non_boolean_is_rejected(self):
        from main import app

        table_side_effect, captured = self._tables({"user_id": USER_ID})
        with patch("routes.profile.require_self"), \
             patch_profile_table(side_effect=table_side_effect):
            r = TestClient(app).patch(
                f"/api/profile/{USER_ID}/settings", json={"analytics_opt_out": "maybe"},
            )
        assert r.status_code == 422 and "data" not in captured

    def test_migration_adds_the_column(self):
        from pathlib import Path

        migrations = Path(__file__).resolve().parents[1] / "db" / "migrations"
        def sql_only(path):  # comments may name the column (or an old file)
            return "\n".join(
                line for line in path.read_text(encoding="utf-8").splitlines()
                if not line.lstrip().startswith("--")
            )

        hits = [p for p in migrations.glob("2*.sql") if "analytics_opt_out" in sql_only(p)]
        assert len(hits) == 1
        sql = " ".join(
            line for line in hits[0].read_text(encoding="utf-8").splitlines()
            if not line.lstrip().startswith("--")
        )
        sql = " ".join(sql.split()).lower()
        assert (
            "alter table user_settings add column if not exists analytics_opt_out "
            "boolean not null default false"
        ) in sql


class TestCategoryKey:
    """Finding 2: the #117 category no longer clobbers a payload's own."""

    def test_payload_category_survives(self, fake_client, sink):
        events_service.log_event(
            "document.processed", category="usage", user_id=USER_ID,
            payload={"category": "syllabus", "doc_id": "d1"},
        )
        _drain()
        props = fake_client.capture.call_args.kwargs["properties"]
        assert props["category"] == "syllabus"
        assert props["event_category"] == "usage"


class TestDeletedUsers:
    """Finding 3: no event re-creates a deleted person; queues drain first."""

    def test_deleted_user_is_skipped(self, fake_client, consent_db, sink):
        consent_db.answers[USER_ID] = Consent.DENIED  # deleted_at is set
        events_service.log_event("note.created", category="usage", user_id=USER_ID)
        _drain()
        fake_client.capture.assert_not_called()

    def test_account_delete_invalidates_the_cached_yes(self, consent_db):
        from main import app

        analytics_consent.consent_for(USER_ID)  # cached ALLOWED
        consent_db.answers[USER_ID] = Consent.DENIED  # the row after the soft delete
        with patch("routes.profile.require_self"), \
             patch_profile_table(), \
             patch("services.profile.deletion.delete_posthog_person"):
            r = TestClient(app).request(
                "DELETE", f"/api/profile/{USER_ID}/account", json={"confirmation": "DELETE"},
            )
        assert r.status_code == 200
        assert analytics_consent.consent_for(USER_ID) is Consent.DENIED

    def test_person_delete_flushes_both_queues_before_the_request(
        self, monkeypatch, fake_client,
    ):
        monkeypatch.setattr(posthog_client, "disabled_reason", lambda **k: None)
        monkeypatch.setenv("POSTHOG_PERSONAL_API_KEY", "phx_key")
        monkeypatch.setenv("POSTHOG_PROJECT_ID", "4242")
        monkeypatch.setenv("POSTHOG_HOST", "https://us.i.posthog.com")
        monkeypatch.delenv("POSTHOG_API_HOST", raising=False)
        order: list[str] = []
        gate = __import__("threading").Event()

        def slow_lookup(uid):  # keeps the event in OUR queue when delete starts
            gate.wait(2)
            return Consent.ALLOWED

        monkeypatch.setattr(analytics_consent, "_lookup", slow_lookup)
        fake_client.capture.side_effect = lambda *a, **k: order.append("our-queue")
        fake_client.flush.side_effect = lambda **k: order.append("sdk-flush")
        events_service.log_event("note.created", category="usage", user_id=USER_ID)
        __import__("threading").Timer(0.2, gate.set).start()
        with patch("httpx.post", side_effect=lambda *a, **k: order.append("bulk_delete")
                   or MagicMock(status_code=202)):
            posthog_client.delete_person(USER_ID)
        assert order == ["our-queue", "sdk-flush", "bulk_delete"]
        assert fake_client.flush.call_args.kwargs["timeout_seconds"] > 0


class TestSentinelIds:
    """Finding 4: only a real users.id becomes a distinct_id."""

    @pytest.mark.parametrize("uid", ["anonymous", "backfill", None, "has space"])
    def test_placeholder_or_none_sends_nothing(self, uid, fake_client, consent_db, sink):
        events_service.log_event("note.created", category="usage", user_id=uid)
        _drain()
        fake_client.capture.assert_not_called()
        assert consent_db.calls == []

    def test_unknown_id_is_skipped(self, fake_client, consent_db, sink):
        events_service.log_event("note.created", category="usage", user_id="quizfix-user-0001")
        _drain()
        fake_client.capture.assert_not_called()

    def test_real_non_uuid_id_is_attributed(self, fake_client, sink):
        events_service.log_event("note.created", category="usage", user_id=USER_ID)
        _drain()
        assert fake_client.capture.call_args.kwargs["distinct_id"] == USER_ID

class TestErrorEvents:
    """Finding 5: error.4xx stays home; error.5xx carries the route template."""

    def test_4xx_is_not_mirrored(self, fake_client, sink):
        events_service.log_event(
            "error.4xx", category="error", user_id=USER_ID,
            payload={"path": f"/api/profile/{USER_ID}", "status_code": 404},
        )
        _drain()
        fake_client.capture.assert_not_called()
        events_service.flush_now()
        assert [r["event_type"] for r in sink] == ["error.4xx"]

    def test_flag_changed_is_not_mirrored(self, fake_client, sink):
        """#620: flag.changed's `field` names a rule target — `user:<another
        student's id>` — under a key no id filter can know."""
        other = "b" * 32
        events_service.log_event(
            "flag.changed", category="audit", user_id=USER_ID,
            payload={"key": "product_analytics", "field": f"user:{other}",
                     "before": None, "after": "on"},
        )
        _drain()
        fake_client.capture.assert_not_called()
        events_service.flush_now()
        assert [r["event_type"] for r in sink] == ["flag.changed"]  # our row is kept

    def test_5xx_path_is_the_matched_template(self, fake_client, sink):
        """Through the middleware: the mirrored path/route are the matched
        route template, never the raw path (which embeds an id)."""
        from fastapi import FastAPI

        from services.request_context import RequestIDMiddleware

        app = FastAPI()
        app.add_middleware(RequestIDMiddleware)

        @app.get("/api/profile/{user_id}/thing")
        def thing(user_id: str, request: Request):
            request.state.user_id = USER_ID  # what auth_guard does
            raise RuntimeError("boom")

        r = TestClient(app, raise_server_exceptions=False).get(f"/api/profile/{USER_ID}/thing")
        assert r.status_code == 500
        _drain()
        props = fake_client.capture.call_args.kwargs["properties"]
        _drain()
        assert fake_client.capture.call_args.args[0] == "error.5xx"
        assert props["path"] == props["route"] == "/api/profile/{user_id}/thing"
        assert USER_ID not in json.dumps(props)
        events_service.flush_now()
        assert sink[0]["payload"]["path"] == f"/api/profile/{USER_ID}/thing"  # our row keeps it

    def test_path_outside_a_request_is_unmatched(self, fake_client, sink):
        events_service.log_event(
            "error.5xx", category="error", user_id=USER_ID,
            payload={"path": f"/api/profile/{USER_ID}", "route": "/api/profile/{user_id}"},
        )
        _drain()
        props = fake_client.capture.call_args.kwargs["properties"]
        assert props["path"] == props["route"] == "<unmatched>"


class TestApiHost:
    """Finding 7: the personal key only ever goes to a PostHog app host."""

    @pytest.mark.parametrize("ingest, expect", [
        ("https://us.i.posthog.com", "https://us.posthog.com"),
        ("https://eu.i.posthog.com/", "https://eu.posthog.com"),
        ("https://US.I.POSTHOG.COM", "https://us.posthog.com"),
        # The app hosts accept ingestion too; they map to themselves.
        ("https://us.posthog.com", "https://us.posthog.com"),
        ("https://eu.posthog.com/", "https://eu.posthog.com"),
        ("https://ph.example.com", None),
        ("https://evil.i.posthog.com.attacker.net", None),
        ("http://us.i.posthog.com", None),
    ])
    def test_derivation(self, ingest, expect, monkeypatch):
        import config

        monkeypatch.setenv("POSTHOG_HOST", ingest)
        monkeypatch.delenv("POSTHOG_API_HOST", raising=False)
        assert config.posthog_api_host() == expect

    def test_explicit_host_wins(self, monkeypatch):
        import config

        monkeypatch.setenv("POSTHOG_HOST", "https://ph.example.com")
        monkeypatch.setenv("POSTHOG_API_HOST", "https://ph-app.example.com/")
        assert config.posthog_api_host() == "https://ph-app.example.com"

    def test_unknown_host_skips_the_delete_with_a_warning(self, monkeypatch, caplog):
        monkeypatch.setattr(posthog_client, "disabled_reason", lambda **k: None)
        monkeypatch.setenv("POSTHOG_PERSONAL_API_KEY", "phx_key")
        monkeypatch.setenv("POSTHOG_PROJECT_ID", "4242")
        monkeypatch.setenv("POSTHOG_HOST", "https://ph.example.com")
        monkeypatch.delenv("POSTHOG_API_HOST", raising=False)
        with patch("httpx.post") as post, caplog.at_level(logging.WARNING, "sapling.posthog"):
            posthog_client.delete_person(USER_ID)
        post.assert_not_called()
        assert "POSTHOG_API_HOST" in caplog.text and "skipped" in caplog.text


class TestRequestIdOnce:
    """Finding 10: log_event resolves the ambient request id once."""

    def test_single_resolution_shared_by_row_and_mirror(self, fake_client, sink, monkeypatch):
        calls: list[int] = []

        def rid():
            calls.append(1)
            return f"rid-{len(calls)}"

        monkeypatch.setattr(events_service, "current_request_id", rid)
        events_service.log_event("note.created", category="usage", user_id=USER_ID)
        assert len(calls) == 1
        events_service.flush_now()
        assert sink[0]["request_id"] == "rid-1"
        _drain()
        assert fake_client.capture.call_args.kwargs["properties"]["request_id"] == "rid-1"


# ── 7. Second-round review fixes (PR #677) ──────────────────────────────────


OTHER_USER = "user_555555555555555555555"


class TestPathTemplating:
    """R1: no raw path — and so no other user's id — reaches PostHog from ANY
    event, not just error.5xx."""

    def test_403_on_another_users_path_mirrors_no_foreign_id(
        self, monkeypatch, fake_client, sink, live_accounts,
    ):
        from main import app
        from services import auth_guard
        from services.session_tokens import SESSION_COOKIE_NAME, mint_session

        # The REAL guard (conftest stubs it for route tests) — this test is
        # about the real 403 path and what it emits.
        monkeypatch.setattr(auth_guard, "_decode_session", auth_guard._real_decode_session)
        monkeypatch.setattr(auth_guard, "get_session_user_id", auth_guard._real_get_session_user_id)
        monkeypatch.setattr("routes.profile.require_self", auth_guard._real_require_self)
        monkeypatch.setattr(auth_guard, "SESSION_SECRET", "test-secret")
        token = mint_session(USER_ID, ttl=300, secret="test-secret")
        client = TestClient(app)
        client.cookies.set(SESSION_COOKIE_NAME, token)
        r = client.get(f"/api/profile/{OTHER_USER}/settings")
        assert r.status_code == 403
        _drain()
        sent = [(c.args[0], c.kwargs) for c in fake_client.capture.call_args_list]
        denied = [kw for name, kw in sent if name == "auth.permission_denied"]
        assert len(denied) == 1
        assert denied[0]["distinct_id"] == USER_ID
        assert denied[0]["properties"]["route"] == "/api/profile/{user_id}/settings"
        assert OTHER_USER not in json.dumps([kw for _, kw in sent], default=str)
        # Our own audit row keeps the raw path (first-party).
        events_service.flush_now()
        rows = [x for x in sink if x["event_type"] == "auth.permission_denied"]
        assert rows[0]["payload"]["route"] == f"/api/profile/{OTHER_USER}/settings"

    @pytest.mark.parametrize("prefix,route_path,request_path,expected", [
        ("/api/profile", "/{user_id}/settings", f"/api/profile/{OTHER_USER}/settings",
         "/api/profile/{user_id}/settings"),
        ("/api/flags", "", "/api/flags", "/api/flags"),
        ("/api", "/terms/{term_id}/offerings", "/api/terms/t9/offerings",
         "/api/terms/{term_id}/offerings"),
        ("/api/x", "/{rest:path}", f"/api/x/{OTHER_USER}/y", "/api/x/{rest}"),
    ])
    def test_route_template_is_the_full_mounted_template(
        self, prefix, route_path, request_path, expected,
    ):
        """The template must carry the router's mount prefix whichever way
        the installed FastAPI exposes an included route (copied with the
        prefix baked in before 0.138; the original, prefix-less route under
        `_IncludedRouter` from 0.138) — asserted on what a real request
        resolves to, not on how the framework stores it."""
        from fastapi import APIRouter

        from services.request_context import route_template_of

        seen: list = []
        router = APIRouter()

        @router.get(route_path)
        def endpoint(request: Request):
            seen.append(route_template_of(request.scope))
            return {}

        app = FastAPI()
        app.include_router(router, prefix=prefix)
        assert TestClient(app).get(request_path).status_code == 200
        assert seen == [expected]
        assert OTHER_USER not in seen[0]

    def test_route_template_without_a_matched_route(self):
        from services.request_context import route_template_of

        assert route_template_of({"path": "/api/nope"}) is None
        assert route_template_of(None) is None

    def test_user_id_keys_never_ride_in_properties(self, fake_client, sink):
        events_service.log_event(
            "note.created", category="usage", user_id=USER_ID,
            payload={"note_id": "n1", "user_id": OTHER_USER, "target_user_id": OTHER_USER},
        )
        _drain()
        props = fake_client.capture.call_args.kwargs["properties"]
        assert OTHER_USER not in json.dumps(props)
        assert props["note_id"] == "n1"


class TestInvalidationRace:
    """R3: a clear that lands while a read is in flight wins."""

    def test_clear_during_lookup_is_not_overwritten(self, monkeypatch):
        calls: list[str] = []

        def lookup(uid):
            calls.append(uid)
            if len(calls) == 1:
                # The settings PATCH / account delete lands mid-read.
                analytics_consent.clear_analytics_consent_cache(uid)
                return Consent.ALLOWED  # the stale answer this read saw
            return Consent.DENIED  # what the DB says now

        monkeypatch.setattr(analytics_consent, "_lookup", lookup)
        # The stale ALLOWED is neither stored nor returned: re-read -> DENIED.
        assert analytics_consent.consent_for(USER_ID) is Consent.DENIED
        assert analytics_consent.consent_for(USER_ID) is Consent.DENIED  # now cached
        assert calls == [USER_ID, USER_ID]

    def test_a_read_that_keeps_racing_fails_closed(self, monkeypatch):
        def lookup(uid):
            analytics_consent.clear_analytics_consent_cache(uid)  # every time
            return Consent.ALLOWED

        monkeypatch.setattr(analytics_consent, "_lookup", lookup)
        assert analytics_consent.consent_for(USER_ID) is Consent.DENIED

    def test_clear_all_during_lookup_is_not_overwritten(self, monkeypatch):
        calls: list[str] = []

        def lookup(uid):
            calls.append(uid)
            if len(calls) == 1:
                analytics_consent.clear_analytics_consent_cache()
            return Consent.ALLOWED

        monkeypatch.setattr(analytics_consent, "_lookup", lookup)
        assert analytics_consent.consent_for(USER_ID) is Consent.ALLOWED  # re-read
        assert analytics_consent.consent_for(USER_ID) is Consent.ALLOWED  # cached
        assert len(calls) == 2


class TestNoRecreateAfterDelete:
    """R4: consent is re-checked at span END; a second bulk_delete follows."""

    def _on(self, monkeypatch):
        monkeypatch.setattr(posthog_client, "disabled_reason", lambda **k: None)
        monkeypatch.setenv("POSTHOG_PERSONAL_API_KEY", "phx_key")
        monkeypatch.setenv("POSTHOG_PROJECT_ID", "4242")
        monkeypatch.setenv("POSTHOG_HOST", "https://us.i.posthog.com")
        monkeypatch.delenv("POSTHOG_API_HOST", raising=False)

    def test_second_delete_is_scheduled_after_the_ttl(self, monkeypatch):
        self._on(monkeypatch)
        monkeypatch.setattr(posthog_client, "_schedule_second_pass", _REAL_SCHEDULE)
        timers: list = []

        class FakeTimer:
            def __init__(self, delay, fn, args=(), kwargs=None):
                self.delay, self.fn, self.args, self.kwargs = delay, fn, args, kwargs or {}
                self.daemon = False
                timers.append(self)

            def start(self):
                pass

        monkeypatch.setattr(posthog_client.threading, "Timer", FakeTimer)
        with patch("httpx.post", return_value=MagicMock(status_code=202)) as post:
            posthog_client.delete_person(USER_ID)
            assert post.call_count == 1
            assert len(timers) == 1 and timers[0].daemon is True
            assert timers[0].delay >= analytics_consent._TTL_S + 1
            # When it fires: a full second pass (flush + bulk_delete).
            timers[0].fn(*timers[0].args, **timers[0].kwargs)
            assert post.call_count == 2
            assert post.call_args.kwargs["json"] == {
                "distinct_ids": [USER_ID], "delete_events": True,
            }

    def test_no_second_delete_when_the_first_was_skipped(self, monkeypatch):
        self._on(monkeypatch)
        monkeypatch.delenv("POSTHOG_PERSONAL_API_KEY")
        scheduled = MagicMock()
        monkeypatch.setattr(posthog_client, "_schedule_second_pass", scheduled)
        with patch("httpx.post") as post:
            posthog_client.delete_person(USER_ID)
        post.assert_not_called()
        scheduled.assert_not_called()


class TestLaneSilence:
    """R6: the local E2E / explore stacks turn PostHog off explicitly, not
    only by inference from function mode: they blank the project token, so
    no client is ever built there."""

    @pytest.mark.parametrize("script", ["scripts/e2e-up.sh", "scripts/explore.sh"])
    def test_scripts_blank_the_project_token(self, script):
        from pathlib import Path

        text = (Path(__file__).resolve().parents[2] / script).read_text(encoding="utf-8")
        assert re.search(r"^\s*export POSTHOG_PROJECT_TOKEN=(\s|$)", text, re.M), script
        assert "POSTHOG_DISABLED" not in text


class TestGateUsesTheSeam:
    """R7: the gate reads the mode from agents._providers.model_mode()."""

    def test_disabled_reason_passes_the_seams_mode(self, monkeypatch):
        from agents import _providers

        monkeypatch.setattr(_providers, "model_mode", lambda: "sentinel-mode")
        seen = {}

        def spy(env, *, under_pytest, model_mode, for_erasure=False):
            seen["mode"] = model_mode
            return None

        monkeypatch.setattr(posthog_client, "_disabled_reason_for", spy)
        posthog_client.disabled_reason()
        assert seen["mode"] == "sentinel-mode"

    def test_no_second_mode_parser(self):
        import inspect

        assert "SAPLING_MODEL_MODE\") or" not in inspect.getsource(posthog_client)


# ── 8. Round 3: one queue, one worker; AI analytics from the usage chokepoint ─


def _authed_app(consent_db):
    """A small app behind the real RequestIDMiddleware whose handlers sign
    the user in the way the real guard does (``request.state.user_id``)."""

    from services.request_context import RequestIDMiddleware

    app = FastAPI()
    app.add_middleware(RequestIDMiddleware)

    def signed_in(request: Request) -> str:  # a SYNC Depends -> threadpool
        request.state.user_id = USER_ID  # what auth_guard.get_session_user_id does
        return USER_ID

    def background_work():
        # No user_id of its own (like the sweeper-style events).
        events_service.log_event("rag.index_failed", category="error", payload={"doc_id": "d"})

    @app.post("/bg")
    async def with_background(bt: BackgroundTasks, user: str = Depends(signed_in)):
        bt.add_task(background_work)
        return {"ok": True}

    @app.post("/dep")
    def with_sync_dep(user: str = Depends(signed_in)):
        events_service.log_event("note.created", category="usage", user_id=None)
        return {"ok": True}

    return app


class TestRequestScopedActor:
    """An event that names no user belongs to the request's signed-in user —
    read from scope["state"], which BackgroundTasks and sync Depends share."""

    @pytest.mark.parametrize("path", ["/bg", "/dep"])
    def test_opted_out_students_userless_event_is_dropped(
        self, path, fake_client, consent_db, sink,
    ):
        consent_db.answers[USER_ID] = Consent.DENIED
        r = TestClient(_authed_app(consent_db)).post(path)
        assert r.status_code == 200
        _drain()
        fake_client.capture.assert_not_called()
        events_service.flush_now()
        assert sink  # our own table still has the row

    @pytest.mark.parametrize("path", ["/bg", "/dep"])
    def test_allowed_students_userless_event_is_attributed(
        self, path, fake_client, consent_db, sink,
    ):
        r = TestClient(_authed_app(consent_db)).post(path)
        assert r.status_code == 200
        _drain()
        fake_client.capture.assert_called_once()
        assert fake_client.capture.call_args.kwargs["distinct_id"] == USER_ID


class TestColdCacheDelivers:
    """A cold consent cache DELAYS an event on the worker; it never drops it."""

    def test_first_event_is_delivered(self, fake_client, consent_db, monkeypatch, sink):
        import threading

        release = threading.Event()
        real = analytics_consent._lookup

        def slow(uid):
            release.wait(2)
            return real(uid)

        monkeypatch.setattr(analytics_consent, "_lookup", slow)

        async def route():
            events_service.log_event("note.created", category="usage", user_id=USER_ID)

        asyncio.run(route())  # returns at once: nothing on the request path waits
        fake_client.capture.assert_not_called()
        release.set()
        _drain()
        fake_client.capture.assert_called_once()
        assert fake_client.capture.call_args.kwargs["distinct_id"] == USER_ID


class TestNoReadOnTheLoop:
    """No thread running an event loop ever performs the consent read."""

    def test_reads_happen_only_on_the_worker(self, fake_client, monkeypatch, sink):
        import threading

        seen: list[tuple[str, bool]] = []

        def lookup(uid):
            try:
                asyncio.get_running_loop()
                on_loop = True
            except RuntimeError:
                on_loop = False
            seen.append((threading.current_thread().name, on_loop))
            return Consent.ALLOWED

        monkeypatch.setattr(analytics_consent, "_lookup", lookup)

        async def async_paths():
            events_service.log_event("note.created", category="usage", user_id=USER_ID)
            posthog_client.capture_exception(ValueError("x"), user_id=USER_ID, request_id="r")
            events_service.log_llm_usage(
                feature="tutor", task="chat", model="gemini-2.5-flash",
                usage={"input_tokens": 3, "output_tokens": 2}, user_id=USER_ID,
            )

        asyncio.run(async_paths())
        _drain()
        assert seen and all(name == "posthog-send" and not loop for name, loop in seen)
        assert [c.args[0] for c in fake_client.capture.call_args_list] == [
            "note.created", "$exception", "$ai_generation",
        ]


class TestAiGeneration:
    """$ai_generation comes from the usage chokepoint and carries no content."""

    _ALLOWED_KEYS = {
        "$ai_model", "$ai_provider", "$ai_input_tokens", "$ai_output_tokens",
        "$ai_total_cost_usd", "$ai_latency", "$ai_trace_id", "$ai_span_name",
        "feature", "task", "environment",
    }

    def _run(self):
        from pydantic_ai import Agent
        from pydantic_ai.messages import ModelResponse, TextPart
        from pydantic_ai.models.function import FunctionModel

        agent = Agent(
            FunctionModel(lambda messages, info: ModelResponse(parts=[TextPart(f"out {SECRET}")])),
            system_prompt=f"You tutor {SECRET}.",
        )
        return asyncio.run(agent.run(f"hello {SECRET}"))

    def test_record_agent_usage_sends_a_content_free_generation(
        self, fake_client, monkeypatch, sink,
    ):
        from agents.usage import record_agent_usage

        monkeypatch.setattr(events_service, "current_request_id", lambda: "req-ai-1")
        result = self._run()
        assert SECRET in result.output
        record_agent_usage(result, feature="tutor", task="chat", user_id=USER_ID)
        _drain()
        fake_client.capture.assert_called_once()
        call = fake_client.capture.call_args
        assert call.args == ("$ai_generation",)
        assert call.kwargs["distinct_id"] == USER_ID
        props = call.kwargs["properties"]
        assert set(props) <= self._ALLOWED_KEYS
        assert props["$ai_trace_id"] == "req-ai-1"
        assert props["$ai_input_tokens"] > 0 and props["$ai_output_tokens"] > 0
        assert props["feature"] == "tutor" and props["task"] == "chat"
        assert "$ai_input" not in props and "$ai_output_choices" not in props
        assert SECRET not in json.dumps(call.kwargs, default=str)

    def test_priced_model_carries_cost_and_provider(self, fake_client, sink):
        events_service.log_llm_usage(
            feature="quiz", task="quiz", model="gemini-2.5-flash",
            usage={"input_tokens": 1000, "output_tokens": 500}, user_id=USER_ID,
        )
        _drain()
        props = fake_client.capture.call_args.kwargs["properties"]
        assert props["$ai_provider"] == "gemini"
        assert props["$ai_model"] == "gemini-2.5-flash"
        assert props["$ai_total_cost_usd"] > 0

    def test_opted_out_student_sends_no_generation(self, fake_client, consent_db, sink):
        from agents.usage import record_agent_usage

        consent_db.answers[USER_ID] = Consent.DENIED
        record_agent_usage(self._run(), feature="tutor", task="chat", user_id=USER_ID)
        _drain()
        fake_client.capture.assert_not_called()
        events_service.flush_now()
        assert [r for r in sink if r.get("feature") == "tutor"]  # our llm_usage row

    def test_kill_switch_stops_it(self, fake_client, monkeypatch, sink):
        monkeypatch.setenv("EVENTS_LOGGING_ENABLED", "false")
        events_service.log_llm_usage(
            feature="quiz", task="quiz", model="m", usage={}, user_id=USER_ID,
        )
        _drain()
        fake_client.capture.assert_not_called()

    def test_no_otel_export_and_no_agent_monkeypatch(self):
        """The OTel span export, its allowlist processor and the Agent.iter
        wrapper are gone: importing the app leaves pydantic-ai untouched."""
        import importlib.util

        from pydantic_ai import Agent

        import main  # noqa: F401

        assert importlib.util.find_spec("services.ai_observability") is None
        assert not getattr(Agent.iter, "__sapling_ai_attribution__", False)


class TestPrivacySignalDrops:
    """DNT/GPC captured at enqueue: nothing is queued at all."""

    @pytest.mark.parametrize("header", [{"Sec-GPC": "1"}, {"DNT": "1"}])
    def test_events_and_generations_are_dropped(self, header, fake_client, sink):
        from fastapi import FastAPI

        from services.request_context import RequestIDMiddleware

        app = FastAPI()
        app.add_middleware(RequestIDMiddleware)

        @app.post("/work")
        def work():
            events_service.log_event("note.created", category="usage", user_id=USER_ID)
            events_service.log_llm_usage(
                feature="tutor", task="chat", model="gemini-2.5-flash",
                usage={"input_tokens": 1, "output_tokens": 1}, user_id=USER_ID,
            )
            return {}

        TestClient(app).post("/work", headers=header)
        _drain()
        fake_client.capture.assert_not_called()
        assert posthog_client._queue.unfinished_tasks == 0


class TestFlushIsBoundedToTheCall:
    """#677 re-review: flush waits for items enqueued BEFORE the call, not for
    an empty queue (which a busy replica never has)."""

    def test_later_items_do_not_hold_the_flush(self, fake_client, monkeypatch):
        import queue as queue_mod
        import threading

        q: queue_mod.Queue = queue_mod.Queue()
        monkeypatch.setattr(posthog_client, "_queue", q)
        monkeypatch.setattr(posthog_client, "_ensure_worker", lambda: None)  # we drain
        monkeypatch.setattr(posthog_client, "_accepted_total", 0)
        monkeypatch.setattr(posthog_client, "_finished_total", 0)

        def emit(name):
            posthog_client.mirror_event(
                name, category="usage", user_id=USER_ID, request_id=None, payload={},
            )

        emit("before")
        result: list[bool] = []
        flusher = threading.Thread(
            target=lambda: result.append(posthog_client.flush_queue(timeout_seconds=3)),
        )
        flusher.start()
        emit("after")  # arrives while the flush waits; must not be waited on
        assert q.get_nowait().name == "before"
        posthog_client._mark_finished()
        flusher.join(timeout=2)
        assert result == [True]
        assert q.qsize() == 1  # "after" is still queued, and the flush returned
        q.get_nowait()
        posthog_client._mark_finished()


class TestBoundedQueue:
    """The queue is bounded and drops the OLDEST item when full."""

    def test_drop_oldest_with_a_warning(self, fake_client, monkeypatch, caplog):
        import queue as queue_mod

        small: queue_mod.Queue = queue_mod.Queue(maxsize=3)
        monkeypatch.setattr(posthog_client, "_queue", small)
        monkeypatch.setattr(posthog_client, "_ensure_worker", lambda: None)  # nobody drains
        monkeypatch.setattr(posthog_client, "_dropped", 0)
        # The flush counters are module-global: restore them, since this
        # test drains `small` by hand.
        monkeypatch.setattr(posthog_client, "_accepted_total", 0)
        monkeypatch.setattr(posthog_client, "_finished_total", 0)
        with caplog.at_level(logging.WARNING, "sapling.posthog"):
            for i in range(5):
                posthog_client.mirror_event(
                    f"e{i}", category="usage", user_id=USER_ID, request_id=None, payload={},
                )
        names = [small.get_nowait().name for _ in range(small.qsize())]
        assert names == ["e2", "e3", "e4"]
        assert posthog_client._dropped == 2
        assert caplog.text.count("PostHog queue full") == 1  # warn once, not per drop
        for _ in names:
            small.task_done()


# ── 9. Final hardening (PR #677) ────────────────────────────────────────────


class TestQueueMaxParsing:
    """POSTHOG_QUEUE_MAX never raises at import and never unbounds the queue."""

    @pytest.mark.parametrize("raw, expect, warns", [
        ("", 10_000, False),
        ("  ", 10_000, False),
        ("25", 25, False),
        ("abc", 10_000, True),
        ("1e3", 10_000, True),
        ("0", 10_000, True),
        ("-5", 10_000, True),
    ])
    def test_parsing(self, raw, expect, warns, caplog):
        with caplog.at_level(logging.WARNING, "sapling.posthog"):
            got = posthog_client._queue_max_from_env({"POSTHOG_QUEUE_MAX": raw})
        assert got == expect
        assert ("POSTHOG_QUEUE_MAX" in caplog.text) is warns

    @pytest.mark.parametrize("raw", ["abc", "0", "-1", ""])
    def test_bad_value_at_import_neither_raises_nor_unbounds(self, raw):
        import subprocess
        from pathlib import Path

        backend = Path(__file__).resolve().parents[1]
        out = subprocess.run(
            [sys.executable, "-c",
             "import services.posthog_client as p; print(p._queue.maxsize)"],
            cwd=backend, env={**os.environ, "POSTHOG_QUEUE_MAX": raw},
            capture_output=True, text=True, timeout=60,
        )
        assert out.returncode == 0, out.stderr[-2000:]
        assert int(out.stdout.strip().splitlines()[-1]) == 10_000


class TestProviderPassthrough:
    """$ai_provider is the recorded provider; derived only when missing."""

    @pytest.mark.parametrize("provider", ["typesafe", "jev"])
    def test_recorded_provider_wins(self, provider, fake_client, sink):
        events_service.log_llm_usage(
            feature="tutor", task="chat", model="jev-1.13.0", provider=provider,
            usage={"input_tokens": 5, "output_tokens": 3}, user_id=USER_ID,
        )
        _drain()
        props = fake_client.capture.call_args.kwargs["properties"]
        assert props["$ai_provider"] == provider
        assert props["$ai_model"] == "jev-1.13.0"

    @pytest.mark.parametrize("provider, model, expect", [
        (None, "gemini-2.5-flash", "gemini"),
        ("", "google-gla:gemini-2.5-flash", "google-gla"),
        ("  ", "jev-1.13.0", "typesafe"),
        (None, "claude-haiku-5-5", "anthropic"),
        (None, "claude-sonnet-5-5", "anthropic"),
        (None, "mystery-model", "unknown"),
    ])
    def test_derived_only_when_missing(self, provider, model, expect, fake_client):
        posthog_client.capture_ai_generation(
            user_id=USER_ID, model=model, provider=provider, input_tokens=1,
            output_tokens=1, cost_usd=None, request_id="r", feature="f", task=None,
        )
        _drain()
        assert fake_client.capture.call_args.kwargs["properties"]["$ai_provider"] == expect

    def test_no_dead_latency_parameter(self):
        import inspect

        params = inspect.signature(posthog_client.capture_ai_generation).parameters
        assert "latency_s" not in params
        assert "log_llm_usage" in posthog_client.capture_ai_generation.__doc__


class TestConsentReadTimeout:
    """The worker's read fails fast instead of holding the queue for 30 s."""

    def test_lookup_passes_a_short_timeout(self, monkeypatch):
        monkeypatch.setattr(analytics_consent, "_lookup", _REAL_LOOKUP)
        t = MagicMock()
        t.return_value.select.return_value = []
        monkeypatch.setattr("db.connection.table", t)
        analytics_consent.consent_for(USER_ID)
        timeout = t.return_value.select.call_args.kwargs["timeout"]
        assert 0 < timeout <= 5

    def test_select_forwards_the_timeout_to_the_shared_client(self, monkeypatch):
        from db import connection

        fake = MagicMock()
        fake.get.return_value = MagicMock(json=lambda: [], raise_for_status=lambda: None)
        monkeypatch.setattr(connection, "_client", fake)
        connection.table("users").select("id", timeout=3.0)
        assert fake.get.call_args.kwargs["timeout"] == 3.0
        connection.table("users").select("id")
        assert "timeout" not in fake.get.call_args.kwargs  # default path unchanged

    def test_a_timeout_is_denied(self, monkeypatch):
        import httpx

        monkeypatch.setattr(analytics_consent, "_lookup", _REAL_LOOKUP)
        t = MagicMock()
        t.return_value.select.side_effect = httpx.ReadTimeout("slow")
        monkeypatch.setattr("db.connection.table", t)
        assert analytics_consent.consent_for(USER_ID) is Consent.DENIED


class TestErasureIsNotCapture:
    """delete_person runs whenever it is configured — the kill switch and a
    missing token stop capture, not erasure — and only WARNs where PostHog
    was ever configured."""

    @pytest.fixture
    def outside_pytest(self, monkeypatch):
        """The REAL gate, evaluated as if not under pytest."""
        monkeypatch.setattr(
            posthog_client, "disabled_reason",
            lambda *, for_erasure=False: posthog_client._disabled_reason_for(
                os.environ, under_pytest=False, model_mode="real", for_erasure=for_erasure,
            ),
        )
        for var in (
            "POSTHOG_PROJECT_TOKEN", "POSTHOG_PERSONAL_API_KEY", "POSTHOG_PROJECT_ID",
            "POSTHOG_API_HOST", "APP_ENV",
        ):
            monkeypatch.delenv(var, raising=False)
        monkeypatch.setenv("POSTHOG_HOST", "https://us.i.posthog.com")

    def _configure(self, monkeypatch):
        monkeypatch.setenv("POSTHOG_PERSONAL_API_KEY", "phx_key")
        monkeypatch.setenv("POSTHOG_PROJECT_ID", "4242")

    @pytest.mark.parametrize("extra, flag_on", [
        ({}, True),                                    # no project token
        ({"POSTHOG_PROJECT_TOKEN": "phc_x"}, False),   # the flag's capture switch off
        ({}, False),
    ])
    def test_configured_deletes_even_when_capture_is_off(
        self, extra, flag_on, outside_pytest, monkeypatch,
    ):
        self._configure(monkeypatch)
        for k, v in extra.items():
            monkeypatch.setenv(k, v)
        monkeypatch.setattr(posthog_client, "_product_analytics_on", lambda actor: flag_on)
        with patch("httpx.post", return_value=MagicMock(status_code=202)) as post:
            posthog_client.delete_person(USER_ID)
        post.assert_called_once()

    def test_never_configured_deletes_nothing_and_says_nothing(
        self, outside_pytest, caplog,
    ):
        with patch("httpx.post") as post, caplog.at_level(logging.WARNING, "sapling.posthog"):
            posthog_client.delete_person(USER_ID)
        post.assert_not_called()
        assert caplog.records == []

    @pytest.mark.parametrize("env, needle", [
        ({"POSTHOG_PROJECT_TOKEN": "phc_x"}, "POSTHOG_PERSONAL_API_KEY"),
        ({"POSTHOG_PERSONAL_API_KEY": "phx_key"}, "POSTHOG_PROJECT_ID"),
        ({"POSTHOG_PERSONAL_API_KEY": "phx_key", "POSTHOG_PROJECT_ID": "4242",
          "POSTHOG_HOST": "https://ph.example.com"}, "POSTHOG_API_HOST"),
    ])
    def test_ever_configured_but_incomplete_warns(
        self, env, needle, outside_pytest, monkeypatch, caplog,
    ):
        for k, v in env.items():
            monkeypatch.setenv(k, v)
        with patch("httpx.post") as post, caplog.at_level(logging.WARNING, "sapling.posthog"):
            posthog_client.delete_person(USER_ID)
        post.assert_not_called()
        assert "skipped" in caplog.text and needle in caplog.text

    def test_deterministic_lanes_still_block_erasure(self, monkeypatch, caplog):
        self._configure(monkeypatch)
        monkeypatch.setattr(
            posthog_client, "disabled_reason",
            lambda *, for_erasure=False: posthog_client._disabled_reason_for(
                os.environ, under_pytest=False, model_mode="function", for_erasure=for_erasure,
            ),
        )
        with patch("httpx.post") as post, caplog.at_level(logging.WARNING, "sapling.posthog"):
            posthog_client.delete_person(USER_ID)
        post.assert_not_called()
        assert "skipped" in caplog.text

    @pytest.mark.parametrize("script", ["scripts/e2e-up.sh", "scripts/explore.sh"])
    def test_lane_scripts_blank_the_personal_key(self, script):
        from pathlib import Path

        text = (Path(__file__).resolve().parents[2] / script).read_text(encoding="utf-8")
        assert re.search(r"^\s*export POSTHOG_PERSONAL_API_KEY=(\s|$)", text, re.M), script


class TestExceptionPayloadAtEnqueue:
    """The queue holds plain data: no exception, traceback or frame object —
    those would keep every frame's locals (decrypted content) alive."""

    def test_queued_item_holds_no_live_objects(self, fake_client, monkeypatch):
        import types

        queued: list = []
        monkeypatch.setattr(posthog_client, "_enqueue", queued.append)

        def handler_with_decrypted_locals():
            note_body = SECRET  # noqa: F841 - must not be reachable from the queue
            raise ValueError(f"bad input: {SECRET}")

        try:
            handler_with_decrypted_locals()
        except ValueError as exc:
            posthog_client.capture_exception(exc, user_id=USER_ID, request_id="r")
        assert len(queued) == 1
        item = queued[0]

        def walk(obj):
            assert not isinstance(
                obj, (BaseException, types.TracebackType, types.FrameType),
            ), type(obj)
            if isinstance(obj, dict):
                for v in obj.values():
                    walk(v)
            elif isinstance(obj, (list, tuple)):
                for v in obj:
                    walk(v)

        walk(tuple(item))
        assert SECRET not in json.dumps(item.properties, default=str)
        summary = item.properties[posthog_client._EXCEPTION_SUMMARY]
        assert summary[0]["type"] == "ValueError"
        assert summary[0]["frames"][-1]["function"] == "handler_with_decrypted_locals"
        assert "$exception_list" not in item.properties, "built on the worker"

    def test_the_request_path_does_no_file_io(self, fake_client, monkeypatch):
        """#677 review: capture_exception runs in the async 500 handler; the
        SDK's exceptions_from_error_tuple reads source through linecache
        there. The request path now takes a frame summary only; the worker
        reads source and builds the list."""
        import linecache
        import threading

        reads: list = []
        real_getlines = linecache.getlines

        def spy(filename, *a, **k):
            reads.append(threading.current_thread().name)
            return real_getlines(filename, *a, **k)

        monkeypatch.setattr(linecache, "getlines", spy)
        monkeypatch.setattr(linecache, "getline",
                            lambda *a, **k: reads.append("getline") or "")

        def outer():
            try:
                raise KeyError("inner")
            except KeyError as e:
                raise ValueError(f"bad input: {SECRET}") from e

        try:
            outer()
        except ValueError as exc:
            posthog_client.capture_exception(exc, user_id=USER_ID, request_id="r")
            on_request_path = list(reads)
        _drain()
        assert on_request_path == []
        assert reads and set(reads) == {"posthog-send"}
        props = fake_client.capture.call_args.kwargs["properties"]
        assert posthog_client._EXCEPTION_SUMMARY not in props
        exc_list = props["$exception_list"]
        assert [e["type"] for e in exc_list] == ["ValueError", "KeyError"]
        assert all(e["value"] == "[redacted]" for e in exc_list)
        frame = exc_list[0]["stacktrace"]["frames"][-1]
        assert frame["function"] == "outer" and frame["context_line"]
        # Module-relative, never the server's absolute path (#677 delta review).
        for e in exc_list:
            for f in e["stacktrace"]["frames"]:
                assert not os.path.isabs(f["filename"]) and not os.path.isabs(f["abs_path"]), f
        assert frame["filename"].endswith("test_posthog_seam.py")
        assert posthog_client._relative_filename(
            "services.posthog_client", posthog_client.__file__) == "services/posthog_client.py"
        assert SECRET not in json.dumps(props, default=str)

    def test_in_app_is_decided_from_the_real_path(self):
        """#677 final review: the relative name must not hide site-packages
        from the SDK's in_app marking."""
        import fastapi

        lib = os.path.join(os.path.dirname(fastapi.__file__), "routing.py")
        app = os.path.abspath(posthog_client.__file__)
        exc_list = posthog_client._exception_list([{
            "type": "ValueError", "module": None,
            "frames": [
                {"path": lib, "lineno": 1, "function": "handle", "module": "fastapi.routing"},
                {"path": app, "lineno": 1, "function": "f", "module": "services.posthog_client"},
            ],
        }])
        lib_frame, app_frame = exc_list[0]["stacktrace"]["frames"]
        if "site-packages" in lib or "dist-packages" in lib:
            assert lib_frame["in_app"] is False
        assert app_frame["in_app"] is True
        assert lib_frame["filename"] == lib_frame["abs_path"] == "fastapi/routing.py"
        assert app_frame["filename"] == "services/posthog_client.py"

    def test_relative_filename_never_leaks_a_server_prefix(self):
        f = posthog_client._relative_filename
        assert f("services.foo", "/srv/app/backend/services/foo.py") == "services/foo.py"
        assert f("services", "/srv/app/backend/services/__init__.py") == "services/__init__.py"
        # The module's package path does not match the file's: basename only.
        assert f("json.zzz", "/srv/app/vendor/other/zzz.py") == "zzz.py"
        assert f("json.zzz", "srv/app/vendor/json/zzz.py") == "json/zzz.py"
        assert f(None, "/srv/app/secret/thing.py") == "thing.py"
        assert f("thing", "/srv/app/secret/thing.py") == "thing.py"

    def test_truncation_keeps_the_innermost_frames(self, fake_client, monkeypatch):
        monkeypatch.setattr(posthog_client, "_MAX_FRAMES", 5)

        def recurse(n):
            if n == 0:
                raise ValueError("deep")
            return recurse(n - 1)

        def raise_site():
            recurse(20)

        try:
            raise_site()
        except ValueError as exc:
            summary = posthog_client._exception_summary(exc)
        frames = summary[0]["frames"]
        assert len(frames) == 5
        assert frames[-1]["function"] == "recurse"
        assert frames[-1]["lineno"] == recurse.__code__.co_firstlineno + 2  # the raise


class TestMigrationHeader:
    def test_header_names_the_current_seam(self):
        from pathlib import Path

        sql = (
            Path(__file__).resolve().parents[1]
            / "db" / "migrations" / "20261016064813_analytics_opt_out.sql"
        ).read_text(encoding="utf-8")
        assert "ai_observability" not in sql
        assert "posthog_client" in sql and "analytics_consent" in sql


# ── 10. Convergence review (PR #677) ────────────────────────────────────────


def _signed_in_app(route_body):
    """An app behind the real RequestIDMiddleware whose one route runs
    ``route_body(request)`` after signing USER_ID in the way auth_guard does."""
    from services.request_context import RequestIDMiddleware

    app = FastAPI()
    app.add_middleware(RequestIDMiddleware)

    @app.post("/api/work/{item_id}")
    def work(item_id: str, request: Request):
        request.state.user_id = USER_ID
        route_body(request)
        return {}

    return app


class TestNoPersonlessEvents:
    """Every PostHog event is attributed to a consenting student, or not sent."""

    def _usage_result(self):
        from pydantic_ai import Agent
        from pydantic_ai.messages import ModelResponse, TextPart
        from pydantic_ai.models.function import FunctionModel

        agent = Agent(FunctionModel(lambda m, i: ModelResponse(parts=[TextPart("ok")])))
        return asyncio.run(agent.run("hi"))

    def test_opted_out_students_usage_outside_a_request_sends_nothing(
        self, fake_client, consent_db, sink,
    ):
        """The document pipeline / DBOS / sweeper case: no request scope."""
        from agents.usage import record_agent_usage

        consent_db.answers[USER_ID] = Consent.DENIED
        record_agent_usage(self._usage_result(), feature="documents", task="summary", user_id=USER_ID)
        _drain()
        fake_client.capture.assert_not_called()

    def test_userless_usage_outside_a_request_sends_nothing(self, fake_client, consent_db, sink):
        from agents.usage import record_agent_usage

        record_agent_usage(self._usage_result(), feature="documents", task="summary")
        _drain()
        fake_client.capture.assert_not_called()
        assert consent_db.calls == []
        events_service.flush_now()
        assert [r for r in sink if r.get("feature") == "documents"]  # our llm_usage row

    def test_userless_exception_outside_a_request_sends_nothing(self, fake_client):
        posthog_client.capture_exception(ValueError("x"), user_id=None, request_id="r")
        _drain()
        fake_client.capture.assert_not_called()


class TestNoMisattribution:
    """Only a ``user_id is None`` falls back to the session user. A caller that
    names someone — even a placeholder or a malformed id — is never
    re-attributed to whoever is signed in."""

    @pytest.mark.parametrize("uid", ["anonymous", "backfill", "has space", "", "x" * 200])
    def test_non_none_invalid_id_is_dropped_not_substituted(self, uid, fake_client, sink):
        app = _signed_in_app(lambda request: events_service.log_event(
            "note.created", category="usage", user_id=uid,
        ))
        assert TestClient(app).post("/api/work/1").status_code == 200
        _drain()
        fake_client.capture.assert_not_called()

    def test_none_falls_back_to_the_session_user(self, fake_client, sink):
        app = _signed_in_app(lambda request: events_service.log_event(
            "note.created", category="usage", user_id=None,
        ))
        assert TestClient(app).post("/api/work/1").status_code == 200
        _drain()
        assert fake_client.capture.call_args.kwargs["distinct_id"] == USER_ID

    def test_actor_rule_directly(self):
        from services.request_context import _REQUEST_CTX, RequestView

        token = _REQUEST_CTX.set(RequestView({"state": {"user_id": USER_ID}}))
        try:
            assert posthog_client._actor(None) == USER_ID
            assert posthog_client._actor("anonymous") is None
            assert posthog_client._actor("bad id") is None
            assert posthog_client._actor(" user_42 ") == "user_42"
        finally:
            _REQUEST_CTX.reset(token)
        assert posthog_client._actor(None) is None  # no request, nobody


class TestRuntimeKillSwitch:
    """The product_analytics flag is the runtime switch (no restart): flipping
    it off stops new events AND items already queued, on the worker."""

    def test_flipping_the_flag_stops_new_events(self, fake_client, monkeypatch, sink):
        on = {"v": True}
        monkeypatch.setattr(posthog_client, "_product_analytics_on", lambda actor: on["v"])
        events_service.log_event("note.created", category="usage", user_id=USER_ID)
        _drain()
        assert fake_client.capture.call_count == 1
        on["v"] = False
        events_service.log_event("note.created", category="usage", user_id=USER_ID)
        _drain()
        assert fake_client.capture.call_count == 1
        assert posthog_client._queue.unfinished_tasks == 0

    def test_items_queued_before_the_flip_are_dropped(self, fake_client, monkeypatch, sink):
        import threading

        release = threading.Event()
        on = {"v": True}

        def slow(uid):
            release.wait(2)
            return Consent.ALLOWED

        monkeypatch.setattr(analytics_consent, "_lookup", slow)
        monkeypatch.setattr(posthog_client, "_product_analytics_on", lambda actor: on["v"])
        events_service.log_event("note.created", category="usage", user_id=USER_ID)
        events_service.log_event("note.created", category="usage", user_id=USER_ID)
        on["v"] = False
        release.set()
        _drain()
        # At most the one item already past the flag check when it flipped.
        assert fake_client.capture.call_count <= 1

    def test_the_gate_is_decided_once_at_boot(self, fake_client, monkeypatch, sink):
        """Per-submit and per-delivery work never re-runs disabled_reason()."""
        calls: list = []
        monkeypatch.setattr(posthog_client, "disabled_reason",
                            lambda **k: calls.append(k) or None)
        events_service.log_event("note.created", category="usage", user_id=USER_ID)
        posthog_client.capture_exception(ValueError("x"), user_id=USER_ID, request_id="r")
        _drain()
        assert calls == []
        assert fake_client.capture.call_count == 2


class TestSettingsEtagVersion:
    """#677 delta review: GET /settings gained analytics_opt_out, so a body a
    browser cached before the deploy must not 304 as current."""

    def test_differs_from_the_pre_change_formula(self):
        from main import app
        from services.http_cache import make_etag

        stamp = "2026-09-27T00:00:00Z"
        row = {"user_id": USER_ID, "updated_at": stamp, "analytics_opt_out": False}

        def table_side_effect(name):
            m = MagicMock()
            m.select.return_value = [row] if name == "user_settings" else []
            return m

        with patch("routes.profile.require_self"), \
             patch_profile_table(side_effect=table_side_effect):
            client = TestClient(app)
            r = client.get(f"/api/profile/{USER_ID}/settings")
            assert r.status_code == 200
            old = make_etag("settings", USER_ID, stamp)
            assert r.headers["etag"] != old
            stale = client.get(f"/api/profile/{USER_ID}/settings",
                               headers={"If-None-Match": old})
        assert stale.status_code == 200, "a pre-deploy cached body is not current"
        assert "analytics_opt_out" in stale.json()


class TestRequestContextIsNarrow:
    """The contextvar holds the request's state dict + a route accessor —
    never the ASGI scope with its headers and cookies."""

    def test_view_exposes_only_state_and_route(self, fake_client, sink):
        from services.request_context import _REQUEST_CTX, RequestView

        seen: dict = {}

        def body(request):
            view = _REQUEST_CTX.get()
            seen["type"] = type(view)
            seen["slots"] = RequestView.__slots__
            seen["user"] = view.state.get("user_id")
            seen["route"] = view.route_template()
            seen["has_headers"] = any(
                hasattr(view, a) for a in ("headers", "scope", "cookies", "query_string")
            )

        app = _signed_in_app(body)
        TestClient(app).post(
            "/api/work/42", headers={"Cookie": "sapling_session=SECRETCOOKIE"},
        )
        assert seen["type"] is RequestView
        # `method` (#115's shadow report) is a plain string like the template.
        assert set(seen["slots"]) == {"state", "method", "_scope", "_template"}
        assert seen["user"] == USER_ID  # request.state is the same dict
        assert seen["route"] == "/api/work/{item_id}"
        assert seen["has_headers"] is False

    def test_a_copied_context_drops_the_scope_when_the_request_ends(self, fake_client, sink):
        """#677 review: a context copied into a task/thread during the request
        kept the view — and through its closure the whole ASGI scope, with
        the session cookie — alive for as long as that task lived."""
        import contextvars
        import gc

        from services.request_context import _REQUEST_CTX

        kept: dict = {}

        def body(request):
            kept["ctx"] = contextvars.copy_context()  # what a task/thread holds

        TestClient(_signed_in_app(body)).post(
            "/api/work/42", headers={"Cookie": "sapling_session=SECRETCOOKIE"},
        )
        view = kept["ctx"].run(_REQUEST_CTX.get)
        assert view._scope is None
        assert view.route_template() == "/api/work/{item_id}"  # resolved before letting go
        assert view.state.get("user_id") == USER_ID
        gc.collect()
        assert not any(
            isinstance(o, dict) and o.get("type") == "http" and "SECRETCOOKIE" in repr(o.get("headers"))
            for o in gc.get_referrers(view.state)
        ), "no live scope refers to the state dict through the view"


class TestOneSubmitPath:
    def test_all_three_uses_go_through_submit(self, fake_client, monkeypatch):
        calls: list[str] = []
        real = posthog_client._submit
        monkeypatch.setattr(
            posthog_client, "_submit",
            lambda name, *a, **k: calls.append(name) or real(name, *a, **k),
        )
        events_service.log_event("note.created", category="usage", user_id=USER_ID)
        events_service.log_llm_usage(
            feature="f", task="t", model="gemini-2.5-flash", usage={}, user_id=USER_ID,
        )
        posthog_client.capture_exception(ValueError("x"), user_id=USER_ID, request_id="r")
        assert calls == ["note.created", "$ai_generation", "$exception"]


class TestNoRawClientApi:
    def test_dead_public_api_is_gone(self):
        for name in ("is_enabled", "get_posthog_client", "queue_dropped_count"):
            assert not hasattr(posthog_client, name), name

    def test_initialize_returns_a_bool_not_the_client(self):
        assert posthog_client.initialize_posthog() is False  # pytest: gate is off

    @pytest.mark.parametrize("value", ["1", "true", "YES", " On "])
    def test_a_truthy_legacy_posthog_disabled_fails_closed(self, value, monkeypatch, caplog):
        """#677 final review: a deployment that still sets it meant "off"."""
        monkeypatch.setenv("POSTHOG_DISABLED", value)
        monkeypatch.setattr(posthog_client, "disabled_reason", lambda **k: None)  # else on
        monkeypatch.setenv("POSTHOG_PROJECT_TOKEN", "phc_test")
        with patch("posthog.Posthog") as ctor, caplog.at_level(logging.WARNING, "sapling.posthog"):
            assert posthog_client.initialize_posthog() is False
        ctor.assert_not_called()
        (msg,) = [r.getMessage() for r in caplog.records if "POSTHOG_DISABLED" in r.getMessage()]
        assert "deprecated" in msg and "SAPLING_FLAG_PRODUCT_ANALYTICS=off" in msg

    @pytest.mark.parametrize("value", [None, "", "0", "false", "off", "no"])
    def test_a_falsy_or_unset_posthog_disabled_does_nothing(self, value, monkeypatch, caplog):
        if value is None:
            monkeypatch.delenv("POSTHOG_DISABLED", raising=False)
        else:
            monkeypatch.setenv("POSTHOG_DISABLED", value)
        monkeypatch.setattr(posthog_client, "disabled_reason", lambda **k: None)
        monkeypatch.setenv("POSTHOG_PROJECT_TOKEN", "phc_test")
        try:
            with patch("posthog.Posthog") as ctor, \
                 caplog.at_level(logging.WARNING, "sapling.posthog"):
                assert posthog_client.initialize_posthog() is True
            ctor.assert_called_once()
        finally:
            posthog_client.set_client_for_tests(None)
        assert not any("POSTHOG_DISABLED" in r.getMessage() for r in caplog.records)


class TestProductAnalyticsFlag:
    """#620/#677: `product_analytics` gates the worker's delivery, before the
    consent read — through a bounded read whose failures are cached."""

    @pytest.fixture(autouse=True)
    def real_flag(self, monkeypatch):
        monkeypatch.setattr(posthog_client, "_product_analytics_on", _REAL_PA_ON)

    def _deliver_with(self, monkeypatch, explain):
        sent = []

        class _C:
            def capture(self, *a, **k):
                sent.append(a)

        monkeypatch.setattr(posthog_client, "_client", _C())
        monkeypatch.setattr(posthog_client, "_distinct_id_for", lambda actor: actor)
        monkeypatch.setattr(feature_flags, "explain", explain)
        item = posthog_client._Item(name="x", properties={}, actor="u1", captured_at=0.0)
        posthog_client._deliver(item)
        return sent

    def test_worker_drops_when_flag_off(self, monkeypatch):
        asked = []

        def off(key, user_id):
            asked.append((key, user_id))
            return feature_flags.Resolution("off", "default", "stored default")

        assert self._deliver_with(monkeypatch, off) == []
        assert asked == [("product_analytics", "u1")]

    def test_worker_sends_when_flag_on(self, monkeypatch):
        on = lambda k, u: feature_flags.Resolution("on", "default", "stored default")  # noqa: E731
        assert len(self._deliver_with(monkeypatch, on)) == 1

    def test_unreadable_flag_store_sends_nothing(self, monkeypatch):
        """No stored config (or an outage) resolves to the off default."""
        def down(**k):
            raise RuntimeError("db down")

        monkeypatch.setattr(feature_flags, "read_config", down)
        assert posthog_client._product_analytics_on("u1") is False

    def test_one_students_invalid_variant_skips_only_that_student(self, monkeypatch):
        """#677 delta review: a fail_closed answer from ONE student's invalid
        stored rule must not switch PostHog off for everyone."""
        snap = feature_flags.Snapshot(
            flags={"product_analytics": {"key": "product_analytics", "default_variant": "on",
                                         "rollout_percent": 0, "rollout_variant": None}},
            targets={"product_analytics": [{"flag_key": "product_analytics",
                                            "target_type": "user", "target_id": "u-bad",
                                            "variant": "banana"}]},
        )
        monkeypatch.setattr(feature_flags, "read_config", lambda **k: snap)
        assert posthog_client._product_analytics_on("u-bad") is False
        assert posthog_client._product_analytics_on("u-good") is True
        assert posthog_client._product_analytics_on("u-bad") is False

    def test_a_warm_flag_cache_starts_no_thread(self, monkeypatch):
        import threading

        snap = feature_flags.Snapshot(
            flags={"product_analytics": {"key": "product_analytics", "default_variant": "on",
                                         "rollout_percent": 0, "rollout_variant": None}},
            targets={},
        )
        monkeypatch.setattr(feature_flags, "read_config", lambda **k: snap)
        posthog_client._product_analytics_on("u1")  # warms the snapshot
        before = threading.active_count()
        for _ in range(50):
            assert posthog_client._product_analytics_on("u1") is True
        assert threading.active_count() == before

    def test_a_hung_flag_store_costs_one_bounded_wait_per_window(self, monkeypatch):
        """#677 review: the worker's flag read could block 30 s (the
        connection's default timeout) on every queued item during an outage.
        The bound and the negative cache live in feature_flags now."""
        reads: list = []

        def slow_then_fail(**k):
            reads.append(k.get("timeout"))
            raise httpx.ReadTimeout("read timed out")  # what a bounded read does

        monkeypatch.setattr(feature_flags, "read_config", slow_then_fail)
        for _ in range(20):
            assert posthog_client._product_analytics_on("u1") is False
        assert reads == [feature_flags.STORE_TIMEOUT_S], "one bounded read, then the cache"

    def test_flush_before_erasure_stays_bounded_while_the_flag_store_is_down(
        self, fake_client, monkeypatch, sink,
    ):
        reads: list = []

        def down(**k):
            reads.append(1)
            raise httpx.ReadTimeout("read timed out")

        monkeypatch.setattr(feature_flags, "read_config", down)
        for _ in range(50):
            events_service.log_event("note.created", category="usage", user_id=USER_ID)
        posthog_client.flush(timeout_seconds=3)
        assert posthog_client._queue.unfinished_tasks == 0
        # One bounded read, then the negative cache: 50 items never cost 50 reads.
        assert len(reads) == 1
        fake_client.capture.assert_not_called()

    def test_registered_off_first_and_client_visible(self):
        fd = feature_flags.REGISTRY["product_analytics"]
        assert fd.variants == ("off", "on") and fd.client_visible


# ── #685: batched consent lookups + erasure reconciliation ──────────────────


class TestBatchedConsentLookups:
    """#685: the worker drains a batch and resolves every uncached actor in
    ONE `id=in.(...)` read, instead of one 3 s-bounded read per student.

    What must not change: consent still resolves on the worker; an unknown,
    unreadable or opted-out student still drops; the cache still invalidates.
    """

    @pytest.fixture
    def batch_db(self, monkeypatch, consent_db):
        """The batched read at its own seam, recording each call's id list.
        `_lookup` (the single read) keeps recording in `consent_db.calls`, so
        a test can see which path answered."""
        calls: list[list[str]] = []

        def fake_lookup_many(uids):
            calls.append(list(uids))
            answers = {}
            for uid in uids:
                answer = consent_db.answers.get(uid, Consent.DENIED)
                if isinstance(answer, Exception):
                    raise answer
                answers[uid] = answer
            return answers

        monkeypatch.setattr(analytics_consent, "_lookup_many", fake_lookup_many)
        return calls

    def _queue(self, actors):
        for i, actor in enumerate(actors):
            posthog_client._enqueue(posthog_client._Item(
                name=f"e{i}", properties={}, actor=actor, captured_at=time.time(),
            ))

    def test_a_batch_of_students_costs_one_read(self, fake_client, consent_db, batch_db):
        actors = [f"user_{i}" for i in range(20)]
        for actor in actors:
            consent_db.answers[actor] = Consent.ALLOWED
        # Hold the worker until every item is queued, so one turn drains them.
        gate = __import__("threading").Event()
        monkey = posthog_client._prime_consent

        def prime(batch):
            gate.wait(5)
            monkey(batch)

        with patch.object(posthog_client, "_prime_consent", prime):
            self._queue(actors)
            gate.set()
            _drain()
        assert len(batch_db) == 1 and sorted(batch_db[0]) == sorted(actors)
        assert consent_db.calls == []  # nothing fell back to a read per student
        assert fake_client.capture.call_count == 20

    def test_one_uncached_actor_still_takes_the_single_read(
        self, fake_client, consent_db, batch_db,
    ):
        self._queue([USER_ID])
        _drain()
        assert batch_db == [] and consent_db.calls == [USER_ID]
        assert fake_client.capture.call_count == 1

    def test_the_batch_decides_per_student_exactly_as_before(
        self, fake_client, consent_db, batch_db,
    ):
        consent_db.answers.update({
            "user_ok": Consent.ALLOWED,
            "user_out": Consent.DENIED,          # opted out / deleted
            # "user_unknown" is absent: no users row
        })
        analytics_consent.warm_consent_cache(["user_ok", "user_out", "user_unknown"])
        assert analytics_consent.consent_for("user_ok") is Consent.ALLOWED
        assert analytics_consent.consent_for("user_out") is Consent.DENIED
        assert analytics_consent.consent_for("user_unknown") is Consent.DENIED
        assert consent_db.calls == []  # all three answered from the one batch

    def test_a_failed_batch_read_denies_every_student_in_it(self, consent_db, batch_db):
        consent_db.answers["user_a"] = Consent.ALLOWED
        consent_db.answers["user_b"] = RuntimeError("db down")
        with patch.object(analytics_consent, "logger"):
            analytics_consent.warm_consent_cache(["user_a", "user_b"])
        # Fail closed for the whole batch, and only for _FAILURE_TTL_S.
        assert analytics_consent.consent_for("user_a") is Consent.DENIED
        assert analytics_consent.consent_for("user_b") is Consent.DENIED
        assert consent_db.calls == []

    def test_placeholders_are_never_part_of_a_batch(self, consent_db, batch_db):
        consent_db.answers["user_a"] = Consent.ALLOWED
        consent_db.answers["user_b"] = Consent.ALLOWED
        analytics_consent.warm_consent_cache(
            ["anonymous", None, "user_a", "user_a", "user_b", "bad id!"])
        assert batch_db == [["user_a", "user_b"]]

    def test_already_cached_students_are_not_re_read(self, consent_db, batch_db):
        consent_db.answers.update({"user_a": Consent.ALLOWED, "user_b": Consent.ALLOWED,
                                   "user_c": Consent.ALLOWED})
        assert analytics_consent.consent_for("user_a") is Consent.ALLOWED
        analytics_consent.warm_consent_cache(["user_a", "user_b", "user_c"])
        assert batch_db == [["user_b", "user_c"]]

    def test_a_clear_during_the_batch_read_stores_nothing(self, consent_db, batch_db):
        """The settings PATCH / account deletion invalidation still wins: an
        answer read across a clear is not cached, it is read again."""
        consent_db.answers.update({"user_a": Consent.ALLOWED, "user_b": Consent.ALLOWED})

        def clear_mid_read(uids):
            batch_db.append(list(uids))
            analytics_consent.clear_analytics_consent_cache("user_a")
            return dict.fromkeys(uids, Consent.ALLOWED)

        with patch.object(analytics_consent, "_lookup_many", clear_mid_read):
            analytics_consent.warm_consent_cache(["user_a", "user_b"])
        consent_db.answers["user_a"] = Consent.DENIED
        assert analytics_consent.consent_for("user_a") is Consent.DENIED
        assert consent_db.calls == ["user_a"]  # re-read, not served stale

    def test_the_batch_read_is_bounded_and_scoped_to_the_ids_asked_for(self, monkeypatch):
        """The real `_lookup_many`: one bounded `id=in.(...)` read, and a row
        for an id nobody asked about is ignored."""
        seen: dict = {}

        class _T:
            def select(self, columns, **kw):
                seen.update(kw, columns=columns)
                return [
                    {"id": "user_a", "deleted_at": None,
                     "user_settings": [{"analytics_opt_out": False}]},
                    {"id": "user_del", "deleted_at": "2026-01-01T00:00:00Z",
                     "user_settings": None},
                    {"id": "user_elsewhere", "deleted_at": None, "user_settings": None},
                ]

        monkeypatch.setattr("db.connection.table", lambda name: _T())
        answers = analytics_consent._lookup_many(["user_a", "user_del", "user_gone"])
        assert answers == {"user_a": Consent.ALLOWED, "user_del": Consent.DENIED,
                           "user_gone": Consent.DENIED}
        assert "user_elsewhere" not in answers
        assert seen["timeout"] == analytics_consent._LOOKUP_TIMEOUT_S
        assert seen["filters"] == {"id": 'in.("user_a","user_del","user_gone")'}

    def test_consent_is_never_warmed_on_the_event_loop(self, fake_client, consent_db,
                                                       batch_db, monkeypatch):
        """CLAUDE.md: consent runs ONLY on the worker. The event loop enqueues."""
        loop_thread = __import__("threading").current_thread().name
        threads: list[str] = []
        monkeypatch.setattr(
            analytics_consent, "_lookup_many",
            lambda uids: threads.append(__import__("threading").current_thread().name)
            or dict.fromkeys(uids, Consent.DENIED),
        )

        async def enqueue_two():
            for actor in ("user_x", "user_y"):
                events_service.log_event("note.created", category="usage", user_id=actor)

        asyncio.run(enqueue_two())
        _drain()
        assert threads and all(t != loop_thread for t in threads)
        assert all(t.startswith("posthog-send") for t in threads)

    def test_the_flag_decides_whose_consent_is_even_asked_about(self, fake_client, monkeypatch):
        """Only actors `product_analytics` is on for reach the consent read:
        the rest are dropped anyway, so their consent is nobody's business."""
        warmed: list = []
        monkeypatch.setattr(posthog_client, "_product_analytics_on", lambda a: a == "user_on")
        monkeypatch.setattr(
            "services.analytics_consent.warm_consent_cache", lambda ids: warmed.append(ids))
        batch = [posthog_client._Item(name="e", properties={}, actor=a, captured_at=0.0)
                 for a in ("user_on", "user_off")]
        posthog_client._prime_consent(batch)
        assert warmed == [{"user_on"}]

    def test_no_client_means_no_consent_read_at_all(self, consent_db, monkeypatch):
        """The gate was decided at boot: with no client nothing is delivered,
        so the batch does no database work either."""
        warmed: list = []
        monkeypatch.setattr(posthog_client, "_client", None)
        monkeypatch.setattr(
            "services.analytics_consent.warm_consent_cache", lambda ids: warmed.append(ids))
        batch = [posthog_client._Item(name="e", properties={}, actor=a, captured_at=0.0)
                 for a in ("user_a", "user_b")]
        posthog_client._prime_consent(batch)
        assert warmed == [] and consent_db.calls == []

    def test_the_batch_is_bounded(self, fake_client, consent_db, batch_db):
        assert 0 < posthog_client._BATCH_MAX <= 1000

    def test_a_batch_stops_at_the_shutdown_sentinel_and_consumes_it_once(self, monkeypatch):
        """The sentinel ends the turn (and the worker) but is never counted as
        an item: it gets its own task_done and no finished count, exactly as
        the pre-batch worker's single read of it did (#771's accounting)."""
        import queue as _queue_mod

        q: _queue_mod.Queue = _queue_mod.Queue()
        monkeypatch.setattr(posthog_client, "_queue", q)
        items = [posthog_client._Item(name=f"e{i}", properties={}, actor="user_a",
                                      captured_at=0.0) for i in range(3)]
        q.put_nowait(items[1])
        q.put_nowait(posthog_client._STOP)
        q.put_nowait(items[2])  # queued after shutdown: left for nobody, not lost here

        batch, stopping = posthog_client._drain_batch(items[0])

        assert stopping is True
        assert [i.name for i in batch] == ["e0", "e1"]
        assert q.qsize() == 1  # e2 still queued
        assert q.unfinished_tasks == 2  # only the sentinel was marked done

    def test_the_batch_never_outgrows_its_bound(self, monkeypatch):
        import queue as _queue_mod

        q: _queue_mod.Queue = _queue_mod.Queue()
        monkeypatch.setattr(posthog_client, "_queue", q)
        first = posthog_client._Item(name="e", properties={}, actor="user_a", captured_at=0.0)
        for _ in range(posthog_client._BATCH_MAX + 10):
            q.put_nowait(first)
        batch, stopping = posthog_client._drain_batch(first)
        assert stopping is False and len(batch) == posthog_client._BATCH_MAX


class TestErasureReconciliation:
    """#685: a daily pass re-issues `bulk_delete` for already-erased students,
    so a person PostHog ingestion lag re-created does not survive silently."""

    @pytest.fixture
    def on(self, monkeypatch):
        monkeypatch.setattr(posthog_client, "disabled_reason", lambda **k: None)
        monkeypatch.setenv("POSTHOG_PERSONAL_API_KEY", "phx_key")
        monkeypatch.setenv("POSTHOG_PROJECT_ID", "4242")
        monkeypatch.setenv("POSTHOG_HOST", "https://us.i.posthog.com")
        monkeypatch.delenv("POSTHOG_API_HOST", raising=False)

    def test_one_request_per_batch_with_the_events(self, on, monkeypatch):
        monkeypatch.setattr(posthog_client, "RECONCILE_BATCH_SIZE", 2)
        with patch("httpx.post", return_value=MagicMock(status_code=202)) as post:
            assert posthog_client.reconcile_erasures(["u1", "u2", "u3"]) == 3
        assert post.call_count == 2
        assert [c.kwargs["json"]["distinct_ids"] for c in post.call_args_list] == [
            ["u1", "u2"], ["u3"],
        ]
        assert all(c.kwargs["json"]["delete_events"] is True for c in post.call_args_list)
        assert post.call_args.args[0] == (
            "https://us.posthog.com/api/projects/4242/persons/bulk_delete/"
        )
        assert post.call_args.kwargs["headers"] == {"Authorization": "Bearer phx_key"}

    def test_duplicates_and_blanks_are_dropped(self, on):
        with patch("httpx.post", return_value=MagicMock(status_code=202)) as post:
            assert posthog_client.reconcile_erasures(["u1", "u1", " ", "u2"]) == 2
        assert post.call_args.kwargs["json"]["distinct_ids"] == ["u1", "u2"]

    def test_nothing_to_reconcile_issues_no_request(self, on):
        with patch("httpx.post") as post:
            assert posthog_client.reconcile_erasures([]) == 0
        post.assert_not_called()

    def test_a_400_is_the_normal_already_gone_case(self, on, caplog):
        """bulk_delete is idempotent: an id with no person answers 400."""
        with patch("httpx.post", return_value=MagicMock(status_code=400)), \
             caplog.at_level(logging.WARNING, "sapling.posthog"):
            assert posthog_client.reconcile_erasures(["u1"]) == 1
        assert "no person for this id" in caplog.text

    def test_one_failed_batch_never_stops_the_pass_or_raises(self, on, monkeypatch, caplog):
        monkeypatch.setattr(posthog_client, "RECONCILE_BATCH_SIZE", 1)
        calls: list = []

        def flaky(*a, **k):
            calls.append(k["json"]["distinct_ids"])
            if calls[-1] == ["u2"]:
                raise RuntimeError("dns")
            return MagicMock(status_code=202)

        with patch("httpx.post", side_effect=flaky), \
             caplog.at_level(logging.WARNING, "sapling.posthog"):
            assert posthog_client.reconcile_erasures(["u1", "u2", "u3"]) == 2
        assert calls == [["u1"], ["u2"], ["u3"]]
        assert "retried on the next pass" in caplog.text

    def test_it_runs_with_no_project_token_and_the_flag_off(self, monkeypatch, on):
        """Erasure is not capture: only the test/deterministic-lane gate stops it."""
        monkeypatch.setattr(
            posthog_client, "disabled_reason",
            lambda *, for_erasure=False: None if for_erasure else posthog_client._NO_TOKEN,
        )
        monkeypatch.setattr(posthog_client, "_product_analytics_on", lambda a: False)
        with patch("httpx.post", return_value=MagicMock(status_code=202)) as post:
            assert posthog_client.reconcile_erasures(["u1"]) == 1
        post.assert_called_once()

    @pytest.mark.parametrize("unset", ["POSTHOG_PERSONAL_API_KEY", "POSTHOG_PROJECT_ID"])
    def test_unconfigured_issues_nothing(self, on, monkeypatch, unset, caplog):
        monkeypatch.setenv("POSTHOG_PROJECT_TOKEN", "phc_test")
        monkeypatch.delenv(unset)
        with patch("httpx.post") as post, caplog.at_level(logging.WARNING, "sapling.posthog"):
            assert posthog_client.reconcile_erasures(["u1"]) == 0
        post.assert_not_called()
        assert "skipped" in caplog.text

    def test_the_real_gate_under_pytest_issues_nothing(self, monkeypatch, caplog):
        monkeypatch.setenv("POSTHOG_PERSONAL_API_KEY", "phx_key")
        monkeypatch.setenv("POSTHOG_PROJECT_ID", "4242")
        with patch("httpx.post") as post, caplog.at_level(logging.WARNING, "sapling.posthog"):
            assert posthog_client.reconcile_erasures(["u1"]) == 0
        post.assert_not_called()
        assert "pytest" in caplog.text

    def test_the_queues_are_drained_before_the_first_request(self, on, monkeypatch):
        order: list[str] = []
        monkeypatch.setattr(posthog_client, "flush_queue",
                            lambda **k: order.append("our-queue") or True)
        monkeypatch.setattr(posthog_client, "_client",
                            SimpleNamespace(flush=lambda **k: order.append("sdk-flush")))
        with patch("httpx.post", side_effect=lambda *a, **k: order.append("bulk_delete")
                   or MagicMock(status_code=202)):
            posthog_client.reconcile_erasures(["u1"])
        assert order == ["our-queue", "sdk-flush", "bulk_delete"]
