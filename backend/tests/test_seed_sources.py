"""services/account_seed/sources.py — every seed source described one way
(docs/design/seed-unification.md §1).

A major's ``contents`` are counted from its pack, never hardcoded; these tests
hold those counts to what the seeder really writes: for every pack, on a few
seed days, ``seeder.pack_contents`` equals the counts read off ``build_rows``'
output.
"""
from __future__ import annotations

from datetime import date, timedelta

import pytest

from services.account_seed import seeder, sources
from services.account_seed.packs import PACKS
from services.account_seed.seeder import ResolvedCourse, build_rows

USER = "user_seed_sources"
CONTENTS_KEYS = {
    "concepts", "documents", "assignments", "flashcards", "flashcard_sets", "quizzes",
    "study_guides", "tutor_sessions", "upcoming",
}
SOURCE_KEYS = {"key", "kind", "label", "blurb", "courses", "contents", "local_only"}

#: (term start, seed day): the long Fall-2026 term on its last weeks, a term
#: a month old, and a term that started today.
SEED_DAYS = [
    (date(2026, 5, 18), date(2026, 12, 14)),
    (date(2026, 9, 2), date(2026, 10, 2)),
    (date(2026, 9, 2), date(2026, 9, 2)),
]


def _resolved(pack) -> list[ResolvedCourse]:
    return [
        ResolvedCourse(course_id=f"course-{i}", offering_id=f"offering-{i}", name=c.name)
        for i, c in enumerate(pack.courses)
    ]


def _counted(rows: dict[str, list[dict]], today: date) -> dict[str, int]:
    """The contents keys, read off the rows the seed would insert."""
    return {
        "concepts": len(rows["graph_nodes"]),
        "documents": len(rows["documents"]),
        "assignments": len(rows["assignments"]),
        "flashcards": len(rows["flashcards"]),
        "flashcard_sets": len(rows.get("flashcard_sets", [])),
        "quizzes": len(rows["quiz_attempts"]) + len(rows["quiz_v2_sessions"]),
        "study_guides": len(rows["study_guides"]),
        "tutor_sessions": len(rows["sessions"]),
        "upcoming": sum(
            sources.is_upcoming(date.fromisoformat(a["due_date"]), today)
            for a in rows["assignments"]
        ),
    }


@pytest.mark.parametrize("term_start,today", SEED_DAYS)
@pytest.mark.parametrize("key", list(PACKS))
def test_pack_contents_match_the_rows_the_seed_writes(key, term_start, today):
    pack = PACKS[key]
    rows = build_rows(USER, pack, _resolved(pack), term_start=term_start, today=today)
    contents = seeder.pack_contents(pack, today=today, term_start=term_start)
    assert set(contents) == CONTENTS_KEYS
    assert contents == _counted(rows, today)


@pytest.mark.parametrize("key", list(PACKS))
def test_major_source_shape(key):
    pack = PACKS[key]
    today = date(2026, 12, 14)
    source = sources._major_source(pack, today=today)
    assert set(source) == SOURCE_KEYS
    assert source["key"] == key and source["kind"] == "major"
    assert source["local_only"] is False
    assert source["label"] == pack.label
    assert source["blurb"] == pack.blurb and pack.blurb.endswith(".")
    assert source["courses"] == [{"code": c.code, "name": c.name} for c in pack.courses]
    # Zero counts are left out; every count present is positive.
    full = seeder.pack_contents(pack, today=today)
    assert source["contents"] == {k: v for k, v in full.items() if v}
    assert all(v > 0 for v in source["contents"].values())


def test_seed_sources_lists_majors_and_only_locally_the_demo(monkeypatch):
    majors = sources.seed_sources(local=False)
    assert [s["key"] for s in majors] == list(PACKS)
    assert all(s["kind"] == "major" for s in majors)

    demo = {"key": sources.LOCAL_DEMO_KEY, "kind": "demo", "local_only": True}
    monkeypatch.setattr(sources, "local_demo_source", lambda: demo)
    local = sources.seed_sources(local=True)
    assert [s["key"] for s in local] == [*PACKS, sources.LOCAL_DEMO_KEY]


def test_is_upcoming_is_the_next_fourteen_days():
    today = date(2026, 12, 14)
    assert not sources.is_upcoming(today, today)
    assert sources.is_upcoming(today + timedelta(days=1), today)
    assert sources.is_upcoming(today + timedelta(days=sources.UPCOMING_DAYS), today)
    assert not sources.is_upcoming(today + timedelta(days=sources.UPCOMING_DAYS + 1), today)
    assert not sources.is_upcoming(today - timedelta(days=1), today)
