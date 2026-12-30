"""Cross-user behaviour of the RLS step-2b policies under the step-2c grants.

Pins 20261108094129_rls_policies.sql + 20261108094130_rls_authenticated_grants.sql
(Trov #115, docs/security/rls-step2-plan.md §1, §5, §6) at the database level,
the way PostgREST will run a user-scoped request once the `db_user_scope` flag
mints tokens: `SET LOCAL ROLE authenticated` plus `request.jwt.claims` set with
`set_config(..., is_local => true)`.

Every test seeds its own `rlsp-*` rows as `postgres` (the table owner, which
bypasses RLS) inside one transaction that is always rolled back, so nothing
here depends on, or leaves behind, seed data. The catalog grant/coverage
checks live in test_rls_lockdown_db.py; this module is the "A cannot see B"
half: a sample of every bucket, the shared-table rules, the two RPCs
authenticated may call, and tokens with the wrong issuer.

The last section pins the 2026-12 schema-audit hardening
(20261203101453_schema_hardening_security.sql and
20261203101852_schema_hardening_owned_references.sql): each gap the audit
found is attempted as a student and refused, the legitimate write next to it
still works, and the service role is unaffected.
"""
import json

import psycopg
import pytest

from tests.integration.test_rls_lockdown_db import AUTHENTICATED_TABLE_GRANTS

pytestmark = pytest.mark.integration

A, B, C = "rlsp-user-a", "rlsp-user-b", "rlsp-user-c"

# Plan §1.2–§1.6. Every public table must be in exactly one bucket; a table in
# none means a migration added it without deciding who may read it. Mirrors
# docs/security/rls-step2/gen_policies.py::BUCKETS.
BUCKETS: dict[str, frozenset[str]] = {
    "A_owned": frozenset({
        "users", "user_profiles", "user_settings", "oauth_tokens",
        "enrollments", "documents", "notes", "flashcards", "sessions", "quiz_attempts",
        "quiz_context", "study_guides", "graph_nodes", "graph_edges", "feedback",
        "issue_reports", "user_achievements", "user_cosmetics", "user_roles", "xp_events",
        "friend_requests", "friendships",
        "flashcard_sets",  # 20261112060028_flashcard_sets.sql
        "document_folders",  # 20261125062932_library_folders.sql
        "document_notes",  # 20261125065039_document_notes.sql
        "clov_chats",  # *_clov_chats.sql
        "tutor_artifacts",  # 20261130225430_tutor_artifacts.sql
        "course_concept_exclusions",  # 20261126060659_course_concept_exclusions.sql
    }),
    "B_via_parent": frozenset({
        "messages", "node_mastery_events", "note_concepts", "quiz_responses",
        "gradebook_categories", "assignments", "gradescope_course_links", "topic_checklists",
        "topic_checklist_progress",
    }),
    "C_shared": frozenset({
        "rooms", "room_members", "room_bans", "room_messages", "room_reactions",
        "room_activity", "room_summaries", "offering_concept_stats", "offering_summary",
        "course_chunks", "course_chunk_contributors",
    }),
    "D_catalog": frozenset({
        "schools", "terms", "courses", "course_offerings", "achievements",
        "achievement_triggers", "achievement_cosmetics", "cosmetics", "roles",
        "role_cosmetics", "growth_stages", "xp_rules",
    }),
    "E_service_only": frozenset({
        "events", "llm_usage", "feature_flags", "feature_flag_targets", "admin_audit_log",
        "email_broadcasts", "email_sends", "email_suppressions", "newsletter_emails",
        "job_applications", "encryption_key_check", "schema_migrations",
        # #1087: kept originals and their takedown blocklist (20261214235250),
        # and the embedding cache (20261214234902): backend only.
        "document_blobs", "document_blob_blocks", "embedding_cache",
        "llm_budgets",
        "ai_tiers", "user_ai_plans",  # 20261207205241_ai_plans.sql
        "promo_cards", "promo_card_claims",  # 20261210224323_promo_cards.sql
        "admin_passkeys", "admin_passkey_challenges",  # 20261211111855_admin_passkeys.sql
        # 20261212223706_mcp_connect.sql: OAuth clients, grants, tokens and codes
        # are read and written only by the backend (services/mcp/).
        "mcp_clients", "mcp_connections", "mcp_tokens", "mcp_auth_codes",
        "journal_articles",  # 20261210040046_journal_articles.sql (public reads go through the backend)
        "rate_limit_hits", "feature_flags_version",  # #117
        "app_leases",  # #117 wave 3 (stateless_locks)
        "tutor_pending_sessions",  # #117 stateless_tutor_sessions
        # Quiz v2 (docs/design/quiz-v2.md §3): the student's quizzes are
        # read and written only by the backend, as quiz_attempts is.
        "quiz_v2_sessions", "quiz_v2_items", "quiz_v2_item_responses",
        "quiz_v2_item_events", "quiz_v2_source_sets", "quiz_v2_blueprints",
        # §3.5b: a chunk profile describes a chunk, so it inherits that
        # chunk's privacy — a profile of a withdrawn chunk would be a
        # description of material its uploader revoked (#629/#630).
        "chunk_profiles",
        "legal_acceptances",  # onboarding: Terms / Privacy versions accepted
        "email_alert_suppressions",  # #890 ops-alert unsubscribes
        # The learning loop (spec §13 A148, 20261109032302_learning_loop_rls.sql):
        "learner_state", "check_items", "check_item_draft_failures", "ai_tutor_daily_calls",
        "misconceptions", "posttest_poses", "learning_reveals", "quiz_evidence_claims",
        "checklist_budget_accounts", "checklist_budget_reservations",
        "learning_evidence_operations", "check_item_reports", "check_item_reviews",
        "learning_evidence_voids", "misconception_attempts", "check_item_audits",
        "posttest_skips", "learning_prequestions", "learning_self_explanations",
        "auth_handoff_consumptions",  # sec2 M2: single-use OAuth handoffs
        "plans", "plan_sessions",  # 20261205204901_tutor_plans.sql (the loop's idiom)
        # 20261203211919 (schema audit L5, L2): closed to authenticated.
        "gradescope_credentials", "course_chunk_sources",
    }),
}


def _api(sub: str) -> dict:
    """Claims of a token the backend will mint (plan §2.1)."""
    return {"iss": "sapling-api", "sub": sub, "role": "authenticated", "aud": "authenticated"}


# Tokens PostgREST would accept as `authenticated` but that must resolve to no
# user: a Supabase Auth (GoTrue) signup, the local demo issuer, the step-2e
# realtime token, and a token with no issuer. All but the first carry A's id.
FOREIGN_TOKENS = {
    "gotrue_signup": {
        "iss": "http://127.0.0.1:54321/auth/v1", "sub": "00000000-0000-0000-0000-000000000001",
        "role": "authenticated", "aud": "authenticated", "email": "stranger@example.com",
    },
    "supabase_demo_iss_with_a_sub": {"iss": "supabase-demo", "sub": A, "role": "authenticated"},
    "realtime_token_with_a_sub": {"iss": "sapling-realtime", "sub": A, "role": "authenticated"},
    "no_iss_with_a_sub": {"sub": A, "role": "authenticated"},
    "no_claims": None,
}

