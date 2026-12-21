"""Every public table has RLS on, anon gets nothing, authenticated gets exactly the plan.

Pins 20261108082151_rls_on_every_table.sql against the real local stack. Two
halves, because they fail differently:

* Catalog half (psycopg): `relrowsecurity` on every table, no table or
  sequence privilege for anon, and for authenticated EXACTLY the step-2c
  grants (20261108094130_rls_authenticated_grants.sql), each covered by a
  step-2b policy (20261108094129_rls_policies.sql). A future migration that
  creates a table and forgets `ENABLE ROW LEVEL SECURITY` / the REVOKE fails
  here, which is the regression that left 35 production tables open
  (the June lockdown never became a migration). The cross-user behaviour of
  those policies is in test_rls_policies_db.py.
* Wire half (PostgREST): the actual exposure. Every table is requested with the
  local stack's public anon key, the same kind of key the frontend ships, and
  must be refused. This is what an attacker with the bundle's key would try.

There is no exemption. `room_messages` was one until RLS step 2e: live chat
rode Realtime postgres_changes as anon. The Realtime JWT bridge
(20261108210944_rls_room_messages_realtime.sql: the member SELECT policy) and
20261109073255_room_messages_rls_enable.sql (RLS on, anon revoked,
authenticated SELECT) moved it under the same rules as every other table.

Step 2a (20261108092633_rls_app_auth_helpers.sql) is pinned at the bottom:
function EXECUTE hygiene (no public function callable by anon/authenticated,
every backend RPC callable by service_role, the default privileges that keep
it that way for future functions), the `app_auth.uid()` claim contract, and
the room_messages privileges.
"""
import os
import re
from pathlib import Path

import httpx
import psycopg
import pytest

pytestmark = pytest.mark.integration

# `supabase start`'s fixed demo anon key (HS256, CLI default secret), the same
# value as frontend/.env.local.example. Public by design: it only works on a
# local stack.
LOCAL_ANON_KEY = (
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9."
    "eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9."
    "CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0"
)

UNPRIVILEGED = ("anon", "authenticated")


def _public_tables(db_conn) -> list[str]:
    rows = db_conn.execute(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
    ).fetchall()
    return [r["tablename"] for r in rows]


def test_the_catalog_is_not_empty(db_conn):
    # Guards the loops below from passing vacuously on a stack with no schema.
    assert len(_public_tables(db_conn)) > 50


def test_every_public_table_has_rls_enabled(db_conn):
    rows = db_conn.execute(
        """
        SELECT c.relname
          FROM pg_class c
         WHERE c.relnamespace = 'public'::regnamespace
           AND c.relkind IN ('r', 'p')
           AND NOT c.relrowsecurity
        """
    ).fetchall()
    off = sorted(r["relname"] for r in rows)
    assert not off, (
        f"RLS is OFF on {off}. A new table needs `ALTER TABLE ... ENABLE ROW LEVEL "
        "SECURITY` and a REVOKE from anon/authenticated in its migration "
        "(pattern: 20261019005643_topic_checklists.sql)."
    )


_ALL_TABLE_PRIVS = ("SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER")

_SIUD = frozenset({"SELECT", "INSERT", "UPDATE", "DELETE"})
_S = frozenset({"SELECT"})

# Step 2c: the table-level privileges `authenticated` holds, and nothing else.
# Mirrors docs/security/rls-step2/gen_policies.py; a table not listed here
# (bucket E service-only) must give authenticated nothing at all.
AUTHENTICATED_TABLE_GRANTS: dict[str, frozenset[str]] = {
    # bucket A: owned directly
    "users": _S,
    "user_profiles": frozenset({"SELECT", "INSERT", "UPDATE"}),
    "user_settings": frozenset({"SELECT", "INSERT", "UPDATE"}),
    # Not gradescope_credentials: service-only since 20261203211919 (audit L5).
    **{t: _SIUD for t in (
        "oauth_tokens", "enrollments", "notes", "flashcards",
        "flashcard_sets",  # 20261112060028_flashcard_sets.sql
        "document_folders",  # 20261125062932_library_folders.sql
        "tutor_artifacts",  # 20261130225430_tutor_artifacts.sql
        "course_concept_exclusions",  # 20261126060659_course_concept_exclusions.sql
        "quiz_context", "study_guides", "graph_nodes",
        "graph_edges",
    )},
    # 20261206190000_learning_system_server_only_columns (learning_system file):
    # INSERT and UPDATE are column grants that leave out the server's columns
    # (AUTHENTICATED_COLUMNS_EXCEPT below); sessions/messages, and documents' INSERT.
    "sessions": frozenset({"SELECT", "DELETE"}),
    # 20261203211919 (audit L6): an attempt's state and score are the server's.
    # No UPDATE at all; INSERT only on the columns generation writes (below).
    "quiz_attempts": frozenset({"SELECT", "DELETE"}),
    # 20261203101453: a request is answered, never re-pointed (column UPDATE below).
    "friend_requests": frozenset({"SELECT", "INSERT", "DELETE"}),
    "documents": frozenset({"SELECT", "DELETE"}),   # + column INSERT/UPDATE below
    "feedback": frozenset({"SELECT", "INSERT"}),
    "issue_reports": frozenset({"SELECT", "INSERT"}),
    "user_achievements": _S,                                  # + column UPDATE below
    "user_cosmetics": _S,
    "user_roles": _S,
    "xp_events": _S,
    "friendships": frozenset({"SELECT", "INSERT", "DELETE"}),
    # bucket B: owned through a parent
    "messages": frozenset({"SELECT", "DELETE"}),   # + column INSERT/UPDATE below
    # 20261203211919 (audit L6): the mastery journal is server-written.
    "node_mastery_events": _S,
    "note_concepts": frozenset({"SELECT", "INSERT", "DELETE"}),
    **{t: _SIUD for t in (
        "quiz_responses", "gradebook_categories", "assignments", "gradescope_course_links",
        "topic_checklists", "topic_checklist_progress",
    )},
    # bucket C: shared
    "rooms": frozenset({"SELECT", "INSERT", "UPDATE"}),
    "room_members": frozenset({"SELECT", "INSERT", "DELETE"}),
    "room_bans": _SIUD,
    "room_activity": frozenset({"SELECT", "INSERT"}),
    "room_reactions": frozenset({"SELECT", "INSERT", "DELETE"}),
    # Step 2e: read-only, member-scoped (room_messages_select_member). Every
    # write goes through the backend as service_role.
    "room_messages": _S,
    **{t: _S for t in (
        "room_summaries", "offering_concept_stats", "offering_summary",
        "course_chunk_contributors",
    )},
    # 20261203211919 (audit L2): no table-level SELECT. A student's token reads
    # five columns (below), never the uploader, the source document or the
    # vector. course_chunk_sources is service-only and so not listed at all.
    "course_chunks": frozenset(),
    # bucket D: catalog
    **{t: _S for t in (
        "schools", "terms", "courses", "course_offerings", "achievements",
        "achievement_triggers", "achievement_cosmetics", "cosmetics", "roles",
        "role_cosmetics", "growth_stages", "xp_rules",
    )},
}

