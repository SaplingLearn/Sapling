"""`chunk_term_affinity()` against a real database.

Pins 20261203094242_chunk_term_affinity.sql: for chunk ids the caller already
holds, how each relates to the reader's own term (0 = same term, own material
or not term-bound; 1 = earlier terms only; 2 = later terms only). The flag
`rag_term_preference` orders retrieval on it (services/rag_service.py; the
ordering itself is pinned hermetically in tests/test_rag_term_preference.py).

One course code run in two terms at one school:

* F ("former") is enrolled in the EARLIER term and uploaded there;
* S ("student") and G are enrolled in the LATER term; S uploaded there;
* N is enrolled nowhere;
* X is at ANOTHER school whose course has the same code, in the earlier term.

Every id asked gets exactly one row, and the answer must not depend on
whether the chunk exists or is readable (chunk ids are content hashes, so a
row that only a real shared chunk gets would confirm a guessed text): an
unknown id, a classmate's private chunk and another school's chunk all read
0, like a same-term chunk.

Seeded and called the way test_rls_policies_db.py does it: `cta-*` rows
inserted as `postgres` inside one transaction that is always rolled back, and
a user-scoped PostgREST request reproduced with `SET LOCAL ROLE authenticated`
plus `request.jwt.claims`. A call made as `postgres` (no role switch, no
claims) stands in for the backend's service-role call, where `p_reader` names
the reader. The function is SECURITY DEFINER, so the user-token tests are the
ones that matter: under RLS a student cannot read a classmate's `documents`
row, and the function must still see the classmate's source term.

The catalog side (who may EXECUTE, search_path, SECURITY DEFINER) is pinned in
test_rls_lockdown_db.py.
"""
import psycopg
import pytest

from tests.integration.test_rls_policies_db import DENIED, FOREIGN_TOKENS, _api, _as, _as_owner, _try

pytestmark = pytest.mark.integration

F, S, G, N, X = "cta-user-f", "cta-user-s", "cta-user-g", "cta-user-n", "cta-user-o"

#: courses.course_code, which is what course_chunks.course_id holds.
CODE = "CTA101"

CC_F = "cta-cc-f"                # shared, F's, source: F's earlier-term document
CC_S = "cta-cc-s"                # shared, S's, source: S's later-term document
CC_CATALOG = "cta-cc-catalog"    # shared, no uploader, no source
CC_UNSOURCED = "cta-cc-nosrc"    # shared, F's, no source row (a fixture)
CC_BOTH = "cta-cc-both"          # shared, F's, sources in BOTH terms
CC_DELETED = "cta-cc-del"        # shared, F's, later-term source is DELETED
CC_ALL_DELETED = "cta-cc-alldel"  # shared, F's, its only source is deleted
CC_CONTRIB = "cta-cc-contrib"    # shared, F's earlier-term source, S contributed
CC_PRIVATE = "cta-cc-priv"       # PRIVATE, F's, earlier-term source
CC_OTHER_CODE = "cta-cc-other"   # shared, another course code, F's source there
CC_OTHER_SCHOOL = "cta-cc-school2"  # shared, X's, same code at ANOTHER school, earlier term
MISSING = "cta-cc-missing"       # names no chunk
ALL = [CC_F, CC_S, CC_CATALOG, CC_UNSOURCED, CC_BOTH, CC_DELETED, CC_ALL_DELETED,
       CC_CONTRIB, CC_PRIVATE, CC_OTHER_CODE, CC_OTHER_SCHOOL]

