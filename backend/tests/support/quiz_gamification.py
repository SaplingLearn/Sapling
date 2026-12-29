"""Shared by the quiz submit's gamification tests (#927)."""

from contextlib import ExitStack
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient

from main import app
from services.xp_service import XpAward
from tests.split_patches import patch_quiz


client = TestClient(app)

QUESTIONS = [
    {
        "id": 1,
        "question": "Q1?",
        "options": [
            {"label": "A", "text": "a1", "correct": False},
            {"label": "B", "text": "b1", "correct": True},
        ],
        "explanation": "B is right.",
        "concept_tested": "Loops",
        "difficulty": "medium",
    },
]

PRE_AWARD_XP = 100
PRE_AWARD_LEVEL = 2
PRE_AWARD_STREAK = 3

QUIZ_XP = 30
POST_AWARD_XP = PRE_AWARD_XP + QUIZ_XP
POST_AWARD_LEVEL = 3
POST_AWARD_STREAK = 4

LONGEST_STREAK = 9
DAILY_GOAL_XP = 50


class GamificationWorld:
    """The `users` row and today's ledger, as one submit mutates them."""

    def __init__(self):
        self.total_xp = PRE_AWARD_XP
        self.level = PRE_AWARD_LEVEL
        self.streak = PRE_AWARD_STREAK
        self.today_xp = 0
        #: Name of a table whose read blows up, so a snapshot failure can be
        #: injected at the DB rather than by stubbing out the seam under test.
        self.fail_on: str | None = None

    # — what the route's collaborators do to those numbers —

    def pay(self, amount: int, level: int | None = None) -> None:
        """What landing an `xp_events` row does to what /me reads."""
        self.total_xp += amount
        self.today_xp += amount
        if level is not None:
            self.level = level

    def award(self, result):
        """Stands in for `award_xp_safe`. `result` is the XpAward it hands
        back — or None for a write that raised, which moves nothing."""
        if result is not None and result.awarded:
            self.pay(result.awarded, result.level)
        return result

    def bump_streak(self, *_args, **_kwargs):
        """Stands in for `apply_graph_update`, which owns the streak. Returns
        the empty change list the route's `for change in applied or []` walks."""
        self.streak = POST_AWARD_STREAK
        return []

    # — the four tables the snapshot reads, resolved at CALL time —

    def tables(self, name):
        if name == self.fail_on:
            raise RuntimeError(f"pg down reading {name}")
        mock = MagicMock()
        if name == "users":
            mock.select.side_effect = lambda *a, **k: [{
                "total_xp": self.total_xp,
                "level": self.level,
                "streak_count": self.streak,
                # Active today, so effective_streak (#767) reports the count.
                "last_active_date": datetime.now(timezone.utc).date().isoformat(),
                "longest_streak": LONGEST_STREAK,
                "daily_goal_xp": DAILY_GOAL_XP,
            }]
        elif name == "user_achievements":
            mock.select_with_count.return_value = ([{"achievement_id": "a1"}], 1)
        elif name == "achievements":
            mock.select_with_count.return_value = (
                [{"id": "a1"}, {"id": "a2"}, {"id": "a3"}], 3
            )
        elif name == "xp_events":
            mock.select_with_count.side_effect = lambda *a, **k: (
                ([{"amount": self.today_xp,
                   "created_at": datetime.now(timezone.utc).isoformat()}], 1)
                if self.today_xp else ([], 0)
            )
        else:
            mock.select.return_value = []
            mock.select_with_count.return_value = ([], 0)
        return mock


def _attempt_row(**overrides) -> dict:
    row = {
        "id": "quiz1",
        "user_id": "user_andres",
        "concept_node_id": "node1",
        "difficulty": "medium",
        "questions_json": QUESTIONS,
        "score": None,
        "total": None,
        "completed_at": None,
        "abandoned_at": None,
        "mastery_before": None,
        "mastery_after": None,
        "created_at": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(),
    }
    row.update(overrides)
    return row


def _quiz_tables(name):
    """routes.quiz's own reads — the attempt and its concept node."""
    mock = MagicMock()
    if name == "quiz_attempts":
        mock.select.return_value = [_attempt_row()]
        mock.update.return_value = [{"id": "quiz1"}]
    elif name == "graph_nodes":
        mock.select.return_value = [{
            "mastery_score": 0.5,
            "concept_name": "Loops",
            "course_id": "course1",
        }]
    elif name == "quiz_evidence_claims":
        # spec §13 A100: every hash is fresh — the claim's insert takes it
        mock.insert_ignore_duplicates.side_effect = lambda rows, on_conflict=None: list(rows)
        mock.update.return_value = []
    else:
        mock.select.return_value = []
        mock.update.return_value = []
    return mock


#: Sentinel for `_submit(award=...)`: leave the real `award_xp_safe` in place.
REAL_AWARD = object()

DEFAULT_AWARD = XpAward(awarded=QUIZ_XP, total_xp=POST_AWARD_XP,
                        level=POST_AWARD_LEVEL, leveled_up=True)


def _submit(award=DEFAULT_AWARD, world=None):
    """POST /api/quiz/submit with every collaborator stubbed but the block.

    `award` is what the patched `award_xp_safe` returns (None = the write
    raised); pass REAL_AWARD to leave the real xp_service in place. Pass a
    `world` to inspect or pre-move it, or to read /me off the same state.
    """
    world = world or GamificationWorld()
    with ExitStack() as stack:
        enter = stack.enter_context
        enter(patch_quiz("table", side_effect=_quiz_tables))
        enter(patch_quiz("apply_graph_update", side_effect=world.bump_streak))
        enter(patch_quiz("get_quiz_context", return_value={}))
        enter(patch(
            "services.quiz.submission.quiz_context_agent.run",
            new=AsyncMock(return_value=SimpleNamespace(
                output=SimpleNamespace(model_dump=lambda: {})
            )),
        ))
        enter(patch_quiz("save_quiz_context"))
        enter(patch("services.gamification_service.table", side_effect=world.tables))
        if award is not REAL_AWARD:
            enter(patch_quiz("award_xp_safe",
                        side_effect=lambda *a, **k: world.award(award)))
        return client.post("/api/quiz/submit", json={
            "quiz_id": "quiz1",
            "answers": [{"question_id": 1, "selected_label": "B"}],
        })
