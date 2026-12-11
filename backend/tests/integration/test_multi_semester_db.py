"""The multi-semester migrations and resolver against a real database.

The hermetic half (tests/test_multi_semester.py) runs the resolver over an
in-memory PostgREST. This half pins what a fake cannot vouch for:

  * `terms`, as the migrations leave it, has no gap and no overlap, and holds
    Spring 2027 under the id the account copy matches on;
  * 20261203094239_terms_through_spring_2028 only ever inserts, and is
    re-runnable against a database that already holds some of its rows;
  * 20261203094240_schools_bu_backfill stamps an all-NULL catalog (the
    production shape) and nothing else, run for real inside a transaction that
    is always rolled back;
  * the offerings sync columns exist, and one feed section is one row;
  * `resolve_offering`'s "sectionless first" order is one a real PostgREST
    accepts and sorts the way the resolver relies on;
  * POST /api/graph/{user}/courses lands in the named term, refuses a term
    that does not exist, and GET /api/semesters names the enroll term.
"""
import os
import uuid
from datetime import date, timedelta
from pathlib import Path

import psycopg
import pytest
from psycopg.rows import dict_row

pytestmark = pytest.mark.integration

MIGRATIONS = Path(__file__).resolve().parents[2] / "db" / "migrations"
BACKFILL = MIGRATIONS / "20261203094240_schools_bu_backfill.sql"
TERMS_SEED = MIGRATIONS / "20261203094239_terms_through_spring_2028.sql"

USER_SECOND = "rich-user-second"
COURSE_CS = "rich-course-cs101"
COURSE_CHEM = "rich-course-chem121"   # USER_SECOND does not hold it


@pytest.fixture
def tx(db_conn):
    """A second connection whose work is always rolled back. `db_conn` is only
    asked for so its local-only guard has run before this one opens."""
    conn = psycopg.connect(os.environ["SUPABASE_DB_URL"], row_factory=dict_row)
    try:
        yield conn
    finally:
        conn.rollback()
        conn.close()


# ── terms ────────────────────────────────────────────────────────────────────


def test_terms_run_through_spring_2028_without_a_gap(db_conn):
    terms = db_conn.execute(
        "SELECT id, label, start_date, end_date, sort_key FROM terms ORDER BY start_date"
    ).fetchall()
    assert [t["id"] for t in terms] == [
        "fall-2025", "spring-2026", "fall-2026", "spring-2027", "fall-2027", "spring-2028",
    ]
    for prev, term in zip(terms, terms[1:], strict=False):
        assert term["start_date"] == prev["end_date"] + timedelta(days=1), term["id"]
        assert term["sort_key"] > prev["sort_key"], term["id"]
    spring = next(t for t in terms if t["id"] == "spring-2027")
    assert (spring["label"], str(spring["start_date"]), spring["sort_key"]) == (
        "Spring 2027", "2027-01-04", 20271,
    )


def test_rerunning_the_terms_migration_inserts_what_is_missing_and_edits_nothing(tx):
    """The seed is additive and re-runnable (#927 item 4, was a regex over the
    file in tests/test_multi_semester.py).

    Staging applies migrations in merge order and a fresh database in filename
    order, so this file runs against databases that already hold some of its
    terms — and against one a human has edited. It must put back what is
    missing and touch nothing else: an UPDATE here would silently move a term
    boundary under live enrollments.
    """
    def terms():
        return {
            r["id"]: (r["label"], r["start_date"], r["end_date"], r["sort_key"])
            for r in tx.execute(
                "SELECT id, label, start_date, end_date, sort_key FROM terms"
            ).fetchall()
        }

    tx.execute("UPDATE terms SET label = 'Edited by hand' WHERE id = 'spring-2027'")
    tx.execute(
        "DELETE FROM enrollments WHERE offering_id IN "
        "(SELECT id FROM course_offerings WHERE term_id = 'spring-2028')"
    )
    tx.execute("DELETE FROM course_offerings WHERE term_id = 'spring-2028'")
    tx.execute("DELETE FROM terms WHERE id = 'spring-2028'")
    before = terms()
    assert "spring-2028" not in before

    tx.execute(TERMS_SEED.read_text())
    after = terms()

    # The missing row comes back, with the dates the file declares.
    assert after["spring-2028"] == (
        "Spring 2028", date(2028, 1, 3), date(2028, 5, 14), 20281,
    )
    # And nothing else moved: the hand-edited label survives, so the file
    # carries no UPDATE and no DELETE.
    assert {k: v for k, v in after.items() if k != "spring-2028"} == before
    assert after["spring-2027"][0] == "Edited by hand"

    tx.execute(TERMS_SEED.read_text())
    assert terms() == after                                     # and again changes nothing


