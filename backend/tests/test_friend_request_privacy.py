"""P1-04: a friend request only reaches someone the sender could already see.

`send_friend_request` used to accept any live account id. Public room
listings carry their owners' ids, and the sender's own request list names
the recipient (decrypted), so any student could read the display name of a
private student, or one at another school, by sending them a request. The
send was also an existence oracle: 404 for an unknown id, 200/409 for a real
one.

Now a request is allowed only to a room-mate, or to a student the sender's
directory lists (same school, profile not private, listable account: the
`GET /api/social/students` rules). Everyone else, and every id that names
nobody, gets the same 404 body.
"""
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from main import app
from tests.split_patches import patch_social
from tests.test_social_state_machines import FakeDB

client = TestClient(app)

SCHOOL_A = {"me", "peer", "private_peer", "stub_peer", "waitlisted_peer"}


def _user(uid, **kw):
    return {"id": uid, "email": f"{uid}@example.test", "deleted_at": None,
            "is_approved": True, **kw}


@pytest.fixture
def db():
    fake = FakeDB(
        users=[
            _user("me"),
            _user("peer"),
            _user("private_peer"),
            _user("stub_peer", email=None),
            _user("waitlisted_peer", is_approved=False),
            _user("elsewhere"),            # another school
            _user("roommate_elsewhere"),   # another school, shares a room
            _user("private_roommate"),     # another school, private, shares a room
            _user("gone", deleted_at="2026-11-01T00:00:00+00:00"),
        ],
        user_settings=[
            {"user_id": "private_peer", "profile_visibility": "private"},
            {"user_id": "private_roommate", "profile_visibility": "private"},
            {"user_id": "elsewhere", "profile_visibility": "public"},
        ],
        room_members=[
            {"room_id": "room1", "user_id": "me"},
            {"room_id": "room1", "user_id": "roommate_elsewhere"},
            {"room_id": "room1", "user_id": "private_roommate"},
            {"room_id": "room2", "user_id": "elsewhere"},
        ],
        friendships=[],
        friend_requests=[],
    )

    def peers(user_id):
        return set(SCHOOL_A) if user_id in SCHOOL_A else {user_id}

    with patch_social("table", side_effect=fake.table), \
         patch("services.social.directory.gate_open", return_value=False), \
         patch("services.social.friends.academics.school_peer_user_ids", side_effect=peers), \
         patch_social("get_display_names",
                      side_effect=lambda ids: {i: f"Name of {i}" for i in ids}):
        # live_user_ids lives in services/profiles and reads its own `table`.
        with patch("services.profiles.table", side_effect=fake.table):
            yield fake


def _send(to, frm="me"):
    return client.post("/api/social/friends/request",
                       json={"from_user_id": frm, "to_user_id": to})


def _body(r):
    """The response body minus the per-request correlation id."""
    return {k: v for k, v in r.json().items() if k != "request_id"}


def _missing():
    r = _send("nobody_by_this_id")
    assert r.status_code == 404
    return _body(r)


class TestRefusedLookExactlyLikeAMissingAccount:
    @pytest.mark.parametrize("target", [
        "private_peer",        # same school, private profile
        "elsewhere",           # another school, public
        "stub_peer",           # same school, not a listable account
        "waitlisted_peer",     # same school, no access
        "gone",                # soft-deleted
    ])
    def test_refused_target_is_the_missing_account_answer(self, db, target):
        missing = _missing()
        r = _send(target)
        assert r.status_code == 404
        assert _body(r) == missing == {"detail": "User not found"}
        assert db.rows("friend_requests") == []

    def test_a_room_left_is_no_longer_a_way_in(self, db):
        db.data["room_members"] = [
            r for r in db.rows("room_members") if r["user_id"] != "roommate_elsewhere"
        ]
        r = _send("roommate_elsewhere")
        assert r.status_code == 404
        assert _body(r) == _missing()


class TestAllowed:
    def test_same_school_visible_student(self, db):
        r = _send("peer")
        assert r.status_code == 200
        assert db.rows("friend_requests")[0]["to_user_id"] == "peer"

    def test_room_mate_at_another_school(self, db):
        assert _send("roommate_elsewhere").status_code == 200

    def test_private_room_mate(self, db):
        """Room-mates already see each other's names in the room."""
        assert _send("private_roommate").status_code == 200

    def test_pending_and_already_friends_still_answer_honestly(self, db):
        assert _send("peer").status_code == 200
        r = _send("peer")
        assert r.status_code == 409
        assert r.json()["detail"] == "Request already pending"
        db.data["friendships"] = [{"user_id": "me", "friend_id": "elsewhere"}]
        r = _send("elsewhere")
        assert r.status_code == 409
        assert r.json()["detail"] == "Already friends"


class TestListingsUnaffected:
    def test_incoming_request_from_someone_the_recipient_cannot_see(self, db):
        """A private student at another school who sent ME a request still
        shows up in my incoming list (they chose to reveal themselves), and I
        can accept it."""
        db.data["friend_requests"] = [{
            "id": "fr1", "from_user_id": "private_roommate", "to_user_id": "me",
            "status": "pending", "created_at": "2026-11-30T00:00:00+00:00",
        }]
        db.data["room_members"] = []
        with patch_social("check_achievements"):
            r = client.get("/api/social/friends/requests?user_id=me")
            assert r.status_code == 200
            assert [i["name"] for i in r.json()["incoming"]] == ["Name of private_roommate"]
            r = client.post("/api/social/friends/requests/fr1/accept?user_id=me")
        assert r.status_code == 200
        assert {"user_id": "me", "friend_id": "private_roommate"} in db.rows("friendships")

    def test_outgoing_lists_an_allowed_request(self, db):
        assert _send("peer").status_code == 200
        r = client.get("/api/social/friends/requests?user_id=me")
        assert [o["to_user_id"] for o in r.json()["outgoing"]] == ["peer"]
