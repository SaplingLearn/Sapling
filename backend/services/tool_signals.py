"""Silent-empty detection for agent tool results (F5, #544 addendum Part 2).

The bug class this exists to end
--------------------------------
Three of the quiz's personalization inputs returned zero rows for months
and nobody noticed:

* `quiz_context` writes 42P10'd into a swallowed `except: pass` from
  migration 0025 onward (#529) — the digest was always empty;
* `read_misconceptions_for_course` filtered
  `offering_concept_stats.offering_id` with the ABSTRACT course id, an id
  from a different keyspace — near-certainly zero rows;
* the digest coercer looked for `misconceptions`/`common_errors` while the
  writer wrote `common_mistakes` — the rows that did exist read as empty.

Every one of them failed the same way: **an empty list is exactly what
"this student has nothing yet" looks like.** A first-week student really
does have no attempts, no digest and no class misconceptions, so no caller
could treat empty as an error, and none did. The failures were therefore
indistinguishable from correct behaviour at every layer — logs, metrics,
tests and the prompt itself.

What this adds
--------------
The missing half of the signal: *did this student plausibly have data?*
Zero rows from a student who has enrollments / completed attempts / a
populated graph is a discrepancy worth a warning and a countable event.
Zero rows from a student with none of those is silence.

It is deliberately generic (`feature=` distinguishes callers) so the tutor's
read tools can route through the same seam — the fourth instance of this bug
class is as likely to land there as in the quiz.

Contract, matching every other observability path in this codebase: **never
raises, never blocks the tool it observes.** A probe that fails means
"can't tell", which produces no FINDING — a broken probe must not manufacture
them any more than it should hide them. It does, however, produce a WARNING:
silence toward the caller is not silence toward the operator, and a probe that
can never answer would otherwise leave this whole seam inert while looking
exactly like "nothing is wrong" — the bug class one layer up.
"""

from __future__ import annotations

import asyncio
import logging
from enum import Enum

from db.connection import table
from services.events_service import log_event

logger = logging.getLogger(__name__)


class Expect(str, Enum):
    """Why this tool's caller believes the student might have data.

    The probe is per-expectation on purpose. "Should there be misconceptions
    for this course?" and "should there be past attempts?" are different
    questions, and answering them with one generic has-any-data check would
    reintroduce exactly the wrong-source mismatch that made the misconception
    tool silently empty in the first place.
    """

    #: Enrolled in at least one offering — so a class-scoped aggregate could exist.
    ENROLLED = "enrolled"
    #: Has completed at least one quiz attempt — so history/digest could exist.
    HAS_ATTEMPTS = "has_attempts"
    #: Has at least one knowledge-graph node — so concept reads could return rows.
    HAS_GRAPH = "has_graph"
    #: Class aggregates CARRYING MISCONCEPTION TEXT exist for the
    #: caller-supplied offerings. Not merely "a stats row exists": the
    #: aggregation writes a row per concept as soon as a class has any
    #: activity and fills `common_misconceptions` only when it has something
    #: to say, so bare existence is true for classes that have nothing to
    #: offer and would fire on every generation (see the filter below).
    #:
    #: NOT owner-scoped — `offering_concept_stats` has no user_id, by design
    #: (it is anonymized class data), so the caller must supply the offering
    #: scope. This is the probe that catches a KEYSPACE mismatch: aggregates
    #: exist for this class, but the tool's own query found none — which is
    #: exactly how #553 (course id passed where offering id was expected)
    #: presents.
    COURSE_HAS_AGGREGATES = "course_has_aggregates"
    #: This graph node has at least one mastery event — so a read of
    #: `node_mastery_events` for it could return rows. The caller scopes it to
    #: the node with ``{"node_id": "eq.<node>"}``; the table has no `user_id`
    #: (ownership is through `graph_nodes`, which is how its RLS policy is
    #: written), so it is NOT owner-scoped and the scope is mandatory.
    #:
    #: The expectation this names is narrow on purpose: "the mastery log has
    #: something to say about this concept", not "this student has mastery
    #: events". A student-wide version would be true for anyone who has ever
    #: answered a quiz and would fire on every first quiz on a new concept.
    #: #596's caller (`quiz/signals.py::_report_mastery_recency_miss`) passes
    #: `plausible` outright — it holds proof, from the fallback read — so the
    #: probe below is for a future caller that does not.
    HAS_MASTERY_EVENTS = "has_mastery_events"
    #: Has at least one live (not soft-deleted) document — so a course-materials
    #: read could return rows. The caller scopes it to a course with
    #: ``{"course_offerings.course_id": "eq.<course>"}``, which PostgREST
    #: resolves through the documents→course_offerings FK (see
    #: ``_PROBE_SELECT``). Deliberately NOT scoped by offering ids: the tool
    #: that reads documents resolves course → offerings in app code, so a probe
    #: keyed on those same ids shares the read's keyspace and can only ever
    #: agree with it — the #553 blind spot, rebuilt.
    HAS_DOCUMENTS = "has_documents"


