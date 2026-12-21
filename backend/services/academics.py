"""services/academics.py

Term / offering / enrollment resolution for the academics-split schema.

The public API speaks in **abstract** course ids (the catalog), while the
storage layer keys enrollments and class artifacts on a **course_offering**
(a course taught in a specific term). These helpers bridge the two:

- the knowledge graph stays on the abstract ``course_id`` (cumulative mastery),
- enrollments / gradebook / analytics resolve to an ``offering_id`` per term.

"Current term" is date-derived: the term whose ``[start_date, end_date]``
contains today. When today falls in a gap we fall back to the most recently
started term (or, before every term, the soonest one) so resolution never
dead-ends — see :func:`current_term`.
"""
from __future__ import annotations

import copy
import logging
import uuid
from datetime import date
from functools import lru_cache

import httpx
from fastapi import HTTPException

from db.connection import pg_quote_value, table
from db.scope import runs_as_service, service_scope

logger = logging.getLogger(__name__)

#: Cap on a per-course offering read: it exists so no course can build an
#: unbounded ``in.(…)`` filter downstream. A course has one CLASS row per term
#: (see ``_CLASS_OFFERING_ORDER``), which sits far below this. Registrar
#: sections do not: once the offerings sync has run, a large course carries a
#: row per lecture, lab and discussion section per term, and can pass the cap
#: on its own. ``course_offering_ids`` then counts the class rows only.
_OFFERING_SCAN_LIMIT = 200


#: Which offering of (course, term) is "the class" when the catalog holds
#: several. A term's offerings are the sectionless row ('' sorts first) the
#: app creates on demand plus, once the offerings sync has run for the term
#: (scripts/sync_offerings.py), one row per registrar section. Enrollments and
#: everything keyed on them (class stats, uploads, sessions) must converge on
#: ONE row per (course, term), or classmates split across lecture and lab
#: sections. This order puts the sectionless row first when there is one. A
#: term whose class lives on a section row instead (Fall 2026 on staging,
#: where an import renamed the sectionless row to a section) resolves to its
#: OLDEST row (``_class_offering_id``), and the sync never adds a sectionless
#: row beside it (``offerings_sync/plan.py``), so nobody moves.
_CLASS_OFFERING_ORDER = "section.asc,created_at.asc"

#: Warn when the last seeded term ends within this many days (or has ended):
#: `terms` is reference data only a migration writes, and running off its end
#: files every new enrollment under the term that just finished, silently.
TERM_COVER_WARN_DAYS = 120
#: The one day this process last checked, and its answer: the check is one
#: read (and at most one warning) per process per day, however often asked.
_term_cover_checked: dict[str, int | None] = {}


def check_term_cover(today: date | None = None) -> int | None:
    """Days of seeded term cover left after ``today`` (negative: already past
    the last term), or None when it cannot be told. Logs a WARNING, once per
    process per day, when that is under :data:`TERM_COVER_WARN_DAYS`. Never
    raises: this is an early warning, not a gate."""
    d = today or date.today()
    day = d.isoformat()
    if day in _term_cover_checked:
        return _term_cover_checked[day]
    try:
        last = table("terms").select("id,end_date", order="end_date.desc", limit=1)
        left = (date.fromisoformat(str(last[0]["end_date"])[:10]) - d).days if last else None
    except (httpx.HTTPError, RuntimeError, KeyError, TypeError, ValueError):
        logger.debug("term cover check failed", exc_info=True)
        return None  # not remembered: the next call asks again
    _term_cover_checked.clear()
    _term_cover_checked[day] = left
    if left is not None and left < TERM_COVER_WARN_DAYS:
        logger.warning(
            "terms: the last seeded term (%s) %s; add the next terms in a migration "
            "(see 20261203094239_terms_through_spring_2028.sql) or new enrollments "
            "will be filed under it",
            last[0].get("id"),
            f"ended {-left} day(s) ago" if left < 0 else f"ends in {left} day(s)",
        )
    return left


