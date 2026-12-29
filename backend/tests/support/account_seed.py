"""Shared by the account seeder and local seed tests (#927)."""

from __future__ import annotations

from collections import defaultdict
from copy import deepcopy
from datetime import date, timedelta

import pytest

from services.account_seed import seeder
from services.account_seed.schema import MajorPack


USER = "user_seed_target"
TERM_START = date(2026, 8, 24)
TODAY = TERM_START + timedelta(days=40)

_EXTRACTED = ("This lecture covers the core ideas of the unit in some depth. " * 8).strip()


def _course(n: int) -> dict:
    names = [f"Idea {chr(65 + i)}{n}" for i in range(8)]
    # every tier of learning.bkt.tier_for (0.10 / 0.30 / 0.95) at least once
    masteries = [0.96, 0.8, 0.6, 0.5, 0.3, 0.2, 0.05, 0.0]
    return {
        "code": f"CAS XX 10{n}",
        "name": f"Course Number {n}",
        "department": "Testing",
        "nickname": f"C{n}",
        "color": "#3366cc",
        "concepts": [
            {"name": nm, "mastery": m, "description": f"Description of {nm}."}
            for nm, m in zip(names, masteries, strict=True)
        ],
        "edges": [
            {"source": names[i], "target": names[i + 1], "relationship": "builds_on",
             "strength": 0.6}
            for i in range(5)
        ],
        "mastery_events": [
            {"concept": names[0], "delta": 0.3, "reason": "quiz review"},
            {"concept": names[2], "delta": 0.1, "reason": "homework"},
        ],
        "categories": [
            {"name": "Homework", "weight": 0.4},
            {"name": "Exams", "weight": 0.6, "drop_lowest": 0},
        ],
        "assignments": [
            # due offsets relative to TERM_START; TODAY = +40
            {"title": "HW 1", "category": "Homework", "type": "homework",
             "due_offset_days": 10, "points_possible": 100, "points_earned": 91},
            {"title": "HW 2", "category": "Homework", "type": "homework",
             "due_offset_days": 25, "points_possible": 100, "points_earned": 84},
            {"title": "HW 3", "category": "Homework", "type": "homework",
             "due_offset_days": 39, "points_possible": 50, "points_earned": 45},
            # earned given but due in the future -> must stay ungraded
            {"title": "HW 4", "category": "Homework", "type": "homework",
             "due_offset_days": 55, "points_possible": 100, "points_earned": 99},
            {"title": "Midterm", "category": "Exams", "type": "exam",
             "due_offset_days": 50, "points_possible": 100, "is_midterm": True},
            {"title": "Final", "category": "Exams", "type": "exam",
             "due_offset_days": 110, "points_possible": 100},
        ],
        "notes": [
            {"title": f"Week {k} notes", "body": "Plaintext note body. " * 6,
             "tags": ["week"], "concepts": [names[0], names[1]]}
            for k in (1, 2)
        ],
        "documents": [
            {"file_name": f"c{n}-syllabus.pdf", "category": "syllabus",
             "summary": "A syllabus summary that is long enough to pass validation.",
             "concept_notes": [{"name": names[0], "description": "First idea."}],
             "extracted_text": _EXTRACTED},
            {"file_name": f"c{n}-lecture1.pdf", "category": "lecture_notes",
             "summary": "Lecture notes summary that is long enough to pass validation.",
             "concept_notes": [{"name": names[1], "description": "Second idea."}],
             "extracted_text": _EXTRACTED},
        ],
        "flashcards": [{"front": f"Front {k}", "back": f"Back {k}"} for k in range(6)],
        "study_guide": {
            "overview": "What the midterm covers.",
            "topics": [
                {"name": "Topic one", "importance": "Core.", "concepts": [names[0]]},
                {"name": "Topic two", "importance": "Builds.", "concepts": [names[1]]},
            ],
        },
        "quizzes": [
            {"concept": names[0], "difficulty": "easy", "days_ago": 5,
             "questions": [
                 {"question": f"Question {k}?", "options": ["w", "x", "y", "z"],
                  "correct_answer": "y", "explanation": "Because."}
                 for k in range(4)
             ],
             "correct": [0, 1, 3]},
            {"concept": names[4], "difficulty": "medium", "days_ago": 2,
             "questions": [
                 {"question": f"Other {k}?", "options": ["a", "b", "c", "d"],
                  "correct_answer": "a", "explanation": "Because."}
                 for k in range(3)
             ],
             "correct": [2]},
        ],
        "session": {
            "name": "Review session",
            "topic": names[4],
            "mode": "socratic",
            "summary_bullets": ["Covered one", "Covered two"],
            "messages": [
                {"role": "user", "content": "Tutor message from the student."},
                {"role": "assistant", "content": "Tutor reply."},
                {"role": "user", "content": "Follow-up."},
                {"role": "assistant", "content": "Answer."},
            ],
        },
    }


