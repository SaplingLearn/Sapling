"""The Google Calendar connection's state machine (#765).

Two defects, both of them state the student could not get out of:

* **Disconnect was not sticky.** #752 fixed the half where every sign-in
  re-created the token row (``services/auth/signin.py::_store_calendar_tokens``
  now UPDATEs and never creates — pinned by
  ``tests/test_auth_signin_identity.py::test_sign_in_never_connects_the_calendar``).
  The half left was Google's side: the grant was never revoked, so Sapling's
  access to the student's calendar stayed live after they pressed Disconnect.
* **A revoked refresh token was a 500.** ``creds.refresh()`` raised out of
  ``/import`` · ``/sync`` · ``/export`` while ``GET /status`` still read
  "connected" off the row, so the student was never told to reconnect.

The answers are typed, in the Gradescope shape (#780): 409
``calendar_reconnect_required`` for a dead grant (and the row is cleared, so
/status agrees), 503 ``calendar_unavailable`` when Google did not answer (and
the row is kept).
"""
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from google.auth.exceptions import RefreshError, TransportError

import routes.calendar as calendar_routes
from main import app
from services import calendar_credentials as cc

client = TestClient(app)

USER = "user_andres"
#: An expired access token, so every call takes the refresh path.
EXPIRED_ROW = {
    "user_id": USER,
    "access_token": "enc_acc",
    "refresh_token": "enc_ref",
    "expires_at": "2000-01-01T00:00:00+00:00",
}


def _invalid_grant() -> RefreshError:
    """What google-auth raises when Google refuses the refresh token: the
    message plus the parsed token-endpoint payload."""
    return RefreshError(
        "('invalid_grant: Token has been expired or revoked.', ...)",
        {"error": "invalid_grant", "error_description": "Token has been expired or revoked."},
        retryable=False,
    )


@pytest.fixture
def refresh_raises(monkeypatch):
    """Drive ``/api/calendar/import`` down the refresh path with a stored row,
    and make ``creds.refresh()`` raise. Yields the service-side table mock, so
    a test can assert whether the dead grant was cleared."""
    def _arrange(exc: BaseException):
        route_table = MagicMock(name="routes.calendar.table")
        route_table.return_value.select.return_value = [dict(EXPIRED_ROW)]
        service_table = MagicMock(name="services.calendar_credentials.table")
        monkeypatch.setattr(calendar_routes, "table", route_table)
        monkeypatch.setattr(cc, "table", service_table)
        monkeypatch.setattr(calendar_routes, "decrypt", lambda v, **_: v)
        monkeypatch.setattr(calendar_routes, "decrypt_if_present", lambda v, **_: v)
        monkeypatch.setattr(calendar_routes, "GOOGLE_AVAILABLE", True, raising=False)
        monkeypatch.setattr(calendar_routes, "GOOGLE_CLIENT_ID", "cid", raising=False)
        monkeypatch.setattr(calendar_routes, "Request", MagicMock(), raising=False)
        creds = MagicMock(name="creds")
        creds.refresh_token = "ref"
        creds.refresh.side_effect = exc
        monkeypatch.setattr(
            calendar_routes, "Credentials", MagicMock(return_value=creds), raising=False)
        return service_table

    return _arrange


# ── A dead grant: 409, and the connection is marked disconnected ─────────────


