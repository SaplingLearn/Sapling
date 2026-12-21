"""The seed day and one course's place in it, shared by the row builders.

``SeedClock`` is the one place a seeded date or time is made, so every row
follows the same two rules: nothing is dated after the moment the seed runs
(except due dates), and the semester's history sits in the weeks before the
seed day whatever day of whatever term that is.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from services.account_seed.schema import Assignment, Course

#: How far into its semester a seeded account is: materials, notes and
#: decks are dated from this many days before the seed day (or the term's
#: start, if that is later).
SEMESTER_SO_FAR_DAYS = 70


def midday(day: date) -> datetime:
    """The moment a seed for a given past or future ``day`` is taken to run
    at (a seed for the real today uses the real time)."""
    return datetime.combine(day, time(18, 0), tzinfo=timezone.utc)


@dataclass(frozen=True)
class SeedClock:
    today: date
    #: The moment of the seed: no row is dated after it.
    now: datetime
    term_start: date

    @property
    def semester_start(self) -> date:
        return max(self.term_start, self.today - timedelta(days=SEMESTER_SO_FAR_DAYS))

    def past(self, days_ago: int) -> date:
        return self.today - timedelta(days=max(0, days_ago))

    def moment(self, day: date, hour: int = 15, minute: int = 0) -> datetime:
        """``day`` at ``hour:minute`` UTC, never after now."""
        return min(self.now, datetime.combine(day, time(hour, minute), tzinfo=timezone.utc))

    def at(self, day: date, hour: int = 15, minute: int = 0) -> str:
        return self.moment(day, hour, minute).isoformat()

    def minutes_ago(self, minutes: int) -> datetime:
        """``minutes`` before now, but still today (never before midnight)."""
        midnight = datetime.combine(self.today, time.min, tzinfo=timezone.utc)
        return max(min(midnight + timedelta(hours=23, minutes=59), self.now) - timedelta(minutes=minutes),
                   midnight)

    def in_term(self, offset: int) -> date:
        """A day ``offset`` days into the semester so far, never in the future."""
        return min(self.today, self.semester_start + timedelta(days=max(0, offset)))

    def due(self, a: Assignment) -> date:
        """An assignment's due date: from the seed day (``due_in_days``, a past
        one never before the term's start) or from the term's start."""
        if a.due_in_days is not None:
            return max(self.term_start, self.today + timedelta(days=a.due_in_days))
        return self.term_start + timedelta(days=a.due_offset_days or 0)


@dataclass
class CourseRows:
    """One course being written: who, what, when, and the ids its rows have
    been given so far (later builders link to earlier rows by these)."""

    user_id: str
    course: Course
    course_id: str  # the abstract catalog course
    offering_id: str
    name: str  # the catalog course name
    clock: SeedClock
    rows: dict[str, list[dict]]
    #: XP-earning activity: (rule_key, source_type, source_id, day).
    activity: list[tuple[str, str, str, date]]
    enrollment_id: str = ""
    doc_ids: dict[str, str] = field(default_factory=dict)  # file_name -> id
    node_ids: dict[str, str] = field(default_factory=dict)  # concept name -> id
    assignment_ids: dict[str, str] = field(default_factory=dict)  # title -> id
    #: (assignment id, title, due) of the midterm, once written.
    midterm: tuple[str, str, date] | None = None