# Column-level grants on top of the table-level ones: (table, privilege) -> columns.
AUTHENTICATED_COLUMN_GRANTS: dict[tuple[str, str], frozenset[str]] = {
    # Never the index_* lease columns: document_indexing (service_role) owns them.
    # Nor the share decision (shareability, its confidence): the server's since
    # 20261203211425. documents.flashcards was dropped by 20261203211239.
    ("documents", "UPDATE"): frozenset({
        "file_name", "category", "summary", "concept_notes", "processed_at",
        "deleted_at", "extracted_text",
        "offering_id",
        "folder_id",  # the Library's filing PATCH runs as the student (20261203101453)
    }),
    # 20261203211919 (audit L2): what the tutor's and the topic checklist's
    # catalog reads name. Not uploader_id, doc_id, embedding or visibility.
    ("course_chunks", "SELECT"): frozenset({
        "id", "course_id", "chunk_text", "category", "created_at",
    }),
    # 20261203211919 (audit L6): what services/quiz/generation.py writes
    # (services/quiz/attempts.py::ATTEMPT_INSERT_COLUMNS). Never a score, a
    # completion or abandon stamp, the answers or the mastery snapshot.
    # session_mode: the learning system's hardening unit
    # (20261206180000_learning_system_hardening.sql in the learning_system file).
    ("quiz_attempts", "INSERT"): frozenset({
        "id", "user_id", "concept_node_id", "difficulty", "questions_json",
        "exam_days_away", "created_at", "session_mode",
    }),
    # Neither party may change who a request is from or to (20261203101453).
    ("friend_requests", "UPDATE"): frozenset({"status", "responded_at", "created_at"}),
    # Awards are server-side; the student only picks which badges to feature.
    ("user_achievements", "UPDATE"): frozenset({"is_featured"}),
}

# Column grants of every column but the server's: (table, privilege) -> the
# columns left out (20261206190000_learning_system_server_only_columns, in the
# learning_system file). Read against the catalog, as the migration builds them.
_LOOP_SESSION_COLUMNS = frozenset({
    "loop_state", "loop_state_rev", "close_json", "close_phase", "loop_brief", "plan_id",
})
AUTHENTICATED_COLUMNS_EXCEPT: dict[tuple[str, str], frozenset[str]] = {
    ("sessions", "INSERT"): _LOOP_SESSION_COLUMNS,
    ("sessions", "UPDATE"): _LOOP_SESSION_COLUMNS,
    ("messages", "INSERT"): frozenset({"activity_json"}),
    ("messages", "UPDATE"): frozenset({"activity_json"}),
    # + the MCP provenance (20261212223706_mcp_connect.sql): who made the row
    # is the server's to say; its trigger also resets them on a student insert.
    ("documents", "INSERT"): frozenset({
        "check_items_status", "check_items_at",
        "source", "mcp_connection_id", "review_state",
        # + the uploaded original's link (20261214235250_document_originals.sql, #1087)
        "blob_sha256",
    }),
}

# Public functions authenticated may execute. Since 20261203211919 that is
# retrieval and its ranking helper only: apply_mastery_delta is the service
# role's (audit L6).
AUTHENTICATED_RPCS = frozenset({"match_course_chunks", "chunk_term_affinity"})

# The authenticated RPCs that run as their owner, each a reviewed decision: no
# row-level policy stands behind one, so its body must take the reader from
# the token, never from an argument. The value is the text that proves it.
#   match_course_chunks reads course_chunks.embedding and uploader_id, which a
#   student's token can no longer SELECT (audit L2): its WHERE clause is the
#   access rule, and the reader comes from app_auth.effective_reader.
#   chunk_term_affinity (20261203094242) must read classmates' `documents`
#   rows (hidden by documents_select_own) to learn a chunk's source term. It
#   returns one small integer for EVERY chunk id the caller passed, whether
#   or not the chunk exists or is readable, answers for the JWT's user only,
#   and is non-zero only for a shared chunk in the reader's school
#   (test_chunk_term_affinity_db.py).
DEFINER_RPC_TOKEN_PROOF = {
    "match_course_chunks": ("app_auth.effective_reader(", "app_auth.is_token_session()"),
    "chunk_term_affinity": ("current_setting('role', true)", "THEN app_auth.uid()"),
}
DEFINER_AUTHENTICATED_RPCS = frozenset(DEFINER_RPC_TOKEN_PROOF)


def test_anon_holds_no_table_privileges(db_conn):
    if not _existing_roles(db_conn, ["anon"]):
        pytest.fail("local stack has no anon role; is this Supabase?")
    rows = db_conn.execute(
        """
        SELECT p.priv || ':' || t.tablename AS leak
          FROM pg_tables t
         CROSS JOIN unnest(%s::text[]) AS p(priv)
         WHERE t.schemaname = 'public'
           AND has_table_privilege('anon', format('public.%%I', t.tablename), p.priv)
         ORDER BY 1
        """,
        (list(_ALL_TABLE_PRIVS),),
    ).fetchall()
    leaks = [r["leak"] for r in rows]
    assert not leaks, f"anon can still touch tables: {leaks}"
    cols = db_conn.execute(
        """
        SELECT c.relname || '.' || a.attname AS col
          FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
         WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
           AND a.attnum > 0 AND NOT a.attisdropped
           AND has_column_privilege('anon', c.oid, a.attnum, 'SELECT,INSERT,UPDATE,REFERENCES')
        """
    ).fetchall()
    assert not cols, f"anon holds column privileges: {[r['col'] for r in cols]}"


def test_authenticated_holds_exactly_the_planned_table_grants(db_conn):
    if not _existing_roles(db_conn, ["authenticated"]):
        pytest.fail("local stack has no authenticated role; is this Supabase?")
    rows = db_conn.execute(
        """
        SELECT t.tablename, p.priv
          FROM pg_tables t
         CROSS JOIN unnest(%s::text[]) AS p(priv)
         WHERE t.schemaname = 'public'
           AND has_table_privilege('authenticated', format('public.%%I', t.tablename), p.priv)
        """,
        (list(_ALL_TABLE_PRIVS),),
    ).fetchall()
    held: dict[str, set[str]] = {}
    for r in rows:
        held.setdefault(r["tablename"], set()).add(r["priv"])
    expected = {t: set(p) for t, p in AUTHENTICATED_TABLE_GRANTS.items()}
    extra = sorted(f"{t}:{p}" for t, ps in held.items() for p in ps - expected.get(t, set()))
    missing = sorted(f"{t}:{p}" for t, ps in expected.items() for p in ps - held.get(t, set()))
    assert not extra, (
        f"authenticated holds privileges outside the step-2c plan: {extra}. A new "
        "grant needs a policy, a line in AUTHENTICATED_TABLE_GRANTS and a migration."
    )
    assert not missing, f"step-2c grants missing: {missing}"