def _term_sort_key(offering_id: str) -> int:
    t = term_for_offering(offering_id) or {}
    try:
        return int(t.get("sort_key") or 0)
    except (TypeError, ValueError):
        return 0


def latest_term_offering(offering_ids: list[str]) -> str | None:
    """Of several offerings (a course a student holds in more than one term),
    the one in the LATEST term. PostgREST returns them in no particular order,
    so "the first" is not an answer."""
    if not offering_ids:
        return None
    return max(offering_ids, key=_term_sort_key)


def current_term(today: date | None = None) -> dict | None:
    """The current term row, or None if no terms are seeded.

    Date-derived: today ∈ [start_date, end_date] (highest sort_key on overlap).
    In a gap between terms it is the most recently STARTED term — the one that
    just ended — never the highest sort_key, which is often a FUTURE term
    seeded ahead of time: onboarding and every create=True write resolve here,
    and landed a mid-gap enrollment in a semester that hadn't begun (#766).
    Before every seeded term it is the soonest upcoming one.

    The frontend takes this answer from ``GET /api/semesters``
    (``current_term_id``) rather than recomputing it from the browser clock;
    ``frontend/src/lib/semesters.ts::currentTerm`` mirrors these rules only as
    its offline fallback.
    """
    d = (today or date.today()).isoformat()
    rows = table("terms").select(
        "*",
        filters={"start_date": f"lte.{d}", "end_date": f"gte.{d}"},
        order="sort_key.desc",
        limit=1,
    )
    if rows:
        return rows[0]
    started = table("terms").select(
        "*",
        filters={"start_date": f"lte.{d}"},
        order="start_date.desc,sort_key.desc",
        limit=1,
    )
    if started:
        return started[0]
    upcoming = table("terms").select("*", order="start_date.asc,sort_key.asc", limit=1)
    return upcoming[0] if upcoming else None


def _ended_before(term: dict, d: date) -> bool:
    end = term.get("end_date")
    if not end:
        return False
    try:
        return date.fromisoformat(str(end)[:10]) < d
    except ValueError:
        return False


def onboarding_term(today: date | None = None) -> dict | None:
    """The term a new student's onboarding courses enroll into, or None if no
    terms are seeded.

    :func:`current_term` while it has not ended (today inside it, or before
    every seeded term). In a gap between terms ``current_term`` is the term
    that just ENDED, which is right for reading a student's history and wrong
    for someone signing up now: the courses they pick are next term's. Then it
    is the next term that starts after today, and the current term again only
    when no later term is seeded.

    ``current_term`` itself is unchanged: every other caller still reads the
    gap as "the term that just ended" (#766)."""
    d = today or date.today()
    cur = current_term(d)
    if cur is None or not _ended_before(cur, d):
        return cur
    nxt = table("terms").select(
        "*",
        filters={"start_date": f"gt.{d.isoformat()}"},
        order="start_date.asc,sort_key.asc",
        limit=1,
    )
    return nxt[0] if nxt else cur


def list_terms() -> list[dict]:
    """All terms, most recent first — backs GET /api/semesters."""
    return table("terms").select(
        "id,term,year,label,start_date,end_date,sort_key",
        order="sort_key.desc",
    ) or []


def term_id_for_label(label: str | None) -> str | None:
    """Resolve a semester **label** (e.g. "Spring 2026") to a term id.

    Falls back to treating the value as a term id directly. ``None``/empty → None.
    The canonical mapping for ``semester`` query values across the API —
    ``routes/gradebook.py`` and the graph/recommendations scoping both use it.
    """
    if not label:
        return None
    rows = table("terms").select("id", filters={"label": f"eq.{label}"}, limit=1)
    if rows:
        return rows[0]["id"]
    rows = table("terms").select("id", filters={"id": f"eq.{label}"}, limit=1)
    return rows[0]["id"] if rows else None


