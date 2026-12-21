"""The permission narrowings of 20261203211919, at the database level.

Schema audit 2026-12, security findings L2, L5, L6 and the residuals of M4
and M5. For each: the abuse is attempted the way PostgREST runs a student's
request under `db_user_scope=enforce` (`SET LOCAL ROLE authenticated` plus
the backend-minted claims) and is refused, and the statement the app itself
makes next to it still works: as the student where the path stays the
student's, as the service role where this release moved it there.

Same shape as test_rls_policies_db.py: every test seeds its own `pnar-*` rows
as the table owner inside one transaction that is always rolled back.

Sections follow the migration: 1 course_chunks, 2 friend requests, 3 revoked
display, 4 mastery on graph_nodes, 5 the service-only writes and their guard.
"""
import json
import re
from pathlib import Path

import psycopg
import pytest

pytestmark = pytest.mark.integration

A, B, C = "pnar-user-a", "pnar-user-b", "pnar-user-c"
DENIED = "42501"      # insufficient_privilege: a missing grant, a policy, or a trigger
CHECK = "23514"       # check_violation

MIGRATION = (Path(__file__).resolve().parents[2] / "db" / "migrations"
             / "20261203211919_schema_hardening_permission_narrowings.sql")

ROLE_1, ROLE_2 = "00000000-0000-4000-8000-00000000b0a1", "00000000-0000-4000-8000-00000000b0a2"
COS_1, COS_2 = "00000000-0000-4000-8000-00000000b0c1", "00000000-0000-4000-8000-00000000b0c2"

_SEED = [
    "INSERT INTO schools (id, name, slug) VALUES ('pnar-school', 'narrowing probe', 'pnar-school')",
    "INSERT INTO courses (id, school_id, course_code, course_name) "
    "VALUES ('pnar-course', 'pnar-school', 'PNAR101', 'narrowing probe')",
    "INSERT INTO terms (id, term, year, label, start_date, end_date, sort_key) "
    "VALUES ('pnar-term', 'Fall', 2098, 'narrowing probe Fall 2098', '2098-09-01', '2098-12-20', 2098999)",
    "INSERT INTO course_offerings (id, course_id, term_id, section) "
    "VALUES ('pnar-off', 'pnar-course', 'pnar-term', 'pnar-1')",
    f"INSERT INTO users (id, email) VALUES ('{A}', 'pnar-a@example.com'), "
    f"('{B}', 'pnar-b@example.com'), ('{C}', 'pnar-c@example.com')",
    # A and B are classmates; C is enrolled nowhere.
    f"INSERT INTO enrollments (id, user_id, offering_id) VALUES "
    f"('pnar-enr-a', '{A}', 'pnar-off'), ('pnar-enr-b', '{B}', 'pnar-off')",
    f"INSERT INTO documents (id, user_id, offering_id, file_name, category) "
    f"VALUES ('pnar-doc-a', '{A}', 'pnar-off', 'a.pdf', 'other')",
    f"INSERT INTO graph_nodes (id, user_id, course_id, concept_name, mastery_score, mastery_tier, times_studied) "
    f"VALUES ('pnar-node-a', '{A}', 'pnar-course', 'limits', 0.5, 'learning', 2), "
    f"('pnar-node-b', '{B}', 'pnar-course', 'limits', 0.2, 'struggling', 1)",
    f"INSERT INTO quiz_attempts (id, user_id, concept_node_id, difficulty, questions_json) "
    f"VALUES ('pnar-quiz-a', '{A}', 'pnar-node-a', 'medium', '\"sealed\"')",
    f"INSERT INTO gradescope_credentials (user_id, auth_mode, cookies_encrypted) "
    f"VALUES ('{A}', 'cookies', 'sealed')",
    f"INSERT INTO user_settings (user_id) VALUES ('{A}'), ('{B}')",
]


def _dim(conn) -> int:
    return conn.execute(
        "SELECT atttypmod AS d FROM pg_attribute "
        "WHERE attrelid = 'public.course_chunks'::regclass AND attname = 'embedding'"
    ).fetchone()["d"]


def _seed_chunks(conn) -> None:
    vec = f"array_fill(0.1::real, ARRAY[{_dim(conn)}])::vector"
    conn.execute(
        f"""INSERT INTO course_chunks (id, course_id, uploader_id, doc_id, chunk_text, visibility,
                                       category, embedding)
            VALUES ('pnar-cc-priv', 'pnar-course', '{A}', 'pnar-doc-a', 'x', 'private', 'lecture_notes', {vec}),
                   ('pnar-cc-shared', 'pnar-course', '{A}', 'pnar-doc-a', 'y', 'shared', 'lecture_notes', {vec}),
                   ('pnar-cc-catalog', 'pnar-course', NULL, NULL, 'c', 'shared', 'catalog', {vec})"""
    )
    conn.execute("INSERT INTO course_chunk_sources (chunk_id, doc_id) VALUES "
                 "('pnar-cc-priv', 'pnar-doc-a'), ('pnar-cc-shared', 'pnar-doc-a')")


@pytest.fixture
def world(db_conn):
    """The pnar-* rows, inside one transaction that is always rolled back."""
    if not db_conn.execute("SELECT 1 FROM pg_roles WHERE rolname = 'authenticated'").fetchone():
        pytest.fail("no authenticated role; is this Supabase?")
    with db_conn.transaction() as tx:
        for stmt in _SEED:
            db_conn.execute(stmt)
        _seed_chunks(db_conn)
        yield db_conn
        raise psycopg.Rollback(tx)


def _api(sub: str) -> dict:
    """Claims of a token the backend mints (db/user_jwt.py)."""
    return {"iss": "sapling-api", "sub": sub, "role": "authenticated", "aud": "authenticated"}


def _rt(sub: str) -> dict:
    """Claims of the browser-held Realtime token: no reader at all."""
    return {"iss": "sapling-realtime", "sub": sub, "role": "authenticated", "aud": "authenticated"}


def _as(conn, claims) -> None:
    conn.execute("RESET ROLE")
    conn.execute("SET LOCAL ROLE authenticated")
    conn.execute("SELECT set_config('request.jwt.claims', %s, true)",
                 ("" if claims is None else json.dumps(claims),))


def _as_service(conn) -> None:
    conn.execute("RESET ROLE")
    conn.execute("SET LOCAL ROLE service_role")
    conn.execute("SELECT set_config('request.jwt.claims', %s, true)",
                 (json.dumps({"iss": "supabase", "role": "service_role"}),))


def _as_owner(conn) -> None:
    conn.execute("RESET ROLE")
    conn.execute("SELECT set_config('request.jwt.claims', '', true)")


