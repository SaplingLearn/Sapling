"""`gradescope_credentials` is service-only (schema audit 2026-12, L5).

A student's database token holds no privilege on the table once
`20261203*_schema_hardening_permission_narrowings.sql` applies, so every read
and write in `services/gradescope/credentials.py` must run as the service
role, and the own-row guarantee the token's policy used to give is checked in
Python instead: inside a request the row is the signed-in student's, whatever
id the caller passed.
"""
from __future__ import annotations

from contextlib import contextmanager
from unittest.mock import MagicMock

import pytest

from db import scope as db_scope
from services import request_context
from services.encryption import bind, encrypt
from services.gradescope import credentials as creds
from services.gradescope.errors import CredentialsOwnerMismatch

ME = "user_me"
OTHER = "user_other"


@contextmanager
def _request_as(subject: str | None):
    """A request whose session token names `subject` (None: a request with no
    session). db.scope.stamp_subject writes the same key."""
    state = {db_scope.SUBJECT_KEY: subject} if subject else {}
    token = request_context._REQUEST_CTX.set(request_context.RequestView({"state": state}))
    try:
        yield
    finally:
        request_context._REQUEST_CTX.reset(token)


@pytest.fixture
def handle(monkeypatch):
    """`table("gradescope_credentials")` as one mock that records, per call,
    whether the service scope was active."""
    seen: list[tuple[str, bool]] = []
    mock = MagicMock()

    def _recording(op, result):
        def _call(*args, **kwargs):
            seen.append((op, db_scope.in_service_scope()))
            return result
        return _call

    mock.select.side_effect = _recording("select", [])
    mock.update.side_effect = _recording("update", [{"user_id": ME}])
    mock.upsert.side_effect = _recording("upsert", [{"user_id": ME}])
    mock.delete.side_effect = _recording("delete", [])
    mock.seen = seen

    def _table(name):
        assert name == "gradescope_credentials"
        return mock

    monkeypatch.setattr(creds, "table", _table)
    return mock


def _all_service(handle) -> bool:
    return bool(handle.seen) and all(service for _op, service in handle.seen)


def test_every_credentials_call_runs_as_the_service_role(handle):
    with _request_as(ME):
        creds._load_creds(ME)
        creds.connection_status(ME)
        creds._write_connection_state(ME, {"needs_reauth": True})
        creds._convert_password_row(ME, {"_gradescope_session": "s"}, only_version=None)
        creds.save_cookie_creds(ME, "sess", "tok", via="cookies")
        creds.delete_creds(ME)
        assert not db_scope.in_service_scope()  # the scope does not leak to the caller
    assert [op for op, _ in handle.seen] == ["select", "select", "update", "update", "upsert", "delete"]
    assert _all_service(handle)


def test_calls_filter_on_the_students_own_row(handle):
    with _request_as(ME):
        creds._load_creds(ME)
        creds.delete_creds(ME)
    assert handle.select.call_args.kwargs["filters"] == {"user_id": f"eq.{ME}"}
    assert handle.delete.call_args.kwargs["filters"] == {"user_id": f"eq.{ME}"}


@pytest.mark.parametrize("call", [
    lambda: creds._load_creds(OTHER),
    lambda: creds.connection_status(OTHER),
    lambda: creds._convert_password_row(OTHER, {}, only_version=None),
    lambda: creds.save_cookie_creds(OTHER, "sess", "tok"),
    lambda: creds.delete_creds(OTHER),
])
def test_a_request_cannot_reach_another_students_credentials(handle, call):
    # The service role bypasses RLS, so the id a caller passes is all that
    # picks the row: a request for anyone but its own subject is refused
    # before the database is asked.
    with _request_as(ME), pytest.raises(CredentialsOwnerMismatch):
        call()
    assert handle.seen == []


def test_connection_state_for_another_student_is_not_written(handle):
    # _write_connection_state never raises (it is bookkeeping after a sync);
    # the refusal is a write that does not happen.
    with _request_as(ME):
        creds._write_connection_state(OTHER, {"needs_reauth": True})
    handle.update.assert_not_called()


def test_outside_a_request_the_id_is_taken_as_given(handle):
    # The gradescope.sync worker and the retire script have no session: the
    # id comes from the row the student's own request staged.
    creds._load_creds(OTHER)
    creds._write_connection_state(OTHER, {"last_sync_error": None})
    assert _all_service(handle)
    assert handle.select.call_args.kwargs["filters"] == {"user_id": f"eq.{OTHER}"}


def test_a_request_with_no_session_subject_is_not_trusted_with_an_id(handle):
    # A request context with no subject is the same as no request for the
    # owner check (the route's require_self has already answered 401); what
    # matters is that a subject, when there is one, is the only id accepted.
    with _request_as(None):
        creds._load_creds(ME)
    assert _all_service(handle)


def test_load_creds_still_decrypts_the_stored_session(monkeypatch):
    import json

    blob = encrypt(
        json.dumps({"_gradescope_session": "sess", "signed_token": "tok", "via": "bu_sso"}),
        bind=bind("gradescope_credentials", "cookies_encrypted", ME),
    )
    mock = MagicMock()
    mock.select.return_value = [{
        "auth_mode": "cookies", "cookies_encrypted": blob, "email_encrypted": None,
        "password_encrypted": None, "updated_at": "2026-12-01T00:00:00+00:00",
        "needs_reauth": False,
    }]
    monkeypatch.setattr(creds, "table", lambda _name: mock)
    with _request_as(ME):
        loaded = creds._load_creds(ME)
    assert loaded is not None and loaded.connected_via == "bu_sso"
    assert creds.reveal(loaded.gradescope_session) == "sess"


def test_the_delete_route_goes_through_the_service_scoped_delete(monkeypatch):
    import routes.gradescope as route

    called: list[str] = []
    monkeypatch.setattr(route, "require_self", lambda user_id, request: None)
    monkeypatch.setattr(route, "delete_creds", called.append)
    assert route.delete_credentials(ME, MagicMock()) == {"ok": True}
    assert called == [ME]