def user_course_ids_for_term(user_id: str, term_id: str) -> set[str]:
    """The abstract ``course_id``s the user is enrolled in for a given term.

    ``enrollments (user_id) → offering_id → course_offerings (term_id) → course_id``.
    Multi-step reads (this module avoids PostgREST embedded filters); short-circuits
    on empty sets. Deliberately **not** cached — enrollments mutate.
    """
    if not user_id or not term_id:
        return set()
    enr = table("enrollments").select(
        "offering_id", filters={"user_id": f"eq.{user_id}"}
    ) or []
    off_ids = {e["offering_id"] for e in enr if e.get("offering_id")}
    if not off_ids:
        return set()
    offs = table("course_offerings").select(
        "course_id",
        filters={"id": f"in.({','.join(off_ids)})", "term_id": f"eq.{term_id}"},
    ) or []
    return {o["course_id"] for o in offs if o.get("course_id")}


def user_enrolled_course_ids(user_id: str) -> set[str]:
    """Every abstract ``course_id`` the user is enrolled in, across all terms.

    The term-less sibling of :func:`user_course_ids_for_term`: two bounded
    reads (enrollments, then their offerings' ``course_id``), never one read
    per enrollment. Deliberately **not** cached — enrollments mutate.
    """
    if not user_id:
        return set()
    enr = table("enrollments").select(
        "offering_id", filters={"user_id": f"eq.{user_id}"}
    ) or []
    off_ids = sorted({e["offering_id"] for e in enr if e.get("offering_id")})
    if not off_ids:
        return set()
    offs = table("course_offerings").select(
        "course_id", filters={"id": f"in.({','.join(off_ids)})"},
    ) or []
    return {o["course_id"] for o in offs if o.get("course_id")}


def _class_offering_id(course_id: str, term_id: str) -> str | None:
    """The one offering of (course, term) that enrollments attach to: the
    sectionless row, else the oldest row. One read when the term has a
    sectionless row (the usual shape); a second only for a term without one,
    where "first by section code" would be a different row from the one the
    term's enrollments were always filed under."""
    filters = {"course_id": f"eq.{course_id}", "term_id": f"eq.{term_id}"}
    rows = table("course_offerings").select(
        "id,section", filters=filters, order=_CLASS_OFFERING_ORDER, limit=1,
    )
    if not rows:
        return None
    if not rows[0].get("section"):
        return rows[0]["id"]
    oldest = table("course_offerings").select(
        "id", filters=filters, order="created_at.asc", limit=1,
    )
    return (oldest or rows)[0]["id"]


def resolve_offering(
    course_id: str,
    term_id: str | None = None,
    *,
    create: bool = False,
    fallback: bool = True,
) -> str | None:
    """Return the offering id for (course, term).

    ``term_id`` defaults to the current term. If no matching offering exists:
    - ``create=True`` inserts one and returns its id, so a fresh enrollment
      lands in the real current semester instead of a legacy term. The insert
      omits ``section``; the column is NOT NULL DEFAULT '' (migration
      0033_offering_section_not_null), so "no section" is stored as the empty
      string rather than NULL. Race-safe: losing a concurrent create to
      ``course_offerings_unique`` — UNIQUE (course_id, term_id, section) from
      0020, which covers the sectionless case precisely because '' is a real
      value where NULL was not — re-selects and returns the winner's row
      instead of surfacing the conflict;
    - ``create=False`` falls back to any existing offering of the course —
      unless ``fallback=False`` (#141): a caller that explicitly targeted a
      term (the study-tool semester scoping) gets None back rather than a
      silent resolution to some OTHER term's offering, and degrades to its
      own empty/404 behavior.
    Returns None only when the course has no offering and we can't/shouldn't make one.
    """
    if not course_id:
        return None
    if not term_id:
        t = current_term()
        term_id = t["id"] if t else None

    if term_id:
        found = _class_offering_id(course_id, term_id)
        if found:
            return found

    if create and term_id:
        new_id = str(uuid.uuid4())
        try:
            # #115: the catalog is SELECT-only for students; creating an
            # offering on demand is a server decision -> service role.
            with service_scope():
                table("course_offerings").insert(
                    {"id": new_id, "course_id": course_id, "term_id": term_id}
                )
            return new_id
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code != 409:
                raise
            # Lost a create race: course_offerings_unique (course_id, term_id,
            # section) rejected a second offering for (course, term) — both
            # inserts defaulted section to ''. The winner's row exists now —
            # return it.
            found = _class_offering_id(course_id, term_id)
            if found:
                return found
            raise

    if not fallback:
        return None

    # No offering in the target term and not creating — fall back to any offering
    # of this course so reads still resolve to something sensible.
    any_off = table("course_offerings").select(
        "id", filters={"course_id": f"eq.{course_id}"}, limit=1
    )
    return any_off[0]["id"] if any_off else None


