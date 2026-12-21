"""The hero-card snapshot — one implementation, every caller.

`GET /api/gamification/me` renders the XP/level/streak card, and since G8
(#537) `POST /api/quiz/submit` returns the same numbers inline so the results
screen does not have to race a second request for the line it just earned.

Those two must never be able to disagree, which is the whole reason this lives
in a service rather than in the route: two hand-rolled payloads drift the
moment one of them gains a field. `/me` is a thin caching wrapper over
`read_me_inputs` + `me_payload`; the quiz calls `me_snapshot`, which is the
same two calls in a row.

The read is split in two because `/me` needs the cheap half BEFORE it decides
whether to build the payload at all: `total_xp`, `level` and the earned-badge
count are its ETag inputs, and a 304 must not pay for the `xp_events` scan
that `today_xp` costs.

What a snapshot costs (#598), counted in `tests/test_gamification_read_budget.py`:
three PostgREST reads — `users`, `user_achievements`, `xp_events` — plus the
live-badge count, which is read once per process (`_live_catalog_count`) rather
than once per card. The other three cannot join it:

* `users` is per-student and must be read AFTER the submit's achievement pass,
  because a badge earned by the same submit pays its own XP. Seeding
  `total_xp`/`level` from the `XpAward` in `submit_quiz`'s scope (the issue's
  second suggestion) would report the quiz XP alone and miss the badge's.
* `user_achievements` is per-student and moves on exactly that pass.
* `xp_events` is today's ledger, which the submit itself just appended to.

Nor can they be merged into one request: the earned count's shape
(`achievements!inner` + an `achievements.status` filter) is what keeps "N of M"
from exceeding M, and `events_since` is shared with the leaderboard and
`/activity`. They stay three sequential round trips because `me_snapshot`'s
only caller is `POST /api/quiz/submit`, a sync `def` handler already on a
threadpool worker — overlapping them there means spawning threads under a
threadpool thread, and `db/scope.py` resolves a thread that escaped the request
context as the SERVICE role, so a fan-out would quietly widen the request's DB identity.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from functools import lru_cache

from db.connection import MAX_ROWS, page_all, table
from services.growth import stage_for_level, xp_into_level
from services.streak_service import effective_streak

# Every read in this module pages through `db.connection.page_all`, which
# carries the rationale: PostgREST caps a response at `max_rows` and reports
# the cut with a 206, a 2xx that raise_for_status() ignores, so an unpaged
# read truncates silently. `events_since` backs the leaderboard's weekly-XP
# aggregation (and /me and /activity), so a truncated read here corrupts
# totals and rank order rather than merely under-reporting one card.
XP_EVENTS_PAGE = MAX_ROWS


def events_since(user_id: str | None, since: datetime) -> list[dict]:
    """All xp_events at/after `since`, optionally scoped to one user."""
    filters = {"created_at": f"gte.{since.isoformat()}"}
    if user_id:
        filters["user_id"] = f"eq.{user_id}"
    return list(page_all(
        table("xp_events"),
        "user_id,amount,created_at",
        filters=filters,
        order="created_at.asc,id.asc",
        page=XP_EVENTS_PAGE,
    ))


@lru_cache(maxsize=1)
def _live_catalog_count() -> int:
    """The number of live badges — one PostgREST read per process (#598).

    Cached because the read takes no arguments and the answer is byte-identical
    for every student on every call: it is the global `achievements` catalog
    filtered to `status = live`, which changes only when an admin publishes,
    unpublishes, creates or deletes a badge from the wiki. Every one of those
    writes lives in `services/admin/achievements.py` and calls
    `clear_achievement_catalog_cache()` — the #98 pairing CLAUDE.md requires,
    and the same shape as `growth._stages_cached` / `clear_growth_cache` over
    the other global gamification catalog.

    It returns an `int`, so there is no cached mutable to deep-copy, and the
    count rather than the rows is cached deliberately: nothing downstream
    wants the ids, and caching them would hand callers a shared list.

    The round trip removed is a `count=exact` one — `page_all` sends
    `Prefer: count=exact` on every page — so the saving is a full count of the
    matching set per submit, not merely a round trip.

    Per-process, like every #98 cache here: a replica that did not serve the
    admin write keeps the old denominator until its next deploy or restart.
    That is the documented trade for the catalog reads (`growth` has it too)
    and it is cosmetic — the "of M" in "N of M" — never an authorization or
    correctness input. `check_achievements` and the admin grant both re-read
    `achievements` live for anything that decides a grant. `/me` already shows
    a stale denominator for longer than this: `total_count` is deliberately
    not one of `routes/gamification.py::get_me`'s ETag inputs, so a published
    badge does not invalidate a client's 304 either.
    """
    return sum(1 for _ in page_all(
        table("achievements"), "id",
        filters={"status": "eq.live"},
        order="id.asc",
    ))


def live_achievement_count() -> int:
    """How many badges are live — the "of M" in the hero card's "N of M"."""
    return _live_catalog_count()


def clear_achievement_catalog_cache() -> None:
    """#98: every `achievements` mutator must call this."""
    _live_catalog_count.cache_clear()


@dataclass(frozen=True)
class MeInputs:
    """The cheap reads behind the hero card — and `/me`'s ETag inputs.

    Carries the `user_id` it was read for so `me_payload` needs no second
    opinion about whose card it is building. It used to take the id
    separately, which type-checked a transposition —
    `me_payload("userB", read_me_inputs("userA"))` returned userA's totals
    spliced with userB's `today_xp` — with nothing to catch it.
    """

    user_id: str
    total_xp: int
    level: int
    streak: int
    longest_streak: int
    daily_goal_xp: int
    earned_count: int
    total_count: int


def read_me_inputs(user_id: str) -> MeInputs:
    rows = table("users").select(
        "total_xp,level,streak_count,last_active_date,longest_streak,daily_goal_xp",
        filters={"id": f"eq.{user_id}"},
    )
    u = rows[0] if rows else {}

    # Both halves of "N of M" filter to live, or N can exceed M. Migration
    # 20260731194102 demoted ten legacy seeds to draft and deliberately kept
    # the rows people had already earned ("nobody loses a badge"), so counting
    # every user_achievements row against a live-only catalog puts badges in
    # the numerator that are absent from the denominator. `achievements!inner`
    # is what lets the `achievements.status` filter reach the embedded table
    # at all — the same form routes/profile.py's showcase uses, and without
    # the `!inner` PostgREST silently excludes nothing.
    earned = page_all(
        table("user_achievements"),
        "achievement_id,achievements!inner(id)",
        filters={"user_id": f"eq.{user_id}", "achievements.status": "eq.live"},
        # user_id is fixed, so achievement_id alone is the rest of the PK and
        # therefore a total order.
        order="achievement_id.asc",
    )
    # The denominator is the global live catalog, so it is read once per
    # process rather than once per card (#598); see `_live_catalog_count`.
    total_count = live_achievement_count()

    return MeInputs(
        user_id=user_id,
        total_xp=int(u.get("total_xp") or 0),
        level=int(u.get("level") or 1),
        # #767: a lapsed streak keeps its stored count until the next activity.
        streak=effective_streak(u),
        longest_streak=int(u.get("longest_streak") or 0),
        daily_goal_xp=int(u.get("daily_goal_xp") or 50),
        earned_count=sum(1 for _ in earned),
        total_count=total_count,
    )


def me_payload(inputs: MeInputs) -> dict:
    """The hero-card payload. `GET /api/gamification/me` returns this verbatim."""
    today = datetime.now(timezone.utc).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    today_xp = sum(
        int(e.get("amount") or 0) for e in events_since(inputs.user_id, today)
    )

    into, for_level = xp_into_level(inputs.total_xp)
    stage = stage_for_level(inputs.level)
    return {
        "level": inputs.level,
        "next_level": inputs.level + 1,
        "stage": {"slug": stage.get("slug"), "name": stage.get("name"),
                  "blurb": stage.get("blurb")},
        "total_xp": inputs.total_xp,
        "xp_into_level": into,
        "xp_for_level": for_level,
        "level_pct": round(into / for_level * 100) if for_level else 100,
        "streak": inputs.streak,
        "longest_streak": inputs.longest_streak,
        "daily_goal_xp": inputs.daily_goal_xp,
        "today_xp": today_xp,
        "earned_count": inputs.earned_count,
        "total_count": inputs.total_count,
    }


def me_snapshot(user_id: str) -> dict:
    """`me_payload` with its own reads — for callers with no ETag to serve."""
    return me_payload(read_me_inputs(user_id))