def _try(conn, sql: str, params=None) -> tuple[list, str | None]:
    """One statement in a savepoint: (rows, None), or ([], SQLSTATE)."""
    try:
        with conn.transaction():
            cur = conn.execute(sql, params)
            rows = cur.fetchall() if cur.description else []
    except psycopg.Error as e:
        return [], e.sqlstate
    return rows, None


def _one(conn, sql: str, params=None):
    return conn.execute(sql, params).fetchone()


def _section_5_applied(conn) -> bool:
    return not conn.execute(
        "SELECT has_table_privilege('authenticated', 'public.gradescope_credentials', 'SELECT') AS ok"
    ).fetchone()["ok"]


def test_section_5_applied_on_this_database(db_conn):
    # The lane's database has no stored `enforce` configuration, so the guard
    # lets section 5 through. If this fails, the migration's WARNING
    # ("section 5 skipped") says why, and the tests below that need it fail too.
    assert _section_5_applied(db_conn)


# ── 1. course_chunks: what a student's token may read (L2) ──────────────────

CHUNK_COLUMNS_A_TOKEN_READS = ("id", "course_id", "chunk_text", "category", "created_at")


def test_a_student_reads_chunk_text_but_not_who_uploaded_it_or_its_vector(world):
    _as(world, _api(B))
    # The tutor's and the topic checklist's catalog read, as the student.
    rows, err = _try(world,
                     "SELECT id, chunk_text FROM course_chunks WHERE course_id = 'pnar-course' "
                     "AND category = 'catalog' ORDER BY created_at DESC, id LIMIT 1")
    assert err is None and [r["id"] for r in rows] == ["pnar-cc-catalog"]
    rows, err = _try(world, f"SELECT {', '.join(CHUNK_COLUMNS_A_TOKEN_READS)} FROM course_chunks "
                            "WHERE id LIKE 'pnar-%'")
    # The row rule is unchanged: a classmate's shared row and the catalog, not
    # A's private row.
    assert err is None and {r["id"] for r in rows} == {"pnar-cc-shared", "pnar-cc-catalog"}

    every = {r["attname"] for r in world.execute(
        "SELECT attname FROM pg_attribute WHERE attrelid = 'public.course_chunks'::regclass "
        "AND attnum > 0 AND NOT attisdropped").fetchall()}
    assert {"uploader_id", "doc_id", "embedding", "visibility"} <= every
    for column in sorted(every - set(CHUNK_COLUMNS_A_TOKEN_READS)):
        _, err = _try(world, f"SELECT {column} FROM course_chunks WHERE id = 'pnar-cc-shared'")
        assert err == DENIED, f"a student's token reads course_chunks.{column}"
        _, err = _try(world, f"SELECT id FROM course_chunks WHERE {column} IS NOT NULL")
        assert err == DENIED, f"a student's token filters on course_chunks.{column}"
    _, err = _try(world, "SELECT * FROM course_chunks WHERE id = 'pnar-cc-shared'")
    assert err == DENIED
    # Probing who uploaded a row through a filter is the same leak.
    _, err = _try(world, f"SELECT id FROM course_chunks WHERE uploader_id = '{A}'")
    assert err == DENIED


def test_the_owner_still_reads_their_own_private_chunk(world):
    _as(world, _api(A))
    rows, err = _try(world, "SELECT id FROM course_chunks WHERE id LIKE 'pnar-%'")
    assert err is None
    assert {r["id"] for r in rows} == {"pnar-cc-priv", "pnar-cc-shared", "pnar-cc-catalog"}
    _as(world, _api(C))   # enrolled nowhere: unsourced catalog text only
    rows, _ = _try(world, "SELECT id FROM course_chunks WHERE id LIKE 'pnar-%'")
    assert {r["id"] for r in rows} == {"pnar-cc-catalog"}


def test_the_source_ledger_is_closed_to_a_students_token(world):
    for reader in (A, B):   # even the uploader: nothing student-scoped reads it
        _as(world, _api(reader))
        _, err = _try(world, "SELECT chunk_id, doc_id FROM course_chunk_sources")
        assert err == DENIED
    assert not world.execute(
        "SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'course_chunk_sources'"
    ).fetchall()
    _as_service(world)
    assert len(world.execute(
        "SELECT 1 FROM course_chunk_sources WHERE chunk_id LIKE 'pnar-%'").fetchall()) == 2


def _match(conn, reader: str | None) -> set[str]:
    # Exact scan: an ANN index can legitimately drop rows from a tiny probe set.
    conn.execute("SET LOCAL enable_indexscan = off")
    conn.execute("SET LOCAL enable_bitmapscan = off")
    rows = conn.execute(
        f"SELECT id FROM match_course_chunks(array_fill(0.1::real, ARRAY[{_dim(conn)}])::vector, "
        "50, 'pnar-course', %s)",
        (reader,),
    ).fetchall()
    return {r["id"] for r in rows}


def test_retrieval_still_works_for_a_student_and_still_takes_the_reader_from_the_token(world):
    # match_course_chunks reads embedding and uploader_id, which the token can
    # no longer SELECT: it runs as its owner now, and its WHERE clause is the
    # whole access rule.
    _as(world, _api(B))
    honest = _match(world, B)
    assert honest == {"pnar-cc-shared", "pnar-cc-catalog"}
    for named in (A, C, None):
        assert _match(world, named) == honest, f"naming {named} changed B's result"
    _as(world, _api(A))
    assert _match(world, A) == {"pnar-cc-priv", "pnar-cc-shared", "pnar-cc-catalog"}
    _as(world, _api(C))
    assert _match(world, C) == {"pnar-cc-catalog"}
    # The result columns are text, a score and the row's provenance
    # (20261212234119: visibility, the reader's own ownership, a document label
    # with no document id): never the vector, the uploader or a document id.
    row = world.execute(
        f"SELECT * FROM match_course_chunks(array_fill(0.1::real, ARRAY[{_dim(world)}])::vector, "
        "1, 'pnar-course', NULL)").fetchone()
    assert set(row) == {
        "id", "course_id", "chunk_text", "category", "similarity",
        "visibility", "is_own", "is_course_material", "source_shareability",
    }
    assert not set(row) & {"embedding", "uploader_id", "doc_id"}


@pytest.mark.parametrize("claims", [
    _rt(A),
    {"iss": "supabase-demo", "sub": A, "role": "authenticated"},
    {"sub": A, "role": "authenticated"},
    {"iss": "http://127.0.0.1:54321/auth/v1", "sub": "00000000-0000-0000-0000-000000000001",
     "role": "authenticated"},
    None,
], ids=["realtime", "demo_issuer", "no_issuer", "gotrue_signup", "no_claims"])
def test_retrieval_serves_nothing_to_a_token_the_backend_did_not_mint(world, claims):
    # The table's policy used to supply this (uid() IS NOT NULL); a SECURITY
    # DEFINER function has no policy behind it, so the function says it itself.
    _as(world, claims)
    for named in (A, None):
        assert _match(world, named) == set()