@lru_cache(maxsize=4096)
def offering_course_id(offering_id: str) -> str | None:
    """The abstract course id an offering belongs to (offering → graph bridge).

    Cached per-process (#98): an offering's ``course_id`` is set at creation and
    never changes, so this is a deterministic immutable mapping — no invalidation
    hook needed. Returns an immutable ``str``/``None`` (safe to share)."""
    if not offering_id:
        return None
    rows = table("course_offerings").select(
        "course_id", filters={"id": f"eq.{offering_id}"}, limit=1
    )
    return rows[0]["course_id"] if rows else None


def course_offering_ids(course_id: str | None) -> list[str] | None:
    """Every offering of an abstract course, or ``None`` if we couldn't tell.

    This is the keyspace ``sessions.offering_id`` and ``flashcards.offering_id``
    are actually written in: every writer resolves through
    :func:`resolve_offering` (current term, created if absent) and not one of
    them consults ``enrollments``. A reader looking for a student's rows in a
    course therefore wants THIS, not :func:`user_offering_ids_for_course` —
    the two diverge permanently at the first term rollover, because the
    no-retake rule keeps an enrollment in the term the course was taken in
    while new rows land on the current term's offering. That divergence is the
    #553/#529 keyspace shape. Ownership is not weakened by the difference:
    those tables carry ``user_id`` and their readers filter on it.

    Never raises, and tri-state: ``None`` is "we could not tell", ``[]`` is
    "this course genuinely has no offering" — a fact, and a suspicious one. A
    read that overruns ``_OFFERING_SCAN_LIMIT`` is ``None`` too, never a short
    list: a caller cannot tell a truncated offering list from a complete one,
    and every answer keyed on it would quietly undercount.
    """
    if not course_id:
        return None
    try:
        rows, total = table("course_offerings").select_with_count(
            "id", filters={"course_id": f"eq.{course_id}"},
            limit=_OFFERING_SCAN_LIMIT,
        )
        if total > len(rows or []):
            # Past the cap the course carries registrar sections (the
            # offerings sync stamps `source` on those and on nothing else).
            # Nothing is ever filed under one: every writer resolves to the
            # term's class row. So the class rows alone are the complete
            # keyspace, and a small one.
            rows, total = table("course_offerings").select_with_count(
                "id", filters={"course_id": f"eq.{course_id}", "source": "is.null"},
                limit=_OFFERING_SCAN_LIMIT,
            )
    except Exception:
        # WARNING, not debug. This is a real failure on a request path, and at
        # debug it is invisible in production — a transient PostgREST outage
        # would look exactly like a course with no offerings, which is the bug
        # class F5 exists to end. Callers cannot learn of it any other way:
        # this never raises, by contract.
        logger.warning(
            "academics: offering resolution failed for course=%s; callers "
            "will report this scope unknown", course_id, exc_info=True,
        )
        return None
    ids = [r["id"] for r in (rows or []) if r.get("id")]
    if total > len(ids):
        logger.warning(
            "academics: course=%s has %s class offerings, over the %s scan cap; "
            "reporting the scope unknown rather than a partial one",
            course_id, total, _OFFERING_SCAN_LIMIT,
        )
        return None
    return ids


