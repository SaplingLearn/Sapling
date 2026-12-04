"""Enrollment and rollover across terms (the Spring 2027 audit).

These run the real resolver (`services/academics.py`) and the real
`graph_service.add_course` over a small in-memory PostgREST, so "which term
does this land in" is answered by the code and the seeded dates, not by a
canned return value. The dates are the ones the migrations seed
(0019 + 0032 + 20261203094239_terms_through_spring_2028).

What is pinned:
  * the term calendar has no gap and no overlap, and Spring 2027 exists;
  * a course added in January 2027 is a Spring 2027 enrollment, and the Fall
    2026 one a student already holds is left exactly where it is;
  * a term that was never seeded is an error, not a silent Fall 2026;
  * once a term has registrar sections, everyone still lands on ONE offering;
  * a topic-started tutor session after rollover stays on the offering the
    student is enrolled in, and mints nothing;
  * "which enrollment" is the latest term's when the student holds several.
"""
from __future__ import annotations

import re
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

import services.academics as ac
from services import graph_service
from services.gradebook import enrollments as gradebook_enrollments

#: The real enrollment gate, not conftest's pre-#115 stand-in.
pytestmark = pytest.mark.real_course_enrollment

MIGRATIONS = Path(__file__).resolve().parent.parent / "db" / "migrations"

#: `terms` as a database built from the migrations holds it.
TERMS = [
    {"id": "fall-2025", "term": "Fall", "year": 2025, "label": "Fall 2025",
     "start_date": "2025-08-25", "end_date": "2026-01-04", "sort_key": 20253},
    {"id": "spring-2026", "term": "Spring", "year": 2026, "label": "Spring 2026",
     "start_date": "2026-01-05", "end_date": "2026-05-17", "sort_key": 20261},
    {"id": "fall-2026", "term": "Fall", "year": 2026, "label": "Fall 2026",
     "start_date": "2026-05-18", "end_date": "2027-01-03", "sort_key": 20263},
    {"id": "spring-2027", "term": "Spring", "year": 2027, "label": "Spring 2027",
     "start_date": "2027-01-04", "end_date": "2027-05-16", "sort_key": 20271},
    {"id": "fall-2027", "term": "Fall", "year": 2027, "label": "Fall 2027",
     "start_date": "2027-05-17", "end_date": "2028-01-02", "sort_key": 20273},
    {"id": "spring-2028", "term": "Spring", "year": 2028, "label": "Spring 2028",
     "start_date": "2028-01-03", "end_date": "2028-05-14", "sort_key": 20281},
]


# ── a small in-memory PostgREST ──────────────────────────────────────────────


def _matches(row: dict, filters: dict | None) -> bool:
    for key, cond in (filters or {}).items():
        op, _, value = cond.partition(".")
        have = row.get(key)
        if op == "eq" and str(have) != value:
            return False
        if op == "lte" and not str(have) <= value:
            return False
        if op == "gte" and not str(have) >= value:
            return False
        if op == "gt" and not str(have) > value:
            return False
        if op == "in" and str(have) not in value.strip("()").split(","):
            return False
    return True


def _ordered(rows: list[dict], order: str | None) -> list[dict]:
    out = list(rows)
    for part in reversed((order or "").split(",")):
        if not part:
            continue
        col, _, direction = part.partition(".")
        out.sort(key=lambda r: (r.get(col) is None, r.get(col)), reverse=direction == "desc")
    return out


