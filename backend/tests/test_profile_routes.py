"""
Unit tests for routes/profile.py

Tests cover:
  - GET  /api/profile/{user_id}                → get_public_profile
  - PATCH /api/profile/{user_id}               → update_profile
  - GET  /api/profile/{user_id}/settings       → get_settings
  - PATCH /api/profile/{user_id}/settings      → update_settings
  - POST /api/profile/{user_id}/equip          → equip_cosmetic
  - POST /api/profile/{user_id}/featured-role  → set_featured_role
  - POST /api/profile/{user_id}/featured-achievements → set_featured_achievements
  - GET  /api/profile/{user_id}/achievements   → get_achievements
  - GET  /api/profile/{user_id}/cosmetics      → get_cosmetics
  - GET  /api/profile/{user_id}/roles          → get_roles
  - DELETE /api/profile/{user_id}/account      → delete_account
  - POST /api/profile/{user_id}/export         → export_data

All DB access and auth guards are mocked.
"""
import pytest
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch
from fastapi import HTTPException
from fastapi.testclient import TestClient

from main import app
from tests.split_patches import patch_profile_table

client = TestClient(app)

USER_ID = "user_test_1"

# ── Auth mock helpers ───────────────────────────────────────────────────────

def _mock_self():
    return patch("routes.profile.require_self", return_value=None)


def _mock_session_user():
    return patch("routes.profile.get_session_user_id", return_value=USER_ID)


# ── Visibility-matrix helpers (#134) ────────────────────────────────────────

VIEWER_ID = "viewer_user_9"

FULL_PROFILE_ROW = {
    "user_id": USER_ID, "name": "Test", "username": "tester",
    "avatar_url": "https://cdn/a.png", "bio": "Secret", "location": "Hidden",
    "website": "https://t.io", "year": "junior", "majors": ["Math"], "minors": ["CS"],
}


def _visibility_tables(visibility):
    """table() factory for a user whose profile carries every sensitive field."""
    # Active today, so the effective streak (#767) is the stored 3.
    today = datetime.now(timezone.utc).date().isoformat()
    user_row = {"id": USER_ID, "email": None, "streak_count": 3,
                "last_active_date": today, "created_at": "2025-01-01"}
    settings_row = {"user_id": USER_ID, "profile_visibility": visibility}

    def table_side_effect(name):
        m = MagicMock()
        if name == "users":
            m.select.return_value = [user_row]
        elif name == "user_profiles":
            m.select.return_value = [dict(FULL_PROFILE_ROW)]
        elif name == "user_settings":
            m.select.return_value = [settings_row]
        else:
            m.select.return_value = []
        return m

    return table_side_effect


def _viewer(viewer_id):
    """Patch the route's session read to a specific viewer (None = anonymous)."""
    if viewer_id is None:
        return patch(
            "routes.profile.get_session_user_id",
            side_effect=HTTPException(status_code=401, detail="Not authenticated"),
        )
    return patch("routes.profile.get_session_user_id", return_value=viewer_id)


def _assert_private_stub(data):
    """Restricted view: identity-adjacent decoration only; personal data out."""
    assert data["id"] == USER_ID
    assert data["username"] == "tester"
    assert data["avatar_url"] == "https://cdn/a.png"
    assert data["created_at"] == "2025-01-01"
    # #134: these must never leak on a restricted profile.
    assert data.get("name") in (None, "")
    assert data.get("year") is None
    assert data.get("majors") in (None, [])
    assert data.get("minors") in (None, [])
    assert data.get("school") is None
    assert data.get("bio") is None
    assert data.get("location") is None
    assert data.get("website") is None
    assert data.get("featured_achievements") in (None, [])
    assert data.get("stats") in (None, {})


def _assert_full_profile(data):
    assert data["name"] == "Test"
    assert data["year"] == "junior"
    assert data["majors"] == ["Math"]
    assert data["minors"] == ["CS"]
    assert data["bio"] == "Secret"
    assert data["location"] == "Hidden"
    assert data["website"] == "https://t.io"
    assert data["stats"].get("streak_count") == 3


# ── GET /api/profile/{user_id} ─────────────────────────────────────────────

class TestGetPublicProfile:
    def test_returns_profile_for_existing_user(self):
        # Identity stays on `users`; profile fields live on `user_profiles` (migration 0024).
        user_row = {"id": USER_ID, "email": None, "streak_count": 0, "created_at": "2025-01-01"}
        profile_row = {"user_id": USER_ID, "name": "Test", "username": "tester", "avatar_url": None, "bio": "Hi", "location": "NYC", "website": None}
        settings_row = {"user_id": USER_ID, "profile_visibility": "public"}

        def table_side_effect(name):
            m = MagicMock()
            if name == "users":
                m.select.return_value = [user_row]
            elif name == "user_profiles":
                m.select.return_value = [profile_row]
            elif name == "user_settings":
                m.select.return_value = [settings_row]
            elif name == "user_roles":
                m.select.return_value = []
            elif name == "user_achievements":
                m.select.return_value = []
            elif name == "sessions":
                m.select.return_value = []
            elif name == "documents":
                m.select.return_value = []
            elif name == "cosmetics":
                m.select.return_value = []
            elif name == "roles":
                m.select.return_value = []
            else:
                m.select.return_value = []
            return m

        with patch_profile_table(side_effect=table_side_effect):
            r = client.get(f"/api/profile/{USER_ID}")

        assert r.status_code == 200
        data = r.json()
        assert data["id"] == USER_ID
        assert data["name"] == "Test"
        assert data["username"] == "tester"

    def test_404_for_missing_user(self):
        def table_side_effect(name):
            m = MagicMock()
            m.select.return_value = []
            return m

        with patch_profile_table(side_effect=table_side_effect):
            r = client.get("/api/profile/nonexistent")

        assert r.status_code == 404

    def test_private_profile_hides_bio_and_stats(self):
        # #134 tightened: a private profile viewed by ANOTHER user returns only
        # the minimal stub — name/year/majors/minors/school are personal data
        # and must be hidden alongside bio/location/website/stats.
        with _viewer("someone_else"), \
             patch_profile_table(side_effect=_visibility_tables("private")):
            r = client.get(f"/api/profile/{USER_ID}")

        assert r.status_code == 200
        _assert_private_stub(r.json())


# ── Visibility matrix: private/school × owner/peer/stranger/anonymous (#134) ─

class TestProfileVisibilityMatrix:
    def test_private_profile_hidden_from_anonymous(self):
        with _viewer(None), \
             patch_profile_table(side_effect=_visibility_tables("private")):
            r = client.get(f"/api/profile/{USER_ID}")
        # Anonymous viewing stays allowed (public profiles are anonymous-
        # visible); it must narrow the payload, never 401.
        assert r.status_code == 200
        _assert_private_stub(r.json())

    def test_private_profile_owner_sees_everything(self):
        with _viewer(USER_ID), \
             patch_profile_table(side_effect=_visibility_tables("private")):
            r = client.get(f"/api/profile/{USER_ID}")
        assert r.status_code == 200
        _assert_full_profile(r.json())

    def test_school_profile_same_school_sees_extended(self):
        with _viewer(VIEWER_ID), \
             patch_profile_table(side_effect=_visibility_tables("school")), \
             patch("services.profile.public.school_peer_user_ids",
                   return_value={USER_ID, VIEWER_ID}) as peers:
            r = client.get(f"/api/profile/{USER_ID}")
        assert r.status_code == 200
        _assert_full_profile(r.json())
        peers.assert_called_once_with(USER_ID)

    def test_school_profile_different_school_gets_stub(self):
        with _viewer(VIEWER_ID), \
             patch_profile_table(side_effect=_visibility_tables("school")), \
             patch("services.profile.public.school_peer_user_ids", return_value={USER_ID}):
            r = client.get(f"/api/profile/{USER_ID}")
        assert r.status_code == 200
        _assert_private_stub(r.json())

    def test_school_profile_anonymous_gets_stub(self):
        with _viewer(None), \
             patch_profile_table(side_effect=_visibility_tables("school")), \
             patch("services.profile.public.school_peer_user_ids", return_value=set()):
            r = client.get(f"/api/profile/{USER_ID}")
        assert r.status_code == 200
        _assert_private_stub(r.json())

    def test_school_profile_owner_sees_everything_without_peer_lookup(self):
        with _viewer(USER_ID), \
             patch_profile_table(side_effect=_visibility_tables("school")), \
             patch("services.profile.public.school_peer_user_ids", return_value=set()) as peers:
            r = client.get(f"/api/profile/{USER_ID}")
        assert r.status_code == 200
        _assert_full_profile(r.json())
        peers.assert_not_called()

    def test_public_profile_anonymous_sees_extended(self):
        # Guard: the viewer resolution must not narrow PUBLIC profiles.
        with _viewer(None), \
             patch_profile_table(side_effect=_visibility_tables("public")):
            r = client.get(f"/api/profile/{USER_ID}")
        assert r.status_code == 200
        _assert_full_profile(r.json())


# ── PATCH /api/profile/{user_id} ───────────────────────────────────────────

class TestStatsStreakIsEffective:
    def test_a_lapsed_streak_reads_zero(self):
        """#767: the stored streak_count survives a broken streak until the
        next activity; the profile stats must not show it."""
        t = MagicMock()
        t.select.return_value = [{"streak_count": 8, "last_active_date": "2020-01-01"}]
        with patch_profile_table(return_value=t):
            from services.profile.users import _get_user_stats
            assert _get_user_stats(USER_ID)["streak_count"] == 0


