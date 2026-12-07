"""Cheap personalization signals the quiz generator never asked for (#556, H4).

Each of these was already sitting in a table the request path touches, and
none of it reached the prompt:

  * `graph_nodes.times_studied` — in the row `generate_quiz` ALREADY reads,
    just not selected. Zero extra queries.
  * learning velocity — the 14-day computation already exists in
    `graph_service._compute_velocity`; this reuses it rather than writing a
    second one (see #557 for how two copies of one number ends).
  * an in-flight attempt on this concept — trivially available since #542
    added derived status.

The two the first pass deferred now land as well, at the granularity the data
actually supports rather than the one the issue's wording implied:

  * flashcard review state — **COURSE-level, not concept-level.** `flashcards`
    carries no concept link at all, so a concept-name match would be a
    permanent zero. What IS honest is "how many cards does this student have
    for this course, how many have they reviewed, and how long since the last
    review" — so that is what this reads. The field names, the F6 dimension
    names and the prompt line all say COURSE out loud; a line the model read
    as concept-level would be a lie about the student, which is precisely why
    this half was deferred rather than shipped as specified.
  * tutor recency — days since the last tutor turn that touched THIS concept,
    plus how many tutor sessions this course has had lately. The concept half
    reads `node_mastery_events` first (#596: indexed on `(node_id,
    created_at)`, no name matching, no offering dependency), and falls back to
    the `sessions` + `messages` scan it used to do alone, which is the only
    read that can see a turn the mastery log did not classify or did not
    record at all. The session COUNT still comes from `sessions`, which is
    offering-keyed; `messages` has no `user_id` (it is session-scoped), so
    ownership comes from that read and the message read is bounded to the ids
    it returned.

The keyspace, which is the whole difficulty
-------------------------------------------
Both new signals key on the OFFERING (`flashcards.offering_id`,
`sessions.offering_id`) while the route holds the abstract `course_id`, and
neither table has a `course_id` column to fall back on (0025 dropped and
recreated both without one). So the bridge has to match how the rows are
WRITTEN, and every writer resolves it the same enrollment-agnostic way:

  * `sessions` — `resolve_offering(course_id, create=True)`, the CURRENT
    term's offering, created if missing (`routes/learn.py:431`, `:882`);
  * imported `flashcards` — `resolve_offering(course_id)`, current term
    falling back to any offering of the course (`routes/flashcards.py:419`);
  * AI-generated `flashcards` — **no `offering_id` at all** (the insert at
    `routes/flashcards.py:248` omits the column), only a free-text `topic`.

Not one of them consults `enrollments`. Reading them back through an
enrollment-derived offering list — `user_offering_ids_for_course`, the obvious
helper — is therefore a foreign keyspace in the #553/#529 shape: after a term
rollover the two diverge permanently, because the no-retake rule keeps the
enrollment in the term the student took the course in while new sessions and
imports land on the current term's offering. An engaged student would read 0
sessions AS A FACT, with no F5 report to catch it (the offering list is not
empty, just wrong).

So the scope here is **every offering of the abstract course**
(`services.academics.course_offering_ids`, which lives there because CLAUDE.md
names that module as the single home for term/offering/enrollment
resolution). That is the exact closure of what those writers can stamp; it
costs one read instead of two, and ownership is not weakened by it, because
both tables carry `user_id` and both reads filter on it. What the enrollment
intersection was adding was not safety — it was the divergence.

Per the issue, these land BEHIND the F6 measurement: every signal records its
own prompt dimension, so `llm_usage.prompt_tokens` can be attributed and the
question "is this worth its tokens?" is answerable with data rather than
taste. That is the point of landing them together.

Contract: never raises, and every read is owner-scoped and bounded. This runs
on the generation request path as one leg of the existing gather; a signal
nobody strictly needs must never be able to fail a quiz.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, NamedTuple

from db.connection import like_literal, pg_quote_value, table
from learning.void_store import voided_event_ids
from services.session_modes import NOT_REVIEW
from services.timestamps import calendar_days_since
from services.tool_signals import Expect, report_empty_result

logger = logging.getLogger(__name__)

#: Cap on the mastery events read for the velocity computation. `_compute_velocity`
#: only looks 14 days back, so an unbounded read is pure transfer cost.
_EVENT_SCAN_LIMIT = 60

#: Cap on the flashcard read, which is already narrowed to ONE course by the
#: `or=` tree in `_flashcards`. The card COUNT is exact regardless (it comes
#: from Content-Range); the cap only bounds how many rows have to cross the
#: wire to tally reviews.
_FLASHCARD_SCAN_LIMIT = 200

#: How far back "recently tutored" looks, matching the velocity window so the
#: two signals in this block describe the same stretch of time.
_TUTOR_WINDOW_DAYS = 14
#: Most recent sessions scanned for concept touches, and the message cap
#: across them. Both are bounds, not filters: the session COUNT is exact
#: regardless (`select_with_count`), and a concept not found inside the scan
#: reports unknown rather than "not recently tutored".
_TUTOR_SESSION_SCAN = 5
_TUTOR_MESSAGE_SCAN = 120

#: The `node_mastery_events.event_type` values a TUTOR turn wrote (#596).
#: HISTORICAL ONLY since PR #866 (PKG-14b): these were written by
#: `agents/tools/graph.py::update_mastery_tool`, which that PR deleted along
#: with its `TUTOR_EVENT_TYPES` map, making graded evidence the graph's only
#: mastery writer. Rows already in the log (and the seeded ones) still answer
#: the cheap read; nothing new lands here, so new data falls to the message
#: scan below. The list is NOT widened to `'evidence'`, the one type still
#: written: the quiz's own submissions write that type too, so the filter
#: would hand the model a quiz submission as tutoring, which is precisely the
#: distinction the next paragraph is about.
#:
#: Filtering on the value, not on the `tutor_` PREFIX (20260814051517 made the
#: prefixes load-bearing, so a prefix match would work): `like` would also
#: match a future `tutor`-prefixed value written by something that is not a
#: tutor TURN, and the point of this read is "the tutor covered this concept",
#: not "something tutor-ish happened".
#:
#: A NULL `event_type` — an unclassified turn — is deliberately NOT here. A
#: mastery event exists but does not identify itself as a tutor turn, and
#: deciding that NULL means "tutor" would hand the model a quiz submission as
#: tutoring. Those turns are what the message-scan fallback is for.
_TUTOR_MASTERY_EVENT_TYPES = ("tutor_interaction", "tutor_correction", "tutor_quiz")

class CourseScope(NamedTuple):
    """How this student's course-keyed rows can be found.

    Two keys because neither alone finds the collection: imported flashcards
    carry an `offering_id`, AI-generated ones never do and take a free-text
    `topic` — which the Study screen matches against the course name.

    `offering_ids` is **every offering of the abstract course**, not this
    student's enrollments — see the module docstring for why that distinction
    is the whole bug. `None` means the resolution itself could not be done,
    and is distinct from `[]`: "resolved, and this course has no offering at
    all", which is a fact and a suspicious one (see `_report_dark_scope`).

    `name_failed` is the same tri-state one level over: a `courses` read that
    RAISED leaves `course_name=None`, which is indistinguishable from a course
    that has no name — and the flashcard read needs to tell those apart,
    because the name is the only key that reaches an AI-generated card.

    Public, and the caller builds it: the quiz route already reads this
    course's row for grounding and needs the offerings in a second concurrent
    leg, so resolving once and passing it in is the difference between three
    reads and six. It is a required argument of `gather_signals` rather than
    an optional one for the same reason the fields are tri-state — a caller
    that silently got no scope would get silently unknown signals.
    """

    offering_ids: list[str] | None = None
    course_name: str | None = None
    name_failed: bool = False


class _Flashcards(NamedTuple):
    cards: int | None = None
    reviewed: int | None = None
    last_review_days: int | None = None


class _Tutor(NamedTuple):
    sessions_14d: int | None = None
    concept_days_since: int | None = None


class QuizSignals(NamedTuple):
    """What else we know about this student and this concept.

    Every field is optional in the "we couldn't tell" sense: `None` means the
    read failed or was skipped, and is deliberately distinct from a zero,
    which is a fact about the student.
    """

    times_studied: int | None = None
    velocity_per_day: float | None = None
    in_flight_attempts: int | None = None
    #: COURSE-scoped, never concept-scoped — the name is load-bearing, see the
    #: module docstring.
    flashcards_course_cards: int | None = None
    flashcards_course_reviewed: int | None = None
    flashcards_course_last_review_days: int | None = None
    tutor_course_sessions_14d: int | None = None
    tutor_concept_days_since: int | None = None

    def as_dimensions(self) -> dict[str, Any]:
        """F6: what this block contributed, for token attribution.

        One dimension per FIELD, so the morning can price each signal on its
        own and drop the ones that don't earn their tokens — a signal that
        reaches the prompt without a dimension is one whose cost nobody can
        attribute, which is the thing this issue asked to avoid.
        """
        return {
            "signal_times_studied": self.times_studied,
            "signal_velocity": self.velocity_per_day,
            "signal_in_flight": self.in_flight_attempts,
            "signal_flashcards_course_cards": self.flashcards_course_cards,
            "signal_flashcards_course_reviewed": self.flashcards_course_reviewed,
            "signal_flashcards_course_last_review_days": (
                self.flashcards_course_last_review_days
            ),
            "signal_tutor_course_sessions_14d": self.tutor_course_sessions_14d,
            "signal_tutor_concept_days_since": self.tutor_concept_days_since,
        }


def gather_signals(
    user_id: str,
    concept_node_id: str,
    *,
    scope: CourseScope,
    times_studied: Any = None,
    course_id: str | None = None,
    concept_name: str = "",
    has_graph: bool | None = None,
) -> QuizSignals:
    """Collect the cheap signals for one (student, concept).

    `times_studied` is passed IN rather than re-read: `generate_quiz` already
    fetches that row to resolve the concept name and course, so selecting one
    more column costs nothing and a second read would cost a round-trip to
    learn something we were already told. `course_id` and `concept_name` come
    from that same row for the same reason.

    `scope` is the same idea one level up, and is REQUIRED: its reads are ones
    the quiz route already makes in concurrent legs (see `CourseScope`), and a
    default would let a caller get silently-unknown course signals by
    forgetting an argument — the failure mode this whole module is written
    against.

    `has_graph` is what the caller knows about this student's graph in this
    course, for the F5 dark-scope report below. `True` skips a probe that
    could only return what the caller just read; `None` means "I don't know,
    go and check". Only assert it if you actually looked: `generate_quiz`
    reads an owner-scoped `graph_nodes` row on its way in, so it holds the
    fact — but `scripts/benchmark_quiz.py` calls the same generator with a
    fixture user that has no graph at all, and an assertion baked into this
    module would have made every benchmark run write a false discrepancy.

    Without a `course_id` the two course-keyed signals are SKIPPED rather than
    guessed at: there is no other key that finds this student's flashcards or
    tutor sessions, and a graph node with no course really does leave them
    unknowable.
    """
    flashcards = _Flashcards()
    tutor = _Tutor()
    if course_id:
        if scope.offering_ids == []:
            # Resolved, and found none — a fact, and a suspicious one. `None`
            # (couldn't resolve) is a different situation and stays quiet.
            _report_dark_scope(user_id, course_id, has_graph)
        if scope.offering_ids is not None and not scope.name_failed:
            # The flashcard signal needs the offering leg even though it can
            # also match on the course name: with the offerings unknown, a
            # topic-only match would silently omit every imported deck and
            # report the remainder as though it were the whole collection. A
            # partial count presented as a fact is worse than no count.
            #
            # And it needs the NAME leg to be trustworthy too, for the
            # mirror-image reason: a `courses` read that RAISED leaves an
            # offering-only tree, which cannot see an AI-generated card (those
            # carry no `offering_id`), so it would report a subset of the
            # collection — or a verified zero — as the whole answer.
            flashcards = _flashcards(user_id, scope)
        # The tutor signal is no longer gated on the offering leg (#596). Its
        # session COUNT still is, and says so by staying `None` — but its
        # concept half now reads `node_mastery_events`, which is keyed on the
        # node and has no offering dependency at all. A course whose offering
        # could not be resolved used to lose both halves; it keeps the one
        # that never needed an offering.
        tutor = _tutor_recency(user_id, scope, concept_name, concept_node_id)

    return QuizSignals(
        times_studied=_coerce_int(times_studied),
        velocity_per_day=_velocity(concept_node_id),
        in_flight_attempts=_in_flight(user_id, concept_node_id),
        flashcards_course_cards=flashcards.cards,
        flashcards_course_reviewed=flashcards.reviewed,
        flashcards_course_last_review_days=flashcards.last_review_days,
        tutor_course_sessions_14d=tutor.sessions_14d,
        tutor_concept_days_since=tutor.concept_days_since,
    )


def _coerce_int(value: Any) -> int | None:
    try:
        return int(value) if value is not None else None
    except (TypeError, ValueError):
        return None


def _velocity(concept_node_id: str) -> float | None:
    """Mastery gained per day over the last 14 days, via graph_service's own
    computation — imported, not re-derived."""
    if not concept_node_id:
        return None
    try:
        from services.graph_service import _compute_velocity

        # spec §13 A123: a void row (graded against an item staff retired) is
        # no part of the velocity — left out before the cap, as get_graph does
        voided = voided_event_ids(node_id=concept_node_id)
        filters = {"node_id": f"eq.{concept_node_id}"}
        if voided:
            filters["id"] = f"not.in.({','.join(pg_quote_value(v) for v in sorted(voided))})"
        rows = table("node_mastery_events").select(
            "delta,created_at",
            filters=filters,
            # desc + limit so the cap keeps the NEWEST events; asc + limit
            # would keep the oldest, which is the opposite of what a 14-day
            # window wants.
            order="created_at.desc",
            limit=_EVENT_SCAN_LIMIT,
        ) or []
        # ...then REVERSED, because `_compute_velocity` derives its window
        # from `recent[0]` as the OLDEST recent event — `get_graph` feeds it
        # `created_at.asc` for exactly that reason. Handing it newest-first
        # collapses `days` to 1 and inflates the result by up to 14x, so the
        # Tree and the quiz prompt would report different velocities for the
        # same concept. That is the "two copies of one number" failure this
        # module cites #557 for, reintroduced through the argument instead of
        # the algorithm.
        return _compute_velocity(list(reversed(rows)))
    except Exception:
        logger.debug("quiz signals: velocity read failed", exc_info=True)
        return None


def _in_flight(user_id: str, concept_node_id: str) -> int | None:
    """Attempts on this concept the student started and has not finished.

    Owner-scoped, and it applies #542's TTL rather than only checking the two
    NULL stamps. `_attempt_status` treats an in-progress row past the TTL as
    abandoned EVEN BEFORE the lazy sweep stamps `abandoned_at` — and the sweep
    runs on the history/list reads, not on generation. So a NULL-only check
    would tell the model about attempts the rest of the app already calls
    abandoned: a student who generated three quizzes last week and never
    opened their history would be told they have three in flight.

    #760: and it applies that TTL the way `_attempt_status` does — to the
    NEWER of `created_at` and the last recorded answer. An attempt generated
    two days ago but answered minutes ago is being worked on; get_attempt,
    the history list and the sweep all say in_progress, so this must too.
    Hence two parts: the open attempts fresh by `created_at` (an exact count),
    plus the older open ones that have an answer inside the window.
    """
    if not user_id or not concept_node_id:
        return None
    try:
        from services.quiz.attempts import _abandon_cutoff

        cutoff = _abandon_cutoff().isoformat()
        open_on_concept = {
            "user_id": f"eq.{user_id}",
            "concept_node_id": f"eq.{concept_node_id}",
            "completed_at": "is.null",
            "abandoned_at": "is.null",
        }
        _rows, fresh = table("quiz_attempts").select_with_count(
            "id",
            filters={**open_on_concept, "created_at": f"gte.{cutoff}"},
            limit=1,
        )
        # The exact count, not `len(rows)` under a cap: a saturated page would
        # report "20" as though it were a fact about the student.
        old_ids = sorted({
            r["id"] for r in (table("quiz_attempts").select(
                "id", filters={**open_on_concept, "created_at": f"lt.{cutoff}"},
            ) or []) if r.get("id")
        })
        if not old_ids:
            return fresh
        # Only answers inside the window can make an old attempt live (an
        # answer is never older than its attempt), so the read stays small.
        active = table("quiz_responses").select(
            "attempt_id",
            filters={
                "attempt_id": f"in.({','.join(old_ids)})",
                "answered_at": f"gte.{cutoff}",
            },
        ) or []
        return fresh + len({r["attempt_id"] for r in active if r.get("attempt_id")})
    except Exception:
        logger.debug("quiz signals: in-flight read failed", exc_info=True)
        return None



#: Whole CALENDAR days since a stored timestamp — the shared rule, so this
#: module and the exam line one sentence away in the same prompt agree about
#: what "yesterday" means. See `services/timestamps.py`.
_days_since = calendar_days_since


def _report_dark_scope(
    user_id: str, course_id: str, has_graph: bool | None,
) -> None:
    """F5: this student has graph nodes in a course that has NO offering.

    Everything keyed on the offering — the tutor signal here, and the class
    misconceptions on the same key — is therefore silently dark for them,
    which is the #553 keyspace shape rather than "this student has nothing
    yet". Note that this is now a genuinely odd state rather than a routine
    one: it is a property of the COURSE, not of the student's enrollment, and
    every path that creates graph data for a course (upload, tutoring)
    resolves an offering with `create=True` on the way.

    `has_graph` is the caller's own knowledge, passed straight through to
    `plausible`. `True` skips a probe that could only return what the caller
    just read — a guaranteed-True round trip on the request path, once per
    generation, forever. `None` lets the probe run, which is what a caller
    that did NOT read a graph row needs (see `gather_signals`). The
    expectation ships in the event either way: it is what a rollup reads to
    know WHY this was unexpected.

    `scope` narrows the probe to this course, so a student with a graph in
    some OTHER course does not answer the question that was asked.
    """
    report_empty_result(
        "quiz_signals.offerings_for_course",
        user_id=user_id,
        count=0,
        expect=Expect.HAS_GRAPH,
        feature="quiz",
        plausible=has_graph,
        scope={"course_id": f"eq.{course_id}"},
        payload={"course_id": course_id},
    )


def _flashcards(user_id: str, scope: CourseScope) -> _Flashcards:
    """This student's flashcards FOR THIS COURSE: how many, how many reviewed,
    and how long since the most recent review.

    Course-level on purpose (module docstring): there is no concept↔card link
    to read, so a concept-scoped version of this would return zero forever.

    The course filter is an `or=` logic tree because the two keys that reach a
    card are different and NOT exclusive:

      * `offering_id` — set on IMPORTED cards, to any offering of this course
        (`routes/flashcards.py:419`);
      * `topic` — free text on every card, and the ONLY key that reaches an
        AI-generated one, since that insert omits `offering_id` entirely.

    A card can match both, so two counted reads would double-count the
    overlap, while a `user_id`-only scan would drag the student's whole
    collection across the wire and cap the count of a course with three cards
    behind a course with four hundred.

    The topic half is a SUBSTRING match, deliberately, because that is what
    the Study screen does — `Study.tsx` assigns a card to a course with
    `topic.toLowerCase().includes(courseName.toLowerCase())`. An earlier draft
    of this used case-insensitive equality on the theory that "every writer
    sets topic to the course name"; that is true of the generate path (whose
    only caller passes `course.course_name`) but false of the import path,
    where `topic` is a text box the student types into. Equality therefore
    missed every imported deck whose topic was anything but the exact course
    name, and disagreed with the count the student can see on their own
    screen.

    Between them the two clauses are a superset of the Study screen's course
    view — an imported card whose topic does not name the course is one the UI
    files elsewhere but that the student really did import against this
    course. That is what the prompt line and the budget doc say is being
    counted: cards *for this course*, by either key.

    `front`/`back` are column-encrypted and never selected: this signal has no
    use for the text.

    The caller guarantees `scope.offering_ids is not None` and
    `not scope.name_failed`: with either half unknown the surviving clause
    would report a subset of the collection as the whole of it.
    """
    clauses = []
    if scope.offering_ids:
        clauses.append(f"offering_id.in.({','.join(scope.offering_ids)})")
    if scope.course_name:
        # `%…%` around an escaped literal: a substring match on the value, not
        # a pattern built out of it. `like_literal` neutralizes any `%`/`_`
        # the course name itself contains, so only these two are wildcards.
        needle = pg_quote_value(f"%{like_literal(scope.course_name)}%")
        clauses.append(f"topic.ilike.{needle}")
    if not clauses:
        return _Flashcards()

    try:
        rows, total = table("flashcards").select_with_count(
            "times_reviewed,last_reviewed_at",
            filters={
                "user_id": f"eq.{user_id}",
                "or": f"({','.join(clauses)})",
            },
            # Newest review first, so a truncated page still holds the most
            # recent one and the recency answer survives the cap.
            order="last_reviewed_at.desc.nullslast",
            limit=_FLASHCARD_SCAN_LIMIT,
        )
    except Exception:
        logger.debug("quiz signals: flashcard read failed", exc_info=True)
        return _Flashcards()

    rows = rows or []
    if total > len(rows):
        # The count is exact whatever the cap does — it comes from
        # Content-Range, not from `len(rows)` — but "how many are reviewed"
        # would be capped, and the model would read the cap as a fact. That
        # one goes unknown; the other two do not have to.
        logger.debug(
            "quiz signals: flashcard scan truncated at %s of %s; the count "
            "stands, the reviewed tally does not", len(rows), total,
        )
        return _Flashcards(
            cards=total, last_review_days=_oldest_review(rows),
        )

    return _Flashcards(
        cards=total,
        reviewed=sum(
            1 for r in rows if (_coerce_int(r.get("times_reviewed")) or 0) > 0
        ),
        last_review_days=_oldest_review(rows),
    )


def _oldest_review(rows: list[dict]) -> int | None:
    """Days since the most recent review among these cards, or None if none
    has ever been reviewed — not 0, which would read as "reviewed today".

    `min` rather than "take the first row": the query asks for
    `last_reviewed_at.desc`, but relying on that makes the answer
    wrong-and-silent if the ordering is ever dropped or degraded in transport.
    It is computable here for nothing (`exam_proximity._resolve` makes the
    same call for the same reason).
    """
    ages = [
        d for d in (_days_since(r.get("last_reviewed_at")) for r in rows)
        if d is not None
    ]
    return min(ages) if ages else None


def _tutor_recency(
    user_id: str, scope: CourseScope, concept_name: str, concept_node_id: str = "",
) -> _Tutor:
    """When the tutor last covered THIS concept, and how busy this course has
    been in the tutor lately (started in the window, or still open).

    #596: the concept half reads `node_mastery_events` FIRST. That table is
    indexed on `(node_id, created_at)` — the exact shape of the question — it
    needs no name matching, so a concept the tutor spelled differently cannot
    silently miss, and it has no offering dependency at all, so it is immune
    to the keyspace class #553/#529 and the #592 merge-gate review were about.
    `_velocity` in this module already reads it, so the table is not new here.

    It is a SUPPLEMENT, not a replacement, and the reviewer who said so was
    right. Two things the mastery log cannot answer:

      * an UNCLASSIFIED turn writes a NULL `event_type`, so a mastery event
        exists but does not say it was a tutor turn;
      * a new-node INTRODUCTION writes no mastery event at all — often the
        most interesting "we just covered this" case.

    So the `sessions` + `messages` scan stays, as the fallback that covers
    both. The fallback is the expensive half (a message scan over up to
    `_TUTOR_MESSAGE_SCAN` rows), and a primary hit skips it entirely — but
    since PR #866 only historical rows can produce one, so most requests now
    pay the scan. Which read answered is no longer counted: the reason, and
    why the filter is not widened to cover the loop, are in
    `_TUTOR_MASTERY_EVENT_TYPES`.

    The session COUNT is a different fact and still offering-keyed, so it is
    unknown without an offering even when the concept half answered.
    `messages` is session-scoped and carries no `user_id`, so ownership comes
    from the `sessions` read and the message read is bounded to the ids it
    returned. `content` is column-encrypted and never selected — the concept
    lives in the plaintext `graph_update_json` the tutor's graph tools write,
    and in a session's `topic`: a turn the student wrote in a session opened
    on this concept is tutoring on it. PKG-14b (spec §11.2) took away the
    tutor's mastery tool, whose `updated_nodes` named most of the concepts a
    turn covered; without the topic the fallback went quiet (#866 K47).
    """
    primary = _mastery_recency(concept_node_id)
    if not scope.offering_ids:
        # Sessions key on the offering only; without one there is no way to
        # tell this course's sessions from any other's — and no fallback
        # either, since it reads those same sessions. The mastery read above
        # needed no offering, which is the point of it: this used to return
        # nothing at all here.
        return _Tutor(concept_days_since=primary)

    cutoff = datetime.now(timezone.utc) - timedelta(days=_TUTOR_WINDOW_DAYS)
    try:
        sessions, total = table("sessions").select_with_count(
            "id,started_at,topic",
            filters={
                "user_id": f"eq.{user_id}",
                "offering_id": f"in.({','.join(scope.offering_ids)})",
                **NOT_REVIEW,  # learning-loop review sessions are not tutoring
                # Started recently OR never finished. `started_at` alone
                # excludes the dashboard's first-class "Where you left off"
                # resume flow: a session is not auto-ended and has no age
                # gate, so one opened three weeks ago and used yesterday reads
                # as no tutoring at all. Including the open ones widens the
                # claim, so the prompt line says "or still open" rather than
                # asserting they all happened inside the window.
                "or": (
                    f"(started_at.gte.{cutoff.isoformat()},ended_at.is.null)"
                ),
            },
            order="started_at.desc",
            limit=_TUTOR_SESSION_SCAN,
        )
    except Exception:
        logger.debug("quiz signals: tutor session read failed", exc_info=True)
        # The count is unknown, but the mastery read already answered the
        # concept half and owes nothing to `sessions`.
        return _Tutor(concept_days_since=primary)

    # `total` (the exact count) is what gets reported, not `len(sessions)`:
    # the cap bounds the concept scan below, and reporting it as the session
    # count would hand the model the cap as a fact about the student.
    sessions = sessions or []
    if primary is not None:
        # The primary read answered, so the message scan — the expensive half
        # of this signal — is not made at all.
        return _Tutor(sessions_14d=total, concept_days_since=primary)

    session_ids = [s["id"] for s in sessions if s.get("id")]
    key = _normalize(concept_name)
    if not session_ids or not key:
        return _Tutor(sessions_14d=total)

    # Sessions opened on this concept (#866 K47): the student's own turns there count too.
    on_concept = [s["id"] for s in sessions if s.get("id") and _normalize(s.get("topic")) == key]
    filters = {"session_id": f"in.({','.join(session_ids)})"}
    if on_concept:
        filters["or"] = f"(graph_update_json.not.is.null,and(role.eq.user,session_id.in.({','.join(on_concept)})))"
    else:
        filters["graph_update_json"] = "not.is.null"
    try:
        messages = table("messages").select(
            "created_at,graph_update_json,session_id,role",
            filters=filters,
            order="created_at.desc",
            limit=_TUTOR_MESSAGE_SCAN,
        ) or []
    except Exception:
        # Two reads, two independent facts: losing the concept scan is no
        # reason to discard the count we already have.
        logger.debug("quiz signals: tutor message read failed", exc_info=True)
        return _Tutor(sessions_14d=total)

    for msg in messages:  # newest first — the first match is the most recent
        own_turn = msg.get("role") == "user" and msg.get("session_id") in on_concept
        if own_turn or _touches_concept(msg.get("graph_update_json"), key):
            days = _days_since(msg.get("created_at"))
            # Nothing is counted here. Until PR #866 a fallback hit meant the
            # mastery log had failed to classify a turn it DID record, which
            # was worth an F5 count (`quiz_signals.tutor_mastery_recency`).
            # #866 (PKG-14b) deleted the tutor's mastery tool outright, so no
            # `event_type` identifies a tutor turn any more and the primary
            # read answers only from rows written before it: a fallback hit is
            # now the ordinary path, and counting it would be the alarm
            # fatigue `tool_signals` exists to avoid. See `_mastery_recency`.
            return _Tutor(sessions_14d=total, concept_days_since=days)
    # Unknown, not "never": the scan is bounded to the most recent sessions in
    # a 14-day window, so a concept last tutored before that looks identical
    # to one never tutored at all. Nothing is reported here: both reads empty
    # is exactly what a student who has not been tutored on this concept looks
    # like, and firing on ordinary emptiness is the alarm fatigue
    # `tool_signals` exists to avoid.
    return _Tutor(sessions_14d=total)


def _mastery_recency(concept_node_id: str) -> int | None:
    """Days since the last TUTOR-classified mastery event on this node (#596).

    Answers from HISTORICAL rows only: see `_TUTOR_MASTERY_EVENT_TYPES` on
    what PR #866 took away. Kept rather than deleted because those rows are
    real — a student tutored before #866, or a seeded account — and the read
    is one indexed row, so it costs nothing when it misses.

    One indexed read on `(node_id, created_at)`, newest first, capped at one
    row: this asks "when", not "how often". `None` means the log cannot
    answer — no tutor-classified event, or the read failed — and the caller
    falls back to the message scan. It never means "never": see the
    `_TUTOR_MASTERY_EVENT_TYPES` note on what the log does not record.

    No owner filter, and none available: `node_mastery_events` has no
    `user_id` (ownership is through `graph_nodes`, which is how its RLS policy
    is written). The node id comes from the row `generate_quiz` already read
    for this student, so the scoping is the caller's, as it is for `_velocity`
    on the same table.
    """
    if not concept_node_id:
        return None
    try:
        rows = table("node_mastery_events").select(
            "created_at",
            filters={
                "node_id": f"eq.{concept_node_id}",
                "event_type": f"in.({','.join(_TUTOR_MASTERY_EVENT_TYPES)})",
            },
            order="created_at.desc",
            limit=1,
        ) or []
    except Exception:  # noqa: BLE001 — a signal read must never fail a quiz
        # "Can't tell", and the fallback below the caller covers it. Narrowing
        # this would turn an unforeseen transport error into a 502 on a
        # generation that has everything it needs.
        logger.debug("quiz signals: tutor mastery read failed", exc_info=True)
        return None
    return _days_since(rows[0].get("created_at")) if rows else None


def _touches_concept(payload: Any, key: str) -> bool:
    """Whether one turn's `graph_update_json` names this concept.

    Shape comes from `chat_stream.merge_graph_updates`: `{"new_nodes": [...],
    "updated_nodes": [...]}`, each item a dict with `concept_name`. The column
    is JSONB, but `end_session`'s own reader tolerates a string shape, so this
    does too.
    """
    if not payload:
        return False
    try:
        if isinstance(payload, str):
            payload = json.loads(payload)
        if not isinstance(payload, dict):
            return False
        for bucket in ("updated_nodes", "new_nodes"):
            for item in payload.get(bucket) or []:
                if isinstance(item, dict) and _normalize(item.get("concept_name")) == key:
                    return True
    except Exception:
        logger.debug("quiz signals: unreadable graph_update_json", exc_info=True)
    return False


def _normalize(name: Any) -> str:
    """graph_service's own case/whitespace fold — imported, not re-derived, so
    a concept the tutor spelled differently still matches the one dedup keyed
    on (the mistake #557 records the cost of)."""
    from services.graph_service import _normalize_concept

    return _normalize_concept(str(name or ""))


def prompt_parts(signals: QuizSignals) -> list[str]:
    """One phrase per signal we actually have, or [] when we have nothing.

    Omission is deliberate: "times studied: unknown" spends tokens to say
    nothing, and a block of unknowns trains the model to ignore the block.
    `prompt_block` joins these into the single-concept quiz's line; a quiz
    over several concepts (services/quiz/multi.py) writes one line each.
    """
    parts: list[str] = []
    if signals.times_studied is not None:
        parts.append(f"studied {signals.times_studied}x")
    if signals.velocity_per_day:
        # Falsy 0.0 is skipped on purpose: `_compute_velocity` returns 0.0
        # both for "no recent gain" and "not enough data", so reporting it
        # would assert stagnation we cannot distinguish from silence.
        parts.append(f"recent mastery gain ~{signals.velocity_per_day:.3f}/day")
    if signals.in_flight_attempts:
        parts.append(
            f"{signals.in_flight_attempts} unfinished attempt(s) on this concept"
        )
    if signals.flashcards_course_cards:
        # "for this COURSE, not this concept" is not padding. There is no
        # concept↔card link in the schema, so a model that read this as
        # concept-level would infer the student has drilled THIS concept when
        # the cards may be about anything in the course. A zero is skipped:
        # "0 flashcards" steers nothing and costs tokens.
        part = (
            f"{signals.flashcards_course_cards} flashcard(s) for this COURSE "
            f"(not this concept)"
        )
        if signals.flashcards_course_reviewed is not None:
            part += f", {signals.flashcards_course_reviewed} reviewed"
        days = signals.flashcards_course_last_review_days
        if days is not None:
            part += (
                ", last review today" if days == 0
                else f", last review {days}d ago"
            )
        parts.append(part)
    if signals.tutor_concept_days_since is not None:
        # Unlike the counts, a 0 here is the STRONGEST form of this signal —
        # they were tutored on exactly this concept today.
        days = signals.tutor_concept_days_since
        parts.append(
            "tutored on this concept today" if days == 0
            else "last tutored on this concept yesterday" if days == 1
            else f"last tutored on this concept {days} days ago"
        )
    if signals.tutor_course_sessions_14d:
        # "or still open" is not padding either: the read counts sessions
        # STARTED inside the window plus any that were never ended, because
        # the resume flow leaves them open indefinitely. Saying only "in the
        # last 14 days" would assert a thing the query did not check.
        parts.append(
            f"{signals.tutor_course_sessions_14d} tutor session(s) in this "
            f"course in the last {_TUTOR_WINDOW_DAYS} days or still open"
        )
    return parts


def prompt_block(signals: QuizSignals) -> str:
    """The signals as the one sentence a single-concept prompt carries, or ""."""
    parts = prompt_parts(signals)
    if not parts:
        return ""
    return " Student signals: " + "; ".join(parts) + "."
