"""
Unit tests for routes/admin.py

Tests cover:
  - POST   /api/admin/roles              → create_role
  - POST   /api/admin/roles/assign       → assign_role
  - DELETE /api/admin/roles/revoke       → revoke_role
  - POST   /api/admin/achievements       → create_achievement
  - POST   /api/admin/achievements/grant → grant_achievement
  - POST   /api/admin/cosmetics          → create_cosmetic
  - GET    /api/admin/users              → list_users
  - PATCH  /api/admin/users/{id}/approve → approve_user

All DB access and admin auth are mocked.
"""
from datetime import datetime, timedelta, timezone

import pytest
from unittest.mock import MagicMock, patch
from tests.split_patches import patch_admin
from fastapi import HTTPException
from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


def _mock_admin():
    return patch("routes.admin.require_admin", return_value=None)


# ── POST /api/admin/roles ──────────────────────────────────────────────────

class TestCreateRole:
    def test_creates_role(self):
        role_row = {"id": "r1", "name": "VIP", "slug": "vip"}

        with _mock_admin(), patch_admin("table") as t:
            t.return_value.insert.return_value = [role_row]
            r = client.post("/api/admin/roles", json={
                "name": "VIP", "slug": "vip", "color": "#gold",
                "description": "VIP role",
            })

        assert r.status_code == 200
        assert r.json()["role"]["slug"] == "vip"


# ── POST /api/admin/roles/assign ───────────────────────────────────────────

class TestAssignRole:
    def test_assigns_role_to_user(self):
        with _mock_admin(), patch_admin("table") as t:
            t.return_value.insert.return_value = [{}]
            r = client.post("/api/admin/roles/assign", json={
                "user_id": "u1", "role_id": "r1", "granted_by": "admin1",
            })

        assert r.status_code == 200
        assert r.json()["assigned"] is True


# ── DELETE /api/admin/roles/revoke ─────────────────────────────────────────

class TestRevokeRole:
    def test_revokes_role(self):
        with _mock_admin(), patch_admin("table") as t:
            t.return_value.delete.return_value = None
            r = client.request("DELETE", "/api/admin/roles/revoke", json={
                "user_id": "u1", "role_id": "r1",
            })

        assert r.status_code == 200
        assert r.json()["revoked"] is True


# ── POST /api/admin/achievements ───────────────────────────────────────────

class TestCreateAchievement:
    def test_creates_achievement(self):
        ach = {"id": "a1", "name": "First Login", "slug": "first_login"}

        with _mock_admin(), patch_admin("table") as t:
            t.return_value.insert.return_value = [ach]
            r = client.post("/api/admin/achievements", json={
                "name": "First Login", "slug": "first_login",
                "description": "Log in for the first time",
                "category": "general", "rarity": "common",
            })

        assert r.status_code == 200
        assert r.json()["achievement"]["slug"] == "first_login"


# ── POST /api/admin/achievements/grant ─────────────────────────────────────

