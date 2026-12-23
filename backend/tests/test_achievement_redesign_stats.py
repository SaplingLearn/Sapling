"""The stat readers the achievements redesign added
(20261211110536_achievements_redesign.sql): what each one counts."""
from datetime import date, datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

from services import achievement_service as svc


def _tables(data):
    """`table(name).select(cols, filters=)` answering from ``data[name]``,
    which is a list or a function of the filters."""
    def _table(name):
        handle = MagicMock()

        def _select(cols, filters=None, **_):
            rows = data.get(name, [])
            return rows(filters or {}) if callable(rows) else rows

        handle.select.side_effect = _select
        return handle
    return patch("services.achievement_service.table", side_effect=_table)


def _iso(day: date, hour: int = 12) -> str:
    return datetime(day.year, day.month, day.day, hour, tzinfo=timezone.utc).isoformat()


def test_perfect_scores_count_only_all_right_quizzes():
    rows = [{"score": 10, "total": 10}, {"score": 9, "total": 10}, {"score": 12, "total": 12}]
    seen = {}

    def quiz(filters):
        seen.update(filters)
        return rows

    with _tables({"quiz_attempts": quiz}):
        assert svc._stat_quiz_perfect_scores("u1") == 2
    assert seen["total"] == f"gte.{svc.PERFECT_SCORE_MIN_QUESTIONS}"
    assert seen["completed_at"] == "not.is.null"


def test_assignments_read_across_enrollments_and_graded_filters_points():
    seen = []

    def assignments(filters):
        seen.append(filters)
        return [{"id": "a1"}, {"id": "a2"}, {"id": "a3"}]

    with _tables({"enrollments": [{"id": "e1"}, {"id": "e2"}], "assignments": assignments}):
        assert svc._stat_assignments("u1", graded=False) == 3
        assert svc._stat_assignments("u1", graded=True) == 3
    assert seen[0] == {"enrollment_id": "in.(e1,e2)"}
    assert seen[1] == {"enrollment_id": "in.(e1,e2)", "points_earned": "not.is.null"}


def test_assignments_with_no_enrollment_read_nothing_more():
    with _tables({"enrollments": []}):
        assert svc._stat_assignments("u1", graded=True) == 0


def test_return_after_days_is_the_longest_break():
    d0 = date(2026, 9, 1)
    sessions = [{"ended_at": _iso(d0)}, {"ended_at": _iso(d0 + timedelta(days=2))},
                {"ended_at": _iso(d0 + timedelta(days=18))}, {"ended_at": None}]
    with _tables({"sessions": sessions}):
        assert svc._stat_return_after_days("u1") == 16
    with _tables({"sessions": [{"ended_at": _iso(d0)}]}):
        assert svc._stat_return_after_days("u1") == 0


def test_streak_rebuilt_skips_the_first_run():
    d0 = date(2026, 9, 1)
    first = {(d0 + timedelta(days=i)).isoformat(): 30 for i in range(10)}
    after = {(d0 + timedelta(days=15 + i)).isoformat(): 30 for i in range(7)}
    zero_day = {(d0 + timedelta(days=25)).isoformat(): 0}
    with patch.object(svc, "_daily_totals", return_value={**first, **after, **zero_day}):
        assert svc._stat_streak_rebuilt("u1") == 7
    with patch.object(svc, "_daily_totals", return_value=first):
        assert svc._stat_streak_rebuilt("u1") == 0


def test_finals_days_count_inside_a_terms_last_days():
    end = date(2026, 12, 18)
    sessions = [{"ended_at": _iso(end - timedelta(days=i))} for i in (0, 1, 3, 9, 10, 30)]
    with _tables({"sessions": sessions, "terms": [{"end_date": end.isoformat()}, {"end_date": None}]}):
        # day 10 back is outside a 10-day window (0..9), day 30 long before.
        assert svc._stat_finals_study_days("u1") == 4


def test_sunday_night_needs_sunday_after_nine():
    sunday = date(2026, 12, 13)
    assert sunday.weekday() == 6
    with _tables({"sessions": [{"started_at": None, "ended_at": _iso(sunday, 21)}]}):
        assert svc._session_stat("u1", "session_sunday_night") == 1
    with _tables({"sessions": [{"started_at": None, "ended_at": _iso(sunday, 20)},
                               {"started_at": None, "ended_at": _iso(sunday + timedelta(days=1), 22)}]}):
        assert svc._session_stat("u1", "session_sunday_night") == 0


def test_safe_check_swallows_a_failure():
    with patch.object(svc, "check_achievements", side_effect=[RuntimeError("db"), [{"slug": "x"}]]):
        assert svc.check_achievements_safe("u1", "a", "b") == [{"slug": "x"}]