class TestRevokedRefreshToken:
    def test_import_answers_409_reconnect_required_not_500(self, refresh_raises):
        refresh_raises(_invalid_grant())
        r = client.get(f"/api/calendar/import/{USER}")
        assert r.status_code == 409
        body = r.json()
        assert body["error"]["code"] == cc.CAL_RECONNECT_REQUIRED
        assert "econnect" in body["detail"]  # the student is told what to do

    def test_the_dead_grant_row_is_deleted_so_status_stops_saying_connected(self, refresh_raises):
        service_table = refresh_raises(_invalid_grant())
        client.get(f"/api/calendar/import/{USER}")
        service_table.assert_called_with("oauth_tokens")
        service_table.return_value.delete.assert_called_once_with(
            filters={"user_id": f"eq.{USER}"})

    def test_sync_answers_the_same_typed_error(self, refresh_raises):
        refresh_raises(_invalid_grant())
        r = client.post("/api/calendar/sync", json={"user_id": USER})
        assert r.status_code == 409
        assert r.json()["error"]["code"] == cc.CAL_RECONNECT_REQUIRED

    def test_export_answers_the_same_typed_error(self, refresh_raises):
        refresh_raises(_invalid_grant())
        r = client.post("/api/calendar/export", json={"user_id": USER, "assignment_ids": ["a1"]})
        assert r.status_code == 409
        assert r.json()["error"]["code"] == cc.CAL_RECONNECT_REQUIRED

    def test_a_row_with_no_refresh_token_is_cleared_rather_than_500ing_later(self, monkeypatch):
        """An expired access token with no refresh token cannot be refreshed,
        so the call would have failed inside Google's client while /status
        said "connected". Answered as reconnect_required, row cleared."""
        service_table = MagicMock()
        monkeypatch.setattr(cc, "table", service_table)
        monkeypatch.setattr(calendar_routes, "table", MagicMock())
        monkeypatch.setattr(calendar_routes, "decrypt", lambda v, **_: v)
        monkeypatch.setattr(calendar_routes, "decrypt_if_present", lambda v, **_: None)
        creds = MagicMock()
        creds.refresh_token = None
        monkeypatch.setattr(
            calendar_routes, "Credentials", MagicMock(return_value=creds), raising=False)

        with pytest.raises(cc.CalendarReconnectRequired):
            calendar_routes._get_refreshed_credentials(
                {**EXPIRED_ROW, "refresh_token": None})
        service_table.return_value.delete.assert_called_once_with(
            filters={"user_id": f"eq.{USER}"})


# ── Google did not answer: 503, and the grant is kept ────────────────────────


class TestTransientRefreshFailure:
    def test_a_transport_failure_is_503_not_a_lost_connection(self, refresh_raises):
        service_table = refresh_raises(TransportError("connection reset"))
        r = client.get(f"/api/calendar/import/{USER}")
        assert r.status_code == 503
        assert r.json()["error"]["code"] == cc.CAL_UNAVAILABLE
        service_table.return_value.delete.assert_not_called()

    def test_a_retryable_refusal_keeps_the_grant(self, refresh_raises):
        service_table = refresh_raises(
            RefreshError("internal_failure", {"error": "internal_failure"}, retryable=True))
        r = client.get(f"/api/calendar/import/{USER}")
        assert r.status_code == 503
        service_table.return_value.delete.assert_not_called()

    def test_an_unrecognised_refusal_asks_for_a_reconnect_but_keeps_the_grant(self, refresh_raises):
        """Refused, but not over the token: the student is told to reconnect
        (a reconnect overwrites the row) and nothing is thrown away."""
        service_table = refresh_raises(
            RefreshError("invalid_client", {"error": "invalid_client"}, retryable=False))
        r = client.get(f"/api/calendar/import/{USER}")
        assert r.status_code == 409
        service_table.return_value.delete.assert_not_called()


class TestDeadGrantClassification:
    @pytest.mark.parametrize("payload", list(cc.DEAD_GRANT_ERRORS))
    def test_googles_dead_grant_refusals(self, payload):
        assert cc.is_dead_grant(RefreshError(payload, {"error": payload}, retryable=False))

    def test_a_retryable_refusal_is_not_a_dead_grant(self):
        assert not cc.is_dead_grant(
            RefreshError("invalid_grant", {"error": "invalid_grant"}, retryable=True))

    def test_a_transport_error_is_not_a_dead_grant(self):
        assert not cc.is_dead_grant(TransportError("timed out"))