def user_offering_ids_for_course(user_id: str, course_id: str) -> list[str]:
    """The offerings of an abstract course that ``user_id`` is ENROLLED in.

    Two-step (offerings of the course, then the user's enrollments intersected)
    to avoid fragile PostgREST embedded-filter syntax.

    Enrollment-derived, which is right for enrollment-keyed data (the
    gradebook, ``assignments``) and wrong for anything stamped by
    :func:`resolve_offering` — see :func:`course_offering_ids` above.

    It deliberately does NOT share that function's read, close as the two look.
    This one lets a failed read RAISE: it has no tri-state to express "couldn't
    tell", and its callers already handle the exception, whereas degrading to
    ``[]`` here would assert the student is enrolled in nothing. Routing it
    through the never-raising counted form would either swallow that or force
    the counted form to raise; one duplicated ``select`` line is the cheaper of
    the two.
    """
    offs = table("course_offerings").select(
        "id", filters={"course_id": f"eq.{course_id}"}
    ) or []
    off_ids = {o["id"] for o in offs}
    if not off_ids:
        return []
    enr = table("enrollments").select(
        "offering_id", filters={"user_id": f"eq.{user_id}"}
    ) or []
    return [e["offering_id"] for e in enr if e.get("offering_id") in off_ids]


#: The answer a course-keyed write gives a caller who is not enrolled. The
#: same 404 for a course that does not exist, so it is no existence oracle.
COURSE_NOT_ENROLLED_DETAIL = "Course not found."


#: Cap on the gate's one enrollment read. The no-retake rule
#: (``graph_service.add_course``) keeps a student at one enrollment per course
#: in practice; the cap only bounds a pathological row set.
_COURSE_ENROLLMENT_SCAN_LIMIT = 10


def enrolled_offering_for_course(user_id: str, course_id: str) -> str | None:
    """The offering of the abstract ``course_id`` that a course-keyed write by
    ``user_id`` lands in, or ``None`` when the student holds no enrollment in
    any offering (any term) of it (#115).

    The gate and the write agree on ONE offering, and it is always one the
    student is enrolled in: the current term's offering when they hold it,
    else their latest-term one — the same pick
    ``topic_checklist_service`` makes when it reads those documents back.

    Any term, not just the current one, because the upload/notes pickers
    list every course the student holds (``graph_service.get_courses``
    collapses terms) and the no-retake rule refuses a re-add, so a past-term
    course must stay writable: requiring the CURRENT-term offering would lock
    every student out of their own courses at each rollover. Writing to the
    current-term offering of a student who never enrolled in it (the old
    ``resolve_offering(create=True)``) filed their rows into a class they are
    not in, where the enrollment-keyed readers (topic checklist, study guide)
    never look.

    ONE bounded read: the caller's enrollments with their offering (and its
    term's sort key) embedded via ``course_offerings!inner`` and filtered to
    this course by PostgREST. ``current_term()`` is consulted only when more
    than one enrollment matches. Not cached: enrollments mutate (add/drop
    course), and a stale "no" right after the upload modal's inline
    add-course would refuse a legitimate upload. A failed read raises (never
    a silent "not enrolled").
    """
    if not user_id or not course_id:
        return None
    rows = table("enrollments").select(
        "offering_id,course_offerings!inner(course_id,term_id,terms(sort_key))",
        filters={
            "user_id": f"eq.{user_id}",
            "course_offerings.course_id": f"eq.{course_id}",
        },
        order="enrolled_at.desc",
        limit=_COURSE_ENROLLMENT_SCAN_LIMIT,
    ) or []
    # Re-check the embed: a non-`!inner` regression would return every
    # enrollment with a null offering instead of filtering, and that must not
    # read as "enrolled in this course".
    mine = [
        r for r in rows
        if r.get("offering_id")
        and isinstance(r.get("course_offerings"), dict)
        and r["course_offerings"].get("course_id") == course_id
    ]
    if not mine:
        return None
    if len(mine) == 1:
        return mine[0]["offering_id"]
    cur = current_term()
    cur_id = cur.get("id") if cur else None
    for r in mine:
        if cur_id and r["course_offerings"].get("term_id") == cur_id:
            return r["offering_id"]

    def _sort_key(r: dict) -> int:
        term = r["course_offerings"].get("terms")
        return (term.get("sort_key") if isinstance(term, dict) else None) or 0

    return max(mine, key=_sort_key)["offering_id"]


