"""What a finished quiz changed on the Study hub (handoff §8.6).

The hub is opened as ``/study?after=<session>`` and plays one short
update: today's minutes, the session as the first Recent activity row, and
each practised concept moving from where it was to where it is.

Pure: the session, its items, the concept names and today's minutes are
handed in. ``wire`` does the reads.

Every number is the learner model's or the session's own. Nothing here
recomputes mastery: ``before`` is what the plan recorded when the quiz was
built, ``after`` is what was read when it ended.
"""
from __future__ import annotations

from datetime import UTC, datetime

#: Concept names in a Recent activity title before "+N more", as the
#: preview's own title does it.
TITLE_NAMES = 2


def snapshot(session: dict, items: list[dict], concepts: list[dict]) -> dict:
    """The part of the update that must not drift, taken at completion.

    ``concepts`` is the practised concepts with their mastery NOW, in
    session order. A concept the plan did not record a starting value for
    is left out: there is no change to show without a before.
    """
    before = (session.get("plan") or {}).get("mastery") or {}
    return {
        "concepts": [
            {
                "concept_id": str(c["concept_id"]),
                "before": _unit(before[str(c["concept_id"])]),
                "after": _unit(c.get("mastery")),
            }
            for c in concepts
            if str(c.get("concept_id")) in before
        ],
        "reviews_added": reviews_added(items),
    }


def reviews_added(items: list[dict]) -> int:
    """Questions the student finished wrong and did not fix in the retry
    round. Their concepts carry the wrong observation, which is what makes
    them due in Quick Reviews."""
    count = 0
    for item in items:
        main = [r for r in item.get("responses") or [] if r.get("round") != "retry"]
        retry = [r for r in item.get("responses") or [] if r.get("round") == "retry"]
        if not main or main[-1].get("outcome") != "wrong":
            continue
        if any(r.get("outcome") == "correct" for r in retry):
            continue
        count += 1
    return count


def view(session: dict, items: list[dict], *, names: dict[str, str],
         today_minutes: int | None, counted_today: bool) -> dict:
    """The wire shape (``QuizV2HubDelta``).

    ``today_minutes`` is the hub's own number for the student's today, read
    AFTER the quiz; None when it could not be read, and the minutes then do
    not move. ``counted_today`` says the quiz ended on that day, so its
    time is part of the number.
    """
    stored = session.get("hub_delta_json") or snapshot(session, items, [])
    answered = [i for i in items if _main(i)]
    spent = minutes_of(session)
    after = int(today_minutes or 0)
    before = max(0, after - spent) if counted_today else after
    return {
        "session_id": str(session["id"]),
        "seen": bool(session.get("hub_seen_at")),
        "activity": {
            "title": title_of([names[c["concept_id"]]
                               for c in stored.get("concepts") or []
                               if names.get(c["concept_id"])]),
            "questions": len(items),
            "minutes": spent,
            "correct": sum(1 for i in answered
                           if _main(i)[-1].get("outcome") == "correct"),
            "answered": len(answered),
        },
        # A concept that has left the student's graph has no name and no
        # tile to move, so it is not listed.
        "concepts": [
            {**c, "name": names[c["concept_id"]]}
            for c in stored.get("concepts") or []
            if names.get(c["concept_id"])
        ],
        "minutes": {"before": before, "after": after},
        "reviews_added": int(stored.get("reviews_added") or 0),
    }


def title_of(names: list[str]) -> str:
    named = [n for n in names if n.strip()]
    if not named:
        return "Your quiz"
    if len(named) <= TITLE_NAMES:
        return " · ".join(named)
    return f"{named[0]} · {named[1]} +{len(named) - TITLE_NAMES} more"


def minutes_of(session: dict) -> int:
    """Whole minutes the session took, at least 1 for one that took any.

    The stopwatch's own total when it ran (it leaves out the time the tab
    was hidden); otherwise start to finish.
    """
    elapsed = float(session.get("elapsed_ms") or 0) / 60_000
    if elapsed <= 0:
        start, end = parse_ts(session.get("started_at")), parse_ts(session.get("completed_at"))
        elapsed = (end - start).total_seconds() / 60 if start and end and end > start else 0
    return max(1, int(elapsed + 0.5)) if elapsed > 0 else 0


def _main(item: dict) -> list[dict]:
    return [r for r in item.get("responses") or [] if r.get("round") != "retry"]


def _unit(value) -> float:
    try:
        return round(min(1.0, max(0.0, float(value))), 4)
    except (TypeError, ValueError):
        return 0.0


def parse_ts(value) -> datetime | None:
    """A stored timestamp as an aware datetime; None when unreadable."""
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


__all__ = ["minutes_of", "parse_ts", "reviews_added", "snapshot", "title_of", "view"]