def test_exactly_one_term_contains_any_day(db_conn):
    row = db_conn.execute(
        """
        SELECT count(*) AS days,
               count(*) FILTER (WHERE n = 1) AS covered_once
          FROM (
                SELECT d, (SELECT count(*) FROM terms t
                            WHERE d BETWEEN t.start_date AND t.end_date) AS n
                  FROM generate_series('2025-08-25'::date, '2028-05-14'::date, '1 day') AS g(d)
               ) per_day
        """
    ).fetchone()
    assert row["days"] == row["covered_once"]


# ── the school backfill ──────────────────────────────────────────────────────


def _catalog(tx, rows):
    """Replace the catalog with `rows` of (id, course_code, school_id). Inside
    the rolled-back transaction, so the seeded catalog is back afterwards."""
    tx.execute("TRUNCATE courses CASCADE")
    tx.execute("DELETE FROM schools WHERE id <> 'rich-school-demo'")
    for cid, code, school in rows:
        tx.execute(
            "INSERT INTO courses (id, school_id, course_code, course_name) VALUES (%s, %s, %s, %s)",
            (cid, school, code, code),
        )


def _schools_of(tx):
    return {
        r["id"]: r["school_id"]
        for r in tx.execute("SELECT id, school_id FROM courses").fetchall()
    }


def test_the_backfill_stamps_an_all_null_catalog(tx):
    """Production: no school at all, every course NULL."""
    _catalog(tx, [("it-c1", "CAS CS 111", None), ("it-c2", "CAS MA 123", None)])
    tx.execute(BACKFILL.read_text())
    assert tx.execute("SELECT slug FROM schools WHERE id = 'school-bu'").fetchone()["slug"] == (
        "boston-university"
    )
    assert _schools_of(tx) == {"it-c1": "school-bu", "it-c2": "school-bu"}
    # Re-running changes nothing.
    tx.execute(BACKFILL.read_text())
    assert _schools_of(tx) == {"it-c1": "school-bu", "it-c2": "school-bu"}


def test_the_backfill_leaves_a_catalog_that_already_has_schools(tx):
    """Staging, local seeds, CI: a NULL beside a schooled course is somebody's
    fixture, not BU's catalog."""
    _catalog(tx, [("it-c1", "DEMO 101", "rich-school-demo"), ("it-c2", "LOOSE 1", None)])
    tx.execute(BACKFILL.read_text())
    assert _schools_of(tx) == {"it-c1": "rich-school-demo", "it-c2": None}


def test_the_backfill_uses_the_school_already_holding_the_slug(tx):
    _catalog(tx, [("it-c1", "CAS CS 111", None)])
    tx.execute("INSERT INTO schools (id, name, slug) VALUES ('it-bu', 'BU', 'boston-university')")
    tx.execute(BACKFILL.read_text())
    assert _schools_of(tx) == {"it-c1": "it-bu"}
    assert tx.execute("SELECT count(*) AS n FROM schools WHERE id = 'school-bu'").fetchone()["n"] == 0


def test_the_backfill_stamps_nothing_when_a_code_is_duplicated(tx):
    """UNIQUE (school_id, course_code) would reject the second row and fail
    the whole migration run."""
    _catalog(tx, [("it-c1", "CAS CS 111", None), ("it-c2", "CAS CS 111", None)])
    tx.execute(BACKFILL.read_text())
    assert _schools_of(tx) == {"it-c1": None, "it-c2": None}


# ── course_offerings sync columns ────────────────────────────────────────────


def test_the_sync_columns_exist_and_start_empty(db_conn):
    columns = {
        r["column_name"]: r["is_nullable"]
        for r in db_conn.execute(
            "SELECT column_name, is_nullable FROM information_schema.columns "
            "WHERE table_schema = 'public' AND table_name = 'course_offerings'"
        ).fetchall()
    }
    for name in ("meeting_times", "location",
                 "component", "source", "source_ref", "synced_at"):
        assert columns.get(name) == "YES", name
    assert db_conn.execute(
        "SELECT count(*) AS n FROM course_offerings WHERE source IS NOT NULL OR source_ref IS NOT NULL"
    ).fetchone()["n"] == 0


def test_one_feed_section_is_one_row(tx):
    def offering(section, source, ref):
        tx.execute(
            "INSERT INTO course_offerings (id, course_id, term_id, section, source, source_ref) "
            "VALUES (%s, %s, 'spring-2027', %s, %s, %s)",
            (f"it-off-{uuid.uuid4().hex[:8]}", COURSE_CS, section, source, ref),
        )

    offering("", None, None)               # the class itself: no feed key
    offering("A1", "bu-class-search", "2271:1001")
    offering("B1", None, None)             # a second keyless row is fine
    offering("C1", "another-feed", "2271:1001")  # another feed may reuse a key
    with pytest.raises(psycopg.errors.UniqueViolation):
        offering("A2", "bu-class-search", "2271:1001")


# ── the resolver against real PostgREST ──────────────────────────────────────