def is_enrolled_in_course(user_id: str, course_id: str) -> bool:
    """Whether ``user_id`` holds an enrollment in ANY offering (any term) of
    the abstract ``course_id`` (#115). See :func:`enrolled_offering_for_course`."""
    return enrolled_offering_for_course(user_id, course_id) is not None


def require_course_enrollment(user_id: str, course_id: str) -> str:
    """Refuse a course-keyed write by a student not enrolled in the course
    (#115): 404 ``COURSE_NOT_ENROLLED_DETAIL``, the codebase's "not yours"
    answer. Without it a student could push documents into another class's
    shared RAG pool, file notes under it, or spend model quota scanning it.

    Returns the offering the write must use
    (:func:`enrolled_offering_for_course`), so the gate and the write cannot
    disagree on the term. A gated write uses it INSTEAD of
    ``resolve_offering(course_id, create=True)``, so it never mints a catalog
    offering either. Looks ``enrolled_offering_for_course`` up as a module
    global, so the hermetic suite's one ``monkeypatch.setattr(academics, ...)``
    covers every importer."""
    offering_id = enrolled_offering_for_course(user_id, course_id)
    if not offering_id:
        raise HTTPException(status_code=404, detail=COURSE_NOT_ENROLLED_DETAIL)
    return offering_id


@lru_cache(maxsize=4096)
def _term_for_offering_cached(offering_id: str) -> dict | None:
    if not offering_id:
        return None
    rows = table("course_offerings").select(
        "term_id", filters={"id": f"eq.{offering_id}"}, limit=1
    )
    if not rows:
        return None
    term_id = rows[0].get("term_id")
    if not term_id:
        return None
    terms = table("terms").select("*", filters={"id": f"eq.{term_id}"}, limit=1)
    return terms[0] if terms else None


def term_for_offering(offering_id: str) -> dict | None:
    """The term row for an offering (for semester labels).

    Cached per-process (#98): the offering→term mapping is immutable and terms
    are seeded reference data that don't change at runtime. Returns a deep copy
    so callers can't mutate the shared cached row."""
    cached = _term_for_offering_cached(offering_id)
    return copy.deepcopy(cached) if cached is not None else None


def clear_academics_caches() -> None:
    """Clear the per-process academics caches. Called from test setup (so mocked
    DB state doesn't leak across tests); rarely needed at runtime since the
    cached mappings are immutable."""
    offering_course_id.cache_clear()
    _term_for_offering_cached.cache_clear()
    _term_cover_checked.clear()


def user_enrollment_ids(user_id: str) -> list[dict]:
    """The user's enrollments as ``{id, offering_id}`` rows (read + scoping helper)."""
    if not user_id:
        return []
    return table("enrollments").select(
        "id,offering_id", filters={"user_id": f"eq.{user_id}"}
    ) or []


def scoped_user_enrollments(
    user_id: str, *, course_id: str | None = None, term_id: str | None = None,
) -> list[dict]:
    """The user's enrollments (``{id, offering_id}`` rows), narrowed to one
    abstract course and/or one term.

    ``None`` means "don't filter on that axis", so a caller holding a semester
    label that didn't resolve must short-circuit itself — passing ``None`` on
    would widen the answer to every term. Offering → course / term go through
    the cached immutable mappings, so this costs one ``enrollments`` read.
    """
    rows = user_enrollment_ids(user_id)
    if course_id is not None:
        rows = [e for e in rows if offering_course_id(e.get("offering_id")) == course_id]
    if term_id is not None:
        rows = [
            e for e in rows
            if (term_for_offering(e.get("offering_id")) or {}).get("id") == term_id
        ]
    return rows


