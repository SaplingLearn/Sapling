"""Flashcards' rating reads learner_state as the service role (spec §13 A148).

`POST /api/flashcards/rate` runs as the student (db/scope.py, Trov #199), but
the card's retention target (#866 K54, `learning.review.card_retention`)
counts the course's scheduled concepts off `learner_state`, which is
service-only. Read as the student, PostgREST refused it (42501), the request
answered 404 and the rating was never saved — a card with an offering could
not be rated at all (E2E `tutor-in-chat.spec.ts`, the in-chat deck).
"""

from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

import pytest

from db import scope as db_scope
from learning import review
from services.flashcards import cards

USER = "user-rate-scope"
CARD = {
    "id": "card-1",
    "times_reviewed": 0,
    "last_reviewed_at": None,
    "fsrs_d": None,
    "fsrs_s": None,
    "reps": 0,
    "lapses": 0,
    "offering_id": "off-1",
}


class _Recorder:
    """A `table()` stand-in that notes, per call, the table, the verb and
    whether it ran in the service scope."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, str, bool]] = []

    def __call__(self, name: str):
        handle = MagicMock()

        def verb(op, rows):
            def run(*_a, **_k):
                self.calls.append((name, op, db_scope.in_service_scope()))
                return rows
            return run

        select_rows = {"flashcards": [dict(CARD)], "learner_state": [{"node_id": "n1"}]}.get(name, [])
        handle.select.side_effect = verb("select", select_rows)
        handle.update.side_effect = verb("update", [{"id": CARD["id"]}])
        return handle


def test_rating_a_card_reads_learner_state_as_service_and_writes_the_card_as_the_student():
    rec = _Recorder()
    with (
        patch.object(cards, "table", rec),
        patch.object(review, "table", rec),
        patch.object(review, "offering_course_id", lambda off: "course-1"),
        patch.object(review, "days_until_next_exam", lambda u, c: None),
        patch.object(cards.events_service, "log_event", lambda *a, **k: None),
        patch.object(cards, "check_achievements", lambda *a, **k: None),
    ):
        out = cards.rate_card(USER, CARD["id"], 3)

    assert out["due_at"]
    learner = [c for c in rec.calls if c[0] == "learner_state"]
    assert learner and all(service for _, _, service in learner), rec.calls
    # the card itself stays the student's own write (RLS checks it)
    assert ("flashcards", "update", False) in rec.calls
    assert not db_scope.in_service_scope()


@pytest.mark.parametrize("call", [
    lambda: review._scheduled_concept_count(USER, None),
    lambda: review._due_concepts(USER, None, datetime.now(timezone.utc), pause=lambda: False, stats={}),
    lambda: review.item_for_check(USER, MagicMock(), "n1", datetime.now(timezone.utc)),
    lambda: review._next_due_for_concept(USER, "n1"),
], ids=["scheduled_concept_count", "due_concepts", "item_for_check", "next_due_for_concept"])
def test_every_learner_state_reader_in_review_runs_as_service(call):
    """The module's other learner_state reads hold the same posture, so the
    quiz's results block (`quiz_learning._servable_due_count`, a student-scoped
    route) reads Study's due queue instead of a refusal it logs and drops."""
    rec = _Recorder()
    with patch.object(review, "table", rec):
        try:
            call()
        except Exception:  # noqa: BLE001 - the fake's rows are thin; only the read's scope matters
            pass
    reads = [c for c in rec.calls if c[0] == "learner_state"]
    assert reads and all(service for _, _, service in reads), rec.calls
    assert not db_scope.in_service_scope()