_SEED = [
    "INSERT INTO schools (id, name, slug) VALUES ('cta-school', 'Term probe', 'cta-school'), "
    "('cta-school-2', 'Term probe two', 'cta-school-2')",
    # The same code at two schools: codes are unique per school only (0020).
    f"INSERT INTO courses (id, school_id, course_code, course_name) VALUES "
    f"('cta-course', 'cta-school', '{CODE}', 'Term probe'), "
    f"('cta-course-x', 'cta-school', 'CTAX900', 'Term probe other'), "
    f"('cta-course-2', 'cta-school-2', '{CODE}', 'Term probe, other school')",
    # Far-future years so they cannot collide with a seeded term (UNIQUE (term, year)).
    "INSERT INTO terms (id, term, year, label, start_date, end_date, sort_key) VALUES "
    "('cta-term-early', 'Fall', 2097, 'Term probe Fall 2097', '2097-09-01', '2097-12-20', 20973), "
    "('cta-term-late', 'Spring', 2098, 'Term probe Spring 2098', '2098-01-15', '2098-05-10', 20981)",
    "INSERT INTO course_offerings (id, course_id, term_id, section) VALUES "
    "('cta-off-early', 'cta-course', 'cta-term-early', 'cta-1'), "
    "('cta-off-late', 'cta-course', 'cta-term-late', 'cta-1'), "
    "('cta-off-x', 'cta-course-x', 'cta-term-early', 'cta-1'), "
    "('cta-off-2', 'cta-course-2', 'cta-term-early', 'cta-2')",
    f"INSERT INTO users (id, email) VALUES ('{F}', 'cta-f@example.com'), "
    f"('{S}', 'cta-s@example.com'), ('{G}', 'cta-g@example.com'), ('{N}', 'cta-n@example.com'), "
    f"('{X}', 'cta-o@example.com')",
    f"INSERT INTO enrollments (id, user_id, offering_id) VALUES "
    f"('cta-enr-f', '{F}', 'cta-off-early'), ('cta-enr-f-x', '{F}', 'cta-off-x'), "
    f"('cta-enr-s', '{S}', 'cta-off-late'), ('cta-enr-g', '{G}', 'cta-off-late'), "
    f"('cta-enr-o', '{X}', 'cta-off-2')",
    f"INSERT INTO documents (id, user_id, offering_id, file_name, category, deleted_at) VALUES "
    f"('cta-doc-f', '{F}', 'cta-off-early', 'f.pdf', 'other', NULL), "
    f"('cta-doc-s', '{S}', 'cta-off-late', 's.pdf', 'other', NULL), "
    f"('cta-doc-s-del', '{S}', 'cta-off-late', 'gone.pdf', 'other', now()), "
    f"('cta-doc-f-x', '{F}', 'cta-off-x', 'x.pdf', 'other', NULL), "
    f"('cta-doc-o', '{X}', 'cta-off-2', 'o.pdf', 'other', NULL)",
]

# (id, course code, uploader, visibility, category)
_CHUNKS = [
    (CC_F, CODE, F, "shared", "lecture_notes"),
    (CC_S, CODE, S, "shared", "lecture_notes"),
    (CC_CATALOG, CODE, None, "shared", "catalog"),
    (CC_UNSOURCED, CODE, F, "shared", "lecture_notes"),
    (CC_BOTH, CODE, F, "shared", "lecture_notes"),
    (CC_DELETED, CODE, F, "shared", "lecture_notes"),
    (CC_ALL_DELETED, CODE, F, "shared", "lecture_notes"),
    (CC_CONTRIB, CODE, F, "shared", "lecture_notes"),
    (CC_PRIVATE, CODE, F, "private", "lecture_notes"),
    (CC_OTHER_CODE, "CTAX900", F, "shared", "lecture_notes"),
    (CC_OTHER_SCHOOL, CODE, X, "shared", "lecture_notes"),
]

_SOURCES = [
    (CC_F, "cta-doc-f"),
    (CC_S, "cta-doc-s"),
    (CC_BOTH, "cta-doc-f"), (CC_BOTH, "cta-doc-s"),
    (CC_DELETED, "cta-doc-f"), (CC_DELETED, "cta-doc-s-del"),
    (CC_ALL_DELETED, "cta-doc-s-del"),
    (CC_CONTRIB, "cta-doc-f"),
    (CC_PRIVATE, "cta-doc-f"),
    (CC_OTHER_CODE, "cta-doc-f-x"),
    (CC_OTHER_SCHOOL, "cta-doc-o"),
]