class Db:
    """terms / courses / course_offerings / enrollments, with the filters,
    ordering and the one embed the resolver uses."""

    def __init__(self, *, terms=TERMS, courses=("cs101",), offerings=(), enrollments=()):
        self.rows = {
            "terms": [dict(t) for t in terms],
            "courses": [{"id": c} for c in courses],
            "course_offerings": [],
            "enrollments": [],
        }
        self._clock = 0
        for o in offerings:
            self.add_offering(**o)
        for user, offering in enrollments:
            self.rows["enrollments"].append(
                {"id": f"enr-{user}-{offering}", "user_id": user, "offering_id": offering}
            )

    def add_offering(self, id, course_id="cs101", term_id="fall-2026", section=""):
        self._clock += 1
        self.rows["course_offerings"].append({
            "id": id, "course_id": course_id, "term_id": term_id,
            "section": section, "created_at": f"2026-01-01T00:00:{self._clock:02d}Z",
        })

    def offering(self, offering_id):
        return next(o for o in self.rows["course_offerings"] if o["id"] == offering_id)

    def enrollments_of(self, user):
        return sorted(
            self.offering(e["offering_id"])["term_id"]
            for e in self.rows["enrollments"] if e["user_id"] == user
        )

    def table(self, name):
        db, t = self, MagicMock(name=f"table({name})")

        def select(columns="*", filters=None, order=None, limit=None, **_kw):
            filters = dict(filters or {})
            rows = db.rows[name]
            if name == "enrollments" and "course_offerings!inner" in columns:
                course = filters.pop("course_offerings.course_id")[3:]
                embedded = []
                for e in rows:
                    off = db.offering(e["offering_id"])
                    if off["course_id"] != course:
                        continue  # !inner drops the parent on a non-match
                    term = next(x for x in db.rows["terms"] if x["id"] == off["term_id"])
                    embedded.append({**e, "course_offerings": {
                        "course_id": off["course_id"], "term_id": off["term_id"],
                        "terms": {"sort_key": term["sort_key"]},
                    }})
                rows, order = embedded, None
            out = _ordered([r for r in rows if _matches(r, filters)], order)
            return [dict(r) for r in (out[:limit] if limit else out)]

        def insert(row, **_kw):
            row = dict(row)
            if name == "course_offerings":
                db.add_offering(row["id"], row["course_id"], row["term_id"], row.get("section", ""))
            else:
                db.rows[name].append(row)
            return [row]

        t.select.side_effect = select
        t.insert.side_effect = insert
        return t


@pytest.fixture
def on():
    """`on(db, "2027-01-20")`: run the resolver and add_course over `db` with
    today pinned to that date."""
    patches = []

    def _start(db: Db, today: str):
        for p in patches:
            p.stop()
        patches.clear()
        ac.clear_academics_caches()
        ac._term_cover_checked.clear()
        fake_date = MagicMock(wraps=date)
        fake_date.today.return_value = date.fromisoformat(today)
        fake_date.fromisoformat.side_effect = date.fromisoformat
        patches.extend([
            patch.object(ac, "table", side_effect=db.table),
            patch.object(graph_service, "table", side_effect=db.table),
            patch.object(ac, "date", fake_date),
            patch("services.course_context_service.refresh_course_context"),
        ])
        for p in patches:
            p.start()
        return db

    yield _start
    for p in patches:
        p.stop()
    ac.clear_academics_caches()
    ac._term_cover_checked.clear()


# ── the calendar ─────────────────────────────────────────────────────────────


def _seeded_terms() -> list[tuple[str, date, date, int]]:
    """Every term row the migrations insert, as (id, start, end, sort_key),
    after 0032's edits (Summer 2026 deleted, Fall 2026 moved to start
    2026-05-18)."""
    row = re.compile(
        r"\('([a-z]+-\d{4})',\s*'(\w+)',\s*(\d{4}),\s*'[^']+',\s*"
        r"'(\d{4}-\d\d-\d\d)',\s*'(\d{4}-\d\d-\d\d)',\s*(\d+)\)"
    )
    found = {}
    for name in ("0019_conventions_terms_schools.sql",
                 "20261203094239_terms_through_spring_2028.sql"):
        for tid, _term, _year, start, end, key in row.findall((MIGRATIONS / name).read_text()):
            found[tid] = (tid, date.fromisoformat(start), date.fromisoformat(end), int(key))
    found.pop("summer-2026", None)
    if "fall-2026" in found:
        tid, _start, end, key = found["fall-2026"]
        found["fall-2026"] = (tid, date(2026, 5, 18), end, key)
    return sorted(found.values(), key=lambda t: t[1])


def test_the_fixture_calendar_is_the_one_the_migrations_seed():
    assert [(t["id"], t["start_date"], t["end_date"], t["sort_key"]) for t in TERMS] == [
        (tid, start.isoformat(), end.isoformat(), key) for tid, start, end, key in _seeded_terms()
    ]


