"""The friends service against the status rules the database now enforces.

`20261203*_schema_hardening_permission_narrowings.sql` (schema audit 2026-12,
M4) adds a fourth friend-request status, 'unfriended', and two triggers:

* deleting a friendship retires the accepted request between the two;
* a status may only move pending -> accepted | declined, declined |
  unfriended | accepted -> pending, and accepted -> unfriended. Anything else
  is refused for every role, the service role included.

`_Db` below is those rules in Python (the SQL itself is pinned by
tests/integration/test_permission_narrowings_db.py). The tests drive
`services/social/friends.py` through whole flows against it, so a service
write the trigger would refuse fails here, and the two things the brief asks
to keep working are pinned: after an unfriend, and after a decline, a NEW
request can still be sent and accepted.

`_Db(migrated=False)` is the database BEFORE the migration (three statuses,
no triggers): the same code must still work there, because deploy order is
not guaranteed.
"""
from __future__ import annotations

import itertools
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest

from models import FriendRequestBody
from services.social import friends
from services.social.errors import Conflict, RateLimited

A, B = "user_a", "user_b"

#: (old, new) pairs the status trigger lets a non-token role make.
LEGAL = {
    ("pending", "accepted"), ("pending", "declined"),
    ("declined", "pending"), ("unfriended", "pending"), ("accepted", "pending"),
    ("accepted", "unfriended"),
}


class Refused(Exception):
    """The database refused a statement (a CHECK or the status trigger)."""


def _matches(row: dict, filters: dict) -> bool:
    for key, cond in (filters or {}).items():
        assert cond.startswith("eq."), f"the fake only knows eq. filters, got {key}={cond}"
        if str(row.get(key)) != cond[3:]:
            return False
    return True


class _Db:
    def __init__(self, *, migrated: bool = True):
        self.migrated = migrated
        self.requests: list[dict] = []
        self.friendships: list[dict] = []
        self.transitions: list[tuple[str, str]] = []
        self.fail_friendship_write = False
        self._ids = itertools.count(1)

    def _check_status(self, status: str) -> None:
        allowed = {"pending", "accepted", "declined"} | ({"unfriended"} if self.migrated else set())
        if status not in allowed:
            raise Refused(f"friend_requests_status_check: {status}")

    def _set_status(self, row: dict, status: str) -> None:
        if status == row["status"]:
            return
        self._check_status(status)
        if self.migrated and (row["status"], status) not in LEGAL:
            raise Refused(f"friend request status cannot go from {row['status']} to {status}")
        self.transitions.append((row["status"], status))
        row["status"] = status

    def status(self, sender: str, recipient: str) -> str | None:
        for r in self.requests:
            if (r["from_user_id"], r["to_user_id"]) == (sender, recipient):
                return r["status"]
        return None

    def are_friends(self, a: str, b: str) -> bool:
        pairs = {(f["user_id"], f["friend_id"]) for f in self.friendships}
        return (a, b) in pairs and (b, a) in pairs

    def table(self, name: str):
        handle = MagicMock()
        rows = {"friend_requests": self.requests, "friendships": self.friendships}[name]

        def select(columns="*", filters=None, **_kw):
            return [dict(r) for r in rows if _matches(r, filters)]

        def insert(row, **_kw):
            assert name == "friend_requests"
            new = {"id": f"req-{next(self._ids)}", "responded_at": None, "created_at": "t0", **row}
            self._check_status(new["status"])
            if self.status(new["from_user_id"], new["to_user_id"]) is not None:
                raise Refused("friend_requests_from_user_id_to_user_id_key")
            rows.append(new)
            return [dict(new)]

        def update(data, filters=None, **_kw):
            assert name == "friend_requests"
            hit = [r for r in rows if _matches(r, filters)]
            for r in hit:
                if "status" in data:
                    self._set_status(r, data["status"])
                r.update({k: v for k, v in data.items() if k != "status"})
            return [dict(r) for r in hit]

        def upsert(new_rows, on_conflict=None, **_kw):
            assert name == "friendships" and on_conflict == "user_id,friend_id"
            if self.fail_friendship_write:
                raise RuntimeError("friendships write failed")
            for row in new_rows:
                if not any(_matches(f, {k: f"eq.{v}" for k, v in row.items()}) for f in rows):
                    rows.append(dict(row))
            return [dict(r) for r in new_rows]

        def delete(filters=None, **_kw):
            gone = [r for r in rows if _matches(r, filters)]
            for r in gone:
                rows.remove(r)
                if name == "friendships" and self.migrated:
                    # trg_friendships_retire_request
                    for req in self.requests:
                        pair = {req["from_user_id"], req["to_user_id"]}
                        if req["status"] == "accepted" and pair == {r["user_id"], r["friend_id"]}:
                            self._set_status(req, "unfriended")
            return [dict(r) for r in gone]

        handle.select.side_effect = select
        handle.insert.side_effect = insert
        handle.update.side_effect = update
        handle.upsert.side_effect = upsert
        handle.delete.side_effect = delete
        return handle


@pytest.fixture(params=[True, False], ids=["migrated", "before_the_migration"])
def db(request, monkeypatch):
    fake = _Db(migrated=request.param)
    monkeypatch.setattr(friends, "table", fake.table)
    monkeypatch.setattr(friends, "live_user_ids", lambda ids: set(ids))
    monkeypatch.setattr(friends, "_can_see", lambda _a, _b: True)
    monkeypatch.setattr(friends, "check_achievements", lambda *_a: None)
    return fake