_SEED = [
    "INSERT INTO schools (id, name, slug) VALUES ('rlsp-school', 'RLS probe', 'rlsp-school')",
    "INSERT INTO courses (id, school_id, course_code, course_name) "
    "VALUES ('rlsp-course', 'rlsp-school', 'RLSP101', 'RLS probe')",
    "INSERT INTO terms (id, term, year, label, start_date, end_date, sort_key) "
    "VALUES ('rlsp-term', 'Fall', 2099, 'RLS probe Fall 2099', '2099-09-01', '2099-12-20', 2099999)",
    "INSERT INTO course_offerings (id, course_id, term_id, section) VALUES "
    "('rlsp-off-1', 'rlsp-course', 'rlsp-term', 'rlsp-1'), "
    "('rlsp-off-2', 'rlsp-course', 'rlsp-term', 'rlsp-2')",
    f"INSERT INTO users (id, email) VALUES ('{A}', 'rlsp-a@example.com'), "
    f"('{B}', 'rlsp-b@example.com'), ('{C}', 'rlsp-c@example.com')",
    # A and B are classmates in offering 1; nobody here is in offering 2.
    f"INSERT INTO enrollments (id, user_id, offering_id) VALUES "
    f"('rlsp-enr-a', '{A}', 'rlsp-off-1'), ('rlsp-enr-b', '{B}', 'rlsp-off-1')",
    f"INSERT INTO notes (id, user_id, offering_id, title, body) VALUES "
    f"('rlsp-note-a', '{A}', 'rlsp-off-1', 't', 'b'), ('rlsp-note-b', '{B}', 'rlsp-off-1', 't', 'b')",
    "INSERT INTO gradebook_categories (id, enrollment_id, name, weight) "
    "VALUES ('rlsp-gb-a', 'rlsp-enr-a', 'HW', 1)",
    f"INSERT INTO sessions (id, user_id, mode, topic) VALUES ('rlsp-sess-a', '{A}', 'socratic', 't')",
    f"INSERT INTO flashcard_sets (id, user_id, course_id, name, concepts) "
    f"VALUES ('rlsp-fset-a', '{A}', 'rlsp-course', 'set', '[\"limits\"]')",
    f"INSERT INTO document_folders (id, user_id, course_id, name) "
    f"VALUES ('rlsp-folder-a', '{A}', 'rlsp-course', 'folder')",
    "INSERT INTO messages (id, session_id, role, content) VALUES ('rlsp-msg-a', 'rlsp-sess-a', 'user', 'hi')",
    f"INSERT INTO tutor_artifacts (id, user_id, course_id, session_id, kind, title, topic, content) "
    f"VALUES ('rlsp-art-a', '{A}', 'rlsp-course', 'rlsp-sess-a', 'sheet', 't', 'p', 'c')",
    f"INSERT INTO course_concept_exclusions (id, user_id, course_id, concept_key) "
    f"VALUES ('rlsp-cx-a', '{A}', 'rlsp-course', 'limits')",
    f"INSERT INTO graph_nodes (id, user_id, course_id, concept_name, mastery_score) "
    f"VALUES ('rlsp-node-a', '{A}', 'rlsp-course', 'limits', 0.5)",
    f"INSERT INTO documents (id, user_id, offering_id, file_name, category) VALUES "
    f"('rlsp-doc-a', '{A}', 'rlsp-off-1', 'a.pdf', 'other'), "
    f"('rlsp-doc-b', '{B}', 'rlsp-off-1', 'b.pdf', 'other')",
    f"INSERT INTO document_notes (document_id, user_id, title, content) "
    f"VALUES ('rlsp-doc-a', '{A}', 't', 'c')",
    f"INSERT INTO clov_chats (id, user_id, title, turns) VALUES ('rlsp-chat-a', '{A}', 't', 'c')",
    f"INSERT INTO rooms (id, name, invite_code, created_by, owner_id, is_public) VALUES "
    f"('rlsp-room-priv', 'private', 'RLSP-X1', '{A}', '{A}', false), "
    f"('rlsp-room-pub', 'public', 'RLSP-X2', '{A}', '{A}', true)",
    f"INSERT INTO room_members (room_id, user_id) VALUES "
    f"('rlsp-room-priv', '{A}'), ('rlsp-room-pub', '{A}')",
    f"INSERT INTO room_bans (room_id, user_id, banned_by) VALUES ('rlsp-room-pub', '{C}', '{A}')",
    "INSERT INTO room_summaries (room_id, summary, member_hash) VALUES ('rlsp-room-priv', 's', 'h')",
    "INSERT INTO offering_concept_stats (id, offering_id, concept_name) VALUES "
    "('rlsp-ocs-1', 'rlsp-off-1', 'limits'), ('rlsp-ocs-2', 'rlsp-off-2', 'limits')",
    f"INSERT INTO friend_requests (from_user_id, to_user_id) VALUES ('{A}', '{C}')",  # id is a uuid
    "INSERT INTO events (id, event_type, category) VALUES ('rlsp-event', 'rlsp.probe', 'system')",
]


def _seed_chunks(conn) -> None:
    dim = conn.execute(
        "SELECT atttypmod AS d FROM pg_attribute "
        "WHERE attrelid = 'public.course_chunks'::regclass AND attname = 'embedding'"
    ).fetchone()["d"]
    conn.execute(
        f"""INSERT INTO course_chunks (id, course_id, uploader_id, chunk_text, visibility,
                                       category, embedding)
            VALUES ('rlsp-cc-priv', 'rlsp-course', '{A}', 'x', 'private', 'lecture_notes',
                    array_fill(0.1::real, ARRAY[{dim}])::vector),
                   ('rlsp-cc-shared', 'rlsp-course', '{A}', 'y', 'shared', 'lecture_notes',
                    array_fill(0.1::real, ARRAY[{dim}])::vector)"""
    )


@pytest.fixture
def world(db_conn):
    """The rlsp-* rows, inside one transaction that is always rolled back."""
    have = {r["rolname"] for r in db_conn.execute(
        "SELECT rolname FROM pg_roles WHERE rolname IN ('authenticated', 'anon')").fetchall()}
    if "authenticated" not in have:
        pytest.fail("no authenticated role; is this Supabase?")
    with db_conn.transaction() as tx:
        for stmt in _SEED:
            db_conn.execute(stmt)
        _seed_chunks(db_conn)
        yield db_conn
        raise psycopg.Rollback(tx)


def _as(conn, claims) -> None:
    """Become `authenticated` with these JWT claims, as PostgREST does per request."""
    conn.execute("SET LOCAL ROLE authenticated")
    conn.execute(
        "SELECT set_config('request.jwt.claims', %s, true)",
        ("" if claims is None else json.dumps(claims),),
    )


def _as_owner(conn) -> None:
    conn.execute("RESET ROLE")
    conn.execute("SELECT set_config('request.jwt.claims', '', true)")


def _count(conn, table: str, where: str = "true") -> int:
    return conn.execute(f"SELECT count(*) AS n FROM public.{table} WHERE {where}").fetchone()["n"]


def _try(conn, sql: str, params=None) -> tuple[list, str | None]:
    """Run one statement in a savepoint: (rows, None) on success, ([], SQLSTATE) on error."""
    try:
        with conn.transaction():
            cur = conn.execute(sql, params)
            rows = cur.fetchall() if cur.description else []
    except psycopg.Error as e:
        return [], e.sqlstate
    return rows, None


DENIED = "42501"  # insufficient_privilege: missing grant OR an RLS WITH CHECK violation


# ── Inventory ───────────────────────────────────────────────────────────────

