"""Where a student's XP comes from (quiz v2 §9.4).

One seam, two ledgers. With the global ``mastery_xp`` flag OFF this answers
from ``xp_events``, the activity ledger, exactly as every surface read it
before quiz v2 existed. With the flag ON it answers from
``mastery_xp_events``: XP is 1,000 x the mastery the knowledge graph shows,
so it rises and FALLS with what the student actually knows.

Every surface that shows XP reads through here — the hero card, the
leaderboard, the activity feed, the daily goal, and the two achievement
readers (``level``, ``xp_in_day``). That is the whole point: with two
ledgers live, a surface that read one directly would show a number from a
different scale beside one from this, and neither would be wrong enough to
notice.

**Turning the flag off is lossless.** ``award_xp`` keeps writing
``xp_events`` the whole time (quiz completions, uploads, notes, achievement
payouts); while the flag is on those rows are simply not counted. Flip it
back and the old numbers return, because nothing was rewritten.

**The scale.** Mastery XP is roughly ten times the activity scale — one
mastered concept is 1,000 — so the level curve is walked on ``xp / 10`` and
the daily goal is multiplied by 10 (spec §9.4). Both constants live here, so
the level and the goal cannot be scaled differently.

This module READS. The only writer of ``mastery_xp_events`` is
``services/mastery_xp_service.py``.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from db.connection import MAX_ROWS, page_all, table
from db.scope import runs_as_service
from services.feature_flags import flag_on
from services.growth import level_for_xp, xp_into_level

FLAG = "mastery_xp"

#: Spec §9.4: mastery XP is ~10x the activity scale (a mastered concept is
#: 1,000), so the level curve is walked on xp/10 and the daily goal is x10.
#: One constant for both, so a level and a goal cannot disagree about scale.
MASTERY_XP_LEVEL_DIVISOR = 10

#: Paging, for the same reason gamification_service pages xp_events: an
#: unpaged read is cut with a 206, a 2xx that raise_for_status ignores, so a
#: heavy user's total would silently plateau.
_PAGE = MAX_ROWS


def mastery_xp_on(user_id: str | None = None) -> bool:
    """Whether XP is mastery XP right now.

    Resolved GLOBALLY (spec §9.4): it is turned on for everyone at once,
    never by percentage, because a leaderboard mixing two XP scales means
    nothing. The user id is accepted so callers need no special case, and
    deliberately ignored.
    """
    return flag_on(FLAG, None)


@dataclass(frozen=True)
class XpTotals:
    """What every XP surface needs, from whichever ledger is live."""

    total: int
    level: int
    xp_into_level: int
    xp_for_level: int
    #: True when these came from the mastery ledger — the client uses it to
    #: label the scale and to allow a falling number without alarm.
    from_mastery: bool

    @property
    def level_pct(self) -> int:
        return round(self.xp_into_level / self.xp_for_level * 100) if self.xp_for_level else 100


def _level_inputs(total: int, from_mastery: bool) -> tuple[int, int, int]:
    """(level, into, for_level), walked on the right scale."""
    walked = total // MASTERY_XP_LEVEL_DIVISOR if from_mastery else total
    into, for_level = xp_into_level(walked)
    return level_for_xp(walked), into, for_level


def totals_from_row(row: dict | None, *, user_id: str | None = None) -> XpTotals:
    """The student's XP, level and progress, from a `users` row the caller
    already read.

    Pure. The hero card and the leaderboard both have the row in hand, and a
    second read per surface would cost a round trip to answer a question the
    row already answers.
    """
    on = mastery_xp_on(user_id)
    row = row or {}
    total = max(0, int(row.get("mastery_xp" if on else "total_xp") or 0))
    level, into, for_level = _level_inputs(total, on)
    if not on:
        # Flag off: the level is `users.level`, the activity ledger's own
        # cache, which award_xp maintains. Recomputing it here would be a
        # behaviour change for every student while the flag is off — and the
        # two can legitimately differ for a moment after a payout.
        level = int(row.get("level") or 1)
    return XpTotals(
        total=total, level=level, xp_into_level=into, xp_for_level=for_level,
        from_mastery=on,
    )


@runs_as_service  # both ledgers and the users cache are service-only reads
def totals(user_id: str) -> XpTotals:
    """`totals_from_row` for a caller with no row — the achievement readers."""
    rows = table("users").select(
        "total_xp,mastery_xp", filters={"id": f"eq.{user_id}"}
    ) or []
    return totals_from_row(rows[0] if rows else None, user_id=user_id)


@runs_as_service
def events_since(user_id: str | None, since: datetime) -> list[dict]:
    """The XP rows at or after `since`, from the live ledger.

    Same shape from both — ``user_id``, ``amount``, ``created_at`` — so the
    leaderboard's weekly aggregation, the activity feed and "today's XP" need
    no branch of their own. Mastery amounts are SIGNED: today's XP can be
    negative, and the goal ring shows 0 rather than a negative bar (§9.4).
    """
    if not mastery_xp_on(user_id):
        # Flag off: the activity ledger's own reader, unchanged. Delegating
        # rather than re-implementing it is what makes "flag off = today's
        # behaviour exactly" true of the CODE PATH and not just the numbers —
        # including its paging and the places that patch it.
        from services.gamification_service import events_since as activity_events

        return activity_events(user_id, since)

    filters = {"created_at": f"gte.{since.isoformat()}"}
    if user_id:
        filters["user_id"] = f"eq.{user_id}"
    return list(page_all(
        table("mastery_xp_events"),
        "user_id,amount,created_at",
        filters=filters,
        order="created_at.asc,id.asc",
        page=_PAGE,
    ))


def xp_in_day(user_id: str, since: datetime) -> int:
    """Today's net XP. Can be negative on the mastery ledger — a day spent
    forgetting is a real day."""
    return sum(int(row.get("amount") or 0) for row in events_since(user_id, since))


def daily_goal_xp(stored_goal: int, *, user_id: str | None = None) -> int:
    """The goal to show, on the live scale (spec §9.4).

    ``users.daily_goal_xp`` keeps its activity-scale value whatever the flag
    says, so turning the flag off restores the student's own number rather
    than leaving a goal ten times too large.
    """
    return stored_goal * MASTERY_XP_LEVEL_DIVISOR if mastery_xp_on(user_id) else stored_goal


def level_for(total: int, *, user_id: str | None = None) -> int:
    """The level a total means on the live scale — for the achievement
    reader, which has a number and needs a level."""
    return _level_inputs(total, mastery_xp_on(user_id))[0]


__all__ = [
    "FLAG",
    "MASTERY_XP_LEVEL_DIVISOR",
    "XpTotals",
    "daily_goal_xp",
    "events_since",
    "level_for",
    "mastery_xp_on",
    "totals",
    "totals_from_row",
    "xp_in_day",
]