def seed(conn) -> None:
    """The cta-* rows. The caller owns the transaction (and rolls it back)."""
    for stmt in _SEED:
        conn.execute(stmt)
    dim = conn.execute(
        "SELECT atttypmod AS d FROM pg_attribute "
        "WHERE attrelid = 'public.course_chunks'::regclass AND attname = 'embedding'"
    ).fetchone()["d"]
    for cid, code, uploader, visibility, category in _CHUNKS:
        conn.execute(
            "INSERT INTO course_chunks (id, course_id, uploader_id, chunk_text, visibility, "
            "category, embedding) VALUES (%s, %s, %s, 'x', %s, %s, "
            f"array_fill(0.1::real, ARRAY[{dim}])::vector)",
            (cid, code, uploader, visibility, category),
        )
    for chunk_id, doc_id in _SOURCES:
        conn.execute(
            "INSERT INTO course_chunk_sources (chunk_id, doc_id) VALUES (%s, %s)",
            (chunk_id, doc_id),
        )
    conn.execute(
        "INSERT INTO course_chunk_contributors (chunk_id, user_id) VALUES (%s, %s)",
        (CC_CONTRIB, S),
    )


@pytest.fixture
def world(db_conn):
    have = {r["rolname"] for r in db_conn.execute(
        "SELECT rolname FROM pg_roles WHERE rolname IN ('authenticated', 'anon')").fetchall()}
    if "authenticated" not in have:
        pytest.fail("no authenticated role; is this Supabase?")
    with db_conn.transaction() as tx:
        seed(db_conn)
        yield db_conn
        raise psycopg.Rollback(tx)


def affinity(conn, reader, ids=None) -> dict[str, int]:
    asked = ALL if ids is None else ids
    rows = conn.execute(
        "SELECT chunk_id, affinity FROM public.chunk_term_affinity(%s::text[], %s)",
        (asked, reader),
    ).fetchall()
    out = {r["chunk_id"]: r["affinity"] for r in rows}
    assert len(out) == len(rows), f"a chunk id came back twice: {rows}"
    if len(asked) <= 200:
        # One row per id asked, whatever the id names.
        assert set(out) == {i for i in asked if i is not None}, out
    return out


# ── Service-role shape: p_reader names the reader ───────────────────────────

def test_the_later_term_reader_sees_the_earlier_term_as_1(world):
    got = affinity(world, S)
    assert got[CC_S] == 0, "S's own-term chunk"
    assert got[CC_F] == 1, "F's chunk is sourced only from the earlier term"


def test_the_earlier_term_reader_sees_the_later_term_as_2(world):
    got = affinity(world, F)
    assert got[CC_S] == 2, "S's chunk is sourced only from a later term"
    assert got[CC_F] == 0, "F's own upload"


def test_catalog_and_unsourced_chunks_are_not_term_bound(world):
    for reader in (S, G, F, N):
        got = affinity(world, reader)
        assert got[CC_CATALOG] == 0, reader
        assert got[CC_UNSOURCED] == 0, reader


def test_a_chunk_sourced_in_both_terms_is_same_term_for_both(world):
    assert affinity(world, G)[CC_BOTH] == 0
    assert affinity(world, S)[CC_BOTH] == 0


def test_own_material_is_never_demoted(world):
    # F uploaded every one of these, whatever term their sources are in.
    got = affinity(world, F)
    for cid in (CC_F, CC_BOTH, CC_DELETED, CC_ALL_DELETED, CC_CONTRIB, CC_PRIVATE, CC_UNSOURCED):
        assert got[cid] == 0, cid
    # S contributed to F's earlier-term chunk: it is S's own material too.
    assert affinity(world, S)[CC_CONTRIB] == 0
    # G is in S's term but contributed nothing: for G it is last term's.
    assert affinity(world, G)[CC_CONTRIB] == 1