def test_seeded_terms_are_contiguous_and_ordered():
    """One term contains any date: a gap is a stretch in which "current" means
    the term that just ended, an overlap one in which it is ambiguous."""
    terms = _seeded_terms()
    assert [t[0] for t in terms][-3:] == ["spring-2027", "fall-2027", "spring-2028"]
    for (_, _, prev_end, prev_key), (tid, start, end, key) in zip(terms, terms[1:], strict=False):
        assert start == prev_end + timedelta(days=1), tid
        assert start < end, tid
        assert key > prev_key, tid


@pytest.mark.parametrize("tid,first_class,last_final", [
    # BU registrar: first day of classes, last day of finals.
    ("spring-2027", date(2027, 1, 19), date(2027, 5, 7)),
    ("fall-2027", date(2027, 9, 2), date(2027, 12, 17)),
    ("spring-2028", date(2028, 1, 20), date(2028, 5, 12)),
])
def test_each_new_term_contains_its_teaching_dates(tid, first_class, last_final):
    start, end = next((s, e) for t, s, e, _ in _seeded_terms() if t == tid)
    assert start <= first_class and last_final <= end


def test_term_ids_follow_the_readable_scheme_the_account_copy_matches_on():
    for tid, start, _end, key in _seeded_terms():
        season, year = tid.split("-")
        assert key == int(year) * 10 + {"spring": 1, "fall": 3}[season]
        assert start.year in (int(year), int(year) - 1)


@pytest.mark.parametrize("today,expected", [
    ("2026-12-03", "fall-2026"),
    ("2027-01-03", "fall-2026"),     # the last day of Fall
    ("2027-01-04", "spring-2027"),   # the day the old seed ran out
    ("2027-01-19", "spring-2027"),   # first day of classes
    ("2027-05-16", "spring-2027"),
    ("2027-05-17", "fall-2027"),
    ("2028-01-03", "spring-2028"),
])
def test_the_current_term_rolls_over(on, today, expected):
    on(Db(), today)
    assert ac.current_term()["id"] == expected
    assert ac.onboarding_term()["id"] == expected


def test_without_the_new_terms_january_is_still_fall(on):
    """What the seed did before: nothing after Fall 2026, so the resolver
    answers Fall 2026 for the whole of Spring."""
    on(Db(terms=TERMS[:3]), "2027-02-10")
    assert ac.current_term()["id"] == "fall-2026"
    assert ac.onboarding_term()["id"] == "fall-2026"


# ── running off the end of the calendar ──────────────────────────────────────


def test_term_cover_is_quiet_while_there_is_a_year_ahead(on, caplog):
    on(Db(), "2026-12-03")
    with caplog.at_level("WARNING", logger=ac.logger.name):
        assert ac.check_term_cover() == (date(2028, 5, 14) - date(2026, 12, 3)).days
    assert not caplog.records


def test_term_cover_warns_before_the_last_term_ends(on, caplog):
    on(Db(), "2028-03-01")
    with caplog.at_level("WARNING", logger=ac.logger.name):
        left = ac.check_term_cover()
        ac.check_term_cover()  # the same day: said once, read once
    assert 0 < left < ac.TERM_COVER_WARN_DAYS
    assert len(caplog.records) == 1
    assert "spring-2028" in caplog.text and "migration" in caplog.text


def test_term_cover_warns_once_past_the_last_term(on, caplog):
    on(Db(terms=TERMS[:3]), "2027-02-10")
    with caplog.at_level("WARNING", logger=ac.logger.name):
        assert ac.check_term_cover() < 0
    assert "fall-2026" in caplog.text and "ended" in caplog.text


def test_term_cover_never_raises_and_a_failed_read_is_asked_again(on):
    with patch.object(ac, "table", side_effect=RuntimeError("db down")):
        assert ac.check_term_cover() is None
    on(Db(), "2026-12-03")
    assert ac.check_term_cover() > 0
    ac._term_cover_checked.clear()
    on(Db(terms=[]), "2026-12-03")
    assert ac.check_term_cover() is None