class TestGrantAchievement:
    def test_grants_achievement_to_user(self):
        def by_name(name):
            m = MagicMock()
            if name == "achievements":
                m.select.return_value = [
                    {"id": "a1", "slug": "live_badge", "status": "live"}
                ]
            elif name == "user_achievements":
                m.select.return_value = []
                m.insert.return_value = [{}]
            return m

        with _mock_admin(), \
             patch_admin("table", side_effect=by_name), \
             patch_admin("check_achievements", return_value=[]):
            r = client.post("/api/admin/achievements/grant", json={
                "user_id": "u1", "achievement_id": "a1",
            })

        assert r.status_code == 200
        assert r.json()["granted"] is True

    def test_pays_the_badge_xp_reward(self):
        """check_achievements pays xp_reward when a badge is earned; the admin
        grant path inserted the row and awarded nothing. `mentor`, `comeback`,
        `secret` and `methuselah` are manual-grant-only, so they paid 0 instead
        of 980 XP and two users with identical badge sets ended up with
        different totals."""
        def by_name(name):
            m = MagicMock()
            if name == "achievements":
                m.select.return_value = [
                    {"id": "a1", "slug": "mentor", "status": "live",
                     "xp_reward": 280}
                ]
            elif name == "user_achievements":
                m.select.return_value = []
                m.insert.return_value = [{}]
            return m

        with _mock_admin(),              patch_admin("table", side_effect=by_name),              patch_admin("check_achievements", return_value=[]),              patch_admin("award_xp_safe") as award:
            r = client.post("/api/admin/achievements/grant", json={
                "user_id": "u1", "achievement_id": "a1",
            })

        assert r.status_code == 200
        award.assert_called_once()
        args, kwargs = award.call_args
        assert args[0] == "u1"
        # Same rule_key + source_id as the earned path, so the shared
        # xp_events idempotency key makes a re-grant a clean no-op instead of
        # a double payout.
        assert args[1] == "achievement_unlocked"
        assert kwargs["amount"] == 280
        assert kwargs["source_type"] == "achievement"
        assert kwargs["source_id"] == "a1"

    def test_unlocks_the_badges_linked_cosmetics(self):
        """The earned path unlocks linked cosmetics; the admin path relied on
        check_achievements("manual_admin_grant") to do it, which cannot:
        _get_user_stat returns a hard-coded 0 for that trigger type and every
        manual_admin_grant trigger in the catalog has a threshold of 1, so the
        `current_value < threshold` skip fires on all of them. `mentor`,
        `comeback`, `secret` and `methuselah` are manual-grant-only, so their
        cosmetics could never be unlocked at all."""
        def by_name(name):
            m = MagicMock()
            if name == "achievements":
                m.select.return_value = [
                    {"id": "a1", "slug": "mentor", "status": "live",
                     "xp_reward": 0}
                ]
            elif name == "user_achievements":
                m.select.return_value = []
                m.insert.return_value = [{}]
            return m

        with _mock_admin(), \
             patch_admin("table", side_effect=by_name), \
             patch_admin("check_achievements", return_value=[]), \
             patch_admin("award_xp_safe"), \
             patch_admin("grant_linked_cosmetics") as cosmetics:
            r = client.post("/api/admin/achievements/grant", json={
                "user_id": "u1", "achievement_id": "a1",
            })

        assert r.status_code == 200
        cosmetics.assert_called_once_with("u1", "a1")

    def test_a_failing_cosmetic_unlock_does_not_fail_the_grant(self):
        """Post-commit side effect: the badge row and its XP are already
        written by the time cosmetics are unlocked."""
        def by_name(name):
            m = MagicMock()
            if name == "achievements":
                m.select.return_value = [
                    {"id": "a1", "slug": "mentor", "status": "live",
                     "xp_reward": 0}
                ]
            elif name == "user_achievements":
                m.select.return_value = []
                m.insert.return_value = [{}]
            return m

        with _mock_admin(), \
             patch_admin("table", side_effect=by_name), \
             patch_admin("check_achievements", return_value=[]), \
             patch_admin("award_xp_safe"), \
             patch_admin("grant_linked_cosmetics",
                   side_effect=RuntimeError("storage down")):
            r = client.post("/api/admin/achievements/grant", json={
                "user_id": "u1", "achievement_id": "a1",
            })

        assert r.status_code == 200
        assert r.json()["granted"] is True

    def test_a_zero_reward_badge_awards_nothing(self):
        def by_name(name):
            m = MagicMock()
            if name == "achievements":
                m.select.return_value = [
                    {"id": "a1", "slug": "b", "status": "live", "xp_reward": 0}
                ]
            elif name == "user_achievements":
                m.select.return_value = []
                m.insert.return_value = [{}]
            return m

        with _mock_admin(),              patch_admin("table", side_effect=by_name),              patch_admin("check_achievements", return_value=[]),              patch_admin("award_xp_safe") as award:
            r = client.post("/api/admin/achievements/grant", json={
                "user_id": "u1", "achievement_id": "a1",
            })

        assert r.status_code == 200
        award.assert_not_called()

    def test_409_if_already_earned(self):
        def by_name(name):
            m = MagicMock()
            if name == "achievements":
                m.select.return_value = [
                    {"id": "a1", "slug": "live_badge", "status": "live"}
                ]
            elif name == "user_achievements":
                m.select.return_value = [{"achievement_id": "a1"}]
            return m

        with _mock_admin(), patch_admin("table", side_effect=by_name):
            r = client.post("/api/admin/achievements/grant", json={
                "user_id": "u1", "achievement_id": "a1",
            })

        assert r.status_code == 409

    def test_404_if_achievement_missing(self):
        def by_name(name):
            m = MagicMock()
            if name == "achievements":
                m.select.return_value = []
            return m

        with _mock_admin(), patch_admin("table", side_effect=by_name) as t:
            r = client.post("/api/admin/achievements/grant", json={
                "user_id": "u1", "achievement_id": "missing",
            })

        assert r.status_code == 404
        # A missing achievement must never reach the user_achievements table
        # at all -- not just fail to insert, but never even be queried.
        called_names = [c.args[0] for c in t.call_args_list]
        assert "user_achievements" not in called_names

    def test_409_if_achievement_is_draft(self):
        def by_name(name):
            m = MagicMock()
            if name == "achievements":
                m.select.return_value = [
                    {"id": "a1", "slug": "secret_badge", "status": "draft"}
                ]
            return m

        with _mock_admin(), patch_admin("table", side_effect=by_name) as t:
            r = client.post("/api/admin/achievements/grant", json={
                "user_id": "u1", "achievement_id": "a1",
            })

        assert r.status_code == 409
        detail = r.json()["detail"]
        assert "secret_badge" in detail
        assert "draft" in detail.lower()
        assert "publish" in detail.lower()
        # A draft achievement must never be written to user_achievements,
        # even transiently -- the 409 must come from a gate, not a rollback.
        called_names = [c.args[0] for c in t.call_args_list]
        assert "user_achievements" not in called_names

    def test_grants_when_achievement_is_live(self):
        def by_name(name):
            m = MagicMock()
            if name == "achievements":
                m.select.return_value = [
                    {"id": "a1", "slug": "live_badge", "status": "live"}
                ]
            elif name == "user_achievements":
                m.select.return_value = []
                m.insert.return_value = [{}]
            return m

        with _mock_admin(), \
             patch_admin("table", side_effect=by_name), \
             patch_admin("check_achievements", return_value=[]):
            r = client.post("/api/admin/achievements/grant", json={
                "user_id": "u1", "achievement_id": "a1",
            })

        assert r.status_code == 200
        assert r.json()["granted"] is True


# ── POST /api/admin/cosmetics ──────────────────────────────────────────────

class TestCreateCosmetic:
    def test_creates_cosmetic(self):
        cos = {"id": "c1", "name": "Gold Frame", "slug": "gold_frame"}

        with _mock_admin(), patch_admin("table") as t:
            t.return_value.insert.return_value = [cos]
            r = client.post("/api/admin/cosmetics", json={
                "type": "avatar_frame", "name": "Gold Frame", "slug": "gold_frame",
                "rarity": "rare",
            })

        assert r.status_code == 200
        assert r.json()["cosmetic"]["slug"] == "gold_frame"


# ── GET /api/admin/users ───────────────────────────────────────────────────

class TestListUsersPaginated:
    def test_passes_query_and_page_through(self):
        with _mock_admin(), patch("routes.admin.paginate_users") as p:
            p.return_value = {"users": [], "total": 17, "page": 2, "page_size": 25}
            r = client.get("/api/admin/users?q=alice&page=2&page_size=25")
        assert r.status_code == 200
        assert r.json() == {"users": [], "total": 17, "page": 2, "page_size": 25}
        p.assert_called_once_with(q="alice", page=2, page_size=25)

    def test_defaults_when_params_missing(self):
        with _mock_admin(), patch("routes.admin.paginate_users") as p:
            p.return_value = {"users": [], "total": 0, "page": 1, "page_size": 50}
            r = client.get("/api/admin/users")
        assert r.status_code == 200
        assert r.json() == {"users": [], "total": 0, "page": 1, "page_size": 50}
        p.assert_called_once_with(q=None, page=1, page_size=50)


# ── PATCH /api/admin/users/{id}/approve ────────────────────────────────────

# ── GET /api/admin/roles ───────────────────────────────────────────────────

class TestListRoles:
    def test_returns_roles_sorted(self):
        rows = [{"id": "r1", "name": "Admin", "slug": "admin", "display_priority": 100}]
        with _mock_admin(), patch_admin("table") as t:
            t.return_value.select.return_value = rows
            r = client.get("/api/admin/roles")
        assert r.status_code == 200
        assert r.json() == {"roles": rows}

    def test_empty_list(self):
        with _mock_admin(), patch_admin("table") as t:
            t.return_value.select.return_value = []
            r = client.get("/api/admin/roles")
        assert r.status_code == 200
        assert r.json() == {"roles": []}


# ── GET /api/admin/achievements ────────────────────────────────────────────