def test_a_deleted_source_document_is_ignored(world):
    # Its later-term source is deleted, so only the earlier-term one counts.
    assert affinity(world, G)[CC_DELETED] == 1
    assert affinity(world, S)[CC_DELETED] == 1
    # Restoring the document makes it a same-term chunk again.
    world.execute("UPDATE documents SET deleted_at = NULL WHERE id = 'cta-doc-s-del'")
    assert affinity(world, G)[CC_DELETED] == 0


def test_a_chunk_with_only_deleted_sources_is_not_term_bound(world):
    # match_course_chunks does not serve it at all (#758); it is not demoted here.
    assert affinity(world, G)[CC_ALL_DELETED] == 0


def test_a_reader_with_no_enrollment_for_the_code_is_never_demoted(world):
    # N is enrolled nowhere: there is no term to compare with.
    got = affinity(world, N)
    assert set(got.values()) == {0}
    # S and G are not enrolled in the other course code either.
    assert affinity(world, S)[CC_OTHER_CODE] == 0
    assert affinity(world, G)[CC_OTHER_CODE] == 0


def test_the_readers_term_is_matched_on_the_chunks_own_code(world):
    # G later enrols in the OTHER course's earlier-term offering. That says
    # nothing about CTA101: G's term for CTA101 chunks is still the later one.
    world.execute(
        f"INSERT INTO enrollments (id, user_id, offering_id) VALUES ('cta-enr-g-x', '{G}', 'cta-off-x')"
    )
    got = affinity(world, G)
    assert got[CC_F] == 1
    assert got[CC_S] == 0
    assert got[CC_OTHER_CODE] == 0  # same term as G's enrollment in that course


def test_the_readers_term_is_their_latest_enrollment_for_the_code(world):
    # F retakes the course in the later term: the later term is now F's.
    world.execute(
        f"INSERT INTO enrollments (id, user_id, offering_id) VALUES ('cta-enr-f-2', '{F}', 'cta-off-late')"
    )
    assert affinity(world, F)[CC_S] == 0


def test_the_answer_does_not_say_whether_a_chunk_exists_or_is_readable(world):
    """An id that names no chunk, a classmate's PRIVATE chunk and another
    school's chunk each get a row, and the same 0 a same-term chunk gets.
    CC_PRIVATE and CC_OTHER_SCHOOL are both sourced only from an earlier
    term than S's, so each would read 1 if the function answered for it."""
    for reader in (S, G):
        got = affinity(world, reader, [MISSING, CC_PRIVATE, CC_OTHER_SCHOOL, CC_S, CC_F])
        assert got == {MISSING: 0, CC_PRIVATE: 0, CC_OTHER_SCHOOL: 0, CC_S: 0, CC_F: 1}, reader
    # The uploader's own private chunk reads the same.
    assert affinity(world, F, [MISSING, CC_PRIVATE]) == {MISSING: 0, CC_PRIVATE: 0}


def test_another_schools_chunk_is_never_demoted(world):
    # X (other school, earlier term) would see S's chunk as a later term's.
    got = affinity(world, X)
    assert set(got.values()) == {0}, got
    # ... and it is the school that decides: moving X's offering into S's
    # school makes it an ordinary earlier-term enrollment.
    world.execute("UPDATE course_offerings SET course_id = 'cta-course' WHERE id = 'cta-off-2'")
    got = affinity(world, X)
    assert got[CC_S] == 2
    assert affinity(world, S)[CC_OTHER_SCHOOL] == 1


def test_no_reader_demotes_nothing(world):
    got = affinity(world, None)
    assert set(got.values()) == {0}