class TestUpdateProfile:
    def test_updates_profile_fields_on_user_profiles(self):
        # bio/location/website/username are written to user_profiles now (migration 0024).
        user_row = {"id": USER_ID, "email": None, "streak_count": 0, "created_at": "2025-01-01"}
        profile_row = {"user_id": USER_ID, "name": "Test"}
        captured = []

        def table_side_effect(name):
            m = MagicMock()
            if name == "users":
                m.select.return_value = [user_row]
            elif name == "user_profiles":
                m.select.return_value = [profile_row]

                def _capture(payload, filters):
                    captured.append({"payload": payload, "filters": filters})
                    return [{}]

                m.update.side_effect = _capture
            elif name == "user_settings":
                m.select.return_value = [{"user_id": USER_ID}]
            else:
                m.select.return_value = []
            m.update.return_value = [{}]
            return m

        with _mock_self(), patch_profile_table(side_effect=table_side_effect):
            r = client.patch(f"/api/profile/{USER_ID}", json={"bio": "Updated bio"})

        assert r.status_code == 200
        assert r.json()["updated"] is True
        # The profile write landed on user_profiles, keyed by user_id, with an
        # encrypted bio (ciphertext, not the plaintext).
        assert len(captured) == 1
        assert captured[0]["filters"] == {"user_id": f"eq.{USER_ID}"}
        assert "bio" in captured[0]["payload"]
        assert captured[0]["payload"]["bio"] != "Updated bio"

    @staticmethod
    def _capturing_tables(captured):
        user_row = {"id": USER_ID, "email": None, "streak_count": 0, "created_at": "2025-01-01"}

        def table_side_effect(name):
            m = MagicMock()
            if name == "users":
                m.select.return_value = [user_row]
            elif name == "user_profiles":
                m.select.return_value = [{"user_id": USER_ID, "name": "Test"}]
                m.update.side_effect = lambda payload, filters: captured.append(payload) or [{}]
            elif name == "user_settings":
                m.select.return_value = [{"user_id": USER_ID}]
            else:
                m.select.return_value = []
            return m

        return table_side_effect

    def test_display_name_is_saved_as_the_profile_name(self):
        """The Settings page's "Display name" field sends `display_name`. The
        body had no such field, so the route answered 200 and saved nothing."""
        from services.encryption import bind, decrypt_if_present

        captured: list = []
        with _mock_self(), patch_profile_table(side_effect=self._capturing_tables(captured)):
            r = client.patch(f"/api/profile/{USER_ID}", json={"display_name": "  Ada   Byron King \n"})

        assert r.status_code == 200
        assert len(captured) == 1
        stored = {
            c: decrypt_if_present(captured[0][c], bind=bind("user_profiles", c, USER_ID))
            for c in ("name", "first_name", "last_name")
        }
        # One line, single spaces; the first and last name follow the new name.
        assert stored == {"name": "Ada Byron King", "first_name": "Ada", "last_name": "Byron King"}
        # 🔒 columns: never the plaintext.
        assert "Ada" not in "".join(captured[0].values())

    def test_a_one_word_display_name_has_an_empty_last_name(self):
        from services.encryption import bind, decrypt_if_present

        captured: list = []
        with _mock_self(), patch_profile_table(side_effect=self._capturing_tables(captured)):
            r = client.patch(f"/api/profile/{USER_ID}", json={"display_name": "Ada"})

        assert r.status_code == 200
        assert decrypt_if_present(
            captured[0]["last_name"], bind=bind("user_profiles", "last_name", USER_ID)) == ""

    @pytest.mark.parametrize("bad", ["", "   ", "x" * 162])
    def test_an_empty_or_overlong_display_name_is_refused(self, bad):
        captured: list = []
        with _mock_self(), patch_profile_table(side_effect=self._capturing_tables(captured)):
            r = client.patch(f"/api/profile/{USER_ID}", json={"display_name": bad})

        assert r.status_code == 422
        assert captured == []

    def test_a_patch_without_display_name_leaves_the_name_alone(self):
        captured: list = []
        with _mock_self(), patch_profile_table(side_effect=self._capturing_tables(captured)):
            r = client.patch(f"/api/profile/{USER_ID}", json={"bio": "A line"})

        assert r.status_code == 200
        assert set(captured[0]) == {"bio"}

    def test_rejects_an_unbounded_bio(self):
        """bio/location/website were unbounded and are rendered cross-user."""
        with _mock_self():
            r = client.patch(f"/api/profile/{USER_ID}", json={"bio": "x" * 2001})
        assert r.status_code == 422

    def test_rejects_a_username_that_breaks_the_format_rule(self):
        """The format rule used to live ONLY in the availability check, so the
        write path stored anything. A 500-char username was accepted, and
        10,000 chars answered 500 (the uniqueness lookup built a PostgREST
        query string too long to send)."""
        def table_side_effect(name):
            m = MagicMock()
            if name == "users":
                m.select.return_value = [{"id": USER_ID, "email": None, "streak_count": 0,
                                          "created_at": "2025-01-01"}]
            elif name == "user_profiles":
                m.select.return_value = [{"user_id": USER_ID, "name": "Test"}]
            else:
                m.select.return_value = []
            m.update.return_value = [{}]
            return m

        for bad in ["x" * 500, "ab", "Has Spaces", "bad!chars", "x" * 10_000]:
            with _mock_self(), patch_profile_table(side_effect=table_side_effect):
                r = client.patch(f"/api/profile/{USER_ID}", json={"username": bad})
            assert r.status_code == 422, f"{bad[:20]!r} was accepted ({r.status_code})"

    def test_username_is_stored_lowercased(self):
        """The availability check lowercases before comparing, so storing the
        raw value let "Alice" be saved while "alice" still read as free."""
        captured = []

        def table_side_effect(name):
            m = MagicMock()
            if name == "users":
                m.select.return_value = [{"id": USER_ID, "email": None, "streak_count": 0,
                                          "created_at": "2025-01-01"}]
            elif name == "user_profiles":
                m.select.return_value = [{"user_id": USER_ID, "name": "Test"}]

                def _capture(payload, filters):
                    captured.append(payload)
                    return [{}]

                m.update.side_effect = _capture
            else:
                m.select.return_value = []
            m.update.return_value = [{}]
            return m

        with _mock_self(), patch_profile_table(side_effect=table_side_effect):
            r = client.patch(f"/api/profile/{USER_ID}", json={"username": "MixedCase"})
        assert r.status_code == 200
        assert captured and captured[0]["username"] == "mixedcase"

    def test_username_conflict_returns_409(self):
        user_row = {"id": USER_ID, "email": None, "streak_count": 0, "created_at": "2025-01-01"}
        profile_row = {"user_id": USER_ID, "name": "Test"}

        def table_side_effect(name):
            m = MagicMock()
            if name == "users":
                m.select.return_value = [user_row]
            elif name == "user_profiles":
                # uniqueness check returns a DIFFERENT user holding the username
                m.select.return_value = [{"user_id": "other_user", "username": "taken"}]
            elif name == "user_settings":
                m.select.return_value = [{"user_id": USER_ID}]
            else:
                m.select.return_value = []
            return m

        with _mock_self(), patch_profile_table(side_effect=table_side_effect):
            r = client.patch(f"/api/profile/{USER_ID}", json={"username": "taken"})

        assert r.status_code == 409

    def test_a_mixed_case_legacy_handle_is_a_collision(self):
        """Handles stored before writes were lowercased keep their case
        ("Alice"); the uniqueness check must see them as holding "alice"."""
        user_row = {"id": USER_ID, "email": None, "streak_count": 0, "created_at": "2025-01-01"}
        lookups = []

        def table_side_effect(name):
            m = MagicMock()
            if name == "users":
                m.select.return_value = [user_row]
            elif name == "user_profiles":
                def _select(columns="*", filters=None, **_):
                    if filters and "username" in filters:
                        lookups.append(filters["username"])
                        return [{"user_id": "other_user", "username": "Alice"}]
                    return [{"user_id": USER_ID, "name": "Test"}]
                m.select.side_effect = _select
            else:
                m.select.return_value = []
            m.update.return_value = [{}]
            return m

        with _mock_self(), patch_profile_table(side_effect=table_side_effect):
            r = client.patch(f"/api/profile/{USER_ID}", json={"username": "alice"})
        assert r.status_code == 409
        assert lookups == ["ilike.alice"]

    def test_the_uniqueness_lookup_escapes_like_wildcards(self):
        """`_` is a LIKE wildcard: unescaped, "a_b" would match "axb"."""
        lookups = []

        def table_side_effect(name):
            m = MagicMock()
            if name == "users":
                m.select.return_value = [{"id": USER_ID, "email": None, "streak_count": 0,
                                          "created_at": "2025-01-01"}]
            elif name == "user_profiles":
                def _select(columns="*", filters=None, **_):
                    if filters and "username" in filters:
                        lookups.append(filters["username"])
                        # What an unescaped pattern would also have matched.
                        return [{"user_id": "other_user", "username": "axb"}]
                    return [{"user_id": USER_ID, "name": "Test"}]
                m.select.side_effect = _select
            else:
                m.select.return_value = []
            m.update.return_value = [{}]
            return m

        with _mock_self(), patch_profile_table(side_effect=table_side_effect):
            r = client.patch(f"/api/profile/{USER_ID}", json={"username": "a_b"})
        assert lookups == ["ilike.a\\_b"]
        # A row that is not the same handle (ignoring case) is not a collision.
        assert r.status_code == 200

    def test_creates_user_profiles_row_when_missing(self):
        # A user with no user_profiles row yet should get one created before the
        # update lands (ensure-row semantics).
        user_row = {"id": USER_ID, "email": None, "streak_count": 0, "created_at": "2025-01-01"}
        profile_row: list = []  # the user_profiles table: empty until the upsert
        events = []
        insert_calls = []

        def table_side_effect(name):
            m = MagicMock()
            if name == "users":
                m.select.return_value = [user_row]
            elif name == "user_profiles":
                def _select(*args, **kwargs):
                    events.append("select")
                    return list(profile_row)

                def _upsert(payload, **kw):
                    events.append("upsert")
                    insert_calls.append((payload, kw))
                    profile_row.append({"user_id": USER_ID, "name": None})
                    return list(profile_row)

                m.select.side_effect = _select
                # Race-safe create (#674): ON CONFLICT DO NOTHING, never a blind INSERT.
                m.insert.side_effect = AssertionError("blind INSERT races (#674)")
                m.upsert.side_effect = _upsert
                m.update.return_value = [{}]
            elif name == "user_settings":
                m.select.return_value = [{"user_id": USER_ID}]
            else:
                m.select.return_value = []
            return m

        with _mock_self(), patch_profile_table(side_effect=table_side_effect):
            r = client.patch(f"/api/profile/{USER_ID}", json={"website": "https://x.io"})

        from services.profile.users import _PROFILE_COLS

        assert r.status_code == 200
        # update_profile ensures the row twice (via _get_user_or_404, then
        # before the update). The first ensure finds nothing and creates it,
        # using the upsert's returned row with no re-select; the second finds
        # the row, so exactly one create and one select per ensure.
        assert events == ["select", "upsert", "select"]
        assert len(insert_calls) == 1
        assert insert_calls[0] == (
            {"user_id": USER_ID},
            {"on_conflict": "user_id", "ignore_duplicates": True, "columns": _PROFILE_COLS},
        )


