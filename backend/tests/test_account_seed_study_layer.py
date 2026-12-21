"""The study layer a seeded account gets (docs/design/seed-unification.md §5):
upcoming work around the seed day, a course outline under the real evidence
hash, per-concept flashcard decks with review state and saved sets, open and
abandoned quizzes plus quiz digests, tutor sessions with one today, and
study guides of more than one goal and depth.

Pure where it can be: ``build_rows`` over every real pack, at a seed moment
early in the (UTC) day, so a row placed "a little while ago" today is tested
against midnight as well as against now. One test runs ``seed_account`` on the
in-memory PostgREST stand-in to check the outline is written with its hash.
"""
from __future__ import annotations

from datetime import date, datetime, timezone

import pytest

from agents.topic_checklist import TopicOutline
from services.account_seed import seeder
from services.account_seed.packs import PACKS
from services.account_seed.schema import MajorPack
from services.account_seed.seeder import ResolvedCourse, build_rows
from services.encryption import bind, decrypt_json
from tests.test_account_seeder import TODAY, USER, _course, db  # noqa: F401 — the fixture

TERM_START = date(2026, 5, 18)  # the long Fall-2026 term
SEED_DAY = date(2026, 12, 14)
NOW = datetime(2026, 12, 14, 0, 25, tzinfo=timezone.utc)  # 25 minutes into the day


def _rows(key: str) -> dict[str, list[dict]]:
    pack = PACKS[key]
    resolved = [ResolvedCourse(course_id=f"course-{i}", offering_id=f"offering-{i}", name=c.name)
                for i, c in enumerate(pack.courses)]
    return build_rows(USER, pack, resolved, term_start=TERM_START, today=SEED_DAY, now=NOW)


def _when(value: str) -> datetime:
    return datetime.fromisoformat(value)


@pytest.fixture(scope="module", params=list(PACKS))
def seeded(request):
    return request.param, _rows(request.param)


def test_nothing_is_dated_after_the_seed_except_due_dates(seeded):
    key, rows = seeded
    for name, table_rows in rows.items():
        for row in table_rows:
            for column, value in row.items():
                if not column.endswith("_at") or "due" in column or not isinstance(value, str):
                    continue
                assert _when(value) <= NOW, (key, name, column, value)


def test_upcoming_work_is_dated_around_the_seed_day(seeded):
    key, rows = seeded
    by_enrollment: dict[str, list[dict]] = {}
    for a in rows["assignments"]:
        by_enrollment.setdefault(a["enrollment_id"], []).append(a)
    for items in by_enrollment.values():
        days = [(date.fromisoformat(a["due_date"]) - SEED_DAY).days for a in items]
        assert any(1 <= d <= 14 for d in days), (key, days)
        assert all(date.fromisoformat(a["due_date"]) >= TERM_START for a in items)
        # Graded exactly when past due.
        for a, d in zip(items, days, strict=True):
            if a["points_earned"] is not None:
                assert d < 0, (key, a["title"])


def test_outline_is_a_valid_outline_of_the_seeded_evidence(seeded):
    key, rows = seeded
    outlines = rows["topic_checklists"]
    assert len(outlines) == len(rows["enrollments"])
    docs = {f"document:{d['id']}" for d in rows["documents"]}
    assignments = {a["id"]: a for a in rows["assignments"]}
    nodes = {n["id"] for n in rows["graph_nodes"]}
    for row in outlines:
        assert row["input_hash"] is None  # filled in by seed_account once the evidence is in
        outline = TopicOutline.model_validate(
            decrypt_json(row["content"], bind=bind("topic_checklists", "content", row)))
        units = [t for t in outline.topics if not t.parent]
        assert 2 <= len(units) <= 4, key
        for topic in outline.topics:
            assert set(topic.source_ids) <= docs
            assert all(assignments[a]["enrollment_id"] == row["enrollment_id"]
                       for a in topic.assessment_ids)
            assert set(topic.concept_ids) <= nodes
        concepts = [t for t in outline.topics if t.parent]
        assert all(len(t.concept_ids) == 1 for t in concepts)
        assert any(t.assessment_ids for t in concepts), key
    # Each midterm (the study guide's exam) is linked to the concepts it covers.
    linked = {a for row in outlines for t in TopicOutline.model_validate(decrypt_json(
        row["content"], bind=bind("topic_checklists", "content", row))).topics
        for a in t.assessment_ids}
    assert {g["exam_id"] for g in rows["study_guides"]} <= linked, key