def test_retrieval_believes_the_backend_and_drops_a_deleted_documents_chunks(world):
    for become in (_as_service, _as_owner):
        become(world)
        assert _match(world, A) == {"pnar-cc-priv", "pnar-cc-shared", "pnar-cc-catalog"}
        assert _match(world, B) == {"pnar-cc-shared", "pnar-cc-catalog"}
        assert _match(world, None) == {"pnar-cc-catalog"}
    _as_owner(world)
    world.execute("UPDATE documents SET deleted_at = now() WHERE id = 'pnar-doc-a'")
    _as(world, _api(B))
    assert _match(world, B) == {"pnar-cc-catalog"}
    _as(world, _api(A))
    assert _match(world, A) == {"pnar-cc-catalog"}


def test_the_quiz_coverage_count_runs_as_the_service_role(world):
    # services/grounding/passages.py::course_chunk_coverage filters on uploader_id.
    where = f"course_id = 'pnar-course' AND (visibility = 'shared' OR uploader_id = '{B}')"
    _as(world, _api(B))
    _, err = _try(world, f"SELECT count(*) AS n FROM course_chunks WHERE {where}")
    assert err == DENIED            # the previous release: caught, "coverage unknown"
    _as_service(world)
    assert _one(world, f"SELECT count(*) AS n FROM course_chunks WHERE {where}")["n"] == 2


def test_match_course_chunks_is_definer_with_its_path_and_scan_settings(db_conn):
    rows = db_conn.execute(
        "SELECT p.prosecdef, coalesce(p.proconfig, '{}') AS cfg, "
        "       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS student, "
        "       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon "
        "  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace "
        "   AND p.proname = 'match_course_chunks'").fetchall()
    assert len(rows) == 1, "match_course_chunks has more than one overload"
    (fn,) = rows
    assert fn["prosecdef"] is True and fn["student"] is True and fn["anon"] is False
    cfg = dict(c.split("=", 1) for c in fn["cfg"])
    # A SECURITY DEFINER function must not resolve names through the caller.
    path = [p.strip().strip('"') for p in cfg["search_path"].split(",")]
    assert path[0] == "public" and path[-1] == "pg_temp"
    assert int(cfg["hnsw.ef_search"]) >= 100


# ── 2. Friend requests: status only moves the way consent allows (M4) ───────

def _friends(conn, a: str, b: str, *, how=_as_service) -> None:
    """A sends, B accepts, both friendship rows are written: the service's path."""
    how(conn)
    conn.execute(f"INSERT INTO friend_requests (from_user_id, to_user_id) VALUES ('{a}', '{b}')")
    conn.execute(f"UPDATE friend_requests SET status = 'accepted', responded_at = now() "
                 f"WHERE from_user_id = '{a}' AND to_user_id = '{b}' AND status = 'pending'")
    conn.execute(f"INSERT INTO friendships (user_id, friend_id) VALUES ('{a}', '{b}'), ('{b}', '{a}')")


def _status(conn, a: str, b: str) -> str | None:
    _as_owner(conn)
    row = conn.execute(f"SELECT status FROM friend_requests "
                       f"WHERE from_user_id = '{a}' AND to_user_id = '{b}'").fetchone()
    return row["status"] if row else None


def _unfriend(conn, a: str, b: str, *, how=_as_service) -> None:
    how(conn)   # services/social/friends.py::remove_friend
    conn.execute(f"DELETE FROM friendships WHERE user_id = '{a}' AND friend_id = '{b}'")
    conn.execute(f"DELETE FROM friendships WHERE user_id = '{b}' AND friend_id = '{a}'")


_BOTH = "INSERT INTO friendships (user_id, friend_id) VALUES ('{a}', '{b}'), ('{b}', '{a}') RETURNING user_id"


def test_unfriending_retires_the_request_so_the_friendship_cannot_be_written_back(world):
    _friends(world, A, B)
    assert _status(world, A, B) == "accepted"
    _unfriend(world, A, B)
    assert _status(world, A, B) == "unfriended"
    # Gap (i): either party's token used to re-insert the friendship here.
    for who in (A, B):
        _as(world, _api(who))
        _, err = _try(world, _BOTH.format(a=A, b=B))
        assert err == DENIED, f"{who} wrote the friendship back after the unfriend"
        _, err = _try(world, f"UPDATE friend_requests SET status = 'accepted' "
                             f"WHERE from_user_id = '{A}' AND to_user_id = '{B}' RETURNING id")
        assert err == DENIED, f"{who} re-accepted a retired request"


def test_a_token_that_unfriends_retires_the_request_too(world):
    # friendships DELETE is granted to a party; the trigger runs for them as well.
    _friends(world, A, B)
    _as(world, _api(B))
    rows, err = _try(world, f"DELETE FROM friendships WHERE user_id = '{B}' AND friend_id = '{A}' RETURNING user_id")
    assert (err, len(rows)) == (None, 1)
    assert _status(world, A, B) == "unfriended"
    _as(world, _api(B))
    _, err = _try(world, f"INSERT INTO friendships (user_id, friend_id) VALUES ('{B}', '{A}')")
    assert err == DENIED


def test_mutual_requests_are_both_retired(world):
    _friends(world, A, B)
    _as_service(world)
    world.execute(f"INSERT INTO friend_requests (from_user_id, to_user_id, status, responded_at) "
                  f"VALUES ('{B}', '{A}', 'accepted', now())")
    _unfriend(world, A, B)
    assert (_status(world, A, B), _status(world, B, A)) == ("unfriended", "unfriended")