# ── GET /api/profile/{user_id}/settings ────────────────────────────────────

class TestGetSettings:
    def test_returns_settings(self):
        settings = {"user_id": USER_ID, "theme": "light", "font_size": "md"}

        def table_side_effect(name):
            m = MagicMock()
            if name == "user_settings":
                m.select.return_value = [settings]
            else:
                m.select.return_value = []
            return m

        with _mock_self(), patch_profile_table(side_effect=table_side_effect):
            r = client.get(f"/api/profile/{USER_ID}/settings?user_id={USER_ID}")

        assert r.status_code == 200
        assert r.json()["theme"] == "light"


# ── PATCH /api/profile/{user_id}/settings ──────────────────────────────────

class TestUpdateSettingsVisibility:
    """profile_visibility is validated in-route against its DB CHECK enum (0031),
    so a bad value returns 400 rather than reaching PostgREST as a raw CHECK
    violation → 500 (#342)."""

    def _tables(self):
        captured = {}

        def table_side_effect(name):
            m = MagicMock()
            if name == "user_settings":
                m.select.return_value = [{"user_id": USER_ID, "profile_visibility": "public"}]
                m.update.side_effect = lambda data, filters: captured.update({"data": data}) or [{}]
            else:
                m.select.return_value = []
            return m

        return table_side_effect, captured

    def test_school_tier_is_accepted(self):
        # for a student with a listed school (one without: tests/test_typed_course_parity.py)
        table_side_effect, captured = self._tables()
        with _mock_self(), patch_profile_table(side_effect=table_side_effect), \
                patch("routes.profile.listed_school", return_value="bu"):
            r = client.patch(
                f"/api/profile/{USER_ID}/settings", json={"profile_visibility": "school"}
            )
        assert r.status_code == 200
        assert captured["data"]["profile_visibility"] == "school"

    def test_invalid_visibility_is_rejected_400(self):
        table_side_effect, captured = self._tables()
        with _mock_self(), patch_profile_table(side_effect=table_side_effect):
            r = client.patch(
                f"/api/profile/{USER_ID}/settings", json={"profile_visibility": "friends"}
            )
        assert r.status_code == 400
        # And nothing was written — the bad value never reached the DB.
        assert "data" not in captured

    @pytest.mark.parametrize("field,value", [
        ("theme", "system"), ("theme", "Dark"), ("theme", ""),
        ("font_size", "xl"), ("font_size", "MEDIUM"),
    ])
    def test_theme_and_font_size_outside_their_check_are_rejected_400(self, field, value):
        """user_settings_theme_check / _font_size_check: the same failure mode
        as profile_visibility, answered the same way."""
        table_side_effect, captured = self._tables()
        with _mock_self(), patch_profile_table(side_effect=table_side_effect):
            r = client.patch(f"/api/profile/{USER_ID}/settings", json={field: value})
        assert r.status_code == 400
        assert r.json()["detail"] == f"Invalid {field}"
        assert "data" not in captured

    @pytest.mark.parametrize("field,values", [
        ("theme", ("light", "dark")), ("font_size", ("small", "medium", "large")),
    ])
    def test_every_value_the_checks_allow_is_written(self, field, values):
        for value in values:
            table_side_effect, captured = self._tables()
            with _mock_self(), patch_profile_table(side_effect=table_side_effect):
                r = client.patch(f"/api/profile/{USER_ID}/settings", json={field: value})
            assert r.status_code == 200, value
            assert captured["data"][field] == value


# ── POST /api/profile/{user_id}/equip ──────────────────────────────────────

class TestEquipCosmetic:
    def test_equip_owned_cosmetic(self):
        settings = {"user_id": USER_ID}

        def table_side_effect(name):
            m = MagicMock()
            if name == "user_settings":
                m.select.return_value = [settings]
                m.update.return_value = [{}]
            elif name == "user_cosmetics":
                m.select.return_value = [{"cosmetic_id": "cos_1"}]
            else:
                m.select.return_value = []
            return m

        with _mock_self(), patch_profile_table(side_effect=table_side_effect):
            r = client.post(f"/api/profile/{USER_ID}/equip", json={"slot": "avatar_frame", "cosmetic_id": "cos_1"})

        assert r.status_code == 200
        assert r.json()["equipped"] is True

    def test_equip_unowned_cosmetic_returns_403(self):
        settings = {"user_id": USER_ID}

        def table_side_effect(name):
            m = MagicMock()
            if name == "user_settings":
                m.select.return_value = [settings]
            elif name == "user_cosmetics":
                m.select.return_value = []
            else:
                m.select.return_value = []
            return m

        with _mock_self(), patch_profile_table(side_effect=table_side_effect):
            r = client.post(f"/api/profile/{USER_ID}/equip", json={"slot": "avatar_frame", "cosmetic_id": "cos_1"})

        assert r.status_code == 403

    def test_invalid_slot_returns_400(self):
        settings = {"user_id": USER_ID}

        def table_side_effect(name):
            m = MagicMock()
            if name == "user_settings":
                m.select.return_value = [settings]
            else:
                m.select.return_value = []
            return m

        with _mock_self(), patch_profile_table(side_effect=table_side_effect):
            r = client.post(f"/api/profile/{USER_ID}/equip", json={"slot": "invalid_slot", "cosmetic_id": "cos_1"})

        assert r.status_code == 400


# ── DELETE /api/profile/{user_id}/account ──────────────────────────────────

class TestDeleteAccount:
    def test_soft_deletes_with_confirmation(self):
        user_row = {"id": USER_ID}

        def table_side_effect(name):
            m = MagicMock()
            m.select.return_value = [user_row]
            m.update.return_value = [{}]
            return m

        with _mock_self(), patch_profile_table(side_effect=table_side_effect):
            r = client.request("DELETE", f"/api/profile/{USER_ID}/account", json={"confirmation": "DELETE"})

        assert r.status_code == 200
        assert r.json()["deleted"] is True

    def test_rejects_wrong_confirmation(self):
        with _mock_self(), patch_profile_table() as t:
            t.return_value.select.return_value = [{"id": USER_ID}]
            r = client.request("DELETE", f"/api/profile/{USER_ID}/account", json={"confirmation": "wrong"})

        assert r.status_code == 400


# ── GET /api/profile/{user_id}/achievements ────────────────────────────────

class TestGetAchievements:
    def test_returns_earned_and_available(self):
        all_achs = [
            {"id": "a1", "name": "First Login", "slug": "first_login", "description": "Log in", "icon": None, "category": "general", "rarity": "common", "is_secret": False},
            {"id": "a2", "name": "Secret One", "slug": "secret", "description": "Hidden", "icon": None, "category": "general", "rarity": "rare", "is_secret": True},
        ]
        earned = [{"achievement_id": "a1", "earned_at": "2025-01-01", "is_featured": False}]

        def table_side_effect(name):
            m = MagicMock()
            if name == "achievements":
                m.select.return_value = all_achs
            elif name == "user_achievements":
                m.select.return_value = earned
            else:
                m.select.return_value = []
            return m

        with patch_profile_table(side_effect=table_side_effect):
            r = client.get(f"/api/profile/{USER_ID}/achievements")

        assert r.status_code == 200
        data = r.json()
        assert len(data["earned"]) == 1
        assert len(data["available"]) == 1
        # Secret achievement should be masked
        assert data["available"][0]["name"] == "Secret Achievement"


# ── GET /api/profile/{user_id}/roles ───────────────────────────────────────

_ADMIN_ROLE = {"id": "r1", "name": "Admin", "slug": "admin", "color": "#f00", "icon": None, "description": "Administrator", "is_staff_assigned": True, "is_earnable": False, "display_priority": 100}


def _roles_tables(*, deleted=False, calls=None):
    """table() factory for a user holding the admin role. `deleted` models a
    soft-deleted account: the `deleted_at is null` filter finds no row."""
    def table_side_effect(name):
        m = MagicMock()
        if name == "users":
            def _select(cols, filters=None, **kw):
                if calls is not None:
                    calls.append(dict(filters or {}))
                if deleted and (filters or {}).get("deleted_at") == "is.null":
                    return []
                return [{"id": USER_ID, "email": None, "streak_count": 0,
                         "created_at": "2025-01-01"}]
            m.select.side_effect = _select
        elif name == "user_roles":
            m.select.return_value = [{"roles": _ADMIN_ROLE, "granted_at": "2025-01-01"}]
        elif name == "user_profiles":
            m.select.return_value = [dict(FULL_PROFILE_ROW)]
        elif name == "user_settings":
            m.select.return_value = [{"user_id": USER_ID, "profile_visibility": "public"}]
        else:
            m.select.return_value = []
        return m
    return table_side_effect