@pytest.fixture
def spring_sections(db_conn):
    """CHEM121 in Spring 2027 as the offerings sync leaves it: two registrar
    sections written first, then the sectionless class row."""
    ids = {s: f"it-off-s27-{s or 'class'}".lower() for s in ("A1", "B2", "")}
    # Start from no Spring 2027 offering of the course. Something that ran
    # against this database before the lane may have added one (the E2E
    # semester-rollover journey enrolls into exactly this class row), and
    # UNIQUE (course_id, term_id, section) would refuse the rows below.
    stale = [
        r["id"] for r in db_conn.execute(
            "SELECT id FROM course_offerings WHERE course_id = %s AND term_id = 'spring-2027'",
            (COURSE_CHEM,),
        ).fetchall()
    ]
    if stale:
        db_conn.execute("DELETE FROM enrollments WHERE offering_id = ANY(%s)", (stale,))
        db_conn.execute("DELETE FROM course_offerings WHERE id = ANY(%s)", (stale,))
    for i, (section, oid) in enumerate(ids.items()):
        db_conn.execute(
            "INSERT INTO course_offerings (id, course_id, term_id, section, created_at) "
            "VALUES (%s, %s, 'spring-2027', %s, now() + make_interval(secs => %s))",
            (oid, COURSE_CHEM, section, i),
        )
    from services.academics import clear_academics_caches

    clear_academics_caches()
    yield ids
    db_conn.execute("DELETE FROM enrollments WHERE offering_id = ANY(%s)", (list(ids.values()),))
    db_conn.execute("DELETE FROM course_offerings WHERE id = ANY(%s)", (list(ids.values()),))


def test_resolve_offering_picks_the_sectionless_row(spring_sections):
    from services.academics import resolve_offering

    assert resolve_offering(COURSE_CHEM, "spring-2027") == spring_sections[""]


def _term_of_enrollment(db_conn, user_id, course_id):
    return [
        r["term_id"]
        for r in db_conn.execute(
            "SELECT o.term_id FROM enrollments e JOIN course_offerings o ON o.id = e.offering_id "
            "WHERE e.user_id = %s AND o.course_id = %s ORDER BY o.term_id",
            (user_id, course_id),
        ).fetchall()
    ]


@pytest.fixture
def chem_cleanup(db_conn):
    """CHEM121 has no Spring 2027 offering in the seed; an add into that term
    creates one. `course_offerings` is not truncated between tests."""
    before = {
        r["id"] for r in db_conn.execute(
            "SELECT id FROM course_offerings WHERE course_id = %s", (COURSE_CHEM,)
        ).fetchall()
    }
    yield
    db_conn.execute(
        "DELETE FROM enrollments WHERE offering_id IN "
        "(SELECT id FROM course_offerings WHERE course_id = %s AND NOT (id = ANY(%s)))",
        (COURSE_CHEM, list(before)),
    )
    db_conn.execute(
        "DELETE FROM course_offerings WHERE course_id = %s AND NOT (id = ANY(%s))",
        (COURSE_CHEM, list(before)),
    )


def test_adding_a_course_into_spring_2027(other_user_client, db_conn, chem_cleanup):
    """Pre-enrolling for the coming term: the term is named, so the server's
    own clock does not decide it."""
    r = other_user_client.post(
        f"/api/graph/{USER_SECOND}/courses",
        json={"course_id": COURSE_CHEM, "term": "Spring 2027"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["already_existed"] is False
    assert _term_of_enrollment(db_conn, USER_SECOND, COURSE_CHEM) == ["spring-2027"]


def test_adding_a_course_into_a_term_that_does_not_exist_is_refused(
    other_user_client, db_conn, chem_cleanup,
):
    r = other_user_client.post(
        f"/api/graph/{USER_SECOND}/courses",
        json={"course_id": COURSE_CHEM, "term": "Spring 2031"},
    )
    assert r.status_code == 404, r.text
    assert "Unknown semester" in str(r.json()["detail"])
    assert _term_of_enrollment(db_conn, USER_SECOND, COURSE_CHEM) == []


def test_the_added_course_lands_on_the_class_row_not_a_section(
    other_user_client, db_conn, spring_sections,
):
    """With registrar sections in the term, an add still enrolls into the one
    sectionless offering, so classmates share a cohort."""
    r = other_user_client.post(
        f"/api/graph/{USER_SECOND}/courses",
        json={"course_id": COURSE_CHEM, "term": "Spring 2027"},
    )
    assert r.status_code == 200, r.text
    rows = db_conn.execute(
        "SELECT e.offering_id FROM enrollments e JOIN course_offerings o ON o.id = e.offering_id "
        "WHERE e.user_id = %s AND o.course_id = %s",
        (USER_SECOND, COURSE_CHEM),
    ).fetchall()
    assert [r["offering_id"] for r in rows] == [spring_sections[""]]


def test_semesters_route_names_the_enroll_term(anon_client):
    body = anon_client.get("/api/semesters").json()
    ids = [s["id"] for s in body["semesters"]]
    assert ids[:3] == ["spring-2028", "fall-2027", "spring-2027"]
    assert body["current_term_id"] in ids
    assert body["enroll_term_id"] in ids
