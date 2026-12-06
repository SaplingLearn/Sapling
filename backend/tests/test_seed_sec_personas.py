"""The security range's persona seed (db/seed_sec_personas.py), against a
recording writer: each trust boundary gets the account it needs."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta

from db import seed_local_rich as rich
from db import seed_sec_personas as seed
from sec_range import personas as p
from services.encryption import bind, decrypt_if_present, decrypt_json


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
    seed.seed_victim_objects(w)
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


def test_the_deleted_persona_is_inside_the_purge_grace_whenever_it_is_seeded():
    """A fixed date would age out of the 30-day grace; the seed's is relative."""
    users = {u["id"]: u for u in _seed().rows["users"]}
    when = datetime.strptime(users[p.DELETED]["deleted_at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC)
    assert timedelta(0) < datetime.now(UTC) - when < timedelta(days=2)
    later = datetime(2030, 6, 1, tzinfo=UTC)
    assert seed.deleted_at(later) == "2030-05-31T00:00:00Z"


def test_every_mapped_victim_object_the_seed_adds_is_the_victims():
    w = _seed()
    (folder,) = w.rows["document_folders"]
    (fset,) = w.rows["flashcard_sets"]
    (req,) = w.rows["friend_requests"]
    (attempt,) = w.rows["quiz_attempts"]
    assert folder["id"] == p.VICTIM_OBJECTS["folder_id"] and folder["user_id"] == p.VICTIM
    assert fset["id"] == p.VICTIM_OBJECTS["set_id"] and fset["user_id"] == p.VICTIM
    assert req["id"] == p.VICTIM_OBJECTS["request_id"] and req["from_user_id"] == p.VICTIM
    assert {(f["user_id"], f["friend_id"]) for f in w.rows["friendships"]} == {
        (p.VICTIM, p.VICTIM_OBJECTS["friend_id"]), (p.VICTIM_OBJECTS["friend_id"], p.VICTIM)}
    assert attempt["id"] == p.VICTIM_OBJECTS["attempt_id"] and attempt["user_id"] == p.VICTIM


def test_the_victims_attempt_is_resumable():
    """In progress and in the wire shape, or the resume route 409s and the
    quiz routes have no positive control."""
    from services.quiz.wire import _is_wire_question

    (attempt,) = _seed().rows["quiz_attempts"]
    assert "completed_at" not in attempt and "abandoned_at" not in attempt
    questions = decrypt_json(attempt["questions_json"],
                             bind=bind("quiz_attempts", "questions_json", attempt["id"]))
    assert questions and all(_is_wire_question(q) for q in questions)