def test_authenticated_column_grants_are_exact(db_conn):
    # has_column_privilege is true for a column when the role holds the
    # privilege on the whole table OR on that column. So the expected set is
    # "every column" for table-level privileges, plus the listed columns.
    if not _existing_roles(db_conn, ["authenticated"]):
        pytest.fail("local stack has no authenticated role; is this Supabase?")
    rows = db_conn.execute(
        """
        SELECT c.relname, a.attname, p.priv
          FROM pg_class c
          JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
         CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) AS p(priv)
         WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
           AND has_column_privilege('authenticated', c.oid, a.attnum, p.priv)
        """
    ).fetchall()
    held = {(r["relname"], r["priv"], r["attname"]) for r in rows}
    columns: dict[str, set[str]] = {}
    for r in db_conn.execute(
        """
        SELECT c.relname, a.attname FROM pg_class c
          JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
         WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
        """
    ).fetchall():
        columns.setdefault(r["relname"], set()).add(r["attname"])
    expected = set()
    for t, privs in AUTHENTICATED_TABLE_GRANTS.items():
        for p in privs & {"SELECT", "INSERT", "UPDATE"}:
            expected |= {(t, p, col) for col in columns.get(t, set())}
    for (t, p), locked in AUTHENTICATED_COLUMNS_EXCEPT.items():
        unknown = locked - columns.get(t, set())
        assert not unknown, f"{t} has no column(s) {sorted(unknown)}"
        expected |= {(t, p, col) for col in columns.get(t, set()) - locked}
    for (t, p), cols in AUTHENTICATED_COLUMN_GRANTS.items():
        unknown = cols - columns.get(t, set())
        assert not unknown, f"{t} has no column(s) {sorted(unknown)}"
        expected |= {(t, p, col) for col in cols}
    extra = sorted(":".join(k) for k in held - expected)
    missing = sorted(":".join(k) for k in expected - held)
    assert not extra, f"authenticated holds column privileges outside the plan: {extra}"
    assert not missing, f"step-2c column grants missing: {missing}"


def test_every_command_granted_to_authenticated_has_a_policy(db_conn):
    # The coverage query from the plan (§6.2), extended to column-level UPDATE.
    # A grant with no policy is deny-all under RLS: safe, but the plan and the
    # database disagree.
    rows = db_conn.execute(
        """
        SELECT t.relname || ':' || p.priv AS uncovered
          FROM pg_class t
         CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) p(priv)
         WHERE t.relnamespace = 'public'::regnamespace AND t.relkind = 'r'
           AND (has_table_privilege('authenticated', t.oid, p.priv)
                OR (p.priv = 'UPDATE'
                    AND has_any_column_privilege('authenticated', t.oid, 'UPDATE')))
           AND NOT EXISTS (
               SELECT 1 FROM pg_policy po
                WHERE po.polrelid = t.oid
                  AND (po.polcmd = '*' OR po.polcmd = CASE p.priv
                        WHEN 'SELECT' THEN 'r' WHEN 'INSERT' THEN 'a'
                        WHEN 'UPDATE' THEN 'w' ELSE 'd' END))
         ORDER BY 1
        """
    ).fetchall()
    uncovered = [r["uncovered"] for r in rows]
    assert not uncovered, f"commands granted to authenticated with no policy: {uncovered}"


# (table, policy) -> the table whose own RLS the policy's subquery relies on.
# None today: the one there was, course_chunk_sources_select_readable, went
# when 20261203211919 closed that table to authenticated.
_ANCHORED_VIA_NESTED_RLS: set[tuple[str, str]] = set()


def test_policies_are_authenticated_only_and_anchored_on_app_auth(db_conn):
    rows = db_conn.execute(
        """
        SELECT tablename, policyname, roles::text[] AS roles,
               coalesce(qual, '') || ' ' || coalesce(with_check, '') AS expr
          FROM pg_policies WHERE schemaname = 'public'
        """
    ).fetchall()
    assert len(rows) >= 137, f"expected the 137 step-2b policies, found {len(rows)}"
    wrong_role = sorted(f"{r['tablename']}.{r['policyname']}:{r['roles']}"
                        for r in rows if r["roles"] != ["authenticated"])
    assert not wrong_role, f"policies not scoped TO authenticated: {wrong_role}"
    # A policy may instead rest on another table's RLS: its EXISTS subquery
    # runs as the caller, so the inner table's (app_auth-anchored) policy
    # filters it. Listed explicitly so a new one is a reviewed decision.
    unanchored = sorted(f"{r['tablename']}.{r['policyname']}" for r in rows
                        if "app_auth." not in r["expr"]
                        and (r["tablename"], r["policyname"]) not in _ANCHORED_VIA_NESTED_RLS)
    assert not unanchored, f"policies not anchored on app_auth: {unanchored}"
    # auth.uid() casts sub to uuid and raises 22P02 on `user_<google id>`;
    # bare auth.jwt() trusts every token the project signs (GoTrue signups).
    supabase_auth = sorted(f"{r['tablename']}.{r['policyname']}" for r in rows
                           if re.search(r"(^|[^_])auth\.(uid|jwt|role)\(", r["expr"]))
    assert not supabase_auth, f"policies use Supabase auth.* helpers: {supabase_auth}"


def test_anon_and_authenticated_hold_no_sequence_privileges(db_conn):
    rows = db_conn.execute(
        """
        SELECT grantee, object_name
          FROM information_schema.usage_privileges
         WHERE object_schema = 'public'
           AND object_type = 'SEQUENCE'
           AND grantee = ANY(%s)
        """,
        (list(UNPRIVILEGED),),
    ).fetchall()
    assert not rows, f"unprivileged roles hold sequence privileges: {rows}"