def test_every_public_table_is_in_exactly_one_bucket(db_conn):
    live = {r["tablename"] for r in db_conn.execute(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public'").fetchall()}
    names = [t for ts in BUCKETS.values() for t in ts]
    assert len(names) == len(set(names)), "a table is in two buckets"
    unbucketed = sorted(live - set(names))
    assert not unbucketed, (
        f"tables in no RLS bucket: {unbucketed}. Decide who may read them (plan §1), add "
        "policies + grants in a migration, and list them in BUCKETS and "
        "test_rls_lockdown_db.AUTHENTICATED_TABLE_GRANTS (or bucket E if service-only)."
    )
    assert not sorted(set(names) - live), f"bucketed tables missing: {sorted(set(names) - live)}"
    # The grant map covers exactly buckets A–D (room_messages included since
    # step 2e: 20261109073255_room_messages_rls_enable.sql).
    granted = set(AUTHENTICATED_TABLE_GRANTS)
    assert granted == set().union(*(BUCKETS[b] for b in BUCKETS if b != "E_service_only"))


# ── Buckets A and B: own rows only ─────────────────────────────────────────

# table -> predicate selecting one of A's rows (bucket A direct, bucket B via parent)
A_ROWS = {
    "users": f"id = '{A}'",
    "notes": "id = 'rlsp-note-a'",
    "documents": "id = 'rlsp-doc-a'",
    "sessions": "id = 'rlsp-sess-a'",
    "flashcard_sets": "id = 'rlsp-fset-a'",
    "document_folders": "id = 'rlsp-folder-a'",
    "document_notes": "document_id = 'rlsp-doc-a'",
    "clov_chats": "id = 'rlsp-chat-a'",
    "tutor_artifacts": "id = 'rlsp-art-a'",
    "course_concept_exclusions": "id = 'rlsp-cx-a'",
    "graph_nodes": "id = 'rlsp-node-a'",
    "enrollments": "id = 'rlsp-enr-a'",
    "messages": "id = 'rlsp-msg-a'",
    "gradebook_categories": "id = 'rlsp-gb-a'",
}


@pytest.mark.parametrize("table", sorted(A_ROWS))
def test_owner_sees_own_row_and_classmate_does_not(world, table):
    _as(world, _api(A))
    assert _count(world, table, A_ROWS[table]) == 1, f"A cannot read own {table}"
    _as(world, _api(B))
    assert _count(world, table, A_ROWS[table]) == 0, f"B can read A's {table}"


def test_classmate_sees_own_rows(world):
    _as(world, _api(B))
    assert _count(world, "notes", "id LIKE 'rlsp-%'") == 1
    assert _count(world, "documents", "id LIKE 'rlsp-%'") == 1
    assert _count(world, "enrollments", "id LIKE 'rlsp-%'") == 1
    assert _count(world, "users", "id LIKE 'rlsp-%'") == 1


def test_cross_user_writes_are_refused(world):
    _as(world, _api(B))
    # INSERT on another student's behalf: WITH CHECK fails.
    _, err = _try(world, f"INSERT INTO notes (id, user_id, offering_id) VALUES ('rlsp-x', '{A}', 'rlsp-off-1')")
    assert err == DENIED
    # Gradebook row under A's enrollment (bucket B via owns_enrollment()).
    _, err = _try(world, "INSERT INTO gradebook_categories (id, enrollment_id, name, weight) "
                         "VALUES ('rlsp-gx', 'rlsp-enr-a', 'x', 1)")
    assert err == DENIED
    # A message in A's tutor session (bucket B via sessions).
    _, err = _try(world, "INSERT INTO messages (id, session_id, role, content) "
                         "VALUES ('rlsp-mx', 'rlsp-sess-a', 'user', 'x')")
    assert err == DENIED
    # UPDATE / DELETE of A's rows: USING hides them, so nothing is touched.
    rows, err = _try(world, "UPDATE notes SET title = 'pwned' WHERE id = 'rlsp-note-a' RETURNING id")
    assert (rows, err) == ([], None)
    rows, err = _try(world, "DELETE FROM documents WHERE id = 'rlsp-doc-a' RETURNING id")
    assert (rows, err) == ([], None)
    # Re-owning B's own note to A fails WITH CHECK.
    _, err = _try(world, f"UPDATE notes SET user_id = '{A}' WHERE id = 'rlsp-note-b'")
    assert err == DENIED
    _as_owner(world)
    assert world.execute("SELECT title FROM notes WHERE id = 'rlsp-note-a'").fetchone()["title"] == "t"
    assert _count(world, "documents", "id = 'rlsp-doc-a'") == 1


def test_own_writes_work_and_return_their_row(world):
    # PostgREST writes with `Prefer: return=representation`, so every own
    # write must also pass the SELECT policy (RETURNING).
    _as(world, _api(B))
    rows, err = _try(world, f"INSERT INTO notes (id, user_id, offering_id) "
                            f"VALUES ('rlsp-note-b2', '{B}', 'rlsp-off-1') RETURNING id")
    assert (err, len(rows)) == (None, 1)
    rows, err = _try(world, "INSERT INTO gradebook_categories (id, enrollment_id, name, weight) "
                            "VALUES ('rlsp-gb-b', 'rlsp-enr-b', 'HW', 1) RETURNING id")
    assert (err, len(rows)) == (None, 1)
    rows, err = _try(world, "UPDATE documents SET file_name = 'renamed.pdf' "
                            "WHERE id = 'rlsp-doc-b' RETURNING id")
    assert (err, len(rows)) == (None, 1)


def test_documents_index_columns_are_not_user_writable(world):
    # Column grant (plan §6.3 #5): the index_* lease belongs to document_indexing.
    _as(world, _api(B))
    _, err = _try(world, "UPDATE documents SET index_status = 'indexed' WHERE id = 'rlsp-doc-b'")
    assert err == DENIED
    _, err = _try(world, "UPDATE documents SET user_id = user_id WHERE id = 'rlsp-doc-b'")
    assert err == DENIED


def test_service_only_tables_are_denied_outright(world):
    _as(world, _api(A))
    for table in ("events", "llm_usage", "feature_flags", "schema_migrations"):
        _, err = _try(world, f"SELECT 1 FROM public.{table} LIMIT 1")
        assert err == DENIED, f"authenticated can query service-only {table}"


# ── Bucket C: shared tables ────────────────────────────────────────────────

def test_rooms_public_visible_private_members_only(world):
    _as(world, _api(B))
    visible = {r["id"] for r in world.execute("SELECT id FROM rooms WHERE id LIKE 'rlsp-%'").fetchall()}
    assert visible == {"rlsp-room-pub"}
    assert _count(world, "room_members", "room_id LIKE 'rlsp-%'") == 0
    assert _count(world, "room_summaries", "room_id LIKE 'rlsp-%'") == 0
    _as(world, _api(A))
    assert _count(world, "rooms", "id LIKE 'rlsp-%'") == 2
    assert _count(world, "room_members", "room_id LIKE 'rlsp-%'") == 2
    assert _count(world, "room_summaries", "room_id = 'rlsp-room-priv'") == 1


def test_room_joins(world):
    _as(world, _api(B))
    # Public room: allowed, and the join returns its own row (representation).
    rows, err = _try(world, f"INSERT INTO room_members (room_id, user_id) "
                            f"VALUES ('rlsp-room-pub', '{B}') RETURNING room_id")
    assert (err, len(rows)) == (None, 1)
    assert _count(world, "room_members", "room_id = 'rlsp-room-pub'") == 2  # now a co-member
    # Private room B does not own: refused (invite-code join is service-side).
    _, err = _try(world, f"INSERT INTO room_members (room_id, user_id) VALUES ('rlsp-room-priv', '{B}')")
    assert err == DENIED
    # Adding someone else: refused.
    _, err = _try(world, f"INSERT INTO room_members (room_id, user_id) VALUES ('rlsp-room-pub', '{C}')")
    assert err == DENIED
    # Banned user: refused even for a public room.
    _as(world, _api(C))
    _, err = _try(world, f"INSERT INTO room_members (room_id, user_id) VALUES ('rlsp-room-pub', '{C}')")
    assert err == DENIED
    assert _count(world, "room_bans", "room_id LIKE 'rlsp-%'") == 1  # sees own ban


def test_owner_creates_and_joins_a_private_room_with_returning(world):
    # The two own-row fixes over the plan's draft: the owner sees a private room
    # before being a member, and a joiner sees their own membership row.
    _as(world, _api(B))
    rows, err = _try(world, f"INSERT INTO rooms (id, name, invite_code, created_by, owner_id, is_public) "
                            f"VALUES ('rlsp-room-b', 'mine', 'RLSP-X3', '{B}', '{B}', false) RETURNING id")
    assert (err, len(rows)) == (None, 1)
    rows, err = _try(world, f"INSERT INTO room_members (room_id, user_id) "
                            f"VALUES ('rlsp-room-b', '{B}') RETURNING room_id")
    assert (err, len(rows)) == (None, 1)
    # Creating a room in someone else's name: refused.
    _, err = _try(world, f"INSERT INTO rooms (id, name, invite_code, created_by, owner_id) "
                         f"VALUES ('rlsp-room-x', 'x', 'RLSP-X4', '{A}', '{A}')")
    assert err == DENIED


def test_class_stats_only_for_offerings_you_are_enrolled_in(world):
    _as(world, _api(B))
    seen = {r["id"] for r in world.execute(
        "SELECT id FROM offering_concept_stats WHERE id LIKE 'rlsp-%'").fetchall()}
    assert seen == {"rlsp-ocs-1"}
    _as(world, _api(C))  # enrolled nowhere
    assert _count(world, "offering_concept_stats", "id LIKE 'rlsp-%'") == 0


def test_course_chunks_shared_or_own(world):
    _as(world, _api(B))
    assert {r["id"] for r in world.execute(
        "SELECT id FROM course_chunks WHERE id LIKE 'rlsp-%'").fetchall()} == {"rlsp-cc-shared"}
    _as(world, _api(A))
    assert _count(world, "course_chunks", "id LIKE 'rlsp-%'") == 2


def _match(conn, reader: str | None) -> set[str]:
    # Exact scan: an ANN index can legitimately drop rows from a tiny probe set.
    conn.execute("SET LOCAL enable_indexscan = off")
    conn.execute("SET LOCAL enable_bitmapscan = off")
    dim = conn.execute(
        "SELECT atttypmod AS d FROM pg_attribute "
        "WHERE attrelid = 'public.course_chunks'::regclass AND attname = 'embedding'"
    ).fetchone()["d"]
    rows = conn.execute(
        f"SELECT id FROM match_course_chunks(array_fill(0.1::real, ARRAY[{dim}])::vector, "
        "50, 'rlsp-course', %s)",
        (reader,),
    ).fetchall()
    return {r["id"] for r in rows}


def test_match_course_chunks_cannot_be_widened_by_naming_another_reader(world):
    # filter_user_id is a parameter the caller controls; under a user token RLS
    # still decides. B naming A as the reader gets only the shared chunk.
    _as(world, _api(B))
    assert _match(world, A) == {"rlsp-cc-shared"}
    _as(world, _api(A))
    assert _match(world, A) == {"rlsp-cc-priv", "rlsp-cc-shared"}


def test_match_course_chunks_serves_a_classmates_sourced_chunk_under_rls(world):
    """Under a user token `documents_select_own` hides a classmate's document,
    so the RPC's source checks (#758 live source, P4-02 same school) must not
    read `documents` as the caller (code review of #980). A's shared chunk,
    sourced from A's live document, reaches classmate B; it never reaches C,
    who is enrolled nowhere, even when C names B as the reader; and once A's
    document is deleted it reaches nobody else."""
    _as_owner(world)
    world.execute(
        "INSERT INTO course_chunk_sources (chunk_id, doc_id) VALUES ('rlsp-cc-shared', 'rlsp-doc-a')"
    )
    _as(world, _api(B))
    assert _match(world, B) == {"rlsp-cc-shared"}
    _as(world, _api(C))
    assert _match(world, C) == set()
    assert _match(world, B) == set()  # the JWT names the reader, not the parameter
    _as_owner(world)
    world.execute("UPDATE documents SET deleted_at = now() WHERE id = 'rlsp-doc-a'")
    _as(world, _api(B))
    assert _match(world, B) == set()


def test_apply_mastery_delta_is_the_servers_and_moves_only_the_named_owners_node(world):
    # 20261203211919 (audit L6): mastery is server-decided. No student's token
    # may call the function any more, on a classmate's node or on its own.
    for caller in (B, A):
        _as(world, _api(caller))
        rows, err = _try(world, "SELECT * FROM apply_mastery_delta('rlsp-node-a', %s, 0.3, 0.8, 0.5, 0.2)", (A,))
        assert (rows, err) == ([], DENIED), f"{caller} moved mastery under a student's token"
        # Nor by writing the column directly, the owner included.
        _, err = _try(world, "UPDATE graph_nodes SET mastery_score = 1.0 WHERE id = 'rlsp-node-a'")
        assert err == (DENIED if caller == A else None)      # B: no row is B's to update
    _as_owner(world)
    assert world.execute("SELECT mastery_score AS s FROM graph_nodes "
                         "WHERE id = 'rlsp-node-a'").fetchone()["s"] == 0.5
    # The backend (services/graph_service.py, as the service role) names the
    # owner: a node that is not theirs is left alone, their own one moves.
    world.execute("SET LOCAL ROLE service_role")
    world.execute("SELECT set_config('request.jwt.claims', %s, true)",
                  (json.dumps({"iss": "supabase", "role": "service_role"}),))
    rows, err = _try(world, "SELECT * FROM apply_mastery_delta('rlsp-node-a', %s, 0.3, 0.8, 0.5, 0.2)", (B,))
    assert (rows, err) == ([], None)
    rows, err = _try(world, "SELECT * FROM apply_mastery_delta('rlsp-node-a', %s, 0.3, 0.8, 0.5, 0.2)", (A,))
    assert err is None and len(rows) == 1 and rows[0]["after_score"] == pytest.approx(0.8)


def test_friend_requests_visible_to_both_parties_only(world):
    a_to_c = f"from_user_id = '{A}' AND to_user_id = '{C}'"
    _as(world, _api(C))
    assert _count(world, "friend_requests", a_to_c) == 1
    _as(world, _api(A))
    assert _count(world, "friend_requests", a_to_c) == 1
    _as(world, _api(B))
    assert _count(world, "friend_requests", a_to_c) == 0
    # Sending a request as someone else: refused.
    _, err = _try(world, f"INSERT INTO friend_requests (from_user_id, to_user_id) "
                         f"VALUES ('{A}', '{B}')")
    assert err == DENIED


# ── Bucket D: catalog needs a backend token ────────────────────────────────

def test_catalog_readable_with_a_backend_token(world):
    _as(world, _api(C))
    assert _count(world, "courses", "id = 'rlsp-course'") == 1
    assert _count(world, "course_offerings", "id LIKE 'rlsp-%'") == 2


# ── Tokens the backend did not mint ────────────────────────────────────────

@pytest.mark.parametrize("token", sorted(FOREIGN_TOKENS))
def test_foreign_tokens_read_nothing_anywhere(world, token):
    # A Supabase Auth signup gets a real `authenticated` JWT on staging/prod
    # (signups are on). app_auth.uid() is NULL for it, so every granted table,
    # the catalog included, must read as empty: the whole table, not just
    # the rlsp rows.
    _as(world, FOREIGN_TOKENS[token])
    # room_messages is granted too since step 2e. The realtime token reads it
    # for A's rooms by design (chat_world below), but world seeds no messages,
    # so here every token, that one included, must still read zero rows.
    leaks = {}
    for table in sorted(AUTHENTICATED_TABLE_GRANTS):
        n = _count(world, table)
        if n:
            leaks[table] = n
    assert not leaks, f"{token} reads rows from: {leaks}"
    assert _match(world, A) == set()
    _, err = _try(world, f"INSERT INTO notes (id, user_id, offering_id) VALUES ('rlsp-y', '{A}', 'rlsp-off-1')")
    assert err == DENIED
    # Not callable under any student-role token since 20261203211919.
    rows, err = _try(world, "SELECT * FROM apply_mastery_delta('rlsp-node-a', %s, 0.3, 0.8, 0.5, 0.2)", (A,))
    assert (rows, err) == ([], DENIED)
    # And the two tables that migration closed are refused, not merely empty.
    for closed in ("gradescope_credentials", "course_chunk_sources"):
        _, err = _try(world, f"SELECT count(*) FROM {closed}")
        assert err == DENIED, closed


# ── Step 2e: room_messages under RLS, read through the Realtime bridge ──────
#
# 20261108210944_rls_room_messages_realtime.sql adds the member SELECT policy;
# 20261109073255_room_messages_rls_enable.sql turns RLS on, grants
# authenticated SELECT and revokes anon (enable sequence steps 4-5). These
# tests run against that migrated state, nothing is enabled here, the way
# Realtime's realtime.apply_rls evaluates the policy: SET LOCAL ROLE to the
# subscriber's role claim, then request.jwt.claims = the subscriber's JWT
# claims.

def _rt(sub: str) -> dict:
    """Claims of the browser Realtime token (db/user_jwt.py::mint_realtime)."""
    return {"iss": "sapling-realtime", "sub": sub, "role": "authenticated", "aud": "authenticated"}


@pytest.fixture
def chat_world(world):
    """world + messages in both rlsp rooms (A in both, B in the public one,
    C in neither). All rolled back with world. RLS on room_messages comes from
    the migrations, not from this fixture."""
    assert world.execute(
        "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.room_messages'::regclass"
    ).fetchone()["relrowsecurity"], "RLS is off on room_messages: 20261109073255 not applied?"
    world.execute(f"INSERT INTO room_members (room_id, user_id) VALUES ('rlsp-room-pub', '{B}')")
    world.execute(
        f"INSERT INTO room_messages (room_id, user_id, user_name, text) VALUES "
        f"('rlsp-room-priv', '{A}', 'A', 'priv-1'), ('rlsp-room-priv', '{A}', 'A', 'priv-2'), "
        f"('rlsp-room-pub', '{B}', 'B', 'pub-1')"
    )
    return world


def _rooms_read(conn) -> dict[str, int]:
    rows = conn.execute(
        "SELECT room_id, count(*) AS n FROM public.room_messages "
        "WHERE room_id LIKE 'rlsp-%' GROUP BY room_id"
    ).fetchall()
    return {r["room_id"]: r["n"] for r in rows}


def test_room_messages_realtime_token_reads_only_its_members_rooms(chat_world):
    _as(chat_world, _rt(A))
    assert _rooms_read(chat_world) == {"rlsp-room-priv": 2, "rlsp-room-pub": 1}
    _as(chat_world, _rt(B))
    assert _rooms_read(chat_world) == {"rlsp-room-pub": 1}
    _as(chat_world, _rt(C))
    assert _rooms_read(chat_world) == {}


def test_room_messages_backend_token_reads_its_members_rooms(chat_world):
    # The same policy admits a sapling-api member (a future user-scoped social
    # router); /api/social is service-scoped today.
    _as(chat_world, _api(A))
    assert _rooms_read(chat_world) == {"rlsp-room-priv": 2, "rlsp-room-pub": 1}
    _as(chat_world, _api(C))
    assert _rooms_read(chat_world) == {}


def test_room_messages_leaving_a_room_stops_the_feed(chat_world):
    # Realtime re-runs the policy per change, so a kicked or departed member
    # stops receiving the room the moment the membership row goes.
    chat_world.execute(f"DELETE FROM room_members WHERE room_id = 'rlsp-room-pub' AND user_id = '{B}'")
    _as(chat_world, _rt(B))
    assert _rooms_read(chat_world) == {}


@pytest.mark.parametrize(
    "token", sorted(k for k in FOREIGN_TOKENS if k != "realtime_token_with_a_sub"))
def test_room_messages_foreign_tokens_read_nothing(chat_world, token):
    # A GoTrue signup, the demo issuer and issuer-less tokens carrying A's id.
    _as(chat_world, FOREIGN_TOKENS[token])
    assert _count(chat_world, "room_messages") == 0


def test_room_messages_anon_reads_nothing(chat_world):
    if not chat_world.execute("SELECT 1 FROM pg_roles WHERE rolname = 'anon'").fetchone():
        pytest.skip("no anon role")
    chat_world.execute("SET LOCAL ROLE anon")
    _, err = _try(chat_world, "SELECT 1 FROM public.room_messages LIMIT 1")
    assert err == DENIED


def test_room_messages_realtime_token_cannot_write(chat_world):
    _as(chat_world, _rt(A))
    _, err = _try(chat_world, f"INSERT INTO room_messages (room_id, user_id, user_name, text) "
                              f"VALUES ('rlsp-room-priv', '{A}', 'A', 'x')")
    assert err == DENIED
    _, err = _try(chat_world, "UPDATE room_messages SET text = 'pwned' WHERE room_id = 'rlsp-room-priv'")
    assert err == DENIED
    _, err = _try(chat_world, "DELETE FROM room_messages WHERE room_id = 'rlsp-room-priv'")
    assert err == DENIED


# That the realtime token is no user anywhere ELSE (app_auth.uid() stays
# sapling-api only) is test_foreign_tokens_read_nothing_anywhere's
# `realtime_token_with_a_sub` case above.


# ── Schema hardening (audit 2026-12) ────────────────────────────────────────
#
# 20261203101453_schema_hardening_security.sql and
# 20261203101852_schema_hardening_owned_references.sql. `world` is one school;
# `two_schools` adds a second one teaching the same course code, with student D.

D = "rlsp-user-d"


def _as_service(conn) -> None:
    """Become the backend's service role (BYPASSRLS), as a service-key request does."""
    conn.execute("RESET ROLE")
    conn.execute("SET LOCAL ROLE service_role")
    conn.execute("SELECT set_config('request.jwt.claims', %s, true)",
                 (json.dumps({"iss": "supabase", "role": "service_role"}),))


@pytest.fixture
def two_schools(world):
    """world + a second school with the same course code. D is enrolled there
    and shares a chunk sourced from D's own document; A's shared chunk is
    sourced from A's document at the first school; one shared chunk has no
    source at all (catalog text)."""
    dim = world.execute(
        "SELECT atttypmod AS d FROM pg_attribute "
        "WHERE attrelid = 'public.course_chunks'::regclass AND attname = 'embedding'"
    ).fetchone()["d"]
    for stmt in (
        "INSERT INTO schools (id, name, slug) VALUES ('rlsp-school-2', 'RLS probe 2', 'rlsp-school-2')",
        "INSERT INTO courses (id, school_id, course_code, course_name) "
        "VALUES ('rlsp-course-2', 'rlsp-school-2', 'RLSP101', 'RLS probe, other school')",
        "INSERT INTO course_offerings (id, course_id, term_id, section) "
        "VALUES ('rlsp-off-s2', 'rlsp-course-2', 'rlsp-term', 'rlsp-1')",
        f"INSERT INTO users (id, email) VALUES ('{D}', 'rlsp-d@example.com')",
        f"INSERT INTO enrollments (id, user_id, offering_id) VALUES ('rlsp-enr-d', '{D}', 'rlsp-off-s2')",
        f"INSERT INTO documents (id, user_id, offering_id, file_name, category) "
        f"VALUES ('rlsp-doc-d', '{D}', 'rlsp-off-s2', 'd.pdf', 'other')",
        # Chunks are keyed on the course CODE string, which both schools share.
        f"""INSERT INTO course_chunks (id, course_id, uploader_id, chunk_text, visibility,
                                       category, embedding)
            VALUES ('rlsp-cc-d', 'rlsp-course', '{D}', 'z', 'shared', 'lecture_notes',
                    array_fill(0.1::real, ARRAY[{dim}])::vector),
                   ('rlsp-cc-catalog', 'rlsp-course', NULL, 'c', 'shared', 'catalog',
                    array_fill(0.1::real, ARRAY[{dim}])::vector)""",
        "INSERT INTO course_chunk_sources (chunk_id, doc_id) VALUES "
        "('rlsp-cc-shared', 'rlsp-doc-a'), ('rlsp-cc-priv', 'rlsp-doc-a'), ('rlsp-cc-d', 'rlsp-doc-d')",
    ):
        world.execute(stmt)
    return world


def _chunks(conn) -> set[str]:
    return {r["id"] for r in conn.execute(
        "SELECT id FROM course_chunks WHERE id LIKE 'rlsp-%'").fetchall()}


def test_course_chunks_direct_read_stays_inside_the_readers_school(two_schools):
    # Audit M2: the table policy served every school's shared rows; only the
    # RPC had the school scope. Now a direct read equals what the RPC returns.
    _as(two_schools, _api(B))                    # A's classmate, school 1
    assert _chunks(two_schools) == {"rlsp-cc-shared", "rlsp-cc-catalog"}
    # The source ledger named which document a readable chunk came from; it is
    # closed to a student's token since 20261203211919 (audit L2).
    _, err = _try(two_schools, "SELECT chunk_id FROM course_chunk_sources WHERE chunk_id LIKE 'rlsp-%'")
    assert err == DENIED
    _as(two_schools, _api(D))                    # school 2: own row + catalog
    assert _chunks(two_schools) == {"rlsp-cc-d", "rlsp-cc-catalog"}
    _as(two_schools, _api(A))                    # own private row is still A's
    assert _chunks(two_schools) == {"rlsp-cc-priv", "rlsp-cc-shared", "rlsp-cc-catalog"}
    _as(two_schools, _api(C))                    # enrolled nowhere: unsourced rows only
    assert _chunks(two_schools) == {"rlsp-cc-catalog"}
    # Who uploaded a chunk is no longer a student's to read or to filter on
    # (20261203211919, audit L2), so the coverage count quiz grounding makes
    # (services/grounding/passages.py::course_chunk_coverage) runs as the service
    # role. There its filter is the whole rule: the course code's shared rows
    # plus the student's own, the other school's shared row included, exactly
    # as with `db_user_scope` off.
    coverage = f"course_id = 'rlsp-course' AND (visibility = 'shared' OR uploader_id = '{B}')"
    _as(two_schools, _api(B))
    _, err = _try(two_schools, f"SELECT count(*) FROM course_chunks WHERE {coverage}")
    assert err == DENIED
    _, err = _try(two_schools, "SELECT uploader_id, doc_id, embedding FROM course_chunks")
    assert err == DENIED
    _as_service(two_schools)
    assert _count(two_schools, "course_chunks", coverage) == 3
    assert _chunks(two_schools) == {
        "rlsp-cc-priv", "rlsp-cc-shared", "rlsp-cc-d", "rlsp-cc-catalog"}


def test_match_course_chunks_takes_the_reader_from_the_token(two_schools):
    # Audit M1: a student naming a student at another school as filter_user_id
    # matched that school's rows through the "own rows" branch.
    _as(two_schools, _api(B))
    honest = _match(two_schools, B)
    assert honest == {"rlsp-cc-shared", "rlsp-cc-catalog"}
    for named in (D, A, C, None):
        assert _match(two_schools, named) == honest, f"naming {named} changed B's result"
    _as(two_schools, _api(D))
    assert _match(two_schools, D) == {"rlsp-cc-d", "rlsp-cc-catalog"}
    assert _match(two_schools, A) == {"rlsp-cc-d", "rlsp-cc-catalog"}
    # The browser-held Realtime token is no reader at all.
    _as(two_schools, _rt(D))
    assert _match(two_schools, D) == set()


def test_match_course_chunks_believes_the_backend(two_schools):
    # The backend calls the RPC with the service key and names the student:
    # that path is unchanged, and so is direct SQL as the owner.
    for become in (_as_service, _as_owner):
        become(two_schools)
        assert _match(two_schools, A) == {"rlsp-cc-priv", "rlsp-cc-shared", "rlsp-cc-catalog"}
        assert _match(two_schools, B) == {"rlsp-cc-shared", "rlsp-cc-catalog"}
        assert _match(two_schools, D) == {"rlsp-cc-d", "rlsp-cc-catalog"}
        assert _match(two_schools, C) == {"rlsp-cc-catalog"}
        assert _match(two_schools, None) == {"rlsp-cc-catalog"}


def test_match_course_chunks_returns_its_page_in_distance_order(two_schools):
    # hnsw.iterative_scan = relaxed_order may hand rows back out of order; the
    # function sorts the page. Three rows at three distances, through the index.
    dim = two_schools.execute(
        "SELECT atttypmod AS d FROM pg_attribute "
        "WHERE attrelid = 'public.course_chunks'::regclass AND attname = 'embedding'"
    ).fetchone()["d"]
    two_schools.execute(
        f"""INSERT INTO course_chunks (id, course_id, chunk_text, visibility, category, embedding)
            SELECT 'rlsp-ord-' || g, 'rlsp-order', 'o', 'shared', 'lecture_notes',
                   (array_fill(1::real, ARRAY[{dim} - 1]) || (g * 0.2)::real)::vector
              FROM generate_series(1, 3) g"""
    )
    _as_service(two_schools)
    rows = two_schools.execute(
        f"SELECT id, similarity FROM match_course_chunks("
        f"(array_fill(1::real, ARRAY[{dim} - 1]) || 1::real)::vector, 3, 'rlsp-order', NULL)"
    ).fetchall()
    assert [r["id"] for r in rows] == ["rlsp-ord-3", "rlsp-ord-2", "rlsp-ord-1"]
    sims = [r["similarity"] for r in rows]
    assert sims == sorted(sims, reverse=True) and all(0.99 < x <= 1.0 + 1e-9 for x in sims)


def test_chunk_in_reader_school_ignores_p_reader_under_a_user_token(two_schools):
    # Audit L1: the helper believed p_reader whenever app_auth.uid() was NULL,
    # which includes the Realtime token every signed-in browser holds.
    probe = "SELECT app_auth.chunk_in_reader_school('rlsp-cc-d', %s) AS ok"
    _as(two_schools, _rt(B))
    assert two_schools.execute(probe, (D,)).fetchone()["ok"] is False
    _as(two_schools, _api(B))
    assert two_schools.execute(probe, (D,)).fetchone()["ok"] is False
    _as(two_schools, _api(D))
    assert two_schools.execute(probe, (B,)).fetchone()["ok"] is True   # D's own school
    _as_service(two_schools)
    assert two_schools.execute(probe, (D,)).fetchone()["ok"] is True
    assert two_schools.execute(probe, (B,)).fetchone()["ok"] is False


# Friend requests and friendships (audit M4). `world` seeds one pending A -> C.

def test_a_friendship_needs_an_accepted_request(world):
    both = (f"INSERT INTO friendships (user_id, friend_id) VALUES ('{A}', '{C}'), ('{C}', '{A}') "
            "RETURNING user_id")
    _as(world, _api(A))
    # No request at all (A, B); then a request that is only pending (A, C).
    _, err = _try(world, f"INSERT INTO friendships (user_id, friend_id) VALUES ('{A}', '{B}')")
    assert err == DENIED
    _, err = _try(world, both)
    assert err == DENIED
    # The sender cannot accept on the recipient's behalf.
    _, err = _try(world, f"UPDATE friend_requests SET status = 'accepted' WHERE from_user_id = '{A}'")
    assert err == DENIED
    # The recipient accepts, then the rows go in (services/social/friends.py order).
    _as(world, _api(C))
    _, err = _try(world, both)
    assert err == DENIED
    rows, err = _try(world, f"UPDATE friend_requests SET status = 'accepted', responded_at = now() "
                            f"WHERE to_user_id = '{C}' AND status = 'pending' RETURNING id")
    assert (err, len(rows)) == (None, 1)
    rows, err = _try(world, both)
    assert (err, len(rows)) == (None, 2)
    # Still only between the two of them.
    _, err = _try(world, f"INSERT INTO friendships (user_id, friend_id) VALUES ('{C}', '{B}')")
    assert err == DENIED


def test_a_friend_request_is_sent_pending_and_answered_by_its_recipient(world):
    _as(world, _api(A))
    # Born accepted: refused. Born pending: fine.
    _, err = _try(world, f"INSERT INTO friend_requests (from_user_id, to_user_id, status) "
                         f"VALUES ('{A}', '{B}', 'accepted')")
    assert err == DENIED
    rows, err = _try(world, f"INSERT INTO friend_requests (from_user_id, to_user_id) "
                            f"VALUES ('{A}', '{B}') RETURNING status")
    assert err is None and rows[0]["status"] == "pending"
    # Re-pointing a request: no column grant for either party.
    _, err = _try(world, f"UPDATE friend_requests SET to_user_id = '{B}' WHERE to_user_id = '{C}'")
    assert err == DENIED
    _as(world, _api(C))
    _, err = _try(world, f"UPDATE friend_requests SET from_user_id = '{B}' WHERE to_user_id = '{C}'")
    assert err == DENIED
    # The recipient declines; the sender may then re-send (back to pending) but
    # still cannot flip it to accepted.
    rows, err = _try(world, f"UPDATE friend_requests SET status = 'declined', responded_at = now() "
                            f"WHERE to_user_id = '{C}' RETURNING id")
    assert (err, len(rows)) == (None, 1)
    _as(world, _api(A))
    _, err = _try(world, f"UPDATE friend_requests SET status = 'accepted' WHERE to_user_id = '{C}'")
    assert err == DENIED
    rows, err = _try(world, f"UPDATE friend_requests SET status = 'pending', responded_at = NULL, "
                            f"created_at = now() WHERE to_user_id = '{C}' RETURNING id")
    assert (err, len(rows)) == (None, 1)


def test_the_service_role_writes_friendships_as_before(world):
    # /api/social runs as the service role in every flag mode.
    _as_service(world)
    rows, err = _try(world, f"INSERT INTO friendships (user_id, friend_id) "
                            f"VALUES ('{A}', '{B}'), ('{B}', '{A}') RETURNING user_id")
    assert (err, len(rows)) == (None, 2)
    rows, err = _try(world, f"UPDATE friend_requests SET status = 'accepted', to_user_id = '{B}' "
                            f"WHERE from_user_id = '{A}' RETURNING id")
    assert (err, len(rows)) == (None, 1)


# user_settings: a featured role / equipped cosmetic must be held (audit M5).

_ROLE_HELD, _ROLE_OTHER = "00000000-0000-4000-8000-0000000000a1", "00000000-0000-4000-8000-0000000000a2"
_COS_HELD, _COS_OTHER = "00000000-0000-4000-8000-0000000000c1", "00000000-0000-4000-8000-0000000000c2"


@pytest.fixture
def display_world(world):
    for stmt in (
        f"INSERT INTO roles (id, name, slug, color) VALUES "
        f"('{_ROLE_HELD}', 'RLSP held', 'rlsp-held', '#000000'), "
        f"('{_ROLE_OTHER}', 'RLSP staff', 'rlsp-staff', '#000000')",
        f"INSERT INTO cosmetics (id, type, name, slug) VALUES "
        f"('{_COS_HELD}', 'title', 'RLSP held', 'rlsp-cos-held'), "
        f"('{_COS_OTHER}', 'title', 'RLSP other', 'rlsp-cos-other')",
        f"INSERT INTO user_roles (user_id, role_id) VALUES ('{A}', '{_ROLE_HELD}'), ('{B}', '{_ROLE_OTHER}')",
        f"INSERT INTO user_cosmetics (user_id, cosmetic_id) VALUES ('{A}', '{_COS_HELD}'), ('{B}', '{_COS_OTHER}')",
        f"INSERT INTO user_settings (user_id) VALUES ('{A}') ON CONFLICT (user_id) DO NOTHING",
    ):
        world.execute(stmt)
    return world


_EQUIP_SLOTS = ("equipped_avatar_frame_id", "equipped_banner_id", "equipped_name_color_id",
                "equipped_title_id")


def test_a_student_cannot_feature_a_role_or_cosmetic_they_do_not_hold(display_world):
    _as(display_world, _api(A))
    mine = f"WHERE user_id = '{A}' RETURNING user_id"
    # B holds these; A does not.
    _, err = _try(display_world, f"UPDATE user_settings SET featured_role_id = '{_ROLE_OTHER}' {mine}")
    assert err == DENIED
    for slot in _EQUIP_SLOTS:
        _, err = _try(display_world, f"UPDATE user_settings SET {slot} = '{_COS_OTHER}' {mine}")
        assert err == DENIED, slot
    # What A holds, and taking it off again.
    rows, err = _try(display_world, f"UPDATE user_settings SET featured_role_id = '{_ROLE_HELD}' {mine}")
    assert (err, len(rows)) == (None, 1)
    for slot in _EQUIP_SLOTS:
        rows, err = _try(display_world, f"UPDATE user_settings SET {slot} = '{_COS_HELD}' {mine}")
        assert (err, len(rows)) == (None, 1), slot
        rows, err = _try(display_world, f"UPDATE user_settings SET {slot} = NULL {mine}")
        assert (err, len(rows)) == (None, 1), slot
    # The first settings write of a new student (an INSERT) is held to it too.
    _as(display_world, _api(B))
    _, err = _try(display_world, f"INSERT INTO user_settings (user_id, featured_role_id) "
                                 f"VALUES ('{B}', '{_ROLE_HELD}')")
    assert err == DENIED
    rows, err = _try(display_world, f"INSERT INTO user_settings (user_id, featured_role_id, equipped_title_id) "
                                    f"VALUES ('{B}', '{_ROLE_OTHER}', '{_COS_OTHER}') RETURNING user_id")
    assert (err, len(rows)) == (None, 1)


def test_a_no_longer_held_display_value_does_not_block_other_settings(display_world):
    # The trigger judges a CHANGED value only: a row that already shows a role
    # since revoked must still save a theme, and must still be clearable.
    _as_owner(display_world)
    display_world.execute(
        f"UPDATE user_settings SET featured_role_id = '{_ROLE_OTHER}', "
        f"equipped_title_id = '{_COS_OTHER}' WHERE user_id = '{A}'")
    _as(display_world, _api(A))
    mine = f"WHERE user_id = '{A}' RETURNING user_id"
    rows, err = _try(display_world, f"UPDATE user_settings SET daily_goal_minutes = 45 {mine}")
    assert (err, len(rows)) == (None, 1)
    # PostgREST upserts send every payload column; an unchanged value passes.
    rows, err = _try(display_world,
                     f"UPDATE user_settings SET featured_role_id = '{_ROLE_OTHER}', daily_goal_minutes = 50 {mine}")
    assert (err, len(rows)) == (None, 1)
    rows, err = _try(display_world, f"UPDATE user_settings SET featured_role_id = NULL {mine}")
    assert (err, len(rows)) == (None, 1)
    _, err = _try(display_world, f"UPDATE user_settings SET featured_role_id = '{_ROLE_OTHER}' {mine}")
    assert err == DENIED


def test_the_service_role_and_owner_set_any_display_value(display_world):
    # Seeders, the account bundle import and admin tools write what they are given.
    for become in (_as_service, _as_owner):
        become(display_world)
        rows, err = _try(display_world,
                         f"UPDATE user_settings SET featured_role_id = '{_ROLE_OTHER}', "
                         f"equipped_banner_id = '{_COS_OTHER}' WHERE user_id = '{A}' RETURNING user_id")
        assert (err, len(rows)) == (None, 1)


# room_members: a ban holds for every role (audit L7). C is banned from rlsp-room-pub.

def test_a_banned_user_cannot_be_inserted_by_any_role(world):
    banned = f"INSERT INTO room_members (room_id, user_id) VALUES ('rlsp-room-pub', '{C}')"
    for become in (_as_service, _as_owner):
        become(world)
        _, err = _try(world, banned)
        assert err == DENIED
        # Not banned from the other room, and B is banned from neither.
        rows, err = _try(world, f"INSERT INTO room_members (room_id, user_id) VALUES "
                                f"('rlsp-room-priv', '{C}'), ('rlsp-room-pub', '{B}') RETURNING user_id")
        assert (err, len(rows)) == (None, 2)
        world.execute(f"DELETE FROM room_members WHERE user_id IN ('{B}', '{C}')")
    # A kick is ban-then-remove: the ban on a current member goes in, and the
    # member row can still be deleted.
    _as_service(world)
    world.execute(f"INSERT INTO room_members (room_id, user_id) VALUES ('rlsp-room-priv', '{B}')")
    world.execute(f"INSERT INTO room_bans (room_id, user_id, banned_by) VALUES ('rlsp-room-priv', '{B}', '{A}')")
    assert world.execute(f"DELETE FROM room_members WHERE room_id = 'rlsp-room-priv' AND user_id = '{B}' "
                         "RETURNING user_id").fetchall()
    _, err = _try(world, f"INSERT INTO room_members (room_id, user_id) VALUES ('rlsp-room-priv', '{B}')")
    assert err == DENIED


# A row may only point at rows its owner owns (audit L3, 20261203101852).

@pytest.fixture
def owned_world(world):
    """world + B's own node, category, folder and session, and a second node for A."""
    for stmt in (
        f"INSERT INTO graph_nodes (id, user_id, course_id, concept_name) VALUES "
        f"('rlsp-node-a2', '{A}', 'rlsp-course', 'series'), ('rlsp-node-b', '{B}', 'rlsp-course', 'limits')",
        "INSERT INTO gradebook_categories (id, enrollment_id, name, weight) "
        "VALUES ('rlsp-gb-b', 'rlsp-enr-b', 'HW', 1)",
        f"INSERT INTO document_folders (id, user_id, course_id, name) "
        f"VALUES ('rlsp-folder-b', '{B}', 'rlsp-course', 'theirs')",
        f"INSERT INTO sessions (id, user_id, mode, topic) VALUES ('rlsp-sess-b', '{B}', 'socratic', 't')",
        "INSERT INTO assignments (id, enrollment_id, title, category_id) "
        "VALUES ('rlsp-asg-a', 'rlsp-enr-a', 'hw 1', 'rlsp-gb-a')",
        f"INSERT INTO graph_edges (id, user_id, source_node_id, target_node_id, relationship_type) "
        f"VALUES ('rlsp-edge-a', '{A}', 'rlsp-node-a', 'rlsp-node-a2', 'related')",
        f"INSERT INTO quiz_attempts (id, user_id, concept_node_id, difficulty) "
        f"VALUES ('rlsp-quiz-a', '{A}', 'rlsp-node-a', 'medium')",
    ):
        world.execute(stmt)
    return world


# (what, statement as A that points at B's row, the same statement pointing at A's own)
_CROSS_OWNER_WRITES = [
    ("edge insert",
     f"INSERT INTO graph_edges (id, user_id, source_node_id, target_node_id, relationship_type) "
     f"VALUES ('rlsp-edge-x', '{A}', 'rlsp-node-a', 'rlsp-node-b', 'prerequisite') RETURNING id",
     f"INSERT INTO graph_edges (id, user_id, source_node_id, target_node_id, relationship_type) "
     f"VALUES ('rlsp-edge-x', '{A}', 'rlsp-node-a', 'rlsp-node-a2', 'prerequisite') RETURNING id"),
    ("edge insert, source side",
     f"INSERT INTO graph_edges (id, user_id, source_node_id, target_node_id, relationship_type) "
     f"VALUES ('rlsp-edge-y', '{A}', 'rlsp-node-b', 'rlsp-node-a', 'prerequisite') RETURNING id",
     f"INSERT INTO graph_edges (id, user_id, source_node_id, target_node_id, relationship_type) "
     f"VALUES ('rlsp-edge-y', '{A}', 'rlsp-node-a2', 'rlsp-node-a', 'prerequisite') RETURNING id"),
    ("edge update",
     "UPDATE graph_edges SET target_node_id = 'rlsp-node-b' WHERE id = 'rlsp-edge-a' RETURNING id",
     "UPDATE graph_edges SET strength = 0.9 WHERE id = 'rlsp-edge-a' RETURNING id"),
    ("syllabus document",
     "UPDATE enrollments SET syllabus_doc_id = 'rlsp-doc-b' WHERE id = 'rlsp-enr-a' RETURNING id",
     "UPDATE enrollments SET syllabus_doc_id = 'rlsp-doc-a' WHERE id = 'rlsp-enr-a' RETURNING id"),
    ("assignment insert",
     "INSERT INTO assignments (id, enrollment_id, title, category_id) "
     "VALUES ('rlsp-asg-x', 'rlsp-enr-a', 'x', 'rlsp-gb-b') RETURNING id",
     "INSERT INTO assignments (id, enrollment_id, title, category_id) "
     "VALUES ('rlsp-asg-x', 'rlsp-enr-a', 'x', 'rlsp-gb-a') RETURNING id"),
    ("assignment update",
     "UPDATE assignments SET category_id = 'rlsp-gb-b' WHERE id = 'rlsp-asg-a' RETURNING id",
     "UPDATE assignments SET category_id = NULL, title = 'hw one' WHERE id = 'rlsp-asg-a' RETURNING id"),
    ("quiz attempt insert",
     f"INSERT INTO quiz_attempts (id, user_id, concept_node_id, difficulty) "
     f"VALUES ('rlsp-quiz-x', '{A}', 'rlsp-node-b', 'medium') RETURNING id",
     f"INSERT INTO quiz_attempts (id, user_id, concept_node_id, difficulty) "
     f"VALUES ('rlsp-quiz-x', '{A}', 'rlsp-node-a2', 'medium') RETURNING id"),
    ("document insert",
     f"INSERT INTO documents (id, user_id, offering_id, file_name, category, folder_id) "
     f"VALUES ('rlsp-doc-x', '{A}', 'rlsp-off-1', 'x.pdf', 'other', 'rlsp-folder-b') RETURNING id",
     f"INSERT INTO documents (id, user_id, offering_id, file_name, category, folder_id) "
     f"VALUES ('rlsp-doc-x', '{A}', 'rlsp-off-1', 'x.pdf', 'other', 'rlsp-folder-a') RETURNING id"),
    # The own-folder half is also the documents UPDATE (folder_id) grant of
    # 20261203101453: the Library's filing PATCH runs as the student.
    ("document filing",
     "UPDATE documents SET folder_id = 'rlsp-folder-b' WHERE id = 'rlsp-doc-a' RETURNING id",
     "UPDATE documents SET folder_id = 'rlsp-folder-a' WHERE id = 'rlsp-doc-a' RETURNING id"),
    ("feedback",
     f"INSERT INTO feedback (id, user_id, type, rating, session_id) "
     f"VALUES ('rlsp-fb-x', '{A}', 'session', 5, 'rlsp-sess-b') RETURNING id",
     f"INSERT INTO feedback (id, user_id, type, rating, session_id) "
     f"VALUES ('rlsp-fb-x', '{A}', 'session', 5, 'rlsp-sess-a') RETURNING id"),
    # The learning system's hardening unit (20261206180000): a Tutor artifact
    # names one of the caller's own sessions.
    ("tutor artifact insert",
     f"INSERT INTO tutor_artifacts (id, user_id, course_id, session_id, kind, title, topic, content) "
     f"VALUES ('rlsp-art-x', '{A}', 'rlsp-course', 'rlsp-sess-b', 'sheet', 't', 't', '{{}}') RETURNING id",
     f"INSERT INTO tutor_artifacts (id, user_id, course_id, session_id, kind, title, topic, content) "
     f"VALUES ('rlsp-art-x', '{A}', 'rlsp-course', 'rlsp-sess-a', 'sheet', 't', 't', '{{}}') RETURNING id"),
    ("tutor artifact update",
     "UPDATE tutor_artifacts SET session_id = 'rlsp-sess-b' WHERE id = 'rlsp-art-a' RETURNING id",
     "UPDATE tutor_artifacts SET session_id = 'rlsp-sess-a' WHERE id = 'rlsp-art-a' RETURNING id"),
]


@pytest.mark.parametrize(("what", "theirs", "own"), _CROSS_OWNER_WRITES,
                         ids=[w[0] for w in _CROSS_OWNER_WRITES])
def test_a_row_cannot_point_at_another_students_row(owned_world, what, theirs, own):
    _as(owned_world, _api(A))
    _, err = _try(owned_world, theirs)
    assert err == DENIED, f"{what}: A pointed a row at B's"
    rows, err = _try(owned_world, own)
    assert (err, len(rows)) == (None, 1), f"{what}: A's own reference was refused"
    # RLS is the student's fence only: the backend's service role still writes.
    _as_service(owned_world)
    owned_world.execute(
        "DELETE FROM graph_edges WHERE id IN ('rlsp-edge-x', 'rlsp-edge-y'); "
        "DELETE FROM assignments WHERE id = 'rlsp-asg-x'; "
        "DELETE FROM quiz_attempts WHERE id = 'rlsp-quiz-x'; "
        "DELETE FROM documents WHERE id = 'rlsp-doc-x'; "
        "DELETE FROM feedback WHERE id = 'rlsp-fb-x'; "
        "DELETE FROM tutor_artifacts WHERE id = 'rlsp-art-x'")
    rows, err = _try(owned_world, theirs)
    assert (err, len(rows)) == (None, 1), f"{what}: the service role was refused"


def test_a_student_cannot_update_a_quiz_attempt_at_all(owned_world):
    # Until 20261203211919 the owner's token could UPDATE its attempts: this
    # was the "quiz attempt update" case above, whose own-row half set
    # `score = 3, total = 5`. Completion, score, answers and the mastery
    # snapshot are the server's (audit L6), so every UPDATE is refused now,
    # the re-point at a classmate's node with it.
    _as(owned_world, _api(A))
    for change in (
        "concept_node_id = 'rlsp-node-b'",      # B's node
        "concept_node_id = 'rlsp-node-a2'",     # A's own other node
        "score = 3, total = 5",
        "completed_at = now()",
        "abandoned_at = now()",
        "mastery_before = 0.0, mastery_after = 1.0",
    ):
        _, err = _try(owned_world, f"UPDATE quiz_attempts SET {change} WHERE id = 'rlsp-quiz-a' RETURNING id")
        assert err == DENIED, change
    # Born scored is refused too: the INSERT grant stops at what generation writes.
    _, err = _try(owned_world, f"INSERT INTO quiz_attempts (id, user_id, concept_node_id, difficulty, score, total) "
                               f"VALUES ('rlsp-quiz-s', '{A}', 'rlsp-node-a', 'medium', 5, 5)")
    assert err == DENIED
    # The backend scores it as the service role (services/quiz/submission.py).
    _as_service(owned_world)
    rows, err = _try(owned_world, f"UPDATE quiz_attempts SET score = 3, total = 5 "
                                  f"WHERE id = 'rlsp-quiz-a' AND user_id = '{A}' RETURNING id")
    assert (err, len(rows)) == (None, 1)


def test_null_references_still_pass(owned_world):
    _as(owned_world, _api(A))
    for stmt in (
        "INSERT INTO assignments (id, enrollment_id, title) VALUES ('rlsp-asg-n', 'rlsp-enr-a', 'n') RETURNING id",
        f"INSERT INTO quiz_attempts (id, user_id, difficulty) VALUES ('rlsp-quiz-n', '{A}', 'easy') RETURNING id",
        f"INSERT INTO documents (id, user_id, offering_id, file_name, category) "
        f"VALUES ('rlsp-doc-n', '{A}', 'rlsp-off-1', 'n.pdf', 'other') RETURNING id",
        f"INSERT INTO feedback (id, user_id, type, rating) VALUES ('rlsp-fb-n', '{A}', 'global', 4) RETURNING id",
        "UPDATE enrollments SET nickname = 'calc' WHERE id = 'rlsp-enr-a' RETURNING id",
        "UPDATE documents SET file_name = 'renamed.pdf', folder_id = NULL WHERE id = 'rlsp-doc-a' RETURNING id",
    ):
        rows, err = _try(owned_world, stmt)
        assert (err, len(rows)) == (None, 1), stmt