def test_after_an_unfriend_a_new_request_still_works(world):
    for how in (_as_service, None):
        with world.transaction() as tx:
            _friends(world, A, B)
            _unfriend(world, A, B)
            re_send = (f"UPDATE friend_requests SET status = 'pending', responded_at = NULL, "
                       f"created_at = now() WHERE from_user_id = '{A}' AND to_user_id = '{B}' "
                       f"AND status = 'unfriended' RETURNING id")
            accept = (f"UPDATE friend_requests SET status = 'accepted', responded_at = now() "
                      f"WHERE from_user_id = '{A}' AND to_user_id = '{B}' AND status = 'pending' "
                      f"RETURNING id")
            if how is None:
                # Under the students' own tokens: only the sender re-sends,
                # only the recipient answers.
                _as(world, _api(B))
                _, err = _try(world, re_send)
                assert err == DENIED
                _as(world, _api(A))
                rows, err = _try(world, re_send)
                assert (err, len(rows)) == (None, 1)
                _, err = _try(world, accept)
                assert err == DENIED
                _as(world, _api(B))
            else:
                how(world)   # services/social/friends.py::send_friend_request's reactivation
                rows, err = _try(world, re_send)
                assert (err, len(rows)) == (None, 1)
            rows, err = _try(world, accept)
            assert (err, len(rows)) == (None, 1)
            rows, err = _try(world, _BOTH.format(a=A, b=B))
            assert (err, len(rows)) == (None, 2)
            # The other party asking instead is a row of its own.
            _unfriend(world, A, B)
            _as_service(world)
            rows, err = _try(world, f"INSERT INTO friend_requests (from_user_id, to_user_id) "
                                    f"VALUES ('{B}', '{A}') RETURNING status")
            assert err is None and rows[0]["status"] == "pending"
            raise psycopg.Rollback(tx)


def test_a_declined_request_cannot_be_flipped_to_accepted(world):
    _as_service(world)
    world.execute(f"INSERT INTO friend_requests (from_user_id, to_user_id) VALUES ('{A}', '{C}')")
    _as(world, _api(C))
    rows, err = _try(world, f"UPDATE friend_requests SET status = 'declined', responded_at = now() "
                            f"WHERE to_user_id = '{C}' AND status = 'pending' RETURNING id")
    assert (err, len(rows)) == (None, 1)
    flip = f"UPDATE friend_requests SET status = 'accepted' WHERE to_user_id = '{C}' RETURNING id"
    # Gap (ii): the recipient changing their mind without a new request.
    _, err = _try(world, flip)
    assert err == DENIED
    _as(world, _api(A))
    _, err = _try(world, flip)
    assert err == DENIED
    # No role may: the service's own accept refuses a declined request first.
    for become in (_as_service, _as_owner):
        become(world)
        _, err = _try(world, flip)
        assert err == CHECK
    assert _status(world, A, C) == "declined"
    # After the decline a NEW request still works: the sender re-sends, the
    # recipient accepts that one.
    _as(world, _api(A))
    rows, err = _try(world, f"UPDATE friend_requests SET status = 'pending', responded_at = NULL, "
                            f"created_at = now() WHERE to_user_id = '{C}' RETURNING id")
    assert (err, len(rows)) == (None, 1)
    _as(world, _api(C))
    rows, err = _try(world, flip)
    assert (err, len(rows)) == (None, 1)
    rows, err = _try(world, _BOTH.format(a=A, b=C))
    assert (err, len(rows)) == (None, 2)


@pytest.mark.parametrize(("start", "to", "service", "sender", "recipient"), [
    # (from, to): what the service role, the sender's token and the recipient's token get.
    ("pending", "accepted", None, DENIED, None),
    ("pending", "declined", None, DENIED, None),
    ("pending", "unfriended", CHECK, DENIED, DENIED),
    ("accepted", "pending", None, DENIED, DENIED),       # an accept taken back: service only
    ("accepted", "declined", CHECK, DENIED, DENIED),
    ("accepted", "unfriended", None, DENIED, DENIED),    # by deleting the friendship, never by hand
    ("declined", "pending", None, None, DENIED),
    ("declined", "accepted", CHECK, DENIED, DENIED),
    ("declined", "unfriended", CHECK, DENIED, DENIED),
    ("unfriended", "pending", None, None, DENIED),
    ("unfriended", "accepted", CHECK, DENIED, DENIED),
    ("unfriended", "declined", CHECK, DENIED, DENIED),
])
def test_every_status_transition(world, start, to, service, sender, recipient):
    _as_owner(world)
    world.execute(f"INSERT INTO friend_requests (from_user_id, to_user_id, status) "
                  f"VALUES ('{A}', '{B}', '{start}')")
    move = (f"UPDATE friend_requests SET status = '{to}' "
            f"WHERE from_user_id = '{A}' AND to_user_id = '{B}' RETURNING id")
    for who, become, expected in (
        ("service", lambda: _as_service(world), service),
        ("sender", lambda: _as(world, _api(A)), sender),
        ("recipient", lambda: _as(world, _api(B)), recipient),
    ):
        with world.transaction() as tx:
            become()
            rows, err = _try(world, move)
            assert err == expected, f"{start} -> {to} as {who}: {err}"
            assert len(rows) == (1 if expected is None else 0)
            raise psycopg.Rollback(tx)


def test_a_write_that_leaves_the_status_alone_is_not_judged(world):
    _as_owner(world)
    world.execute(f"INSERT INTO friend_requests (from_user_id, to_user_id, status) "
                  f"VALUES ('{A}', '{B}', 'declined')")
    _as(world, _api(B))
    rows, err = _try(world, "UPDATE friend_requests SET status = status, responded_at = now() "
                            f"WHERE to_user_id = '{B}' RETURNING id")
    assert (err, len(rows)) == (None, 1)


def test_the_status_check_knows_the_fourth_status_and_nothing_else(world):
    _as_owner(world)
    rows, err = _try(world, f"INSERT INTO friend_requests (from_user_id, to_user_id, status) "
                            f"VALUES ('{A}', '{B}', 'unfriended') RETURNING id")
    assert (err, len(rows)) == (None, 1)
    _, err = _try(world, f"INSERT INTO friend_requests (from_user_id, to_user_id, status) "
                         f"VALUES ('{A}', '{C}', 'blocked')")
    assert err == CHECK
    assert _one(world, "SELECT convalidated FROM pg_constraint "
                       "WHERE conname = 'friend_requests_status_check'")["convalidated"] is True


def test_deleting_an_account_with_friends_still_cascades(world):
    # C has no enrollment (that foreign key does not cascade, by design).
    _friends(world, A, C)
    _as_owner(world)
    rows, err = _try(world, f"DELETE FROM users WHERE id = '{C}' RETURNING id")
    assert (err, len(rows)) == (None, 1)
    assert _one(world, f"SELECT count(*) AS n FROM friendships WHERE user_id IN ('{A}', '{C}')")["n"] == 0
    assert _status(world, A, C) is None


# ── 3. A revoked role or removed cosmetic stops being displayed (M5) ────────