#: Learning loop (spec §13 A123, A138, A139; A148 restates them): append-only
#: records where the backend holds exactly what it uses, so even the service
#: role cannot edit or delete one. Pinned EXACTLY (no more, no less); every
#: other public table keeps full access.
SERVICE_ROLE_NARROWED: dict[str, frozenset[str]] = {
    "learning_evidence_voids": frozenset({"SELECT", "INSERT"}),
    "misconception_attempts": frozenset({"SELECT", "INSERT"}),
    "learning_prequestions": frozenset({"SELECT", "INSERT"}),
    "learning_self_explanations": frozenset({"SELECT", "INSERT", "UPDATE"}),
    # Quiz v2 §3.4: an action a student took is a fact about the past, and
    # nothing in the product edits one. chunk_profiles is deliberately NOT
    # here: a re-indexed document re-profiles its chunks, so that table needs
    # its UPDATE.
    "quiz_v2_item_events": frozenset({"SELECT", "INSERT"}),
}


def test_service_role_keeps_full_table_access(db_conn):
    # The backend authenticates as service_role. Losing a grant here would turn
    # the lockdown into an outage, so pin it alongside the revokes.
    if not db_conn.execute("SELECT 1 FROM pg_roles WHERE rolname = 'service_role'").fetchone():
        pytest.skip("no service_role on this stack")
    rows = db_conn.execute(
        """
        SELECT p.priv || ':' || t.tablename AS missing
          FROM pg_tables t
         CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) AS p(priv)
         WHERE t.schemaname = 'public'
           AND NOT (t.tablename = ANY(%s::text[]))
           AND NOT has_table_privilege('service_role', format('public.%%I', t.tablename), p.priv)
         ORDER BY 1
        """,
        (list(SERVICE_ROLE_NARROWED),),
    ).fetchall()
    missing = [r["missing"] for r in rows]
    assert not missing, f"service_role lost access: {missing}"
    for table, expected in SERVICE_ROLE_NARROWED.items():
        held = {
            r["priv"] for r in db_conn.execute(
                """
                SELECT p.priv FROM unnest(%s::text[]) AS p(priv)
                 WHERE has_table_privilege('service_role', format('public.%%I', %s::text), p.priv)
                """,
                (list(_ALL_TABLE_PRIVS), table),
            ).fetchall()
        }
        assert held == expected, f"service_role on {table}: {sorted(held)}, want {sorted(expected)}"
    bypass = db_conn.execute(
        "SELECT rolbypassrls FROM pg_roles WHERE rolname = 'service_role'"
    ).fetchone()["rolbypassrls"]
    assert bypass, "service_role must bypass RLS or every backend query returns no rows"


def test_postgrest_refuses_every_table_to_the_anon_key(db_conn):
    base = (os.getenv("SUPABASE_URL") or "http://127.0.0.1:54321").rstrip("/")
    headers = {"apikey": LOCAL_ANON_KEY, "Authorization": f"Bearer {LOCAL_ANON_KEY}"}
    exposed = []
    with httpx.Client(timeout=10.0) as http:
        for t in _public_tables(db_conn):
            r = http.get(f"{base}/rest/v1/{t}", params={"select": "*", "limit": "1"},
                         headers=headers)
            # 401/403 = permission denied. 404 = not exposed at all. A 200 is a
            # leak even when the body is [] (it means the grant is there).
            if r.status_code not in (401, 403, 404):
                exposed.append(f"{t}={r.status_code}")
    assert not exposed, f"the public anon key can still read: {exposed}"


# ── Step 2a: function EXECUTE, app_auth, room_messages ─────────────────────

# Every function the backend calls through PostgREST (`db.connection.rpc`), as
# service_role.
BACKEND_RPCS = frozenset({
    "ai_plan_resolve",               # services/ai_plans/limits.py (ai_budget caps, 20261207205241)
    "apply_mastery_delta",           # services/graph_service.py
    "canopy_metrics",                # routes/internal_metrics.py (METRICS_RPC)
    "chunk_term_affinity",           # services/rag_service.py (rag_term_preference, 20261203094242)
    "claim_accounts_for_purge",      # services/account_purge_sweeper.py (20261114192918)
    "claim_documents_for_indexing",  # services/index_sweeper.py
    "claim_jobs",                    # services/jobs.py (#116)
    "claim_lease",                   # services/pg_lease.py (#117, stateless_locks)
    "claim_rate_limit",              # services/request_limits.py (#117, stateless_rate_limit)
    "complete_job",                  # services/jobs.py (#116)
    "consume_auth_handoff",          # routes/auth_handoff.py (sec2 M2, 20261116155242)
    "db_scope_divergences",          # routes/admin_analytics.py (#115, 20261109023455)
    "discard_tutor_session",         # services/tutor_sessions.py (#117, stateless_tutor_sessions)
    "claim_tutor_session",  # services/tutor_sessions.py (loop close of a pending session), 20261118052843
    "encryption_aad_swap",           # db/backfill_encryption_aad.py (sec2 M13, 20261116162200)
    "encryption_aad_swap_nested",    # db/backfill_encryption_aad.py (PR #866 C6, 20261118195701)
    "learning_prequestion_guess_reseal",  # db/backfill_encryption_aad.py APPEND_ONLY_SWAPS (PR #866 Z15, 20261120055827)
    "enqueue_job",                   # services/jobs.py (#116)
    "fail_job",                      # services/jobs.py (#116)
    "heartbeat_job",                 # services/jobs.py (#116, 20261108213623)
    "jobs_overview",                 # routes/admin_jobs.py (#116, 20261109023347)
    "llm_budget_status",             # pre-AI-plans gate read (#119, 20261108213311); kept for a deploy
    "llm_spend_status",              # services/llm_budget.py (AI plans, 20261207205241)
    "llm_top_spenders",              # services/ai_plans/spend.py (20261207205241)
    "llm_user_spend",                # services/ai_plans/spend.py (20261207205241)
    "llm_cost_per_active_user_weekly",  # routes/admin_analytics.py (#119, 20261108213311)
    "match_course_chunks",           # services/rag_service.py
    "materialize_tutor_session",     # services/tutor_sessions.py (#117, stateless_tutor_sessions)
    "promo_card_claim",              # services/promo_cards/claims.py (/card launch cards, 20261210224323)
    "promo_card_preview",            # services/promo_cards/cards.py (20261210224323)
    "prune_jobs",                    # services/jobs.py (#116, 20261108213623)
    "prune_document_uploads",        # services/jobs.py jobs.prune (#116, 20261108212226)
    "prune_gradescope_syncs",        # services/jobs.py jobs.prune (#116, 20261108214227)
    # Learning loop (all service_role-only, spec §13 A148)
    "ai_budget_bump_tutor_calls",    # services/ai_budget.py (_TUTOR_CALLS_RPC)
    "check_item_report_quarantine",  # learning/item_reports.py (_REPORT_RPC)
    "check_item_review_decide",      # learning/item_reports.py (_DECIDE_RPC)
    "checklist_budget_admit",        # services/checklist_budget.py (f"checklist_budget_{name}")
    "checklist_budget_read",
    "checklist_budget_reconcile",
    "checklist_budget_start",
    "learning_account_erase",        # services/account_wipe.py (_ERASE_RPC, admin account wipe)
    "learning_node_erase",           # services/graph_service.py (_NODE_ERASE, PR #866 C9; 20261118195124)
    "learning_session_text_erase",   # services/tutor/sessions.py (_SESSION_TEXT_ERASE, PR #866 C8; 20261118195124)
    "learning_evidence_commit",      # learning/evidence_transaction.py
    "learning_evidence_receipt",
    "learning_evidence_snapshot",
    "learning_evidence_void_commit",
    "learning_evidence_void_pending",
    "learning_evidence_void_snapshot",
    "learning_float_probe",          # scripts/learning_release_verify.py (FLOAT_PROBE_RPC)
    "misconception_record",          # learning/misconceptions.py
    "misconception_rollup",
    "posttest_anchors",              # learning/posttest_store.py (_ANCHORS_RPC)
    "release_lease",                 # services/pg_lease.py (#117, stateless_locks)
    "renew_lease",                   # services/pg_lease.py (#117, stateless_locks)
    "stash_tutor_session",           # services/tutor_sessions.py (#117, stateless_tutor_sessions)
    "xp_ledger_total",               # services/xp_service.py (LEDGER_TOTAL_FN, 20261203100843)
})