class TestListAchievements:
    def test_returns_achievements(self):
        rows = [{"id": "a1", "name": "First", "slug": "first", "category": "milestone", "rarity": "common", "is_secret": False}]
        with _mock_admin(), patch_admin("table") as t:
            t.return_value.select.return_value = rows
            r = client.get("/api/admin/achievements")
        assert r.status_code == 200
        assert r.json() == {"achievements": rows}


# ── GET /api/admin/cosmetics ───────────────────────────────────────────────

class TestListCosmetics:
    def test_returns_cosmetics(self):
        rows = [{"id": "c1", "type": "avatar_frame", "name": "Gold Frame", "slug": "gold", "rarity": "rare"}]
        with _mock_admin(), patch_admin("table") as t:
            t.return_value.select.return_value = rows
            r = client.get("/api/admin/cosmetics")
        assert r.status_code == 200
        assert r.json() == {"cosmetics": rows}


# ── PATCH /api/admin/users/{id}/unapprove ──────────────────────────────────

class TestUnapproveUser:
    def test_unapproves_user(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="admin1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.update.return_value = [{}]
            r = client.patch("/api/admin/users/u1/unapprove?user_id=admin1")
        assert r.status_code == 200
        assert r.json()["unapproved"] is True
        audit.assert_called_once()
        assert audit.call_args.kwargs["action"] == "user.unapprove"
        assert audit.call_args.kwargs["target_id"] == "u1"
        assert audit.call_args.kwargs["actor_id"] == "admin1"

    def test_cannot_unapprove_self(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"):
            r = client.patch("/api/admin/users/u1/unapprove?user_id=u1")
        assert r.status_code == 409
        assert "your own access" in r.json()["detail"].lower()
        t.return_value.update.assert_not_called()

    def test_removed_user_goes_back_on_the_waitlist(self):
        from services.encryption import encrypt
        tables: dict = {}

        def by_name(name):
            if name not in tables:
                m = MagicMock()
                m.select.return_value = []
                m.update.return_value = [{"id": "u1", "email": encrypt("ada@bu.edu")}] if name == "users" else []
                tables[name] = m
            return tables[name]

        with _mock_admin(), patch_admin("table", side_effect=by_name), \
             patch("services.auth.waitlist.table", side_effect=by_name), \
             patch("routes.admin.get_session_user_id", return_value="admin1"), \
             patch_admin("log_admin_action"):
            r = client.patch("/api/admin/users/u1/unapprove")
        assert r.status_code == 200
        # The open-access mark goes too, so the removal holds through an open
        # gate (docs/design/open-access-gate.md).
        assert tables["users"].update.call_args.args[0] == {
            "is_approved": False, "open_access_at": None}
        upsert = tables["newsletter_emails"].upsert.call_args
        # #757: the entry keeps the account link, so approving it again
        # can let this account straight back in.
        assert upsert.args[0] == {"email": "ada@bu.edu", "joined_user_id": "u1"}

    def test_removed_user_already_listed_is_reset_to_signup(self):
        from services.encryption import encrypt
        tables: dict = {}

        def by_name(name):
            if name not in tables:
                m = MagicMock()
                m.select.return_value = (
                    [{"id": "w9", "email": "Ada@bu.edu", "approved_at": "t", "joined_at": "t"}]
                    if name == "newsletter_emails" else []
                )
                m.update.return_value = [{"id": "u1", "email": encrypt("ada@bu.edu")}] if name == "users" else []
                tables[name] = m
            return tables[name]

        with _mock_admin(), patch_admin("table", side_effect=by_name), \
             patch("services.auth.waitlist.table", side_effect=by_name), \
             patch("routes.admin.get_session_user_id", return_value="admin1"), \
             patch_admin("log_admin_action"):
            client.patch("/api/admin/users/u1/unapprove")
        update = tables["newsletter_emails"].update.call_args
        assert update.args[0] == {"approved_at": None, "joined_at": None, "joined_user_id": "u1"}
        assert update.kwargs["filters"] == {"id": "in.(w9)"}
        tables["newsletter_emails"].upsert.assert_not_called()


class TestAssignRoleIdempotent:
    def test_reassign_same_role_returns_200(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="admin1"), \
             patch_admin("log_admin_action"):
            t.return_value.upsert.return_value = [{}]
            r = client.post("/api/admin/roles/assign", json={
                "user_id": "u1", "role_id": "r1", "granted_by": "admin1",
            })
        assert r.status_code == 200
        assert r.json()["assigned"] is True
        # Must use upsert, not insert.
        assert t.return_value.upsert.called
        assert not t.return_value.insert.called

    def test_granted_by_defaults_to_session_user(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="admin1"), \
             patch_admin("log_admin_action"):
            t.return_value.upsert.return_value = [{}]
            r = client.post("/api/admin/roles/assign", json={
                "user_id": "u1", "role_id": "r1",
            })
        assert r.status_code == 200
        upsert_payload = t.return_value.upsert.call_args.args[0]
        assert upsert_payload["granted_by"] == "admin1"


class TestRevokeRoleSelfProtection:
    def test_cannot_revoke_own_admin(self):
        def by_name(name):
            m = MagicMock()
            if name == "roles":
                m.select.return_value = [{"id": "rA", "slug": "admin"}]
            elif name == "user_roles":
                m.select.return_value = []
            return m

        with patch("routes.admin.get_session_user_id", return_value="u1"), \
             _mock_admin(), \
             patch_admin("table", side_effect=by_name):
            r = client.request("DELETE", "/api/admin/roles/revoke",
                               json={"user_id": "u1", "role_id": "rA"})
        assert r.status_code == 409
        assert "own admin" in r.json()["detail"].lower()

    def test_cannot_revoke_last_admin(self):
        def by_name(name):
            m = MagicMock()
            if name == "roles":
                m.select.return_value = [{"id": "rA", "slug": "admin"}]
            elif name == "user_roles":
                m.select.return_value = [{"user_id": "u2"}]
            return m

        with patch("routes.admin.get_session_user_id", return_value="u1"), \
             _mock_admin(), \
             patch_admin("table", side_effect=by_name):
            r = client.request("DELETE", "/api/admin/roles/revoke",
                               json={"user_id": "u2", "role_id": "rA"})
        assert r.status_code == 409
        assert "last admin" in r.json()["detail"].lower()

    def test_revoke_non_admin_role_succeeds(self):
        def by_name(name):
            m = MagicMock()
            if name == "roles":
                m.select.return_value = [{"id": "rB", "slug": "verified"}]
            return m

        with patch("routes.admin.get_session_user_id", return_value="u1"), \
             _mock_admin(), \
             patch_admin("table", side_effect=by_name), \
             patch_admin("log_admin_action"):
            r = client.request("DELETE", "/api/admin/roles/revoke",
                               json={"user_id": "u2", "role_id": "rB"})
        assert r.status_code == 200
        assert r.json()["revoked"] is True


class TestDeleteRoleProtection:
    def test_cannot_delete_admin_role(self):
        def by_name(name):
            m = MagicMock()
            m.select.return_value = [{"id": "rA", "slug": "admin"}]
            return m

        with _mock_admin(), \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("table", side_effect=by_name):
            r = client.delete("/api/admin/roles/rA")
        assert r.status_code == 409
        assert "admin role" in r.json()["detail"].lower()

    def test_delete_non_admin_role_succeeds(self):
        def by_name(name):
            m = MagicMock()
            m.select.return_value = [{"id": "rB", "slug": "verified"}]
            return m

        with _mock_admin(), \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("table", side_effect=by_name), \
             patch_admin("log_admin_action"):
            r = client.delete("/api/admin/roles/rB")
        assert r.status_code == 200
        assert r.json()["deleted"] is True


class TestRoleCreateUpdateAudits:
    def test_create_logs_audit(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.insert.return_value = [{"id": "rZ"}]
            r = client.post("/api/admin/roles", json={
                "name": "Z", "slug": "z", "color": "#fff",
            })
        assert r.status_code == 200
        assert audit.call_args.kwargs["action"] == "role.create"

    def test_update_logs_audit(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.update.return_value = [{}]
            r = client.patch("/api/admin/roles/rA", json={"color": "#000"})
        assert r.status_code == 200
        assert audit.call_args.kwargs["action"] == "role.update"


class TestTriggers:
    def test_list_returns_triggers_for_achievement(self):
        rows = [{"id": "t1", "achievement_id": "a1", "trigger_type": "login_streak", "trigger_threshold": 7}]
        with _mock_admin(), patch_admin("table") as t:
            t.return_value.select.return_value = rows
            r = client.get("/api/admin/achievements/a1/triggers")
        assert r.status_code == 200
        assert r.json() == {"triggers": rows}

    def test_update_trigger(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.update.return_value = [{}]
            r = client.patch("/api/admin/achievements/triggers/t1",
                             json={"trigger_threshold": 14})
        assert r.status_code == 200
        assert r.json()["updated"] is True
        assert audit.call_args.kwargs["action"] == "trigger.update"

    @pytest.mark.parametrize("threshold", [-1, -500, 2**31])
    def test_a_threshold_the_column_refuses_is_a_422_and_unwritten(self, threshold):
        """achievement_triggers_trigger_threshold_check (>= 0) on an INT
        column: a value Postgres would refuse never reaches it."""
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            created = client.post("/api/admin/achievements/triggers", json={
                "achievement_id": "a1", "trigger_type": "login_streak", "trigger_threshold": threshold,
            })
            updated = client.patch("/api/admin/achievements/triggers/t1",
                                   json={"trigger_threshold": threshold})
        assert (created.status_code, updated.status_code) == (422, 422)
        t.return_value.insert.assert_not_called()
        t.return_value.update.assert_not_called()
        audit.assert_not_called()

    @pytest.mark.parametrize("threshold", [0, 1, 2**31 - 1])
    def test_a_threshold_from_zero_up_is_written(self, threshold):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action"):
            t.return_value.insert.return_value = [{"id": "t1"}]
            t.return_value.update.return_value = [{}]
            created = client.post("/api/admin/achievements/triggers", json={
                "achievement_id": "a1", "trigger_type": "login_streak", "trigger_threshold": threshold,
            })
            updated = client.patch("/api/admin/achievements/triggers/t1",
                                   json={"trigger_threshold": threshold})
        assert (created.status_code, updated.status_code) == (200, 200)
        assert t.return_value.insert.call_args.args[0]["trigger_threshold"] == threshold
        assert t.return_value.update.call_args.args[0] == {"trigger_threshold": threshold}

    def test_update_trigger_rejects_empty(self):
        with _mock_admin(), patch("routes.admin.get_session_user_id", return_value="u1"):
            r = client.patch("/api/admin/achievements/triggers/t1", json={})
        assert r.status_code == 400

    def test_delete_trigger(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.delete.return_value = [{}]
            r = client.delete("/api/admin/achievements/triggers/t1")
        assert r.status_code == 200
        assert r.json()["deleted"] is True
        assert audit.call_args.kwargs["action"] == "trigger.delete"


class TestAchievementCosmeticLinks:
    def test_list_links(self):
        rows = [{"achievement_id": "a1", "cosmetic_id": "c1"}]
        with _mock_admin(), patch_admin("table") as t:
            t.return_value.select.return_value = rows
            r = client.get("/api/admin/achievements/a1/cosmetics")
        assert r.status_code == 200
        assert r.json() == {"links": rows}

    def test_link(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.upsert.return_value = [{"achievement_id": "a1", "cosmetic_id": "c1"}]
            r = client.post("/api/admin/achievements/cosmetics",
                            json={"achievement_id": "a1", "cosmetic_id": "c1"})
        assert r.status_code == 200
        assert r.json()["linked"] is True
        assert audit.call_args.kwargs["action"] == "achievement_cosmetic.link"

    def test_unlink(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.delete.return_value = [{}]
            r = client.request("DELETE", "/api/admin/achievements/cosmetics",
                               json={"achievement_id": "a1", "cosmetic_id": "c1"})
        assert r.status_code == 200
        assert r.json()["unlinked"] is True
        assert audit.call_args.kwargs["action"] == "achievement_cosmetic.unlink"


class TestAchievementAudits:
    def test_create_logs_audit(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.insert.return_value = [{"id": "a9"}]
            r = client.post("/api/admin/achievements", json={
                "name": "Z", "slug": "z", "category": "milestone", "rarity": "common",
            })
        assert r.status_code == 200
        assert audit.call_args.kwargs["action"] == "achievement.create"

    def test_update_logs_audit(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.update.return_value = [{}]
            r = client.patch("/api/admin/achievements/a1", json={"name": "Z2"})
        assert r.status_code == 200
        assert audit.call_args.kwargs["action"] == "achievement.update"

    @pytest.mark.parametrize("bad", ["published", "LIVE", "", None, 1])
    def test_an_invalid_status_is_a_422_not_a_check_violation(self, bad):
        """#767: any status used to reach the achievements_status_check
        constraint and come back as a 500."""
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            r = client.patch("/api/admin/achievements/a1", json={"status": bad})
        assert r.status_code == 422
        t.return_value.update.assert_not_called()
        audit.assert_not_called()

    @pytest.mark.parametrize("status", ["draft", "live"])
    def test_a_valid_status_is_written(self, status):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action"):
            t.return_value.update.return_value = [{}]
            r = client.patch("/api/admin/achievements/a1", json={"status": status})
        assert r.status_code == 200
        assert t.return_value.update.call_args[0][0] == {"status": status}

    def test_unpublishing_does_not_touch_existing_grants(self):
        """live → draft hides the badge; it does not revoke user_achievements."""
        touched = []
        with _mock_admin(), \
             patch_admin("table", side_effect=lambda n: touched.append(n) or MagicMock()), \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action"):
            r = client.patch("/api/admin/achievements/a1", json={"status": "draft"})
        assert r.status_code == 200
        assert touched == ["achievements"]

    def test_delete_logs_audit(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.delete.return_value = [{}]
            r = client.delete("/api/admin/achievements/a1")
        assert r.status_code == 200
        assert audit.call_args.kwargs["action"] == "achievement.delete"

    def test_grant_logs_audit(self):
        def by_name(name):
            m = MagicMock()
            if name == "achievements":
                m.select.return_value = [
                    {"id": "a1", "slug": "live_badge", "status": "live"}
                ]
            elif name == "user_achievements":
                m.select.return_value = []
                m.insert.return_value = [{}]
            return m

        with _mock_admin(), patch_admin("table", side_effect=by_name), \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit, \
             patch_admin("check_achievements", return_value=[]):
            r = client.post("/api/admin/achievements/grant", json={
                "user_id": "u2", "achievement_id": "a1",
            })
        assert r.status_code == 200
        assert audit.call_args.kwargs["action"] == "achievement.grant"

    def test_create_trigger_logs_audit(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.insert.return_value = [{"id": "t1"}]
            r = client.post("/api/admin/achievements/triggers", json={
                "achievement_id": "a1", "trigger_type": "login_streak", "trigger_threshold": 7,
            })
        assert r.status_code == 200
        assert audit.call_args.kwargs["action"] == "trigger.create"


class TestRoleCosmeticLinks:
    def test_list_links_for_role(self):
        rows = [{"role_id": "rA", "cosmetic_id": "c1"}]
        with _mock_admin(), patch_admin("table") as t:
            t.return_value.select.return_value = rows
            r = client.get("/api/admin/roles/rA/cosmetics")
        assert r.status_code == 200
        assert r.json() == {"links": rows}

    def test_link(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.upsert.return_value = [{"role_id": "rA", "cosmetic_id": "c1"}]
            r = client.post("/api/admin/roles/cosmetics",
                            json={"role_id": "rA", "cosmetic_id": "c1"})
        assert r.status_code == 200
        assert r.json()["linked"] is True
        assert audit.call_args.kwargs["action"] == "role_cosmetic.link"

    def test_unlink(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.delete.return_value = [{}]
            r = client.request("DELETE", "/api/admin/roles/cosmetics",
                               json={"role_id": "rA", "cosmetic_id": "c1"})
        assert r.status_code == 200
        assert r.json()["unlinked"] is True
        assert audit.call_args.kwargs["action"] == "role_cosmetic.unlink"


class TestCosmeticAudits:
    def test_create_logs_audit(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.insert.return_value = [{"id": "c9"}]
            r = client.post("/api/admin/cosmetics", json={
                "type": "avatar_frame", "name": "Z", "slug": "z", "rarity": "common",
            })
        assert r.status_code == 200
        assert audit.call_args.kwargs["action"] == "cosmetic.create"

    def test_update_logs_audit(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.update.return_value = [{}]
            r = client.patch("/api/admin/cosmetics/c1", json={"name": "Z2"})
        assert r.status_code == 200
        assert audit.call_args.kwargs["action"] == "cosmetic.update"

    def test_delete_logs_audit(self):
        with _mock_admin(), patch_admin("table") as t, \
             patch("routes.admin.get_session_user_id", return_value="u1"), \
             patch_admin("log_admin_action") as audit:
            t.return_value.delete.return_value = [{}]
            r = client.delete("/api/admin/cosmetics/c1")
        assert r.status_code == 200
        assert audit.call_args.kwargs["action"] == "cosmetic.delete"


class TestListAllowlist:
    """#130: GET /api/admin/allowlist — the listing route the admin portal's
    adminListAllowlist() calls (frontend/src/lib/api.ts) was never written;
    approve/revoke existed without a way to read the list back."""

    def test_admin_gets_list_newest_first(self):
        rows = [
            {"id": "e2", "email": "b@x.co", "created_at": "2026-05-02T00:00:00Z",
             "approved_at": None},
            {"id": "e1", "email": "a@x.co", "created_at": "2026-05-01T00:00:00Z",
             "approved_at": "2026-05-03T00:00:00Z"},
        ]
        with _mock_admin(), patch_admin("table") as t:
            # Paged read (db.connection.page_all) — the waitlist can pass max_rows.
            t.return_value.select_with_count.return_value = (rows, len(rows))
            t.return_value.select.return_value = []  # no email_sends yet
            r = client.get("/api/admin/allowlist")
        assert r.status_code == 200
        # invite_status is null until a "you're in" send exists for the row;
        # neither row links an open-access account, and x.co is not BU.
        assert r.json() == {"emails": [
            {**row, "invite_status": None, "open_access": False, "school_email": False}
            for row in rows]}
        assert t.call_args_list[0].args == ("newsletter_emails",)
        call = t.return_value.select_with_count.call_args
        columns = call.args[0] if call.args else call.kwargs["columns"]
        # Shape matches the frontend AllowlistEmail type (types.ts).
        assert {c.strip() for c in columns.split(",")} == {
            "id", "email", "created_at", "approved_at", "joined_at", "joined_user_id",
        }
        assert call.kwargs.get("order", "").startswith("created_at.desc")

    def test_empty_table_returns_empty_list(self):
        with _mock_admin(), patch_admin("table") as t:
            t.return_value.select_with_count.return_value = ([], 0)
            r = client.get("/api/admin/allowlist")
        assert r.status_code == 200
        assert r.json() == {"emails": []}

    def test_non_admin_gets_403(self):
        with patch(
            "routes.admin.require_admin",
            side_effect=HTTPException(status_code=403, detail="Admin access required"),
        ), patch_admin("table") as t:
            r = client.get("/api/admin/allowlist")
        assert r.status_code == 403
        t.assert_not_called()


def _waitlist_tables(waitlist=None, *, users_update=None):
    """Per-name table fakes, shared by routes.admin and routes.auth (the
    case-insensitive waitlist lookup lives in auth)."""
    made: dict = {}

    def factory(name):
        if name not in made:
            m = MagicMock(name=f"table:{name}")
            m.select.return_value = []
            m.select_with_count.return_value = ([], 0)
            m.update.return_value = []
            m.upsert.return_value = []
            made[name] = m
        return made[name]

    factory("newsletter_emails").select.return_value = list(waitlist or [])
    factory("newsletter_emails").select_with_count.return_value = (list(waitlist or []), len(waitlist or []))
    factory("newsletter_emails").update.return_value = list(waitlist or [])[:1]
    if users_update is not None:
        factory("users").update.return_value = users_update
    return factory, made


def _allowlist_call(factory, path, json, actor="admin1"):
    with _mock_admin(), patch_admin("table", side_effect=factory), \
         patch("services.auth.waitlist.table", side_effect=factory), \
         patch("routes.admin.get_session_user_id", return_value=actor), \
         patch("services.admin.allowlist.email_service.queue_waitlist_approved") as queued, \
         patch_admin("log_admin_action") as audit:
        r = client.post(path, json=json)
    return r, audit, queued


class TestAllowlistAudits:
    def test_approve_logs_audit(self):
        factory, _ = _waitlist_tables()
        r, audit, _ = _allowlist_call(factory, "/api/admin/allowlist/approve", {"email": "A@B.co"})
        assert r.status_code == 200
        assert audit.call_args.kwargs["action"] == "allowlist.approve"
        # #757: the audit names the normalised address, as the bulk path does.
        assert audit.call_args.kwargs["payload"]["email"] == "a@b.co"

    def test_revoke_logs_audit(self):
        factory, _ = _waitlist_tables([{"id": "w1", "email": "a@b.co", "approved_at": "t"}])
        r, audit, _ = _allowlist_call(factory, "/api/admin/allowlist/revoke", {"email": "A@B.co"})
        assert r.status_code == 200
        assert audit.call_args.kwargs["action"] == "allowlist.revoke"
        assert r.json() == {"email": {"id": "w1", "email": "a@b.co", "approved_at": "t"}}

    def test_revoke_404_does_not_audit(self):
        factory, made = _waitlist_tables([])
        r, audit, _ = _allowlist_call(factory, "/api/admin/allowlist/revoke", {"email": "missing@b.co"})
        assert r.status_code == 404
        audit.assert_not_called()
        made["newsletter_emails"].update.assert_not_called()


class TestAllowlistStateConsistency:
    """#757: single approve and revoke follow the bulk path's rules —
    normalised email, every case twin, no re-stamped approval — and both reach
    the account itself instead of waiting for its next sign-in."""

    def test_approve_rejects_a_malformed_address(self):
        factory, made = _waitlist_tables()
        r, _, _ = _allowlist_call(factory, "/api/admin/allowlist/approve", {"email": "not an email"})
        assert r.status_code == 422
        assert "newsletter_emails" not in made or not made["newsletter_emails"].upsert.called

    def test_approve_of_an_existing_twin_neither_twins_nor_restamps(self):
        factory, made = _waitlist_tables([
            {"id": "w1", "email": "Ada@BU.edu", "approved_at": "2026-01-01T00:00:00Z"},
        ])
        r, _, queued = _allowlist_call(factory, "/api/admin/allowlist/approve", {"email": " ada@bu.edu"})
        assert r.status_code == 200
        nl = made["newsletter_emails"]
        nl.upsert.assert_not_called()  # no lowercased twin
        assert not any("approved_at" in c.args[0] for c in nl.update.call_args_list)  # no re-stamp
        # The "you're in" email goes to the stored spelling.
        assert queued.call_args.args[1] == "Ada@BU.edu"

    def test_approve_stamps_only_unapproved_twins(self):
        factory, made = _waitlist_tables([
            {"id": "w1", "email": "Ada@BU.edu", "approved_at": None},
            {"id": "w2", "email": "ada@bu.edu", "approved_at": None},
        ])
        _allowlist_call(factory, "/api/admin/allowlist/approve", {"email": "ADA@bu.edu"})
        (stamp,) = [c for c in made["newsletter_emails"].update.call_args_list if "approved_at" in c.args[0]]
        assert stamp.kwargs["filters"] == {"id": "in.(w1,w2)", "approved_at": "is.null"}

    def test_approve_of_a_new_address_inserts_it_normalised_without_overwriting(self):
        factory, made = _waitlist_tables([])
        _allowlist_call(factory, "/api/admin/allowlist/approve", {"email": "New@BU.edu "})
        ins = made["newsletter_emails"].upsert.call_args
        assert [row["email"] for row in ins.args[0]] == ["new@bu.edu"]
        assert ins.kwargs == {"on_conflict": "email", "ignore_duplicates": True}

    def test_approve_lets_an_existing_account_in_at_once(self):
        factory, made = _waitlist_tables([
            {"id": "w1", "email": "ada@bu.edu", "approved_at": None, "joined_user_id": "user_1"},
        ])
        r, _, _ = _allowlist_call(factory, "/api/admin/allowlist/approve", {"email": "ada@bu.edu"})
        assert r.status_code == 200
        users_update = made["users"].update.call_args
        assert users_update.args[0] == {"is_approved": True}
        assert users_update.kwargs["filters"] == {"id": 'in.("user_1")'}
        joined = [c for c in made["newsletter_emails"].update.call_args_list if "joined_at" in c.args[0]]
        assert joined and joined[0].kwargs["filters"] == {"id": "in.(w1)", "joined_at": "is.null"}

    def test_approve_without_a_linked_account_touches_no_users(self):
        factory, made = _waitlist_tables([{"id": "w1", "email": "ada@bu.edu", "approved_at": None}])
        _allowlist_call(factory, "/api/admin/allowlist/approve", {"email": "ada@bu.edu"})
        assert "users" not in made

    def test_bulk_approve_lets_existing_accounts_in_at_once(self):
        factory, made = _waitlist_tables([
            {"id": "w1", "email": "ada@bu.edu", "approved_at": None, "joined_user_id": "user_1"},
            {"id": "w2", "email": "bo@bu.edu", "approved_at": None},
        ])
        r, _, _ = _allowlist_call(
            factory, "/api/admin/allowlist/approve-bulk", {"emails": ["ada@bu.edu", "bo@bu.edu"]},
        )
        assert r.status_code == 200, r.text
        (users_update,) = made["users"].update.call_args_list
        assert users_update.args[0] == {"is_approved": True}
        assert users_update.kwargs["filters"] == {"id": 'in.("user_1")'}

    def test_revoke_reaches_every_case_twin(self):
        """Sign-in reads the APPROVED twin; an exact-case revoke of the other
        spelling used to leave it approved."""
        factory, made = _waitlist_tables([
            {"id": "w1", "email": "Ada@bu.edu", "approved_at": None},
            {"id": "w2", "email": "ada@bu.edu", "approved_at": "t", "joined_at": "t"},
        ])
        r, _, _ = _allowlist_call(factory, "/api/admin/allowlist/revoke", {"email": "Ada@bu.edu"})
        assert r.status_code == 200
        (upd,) = made["newsletter_emails"].update.call_args_list
        assert upd.kwargs["filters"] == {"id": "in.(w2,w1)"}

    def test_revoke_clears_joined_and_removes_the_accounts_access(self):
        factory, made = _waitlist_tables([
            {"id": "w1", "email": "ada@bu.edu", "approved_at": "t", "joined_at": "t",
             "joined_user_id": "user_1"},
        ])
        r, audit, _ = _allowlist_call(factory, "/api/admin/allowlist/revoke", {"email": "ada@bu.edu"})
        assert r.status_code == 200
        (upd,) = made["newsletter_emails"].update.call_args_list
        # No "joined but not approved" row; the account link is kept so a
        # re-approve (or a retried revoke) can still reach the account.
        assert upd.args[0] == {"approved_at": None, "joined_at": None}
        users_update = made["users"].update.call_args
        assert users_update.args[0] == {"is_approved": False, "open_access_at": None}
        assert users_update.kwargs["filters"] == {"id": 'in.("user_1")'}
        assert audit.call_args.kwargs["payload"]["user_ids"] == ["user_1"]

    def test_revoke_writes_the_waitlist_before_the_account(self):
        """A failed account write must be retryable by repeating the revoke,
        not undone by the student's next sign-in reading an approved row."""
        factory, made = _waitlist_tables([
            {"id": "w1", "email": "ada@bu.edu", "approved_at": "t", "joined_user_id": "user_1"},
        ])
        order = []
        made["newsletter_emails"].update.side_effect = lambda *a, **k: order.append("waitlist") or [{"id": "w1"}]
        factory("users").update.side_effect = lambda *a, **k: order.append("users") or []
        _allowlist_call(factory, "/api/admin/allowlist/revoke", {"email": "ada@bu.edu"})
        assert order == ["waitlist", "users"]

    def test_admin_cannot_revoke_their_own_access(self):
        factory, made = _waitlist_tables([
            {"id": "w1", "email": "me@bu.edu", "approved_at": "t", "joined_user_id": "admin1"},
        ])
        r, audit, _ = _allowlist_call(
            factory, "/api/admin/allowlist/revoke", {"email": "me@bu.edu"}, actor="admin1",
        )
        assert r.status_code == 409
        made["newsletter_emails"].update.assert_not_called()
        audit.assert_not_called()


class TestAuditLogRead:
    def test_returns_paginated_audit_with_filters(self):
        rows = [
            {"id": "1", "actor_id": "admin1", "action": "user.approve",
             "target_type": "user", "target_id": "u1", "payload": {},
             "created_at": "2026-05-04T00:00:00Z"},
        ]
        with _mock_admin(), patch_admin("table") as t:
            t.return_value.select_with_count.return_value = (rows, 1)
            r = client.get("/api/admin/audit?action=user.approve&page=1&page_size=10")
        assert r.status_code == 200
        body = r.json()
        assert body["entries"] == rows
        assert body["total"] == 1
        assert body["page"] == 1
        assert body["page_size"] == 10

    def test_caps_page_size(self):
        with _mock_admin(), patch_admin("table") as t:
            t.return_value.select_with_count.return_value = ([], 0)
            r = client.get("/api/admin/audit?page_size=9999")
        assert r.status_code == 200
        assert r.json()["page_size"] == 200


# ── GET /api/admin/feedback + /api/admin/issue-reports (#520) ──────────────

class TestAdminFeedbackReads:
    def test_list_feedback_decrypts_and_names(self):
        from services.encryption import encrypt
        rows = [{
            "id": "fb1", "user_id": "u1", "type": "global", "rating": 4,
            "selected_options": ["tutor"], "comment": encrypt("wrong lecture"),
            "session_id": None, "topic": encrypt("chat"),
            "created_at": "2026-08-05T00:00:00Z",
        }]
        with _mock_admin(), patch_admin("table") as t, \
             patch_admin("get_display_names", return_value={"u1": "Rich Active"}):
            t.return_value.select.return_value = rows
            r = client.get("/api/admin/feedback")
        assert r.status_code == 200
        entry = r.json()["feedback"][0]
        assert entry["comment"] == "wrong lecture"
        assert entry["topic"] == "chat"
        assert entry["user_name"] == "Rich Active"
        assert entry["rating"] == 4

    def test_list_feedback_tolerates_legacy_plaintext_rows(self):
        rows = [{
            "id": "fb0", "user_id": "u1", "type": "global", "rating": 2,
            "selected_options": [], "comment": "pre-backfill plaintext",
            "session_id": None, "topic": None, "created_at": "2026-08-01T00:00:00Z",
        }]
        with _mock_admin(), patch_admin("table") as t, \
             patch_admin("get_display_names", return_value={}):
            t.return_value.select.return_value = rows
            r = client.get("/api/admin/feedback")
        assert r.status_code == 200
        assert r.json()["feedback"][0]["comment"] == "pre-backfill plaintext"

    def test_list_issue_reports_decrypts(self):
        from services.encryption import encrypt
        rows = [{
            "id": "ir1", "user_id": "u1", "topic": encrypt("upload stuck"),
            "description": encrypt("spins forever"),
            "screenshot_urls": ["u1/a.png"], "created_at": "2026-08-05T00:00:00Z",
        }]
        with _mock_admin(), patch_admin("table") as t, \
             patch_admin("get_display_names", return_value={"u1": "Rich Active"}):
            t.return_value.select.return_value = rows
            r = client.get("/api/admin/issue-reports")
        assert r.status_code == 200
        rep = r.json()["reports"][0]
        assert rep["topic"] == "upload stuck"
        assert rep["description"] == "spins forever"
        assert rep["screenshot_urls"] == ["u1/a.png"]

    def test_feedback_requires_admin(self):
        with patch("routes.admin.require_admin",
                   side_effect=HTTPException(status_code=403, detail="nope")):
            assert client.get("/api/admin/feedback").status_code == 403
            assert client.get("/api/admin/issue-reports").status_code == 403


class TestAnalyticsOverview:
    def test_returns_totals_and_series(self):
        # Seed signup dates relative to "now" so they always land inside the
        # route's rolling 30-day window (admin.py builds signups_by_day for the
        # last 30 days). A previously hardcoded 2026-05-01 fell out of that
        # window as time passed, rotting this test. The 3-/2-day offsets keep
        # margin from both window edges and the UTC midnight boundary.
        signup_day = (datetime.now(timezone.utc) - timedelta(days=3)).date()
        pending_day = (datetime.now(timezone.utc) - timedelta(days=2)).date()
        signup_iso = f"{signup_day.isoformat()}T00:00:00Z"
        pending_iso = f"{pending_day.isoformat()}T00:00:00Z"
        users = [
            {"id": "u1", "is_approved": True,  "created_at": signup_iso},
            {"id": "u2", "is_approved": True,  "created_at": signup_iso},
            {"id": "u3", "is_approved": False, "created_at": pending_iso},
        ]
        roles = [{"id": "rA", "slug": "admin", "name": "Admin", "color": "#dc2626"}]
        user_roles = [{"role_id": "rA"}, {"role_id": "rA"}, {"role_id": "rA"}]

        def by_name(name):
            m = MagicMock()
            if name == "users":
                m.select.return_value = users
            elif name == "roles":
                m.select.return_value = roles
            elif name == "user_roles":
                m.select.return_value = user_roles
            elif name == "newsletter_emails":
                # Waiting on approval is counted off the waitlist, not users.
                m.select.return_value = [{"approved_at": None}, {"approved_at": None}, {"approved_at": "t"}]
            else:
                m.select.return_value = []
            return m

        with _mock_admin(), patch_admin("table", side_effect=by_name):
            r = client.get("/api/admin/analytics/overview")

        assert r.status_code == 200
        body = r.json()
        assert body["totals"]["users"] == 3
        assert body["totals"]["approved"] == 2
        assert body["totals"]["pending"] == 2
        assert body["totals"]["admins"] == 3
        assert any(
            d["date"] == signup_day.isoformat() and d["count"] == 2
            for d in body["signups_by_day"]
        )
        assert body["role_counts"][0]["slug"] == "admin"
        assert body["role_counts"][0]["count"] == 3


# ── #620: role mutations keep the feature-flag caches honest ───────────────

class TestRoleMutationsClearFlagCaches:
    """A role rule resolves through the per-user roles cache (priority
    included) and the flag snapshot; every role mutation that can change a
    resolution must drop what it invalidates."""

    @staticmethod
    def _prime_roles(*user_ids):
        from services import feature_flags as ff
        with ff._lock:
            for uid in user_ids:
                ff._roles[uid] = (float("inf"), (("r1", 10),))
        return ff

    def test_assign_clears_only_that_users_roles(self):
        ff = self._prime_roles("u1", "u2")
        with _mock_admin(), patch_admin("table"), \
             patch("routes.admin.get_session_user_id", return_value="admin1"), \
             patch_admin("log_admin_action"):
            r = client.post("/api/admin/roles/assign", json={"user_id": "u1", "role_id": "r1"})
        assert r.status_code == 200
        assert "u1" not in ff._roles and "u2" in ff._roles

    def test_revoke_clears_only_that_users_roles(self):
        ff = self._prime_roles("u1", "u2")
        with _mock_admin(), patch_admin("table"), \
             patch("routes.admin.get_session_user_id", return_value="admin1"), \
             patch_admin("log_admin_action"):
            r = client.request("DELETE", "/api/admin/roles/revoke",
                               json={"user_id": "u1", "role_id": "r1"})
        assert r.status_code == 200
        assert "u1" not in ff._roles and "u2" in ff._roles

    def test_update_clears_every_users_roles(self):
        """display_priority rides in each user's cached role tuple."""
        ff = self._prime_roles("u1", "u2")
        with _mock_admin(), patch_admin("table"), \
             patch("routes.admin.get_session_user_id", return_value="admin1"), \
             patch_admin("log_admin_action"):
            r = client.patch("/api/admin/roles/r1", json={"display_priority": 90})
        assert r.status_code == 200
        assert not ff._roles

    def test_delete_removes_the_roles_flag_rules_and_clears_caches(self):
        ff = self._prime_roles("u1", "u2")
        handles: dict[str, MagicMock] = {}

        def by_name(name):
            m = handles.setdefault(name, MagicMock())
            if name == "roles":
                m.select.return_value = [{"id": "r1", "slug": "beta"}]
            elif name == "feature_flag_targets":
                m.delete.return_value = [
                    {"flag_key": "hide_quiz", "target_type": "role",
                     "target_id": "r1", "variant": "on"},
                    {"flag_key": "hide_library", "target_type": "role",
                     "target_id": "r1", "variant": "off"},
                ]
            return m

        with _mock_admin(), patch_admin("table", side_effect=by_name), \
             patch("routes.admin.get_session_user_id", return_value="admin1"), \
             patch_admin("log_admin_action") as role_audit, \
             patch("routes.admin_flags.log_admin_action") as flag_audit, \
             patch("routes.admin_flags.log_event") as flag_event, \
             patch("routes.admin.clear_feature_flags_cache") as clear_snapshot:
            r = client.delete("/api/admin/roles/r1")
        assert r.status_code == 200
        handles["feature_flag_targets"].delete.assert_called_once_with(
            filters={"target_type": "eq.role", "target_id": "eq.r1"})
        assert role_audit.call_args.kwargs["action"] == "role.delete"
        audited = [(c.kwargs["target_id"], c.kwargs["payload"]) for c in flag_audit.call_args_list]
        assert audited == [
            ("hide_quiz", {"key": "hide_quiz", "field": "role:r1",
                               "before": "on", "after": None}),
            ("hide_library", {"key": "hide_library", "field": "role:r1",
                                   "before": "off", "after": None}),
        ]
        assert all(c.kwargs["action"] == "flag.update" for c in flag_audit.call_args_list)
        assert flag_event.call_count == 2
        assert clear_snapshot.called
        assert not ff._roles

    def test_admin_role_delete_refusal_touches_no_rules(self):
        handles: dict[str, MagicMock] = {}

        def by_name(name):
            m = handles.setdefault(name, MagicMock())
            m.select.return_value = [{"id": "rA", "slug": "admin"}]
            return m

        with _mock_admin(), patch_admin("table", side_effect=by_name), \
             patch("routes.admin.get_session_user_id", return_value="admin1"):
            r = client.delete("/api/admin/roles/rA")
        assert r.status_code == 409
        assert "feature_flag_targets" not in handles