# ── enrollment ───────────────────────────────────────────────────────────────


def test_a_course_added_in_january_is_a_spring_enrollment(on):
    db = on(Db(), "2027-01-20")
    assert graph_service.add_course("u1", "cs101")["already_existed"] is False
    assert db.enrollments_of("u1") == ["spring-2027"]


def test_a_course_added_in_december_is_still_a_fall_enrollment(on):
    db = on(Db(), "2026-12-03")
    graph_service.add_course("u1", "cs101")
    assert db.enrollments_of("u1") == ["fall-2026"]


def test_a_student_can_enroll_ahead_into_the_coming_term(on):
    """December: the Spring tab is offered before Spring starts."""
    db = on(Db(), "2026-12-03")
    assert graph_service.add_course("u1", "cs101", term="Spring 2027")["already_existed"] is False
    assert db.enrollments_of("u1") == ["spring-2027"]


def test_a_semester_that_was_never_seeded_is_refused(on):
    """It used to fall through to the current term: a success, and an
    enrollment filed under a different semester from the one asked for."""
    db = on(Db(terms=TERMS[:3]), "2026-12-03")
    result = graph_service.add_course("u1", "cs101", term="Spring 2027")
    assert result == {"course_id": "cs101", "error": "Unknown semester"}
    assert db.enrollments_of("u1") == []
    assert db.rows["course_offerings"] == []


def test_rollover_leaves_the_fall_enrollment_where_it_is(on):
    """Fall's enrollment (and the gradebook keyed on it) is the record of that
    sitting. A new Spring course is a new enrollment beside it."""
    db = on(Db(courses=("cs101", "cs112"),
               offerings=[{"id": "off-fall", "course_id": "cs101", "term_id": "fall-2026"}],
               enrollments=[("u1", "off-fall")]), "2027-01-20")
    graph_service.add_course("u1", "cs112")
    assert db.enrollments_of("u1") == ["fall-2026", "spring-2027"]
    assert ac.enrolled_offering_for_course("u1", "cs101") == "off-fall"
    assert ac.user_course_ids_for_term("u1", "spring-2027") == {"cs112"}
    assert ac.user_course_ids_for_term("u1", "fall-2026") == {"cs101"}


def test_two_students_adding_the_same_course_share_one_spring_offering(on):
    db = on(Db(), "2027-01-20")
    graph_service.add_course("u1", "cs101")
    graph_service.add_course("u2", "cs101")
    spring = [o for o in db.rows["course_offerings"] if o["term_id"] == "spring-2027"]
    assert len(spring) == 1 and spring[0]["section"] == ""
    assert {e["offering_id"] for e in db.rows["enrollments"]} == {spring[0]["id"]}


def test_already_taken_names_the_latest_term_held(on):
    """The no-retake answer carries a label; with the course held in two terms
    it is the later one, whatever order the rows come back in."""
    db = on(Db(offerings=[{"id": "off-s27", "term_id": "spring-2027"},
                          {"id": "off-f26", "term_id": "fall-2026"}],
               enrollments=[("u1", "off-f26"), ("u1", "off-s27")]), "2027-06-01")
    for rows in (db.rows["enrollments"], list(reversed(db.rows["enrollments"]))):
        db.rows["enrollments"] = rows
        result = graph_service.add_course("u1", "cs101")
        assert result == {"course_id": "cs101", "already_existed": True, "term": "Spring 2027"}


# ── one class per (course, term), sections or not ────────────────────────────


def test_the_sectionless_offering_is_the_class_once_a_term_has_sections(on):
    """The offerings sync adds one row per registrar section. Enrollments keep
    converging on the sectionless row, even when a section row is older."""
    db = on(Db(offerings=[
        {"id": "off-a1", "term_id": "spring-2027", "section": "A1"},
        {"id": "off-b2", "term_id": "spring-2027", "section": "B2"},
        {"id": "off-class", "term_id": "spring-2027", "section": ""},
    ]), "2027-01-20")
    assert ac.resolve_offering("cs101") == "off-class"
    graph_service.add_course("u1", "cs101")
    assert [e["offering_id"] for e in db.rows["enrollments"]] == ["off-class"]