APP_AUTH_FUNCTIONS = frozenset({
    "uid", "is_room_member", "owns_room", "owns_enrollment", "enrolled_in_offering",
    # step 2e (20261108210944_rls_room_messages_realtime.sql)
    "realtime_uid", "is_room_member_realtime",
    # course_chunks readers (20261203060408, 20261203101453)
    "chunk_has_live_source", "chunk_in_reader_school", "effective_reader",
})

_BACKEND = Path(__file__).resolve().parents[2]

# Non-extension routines in a schema. Extension members (pg_depend deptype
# 'e', i.e. pgvector's type I/O, operators and distance functions) are left
# at their install-time ACL on purpose: they are SECURITY INVOKER C functions
# with no table access, and an authenticated `match_course_chunks` call (step
# 2c) runs `<=>` as the caller. See the migration header.
_OWN_ROUTINES = """
    SELECT p.oid, p.proname, p.oid::regprocedure::text AS sig
      FROM pg_proc p
     WHERE p.pronamespace = %s::regnamespace
       AND NOT EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass
                          AND d.objid = p.oid AND d.deptype = 'e')
"""


def _existing_roles(db_conn, names) -> list[str]:
    return [
        r["rolname"]
        for r in db_conn.execute(
            "SELECT rolname FROM pg_roles WHERE rolname = ANY(%s)", (list(names),)
        ).fetchall()
    ]


def _backend_rpc_call_sites() -> set[str]:
    """Function names the backend passes to `rpc(...)`, by source scan.

    Literal first arguments, a module-level `NAME = "fn"` constant used as
    the argument (routes/internal_metrics.py's METRICS_RPC), and the string
    values of a module-level dict a variable argument is looked up in
    (`fn = TABLE.get(...)` / `fn = TABLE[...]`, then `rpc(fn, ...)`:
    db/backfill_encryption_aad.py's APPEND_ONLY_SWAPS)."""
    names: set[str] = set()
    for path in _BACKEND.rglob("*.py"):
        rel = path.relative_to(_BACKEND).parts
        if rel[0] in {"venv", ".venv", "tests"} or "site-packages" in rel:
            continue
        src = path.read_text(encoding="utf-8", errors="replace")
        if "rpc(" not in src:
            continue
        names.update(re.findall(r"\brpc\(\s*[\"'](\w+)[\"']", src))
        for const in re.findall(r"\brpc\(\s*(_?[A-Z][A-Z0-9_]*)\b", src):
            m = re.search(rf"^{const}\s*=\s*[\"'](\w+)[\"']", src, re.MULTILINE)
            if m:
                names.add(m.group(1))
        for var in set(re.findall(r"\brpc\(\s*([a-z_]\w*)\s*,", src)):
            for const in re.findall(rf"\b{var}\s*=\s*(_?[A-Z][A-Z0-9_]*)\s*(?:\.get\(|\[)", src):
                body = re.search(rf"^{const}\b[^=\n]*=\s*\{{(.*?)^\}}", src, re.MULTILINE | re.DOTALL)
                if body:
                    names.update(re.findall(r":\s*[\"'](\w+)[\"']", body.group(1)))
    return names


def test_backend_rpc_list_matches_the_call_sites():
    # The DB checks below are only as good as BACKEND_RPCS. A new rpc("x")
    # call must be listed (and granted to service_role) or this fails.
    found = _backend_rpc_call_sites()
    assert found, "found no rpc( call sites; did db.connection.rpc move?"
    missing = sorted(found - BACKEND_RPCS)
    assert not missing, f"backend calls RPCs this test does not pin: {missing}"


def test_anon_and_authenticated_execute_only_the_planned_public_functions(db_conn):
    # anon: nothing. authenticated: exactly AUTHENTICATED_RPCS. One that runs
    # as its owner has no RLS behind it, so it must be a reviewed entry of
    # DEFINER_AUTHENTICATED_RPCS and take the caller from the token.
    roles = _existing_roles(db_conn, UNPRIVILEGED)
    assert roles, "local stack has no anon/authenticated roles; is this Supabase?"
    rows = db_conn.execute(_OWN_ROUTINES, ("public",)).fetchall()
    assert rows, "no functions in public; the catalog looks empty"
    allowed = {"anon": frozenset(), "authenticated": AUTHENTICATED_RPCS}
    held = {
        (role, r["proname"], r["sig"])
        for r in rows
        for role in roles
        if db_conn.execute(
            "SELECT has_function_privilege(%s, %s::oid, 'EXECUTE') AS ok",
            (role, r["oid"]),
        ).fetchone()["ok"]
    }
    leaks = sorted(f"{role}:{sig}" for role, name, sig in held if name not in allowed[role])
    assert not leaks, (
        f"public functions callable outside the plan (/rest/v1/rpc): {leaks}. "
        "A new function needs REVOKE ALL ... FROM PUBLIC, anon, authenticated "
        "(pattern: 20261108092633_rls_app_auth_helpers.sql)."
    )
    if "authenticated" in roles:
        got = {name for role, name, _ in held if role == "authenticated"}
        assert got == AUTHENTICATED_RPCS, f"authenticated RPC grants: {sorted(got)}"
        definer = db_conn.execute(
            "SELECT proname, prosrc, coalesce(proconfig, '{}') AS cfg FROM pg_proc "
            "WHERE pronamespace = 'public'::regnamespace AND proname = ANY(%s) AND prosecdef",
            (sorted(AUTHENTICATED_RPCS),),
        ).fetchall()
        unreviewed = sorted({r["proname"] for r in definer} - DEFINER_AUTHENTICATED_RPCS)
        assert not unreviewed, (
            f"{unreviewed} became SECURITY DEFINER: as an authenticated RPC it "
            "reads past RLS. If that is intended, its body must take the caller "
            "from the token, and it goes in DEFINER_RPC_TOKEN_PROOF."
        )
        # ...and one that stopped being a definer would, under a student's
        # token, read only what RLS and the column grants show that student.
        assert {r["proname"] for r in definer} == DEFINER_AUTHENTICATED_RPCS
        for r in definer:
            # No policy behind it: the function itself resolves who is asking
            # from the token, and never resolves a name through the caller's
            # search_path.
            for proof in DEFINER_RPC_TOKEN_PROOF[r["proname"]]:
                assert proof in r["prosrc"], (r["proname"], proof)
            assert any(c.startswith("search_path=") for c in r["cfg"]), r["proname"]