@pytest.fixture
def display_world(world):
    for stmt in (
        f"INSERT INTO roles (id, name, slug, color) VALUES "
        f"('{ROLE_1}', 'PNAR mod', 'pnar-mod', '#000000'), ('{ROLE_2}', 'PNAR beta', 'pnar-beta', '#000000')",
        f"INSERT INTO cosmetics (id, type, name, slug) VALUES "
        f"('{COS_1}', 'title', 'PNAR one', 'pnar-cos-1'), ('{COS_2}', 'title', 'PNAR two', 'pnar-cos-2')",
        f"INSERT INTO user_roles (user_id, role_id) VALUES "
        f"('{A}', '{ROLE_1}'), ('{A}', '{ROLE_2}'), ('{B}', '{ROLE_1}')",
        f"INSERT INTO user_cosmetics (user_id, cosmetic_id) VALUES "
        f"('{A}', '{COS_1}'), ('{A}', '{COS_2}'), ('{B}', '{COS_1}')",
        f"UPDATE user_settings SET featured_role_id = '{ROLE_1}', equipped_title_id = '{COS_1}', "
        f"equipped_banner_id = '{COS_1}', equipped_name_color_id = '{COS_2}' WHERE user_id = '{A}'",
        f"UPDATE user_settings SET featured_role_id = '{ROLE_1}', equipped_title_id = '{COS_1}' "
        f"WHERE user_id = '{B}'",
    ):
        world.execute(stmt)
    return world


def _display(conn, user: str) -> dict:
    _as_owner(conn)
    return dict(conn.execute(
        "SELECT featured_role_id::text AS role, equipped_avatar_frame_id::text AS frame, "
        "equipped_banner_id::text AS banner, equipped_name_color_id::text AS name_color, "
        "equipped_title_id::text AS title FROM user_settings WHERE user_id = %s", (user,)).fetchone())


@pytest.mark.parametrize("become", [_as_service, _as_owner], ids=["service_role", "owner"])
def test_revoking_a_role_clears_it_from_that_users_display_only(display_world, become):
    # services/admin/roles.py::revoke_role is a service-role DELETE.
    become(display_world)
    display_world.execute(f"DELETE FROM user_roles WHERE user_id = '{A}' AND role_id = '{ROLE_2}'")
    assert _display(display_world, A)["role"] == ROLE_1       # not the role on display
    become(display_world)
    display_world.execute(f"DELETE FROM user_roles WHERE user_id = '{A}' AND role_id = '{ROLE_1}'")
    assert _display(display_world, A) == {
        "role": None, "frame": None, "banner": COS_1, "name_color": COS_2, "title": COS_1}
    assert _display(display_world, B)["role"] == ROLE_1       # still held by B


@pytest.mark.parametrize("become", [_as_service, _as_owner], ids=["service_role", "owner"])
def test_removing_a_cosmetic_clears_every_slot_that_wears_it(display_world, become):
    become(display_world)
    display_world.execute(f"DELETE FROM user_cosmetics WHERE user_id = '{A}' AND cosmetic_id = '{COS_1}'")
    assert _display(display_world, A) == {
        "role": ROLE_1, "frame": None, "banner": None, "name_color": COS_2, "title": None}
    assert _display(display_world, B)["title"] == COS_1


def test_the_cleared_display_moves_the_settings_change_key(display_world):
    # GET /api/profile/{id}/settings derives its ETag from updated_at. The
    # rows are re-inserted to backdate them: an UPDATE would restamp the column.
    _as_owner(display_world)
    display_world.execute(f"DELETE FROM user_settings WHERE user_id IN ('{A}', '{B}')")
    display_world.execute(
        f"INSERT INTO user_settings (user_id, featured_role_id, updated_at) VALUES "
        f"('{A}', '{ROLE_1}', now() - interval '1 day'), ('{B}', '{ROLE_1}', now() - interval '1 day')")
    before = {u: _one(display_world, "SELECT updated_at FROM user_settings WHERE user_id = %s",
                      (u,))["updated_at"] for u in (A, B)}
    _as_service(display_world)
    display_world.execute(f"DELETE FROM user_roles WHERE user_id = '{A}' AND role_id = '{ROLE_1}'")
    _as_owner(display_world)
    after = {u: _one(display_world, "SELECT updated_at FROM user_settings WHERE user_id = %s",
                     (u,))["updated_at"] for u in (A, B)}
    assert after[A] > before[A] and after[B] == before[B]


def test_deleting_the_role_the_cosmetic_or_the_account_still_works(display_world):
    _as_owner(display_world)
    for stmt in (f"DELETE FROM roles WHERE id = '{ROLE_1}'",
                 f"DELETE FROM cosmetics WHERE id = '{COS_1}'"):
        _, err = _try(display_world, stmt)
        assert err is None, stmt
    assert _display(display_world, A) == {
        "role": None, "frame": None, "banner": None, "name_color": COS_2, "title": None}
    # An account that holds and wears both (C: no enrollment, whose foreign
    # key does not cascade by design).
    for stmt in (
        f"INSERT INTO user_roles (user_id, role_id) VALUES ('{C}', '{ROLE_2}')",
        f"INSERT INTO user_cosmetics (user_id, cosmetic_id) VALUES ('{C}', '{COS_2}')",
        f"INSERT INTO user_settings (user_id, featured_role_id, equipped_title_id) "
        f"VALUES ('{C}', '{ROLE_2}', '{COS_2}')",
        f"DELETE FROM users WHERE id = '{C}'",
    ):
        _, err = _try(display_world, stmt)
        assert err is None, stmt


def test_the_display_triggers_are_installed_and_definer(db_conn):
    rows = db_conn.execute(
        """
        SELECT c.relname, t.tgname, p.proname, p.prosecdef, coalesce(p.proconfig, '{}') AS cfg
          FROM pg_trigger t
          JOIN pg_class c ON c.oid = t.tgrelid
          JOIN pg_proc p ON p.oid = t.tgfoid
         WHERE NOT t.tgisinternal AND p.pronamespace = 'app_auth'::regnamespace
           AND t.tgname IN ('trg_user_roles_clear_display', 'trg_user_cosmetics_clear_display',
                            'trg_friendships_retire_request', 'trg_friend_requests_status',
                            'trg_graph_nodes_server_columns')
        """).fetchall()
    got = {(r["relname"], r["tgname"]): (r["proname"], r["prosecdef"]) for r in rows}
    assert got == {
        # These three write a table whoever made the delete: SECURITY DEFINER.
        ("user_roles", "trg_user_roles_clear_display"): ("clear_revoked_role_display", True),
        ("user_cosmetics", "trg_user_cosmetics_clear_display"): ("clear_removed_cosmetic_display", True),
        ("friendships", "trg_friendships_retire_request"): ("retire_friend_request", True),
        # These two ask who is writing: SECURITY INVOKER on purpose.
        ("friend_requests", "trg_friend_requests_status"): ("check_friend_request_status", False),
        ("graph_nodes", "trg_graph_nodes_server_columns"): ("guard_graph_node_server_columns", False),
    }
    for r in rows:
        assert 'search_path=""' in r["cfg"], f"{r['proname']} does not pin search_path"