# (table, extra filters, owner_scoped). Each probe is a single indexed read
# capped at one row: this runs on the request path, and "does any row exist"
# never needs a count.
_PROBES: dict[Expect, tuple[str, dict, bool]] = {
    Expect.ENROLLED: ("enrollments", {}, True),
    # Completed only — an in-flight attempt is not evidence of history worth
    # digesting, and counting one would flag every student mid-first-quiz.
    Expect.HAS_ATTEMPTS: ("quiz_attempts", {"completed_at": "not.is.null"}, True),
    Expect.HAS_GRAPH: ("graph_nodes", {}, True),
    # `neq.{}` — rows whose misconception array actually has TEXT in it, not
    # merely rows that exist. The aggregation writes a stats row per concept
    # as soon as a class has any activity, and leaves `common_misconceptions`
    # empty until it has something to say: on 2026-08-22 that was 0 of 72 rows
    # on staging and 0 of 73 on prod. Probing for bare existence would then
    # report a discrepancy on every generation for every student — the alarm
    # fatigue this helper exists to avoid. The expectation is "this class has
    # misconceptions to offer", so that is what the probe must ask.
    # M8: and only rows built under the distinct-student floor, which are the
    # only rows the reader serves (a pre-floor row is not "data to offer").
    # That floor filter is added per call (_floor_filters), from the same
    # constant the reader uses, so the two can never disagree.
    Expect.COURSE_HAS_AGGREGATES: (
        "offering_concept_stats",
        {"common_misconceptions": "neq.{}"},
        False,
    ),
    Expect.HAS_DOCUMENTS: ("documents", {"deleted_at": "is.null"}, True),
    # Not owner-scoped: no user_id column (see the expectation's note), so the
    # caller's `{"node_id": ...}` scope is what makes this answerable at all —
    # and `_user_plausibly_has_data` refuses an unscoped probe on a table it
    # cannot narrow, which is the right answer here.
    Expect.HAS_MASTERY_EVENTS: ("node_mastery_events", {}, False),
}

# Probes that need more than `id` selected. PostgREST only honours a filter on
# an embedded resource when that resource is in the select, and only drops the
# parent row on a non-match when the embed is `!inner`.
_PROBE_SELECT: dict[Expect, str] = {
    Expect.HAS_DOCUMENTS: "id,course_offerings!inner(course_id)",
}


def _floor_filters(expect: Expect) -> dict:
    """Filters that must match the reader's own constants exactly."""
    if expect is Expect.COURSE_HAS_AGGREGATES:
        # Local import, as agents/tools/graph_read.py does: the module pulls
        # in the agents, and the reader filters on this same constant.
        from services.course_context_service import MIN_MISTAKE_CONTRIBUTORS
        return {"min_mistake_contributors": f"gte.{MIN_MISTAKE_CONTRIBUTORS}"}
    return {}


def _user_plausibly_has_data(
    user_id: str, expect: Expect, scope: dict | None = None,
) -> bool | None:
    """True/False, or None when the probe could not answer.

    `scope` narrows the probe to the SAME slice the tool just read. Without
    it the probe answers a broader question than the tool asked, and the
    mismatch manufactures discrepancies out of ordinary situations — a
    student with attempts on one concept starting their first quiz on
    another, or a student with a graph in one course working in a second.
    Those are the routine cases, so getting this wrong would make the
    signal fire constantly and train everyone to ignore it.
    """
    probe = _PROBES.get(expect)
    if probe is None:
        return None
    table_name, extra, owner_scoped = probe
    if not owner_scoped and not scope:
        # A probe with no user_id filter and no caller scope would ask "does
        # ANY row exist in this table", which is true on any live database
        # and would therefore flag every empty read as a discrepancy.
        # Refusing is the safe answer: "can't tell" is silence.
        logger.debug(
            "tool_signals: %s requires a scope; skipping probe", expect.value,
        )
        return None
    filters = {**extra, **_floor_filters(expect), **(scope or {})}
    if owner_scoped:
        filters["user_id"] = f"eq.{user_id}"
    try:
        rows = table(table_name).select(
            _PROBE_SELECT.get(expect, "id"), filters=filters, limit=1,
        )
    except Exception:
        # WARNING, not debug: a probe that can never answer makes this whole
        # seam silently inert — the exact failure mode F5 exists to end, one
        # layer up. At debug it would be invisible in production, so a typo'd
        # filter or a renamed table would look identical to "no discrepancies
        # found". The table name and expectation are what identify WHICH probe
        # is broken; the user id is deliberately absent (Engineering Style
        # Guide: never log user ids) and adds nothing — the probe's target,
        # not its subject, is the bug.
        logger.warning(
            "tool_signals: %s probe failed against %s; treating as can't-tell",
            expect.value, table_name,
            exc_info=True,
        )
        return None
    return bool(rows)