def test_every_asked_id_gets_exactly_one_row(world):
    assert affinity(world, S, [CC_F]) == {CC_F: 1}
    assert affinity(world, S, [CC_F, CC_F, None, MISSING]) == {CC_F: 1, MISSING: 0}
    assert affinity(world, S, []) == {}
    rows = world.execute(
        "SELECT * FROM public.chunk_term_affinity(NULL::text[], %s)", (S,)).fetchall()
    assert rows == []


def test_the_result_carries_two_columns_and_nothing_else(world):
    rows = world.execute(
        "SELECT * FROM public.chunk_term_affinity(%s::text[], %s)", ([CC_F], S)).fetchall()
    assert rows == [{"chunk_id": CC_F, "affinity": 1}]


def test_only_the_first_200_ids_are_read(world):
    padding = [f"cta-pad-{n}" for n in range(200)]
    got = affinity(world, S, padding + [CC_F])
    assert got == dict.fromkeys(padding, 0), "the 201st id must be ignored"
    got = affinity(world, S, padding[:199] + [CC_F])
    assert got == {**dict.fromkeys(padding[:199], 0), CC_F: 1}


# ── User token: the JWT names the reader, whatever p_reader says ────────────

def test_under_a_user_token_the_function_sees_a_classmates_source_term(world):
    """The reason it is SECURITY DEFINER: `documents_select_own` hides F's
    document from S, and the answer must still be F's term."""
    _as(world, _api(S))
    hidden = world.execute(
        "SELECT count(*) AS n FROM public.documents WHERE id = 'cta-doc-f'").fetchone()["n"]
    assert hidden == 0, "the premise: S cannot read F's document row"
    got = affinity(world, S)
    assert got[CC_F] == 1
    assert got[CC_S] == 0
    assert got[CC_CATALOG] == 0
    assert got[CC_PRIVATE] == 0


def test_under_a_user_token_p_reader_cannot_name_another_user(world):
    _as_owner(world)
    as_service = {reader: affinity(world, reader) for reader in (F, S)}
    assert as_service[F] != as_service[S], "the two readers must differ for this to prove anything"

    _as(world, _api(S))
    for named in (F, S, G, N, None, "no-such-user"):
        assert affinity(world, named) == as_service[S], f"p_reader={named!r} changed S's answer"
    _as(world, _api(F))
    for named in (S, F, None):
        assert affinity(world, named) == as_service[F], f"p_reader={named!r} changed F's answer"


@pytest.mark.parametrize("token", sorted(FOREIGN_TOKENS))
def test_a_token_the_backend_did_not_mint_is_no_reader(world, token):
    """`authenticated` with no app_auth.uid(): p_reader must NOT stand in for
    the missing identity, or any accepted token could ask about any student."""
    _as(world, FOREIGN_TOKENS[token])
    for named in (S, F):
        got = affinity(world, named)
        assert set(got.values()) == {0}, f"{token}: p_reader={named!r} was answered: {got}"


def test_anon_cannot_execute(world):
    have = {r["rolname"] for r in world.execute(
        "SELECT rolname FROM pg_roles WHERE rolname = 'anon'").fetchall()}
    if "anon" not in have:
        pytest.fail("no anon role; is this Supabase?")
    world.execute("SET LOCAL ROLE anon")
    rows, err = _try(
        world, "SELECT * FROM public.chunk_term_affinity(%s::text[], %s)", ([CC_F], S))
    assert (rows, err) == ([], DENIED)


def test_service_role_is_answered_for_the_reader_it_names(world):
    have = {r["rolname"] for r in world.execute(
        "SELECT rolname FROM pg_roles WHERE rolname = 'service_role'").fetchall()}
    if "service_role" not in have:
        pytest.fail("no service_role; is this Supabase?")
    world.execute("SET LOCAL ROLE service_role")
    assert affinity(world, S)[CC_F] == 1
    assert affinity(world, F)[CC_S] == 2