class TestGetRoles:
    def test_returns_user_roles(self):
        with patch_profile_table(side_effect=_roles_tables()):
            r = client.get(f"/api/profile/{USER_ID}/roles")

        assert r.status_code == 200
        assert len(r.json()["roles"]) == 1
        assert r.json()["roles"][0]["role"]["slug"] == "admin"

    def test_anonymous_caller_is_401(self):
        """#115: roles say who is an admin; no session, no answer."""
        with _viewer(None), \
             patch_profile_table(side_effect=_roles_tables()):
            r = client.get(f"/api/profile/{USER_ID}/roles")
        assert r.status_code == 401

    def test_signed_in_viewer_may_read_another_users_roles(self):
        """The public profile already shows a signed-in viewer the target's
        role badges; /roles answers the same audience."""
        with _viewer(VIEWER_ID), \
             patch_profile_table(side_effect=_roles_tables()):
            r = client.get(f"/api/profile/{USER_ID}/roles")
        assert r.status_code == 200
        assert r.json()["roles"][0]["role"]["slug"] == "admin"

    def test_soft_deleted_user_is_404(self):
        calls: list[dict] = []
        with _viewer(VIEWER_ID), \
             patch_profile_table(side_effect=_roles_tables(deleted=True, calls=calls)):
            r = client.get(f"/api/profile/{USER_ID}/roles")
        assert r.status_code == 404
        assert calls and calls[0].get("deleted_at") == "is.null"


class TestPublicProfileDeletedAndAnonymous:
    def test_soft_deleted_user_profile_is_404(self):
        """#115: a soft-deleted account's public profile is gone, and the
        read does not recreate its profile/settings rows."""
        calls: list[dict] = []
        touched: list[str] = []
        inner = _roles_tables(deleted=True, calls=calls)

        def table_side_effect(name):
            touched.append(name)
            return inner(name)

        with _viewer(VIEWER_ID), \
             patch_profile_table(side_effect=table_side_effect):
            r = client.get(f"/api/profile/{USER_ID}")
        assert r.status_code == 404
        assert calls[0].get("deleted_at") == "is.null"
        assert touched == ["users"]

    def test_live_user_profile_still_200(self):
        with _viewer(VIEWER_ID), \
             patch_profile_table(side_effect=_roles_tables()):
            r = client.get(f"/api/profile/{USER_ID}")
        assert r.status_code == 200
        # A signed-in viewer sees the role badges the UI renders.
        assert [x["role"]["slug"] for x in r.json()["roles"]] == ["admin"]

    def test_anonymous_viewer_gets_no_roles(self):
        """#115: the anonymous projection must not answer "who is an admin"
        either, or the /roles 401 is bypassed through this route."""
        with _viewer(None), \
             patch_profile_table(side_effect=_roles_tables()):
            r = client.get(f"/api/profile/{USER_ID}")
        assert r.status_code == 200
        assert r.json()["roles"] == []


_STAFF_TITLE = {"id": "c-staff", "type": "title", "name": "Staff", "slug": "staff-title",
                "asset_url": None, "css_value": None, "rarity": "legendary"}
_EARNED_BANNER = {"id": "c-earned", "type": "banner", "name": "Sunrise", "slug": "sunrise",
                  "asset_url": None, "css_value": None, "rarity": "common"}


def _decorated_tables(touched=None):
    """An admin who features the admin role and equips a role-granted title
    (role_cosmetics) plus an ordinary earned banner."""
    base = _roles_tables()

    def table_side_effect(name):
        if touched is not None:
            touched.append(name)
        m = MagicMock()
        if name == "user_settings":
            m.select.return_value = [{
                "user_id": USER_ID, "profile_visibility": "public",
                "featured_role_id": "r1", "equipped_title_id": "c-staff",
                "equipped_banner_id": "c-earned",
            }]
        elif name == "roles":
            m.select.return_value = [dict(_ADMIN_ROLE)]
        elif name == "cosmetics":
            def _sel(cols, filters=None, **kw):
                cid = (filters or {}).get("id", "").removeprefix("eq.")
                return [c for c in (_STAFF_TITLE, _EARNED_BANNER) if c["id"] == cid]
            m.select.side_effect = _sel
        elif name == "role_cosmetics":
            def _rc(cols, filters=None, **kw):
                assert "c-staff" in filters["cosmetic_id"]
                return [{"cosmetic_id": "c-staff"}]
            m.select.side_effect = _rc
        else:
            return base(name)
        return m
    return table_side_effect


class TestAnonymousViewerSeesNoRoleDecoration:
    """#115: roles may not leak to anonymous viewers through the cosmetics
    either — the featured role IS a role, and a role-granted cosmetic names
    one."""

    def test_anonymous_loses_featured_role_and_role_cosmetics_only(self):
        touched: list[str] = []
        with _viewer(None), \
             patch_profile_table(side_effect=_decorated_tables(touched)):
            r = client.get(f"/api/profile/{USER_ID}")
        assert r.status_code == 200
        eq = r.json()["equipped_cosmetics"]
        assert "featured_role" not in eq
        assert "title" not in eq                  # granted by a role
        assert eq["banner"]["id"] == "c-earned"   # earned: stays
        assert r.json()["roles"] == []
        # Anonymous skips the roles read altogether.
        assert "user_roles" not in touched

    def test_signed_in_viewer_keeps_them(self):
        with _viewer(VIEWER_ID), \
             patch_profile_table(side_effect=_decorated_tables()):
            r = client.get(f"/api/profile/{USER_ID}")
        assert r.status_code == 200
        eq = r.json()["equipped_cosmetics"]
        assert eq["featured_role"]["slug"] == "admin"
        assert eq["title"]["id"] == "c-staff"


class TestViewerResolution:
    def test_account_state_503_propagates_instead_of_anonymous(self):
        """Only "no usable session" is anonymous; a 503 (the guard could not
        read the viewer's account state) must not silently serve the
        anonymous view."""
        with patch("routes.profile.get_session_user_id",
                   side_effect=HTTPException(status_code=503, detail="x")), \
             patch_profile_table(side_effect=_roles_tables()):
            r = client.get(f"/api/profile/{USER_ID}")
        assert r.status_code == 503

    def test_unapproved_viewer_gets_the_anonymous_view(self):
        with patch("routes.profile.get_session_user_id",
                   side_effect=HTTPException(status_code=403, detail={"code": "not_approved"})), \
             patch_profile_table(side_effect=_roles_tables()):
            r = client.get(f"/api/profile/{USER_ID}")
        assert r.status_code == 200
        assert r.json()["roles"] == []


# ── GET /api/profile/username/check ────────────────────────────────────────

class TestCheckUsername:
    """The endpoint requires a session (testathon hardening): it used to be an
    anonymous oracle over the username space, and its `user_id` query param
    confirmed the user_id -> username mapping to anyone who asked. "self" is
    now decided by the SESSION, and the param is ignored."""

    def test_available_when_no_existing_row(self):
        with _mock_session_user(), patch_profile_table() as t:
            t.return_value.select.return_value = []
            r = client.get("/api/profile/username/check?username=freshname")
        assert r.status_code == 200
        assert r.json() == {"available": True}

    def test_taken_when_different_user_holds_it(self):
        # username lives on user_profiles now (keyed by user_id).
        with _mock_session_user(), patch_profile_table() as t:
            t.return_value.select.return_value = [{"user_id": "other_user", "username": "taken"}]
            r = client.get("/api/profile/username/check?username=taken")
        assert r.status_code == 200
        body = r.json()
        assert body["available"] is False
        assert body["reason"] == "taken"

    def test_available_when_held_by_self(self):
        with _mock_session_user(), patch_profile_table() as t:
            t.return_value.select.return_value = [{"user_id": USER_ID, "username": "mine"}]
            r = client.get("/api/profile/username/check?username=mine")
        assert r.status_code == 200
        body = r.json()
        assert body["available"] is True
        assert body["reason"] == "self"

    def test_anonymous_caller_is_refused(self):
        """No session -> 401, so the oracle is not open to the internet."""
        with patch("routes.profile.get_session_user_id",
                   side_effect=HTTPException(status_code=401, detail="Not authenticated")),              patch_profile_table() as t:
            t.return_value.select.return_value = []
            r = client.get("/api/profile/username/check?username=freshname")
        assert r.status_code == 401

    def test_user_id_param_cannot_claim_someone_elses_name(self):
        """The identity oracle: passing the OWNER's id as `user_id` must not
        turn "taken" into "self" — that confirmed who owned a username."""
        with _mock_session_user(), patch_profile_table() as t:
            t.return_value.select.return_value = [{"user_id": "other_user", "username": "taken"}]
            r = client.get(
                "/api/profile/username/check?username=taken&user_id=other_user"
            )
        assert r.status_code == 200
        body = r.json()
        assert body["available"] is False
        assert body["reason"] == "taken"

    def test_taken_when_a_mixed_case_legacy_handle_holds_it(self):
        with _mock_session_user(), patch_profile_table() as t:
            t.return_value.select.return_value = [{"user_id": "other_user", "username": "Alice"}]
            r = client.get("/api/profile/username/check?username=alice")
        assert r.json() == {"available": False, "reason": "taken"}
        filters = t.return_value.select.call_args.kwargs["filters"]
        assert filters == {"username": "ilike.alice"}

    def test_the_lookup_is_equality_not_a_pattern(self):
        """The value is LIKE-escaped, and a row that is not the same handle
        ignoring case (what an unescaped `_` would match) does not count."""
        with _mock_session_user(), patch_profile_table() as t:
            t.return_value.select.return_value = [{"user_id": "other_user", "username": "axb"}]
            r = client.get("/api/profile/username/check?username=a_b")
        assert r.json() == {"available": True}
        assert t.return_value.select.call_args.kwargs["filters"] == {"username": "ilike.a\\_b"}

    def test_taken_when_a_case_twin_belongs_to_someone_else(self):
        """Two legacy rows can differ only by case; the viewer holding one of
        them does not make the name theirs."""
        with _mock_session_user(), patch_profile_table() as t:
            t.return_value.select.return_value = [
                {"user_id": USER_ID, "username": "alice"},
                {"user_id": "other_user", "username": "Alice"},
            ]
            r = client.get("/api/profile/username/check?username=alice")
        assert r.json() == {"available": False, "reason": "taken"}

    def test_invalid_format_short(self):
        with _mock_session_user():
            r = client.get("/api/profile/username/check?username=ab")
        assert r.status_code == 200
        assert r.json() == {"available": False, "reason": "invalid"}

    def test_invalid_format_special_chars(self):
        with _mock_session_user():
            r = client.get("/api/profile/username/check?username=bad-name!")
        assert r.status_code == 200
        assert r.json() == {"available": False, "reason": "invalid"}