def _send(sender: str, recipient: str) -> dict:
    return friends.send_friend_request(
        FriendRequestBody(from_user_id=sender, to_user_id=recipient))["request"]


def _backdate_the_decline(db: _Db, sender: str, recipient: str) -> None:
    past = datetime.now(timezone.utc) - friends.DECLINE_COOLDOWN - timedelta(days=1)
    for r in db.requests:
        if (r["from_user_id"], r["to_user_id"]) == (sender, recipient):
            r["responded_at"] = past.isoformat()


def test_after_an_unfriend_a_new_request_can_be_sent_and_accepted(db):
    first = _send(A, B)
    assert friends.accept_friend_request(first["id"], B) == {"accepted": True}
    assert db.are_friends(A, B)

    assert friends.remove_friend(B, A) == {"removed": True}
    assert not db.friendships
    # The database retires the consent with the friendship; before the
    # migration the row simply stays accepted, as it always did.
    assert db.status(A, B) == ("unfriended" if db.migrated else "accepted")

    again = _send(A, B)                          # the same sender asks again
    assert again["id"] == first["id"] and again["status"] == "pending"
    assert again["responded_at"] is None
    assert friends.accept_friend_request(again["id"], B) == {"accepted": True}
    assert db.are_friends(A, B)

    friends.remove_friend(A, B)
    other = _send(B, A)                          # or the other one does: a row of its own
    assert other["id"] != first["id"] and other["status"] == "pending"
    assert friends.accept_friend_request(other["id"], A) == {"accepted": True}
    assert db.are_friends(A, B)


def test_a_declined_request_is_never_accepted_and_a_new_one_still_works(db):
    req = _send(A, B)
    assert friends.decline_friend_request(req["id"], B) == {"declined": True}
    assert db.status(A, B) == "declined"

    # The recipient changing their mind is not an accept: the sender has to ask again.
    with pytest.raises(Conflict):
        friends.accept_friend_request(req["id"], B)
    assert db.status(A, B) == "declined" and not db.friendships
    assert ("declined", "accepted") not in db.transitions

    with pytest.raises(RateLimited):             # not straight back into the inbox
        _send(A, B)
    _backdate_the_decline(db, A, B)
    again = _send(A, B)
    assert again["status"] == "pending"
    assert friends.accept_friend_request(again["id"], B) == {"accepted": True}
    assert db.are_friends(A, B)


def test_an_accept_whose_friendship_write_fails_hands_the_request_back(db):
    req = _send(A, B)
    db.fail_friendship_write = True
    with pytest.raises(RuntimeError):
        friends.accept_friend_request(req["id"], B)
    # accepted -> pending: one of the moves the trigger keeps for the service.
    assert db.status(A, B) == "pending" and not db.friendships
    db.fail_friendship_write = False
    assert friends.accept_friend_request(req["id"], B) == {"accepted": True}


def test_mutual_requests_are_both_retired_by_one_unfriend(db):
    ab, ba = _send(A, B), _send(B, A)
    assert friends.accept_friend_request(ab["id"], B) == {"accepted": True}
    assert friends.accept_friend_request(ba["id"], A) == {"accepted": True}   # resolves the twin
    assert (db.status(A, B), db.status(B, A)) == ("accepted", "accepted")
    friends.remove_friend(B, A)
    expected = "unfriended" if db.migrated else "accepted"
    assert (db.status(A, B), db.status(B, A)) == (expected, expected)
    assert _send(B, A)["status"] == "pending"
    assert _send(A, B)["status"] == "pending"


def test_the_service_never_makes_a_move_the_trigger_refuses(db):
    # Every flow above in one run, plus the retries and the cancel: the fake
    # raises Refused on an illegal move, so reaching the end is the assertion.
    req = _send(A, B)
    with pytest.raises(Conflict):
        _send(A, B)                                              # already pending
    assert friends.cancel_friend_request(req["id"], A) == {"cancelled": True}
    req = _send(A, B)
    friends.accept_friend_request(req["id"], B)
    assert friends.accept_friend_request(req["id"], B) == {"accepted": True}   # double click
    with pytest.raises(Conflict):
        friends.decline_friend_request(req["id"], B)             # a friendship stands
    with pytest.raises(Conflict):
        _send(A, B)                                              # already friends
    friends.remove_friend(B, A)
    with pytest.raises(Conflict):
        friends.accept_friend_request(req["id"], B)              # retired, not pending
    with pytest.raises(Conflict):
        friends.decline_friend_request(req["id"], B)
    req = _send(A, B)
    friends.decline_friend_request(req["id"], B)
    assert friends.decline_friend_request(req["id"], B) == {"declined": True}  # double click
    assert set(db.transitions) <= LEGAL


def test_the_service_never_writes_the_retired_status_itself(db):
    # 'unfriended' is the database's to write (the trigger on friendships).
    # Code that wrote it would be refused by the status CHECK wherever this
    # release runs before the migration.
    req = _send(A, B)
    friends.accept_friend_request(req["id"], B)
    friends.remove_friend(B, A)
    _send(A, B)
    by_trigger = [t for t in db.transitions if t[1] == "unfriended"]
    assert len(by_trigger) == (1 if db.migrated else 0)