# ── Disconnect: sticky, and revoked at Google ────────────────────────────────


class TestDisconnectRevokesTheGrant:
    @pytest.fixture
    def arranged(self, monkeypatch):
        """The stored grant, and a seam that records the revoke."""
        revoked: list[list[str]] = []
        monkeypatch.setattr(
            cc.account_credentials, "revoke_google_tokens",
            lambda tokens: revoked.append(list(tokens)) or True)
        monkeypatch.setattr(
            cc.account_credentials, "google_tokens", lambda uid: ["refresh-tok", "access-tok"])
        service_table = MagicMock()
        monkeypatch.setattr(cc, "table", service_table)
        return revoked, service_table

    def test_the_grant_is_revoked_with_the_refresh_token_first(self, arranged):
        """Revoking the refresh token ends the whole grant; without this,
        Sapling's access stayed live after Disconnect."""
        revoked, _ = arranged
        r = client.delete(f"/api/calendar/disconnect/{USER}")
        assert r.status_code == 200
        assert r.json() == {"disconnected": True}
        assert revoked == [["refresh-tok", "access-tok"]]

    def test_only_the_oauth_tokens_row_goes(self, arranged):
        """A calendar disconnect must not take the student's Gradescope login
        with it (``account_credentials.remove_credentials`` deletes both)."""
        _, service_table = arranged
        client.delete(f"/api/calendar/disconnect/{USER}")
        assert [c.args[0] for c in service_table.call_args_list] == ["oauth_tokens"]
        service_table.return_value.delete.assert_called_once_with(
            filters={"user_id": f"eq.{USER}"})

    def test_tokens_are_read_before_the_row_is_deleted(self, monkeypatch):
        """Once the row is gone nothing can revoke the grant, so the read
        comes first."""
        order: list[str] = []
        monkeypatch.setattr(
            cc.account_credentials, "google_tokens",
            lambda uid: order.append("read") or ["tok"])
        service_table = MagicMock()
        service_table.return_value.delete.side_effect = lambda **_: order.append("delete")
        monkeypatch.setattr(cc, "table", service_table)
        assert cc.disconnect(USER) == ["tok"]
        assert order == ["read", "delete"]

    def test_a_failed_revoke_does_not_fail_the_disconnect(self, monkeypatch):
        """The revoke runs after the response and is best effort: the row is
        already gone, and the daily sweep is not watching a disconnect."""
        monkeypatch.setattr(
            cc.account_credentials, "google_tokens", lambda uid: ["tok"])
        monkeypatch.setattr(cc, "table", MagicMock())

        def _boom(tokens):
            raise RuntimeError("google is down")

        monkeypatch.setattr(cc.account_credentials, "revoke_google_tokens", _boom)
        r = client.delete(f"/api/calendar/disconnect/{USER}")
        assert r.status_code == 200
        assert r.json() == {"disconnected": True}


class TestNotConnected:
    def test_no_stored_grant_is_a_typed_401(self, monkeypatch):
        """Unchanged status, now with a code the frontend can switch on."""
        monkeypatch.setattr(calendar_routes, "GOOGLE_AVAILABLE", True, raising=False)
        monkeypatch.setattr(calendar_routes, "GOOGLE_CLIENT_ID", "cid", raising=False)
        t = MagicMock()
        t.return_value.select.return_value = []
        monkeypatch.setattr(calendar_routes, "table", t)
        r = client.get(f"/api/calendar/import/{USER}")
        assert r.status_code == 401
        assert r.json()["error"]["code"] == cc.CAL_NOT_CONNECTED

    def test_no_google_client_is_a_typed_400(self, monkeypatch):
        monkeypatch.setattr(calendar_routes, "GOOGLE_CLIENT_ID", "", raising=False)
        r = client.get(f"/api/calendar/import/{USER}")
        assert r.status_code == 400
        assert r.json()["error"]["code"] == cc.CAL_NOT_CONFIGURED