def report_empty_result(
    tool: str,
    *,
    user_id: str | None,
    count: int,
    expect: Expect,
    feature: str = "unknown",
    scope: dict | None = None,
    payload: dict | None = None,
    plausible: bool | None = None,
) -> bool:
    """Flag a tool result that is empty when it probably shouldn't be.

    Returns True when the discrepancy was reported, so a caller can branch
    on it (and so tests can assert on it) — but the return value is
    advisory. Nothing here changes what the tool hands the model: an empty
    personalization input is still a legitimate prompt, just now an
    observable one.

    `count` is the number of rows/items the tool is about to return.
    Anything non-zero short-circuits before the probe, so the common case
    costs nothing.

    `scope` MUST narrow the probe to the same slice the tool read (see
    `_user_plausibly_has_data`). `feature` names the calling agent — it
    defaults to "unknown" rather than to any particular feature, because a
    tool registered on more than one agent (`read_concepts_for_user` is on
    both the quiz and the tutor) would otherwise attribute every caller's
    empties to whichever feature the default happened to name.

    `plausible` lets a caller that ALREADY KNOWS the answer skip the probe
    read. Some callers do: the quiz route reads a `graph_nodes` row before it
    reaches this seam, so probing `HAS_GRAPH` for that same user and course
    can only return what the caller just saw — a guaranteed-True round trip
    on the request path, once per generation. `expect` is still required, and
    still ships in the event: it names WHY the caller expected data, which is
    the part a rollup reads. Pass this only for a fact you hold; a guess here
    manufactures discrepancies with no probe left to catch it.

    NOTE: this is SYNCHRONOUS and does a Supabase read (unless `plausible` is
    supplied). Async callers must use `report_empty_result_async`, or they
    block the event loop.
    """
    try:
        if count or not user_id:
            return False
        if not isinstance(expect, Expect):
            try:
                expect = Expect(expect)
            except ValueError:
                logger.debug("tool_signals: unknown expectation %r", expect)
                return False

        if plausible is None:
            plausible = _user_plausibly_has_data(user_id, expect, scope)
        if plausible is not True:
            return False

        # No user id in the message (Engineering Style Guide forbids logging
        # them); the event below carries it in the correlatable field.
        logger.warning(
            "%s returned no rows despite %s — a personalization input may be "
            "silently broken (F5)",
            tool, expect.value,
        )
        log_event(
            "quiz.tool_empty",
            # category="usage", NOT "error" — the same call
            # `quiz.rag_uncovered` already makes. This fires once per
            # generation for EVERY enrolled student in any class that has
            # `offering_concept_stats` rows (the misconceptions probe's
            # COURSE_HAS_AGGREGATES expectation is true for a whole class at
            # once), and `/api/admin/analytics/errors` scans
            # `category = error` newest-first — so filing it as an error
            # buries `quiz.context_write_failed` and `rag.retrieval_failed`
            # under routine traffic, degrading the surface workstream B just
            # repaired. This event is a discrepancy worth COUNTING, not a
            # failed request; the `by_event_type` rollup is where it belongs.
            category="usage",
            user_id=user_id,
            payload={
                "tool": tool,
                "feature": feature,
                "expect": expect.value,
                **(payload or {}),
            },
        )
        return True
    except Exception:
        # Observability must never break the thing being observed.
        logger.debug("tool_signals: report_empty_result slipped", exc_info=True)
        return False


async def report_empty_result_async(tool: str, **kwargs) -> bool:
    """Async-safe `report_empty_result` for agent tool bodies.

    The probe is a blocking Supabase read (httpx, 30s client timeout). Called
    inline from an async tool it would stall the event loop — and therefore
    every other in-flight request on that worker — for the duration, which is
    exactly why every other Supabase read in those tools already goes through
    `asyncio.to_thread`. The probe runs on the EMPTY path, which today is the
    common one (a first quiz on a concept; and every misconceptions read until
    #553 is fixed), so this is not a rare corner.
    """
    try:
        return await asyncio.to_thread(report_empty_result, tool, **kwargs)
    except Exception:  # pragma: no cover - defensive; the sync form can't raise
        logger.debug("tool_signals: async report slipped", exc_info=True)
        return False