@runs_as_service  # #115: reads OTHER students' enrollments (the school directory boundary)
def school_peer_user_ids(user_id: str) -> set[str]:
    """The set of user_ids who share a school with ``user_id`` (includes them).

    A user's school(s) are derived from the abstract courses behind their
    enrollments (``enrollments`` → ``course_offerings.course_id`` →
    ``courses.school_id``); peers are everyone enrolled in any offering of any
    course at those schools. Backs the #342 school-scoped directory.

    Multi-step reads (rather than PostgREST embedded filters) per this module's
    house style. Deliberately **not** cached: enrollments mutate and this is a
    visibility boundary, so a stale set would leak or hide users. Each step
    short-circuits on an empty set — both to skip work and to avoid the
    degenerate ``in.()`` filter that ``','.join(set())`` would produce.
    """
    if not user_id:
        return set()

    # 1. the viewer's own offerings
    my_offerings = {
        e["offering_id"] for e in user_enrollment_ids(user_id) if e.get("offering_id")
    }
    if not my_offerings:
        return set()

    # 2. offerings → abstract course ids
    my_course_ids = {
        r["course_id"]
        for r in (
            table("course_offerings").select(
                "course_id", filters={"id": f"in.({','.join(my_offerings)})"}
            )
            or []
        )
        if r.get("course_id")
    }
    if not my_course_ids:
        return set()

    # 3. courses → the viewer's school ids
    school_ids = {
        r["school_id"]
        for r in (
            table("courses").select(
                "school_id", filters={"id": f"in.({','.join(my_course_ids)})"}
            )
            or []
        )
        if r.get("school_id")
    }
    if not school_ids:
        return set()

    # 4. school ids → every course at those schools
    school_course_ids = {
        r["id"]
        for r in (
            table("courses").select(
                "id", filters={"school_id": f"in.({','.join(school_ids)})"}
            )
            or []
        )
    }
    if not school_course_ids:
        return set()

    # 5. those courses → every offering
    school_offering_ids = {
        r["id"]
        for r in (
            table("course_offerings").select(
                "id", filters={"course_id": f"in.({','.join(school_course_ids)})"}
            )
            or []
        )
    }
    if not school_offering_ids:
        return set()

    # 6. those offerings → every enrolled user
    return {
        r["user_id"]
        for r in (
            table("enrollments").select(
                "user_id", filters={"offering_id": f"in.({','.join(school_offering_ids)})"}
            )
            or []
        )
        if r.get("user_id")
    }


class CourseAtAnotherSchool(Exception):
    """An enrollment refused by :func:`require_courses_in_account_school`:
    ``course_id`` is at a school the account is not in. The route decides the
    status and the sentence; nothing was written."""

    def __init__(self, course_id: str):
        super().__init__(f"course {course_id} is at another school")
        self.course_id = course_id