def test_a_term_with_only_section_rows_keeps_resolving_to_its_oldest(on):
    """Fall 2026 on staging: the #512 import renamed the sectionless row to a
    section. It resolves as it always has (oldest row), so nobody moves."""
    on(Db(offerings=[
        {"id": "off-a1", "term_id": "fall-2026", "section": "A1"},
        {"id": "off-a2", "term_id": "fall-2026", "section": "A2"},
    ]), "2026-12-03")
    assert ac.resolve_offering("cs101") == "off-a1"


def test_the_oldest_row_is_the_class_even_when_a_later_section_sorts_first(on):
    """The class row is the one the term's enrollments were always filed
    under, not whichever section code comes first: registrar sections the sync
    adds later (A1, A2) must not take the class from the older row (B1)."""
    db = on(Db(offerings=[
        {"id": "off-class-b1", "term_id": "fall-2026", "section": "B1"},
        {"id": "off-a1", "term_id": "fall-2026", "section": "A1"},
        {"id": "off-a2", "term_id": "fall-2026", "section": "A2"},
    ]), "2026-12-03")
    assert ac.resolve_offering("cs101") == "off-class-b1"
    graph_service.add_course("u1", "cs101")
    assert [e["offering_id"] for e in db.rows["enrollments"]] == ["off-class-b1"]


# ── after rollover: reads and writes on a past-term course ───────────────────


def test_a_topic_started_tutor_session_stays_on_the_enrolled_offering(on):
    """It used to resolve the CURRENT term with create=True: in Spring, a Fall
    course got a brand-new Spring offering nobody is enrolled in, and the
    session was filed there, away from the student's documents."""
    from models import StartSessionBody
    from services.tutor import course as tutor_course

    db = on(Db(offerings=[{"id": "off-fall", "term_id": "fall-2026"}],
               enrollments=[("u1", "off-fall")]), "2027-01-20")
    body = StartSessionBody(user_id="u1", topic="Recursion")
    assert tutor_course._session_offering(body, "cs101") == "off-fall"
    assert [o["id"] for o in db.rows["course_offerings"]] == ["off-fall"]


def test_a_topic_session_on_a_course_the_student_does_not_hold_is_unchanged(on):
    from models import StartSessionBody
    from services.tutor import course as tutor_course

    db = on(Db(), "2027-01-20")
    body = StartSessionBody(user_id="u1", topic="Recursion")
    offering = tutor_course._session_offering(body, "cs101")
    assert db.offering(offering)["term_id"] == "spring-2027"
    assert tutor_course._session_offering(body, "") == ""


def test_latest_term_offering_ignores_row_order(on):
    on(Db(offerings=[{"id": "off-f25", "term_id": "fall-2025"},
                     {"id": "off-f26", "term_id": "fall-2026"},
                     {"id": "off-s26", "term_id": "spring-2026"}]), "2027-06-01")
    for ids in (["off-f25", "off-f26", "off-s26"], ["off-s26", "off-f25", "off-f26"]):
        assert ac.latest_term_offering(ids) == "off-f26"
    assert ac.latest_term_offering([]) is None
    assert ac.latest_term_offering(["off-unknown"]) == "off-unknown"


def test_enrollment_id_for_prefers_the_current_term_then_the_latest(on):
    held = dict(offerings=[{"id": "off-f25", "term_id": "fall-2025"},
                           {"id": "off-f26", "term_id": "fall-2026"}],
                enrollments=[("u1", "off-f26"), ("u1", "off-f25")])
    on(Db(**held), "2026-12-03")
    assert ac.enrollment_id_for("u1", "cs101") == "enr-u1-off-f26"
    # Summer 2027: neither is current. The latest sitting, in either row order.
    db = on(Db(**held), "2027-06-01")
    assert ac.enrollment_id_for("u1", "cs101") == "enr-u1-off-f26"
    db.rows["enrollments"].reverse()
    assert ac.enrollment_id_for("u1", "cs101") == "enr-u1-off-f26"


