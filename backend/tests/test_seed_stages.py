"""services/account_seed/stages.py — the stages every seed runs and reports
(docs/design/seed-unification.md §3). The frontend twin
(frontend/src/components/seed/seedStages.ts) mirrors these keys and labels."""
from __future__ import annotations

import pytest

from services.account_seed import seeder
from services.account_seed.stages import STAGE_KEYS, STAGES, StageReporter
from tests.test_account_seeder import PACK, TODAY, USER, db  # noqa: F401 — the fixture

EXPECTED = [
    ("prepare", "Checking the account"),
    ("wipe", "Clearing old study data"),
    ("courses", "Enrolling in courses"),
    ("coursework", "Writing materials and coursework"),
    ("study", "Writing quizzes, flashcards, guides and tutor history"),
    ("finish", "Finishing up"),
]


def test_stage_keys_labels_and_order_are_pinned():
    assert list(STAGES) == EXPECTED
    assert STAGE_KEYS == tuple(k for k, _ in EXPECTED)


def test_reporter_goes_forward_only_and_once_per_stage():
    seen: list[str] = []
    report = StageReporter(seen.append)
    for key in ("prepare", "prepare", "courses", "wipe", "coursework", "courses", "finish"):
        report(key)
    # A repeat or a step back is ignored; a skipped stage (wipe) stays skipped.
    assert seen == ["prepare", "courses", "coursework", "finish"]


def test_reporter_refuses_an_unknown_stage():
    with pytest.raises(ValueError):
        StageReporter(lambda key: None)("teleport")


def test_reporter_without_a_callback_is_a_no_op():
    report = StageReporter()
    for key in STAGE_KEYS:
        report(key)


def test_a_broken_callback_never_fails_the_reporter():
    calls: list[str] = []

    def boom(key: str) -> None:
        calls.append(key)
        raise RuntimeError("the progress channel is gone")

    report = StageReporter(boom)
    for key in STAGE_KEYS:
        report(key)
    assert calls == list(STAGE_KEYS)


def test_seed_account_reports_every_stage_in_order(db):  # noqa: F811 — the fixture
    seen: list[str] = []
    out = seeder.seed_account(USER, PACK.key, today=TODAY, on_stage=seen.append)
    assert seen == list(STAGE_KEYS)
    assert out["source"] == out["major"] == PACK.key


def test_seed_account_wipes_after_reporting_wipe(db):  # noqa: F811 — the fixture
    order: list[str] = []
    out = seeder.seed_account(
        USER, PACK.key, today=TODAY, on_stage=lambda key: order.append(f"stage:{key}"),
    )
    wipe_at = db.log.index(("*", "wipe"))
    first_insert = next(i for i, (_, op) in enumerate(db.log) if op == "insert")
    assert wipe_at < first_insert
    assert order[:2] == ["stage:prepare", "stage:wipe"]
    assert out["wiped"] == {"notes": 3, "documents": 1}


def test_a_broken_stage_callback_does_not_fail_the_seed(db):  # noqa: F811 — the fixture
    def boom(key: str) -> None:
        raise RuntimeError("socket closed")

    out = seeder.seed_account(USER, PACK.key, today=TODAY, on_stage=boom)
    assert out["created"]["enrollments"] == len(PACK.courses)


def test_a_refused_seed_reports_only_prepare(db):  # noqa: F811 — the fixture
    seen: list[str] = []
    with pytest.raises(seeder.UnknownMajor):
        seeder.seed_account(USER, "astrology", today=TODAY, on_stage=seen.append)
    assert seen == ["prepare"]
    assert db.log == []