PACK = MajorPack.model_validate({
    "key": "testmajor",
    "label": "Test Major",
    "year": "Junior",
    "courses": [_course(n) for n in range(1, 5)],
    "total_xp": 1250,
    "streak_days": 6,
})


def _match(stored, expr: str) -> bool:
    if expr == "not.is.null":
        return stored is not None
    if expr == "is.null":
        return stored is None
    return str(stored) == expr.removeprefix("eq.")


class FakeDB:
    def __init__(self):
        self.rows: dict[str, list[dict]] = defaultdict(list)
        self.log: list[tuple[str, str]] = []  # (table, op) in call order

    def table(self, name):
        db = self

        class Handle:
            def _read(self, filters):
                return [r for r in db.rows[name]
                        if all(_match(r.get(k), v) for k, v in (filters or {}).items())]

            def select(self, columns="*", filters=None, order=None, limit=None, **_):
                rows = self._read(filters)
                return deepcopy(rows[:limit] if limit else rows)

            def insert(self, data):
                batch = data if isinstance(data, list) else [data]
                if isinstance(data, list):
                    keys = {frozenset(r) for r in batch}
                    assert len(keys) == 1, f"{name}: batch rows must share one key set"
                db.rows[name].extend(deepcopy(batch))
                db.log.append((name, "insert"))
                return deepcopy(batch)

            def update(self, data, filters, **_):
                hit = self._read(filters)
                for r in hit:
                    r.update(deepcopy(data))
                db.log.append((name, "update"))
                return deepcopy(hit)

            def upsert(self, data, on_conflict="id", **_):
                keys = on_conflict.split(",")
                hit = self._read({k: f"eq.{data[k]}" for k in keys})
                db.log.append((name, "upsert"))
                if hit:
                    for r in hit:
                        r.update(deepcopy(data))
                    return deepcopy(hit)
                row = {"id": f"{name}-auto-{len(db.rows[name])}", **deepcopy(data)}
                db.rows[name].append(row)
                return [deepcopy(row)]

        return Handle()


@pytest.fixture
def db(monkeypatch):
    fake = FakeDB()
    fake.rows["users"].append({"id": USER, "onboarding_completed": False, "deleted_at": None})
    fake.rows["user_profiles"].append({"user_id": USER, "name": "enc-name", "majors": []})
    # Three of the four codes are in the catalog; the fourth exercises the fallback.
    for n in (1, 2, 3):
        fake.rows["courses"].append({
            "id": f"course-{n}", "school_id": "school-bu",
            "course_code": f"CAS XX 10{n}", "course_name": f"Catalog Name {n}",
        })
    wiped_calls: list[str] = []

    def wipe_account_data(user_id):
        wiped_calls.append(user_id)
        fake.log.append(("*", "wipe"))
        return {"notes": 3, "documents": 1}

    monkeypatch.setattr(seeder, "wipe_account_data", wipe_account_data)
    monkeypatch.setattr(seeder, "table", fake.table)
    # The real account_exists (deleted_at-aware), pointed at this fake.
    from services import account_bundle

    monkeypatch.setattr(account_bundle, "table", fake.table)
    monkeypatch.setattr(seeder, "packs", lambda: {PACK.key: PACK})
    monkeypatch.setattr(seeder, "current_term", lambda today=None: {
        "id": "fall-2026", "start_date": TERM_START.isoformat(), "end_date": "2027-01-03",
    })
    monkeypatch.setattr(
        seeder, "resolve_offering",
        lambda course_id, term_id=None, **kw: f"off-{course_id}-{term_id}",
    )
    monkeypatch.setattr(seeder, "level_for_xp", lambda xp: 7)
    fake.wiped_calls = wiped_calls
    return fake


def _seed(db):
    return seeder.seed_account(USER, PACK.key, today=TODAY)