# ── 4. Mastery on graph_nodes is server-decided (L6) ────────────────────────

_NODE = "INSERT INTO graph_nodes (id, user_id, course_id, concept_name{cols}) " \
        "VALUES ('pnar-node-x', '{u}', 'pnar-course', 'series'{vals}) RETURNING id"


@pytest.mark.parametrize(("cols", "vals"), [
    (", mastery_score", ", 0.9"),
    (", mastery_tier", ", 'mastered'"),
    (", times_studied", ", 40"),
    (", last_studied_at", ", now()"),
    (", mastery_score, mastery_tier", ", 1.0, 'mastered'"),
])
def test_a_student_cannot_create_a_node_that_already_has_mastery(world, cols, vals):
    _as(world, _api(A))
    _, err = _try(world, _NODE.format(u=A, cols=cols, vals=vals))
    assert err == DENIED
    _as_service(world)       # the account seeder and the copy write these
    rows, err = _try(world, _NODE.format(u=A, cols=cols, vals=vals))
    assert (err, len(rows)) == (None, 1)


@pytest.mark.parametrize("change", [
    "mastery_score = 1.0", "mastery_tier = 'mastered'", "times_studied = times_studied + 100",
    "last_studied_at = now()", "mastery_score = 0", "last_studied_at = NULL, times_studied = 0",
])
def test_a_student_cannot_change_mastery_on_their_own_node(world, change):
    _as(world, _api(A))
    _, err = _try(world, f"UPDATE graph_nodes SET {change} WHERE id = 'pnar-node-a' RETURNING id")
    assert err == DENIED
    _as_service(world)
    rows, err = _try(world, f"UPDATE graph_nodes SET {change} WHERE id = 'pnar-node-a' RETURNING id")
    assert (err, len(rows)) == (None, 1)


def test_a_student_still_creates_renames_recolours_and_deletes_their_nodes(world):
    _as(world, _api(A))
    # This release: no mastery columns in the create at all.
    rows, err = _try(world, _NODE.format(u=A, cols="", vals=""))
    assert (err, len(rows)) == (None, 1)
    # The previous release names the two columns with their defaults.
    rows, err = _try(world,
                     f"INSERT INTO graph_nodes (id, user_id, course_id, concept_name, mastery_score, mastery_tier) "
                     f"VALUES ('pnar-node-y', '{A}', 'pnar-course', 'integrals', 0.0, 'unexplored') RETURNING id")
    assert (err, len(rows)) == (None, 1)
    for change in ("color = '#123456'", "concept_name = 'limits (renamed)'", "subject = 'calc'",
                   "mastery_score = mastery_score"):       # a write that changes nothing
        rows, err = _try(world, f"UPDATE graph_nodes SET {change} WHERE id = 'pnar-node-a' RETURNING id")
        assert (err, len(rows)) == (None, 1), change
    rows, err = _try(world, "DELETE FROM graph_nodes WHERE id = 'pnar-node-x' RETURNING id")
    assert (err, len(rows)) == (None, 1)
    _as_owner(world)
    assert _one(world, "SELECT mastery_score AS s, times_studied AS n FROM graph_nodes "
                       "WHERE id = 'pnar-node-a'") == {"s": 0.5, "n": 2}


def test_a_create_that_merges_into_an_existing_node_keeps_its_mastery(world):
    # graph_service._upsert_new_nodes: INSERT ... ON CONFLICT (user, course,
    # concept) DO UPDATE of the columns it sent. Without mastery columns the
    # merge passes and the earned mastery stays.
    merge = ("INSERT INTO graph_nodes (id, user_id, course_id, concept_name{cols}) "
             f"VALUES ('pnar-node-a', '{A}', 'pnar-course', 'limits'{{vals}}) "
             "ON CONFLICT (user_id, course_id, concept_name) DO UPDATE SET {sets} RETURNING mastery_score")
    _as(world, _api(A))
    rows, err = _try(world, merge.format(cols="", vals="", sets="concept_name = EXCLUDED.concept_name"))
    assert err is None and rows[0]["mastery_score"] == 0.5
    # The previous release's merge would have reset it to 0.0; under a
    # student's token that reset is now refused instead.
    _, err = _try(world, merge.format(
        cols=", mastery_score, mastery_tier", vals=", 0.0, 'unexplored'",
        sets="mastery_score = EXCLUDED.mastery_score, mastery_tier = EXCLUDED.mastery_tier"))
    assert err == DENIED


_DELTA = "SELECT * FROM apply_mastery_delta(%s, %s, 0.3, 0.75, 0.45, 0.1)"


def test_the_service_role_moves_mastery_for_the_owner_it_names(world):
    _as_service(world)
    rows, err = _try(world, _DELTA, ("pnar-node-a", B))       # not B's node
    assert (rows, err) == ([], None)
    rows, err = _try(world, _DELTA, ("pnar-node-a", A))
    assert err is None and len(rows) == 1
    assert rows[0]["before_score"] == pytest.approx(0.5)
    assert rows[0]["after_score"] == pytest.approx(0.8) and rows[0]["new_tier"] == "mastered"
    _as_owner(world)
    assert _one(world, "SELECT mastery_score AS s, mastery_tier AS t, times_studied AS n, "
                       "last_studied_at IS NOT NULL AS studied FROM graph_nodes "
                       "WHERE id = 'pnar-node-a'") == {
        "s": pytest.approx(0.8), "t": "mastered", "n": 3, "studied": True}
    # The starting mastery of a node just created (graph_service._set_initial_mastery).
    _as(world, _api(A))
    world.execute(_NODE.format(u=A, cols="", vals=""))
    _as_service(world)
    rows, err = _try(world, f"UPDATE graph_nodes SET mastery_score = 0.5, mastery_tier = 'learning' "
                            f"WHERE id = 'pnar-node-x' AND user_id = '{A}' AND mastery_score = 0 "
                            f"AND times_studied = 0 RETURNING id")
    assert (err, len(rows)) == (None, 1)


def test_apply_mastery_delta_resolves_its_owner_and_pins_its_path(db_conn):
    (fn,) = db_conn.execute(
        "SELECT prosecdef, coalesce(proconfig, '{}') AS cfg, prosrc FROM pg_proc "
        "WHERE pronamespace = 'public'::regnamespace AND proname = 'apply_mastery_delta'").fetchall()
    assert fn["prosecdef"] is True and 'search_path=""' in fn["cfg"]
    # SECURITY DEFINER: whose node it may touch must never be the bare argument.
    assert "app_auth.effective_reader(p_user_id)" in fn["prosrc"]


# ── 5. Service-only writes (L5, L6) and their guard ─────────────────────────