def test_service_role_can_execute_every_backend_rpc(db_conn):
    if not _existing_roles(db_conn, ["service_role"]):
        pytest.skip("no service_role on this stack")
    rows = db_conn.execute(
        """
        SELECT p.proname,
               bool_and(has_function_privilege('service_role', p.oid, 'EXECUTE')) AS ok
          FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname = ANY(%s)
         GROUP BY p.proname
        """,
        (sorted(BACKEND_RPCS),),
    ).fetchall()
    present = {r["proname"]: r["ok"] for r in rows}
    absent = sorted(BACKEND_RPCS - present.keys())
    assert not absent, f"backend RPCs missing from the schema: {absent}"
    denied = sorted(name for name, ok in present.items() if not ok)
    assert not denied, f"service_role cannot execute backend RPCs: {denied}"


def test_service_role_can_execute_every_own_public_function(db_conn):
    # Broader than the RPC list: an RPC added without updating BACKEND_RPCS is
    # still caught here, because the backend only ever runs as service_role.
    if not _existing_roles(db_conn, ["service_role"]):
        pytest.skip("no service_role on this stack")
    rows = db_conn.execute(_OWN_ROUTINES, ("public",)).fetchall()
    denied = sorted(
        r["sig"]
        for r in rows
        if not db_conn.execute(
            "SELECT has_function_privilege('service_role', %s::oid, 'EXECUTE') AS ok",
            (r["oid"],),
        ).fetchone()["ok"]
    )
    assert not denied, f"service_role cannot execute: {denied}"


def test_new_functions_default_to_service_role_only(db_conn):
    # The default privileges are what keep the next migration's function off
    # /rest/v1/rpc for anon. db_conn is the migration role (postgres), so a
    # function created here gets exactly what a migration's would. Rolled back.
    roles = _existing_roles(db_conn, ("anon", "authenticated", "service_role"))
    if set(roles) != {"anon", "authenticated", "service_role"}:
        pytest.skip("needs the Supabase roles")
    with db_conn.transaction() as tx:
        db_conn.execute(
            "CREATE FUNCTION public._rls_2a_probe() RETURNS int "
            "LANGUAGE sql AS 'SELECT 1'"
        )
        db_conn.execute(
            "CREATE FUNCTION app_auth._rls_2a_probe() RETURNS int "
            "LANGUAGE sql AS 'SELECT 1'"
        )
        got = db_conn.execute(
            """
            SELECT r.role, s.schema,
                   has_function_privilege(r.role, s.schema || '._rls_2a_probe()',
                                          'EXECUTE') AS ok
              FROM unnest(ARRAY['anon','authenticated','service_role']) r(role)
             CROSS JOIN unnest(ARRAY['public','app_auth']) s(schema)
            """
        ).fetchall()
        raise psycopg.Rollback(tx)
    privs = {(r["schema"], r["role"]): r["ok"] for r in got}
    assert privs == {
        ("public", "anon"): False,
        ("public", "authenticated"): False,
        ("public", "service_role"): True,
        ("app_auth", "anon"): False,
        ("app_auth", "authenticated"): True,
        ("app_auth", "service_role"): True,
    }


def test_app_auth_helpers_are_executable_by_authenticated_and_service_only(db_conn):
    roles = _existing_roles(db_conn, ("anon", "authenticated", "service_role"))
    rows = db_conn.execute(_OWN_ROUTINES, ("app_auth",)).fetchall()
    assert {r["proname"] for r in rows} >= APP_AUTH_FUNCTIONS
    expect = {"anon": False, "authenticated": True, "service_role": True}
    wrong = sorted(
        f"{role}:{r['sig']}"
        for r in rows
        if r["proname"] in APP_AUTH_FUNCTIONS
        for role in roles
        if db_conn.execute(
            "SELECT has_function_privilege(%s, %s::oid, 'EXECUTE') AS ok",
            (role, r["oid"]),
        ).fetchone()["ok"] != expect[role]
    )
    assert not wrong, f"app_auth EXECUTE is wrong for: {wrong}"
    # app_auth must not be a PostgREST-exposed schema: config.toml lists
    # public and graphql_public only, and the helpers are not RPCs.
    config = (_BACKEND.parent / "supabase" / "config.toml").read_text(encoding="utf-8")
    exposed = re.search(r"^schemas\s*=\s*\[(.*?)\]", config, re.MULTILINE)
    assert exposed and "app_auth" not in exposed.group(1)


@pytest.mark.parametrize(
    ("claims", "expected"),
    [
        (None, None),                                              # no request
        ("", None),                                                # empty setting
        ('{"iss": "supabase-demo", "sub": "user_1", "role": "authenticated"}', None),
        ('{"sub": "user_1", "role": "authenticated"}', None),      # no issuer
        ('{"iss": "sapling-realtime", "sub": "user_1"}', None),    # 2e's token
        ('{"iss": "sapling-api", "sub": ""}', None),               # empty sub
        ('{"iss": "sapling-api"}', None),                          # no sub
        ('{"iss": "sapling-api", "sub": "user_1", "role": "authenticated"}', "user_1"),
    ],
)
def test_app_auth_uid_only_trusts_backend_minted_claims(db_conn, claims, expected):
    # set_config(..., is_local => true) is what PostgREST does per request; the
    # transaction keeps it off the shared session connection.
    with db_conn.transaction() as tx:
        if claims is not None:
            db_conn.execute("SELECT set_config('request.jwt.claims', %s, true)", (claims,))
        got = db_conn.execute("SELECT app_auth.uid() AS uid").fetchone()["uid"]
        raise psycopg.Rollback(tx)
    assert got == expected


