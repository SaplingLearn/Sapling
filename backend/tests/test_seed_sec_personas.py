"""The security range's persona seed (db/seed_sec_personas.py), against a
recording writer: each trust boundary gets the account it needs."""
from __future__ import annotations

from db import seed_local_rich as rich
from db import seed_sec_personas as seed
from sec_range import personas as p
from services.encryption import bind, decrypt_if_present


class _Writer:
    def __init__(self):
        self.rows: dict[str, list[dict]] = {}

    def upsert(self, table_name, row, on_conflict):
        for key in on_conflict.split(","):
            assert key in row, f"{table_name} upsert lacks its conflict key {key}"
        self.rows.setdefault(table_name, []).append(row)


def _seed() -> _Writer:
    w = _Writer()
    seed.seed_outsider_school(w)
    seed.seed_users(w)
    seed.seed_enrollments(w)
    seed.seed_settings(w)
    return w


def test_outsider_course_shares_the_victims_code_at_another_school():
    w = _seed()
    (course,) = w.rows["courses"]
    rich_cs = next(c for c in rich._COURSES if c[0] == rich.COURSE_CS)
    assert course["course_code"] == rich_cs[1]
    assert course["school_id"] == p.OUTSIDER_SCHOOL_ID != rich.SCHOOL_ID


def test_personas_are_approved_and_only_the_deleted_one_is_deleted():
    users = {u["id"]: u for u in _seed().rows["users"]}
    assert set(users) == {p.OUTSIDER, p.OPTOUT, p.DELETED}
    assert all(u["is_approved"] for u in users.values())
    assert users[p.DELETED].get("deleted_at")
    assert "deleted_at" not in users[p.OUTSIDER] and "deleted_at" not in users[p.OPTOUT]


def test_account_columns_are_sealed_to_their_own_rows():
    w = _seed()
    for u in w.rows["users"]:
        assert decrypt_if_present(u["email"], bind=bind("users", "email", u["id"])).endswith(".test")
    for prof in w.rows["user_profiles"]:
        assert decrypt_if_present(prof["name"], bind=bind("user_profiles", "name", prof["user_id"]))


def test_enrollments_and_the_opt_out():
    w = _seed()
    enrolled = {(e["user_id"], e["offering_id"]) for e in w.rows["enrollments"]}
    assert enrolled == {(p.OUTSIDER, p.OUTSIDER_OFFERING_ID), (p.OPTOUT, rich.OFF_CS_S26)}
    assert w.rows["user_settings"] == [{"user_id": p.OPTOUT, "share_class_context": False}]