def test_gradescope_credentials_are_closed_to_a_students_token(world):
    _as(world, _api(A))
    for stmt in (
        "SELECT user_id FROM gradescope_credentials",
        f"SELECT cookies_encrypted FROM gradescope_credentials WHERE user_id = '{A}'",
        f"INSERT INTO gradescope_credentials (user_id, auth_mode, cookies_encrypted) VALUES ('{A}', 'cookies', 'x')",
        f"UPDATE gradescope_credentials SET needs_reauth = true WHERE user_id = '{A}'",
        f"DELETE FROM gradescope_credentials WHERE user_id = '{A}'",
    ):
        _, err = _try(world, stmt)
        assert err == DENIED, stmt
    assert not world.execute(
        "SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'gradescope_credentials'"
    ).fetchall()
    held = world.execute(
        "SELECT a.attname FROM pg_attribute a WHERE a.attrelid = 'public.gradescope_credentials'::regclass "
        "AND a.attnum > 0 AND NOT a.attisdropped AND has_column_privilege('authenticated', a.attrelid, "
        "a.attnum, 'SELECT,INSERT,UPDATE,REFERENCES')").fetchall()
    assert not held


def test_the_service_role_keeps_every_credentials_statement(world):
    # services/gradescope/credentials.py, all of it as the service role.
    _as_service(world)
    rows, err = _try(world, f"SELECT auth_mode, cookies_encrypted, updated_at FROM gradescope_credentials "
                            f"WHERE user_id = '{A}'")
    assert err is None and len(rows) == 1
    rows, err = _try(world, f"UPDATE gradescope_credentials SET needs_reauth = true, "
                            f"last_sync_error = 'auth_failed' WHERE user_id = '{A}' RETURNING user_id")
    assert (err, len(rows)) == (None, 1)
    rows, err = _try(world,
                     f"INSERT INTO gradescope_credentials (user_id, auth_mode, cookies_encrypted) "
                     f"VALUES ('{B}', 'cookies', 'sealed') ON CONFLICT (user_id) DO UPDATE "
                     f"SET cookies_encrypted = EXCLUDED.cookies_encrypted RETURNING user_id")
    assert (err, len(rows)) == (None, 1)
    rows, err = _try(world, f"DELETE FROM gradescope_credentials WHERE user_id = '{A}' RETURNING user_id")
    assert (err, len(rows)) == (None, 1)


def test_a_students_token_cannot_call_apply_mastery_delta(world):
    for who in (A, B):
        _as(world, _api(who))
        _, err = _try(world, _DELTA, ("pnar-node-a", A))
        assert err == DENIED
    _as(world, _rt(A))
    _, err = _try(world, _DELTA, ("pnar-node-a", A))
    assert err == DENIED
    _as_owner(world)
    assert _one(world, "SELECT mastery_score AS s FROM graph_nodes WHERE id = 'pnar-node-a'")["s"] == 0.5


def test_the_mastery_journal_is_read_by_its_owner_and_written_by_the_server(world):
    _as(world, _api(A))
    _, err = _try(world, "INSERT INTO node_mastery_events (node_id, delta, reason) "
                         "VALUES ('pnar-node-a', 1.0, 'forged')")
    assert err == DENIED
    _as_service(world)
    rows, err = _try(world, "INSERT INTO node_mastery_events (id, node_id, delta, reason, event_type) "
                            "VALUES ('pnar-ev-1', 'pnar-node-a', 0.3, 'quiz', 'quiz_correct') RETURNING id")
    assert (err, len(rows)) == (None, 1)
    _as(world, _api(A))
    assert len(world.execute("SELECT 1 FROM node_mastery_events WHERE id = 'pnar-ev-1'").fetchall()) == 1
    _as(world, _api(B))
    assert len(world.execute("SELECT 1 FROM node_mastery_events WHERE id = 'pnar-ev-1'").fetchall()) == 0


# What services/quiz/generation.py writes when it creates an attempt.
_ATTEMPT = ("INSERT INTO quiz_attempts (id, user_id, concept_node_id, difficulty, questions_json, "
            "exam_days_away{cols}) VALUES ('pnar-quiz-x', '{u}', 'pnar-node-a', 'medium', "
            "'\"sealed\"', 3{vals}) RETURNING id")


def test_a_student_creates_reads_and_deletes_an_attempt_but_never_scores_it(world):
    _as(world, _api(A))
    rows, err = _try(world, _ATTEMPT.format(u=A, cols="", vals=""))
    assert (err, len(rows)) == (None, 1)
    rows, err = _try(world, "SELECT id, score, total, completed_at, abandoned_at, questions_json, "
                            "answers_json, mastery_before, mastery_after FROM quiz_attempts "
                            "WHERE id IN ('pnar-quiz-a', 'pnar-quiz-x')")
    assert err is None and len(rows) == 2
    for change in (
        "score = 5, total = 5",
        "completed_at = now()",
        "abandoned_at = now()",
        "answers_json = '[]'",
        "mastery_before = 0.1, mastery_after = 1.0",
        "questions_json = '[]'",
        "created_at = now()",
    ):
        _, err = _try(world, f"UPDATE quiz_attempts SET {change} WHERE id = 'pnar-quiz-a' RETURNING id")
        assert err == DENIED, change
    rows, err = _try(world, "DELETE FROM quiz_attempts WHERE id = 'pnar-quiz-x' RETURNING id")
    assert (err, len(rows)) == (None, 1)
    assert not world.execute(
        "SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'quiz_attempts' "
        "AND cmd = 'UPDATE'").fetchall()


@pytest.mark.parametrize(("cols", "vals"), [
    (", score, total", ", 5, 5"),
    (", completed_at", ", now()"),
    (", abandoned_at", ", now()"),
    (", answers_json", ", '[]'"),
    (", mastery_before, mastery_after", ", 0.0, 1.0"),
])
def test_a_student_cannot_insert_an_attempt_that_is_already_scored(world, cols, vals):
    _as(world, _api(A))
    _, err = _try(world, _ATTEMPT.format(u=A, cols=cols, vals=vals))
    assert err == DENIED
    # Still nobody else's attempt, and still only on the student's own node.
    _as(world, _api(B))
    _, err = _try(world, _ATTEMPT.format(u=A, cols="", vals=""))
    assert err == DENIED
    _, err = _try(world, _ATTEMPT.format(u=B, cols="", vals=""))     # B's attempt on A's node
    assert err == DENIED