def require_courses_in_account_school(
    user_id: str, course_ids: list[str], *, school_of: dict[str, str | None] | None = None,
) -> None:
    """Refuse an enrollment in a course at a school the account is not in
    (security finding M6). Reads only; raises :class:`CourseAtAnotherSchool`
    for the first course that does not fit.

    An account belongs to one school: the school of the courses it is enrolled
    in (``enrollments`` -> ``course_offerings.course_id`` ->
    ``courses.school_id``, the same derivation as :func:`school_peer_user_ids`
    and the chunk pool's ``app_auth.chunk_in_reader_school``). Enrollment is
    what the class aggregates, the school directory and the shared chunk pool
    key on, so without this "my school" was whatever a student enrolled into.

    The rule: among the account's enrollments in courses that HAVE a school,
    there is at most one school.

    * An account with no such enrollment may pick any school; its first
      course with a school fixes it, also for the rest of ``course_ids`` (one
      onboarding submit).
    * A course with no school recorded (``school_id`` NULL) is outside the
      rule: anyone may join it and it fixes nothing. That opens no school's
      data: ``chunk_in_reader_school`` matches NULL only to NULL, and
      :func:`school_peer_user_ids` ignores it, so such an enrollment reads
      the schoolless pool alone. Holding it to the rule would refuse real
      students on a catalog where only some courses have their school set
      (the admin seeder's fallback school produces exactly that mix).
    * An account that already spans schools (rows older than the rule) may
      still add courses at each school it holds, and at no other.
    * An id the catalog does not have is skipped: the caller's own "course
      not found" answers it.

    ``school_of`` is ``{course id: school id}`` for courses the caller has
    already read from the catalog; only the others are read here.

    The database holds the same rule for a student's token
    (``trg_enrollments_account_school``); this is what turns it into a 4xx
    before anything is written. Service-role writers (the admin seeder, the
    account copy) are exempt in both places.
    """
    wanted = [c for c in dict.fromkeys(course_ids or []) if c]
    if not user_id or not wanted:
        return
    held = user_enrolled_course_ids(user_id)
    school_of = dict(school_of or {})
    unread = sorted((held | set(wanted)) - set(school_of))
    if unread:
        rows = table("courses").select(
            "id,school_id",
            filters={"id": f"in.({','.join(pg_quote_value(c) for c in unread)})"},
        ) or []
        school_of.update({r["id"]: r.get("school_id") for r in rows if r.get("id")})
    schools = {school_of[c] for c in held if school_of.get(c) is not None}
    for course_id in wanted:
        school = school_of.get(course_id)
        if school is None:
            continue  # not in the catalog, or a course with no school
        if not schools:
            schools = {school}
        elif school not in schools:
            raise CourseAtAnotherSchool(course_id)


def enrollment_id_for(user_id: str, course_id: str, *, create: bool = False) -> str | None:
    """Resolve (user, abstract course) → the user's current-term enrollment id.

    Prefer the user's enrollment in the course's current-term offering, else
    the one in the latest term they hold the course in. With ``create=True``, ensure an offering
    (current term) and an enrollment row exist so a write never silently drops;
    another student's owned course is None (nothing is created); a course at
    a school the account is not in raises
    :class:`CourseAtAnotherSchool` first (nothing is created).
    """
    if not user_id or not course_id:
        return None

    offering_ids = user_offering_ids_for_course(user_id, course_id)
    if offering_ids:
        chosen = latest_term_offering(offering_ids) or offering_ids[0]
        cur = current_term()
        cur_id = cur["id"] if cur else None
        if cur_id:
            for oid in offering_ids:
                t = term_for_offering(oid)
                if t and t.get("id") == cur_id:
                    chosen = oid
                    break
        rows = table("enrollments").select(
            "id",
            filters={"user_id": f"eq.{user_id}", "offering_id": f"eq.{chosen}"},
            limit=1,
        )
        if rows:
            return rows[0]["id"]

    if not create:
        return None

    # Another student's typed course is theirs alone (services/custom_courses.py;
    # the database's trg_enrollments_owned_course refuses it too).
    from services.custom_courses import foreign_owned

    if foreign_owned(user_id, [course_id]):
        return None
    require_courses_in_account_school(user_id, [course_id])
    offering_id = resolve_offering(course_id, create=True)
    if not offering_id:
        return None
    existing = table("enrollments").select(
        "id",
        filters={"user_id": f"eq.{user_id}", "offering_id": f"eq.{offering_id}"},
        limit=1,
    )
    if existing:
        return existing[0]["id"]
    new_id = str(uuid.uuid4())
    table("enrollments").insert(
        {"id": new_id, "user_id": user_id, "offering_id": offering_id}
    )
    return new_id