def test_the_gradebook_opens_the_latest_sitting_when_none_is_current(on):
    """Held in two terms and neither current (any time after the second one
    ends): this was a None, which the gradebook route answers as a 404."""
    db = on(Db(offerings=[{"id": "off-f25", "term_id": "fall-2025"},
                          {"id": "off-f26", "term_id": "fall-2026"}],
               enrollments=[("u1", "off-f25"), ("u1", "off-f26")]), "2027-06-01")
    with patch.object(gradebook_enrollments, "table", side_effect=db.table):
        assert gradebook_enrollments.resolve_enrollment("u1", "cs101", None)["offering_id"] == "off-f26"
        # A named term is still exact: no fallback to another sitting.
        assert gradebook_enrollments.resolve_enrollment("u1", "cs101", "Fall 2025")["offering_id"] == "off-f25"
        assert gradebook_enrollments.resolve_enrollment("u1", "cs101", "Spring 2027") is None
        assert gradebook_enrollments.resolve_enrollment("u2", "cs101", None) is None


# ── GET /api/semesters ───────────────────────────────────────────────────────


def test_the_semesters_route_lists_the_new_terms_and_the_enroll_term(on):
    from fastapi.testclient import TestClient
    from main import app

    on(Db(), "2027-01-20")
    body = TestClient(app).get("/api/semesters").json()
    assert [s["id"] for s in body["semesters"]][:3] == ["spring-2028", "fall-2027", "spring-2027"]
    assert body["current_term_id"] == "spring-2027"
    assert body["enroll_term_id"] == "spring-2027"


# ── the two data migrations, as text ─────────────────────────────────────────


def _sql(name: str) -> str:
    """The migration's statements, comments stripped."""
    text = (MIGRATIONS / name).read_text()
    return "\n".join(line.split("--")[0] for line in text.splitlines())


def test_the_terms_migration_only_inserts_and_is_rerunnable():
    sql = _sql("20261203094239_terms_through_spring_2028.sql")
    assert re.search(r"ON CONFLICT DO NOTHING", sql)
    assert not re.search(r"\b(UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b", sql, re.I)


def test_the_school_backfill_stamps_only_an_all_null_catalog():
    """Staging, local seeds and CI fixtures already have schools; a NULL there
    is deliberate and must not become BU's."""
    sql = _sql("20261203094240_schools_bu_backfill.sql")
    assert "'school-bu', 'Boston University', 'boston-university'" in sql
    assert "ON CONFLICT DO NOTHING" in sql
    guard = sql.index("IF EXISTS (SELECT 1 FROM courses WHERE school_id IS NOT NULL)")
    update = sql.index("UPDATE courses SET school_id")
    assert guard < update
    assert "WHERE school_id IS NULL" in sql[update:]
    assert not re.search(r"\b(DELETE|DROP|TRUNCATE|NOT NULL;)\b", sql, re.I)


def test_the_offerings_migration_is_additive():
    sql = _sql("20261203094241_course_offerings_sync_columns.sql")
    assert not re.search(r"\b(DROP|DELETE|UPDATE|TRUNCATE|RENAME|SET NOT NULL)\b", sql, re.I)
    for column in ("meeting_times", "location",
                   "component", "source", "source_ref", "synced_at"):
        assert re.search(rf"ADD COLUMN IF NOT EXISTS {column}\b", sql), column
    # syllabus_url is dead schema (dropped by 20261203211239): not restored here.
    assert not re.search(r"ADD COLUMN IF NOT EXISTS syllabus_url\b", sql)
    assert sql.count("IF NOT EXISTS") == 6 + 3  # every column and every index


def test_the_roster_index_is_defined_the_same_in_both_migrations_that_create_it():
    """`idx_enrollments_offering` is created IF NOT EXISTS by this branch's
    offerings migration and by the schema-hardening indexes migration. If the
    two definitions differed, the index a database ends up with would depend on
    which file ran first (staging applies them in merge order, a fresh database
    in filename order)."""
    wanted = r"idx_enrollments_offering\s+ON (public\.)?enrollments \(offering_id, user_id\)"
    for name in ("20261203094241_course_offerings_sync_columns.sql",
                 "20261203101032_schema_hardening_indexes.sql"):
        assert re.search(wanted, _sql(name)), name