def test_the_service_role_claims_scores_and_discards_an_attempt(world):
    # services/quiz/submission.py and attempts.py: every UPDATE as the service
    # role, pinned to the owner in its filter.
    _as_service(world)
    mine = f"id = 'pnar-quiz-a' AND user_id = '{A}'"
    for stmt in (
        f"UPDATE quiz_attempts SET completed_at = now() WHERE {mine} AND completed_at IS NULL "
        f"AND abandoned_at IS NULL RETURNING id",
        f"UPDATE quiz_attempts SET score = 3, total = 5, answers_json = '\"sealed\"' WHERE {mine} RETURNING id",
        f"UPDATE quiz_attempts SET mastery_before = 0.5, mastery_after = 0.6 WHERE {mine} RETURNING id",
    ):
        rows, err = _try(world, stmt)
        assert (err, len(rows)) == (None, 1), stmt
    # The owner pin is the fence now: the same statement for another student's id moves nothing.
    rows, err = _try(world, f"UPDATE quiz_attempts SET score = 0 WHERE id = 'pnar-quiz-a' "
                            f"AND user_id = '{B}' RETURNING id")
    assert (rows, err) == ([], None)
    world.execute(_ATTEMPT.format(u=A, cols="", vals=""))
    rows, err = _try(world, f"UPDATE quiz_attempts SET abandoned_at = now() WHERE id = 'pnar-quiz-x' "
                            f"AND user_id = '{A}' AND completed_at IS NULL AND abandoned_at IS NULL RETURNING id")
    assert (err, len(rows)) == (None, 1)


def test_the_attempt_insert_grant_is_the_list_the_code_checks(db_conn):
    # services/quiz/attempts.py refuses a row naming any other column before it
    # reaches PostgREST; the two lists must be one.
    from services.quiz.attempts import ATTEMPT_INSERT_COLUMNS

    granted = {r["attname"] for r in db_conn.execute(
        "SELECT a.attname FROM pg_attribute a WHERE a.attrelid = 'public.quiz_attempts'::regclass "
        "AND a.attnum > 0 AND NOT a.attisdropped "
        "AND has_column_privilege('authenticated', a.attrelid, a.attnum, 'INSERT')").fetchall()}
    assert granted == set(ATTEMPT_INSERT_COLUMNS)


def _section_5_block() -> str:
    sql = MIGRATION.read_text(encoding="utf-8")
    m = re.search(r"^DO \$\$\nDECLARE\n    -- THE GUARD\..*?^END \$\$;", sql, re.DOTALL | re.MULTILINE)
    assert m, "section 5's guarded block was not found in the migration"
    return m.group(0)


_SECTION_5_PRIVILEGES = [
    ("table", "public.gradescope_credentials", "SELECT"),
    ("table", "public.gradescope_credentials", "UPDATE"),
    ("table", "public.node_mastery_events", "INSERT"),
    ("table", "public.quiz_attempts", "UPDATE"),
    ("table", "public.quiz_attempts", "INSERT"),
    ("function", "public.apply_mastery_delta(text, text, double precision, double precision, "
                 "double precision, double precision)", "EXECUTE"),
]


def _held(conn) -> list[bool]:
    return [
        conn.execute(f"SELECT has_{kind}_privilege('authenticated', %s, %s) AS ok",
                     (name, priv)).fetchone()["ok"]
        for kind, name, priv in _SECTION_5_PRIVILEGES
    ]


def _regrant(conn) -> None:
    """Put back what section 5 took, as on a database it has not reached."""
    conn.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON public.gradescope_credentials TO authenticated")
    conn.execute("GRANT INSERT ON public.node_mastery_events TO authenticated")
    conn.execute("GRANT INSERT, UPDATE ON public.quiz_attempts TO authenticated")
    conn.execute(f"GRANT EXECUTE ON FUNCTION {_SECTION_5_PRIVILEGES[-1][1]} TO authenticated")


@pytest.mark.parametrize("configure", [
    "INSERT INTO feature_flags (key, default_variant) VALUES ('db_user_scope', 'enforce') "
    "ON CONFLICT (key) DO UPDATE SET default_variant = 'enforce'",
    "INSERT INTO feature_flags (key, default_variant, rollout_percent, rollout_variant) "
    "VALUES ('db_user_scope', 'off', 5, 'enforce') ON CONFLICT (key) DO UPDATE "
    "SET default_variant = 'off', rollout_percent = 5, rollout_variant = 'enforce'",
    "INSERT INTO feature_flags (key, default_variant) VALUES ('db_user_scope', 'shadow') "
    "ON CONFLICT (key) DO UPDATE SET default_variant = 'shadow', rollout_percent = 0; "
    f"INSERT INTO feature_flag_targets (flag_key, target_type, target_id, variant) "
    f"VALUES ('db_user_scope', 'user', '{A}', 'enforce')",
], ids=["default", "rollout", "one_user"])
def test_section_5_changes_nothing_where_enforce_is_configured(world, configure):
    # The previous release reads credentials, moves mastery and scores a quiz
    # under the student's token. Where any request can run under `enforce`,
    # the revokes wait for a follow-up migration.
    _as_owner(world)
    _regrant(world)
    assert all(_held(world))
    for stmt in configure.split("; "):
        world.execute(stmt)
    world.execute(_section_5_block())
    assert all(_held(world)), "section 5 revoked under a stored enforce configuration"


@pytest.mark.parametrize("configure", [
    None,
    "INSERT INTO feature_flags (key, default_variant) VALUES ('db_user_scope', 'shadow') "
    "ON CONFLICT (key) DO UPDATE SET default_variant = 'shadow', rollout_percent = 0, rollout_variant = NULL",
    # A rollout variant with no rollout, and another flag's enforce-named rule, are not `enforce`.
    "INSERT INTO feature_flags (key, default_variant, rollout_percent, rollout_variant) "
    "VALUES ('db_user_scope', 'off', 0, 'enforce') ON CONFLICT (key) DO UPDATE "
    "SET default_variant = 'off', rollout_percent = 0, rollout_variant = 'enforce'",
], ids=["no_row", "shadow", "rollout_at_zero"])
def test_section_5_applies_where_no_request_can_run_under_enforce(world, configure):
    _as_owner(world)
    _regrant(world)
    world.execute("DELETE FROM feature_flag_targets WHERE flag_key = 'db_user_scope'")
    world.execute("DELETE FROM feature_flags WHERE key = 'db_user_scope'")
    if configure:
        world.execute(configure)
    world.execute(_section_5_block())
    assert _held(world) == [False, False, False, False, False, False]
    # INSERT on quiz_attempts is column-level afterwards, and the block is
    # safe to run again (the follow-up migration repeats it).
    world.execute(_section_5_block())
    _as(world, _api(A))
    rows, err = _try(world, _ATTEMPT.format(u=A, cols="", vals=""))
    assert (err, len(rows)) == (None, 1)
