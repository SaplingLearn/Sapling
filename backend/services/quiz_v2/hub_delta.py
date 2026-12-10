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
        "counts": counts(items),
    }


def counts(items: list[dict]) -> dict:
    """The session's score, whole and per concept, from its main round.

    Kept with the snapshot so the history list is one read of the sessions
    table: without it every past quiz would need its items and answers read
    again to say "4 of 5". Numbers only, like the rest of the snapshot.

    The per-concept part is a LIST in the order the session asked: a JSONB
    object does not keep the order of its keys.
    """
    answered = [i for i in items if _main(i)]
    per: dict[str, dict] = {}
    for item in items:
        node_id = item.get("concept_node_id")
        if not node_id:
            continue
        # Every concept the session asked about, so one it asked and the
        # student never answered reads 0 of 0 rather than going missing.
        row = per.setdefault(str(node_id), {
            "concept_id": str(node_id), "answered": 0, "correct": 0})
        if _main(item):
            row["answered"] += 1
            row["correct"] += int(_is_correct(item))
    return {
        "questions": len(items),
        "answered": len(answered),
        "correct": sum(1 for i in answered if _is_correct(i)),
        "concepts": list(per.values()),
    }


def history_row(session: dict, names: dict[str, str]) -> dict:
    """One finished quiz as `GET /history` lists it.

    Read off the stored snapshot and nothing else. A session that ended
    before the snapshot kept its counts has none, and says so with None:
    a score worked out later, or a zero, would be a number the quiz never
    recorded. The same goes for a concept the plan had no starting value
    for: it is listed with its answers, and no ``before``/``after``.

    ``name`` is "" for a concept the student's graph no longer has (or when
    the graph could not be read); the id still says what the quiz covered.
    """
    kept = _stored_counts(session)
    change = _by_concept(_stored(session).get("concepts"))
    scored = _by_concept(kept.get("concepts"))
    return {
        "id": str(session["id"]),
        "course_id": session.get("course_id"),
        # The model-written title (`wire._build`), already opened by the
        # store; None when the session has none, and History names the quiz
        # by its concepts instead.
        "title": session.get("title") or None,
        "completed_at": session.get("completed_at"),
        "questions": _count(kept.get("questions")),
        "answered": _count(kept.get("answered")),
        "correct": _count(kept.get("correct")),
        "concepts": [
            {
                "concept_id": concept_id,
                "name": names.get(concept_id, ""),
                "before": _unit_or_none(change.get(concept_id, {}).get("before")),
                "after": _unit_or_none(change.get(concept_id, {}).get("after")),
                "answered": _count(scored.get(concept_id, {}).get("answered")),
                "correct": _count(scored.get(concept_id, {}).get("correct")),
            }
            for concept_id in history_concept_ids(session)
        ],
    }


def history_concept_ids(session: dict) -> list[str]:
    """The concepts a finished session's snapshot names, in session order:
    the ones it recorded a change for, then any it only counted answers on
    (the plan had no starting value for those)."""
    change = _by_concept(_stored(session).get("concepts"))
    scored = _by_concept(_stored_counts(session).get("concepts"))
    return list(dict.fromkeys([*change, *scored]))


def _stored(session: dict) -> dict:
    """The session's snapshot; empty for one that ended without one."""
    kept = session.get("hub_delta_json")
    return kept if isinstance(kept, dict) else {}


def _stored_counts(session: dict) -> dict:
    kept = _stored(session).get("counts")
    return kept if isinstance(kept, dict) else {}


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


#: The most one quiz counts toward the day, as the Daily Goal panel counts it
#: (`services/study/daily.py::QUIZ_CAP_MIN`; a test keeps the two equal). The
#: hub animates that panel's ring, so its minutes must be the panel's minutes:
#: a quiz left open over lunch is not two hours of study.
QUIZ_CAP_MIN = 30.0


def minutes_of(session: dict) -> int:
    """Whole minutes the session took, at least 1 for one that took any.

    The stopwatch's own total when it ran (it leaves out the time the tab
    was hidden); otherwise start to finish. Capped at `QUIZ_CAP_MIN`.
    """
    elapsed = float(session.get("elapsed_ms") or 0) / 60_000
    if elapsed <= 0:
        start, end = parse_ts(session.get("started_at")), parse_ts(session.get("completed_at"))
        elapsed = (end - start).total_seconds() / 60 if start and end and end > start else 0
    elapsed = min(elapsed, QUIZ_CAP_MIN)
    return max(1, int(elapsed + 0.5)) if elapsed > 0 else 0


def _main(item: dict) -> list[dict]:
    return [r for r in item.get("responses") or [] if r.get("round") != "retry"]


def _is_correct(item: dict) -> bool:
    """Whether the main round's last answer to this question was right."""
    return _main(item)[-1].get("outcome") == "correct"


def _by_concept(rows) -> dict[str, dict]:
    """Stored per-concept rows by id, in stored order; a row without an id
    is not a concept and is dropped."""
    if not isinstance(rows, list):
        return {}
    return {str(r["concept_id"]): r for r in rows
            if isinstance(r, dict) and r.get("concept_id")}


def _count(value) -> int | None:
    """A stored count; None when the snapshot does not hold one."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return max(0, int(value))


def _unit_or_none(value) -> float | None:
    return None if value is None else _unit(value)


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


__all__ = ["counts", "history_concept_ids", "history_row", "minutes_of",
           "parse_ts", "reviews_added", "snapshot", "title_of", "view"]