def test_flashcards_are_per_concept_decks_with_review_state(seeded):
    key, rows = seeded
    tiers = {n["concept_name"]: n["mastery_tier"] for n in rows["graph_nodes"]}
    cards = rows["flashcards"]
    assert all(c["topic"] in tiers for c in cards), key
    for card in cards:
        reviewed = card["last_reviewed_at"] is not None
        assert reviewed == (card["times_reviewed"] > 0) == (card["last_rating"] is not None)
        if tiers[card["topic"]] == "unexplored":
            assert not reviewed
        if reviewed:
            assert card["last_rating"] in (1, 2, 3)
            assert _when(card["last_reviewed_at"]) >= _when(card["created_at"])
    assert any(c["last_reviewed_at"] and _when(c["last_reviewed_at"]).date() == SEED_DAY
               for c in cards), key
    # Reviewed cards are scheduled (some due now, some later); new ones are not.
    assert all((c.get("due_at") is not None) == (c["times_reviewed"] > 0) for c in cards), key
    due = [_when(c["due_at"]) <= NOW for c in cards if c.get("due_at")]
    assert any(due) and not all(due), key


def test_flashcard_sets_name_concepts_and_link_exams(seeded):
    key, rows = seeded
    sets = rows["flashcard_sets"]
    concepts = {(n["course_id"], n["concept_name"]) for n in rows["graph_nodes"]}
    assignments = {a["id"]: a for a in rows["assignments"]}
    assert {s["course_id"] for s in sets} == {n["course_id"] for n in rows["graph_nodes"]}
    for s in sets:
        assert s["concepts"]
        assert all((s["course_id"], c) in concepts for c in s["concepts"])
        assert set(s["options"]) == {"only_due", "shuffle"}
    linked = [assignments[s["exam_id"]] for s in sets if s["exam_id"]]
    assert any(date.fromisoformat(a["due_date"]) > SEED_DAY for a in linked), key


def test_quizzes_include_an_open_and_an_abandoned_attempt(seeded):
    key, rows = seeded
    attempts = rows["quiz_attempts"]
    open_ = [a for a in attempts if a["completed_at"] is None and a["abandoned_at"] is None]
    abandoned = [a for a in attempts if a["abandoned_at"] is not None]
    assert len(open_) == 1 and abandoned, key
    [attempt] = open_
    assert _when(attempt["created_at"]).date() == SEED_DAY
    assert attempt["score"] is None and attempt["answers_json"] is None
    for a in abandoned:
        assert a["completed_at"] is None and a["score"] is None
        assert _when(a["abandoned_at"]) > _when(a["created_at"])
    answered = {r["attempt_id"] for r in rows["quiz_responses"]}
    assert attempt["id"] in answered and all(a["id"] in answered for a in abandoned)
    for a in attempts:
        if a["completed_at"] is not None:
            assert a["score"] is not None and a["answers_json"] is not None


def test_quiz_digests_are_sealed_on_their_natural_key(seeded):
    key, rows = seeded
    digests = rows["quiz_context"]
    assert digests, key
    finished = {a["concept_node_id"] for a in rows["quiz_attempts"] if a["completed_at"]}
    for row in digests:
        assert row["concept_node_id"] in finished
        context = decrypt_json(row["context_json"], bind=bind("quiz_context", "context_json", row))
        assert context["schema_version"] == 2
        assert context["weak_areas"] and context["common_mistakes"]
        assert context["recommended_difficulty"] in ("easy", "medium", "hard")


def test_tutor_sessions_include_one_today_with_minutes(seeded):
    key, rows = seeded
    sessions = rows["sessions"]
    messages: dict[str, list[datetime]] = {}
    for m in rows["messages"]:
        messages.setdefault(m["session_id"], []).append(_when(m["created_at"]))
    today = [s for s in sessions if _when(s["started_at"]).date() == SEED_DAY]
    assert today, key
    for s in today:
        stamps = messages[s["id"]]
        assert all(t.date() == SEED_DAY for t in stamps)
        assert max(stamps) > min(stamps)  # a measurable length for the daily minutes
    for s in sessions:
        if s["ended_at"] is None:
            assert s["summary_json"] is None
        else:
            assert _when(s["ended_at"]) == max(messages[s["id"]])


def test_study_guides_vary_goal_and_depth_and_cite_materials(seeded):
    key, rows = seeded
    guides = rows["study_guides"]
    docs = {d["id"] for d in rows["documents"]}
    assert len({(g["goal"], g["depth"]) for g in guides}) > 1, key
    for g in guides:
        assert g["material_ids"] and set(g["material_ids"]) <= docs