# ── GET /api/profile/{user_id}/cosmetics/catalog ───────────────────────────

class TestGetCosmeticsCatalog:
    def test_groups_by_type_with_owned_flag(self):
        all_cosmetics = [
            {"id": "c1", "type": "avatar_frame", "name": "Gold",   "slug": "gold",   "rarity": "rare",   "unlock_source": "achievement:streak_7"},
            {"id": "c2", "type": "avatar_frame", "name": "Silver", "slug": "silver", "rarity": "common", "unlock_source": None},
            {"id": "c3", "type": "title",        "name": "MVP",    "slug": "mvp",    "rarity": "epic",   "unlock_source": "shop"},
        ]
        owned = [{"cosmetic_id": "c1"}]

        def table_side_effect(name):
            m = MagicMock()
            if name == "cosmetics":
                m.select.return_value = all_cosmetics
            elif name == "user_cosmetics":
                m.select.return_value = owned
            elif name == "user_settings":
                m.select.return_value = [{"user_id": USER_ID}]
            else:
                m.select.return_value = []
            return m

        with _mock_self(), patch_profile_table(side_effect=table_side_effect):
            r = client.get(f"/api/profile/{USER_ID}/cosmetics/catalog?user_id={USER_ID}")

        assert r.status_code == 200
        catalog = r.json()["catalog"]
        frames = catalog["avatar_frame"]
        by_slug = {c["slug"]: c for c in frames}
        assert by_slug["gold"]["owned"] is True
        assert by_slug["silver"]["owned"] is False
        assert catalog["title"][0]["owned"] is False
        # Buckets missing items should still be present as empty arrays.
        assert catalog["banner"] == []
        assert catalog["name_color"] == []


# ── GET /api/profile/{user_id}/achievements (progress enrichment) ──────────

class TestAchievementProgress:
    def test_locked_achievement_carries_progress(self):
        all_achs = [{
            "id": "a1", "name": "Streak 7", "slug": "streak_7",
            "description": "7 day streak", "icon": None,
            "category": "activity", "rarity": "uncommon", "is_secret": False,
        }]
        triggers = [{"achievement_id": "a1", "trigger_type": "login_streak", "trigger_threshold": 7}]

        def table_side_effect(name):
            m = MagicMock()
            if name == "achievements":
                m.select.return_value = all_achs
            elif name == "user_achievements":
                m.select.return_value = []  # nothing earned yet
            elif name == "achievement_triggers":
                m.select.return_value = triggers
            else:
                m.select.return_value = []
            return m

        with patch_profile_table(side_effect=table_side_effect), \
             patch("services.profile.achievements.get_user_stat", return_value=3):
            r = client.get(f"/api/profile/{USER_ID}/achievements")

        assert r.status_code == 200
        available = r.json()["available"]
        assert len(available) == 1
        assert available[0]["progress"] == {"current": 3, "target": 7}

    def test_progress_clamps_to_target(self):
        all_achs = [{
            "id": "a1", "name": "Docs 5", "slug": "documents_5",
            "description": "5 docs", "icon": None,
            "category": "milestone", "rarity": "common", "is_secret": False,
        }]
        triggers = [{"achievement_id": "a1", "trigger_type": "documents_uploaded", "trigger_threshold": 5}]

        def table_side_effect(name):
            m = MagicMock()
            if name == "achievements":
                m.select.return_value = all_achs
            elif name == "user_achievements":
                m.select.return_value = []
            elif name == "achievement_triggers":
                m.select.return_value = triggers
            else:
                m.select.return_value = []
            return m

        with patch_profile_table(side_effect=table_side_effect), \
             patch("services.profile.achievements.get_user_stat", return_value=42):
            r = client.get(f"/api/profile/{USER_ID}/achievements")

        assert r.status_code == 200
        assert r.json()["available"][0]["progress"] == {"current": 5, "target": 5}

    def test_secret_locked_has_no_progress(self):
        all_achs = [{
            "id": "a1", "name": "Hidden", "slug": "hidden",
            "description": "Secret", "icon": None,
            "category": "special", "rarity": "rare", "is_secret": True,
        }]
        triggers = [{"achievement_id": "a1", "trigger_type": "login_streak", "trigger_threshold": 100}]

        def table_side_effect(name):
            m = MagicMock()
            if name == "achievements":
                m.select.return_value = all_achs
            elif name == "user_achievements":
                m.select.return_value = []
            elif name == "achievement_triggers":
                m.select.return_value = triggers
            else:
                m.select.return_value = []
            return m

        with patch_profile_table(side_effect=table_side_effect), \
             patch("services.profile.achievements.get_user_stat", return_value=1):
            r = client.get(f"/api/profile/{USER_ID}/achievements")

        assert r.status_code == 200
        out = r.json()["available"][0]
        assert out["name"] == "Secret Achievement"
        assert out["progress"] is None


# ── POST /api/profile/{user_id}/avatar (JSON+base64) ──────────────────────


class TestUploadAvatar:
    """The avatar route accepts a JSON body with a base64-encoded file
    instead of multipart/form-data. Multipart was silently failing in
    some browser configs with `TypeError: Failed to fetch` — JSON
    avoids the failure class. See routes/profile.py:_AvatarUploadBody."""

    USER_ROW = {"id": USER_ID, "email": None, "streak_count": 0, "created_at": "2025-01-01"}
    PROFILE_ROW = {"user_id": USER_ID, "name": "Test", "username": None, "avatar_url": None}

    def _table_factory(self, *, captured_update=None):
        def factory(name):
            m = MagicMock()
            if name == "users":
                m.select.return_value = [self.USER_ROW]
                m.update.return_value = [{}]
            elif name == "user_profiles":
                # avatar_url persists to user_profiles after migration 0024.
                m.select.return_value = [self.PROFILE_ROW]
                if captured_update is not None:
                    def _capture(payload, filters):
                        captured_update.append({"payload": payload, "filters": filters})
                        return [{}]
                    m.update.side_effect = _capture
                else:
                    m.update.return_value = [{}]
            else:
                m.select.return_value = []
                m.update.return_value = []
            return m
        return factory

    def test_accepts_base64_body_and_uploads(self):
        captured = []
        with _mock_self(), \
             patch_profile_table(side_effect=self._table_factory(captured_update=captured)), \
             patch("routes.profile.upload_avatar", return_value="https://cdn/avatar.png") as up:
            r = client.post(
                f"/api/profile/{USER_ID}/avatar",
                json={
                    # Base64 of the bytes "PNG-bytes"
                    "file_b64": "UE5HLWJ5dGVz",
                    "content_type": "image/png",
                },
            )

        assert r.status_code == 200
        assert r.json()["avatar_url"] == "https://cdn/avatar.png"
        # Ensure decoded bytes (not the base64 string) reach the storage layer.
        up.assert_called_once_with(USER_ID, b"PNG-bytes", "image/png")
        # Ensure the avatar_url is persisted to user_profiles, keyed by user_id.
        assert captured == [{"payload": {"avatar_url": "https://cdn/avatar.png"}, "filters": {"user_id": f"eq.{USER_ID}"}}]

    def test_accepts_data_url_prefix(self):
        """Frontend's readFileAsBase64 strips the prefix, but a future
        client that forgets must also work — accept either shape."""
        with _mock_self(), \
             patch_profile_table(side_effect=self._table_factory()), \
             patch("routes.profile.upload_avatar", return_value="https://cdn/avatar.png") as up:
            r = client.post(
                f"/api/profile/{USER_ID}/avatar",
                json={
                    "file_b64": "data:image/png;base64,UE5HLWJ5dGVz",
                    "content_type": "image/png",
                },
            )

        assert r.status_code == 200
        up.assert_called_once_with(USER_ID, b"PNG-bytes", "image/png")

    def test_invalid_base64_returns_400(self):
        with _mock_self(), \
             patch_profile_table(side_effect=self._table_factory()), \
             patch("routes.profile.upload_avatar") as up:
            r = client.post(
                f"/api/profile/{USER_ID}/avatar",
                json={"file_b64": "!!!not-base64!!!", "content_type": "image/png"},
            )

        assert r.status_code == 400
        assert "Invalid base64" in r.json()["detail"]
        up.assert_not_called()

    def test_missing_file_b64_returns_422(self):
        """Pydantic body validation rejects missing required field."""
        with _mock_self(), patch_profile_table(side_effect=self._table_factory()):
            r = client.post(
                f"/api/profile/{USER_ID}/avatar",
                json={"content_type": "image/png"},
            )
        assert r.status_code == 422

    def test_decoded_payload_over_size_cap_returns_413(self):
        """The route enforces MAX_AVATAR_SIZE on the *decoded* binary —
        so a base64 payload that fits the Pydantic max_length but
        decodes to more than 5 MB is rejected at the route layer with
        a 413 (not at the storage layer). Mirrors the multipart
        endpoint's validate_upload contract."""
        import base64
        from config import MAX_AVATAR_SIZE
        # MAX + 1 binary bytes → just above the cap once decoded.
        oversize_bytes = b"\x00" * (MAX_AVATAR_SIZE + 1)
        oversize_b64 = base64.b64encode(oversize_bytes).decode("ascii")

        with _mock_self(), \
             patch_profile_table(side_effect=self._table_factory()), \
             patch("routes.profile.upload_avatar") as up:
            r = client.post(
                f"/api/profile/{USER_ID}/avatar",
                json={"file_b64": oversize_b64, "content_type": "image/png"},
            )

        assert r.status_code == 413
        assert "Maximum size" in r.json()["detail"]
        # Storage layer must NOT have been called — the route should
        # reject before bothering Supabase.
        up.assert_not_called()


