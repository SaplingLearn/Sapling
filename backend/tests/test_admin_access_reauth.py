"""P1-15: admin routes that change who can use the platform need the step-up.

Removing a user's access, approving or revoking allowlist addresses, setting
a student's AI plan or a tier's AI limit (a `0` limit means no AI work at
all) and deleting a role (it revokes the role from every holder and drops its flag rules) used to
need only `require_admin`, the 3-day window. They now use
`require_admin_recent`, the same 30-minute window as `/roles/assign` and
`/roles/revoke`: an older admin session gets 401 `reauth_required`, which the
admin UI's `fetchJSON` turns into the "sign in again" banner.

Each route runs through a real FastAPI app with the REAL guard; only what the
handler does after the guard is stubbed.
"""
import time
from unittest.mock import MagicMock, patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import config
import routes.admin as admin_routes
import routes.admin_llm as admin_llm
from services import auth_guard
from tests.test_auth_hardening import _token_at, admin_guard  # noqa: F401  (fixture)
from tests.test_auth_session_access_756 import _real_guard  # noqa: F401  (fixture)

WINDOW = config.ADMIN_DESTRUCTIVE_REAUTH_WINDOW_SECONDS

# (method, path, json body, handler name)
ROUTES = [
    ("patch", "/api/admin/users/user_target/unapprove", None, "unapprove_user"),
    ("post", "/api/admin/allowlist/approve", {"email": "a@bu.edu"}, "approve_allowlist"),
    ("post", "/api/admin/allowlist/approve-bulk", {"emails": ["a@bu.edu"]}, "approve_allowlist_bulk"),
    ("post", "/api/admin/allowlist/revoke", {"email": "a@bu.edu"}, "revoke_allowlist"),
    ("delete", "/api/admin/roles/role_tutor", None, "delete_role"),
    ("put", "/api/admin/llm/users/user_target/plan",
     {"tier": "free", "limit_mode": "custom", "daily_usd_limit": 0}, "set_plan"),
    ("put", "/api/admin/llm/tiers/free", {"name": "Free", "daily_usd_limit": 0}, "set_tier"),
]


@pytest.fixture
def client(admin_guard, monkeypatch):  # noqa: F811  (fixture)
    for mod in (admin_routes, admin_llm):
        monkeypatch.setattr(mod, "get_session_user_id", auth_guard._real_get_session_user_id)
        monkeypatch.setattr(mod, "require_admin", auth_guard._real_require_admin)
    monkeypatch.setattr(admin_routes, "require_admin_recent", auth_guard._real_require_admin_recent)
    if hasattr(admin_llm, "require_admin_recent"):
        monkeypatch.setattr(admin_llm, "require_admin_recent", auth_guard._real_require_admin_recent)
    app = FastAPI()
    app.include_router(admin_routes.router, prefix="/api/admin")
    app.include_router(admin_llm.router, prefix="/api/admin/llm")
    return TestClient(app)


@pytest.fixture
def handlers_stubbed():
    """Everything past the guard, so a fresh session reaches a 200."""
    db = MagicMock(name="table")
    db.return_value.select.return_value = []
    db.return_value.delete.return_value = [{"daily_token_limit": 5, "flag_key": "f", "variant": "on"}]
    with patch.object(admin_routes.users, "unapprove_user", return_value={"unapproved": True}), \
         patch.object(admin_routes.allowlist, "approve_allowlist", return_value={"approved": True}), \
         patch.object(admin_routes.allowlist, "approve_allowlist_bulk", return_value={"approved": 1}), \
         patch.object(admin_routes.allowlist, "revoke_allowlist", return_value={"revoked": True}), \
         patch.object(admin_routes, "table", db), \
         patch.object(admin_routes, "_role_slug", return_value="tutor"), \
         patch.object(admin_routes, "log_admin_action"), \
         patch.object(admin_routes, "record_flag_change"), \
         patch.object(admin_llm.ai_plans, "set_plan", return_value={"tier": "free"}), \
         patch.object(admin_llm.ai_plans, "update_tier", return_value=[]), \
         patch.object(admin_llm.ai_plans, "list_tiers", return_value=[]), \
         patch.object(admin_llm.feature_flags, "flag_variant", return_value="off"):
        yield


def _call(client, method, path, body, age_s):
    client.cookies.set("sapling_session", _token_at(int(time.time()) - age_s))
    return client.request(method.upper(), path, json=body)


@pytest.mark.parametrize(("method", "path", "body", "handler"), ROUTES)
def test_a_session_past_the_step_up_window_must_reauthenticate(client, method, path, body, handler):
    """35 minutes old: fine for `require_admin` (3 days), too old for these."""
    resp = _call(client, method, path, body, WINDOW + 5 * 60)
    assert resp.status_code == 401, (handler, resp.text)
    assert resp.json()["detail"]["code"] == "reauth_required"
    assert resp.json()["detail"]["max_session_age_seconds"] == WINDOW


@pytest.mark.parametrize(("method", "path", "body", "handler"), ROUTES)
def test_a_fresh_admin_session_is_let_through(client, handlers_stubbed, method, path, body, handler):
    resp = _call(client, method, path, body, 60)
    assert resp.status_code == 200, (handler, resp.text)


def test_a_non_admin_still_gets_403(client, admin_guard):  # noqa: F811
    admin_guard.select.return_value = []
    resp = _call(client, "patch", "/api/admin/users/user_target/unapprove", None, 60)
    assert resp.status_code == 403