def test_review_state_follows_the_concept_tier():
    rows = _rows("cs")
    by_tier: dict[str, list[dict]] = {}
    tiers = {n["concept_name"]: n["mastery_tier"] for n in rows["graph_nodes"]}
    for card in rows["flashcards"]:
        by_tier.setdefault(tiers[card["topic"]], []).append(card)
    assert all(c["last_rating"] == 3 for c in by_tier["mastered"])
    assert all(c["times_reviewed"] == 0 for c in by_tier.get("unexplored", []))
    struggling = by_tier.get("struggling", []) + by_tier.get("learning", [])
    assert any(c["last_rating"] in (1, 2) for c in struggling)


# ── seed_account writes the outline under the evidence hash ─────────────────


def _pack_with_units() -> MajorPack:
    courses = [_course(n) for n in range(1, 5)]
    for course in courses:
        names = [c["name"] for c in course["concepts"]]
        course["units"] = [{"name": "First half", "concepts": names[:4]},
                           {"name": "Second half", "concepts": names[4:]}]
    return MajorPack.model_validate({
        "key": "testmajor", "label": "Test Major", "courses": courses,
    })


def test_seed_account_stores_each_outline_under_its_evidence_hash(db, monkeypatch):  # noqa: F811
    pack = _pack_with_units()
    monkeypatch.setattr(seeder, "packs", lambda: {pack.key: pack})
    calls: list[tuple[str, str, str, str]] = []

    def outline_hash(user_id, course_id, enrollment_id, offering_id):
        # The evidence is already written when the hash is taken.
        assert any(d["offering_id"] == offering_id for d in db.rows["documents"])
        assert any(a["enrollment_id"] == enrollment_id for a in db.rows["assignments"])
        calls.append((user_id, course_id, enrollment_id, offering_id))
        return f"hash-{course_id}"

    monkeypatch.setattr(seeder, "_outline_hash", outline_hash)
    out = seeder.seed_account(USER, pack.key, today=TODAY)
    assert out["created"]["topic_checklists"] == 4
    stored = db.rows["topic_checklists"]
    assert {r["input_hash"] for r in stored} == {f"hash-{c[1]}" for c in calls}
    enrollments = {e["id"]: e["offering_id"] for e in db.rows["enrollments"]}
    for user_id, _, enrollment_id, offering_id in calls:
        assert user_id == USER and enrollments[enrollment_id] == offering_id
    # Written after every other table: the hash reads them.
    last_insert = max(i for i, (t, op) in enumerate(db.log) if op == "insert" and t != "topic_checklists")
    assert db.log.index(("topic_checklists", "insert")) > last_insert


def test_outline_hash_is_the_outline_services_own(db, monkeypatch):  # noqa: F811
    """The hash comes from topic_checklist_service.build_snapshot over the
    catalog course row and the enrollment's scope, as the Study hub's GET
    computes it."""
    from services import topic_checklist_service

    db.rows["courses"][0].update({"description": "Catalog text.", "owner_user_id": None})
    seen: list[tuple[str, dict]] = []

    def build_snapshot(user_id, scope, today=None, *, evidence=True):
        seen.append((user_id, scope))
        return {"hash": "the-real-hash", "payload": {}, "nodes": []}

    monkeypatch.setattr(topic_checklist_service, "build_snapshot", build_snapshot)
    assert seeder._outline_hash(USER, "course-1", "enr-1", "off-1") == "the-real-hash"
    [(user_id, scope)] = seen
    assert user_id == USER
    assert scope["enrollment_id"] == "enr-1" and scope["offering_id"] == "off-1"
    assert scope["course"]["id"] == "course-1"
    assert scope["course"]["course_code"] == "CAS XX 101"


def test_a_midterm_set_names_only_what_the_midterm_covers():
    """PS 101's syllabus puts Personality Theories after the midterm."""
    from services.account_seed.schema import Course

    course = next(c for c in PACKS["psychology"].courses if c.code == "CAS PS 101")
    data = course.model_dump()
    midterm_set = next(s for s in data["card_sets"] if s["exam"] == "Midterm Exam")
    midterm_set["concepts"] = [*midterm_set["concepts"], "Personality Theories"]
    with pytest.raises(ValueError, match="the midterm does not cover"):
        Course.model_validate(data)
    data = course.model_dump()
    data["study_guide"]["exam_concepts"] = ["Not A Concept"]
    with pytest.raises(ValueError, match="study guide exam concept"):
        Course.model_validate(data)