# ── _get_user_or_404 column contract (issue #75 + identity split 0024) ──────

class TestGetUserOr404SelectColumns:
    """Pin the column lists used by `_get_user_or_404`'s SELECTs against the
    actual table schemas. Issue #75 was caused by columns being SELECTed that
    never existed; PostgREST returns HTTP 400 for unknown columns and the route
    500s. MagicMock tests don't catch it (the mock succeeds for any column), so
    this pins the strings.

    After migration 0024 the read splits across two tables: identity columns on
    `users` and the public-profile columns on `user_profiles`. Both SELECTs must
    only name columns that exist on their respective table.
    """

    # `users` after the identity split (migration 0024): identity + auth + activity.
    USERS_SCHEMA_COLUMNS = {
        "id", "email", "onboarding_completed",
        "streak_count", "last_active_date", "created_at",
        "updated_at", "google_id", "auth_provider", "is_approved",
        "last_sign_in_at", "deleted_at",
    }

    # `user_profiles` per migration 0024.
    PROFILES_SCHEMA_COLUMNS = {
        "user_id", "name", "first_name", "last_name", "username", "avatar_url",
        "bio", "location", "website", "year", "majors", "minors",
        "learning_style", "created_at", "updated_at",
        "school_name",  # 20261212032606_custom_school_courses
    }

    def test_select_columns_all_exist_on_their_table_schema(self):
        """Capture both SELECT column strings and verify each only names columns
        that exist on its table."""
        captured = {}

        def table_side_effect(name):
            m = MagicMock()
            if name == "users":
                def _capture_users(columns, **kwargs):
                    captured["users_columns"] = columns
                    return [{
                        "id": USER_ID,
                        "email": None,
                        "streak_count": 0,
                        "created_at": "2026-01-01",
                    }]
                m.select.side_effect = _capture_users
            elif name == "user_profiles":
                def _capture_profiles(columns, **kwargs):
                    captured["profiles_columns"] = columns
                    # Encrypted columns None so decrypt_if_present returns early.
                    return [{
                        "user_id": USER_ID,
                        "name": None,
                        "first_name": None,
                        "last_name": None,
                        "username": "tester",
                        "avatar_url": None,
                        "bio": None,
                        "location": None,
                        "website": None,
                        "year": None,
                        "majors": [],
                        "minors": [],
                        "learning_style": None,
                    }]
                m.select.side_effect = _capture_profiles
            else:
                m.select.return_value = []
            return m

        with patch_profile_table(side_effect=table_side_effect):
            from routes.profile import _get_user_or_404
            _get_user_or_404(USER_ID)

        assert "users_columns" in captured, "table('users').select(...) was not called"
        assert "profiles_columns" in captured, "table('user_profiles').select(...) was not called"

        users_selected = {c.strip() for c in captured["users_columns"].split(",")}
        unknown_users = users_selected - self.USERS_SCHEMA_COLUMNS
        assert not unknown_users, (
            f"_get_user_or_404 SELECTs columns that don't exist on `users`: "
            f"{sorted(unknown_users)} (these moved to user_profiles in 0024)."
        )

        profiles_selected = {c.strip() for c in captured["profiles_columns"].split(",")}
        unknown_profiles = profiles_selected - self.PROFILES_SCHEMA_COLUMNS
        assert not unknown_profiles, (
            f"_get_user_or_404 SELECTs columns that don't exist on `user_profiles`: "
            f"{sorted(unknown_profiles)}."
        )


class TestUpdateSettingsShareClassContext:
    """#72: the Class Intel opt-out must be patchable — it's the persisted
    preference the write chokepoint (course_context_service) filters on, and
    SharedContextToggle PATCHes it best-effort. A whitelist miss here would
    silently 400 the toggle's persistence forever (the frontend swallows it)."""

    def _tables(self):
        captured = {}

        def table_side_effect(name):
            m = MagicMock()
            if name == "user_settings":
                m.select.return_value = [{"user_id": USER_ID, "share_class_context": True}]
                m.update.side_effect = lambda data, filters: captured.update({"data": data}) or [{}]
            else:
                m.select.return_value = []
            return m

        return table_side_effect, captured

    def test_share_class_context_is_patchable(self):
        table_side_effect, captured = self._tables()
        with _mock_self(), patch_profile_table(side_effect=table_side_effect):
            r = client.patch(
                f"/api/profile/{USER_ID}/settings", json={"share_class_context": False}
            )
        assert r.status_code == 200
        assert captured["data"]["share_class_context"] is False


class TestShareClassContextToggleRefresh:
    """#72 (PR #464 review): persisting the opt-out is not enough — the
    aggregates must refresh NOW, not whenever a classmate's activity next
    fires update_course_context. The PATCH schedules one refresh per
    enrolled offering; update_course_context re-reads user_settings, so the
    just-written value is what its chokepoint filter sees."""

    def _tables(self):
        def table_side_effect(name):
            m = MagicMock()
            if name == "user_settings":
                m.select.return_value = [{"user_id": USER_ID, "share_class_context": True}]
                m.update.return_value = [{}]
            elif name == "enrollments":
                m.select.return_value = [
                    {"offering_id": "off-1"},
                    {"offering_id": "off-2"},
                    {"offering_id": "off-1"},  # duplicate → deduped
                ]
            else:
                m.select.return_value = []
            return m

        return table_side_effect

    def test_toggling_share_class_context_refreshes_every_enrolled_offering(self):
        with (
            _mock_self(),
            patch_profile_table(side_effect=self._tables()),
            patch("routes.profile.refresh_course_context") as refresh,
        ):
            r = client.patch(
                f"/api/profile/{USER_ID}/settings", json={"share_class_context": False}
            )
        assert r.status_code == 200
        # TestClient runs BackgroundTasks after the response: one refresh per
        # distinct offering.
        assert sorted(c.args[0] for c in refresh.call_args_list) == ["off-1", "off-2"]
        # #116: resolved for the student who flipped the toggle.
        assert {c.kwargs.get("user_id") for c in refresh.call_args_list} == {USER_ID}

    def test_toggling_share_class_context_resyncs_chunk_visibility(self):
        """#629: the toggle also has to reach rows already in `course_chunks`.
        Without this, opting out stopped FUTURE uploads from being shared and
        left every earlier one in the class pool — the opt-out would read as
        applied while the data it was meant to withdraw stayed published."""
        with (
            _mock_self(),
            patch_profile_table(side_effect=self._tables()),
            patch("routes.profile.refresh_course_context"),
            patch("routes.profile.resync_user_chunk_visibility") as resync,
        ):
            r = client.patch(
                f"/api/profile/{USER_ID}/settings", json={"share_class_context": False}
            )
        assert r.status_code == 200
        resync.assert_called_once_with(USER_ID)

    def test_other_settings_do_not_resync_chunk_visibility(self):
        with (
            _mock_self(),
            patch_profile_table(side_effect=self._tables()),
            patch("routes.profile.refresh_course_context"),
            patch("routes.profile.resync_user_chunk_visibility") as resync,
        ):
            r = client.patch(f"/api/profile/{USER_ID}/settings", json={"theme": "dark"})
        assert r.status_code == 200
        resync.assert_not_called()

    def test_other_settings_do_not_trigger_refresh(self):
        with (
            _mock_self(),
            patch_profile_table(side_effect=self._tables()),
            patch("routes.profile.refresh_course_context") as refresh,
        ):
            r = client.patch(f"/api/profile/{USER_ID}/settings", json={"theme": "dark"})
        assert r.status_code == 200
        refresh.assert_not_called()


# ── The user-facing achievements payload ────────────────────────────────────