def test_room_messages_privileges_are_member_read_only(db_conn):
    # Step 2e end state (20261109073255_room_messages_rls_enable.sql): RLS on,
    # anon holds nothing, authenticated holds SELECT only (gated by the member
    # policy below), and nobody but the backend (service_role) writes.
    # That anon reads no ROW is test_rls_policies_db.py::
    # test_room_messages_anon_reads_nothing (SQL) and
    # test_postgrest_refuses_every_table_to_the_anon_key above (the wire).
    roles = _existing_roles(db_conn, UNPRIVILEGED)
    if set(roles) != set(UNPRIVILEGED):
        pytest.skip("needs the anon and authenticated roles")
    assert db_conn.execute(
        "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.room_messages'::regclass"
    ).fetchone()["relrowsecurity"], "RLS is off on room_messages"
    allowed = {"anon": set(), "authenticated": {"SELECT"}}
    held = {
        (role, priv)
        for role in UNPRIVILEGED
        for priv in _ALL_TABLE_PRIVS
        if db_conn.execute(
            "SELECT has_table_privilege(%s, 'public.room_messages', %s) AS ok",
            (role, priv),
        ).fetchone()["ok"]
    }
    wrong = sorted(f"{role}:{priv}" for role, priv in held if priv not in allowed[role])
    missing = sorted(f"{role}:{priv}" for role, ps in allowed.items() for priv in ps
                     if (role, priv) not in held)
    assert not wrong, f"room_messages privileges outside the 2e plan: {wrong}"
    assert not missing, f"room_messages privileges missing: {missing}"


def test_updated_at_triggers_still_fire_after_the_execute_revoke(db_conn):
    # Trigger functions are permission-checked at CREATE TRIGGER, not at fire
    # time, so revoking EXECUTE on set_updated_at must not stop it. Run the
    # UPDATE as service_role (the backend's role) and roll it back.
    if not _existing_roles(db_conn, ["service_role"]):
        pytest.skip("no service_role on this stack")
    row = db_conn.execute("SELECT id FROM courses LIMIT 1").fetchone()
    if row is None:
        pytest.skip("no courses row to update")
    with db_conn.transaction() as tx:
        db_conn.execute("SET LOCAL ROLE service_role")
        db_conn.execute("UPDATE courses SET id = id WHERE id = %s", (row["id"],))
        # The trigger stamps now(), the transaction's start time; the row's
        # previous updated_at came from an earlier transaction.
        fired = db_conn.execute(
            "SELECT updated_at = now() AS fired FROM courses WHERE id = %s", (row["id"],)
        ).fetchone()["fired"]
        raise psycopg.Rollback(tx)
    assert fired, "set_updated_at did not fire"


# ── Step 2e: room_messages read policy for the Realtime JWT bridge ─────────
# 20261108210944_rls_room_messages_realtime.sql (the policy) and
# 20261109073255_room_messages_rls_enable.sql (RLS on, anon revoked). Who the
# policy admits is pinned in test_rls_policies_db.py (chat_world).

@pytest.mark.parametrize(
    ("claims", "expected"),
    [
        (None, None),
        ("", None),
        ('{"iss": "sapling-api", "sub": "user_1", "role": "authenticated"}', None),  # backend token
        ('{"iss": "supabase-demo", "sub": "user_1", "role": "authenticated"}', None),
        ('{"iss": "http://127.0.0.1:54321/auth/v1", "sub": "user_1"}', None),        # GoTrue
        ('{"sub": "user_1", "role": "authenticated"}', None),                       # no issuer
        ('{"iss": "sapling-realtime", "sub": ""}', None),
        ('{"iss": "sapling-realtime"}', None),
        ('{"iss": "sapling-realtime", "sub": "user_1", "role": "authenticated"}', "user_1"),
    ],
)
def test_app_auth_realtime_uid_only_trusts_realtime_claims(db_conn, claims, expected):
    with db_conn.transaction() as tx:
        if claims is not None:
            db_conn.execute("SELECT set_config('request.jwt.claims', %s, true)", (claims,))
        got = db_conn.execute("SELECT app_auth.realtime_uid() AS uid").fetchone()["uid"]
        raise psycopg.Rollback(tx)
    assert got == expected


def test_new_app_auth_helpers_pin_search_path_and_definer(db_conn):
    rows = db_conn.execute(
        "SELECT proname, prosecdef, coalesce(proconfig, '{}') AS cfg FROM pg_proc "
        "WHERE pronamespace = 'app_auth'::regnamespace "
        "AND proname IN ('realtime_uid', 'is_room_member_realtime')"
    ).fetchall()
    got = {r["proname"]: (r["prosecdef"], r["cfg"]) for r in rows}
    assert set(got) == {"realtime_uid", "is_room_member_realtime"}
    # Only the membership check reads past RLS; both pin an empty search_path.
    assert got["is_room_member_realtime"][0] is True
    assert got["realtime_uid"][0] is False
    for name, (_, cfg) in got.items():
        assert 'search_path=""' in cfg, f"app_auth.{name} does not pin search_path: {cfg}"


def test_room_messages_has_exactly_the_member_read_policy(db_conn):
    rows = db_conn.execute(
        """
        SELECT policyname, cmd, roles::text[] AS roles, coalesce(qual, '') AS qual,
               with_check
          FROM pg_policies WHERE schemaname = 'public' AND tablename = 'room_messages'
        """
    ).fetchall()
    assert [r["policyname"] for r in rows] == ["room_messages_select_member"]
    (pol,) = rows
    assert pol["cmd"] == "SELECT" and pol["roles"] == ["authenticated"]
    assert pol["with_check"] is None
    # Both readers, and nothing that trusts any other issuer.
    assert "app_auth.is_room_member(" in pol["qual"]
    assert "app_auth.is_room_member_realtime(" in pol["qual"]


# ── Schema hardening (20261203101453_schema_hardening_security.sql) ─────────

def _proconfig(db_conn, schema: str, name: str) -> list[list[str]]:
    rows = db_conn.execute(
        "SELECT coalesce(proconfig, '{}') AS cfg FROM pg_proc "
        "WHERE pronamespace = %s::regnamespace AND proname = %s",
        (schema, name),
    ).fetchall()
    return [r["cfg"] for r in rows]