class TestAchievementPayloadShape:
    """frontend/src/lib/types.ts::Achievement declares xp_reward, icon_url,
    sort_order and status required, but the response is cast, never validated
    — tsc passes on a payload that is missing all four. At runtime that is
    `+undefined XP` in BadgeGrid/BadgeModal and, worse, `iconUrl={undefined}`,
    which makes every admin-uploaded icon invisible to the users the icon was
    uploaded for. Admins never notice: the wiki reads a different endpoint
    that selects `*`."""

    REQUIRED = {"id", "name", "slug", "description", "icon", "category",
                "rarity", "is_secret", "xp_reward", "icon_url", "sort_order",
                "status"}

    def _run(self, all_achs, earned):
        def table_side_effect(name):
            m = MagicMock()
            if name == "achievements":
                m.select.return_value = all_achs
            elif name == "user_achievements":
                m.select.return_value = earned
            else:
                m.select.return_value = []
            return m

        with patch_profile_table(side_effect=table_side_effect):
            return client.get(f"/api/profile/{USER_ID}/achievements")

    def _full(self, **over):
        row = {
            "id": "a1", "name": "On Fire", "slug": "on-fire",
            "description": "7 day streak", "icon": "🔥",
            "category": "activity", "rarity": "rare", "is_secret": False,
            "xp_reward": 120, "icon_url": "https://cdn/on-fire.png",
            "sort_order": 4, "status": "live",
        }
        row.update(over)
        return row

    def test_the_select_asks_for_every_required_column(self):
        captured = {}

        def table_side_effect(name):
            m = MagicMock()
            if name == "achievements":
                def _select(cols, **kw):
                    captured["cols"] = cols
                    return []
                m.select.side_effect = _select
            else:
                m.select.return_value = []
            return m

        with patch_profile_table(side_effect=table_side_effect):
            client.get(f"/api/profile/{USER_ID}/achievements")

        cols = set(captured["cols"].split(","))
        assert self.REQUIRED <= cols

    def test_an_earned_badge_carries_the_reward_and_icon_url(self):
        r = self._run([self._full()],
                      [{"achievement_id": "a1", "earned_at": "2026-01-01",
                        "is_featured": False}])
        assert r.status_code == 200
        ach = r.json()["earned"][0]["achievement"]
        assert self.REQUIRED <= set(ach)
        assert ach["xp_reward"] == 120
        assert ach["icon_url"] == "https://cdn/on-fire.png"

    def test_a_locked_badge_carries_the_reward_and_icon_url(self):
        r = self._run([self._full()], [])
        ach = r.json()["available"][0]
        assert self.REQUIRED <= set(ach)
        assert ach["xp_reward"] == 120
        assert ach["icon_url"] == "https://cdn/on-fire.png"

    def test_a_masked_secret_badge_still_carries_them(self):
        """The masked entry is hand-built rather than spread, so it is the one
        that silently drifts out of shape. It must keep the required keys —
        while still hiding name/description/icon."""
        r = self._run(
            [self._full(id="a2", slug="secret", name="Real Name",
                        is_secret=True, xp_reward=250,
                        icon_url="https://cdn/secret.png")],
            [],
        )
        ach = r.json()["available"][0]
        assert self.REQUIRED <= set(ach)
        assert ach["name"] == "Secret Achievement"
        assert ach["icon"] is None
        assert ach["icon_url"] is None          # never leak the real art
        assert ach["xp_reward"] == 250


class TestAchievementsAuthGuard:
    """The payload is per-user (earned state + progress counters computed for
    `user_id`), so it is a self-only read like every other
    /api/profile/{user_id}/... endpoint. conftest stubs require_self to a
    no-op, so this re-patches it to prove the call happens."""

    def test_it_checks_the_user_id(self):
        with patch_profile_table() as t, \
             patch("routes.profile.require_self") as guard:
            t.return_value.select.return_value = []
            r = client.get(f"/api/profile/{USER_ID}/achievements")
        assert r.status_code == 200
        assert guard.call_args[0][0] == USER_ID

    def test_a_rejection_propagates(self):
        from fastapi import HTTPException
        with patch_profile_table(), \
             patch("routes.profile.require_self",
                   side_effect=HTTPException(status_code=403, detail="nope")):
            r = client.get("/api/profile/someone-else/achievements")
        assert r.status_code == 403


class TestFeaturedAchievementsStatusFilter:
    """_get_featured_achievements embeds achievements off user_achievements.
    A PostgREST embed needs `!inner` before a filter can apply to the embedded
    table at all — without it the showcase keeps serving badges the wiki has
    unpublished (and the ten legacy seeds 0044 demotes to draft), to other
    users, while the grid and the "N of M" count correctly exclude them. It
    also means the wiki's Unpublish action is only partly effective."""

    def test_the_embed_is_inner_and_filtered_to_live(self):
        captured = {}

        def table_side_effect(name):
            m = MagicMock()
            if name == "user_achievements":
                def _select(cols, **kw):
                    captured["cols"] = cols
                    captured["filters"] = kw.get("filters")
                    return []
                m.select.side_effect = _select
            else:
                m.select.return_value = []
            return m

        with patch_profile_table(side_effect=table_side_effect):
            from services.profile.achievements import _get_featured_achievements
            _get_featured_achievements(USER_ID)

        assert "achievements!inner(" in captured["cols"]
        assert captured["filters"]["achievements.status"] == "eq.live"

    def test_the_export_deliberately_keeps_unpublished_badges(self):
        """The counterpart: a user's own data export must NOT be filtered.
        Omitting a badge they actually earned because it was later unpublished
        would make the export lie about their own history."""
        captured = {}

        def table_side_effect(name):
            m = MagicMock()
            if name == "user_achievements":
                def _select(cols, **kw):
                    captured["filters"] = kw.get("filters")
                    return []
                m.select.side_effect = _select
            else:
                m.select.return_value = [{"id": USER_ID}]
            return m

        with patch_profile_table(side_effect=table_side_effect), \
             patch("services.profile.account._get_user_roles", return_value=[]), \
             patch("services.profile.account._get_or_create_settings", return_value={}), \
             patch("services.profile.account._get_user_or_404", return_value={"id": USER_ID}):
            r = client.post(f"/api/profile/{USER_ID}/export")

        assert r.status_code == 200
        assert "achievements.status" not in (captured["filters"] or {})


# ── #674: first-load settings create must be race-safe ─────────────────────
#
# These barrier tests are the deterministic regression guard for #674. The
# Playwright journey frontend/e2e/settings-first-load.spec.ts is a smoke
# check only: whether its two parallel requests actually interleave is up to
# timing, so it can pass against the pre-fix code.


def _pg_error(status: int, body: dict | None = None):
    import httpx

    req = httpx.Request("POST", "http://pg/rest/v1/user_settings")
    resp = httpx.Response(status, request=req, json=body) if body is not None else httpx.Response(
        status, request=req, text="not json"
    )
    return httpx.HTTPStatusError(f"{status}", request=req, response=resp)


class _SettingsTable:
    """A `user_settings`/`user_profiles` table keyed on `user_id`.

    The upsert behaves like PostgREST's ON CONFLICT DO NOTHING with
    return=representation: the inserted row comes back, a skipped conflict
    returns `[]`. A plain INSERT of an existing PK raises the 409 PostgREST
    returns.

    With `racing=True`, two concurrent first loads are forced to interleave:
    each of the first two SELECTs snapshots the pre-write state, then waits at
    a barrier until both have read, so both go on to create the row.
    """

    def __init__(self, *, racing: bool = False):
        import threading

        self.rows: dict[str, dict] = {}
        self.lock = threading.Lock()
        self.first_reads = threading.Barrier(2, timeout=5) if racing else None
        self.selects = 0
        self.upsert_columns: list = []

    def select(self, cols, filters=None):
        uid = filters["user_id"].removeprefix("eq.")
        with self.lock:
            self.selects += 1
            hold = self.first_reads is not None and self.selects <= 2
            # Snapshot BEFORE the barrier: both first reads must observe the
            # pre-write state, or the slower thread can see the winner's row
            # and the race never happens.
            snapshot = [dict(self.rows[uid])] if uid in self.rows else []
        if hold:
            self.first_reads.wait()
        return snapshot

    def insert(self, data):
        with self.lock:
            if data["user_id"] in self.rows:
                raise _pg_error(409, {"code": "23505"})
            self.rows[data["user_id"]] = dict(data)
        return [data]

    def upsert(self, data, on_conflict="id", *, ignore_duplicates=False, columns=None):
        assert on_conflict == "user_id", "keyed on user_id"
        # A merge would DO UPDATE the winner's row (firing its updated_at
        # trigger); the create must be DO NOTHING.
        assert ignore_duplicates, "get-or-create must not merge into an existing row"
        with self.lock:
            self.upsert_columns.append(columns)
            if data["user_id"] in self.rows:
                return []
            self.rows[data["user_id"]] = dict(data)
            return [dict(data)]


def test_concurrent_first_loads_both_get_settings_674():
    from concurrent.futures import ThreadPoolExecutor

    from routes import profile

    fake = _SettingsTable(racing=True)
    with patch_profile_table(side_effect=lambda name: fake):
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: profile._get_or_create_settings(USER_ID), range(2)))

    assert results == [{"user_id": USER_ID}, {"user_id": USER_ID}]
    assert list(fake.rows) == [USER_ID]
    # Winner: its upsert's representation is the row, no re-read. Loser: DO
    # NOTHING returned [], so it re-reads the winner's row. 2 + 1 SELECTs.
    assert fake.selects == 3


def test_concurrent_first_profile_loads_both_succeed_674():
    """Same race on the sibling user_profiles create (reached from the public
    profile GET, export, and both profile PATCH paths)."""
    from concurrent.futures import ThreadPoolExecutor

    from routes import profile

    fake = _SettingsTable(racing=True)
    with patch_profile_table(side_effect=lambda name: fake):
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: profile._get_or_create_profile(USER_ID), range(2)))

    assert [r["user_id"] for r in results] == [USER_ID, USER_ID]
    assert list(fake.rows) == [USER_ID]


def test_existing_settings_row_is_not_rewritten_674():
    from routes import profile

    fake = _SettingsTable()
    fake.rows[USER_ID] = {"user_id": USER_ID, "profile_visibility": "private"}
    fake.upsert = MagicMock(side_effect=AssertionError("must not write when the row exists"))
    with patch_profile_table(side_effect=lambda name: fake):
        assert profile._get_or_create_settings(USER_ID)["profile_visibility"] == "private"


def test_uncontended_create_uses_the_upsert_row_without_a_second_select_674():
    from routes import profile
    from services.profile.users import _SETTINGS_COLS

    fake = _SettingsTable()
    with patch_profile_table(side_effect=lambda name: fake):
        assert profile._get_or_create_settings(USER_ID) == {"user_id": USER_ID}

    assert fake.selects == 1
    # The representation is projected to the same columns the SELECT reads.
    assert fake.upsert_columns == [_SETTINGS_COLS]


@pytest.mark.parametrize("helper", ["_get_or_create_settings", "_get_or_create_profile"])
def test_missing_users_row_fk_violation_is_404_not_500(helper):
    """A session whose `users` row is missing (hard-deleted; #285 class): the
    create hits the FK to users. PostgREST returns that as a 409 too, which DO
    NOTHING does not absorb; it must be a 404, like _get_user_or_404. (The
    app's own account deletion is a soft delete that keeps the row.)"""
    from routes import profile

    fake = _SettingsTable()
    fake.upsert = MagicMock(side_effect=_pg_error(409, {"code": "23503", "message": "fk"}))
    with patch_profile_table(side_effect=lambda name: fake):
        with pytest.raises(HTTPException) as exc:
            getattr(profile, helper)(USER_ID)

    assert exc.value.status_code == 404


@pytest.mark.parametrize("helper", ["_get_or_create_settings", "_get_or_create_profile"])
def test_lost_race_with_an_empty_reread_is_404_not_a_made_up_row(helper):
    """DO NOTHING returned [] (the row existed), yet the re-read finds nothing:
    the row vanished, e.g. cascaded away by a hard-deleted `users` row. That
    is a 404, never a synthesized {"user_id": ...} served as a 200."""
    from routes import profile

    fake = _SettingsTable()
    fake.upsert = MagicMock(return_value=[])
    with patch_profile_table(side_effect=lambda name: fake):
        with pytest.raises(HTTPException) as exc:
            getattr(profile, helper)(USER_ID)

    assert exc.value.status_code == 404
    assert fake.selects == 2


def test_settings_get_for_a_lost_race_with_vanished_row_answers_404():
    fake = _SettingsTable()
    fake.upsert = MagicMock(return_value=[])
    with _mock_self(), patch_profile_table(side_effect=lambda name: fake):
        r = client.get(f"/api/profile/{USER_ID}/settings")

    assert r.status_code == 404
    assert "etag" not in {k.lower() for k in r.headers}


def test_settings_get_for_a_hard_deleted_users_row_answers_404():
    fake = _SettingsTable()
    fake.upsert = MagicMock(side_effect=_pg_error(409, {"code": "23503"}))
    with _mock_self(), patch_profile_table(side_effect=lambda name: fake):
        r = client.get(f"/api/profile/{USER_ID}/settings")

    assert r.status_code == 404
    assert r.json()["detail"] == "User not found"


@pytest.mark.parametrize(
    "err",
    [
        pytest.param(lambda: _pg_error(409, {"code": "23505"}), id="other-409-sqlstate"),
        pytest.param(lambda: _pg_error(409), id="409-non-json-body"),
        pytest.param(lambda: _pg_error(500, {"code": "23503"}), id="fk-code-but-not-409"),
    ],
)
def test_other_create_errors_still_propagate(err):
    """Only the FK-violation 409 is a missing user; anything else stays loud."""
    import httpx

    from routes import profile

    fake = _SettingsTable()
    fake.upsert = MagicMock(side_effect=err())
    with patch_profile_table(side_effect=lambda name: fake):
        with pytest.raises(httpx.HTTPStatusError):
            profile._get_or_create_settings(USER_ID)


@pytest.mark.parametrize(
    ("helper", "table_name", "cols"),
    [
        ("_get_or_create_settings", "user_settings", "_SETTINGS_COLS"),
        ("_get_or_create_profile", "user_profiles", "_PROFILE_COLS"),
    ],
)
def test_get_or_create_sends_do_nothing_on_the_wire(helper, table_name, cols):
    """End to end through the real db.connection (only its httpx client is
    faked): the create the profile helpers issue must reach PostgREST as an
    ON CONFLICT (user_id) DO NOTHING (`Prefer: resolution=ignore-duplicates`),
    projected to the columns the SELECT reads. The fakes above only see the
    kwargs; this pins what actually goes out."""
    import db.connection as dbconn
    from routes import profile
    from services.profile import users as profile_users

    def _resp(payload):
        r = MagicMock()
        r.json.return_value = payload
        r.raise_for_status.return_value = None
        return r

    with patch.object(dbconn, "_client") as http:
        http.get.return_value = _resp([])  # no row yet
        http.post.return_value = _resp([{"user_id": USER_ID}])
        getattr(profile, helper)(USER_ID)

    assert http.post.call_count == 1
    call = http.post.call_args
    assert call.args[0].endswith(f"/{table_name}")
    prefer = call.kwargs["headers"]["Prefer"]
    assert "resolution=ignore-duplicates" in prefer, prefer
    assert "resolution=merge-duplicates" not in prefer, prefer
    assert call.kwargs["params"] == {"on_conflict": "user_id", "select": getattr(profile_users, cols)}
    assert call.kwargs["json"] == {"user_id": USER_ID}


def test_upsert_without_columns_sends_no_projection():
    """Other upsert callers (no `columns=`) keep PostgREST's full
    representation: no `select=` is added."""
    import db.connection as dbconn

    with patch.object(dbconn, "_client") as client_mock:
        dbconn.table("user_settings").upsert({"user_id": USER_ID}, on_conflict="user_id")
        assert client_mock.post.call_args.kwargs["params"] == {"on_conflict": "user_id"}


# ── GET /api/profile/{user_id} never writes (#678 item 2) ───────────────────

class TestPublicProfileNeverWrites:
    """The cross-user projection used to CREATE the target's missing
    `user_profiles` and `user_settings` rows — through `_get_user_or_404` and
    `_get_or_create_settings` — before it looked at the viewer at all. So an
    unauthenticated GET of any existing account id wrote two rows, and the
    #674 get-or-create race was reachable from outside the account entirely.
    It now reads with defaults.
    """

    LIVE_USER = {"id": USER_ID, "email": None, "streak_count": 0,
                 "created_at": "2025-01-01"}
    #: Active today, so the effective streak (#767) is the stored count.
    STREAKING_USER = {"id": USER_ID, "email": None, "streak_count": 3,
                      "last_active_date": datetime.now(timezone.utc).date().isoformat(),
                      "created_at": "2025-01-01"}

    def _tables(self, *, profile_row=None, settings_row=None, user_row=None):
        """table() factory over an account with NO profile/settings rows by
        default, recording every call so a write can be asserted against."""
        mocks: dict = {}

        def factory(name):
            if name not in mocks:
                m = MagicMock()
                rows = {
                    "users": [dict(user_row or self.LIVE_USER)],
                    "user_profiles": [profile_row] if profile_row else [],
                    "user_settings": [settings_row] if settings_row else [],
                }.get(name, [])
                m.select.return_value = rows
                m.upsert.return_value = [{"user_id": USER_ID}]
                m.insert.return_value = []
                m.update.return_value = []
                mocks[name] = m
            return mocks[name]

        return factory, mocks

    @staticmethod
    def _writes(mock) -> list:
        return [c for c in mock.method_calls
                if c[0] in ("upsert", "insert", "update", "delete")]

    @pytest.mark.parametrize("viewer", [None, VIEWER_ID, USER_ID],
                             ids=["anonymous", "another-user", "the-owner"])
    def test_a_missing_profile_or_settings_row_is_never_created(self, viewer):
        factory, mocks = self._tables()
        with patch_profile_table(side_effect=factory), _viewer(viewer):
            r = client.get(f"/api/profile/{USER_ID}")

        assert r.status_code == 200
        assert self._writes(mocks["user_profiles"]) == []
        assert self._writes(mocks["user_settings"]) == []
        # Nothing else on the request path writes either.
        for name, mock in mocks.items():
            assert self._writes(mock) == [], f"{name} was written by a GET"

    def test_the_rowless_account_reads_as_the_defaults_the_row_would_have_held(self):
        """`profile_visibility` defaults to 'public', so the projection is the
        extended one, with empty personal fields — what the freshly created
        all-defaults rows produced before."""
        factory, _ = self._tables()
        with patch_profile_table(side_effect=factory), _viewer(VIEWER_ID):
            data = client.get(f"/api/profile/{USER_ID}").json()

        assert data["id"] == USER_ID
        assert data["name"] == ""
        assert data["username"] is None
        assert data["majors"] == [] and data["minors"] == []
        assert data["equipped_cosmetics"] == {}
        assert data["stats"]["streak_count"] == 0

    def test_an_existing_row_is_still_read_in_full(self):
        factory, _ = self._tables(
            profile_row=dict(FULL_PROFILE_ROW),
            settings_row={"user_id": USER_ID, "profile_visibility": "public"},
            user_row=self.STREAKING_USER,
        )
        with patch_profile_table(side_effect=factory), _viewer(VIEWER_ID):
            data = client.get(f"/api/profile/{USER_ID}").json()
        _assert_full_profile(data)

    def test_a_missing_users_row_is_still_a_404(self):
        """The read-only path keeps `_live_user_or_404`'s answer: not creating
        rows must not turn a missing account into a 200 of defaults."""
        def factory(name):
            m = MagicMock()
            m.select.return_value = []
            return m

        with patch_profile_table(side_effect=factory), _viewer(None):
            assert client.get(f"/api/profile/{USER_ID}").status_code == 404

    def test_the_read_only_helper_returns_an_empty_dict_not_a_stub(self):
        """#723 took the made-up `{"user_id": ...}` off the get-or-create
        helper because PATCH callers believed it was a row; the read helper
        must not reintroduce one."""
        from services.profile import users as profile_users

        def factory(name):
            m = MagicMock()
            m.select.return_value = []
            return m

        with patch_profile_table(side_effect=factory):
            assert profile_users._read_settings(USER_ID) == {}
            assert profile_users._read_profile(USER_ID) == {}

    @pytest.mark.parametrize("path", ["/settings", ""])
    def test_the_owners_own_paths_still_create_their_rows(self, path):
        """The fix is scoped to the cross-user projection: GET /settings (the
        owner's own first load, #674's journey) still creates."""
        from services.profile import users as profile_users

        factory, mocks = self._tables()
        with patch_profile_table(side_effect=factory):
            if path == "/settings":
                profile_users._get_or_create_settings(USER_ID)
                assert self._writes(mocks["user_settings"])
            else:
                profile_users._get_or_create_profile(USER_ID)
                assert self._writes(mocks["user_profiles"])