def test_every_own_function_pins_its_search_path(db_conn):
    # Audit L4: five public functions had none. A function without one resolves
    # unqualified names through the CALLER's search_path. Every function a
    # migration creates, in public or app_auth, must carry SET search_path.
    unpinned = []
    for schema in ("public", "app_auth"):
        for r in db_conn.execute(_OWN_ROUTINES, (schema,)).fetchall():
            cfg = db_conn.execute(
                "SELECT coalesce(proconfig, '{}') AS cfg FROM pg_proc WHERE oid = %s::oid",
                (r["oid"],),
            ).fetchone()["cfg"]
            if not any(c.startswith("search_path=") for c in cfg):
                unpinned.append(f"{schema}.{r['sig']}")
    assert not unpinned, (
        f"functions with no pinned search_path: {sorted(unpinned)}. Add "
        "`SET search_path = ...` to the definition (CREATE OR REPLACE clears an "
        "earlier ALTER FUNCTION ... SET, so a replaced function must repeat it)."
    )


def test_match_course_chunks_keeps_its_scan_settings(db_conn):
    # Performance H2: without hnsw.iterative_scan the course / visibility
    # filters run after a 40-candidate scan of the WHOLE index and a scoped
    # search under-fills. The settings live on the function, and CREATE OR
    # REPLACE clears them: a migration that replaces match_course_chunks must
    # repeat the ALTER FUNCTION block of 20261203101453.
    cfgs = _proconfig(db_conn, "public", "match_course_chunks")
    assert len(cfgs) == 1, f"match_course_chunks has {len(cfgs)} overloads"
    cfg = dict(c.split("=", 1) for c in cfgs[0])
    version = db_conn.execute(
        "SELECT extversion AS v FROM pg_extension WHERE extname = 'vector'"
    ).fetchone()["v"]
    parts = tuple(int(x) for x in re.findall(r"\d+", version)[:3])
    assert int(cfg.get("hnsw.ef_search", "0")) >= 100, cfg
    if parts >= (0, 8, 0):
        assert cfg.get("hnsw.iterative_scan") == "relaxed_order", cfg
    # The body needs pgvector's `<=>`, so its schema must be on the pinned path.
    ext_schema = db_conn.execute(
        "SELECT n.nspname AS s FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace "
        "WHERE e.extname = 'vector'"
    ).fetchone()["s"]
    path = [p.strip().strip('"') for p in cfg["search_path"].split(",")]
    assert "public" in path and ext_schema in path, cfg


def test_reader_helpers_pin_search_path_and_definer(db_conn):
    rows = db_conn.execute(
        "SELECT proname, prosecdef, coalesce(proconfig, '{}') AS cfg FROM pg_proc "
        "WHERE pronamespace = 'app_auth'::regnamespace AND proname IN "
        "('effective_reader', 'chunk_in_reader_school', 'chunk_has_live_source', "
        " 'check_user_settings_display_held', 'refuse_banned_room_member')"
    ).fetchall()
    got = {r["proname"]: (r["prosecdef"], r["cfg"]) for r in rows}
    # effective_reader only reads settings; the rest read tables past RLS.
    assert {n: d for n, (d, _) in got.items()} == {
        "effective_reader": False,
        "chunk_in_reader_school": True,
        "chunk_has_live_source": True,
        "check_user_settings_display_held": True,
        "refuse_banned_room_member": True,
    }
    for name, (_, cfg) in got.items():
        assert 'search_path=""' in cfg, f"app_auth.{name} does not pin search_path: {cfg}"


_API = '{"iss": "sapling-api", "sub": "user_1", "role": "authenticated"}'
_REALTIME = '{"iss": "sapling-realtime", "sub": "user_1", "role": "authenticated"}'


@pytest.mark.parametrize(
    ("role", "claims", "expected"),
    [
        # A student's session: the token names the reader, never the argument.
        ("authenticated", _API, "user_1"),
        ("authenticated", _REALTIME, None),                       # the browser-held token
        ("authenticated", '{"iss": "supabase-demo", "sub": "user_1", "role": "authenticated"}', None),
        ("authenticated", "", None),
        ("authenticated", None, None),
        # The role claim alone is enough (a pooler that did not SET ROLE).
        (None, _API, "user_1"),
        (None, _REALTIME, None),
        (None, '{"iss": "supabase", "role": "anon"}', None),
        # Outside a user token the argument is believed: the backend's RPC call.
        ("service_role", '{"iss": "supabase", "role": "service_role"}', "someone_else"),
        ("service_role", None, "someone_else"),
        (None, None, "someone_else"),                              # migration role, direct SQL
        (None, "", "someone_else"),
    ],
)
def test_effective_reader_ignores_its_argument_under_a_user_token(db_conn, role, claims, expected):
    # Audit M1 / L1 (20261203101453): match_course_chunks and
    # chunk_in_reader_school take the reader as an argument a caller controls.
    if role and not _existing_roles(db_conn, [role]):
        pytest.skip(f"no {role} role on this stack")
    with db_conn.transaction() as tx:
        if role:
            db_conn.execute(f"SET LOCAL ROLE {role}")
        if claims is not None:
            db_conn.execute("SELECT set_config('request.jwt.claims', %s, true)", (claims,))
        got = db_conn.execute(
            "SELECT app_auth.effective_reader('someone_else') AS r"
        ).fetchone()["r"]
        raise psycopg.Rollback(tx)
    assert got == expected


def test_hardening_triggers_are_installed(db_conn):
    rows = db_conn.execute(
        """
        SELECT c.relname, t.tgname, p.pronamespace::regnamespace::text AS fn_schema, p.proname,
               t.tgenabled::text AS enabled
          FROM pg_trigger t
          JOIN pg_class c ON c.oid = t.tgrelid
          JOIN pg_proc p ON p.oid = t.tgfoid
         WHERE NOT t.tgisinternal
           AND t.tgname IN ('trg_user_settings_display_held', 'trg_room_members_not_banned')
        """
    ).fetchall()
    got = {(r["relname"], r["tgname"]): (r["fn_schema"], r["proname"], r["enabled"]) for r in rows}
    assert got == {
        ("user_settings", "trg_user_settings_display_held"):
            ("app_auth", "check_user_settings_display_held", "O"),
        ("room_members", "trg_room_members_not_banned"):
            ("app_auth", "refuse_banned_room_member", "O"),
    }


def test_the_service_key_buckets_are_private(db_conn):
    # Audit L8: issue screenshots and résumés are written with the service key
    # and stored as paths; neither is ever served by a public URL.
    if db_conn.execute("SELECT to_regclass('storage.buckets') AS t").fetchone()["t"] is None:
        pytest.skip("no storage schema on this stack")
    rows = db_conn.execute(
        "SELECT id, public FROM storage.buckets "
        "WHERE id IN ('issues-media-files', 'application_resumes')"
    ).fetchall()
    assert {r["id"]: r["public"] for r in rows} == {
        "issues-media-files": False, "application_resumes": False,
    }
