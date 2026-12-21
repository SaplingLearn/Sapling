"""Every service-role opt-out, with its reason (#115).

docs/security/rls-step2-plan.md §4.4: a request's PostgREST calls run as the
student (db/scope.py; the only mode since Trov #199), and each place that
deliberately keeps the service role (``@runs_as_service``, ``with service_scope()``, a
``service_route`` / ``admin_service_route`` dependency on an endpoint or a
router mount, or a direct ``service_route(request)`` call that marks one
request conditionally) bypasses RLS. ``learning/`` (the loop's stores) is
scanned with routes/, services/ and agents/. This test finds them all by AST and compares the
set with ``ALLOWLIST`` below, in the style of ``test_migration_naming.py``: a
new opt-out fails CI until it is listed here with a one-line reason, so it
shows up in review instead of quietly widening the service-role surface. A
removed one fails too, so the list never claims an opt-out that is gone.

(Outside a request every call is service role with no marker at all: lifespan
workers, the sweeper, scripts and seeds. Those are not listed.)
"""
from __future__ import annotations

import ast
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]

#: (file, function | "<prefix> <router>", kind) -> why it keeps the service role.
ALLOWLIST: dict[tuple[str, str, str], str] = {
    # ── Router mounts (main.py) ──
    ("main.py", "/api/admin admin_router", "admin_service_route"): "admin portal: every user's rows",
    ("main.py", "/api/admin/accounts admin_accounts_router", "admin_service_route"):
        "#804 seed/wipe/copy account tools: other users' rows",
    ("main.py", "/api/admin/accounts admin_account_sync_router", "admin_service_route"):
        "#804 cross-environment account copy",
    ("main.py", "/api/admin/analytics admin_analytics_router", "admin_service_route"):
        "events/llm_usage rollups (service-only tables)",
    ("main.py", "/api/admin/documents admin_documents_router", "admin_service_route"):
        "stuck-index listing + forced re-index (index_* lease, shared chunks)",
    ("main.py", "/api/admin/email admin_email_router", "admin_service_route"): "email_* tables are service-only",
    ("main.py", "/api/admin/jobs admin_jobs_router", "admin_service_route"):
        "#116 queue depth + dead letters (jobs is service-only)",
    ("main.py", "/api/admin/passkeys admin_passkeys_router", "admin_service_route"):
        "Admin → Passkeys: every admin's passkeys (admin_passkeys is service-only)",
    ("main.py", "/api/auth/passkeys auth_passkeys_router", "service_route"):
        "the admin passkey step-up itself: each handler checks the admin role; admin_passkeys / "
        "admin_passkey_challenges are service-only",
    ("main.py", "/api/admin/llm admin_llm_router", "admin_service_route"):
        "#119 ai_tiers / user_ai_plans / llm_usage are service-only",
    ("main.py", "/api/admin/promos admin_promos_router", "admin_service_route"):
        "Admin → Promos: promo_cards / promo_card_claims are service-only",
    ("main.py", "/api/admin/flags admin_flags_router", "admin_service_route"): "feature_flags is service-only",
    ("main.py", "/api/auth auth_handoff_router", "service_route"):
        "sec2 M2 handoff exchange: before a session exists; auth_handoff_consumptions is service-only",
    ("main.py", "/api/careers careers.router", "service_route"): "public; job_applications is service-only",
    ("main.py", "/api/card promo_card.router", "service_route"):
        "/card launch QR: public preview + claim; promo_cards / promo_card_claims are service-only",
    ("main.py", "/api/email email_router", "service_route"): "public unsubscribe; email_suppressions is service-only",
    ("main.py", "/api/internal internal_metrics_router", "service_route"):
        "server-to-server bearer; canopy_metrics() is service_role-only",
    ("main.py", "/api/internal/account-sync internal_account_sync_router", "service_route"):
        "server-to-server bearer account copy",
    ("main.py", "/api/newsletter newsletter_router", "service_route"): "public; newsletter_emails is service-only",
    ("main.py", "/api/journal journal_router", "service_route"):
        "public /news reads (published rows only); journal_articles is service-only",
    ("main.py", "/api/admin/journal admin_journal_router", "admin_service_route"):
        "Sapling Journal admin (drafts, upsert, delete); journal_articles is service-only",
    ("main.py", "/api/social social.router", "service_route"):
        "until step 2e: room_messages has no policies; invite join/owner transfer/teardown/"
        "friendships are cross-user (plan §6.3: social last)",
    ("main.py", "/api/learn/loop learn_loop.router", "service_route"):
        "learning loop (spec §13 A148): its tables are service-only (bucket E); every handler "
        "checks ownership in code, pinned by the cross-user matrix",
    ("main.py", "/api/learn/plans learn_plans.router", "service_route"):
        "Tutor plans: plans/plan_sessions are service-only like the loop's tables; every handler "
        "checks ownership in code (require_self; a plan is read by its owner's id)",
    ("main.py", "/api/admin/check-items admin_check_items_router", "admin_service_route"):
        "learning-loop check-item review queue (A113): check_items/reports are service-only",
    ("main.py", " mcp_oauth_router", "service_route"):
        "Sapling MCP public OAuth server (discovery, DCR, token): no session; mcp_* are service-only",
    ("services/mcp/writes.py", "save_note", "service_scope"):
        "Sapling MCP write tools: the provenance stamp (source/origin='mcp', the connection, review_state) is server-decided and a student's token cannot write it (trg_*_mcp_provenance); every check (scope, course picker, enrollment, ownership) ran as the student first and the write is filtered to the student's own rows",
    ("services/mcp/writes.py", "update_note", "service_scope"):
        "Sapling MCP write tools: the provenance stamp (source/origin='mcp', the connection, review_state) is server-decided and a student's token cannot write it (trg_*_mcp_provenance); every check (scope, course picker, enrollment, ownership) ran as the student first and the write is filtered to the student's own rows",
    ("services/mcp/writes.py", "add_deadline", "service_scope"):
        "Sapling MCP write tools: the provenance stamp (source/origin='mcp', the connection, review_state) is server-decided and a student's token cannot write it (trg_*_mcp_provenance); every check (scope, course picker, enrollment, ownership) ran as the student first and the write is filtered to the student's own rows",
    ("services/mcp/writes.py", "update_deadline", "service_scope"):
        "Sapling MCP write tools: the provenance stamp (source/origin='mcp', the connection, review_state) is server-decided and a student's token cannot write it (trg_*_mcp_provenance); every check (scope, course picker, enrollment, ownership) ran as the student first and the write is filtered to the student's own rows",
    ("services/mcp/bugs.py", "report_bug", "service_scope"):
        "Sapling MCP report_bug: source='mcp' and the connection on issue_reports are server-decided (trg_issue_reports_mcp_provenance); the row is the token's student's, after the bugs switch and the abuse limit",
    ("services/mcp/store.py", "claim_request", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "decide_request", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "delete_expired_requests", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "delete_expired_tokens", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "get_client", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "get_code", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "get_connection", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "get_request", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "get_token", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "insert_client", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "insert_connection", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "insert_request", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "insert_tokens", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "live_connections", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "redeem_code", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "revoke_connection", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "revoke_connection_tokens", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "revoke_token", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "set_request_connection", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "touch_connection", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    ("services/mcp/store.py", "update_connection", "runs_as_service"): "the four mcp_* tables are service-only (Sapling MCP OAuth clients, grants, hashed tokens, auth codes); callers check the session subject or the verified token first",
    # ── Endpoints ──
    ("routes/learn.py", "delegate", "service_route"):  # _loop_delegate's closure
        "spec §13 A148: a /api/learn request the loop gate hands to a loop handler runs as the "
        "loop router does",
    ("services/study/daily.py", "_quiz_v2_rows", "runs_as_service"):
        "the student's own finished quiz v2 sessions, filtered on user_id; the table is service-only",
    ("services/loop/posed.py", "posed_items", "runs_as_service"):
        "A93/A101 scan set over service-only loop tables; called by the loop and the notes/flashcards guard",
    ("services/quiz/submission.py", "_claim_quiz_evidence", "runs_as_service"):
        "quiz_evidence_claims is a service-only loop table (A148)",
    ("routes/auth.py", "google_login", "service_route"): "OAuth redirect: no session yet",
    ("routes/auth.py", "google_callback", "service_route"):
        "OAuth callback: no session yet; upserts users/oauth_tokens/newsletter_emails (account state)",
    ("routes/auth.py", "pending_status", "service_route"):
        "unapproved sign-in (pending token, no session): reads the waitlist (newsletter_emails)",
    ("routes/auth.py", "pending_join", "service_route"):
        "unapproved sign-in (pending token, no session): writes the waitlist (newsletter_emails)",
    ("routes/auth.py", "mint_test_session", "service_route"):
        "local/test-only session minter: runs before a session exists",
    ("routes/auth.py", "logout", "service_route"):
        "writes users.sessions_valid_after; users is SELECT-only for students",
    ("routes/academics.py", "get_semesters", "service_route"): "public catalog read, no session",
    ("routes/calendar_connect.py", "calendar_callback", "service_route"):
        "Google redirect: no session, user from the signed state cookie",
    ("routes/gamification.py", "get_leaderboard", "service_route"):
        "cross-user projection (everyone's weekly XP); scope + privacy applied in code",
    ("routes/onboarding.py", "get_onboarding_term", "service_route"):
        "public catalog read (the onboarding term's label), no session",
    ("routes/onboarding.py", "search_courses", "service_route"): "public catalog search, no session",
    ("routes/onboarding.py", "save_onboarding_profile", "service_scope"):
        "users.onboarding_completed: users is SELECT-only for students",
    ("routes/profile.py", "check_username", "service_route"): "unauthenticated; looks at other users' usernames",
    ("routes/profile.py", "get_public_profile", "service_route"):
        "cross-user projection (anonymous too); creates the target's missing rows; visibility in code",
    ("routes/profile.py", "get_roles", "service_route"):
        "roles of any live user; needs a session (anonymous is a 401)",
    ("services/quiz/limits.py", "_daily_spend_exceeded", "runs_as_service"): "llm_usage is service-only (bucket E)",
    # ── Learning loop stores (spec §13 A148: its tables are service-only) ──
    ("learning/help_ledger.py", "record_help", "runs_as_service"): "help ledger (learning_reveals) is service-only (A148); reached from quiz, notes, flashcards",
    ("learning/help_ledger.py", "record_posed", "runs_as_service"): "help ledger (learning_reveals) is service-only (A148); reached from quiz, notes, flashcards",
    ("learning/help_ledger.py", "mark_graded", "runs_as_service"): "help ledger (learning_reveals) is service-only (A148); reached from quiz, notes, flashcards",
    ("learning/help_ledger.py", "max_help", "runs_as_service"): "help ledger (learning_reveals) is service-only (A148); reached from quiz, notes, flashcards",
    ("learning/help_ledger.py", "max_help_many", "runs_as_service"): "help ledger (learning_reveals) is service-only (A148); reached from quiz, notes, flashcards",
    ("learning/help_ledger.py", "earliest_open_pose", "runs_as_service"): "help ledger (learning_reveals) is service-only (A148); reached from quiz, notes, flashcards",
    ("learning/help_ledger.py", "ungraded_posed_window", "runs_as_service"): "help ledger (learning_reveals) is service-only (A148); reached from quiz, notes, flashcards",
    ("learning/reveal_store.py", "record_reveals", "runs_as_service"): "learning_reveals is service-only (A148)",
    ("learning/reveal_store.py", "record_unscanned", "runs_as_service"): "learning_reveals is service-only (A148)",
    ("learning/reveal_store.py", "unscanned_since", "runs_as_service"): "learning_reveals is service-only (A148)",
    ("learning/void_store.py", "voided_event_ids", "runs_as_service"): "learning_evidence_voids is service-only (A148)",
    ("learning/void_store.py", "voided_by_node", "runs_as_service"): "learning_evidence_voids is service-only (A148)",
    ("learning/void_store.py", "voided_sessions", "runs_as_service"): "learning_evidence_voids is service-only (A148)",
    ("learning/misconceptions.py", "record", "runs_as_service"): "misconceptions + its RPCs are service-only (A148)",
    ("learning/misconceptions.py", "resolve", "runs_as_service"): "misconceptions + its RPCs are service-only (A148)",
    ("learning/misconceptions.py", "open_keys", "runs_as_service"): "misconceptions + its RPCs are service-only (A148)",
    ("learning/misconceptions.py", "open_for", "runs_as_service"): "misconceptions + its RPCs are service-only (A148)",
    ("learning/misconceptions.py", "rollup", "runs_as_service"): "misconceptions + its RPCs are service-only (A148)",
    ("learning/evidence_transaction.py", "read_receipt", "runs_as_service"): "the evidence transaction RPCs are service_role-only (A148)",
    ("learning/evidence_transaction.py", "commit_evidence_transaction", "runs_as_service"): "the evidence transaction RPCs are service_role-only (A148)",
    ("learning/evidence_transaction.py", "void_pending", "runs_as_service"): "the evidence transaction RPCs are service_role-only (A148)",
    ("learning/evidence_transaction.py", "commit_void_transaction", "runs_as_service"): "the evidence transaction RPCs are service_role-only (A148)",
    ("learning/learner_state.py", "read_states", "runs_as_service"): "learner_state is service-only (A148)",
    ("learning/review.py", "_scheduled_concept_count", "runs_as_service"): "learner_state is service-only (A148); Flashcards' rating and the quiz's results block reach learning/review.py as the student",
    ("learning/review.py", "item_for_check", "runs_as_service"): "learner_state is service-only (A148); Flashcards' rating and the quiz's results block reach learning/review.py as the student",
    ("learning/review.py", "_due_concepts", "runs_as_service"): "learner_state is service-only (A148); Flashcards' rating and the quiz's results block reach learning/review.py as the student",
    ("learning/review.py", "_next_due_for_concept", "runs_as_service"): "learner_state is service-only (A148); Flashcards' rating and the quiz's results block reach learning/review.py as the student",
    ("learning/review.py", "item", "runs_as_service"): "check_items is a service-only course asset (A148); the quiz's results block (quiz_learning._servable_due_count) builds Study's due queue as the student",
    ("learning/prequestion_store.py", "store_answer", "runs_as_service"): "learning_prequestions is service-only (A148)",
    ("learning/prequestion_store.py", "stored_answer", "runs_as_service"): "learning_prequestions is service-only (A148)",
    ("learning/prequestion_store.py", "releases", "runs_as_service"): "learning_prequestions is service-only (A148)",
    ("learning/loop_state_store.py", "recent_evidence", "runs_as_service"): "reads service-only loop tables (A148)",
    ("learning/loop_state_store.py", "revealed_hashes", "runs_as_service"): "reads service-only loop tables (A148)",
    ("learning/loop_state_store.py", "_answered_prequestion_hashes", "runs_as_service"): "reads service-only loop tables (A148)",
    ("learning/loop_state_store.py", "reported_hashes", "runs_as_service"): "reads service-only loop tables (A148)",
    ("learning/item_reports.py", "record_report", "runs_as_service"): "check_item_reports/reviews + RPCs are service-only (A148)",
    ("learning/item_reports.py", "decide", "runs_as_service"): "check_item_reports/reviews + RPCs are service-only (A148)",
    ("learning/item_reports.py", "review_statuses", "runs_as_service"): "check_item_reports/reviews + RPCs are service-only (A148)",
    ("learning/item_reports.py", "audit_holds", "runs_as_service"):
        "PR #866 Z09: check_item_audits and check_item_reviews are service-only (A148); the drafting write reads them",
    ("learning/item_reports.py", "retired_items", "runs_as_service"): "check_item_reports/reviews + RPCs are service-only (A148)",
    ("learning/item_reports.py", "report_counts", "runs_as_service"): "check_item_reports/reviews + RPCs are service-only (A148)",
    ("learning/item_reports.py", "reviews", "runs_as_service"): "check_item_reports/reviews + RPCs are service-only (A148)",
    ("services/ai_budget.py", "_load_rows", "runs_as_service"): "llm_usage / ai_tutor_daily_calls are service-only (bucket E)",
    ("services/ai_budget.py", "count_tutor_call", "runs_as_service"): "llm_usage / ai_tutor_daily_calls are service-only (bucket E)",
    ("services/ai_budget.py", "_tutor_calls_today", "runs_as_service"): "llm_usage / ai_tutor_daily_calls are service-only (bucket E)",
    ("services/ai_budget.py", "_check_platform", "runs_as_service"): "llm_usage / ai_tutor_daily_calls are service-only (bucket E)",
    ("services/checklist_budget.py", "_call", "runs_as_service"): "checklist_budget_* RPCs and tables are service-only (A148)",
    ("services/check_item_service.py", "retire_items_for_documents", "runs_as_service"): "check_items is a service-only course asset (A148)",
    ("services/check_item_service.py", "claim_undrafted_documents", "runs_as_service"):
        "draft on enable: check_items is a service-only course asset (A148); the delegating legacy start reaches it",
    ("services/check_item_service.py", "_with_live_sources", "runs_as_service"):
        "A23: an item's source documents are its uploaders', never the reader's (live or not)",
    ("services/quiz_learning.py", "_open_misconceptions", "runs_as_service"):
        "misconceptions is service-only (A148); the quiz plan reads it (A143, A146)",
    ("services/quiz_learning.py", "_bank_keys", "runs_as_service"):
        "check_items is a service-only course asset (A148); the quiz plan reads its keys (A144)",
    ("services/check_item_service.py", "retire_items_for_uploader", "runs_as_service"): "check_items is a service-only course asset (A148)",
    ("services/check_item_service.py", "generate_for_document", "runs_as_service"):
        "PR #866 Z14: upload-time drafting is backend work on a course asset (check_items and its "
        "bookkeeping are service-only, A148); it runs in the upload's post-roll and drafting pool",
    ("services/check_item_service.py", "_write_drafting", "runs_as_service"):
        "PR #866 Z66: documents.check_items_status/_at are backend bookkeeping, outside the "
        "student's column UPDATE grant; written from the upload's post-roll and the drafting pool",
    # Schema audit 2026-12, L6: a quiz attempt's completion, score, answers, mastery
    # snapshot and discard are server-decided; a student's token cannot UPDATE
    # quiz_attempts (20261203211919). Each write pins user_id in its filter.
    ("services/quiz/submission.py", "submit_quiz", "service_scope"):
        "L6: the submit claim, the score + answers, the mastery snapshot (attempt loaded as the student first)",
    ("services/quiz/submission.py", "_release_submit_claim", "service_scope"):
        "L6: hands back this request's own submit claim (filter: id + user_id + its stamp)",
    ("services/quiz/attempts.py", "abandon_attempt", "service_scope"):
        "L6: the discard claim on an attempt the route loaded as the student",
    # #597: /answer's quiz_responses INSERT is still a write a STUDENT's token
    # could do (it holds INSERT + an owner-scoped policy keyed through
    # quiz_attempts.user_id, 20261108094129/094130) and this opt-out does not
    # widen it: the function writes the same columns into the same table and
    # nothing at all into quiz_attempts. What it buys is the ROW LOCK that
    # makes the write atomic — `SELECT … FOR KEY SHARE` on quiz_attempts, which
    # under RLS applies that table's UPDATE policy as well as its SELECT one,
    # and 20261203211919 §5 revokes UPDATE and drops quiz_attempts_update_own
    # from authenticated. So a student-token caller cannot take the lock at
    # all, and without the lock the function is only the pre-read again one
    # statement lower down. The owner is re-checked INSIDE the function (it
    # runs with RLS behind it), and EXECUTE is granted to service_role alone,
    # because PostgREST exposes every public-schema function and the frontend
    # ships the anon key.
    ("services/quiz/attempts.py", "_insert_response_if_attempt_open", "service_scope"):
        "#597: the only role that can take the quiz_attempts row lock the atomic answer "
        "claim needs; same columns a student token could already insert, owner re-checked",
    ("services/quiz/attempts.py", "_sweep_abandoned", "service_scope"):
        "L6: stamps the caller's own stale attempts abandoned (ids read as the student)",
    # Learning system, server-only columns (20261206190000_learning_system_server_only_columns):
    # a student's token may not INSERT or UPDATE them; each write is the backend's.
    ("learning/loop_state_store.py", "save_loop_state", "service_scope"):
        "sessions.loop_state/loop_state_rev are server-only; the loop handler checked the session is the caller's",
    ("learning/session_close.py", "store_close", "service_scope"):
        "sessions.close_json/close_phase are server-only; filter: id + user_id + close_json null",
    ("learning/learner_brief.py", "store_brief", "service_scope"):
        "sessions.loop_brief is server-only; filter: id + user_id",
    ("services/tutor/messages.py", "save_message_sync", "service_scope"):
        "messages.activity_json is server-only; only a loop turn's reply carries it, on a session its handler checked",
    ("services/plans/store.py", "set_session_started", "service_scope"):
        "sessions.plan_id is server-only; the tutor session was just opened for the plan's owner",
    ("services/plans/store.py", "release_session_start", "service_scope"):
        "sessions.plan_id is server-only; undoes set_session_started on the same session",
    ("services/grounding/passages.py", "course_chunk_coverage", "runs_as_service"):
        "L2: the quiz's coverage COUNT filtered on course_chunks.uploader_id, which the token cannot read; never text",
    # ── Services ──
    ("services/academics.py", "resolve_offering", "service_scope"): "on-demand course_offerings insert (catalog)",
    ("services/academics.py", "school_peer_user_ids", "runs_as_service"): "reads other students' enrollments",
    ("services/graph_service.py", "_catalog_course_ids", "service_scope"):
        "reads past RLS which course ids are typed courses, to leave them OUT of a graph others see",
    ("services/chunk_visibility.py", "withdraw_moved_document_chunks", "runs_as_service"):
        "a course move rewrites shared course_chunks + both ledgers, like a deletion's withdrawal",
    ("services/documents/library.py", "_write_move", "runs_as_service"):
        "a course move writes the drafting mark and index_* (backend columns) with the student's validated filing",
    ("services/custom_courses.py", "_write_owned", "service_scope"):
        "a typed course's code/name/credits: courses is SELECT-only for a student's token; owner-scoped",
    ("services/custom_courses.py", "update_owned_course", "service_scope"):
        "reads the course past RLS to answer 404 for anything but the caller's own typed course",
    ("services/custom_courses.py", "fill_code_from_syllabus", "service_scope"):
        "a syllabus fills the empty code of the uploader's own typed course (courses is SELECT-only for a student)",
    ("services/custom_courses.py", "owned_course_ids_of", "service_scope"):
        "the student's own typed courses, for the opt-out's item retirement (runs as a background task)",
    ("services/custom_courses.py", "offering_courses", "service_scope"):
        "reads past RLS which offerings are of typed courses and whose (A172 source rule, never returned)",
    ("services/custom_courses.py", "owned_course_ids", "service_scope"):
        "reads past RLS which course ids are typed courses, to hide them from staff and backfills",
    ("services/custom_courses.py", "create_owned_course", "service_scope"):
        "a student's typed course: courses is SELECT-only for a student's token",
    ("services/custom_courses.py", "foreign_owned", "service_scope"):
        "reads past RLS whether a course id is ANOTHER student's typed course (refuse, never return it)",
    ("services/account_credentials.py", "_retry_delete", "runs_as_service"):
        "after the account delete's response: oauth_tokens/gradescope_credentials of a now-deleted account",
    ("services/achievement_service.py", "check_achievements", "runs_as_service"): "awards are server decisions",
    ("services/achievement_service.py", "get_user_stat", "runs_as_service"): "achievement counters",
    ("services/achievement_service.py", "grant_linked_cosmetics", "runs_as_service"): "cosmetic awards",
    ("services/admin_audit.py", "log_admin_action", "runs_as_service"): "admin_audit_log is service-only",
    ("services/auth_guard.py", "_read_account_state", "service_scope"):
        "decides whether the subject is a live account; runs before identity is trusted",
    ("services/auth_guard.py", "require_admin_role", "service_scope"): "authorization read of user_roles",
    ("services/admin_passkeys/store.py", "passkey_ids", "runs_as_service"): "admin_passkeys / admin_passkey_challenges are service-only; the admin passkey step-up",
    ("services/admin_passkeys/store.py", "list_passkeys", "runs_as_service"): "admin_passkeys / admin_passkey_challenges are service-only; the admin passkey step-up",
    ("services/admin_passkeys/store.py", "ceremony_rows", "runs_as_service"): "admin_passkeys / admin_passkey_challenges are service-only; the admin passkey step-up",
    ("services/admin_passkeys/store.py", "find_by_credential", "runs_as_service"): "admin_passkeys / admin_passkey_challenges are service-only; the admin passkey step-up",
    ("services/admin_passkeys/store.py", "insert_passkey", "runs_as_service"): "admin_passkeys / admin_passkey_challenges are service-only; the admin passkey step-up",
    ("services/admin_passkeys/store.py", "record_use", "runs_as_service"): "admin_passkeys / admin_passkey_challenges are service-only; the admin passkey step-up",
    ("services/admin_passkeys/store.py", "delete_passkey", "runs_as_service"): "admin_passkeys / admin_passkey_challenges are service-only; the admin passkey step-up",
    ("services/admin_passkeys/store.py", "delete_all_passkeys", "runs_as_service"): "admin_passkeys / admin_passkey_challenges are service-only; the admin passkey step-up",
    ("services/admin_passkeys/store.py", "open_challenge", "runs_as_service"): "admin_passkeys / admin_passkey_challenges are service-only; the admin passkey step-up",
    ("services/admin_passkeys/store.py", "consume_challenge", "runs_as_service"): "admin_passkeys / admin_passkey_challenges are service-only; the admin passkey step-up",
    ("services/admin_passkeys/store.py", "account_email", "runs_as_service"):
        "the admin's own email, the passkey's account label (users is SELECT-only, own row)",
    ("services/admin_passkeys/store.py", "admins_overview", "runs_as_service"):
        "Admin → Passkeys: every admin's roles, email and passkey count (cross-user)",
    ("services/auth_guard.py", "_checker", "service_scope"): "require_role: authorization read of user_roles",
    ("services/chunk_visibility.py", "record_contributors", "runs_as_service"): "course_chunk_contributors ledger",
    ("services/chunk_visibility.py", "record_sources", "runs_as_service"): "course_chunk_sources ledger",
    ("services/chunk_visibility.py", "shared_in_reader_school", "runs_as_service"):
        "chunks_for_ids' school rule (chunk_in_reader_school in code): the source ledger and other students' documents, ids and school ids only",
    ("services/chunk_visibility.py", "resync_user_chunk_visibility", "runs_as_service"):
        "rewrites shared course_chunks visibility",
    ("services/chunk_visibility.py", "withdraw_document_chunks", "runs_as_service"):
        "rewrites shared course_chunks + ledgers",
    ("services/jobs.py", "enqueue", "runs_as_service"):
        "#116 job queue: jobs + enqueue_job are service-only; enqueued from request paths (refresh_course_context)",
    ("services/course_context_service.py", "_read_course_context", "runs_as_service"):
        "class aggregate behind a shared per-process cache",
    ("services/course_context_service.py", "update_course_context", "runs_as_service"):
        "class stats over every classmate (silently wrong under a user scope)",
    ("services/document_indexing.py", "index_document", "runs_as_service"):
        "owns documents.index_* lease + shared course_chunks",
    ("services/document_indexing.py", "requeue_document", "runs_as_service"):
        "Trash restore resets documents.index_* (not granted to authenticated); caller checked ownership",
    ("services/document_jobs.py", "stage_upload", "runs_as_service"):
        "#116 document_uploads is service-only (bucket E): staged upload bytes",
    ("services/document_jobs.py", "enqueue_process", "runs_as_service"):
        "#116 jobs + document_uploads are service-only",
    ("services/document_jobs.py", "take_back", "runs_as_service"): "#116 document_uploads stage swap",
    ("services/document_jobs.py", "read_status", "runs_as_service"): "#116 document_uploads progress poll",
    ("services/document_jobs.py", "read_result", "runs_as_service"): "#116 document_uploads outcome",
    ("services/document_jobs.py", "job_status", "runs_as_service"): "#116 jobs is service-only",
    ("services/document_jobs.py", "fail_if_running", "runs_as_service"):
        "#116 document_uploads: record a dead-lettered job",
    ("services/document_jobs.py", "clear_result", "runs_as_service"):
        "#116 document_uploads: drop a delivered outcome",
    ("services/document_jobs.py", "finish_inline", "runs_as_service"):
        "#116 document_uploads: record an inline run's outcome",
    ("services/documents/library.py", "_restore_without_request_id", "runs_as_service"):
        "Trash restore that collides on documents_user_request_key clears documents.request_id "
        "(not granted to authenticated); caller checked ownership",
    ("services/documents/persistence.py", "_persist_document", "service_scope"):
        "the upload's documents insert carries the server's share decision (shareability, its "
        "confidence, share_block_reason), the index_* queue columns and the kept original's "
        "blob_sha256 (#1087); routes passed require_self",
    ("services/documents/originals.py", "_svc", "service_scope"):
        "#1087 uploaded originals: document_blobs / document_blob_blocks are service-only, and the "
        "upload's text reuse reads classmates' documents rows by blob_sha256 in the uploader's "
        "school (only the text of byte-identical files, re-sealed for the uploader's own row)",
    ("services/documents_read.py", "saved_document", "runs_as_service"):
        "#116 reads back the uploader's own row the worker saved (select * incl. index columns)",
    ("services/mail/service.py", "is_suppressed", "runs_as_service"): "email_suppressions/email_alert_suppressions",
    ("services/mail/service.py", "notification_opt_out_hashes", "runs_as_service"): "every user's opt-out",
    ("services/mail/service.py", "send_email", "runs_as_service"): "email_sends + the suppression tables",
    ("services/mail/service.py", "suppress", "runs_as_service"): "email_suppressions/email_alert_suppressions",
    ("services/mail/service.py", "suppressions_for", "runs_as_service"): "a batch's read of the suppression tables",
    ("services/mail/service.py", "unsuppress", "runs_as_service"): "email_suppressions/email_alert_suppressions",
    ("services/events_service.py", "_flush_batch", "runs_as_service"): "events/llm_usage are service-only",
    ("services/events_service.py", "_flush_rows_individually", "runs_as_service"): "events/llm_usage",
    ("services/events_service.py", "_insert_late", "runs_as_service"): "events/llm_usage",
    ("services/feature_flags.py", "_user_roles", "service_scope"):
        "flag store (service-only, read before identity is settled)",
    ("services/feature_flags.py", "read_config", "service_scope"):
        "flag store (service-only, read before identity is settled)",
    ("services/feature_flags.py", "_read_version", "service_scope"):
        "#117 flag store's version row (cross-replica cache bust)",
    ("services/graph_service.py", "ensure_user_exists", "runs_as_service"): "inserts a users row",
    ("services/graph_service.py", "_erase_node_loop_rows", "runs_as_service"):
        "PR #866 C9: a deleted node's loop rows (posttest_*, the teach-prompt erase RPC) are service-only (A148)",
    ("services/tutor/sessions.py", "_erase_session_text", "runs_as_service"):
        "PR #866 C8: a deleted session's teach-prompt text, through a service-only erase RPC (A148)",
    ("services/graph_service.py", "aensure_user_exists", "runs_as_service"):
        "inserts a users row (#117 async twin)",
    # Schema audit 2026-12, L6: mastery is server-decided. A student's token cannot
    # write graph_nodes.mastery_* / times_studied / last_studied_at, call
    # apply_mastery_delta or insert into node_mastery_events (20261203211919).
    ("services/graph_service.py", "_set_initial_mastery", "runs_as_service"):
        "L6: a starting mastery on the node the caller just created (filter: id + user_id + untouched)",
    # Schema audit 2026-12, L5: gradescope_credentials is service-only (20261203211919).
    # Every function refuses an id that is not the request's own session subject
    # (credentials._own_row), which replaces the token's own-row policy.
    ("services/gradescope/credentials.py", "_write_connection_state", "runs_as_service"):
        "L5: sync bookkeeping on the caller's own credentials row",
    ("services/gradescope/credentials.py", "_load_creds", "runs_as_service"):
        "L5: the caller's own sealed Gradescope session",
    ("services/gradescope/credentials.py", "_convert_password_row", "runs_as_service"):
        "L5: replaces the caller's own legacy password row with its session",
    ("services/gradescope/credentials.py", "connection_status", "runs_as_service"):
        "L5: the caller's own connection state (no secret leaves the function)",
    ("services/gradescope/credentials.py", "_save_creds", "runs_as_service"):
        "L5: upsert of the caller's own credentials row",
    ("services/gradescope/credentials.py", "delete_creds", "runs_as_service"):
        "L5: the caller disconnects their own Gradescope account",
    ("services/gradescope/jobs.py", "stage_sync", "runs_as_service"):
        "#116 gradescope_syncs is service-only (bucket E): staged sync",
    ("services/gradescope/jobs.py", "enqueue_sync", "runs_as_service"):
        "#116 jobs + gradescope_syncs are service-only",
    ("services/gradescope/jobs.py", "take_back", "runs_as_service"): "#116 gradescope_syncs stage swap",
    ("services/gradescope/jobs.py", "read_status", "runs_as_service"): "#116 gradescope_syncs outcome poll",
    ("services/gradescope/jobs.py", "job_status", "runs_as_service"): "#116 jobs is service-only",
    ("services/gradescope/jobs.py", "fail_if_running", "runs_as_service"):
        "#116 gradescope_syncs: record a dead-lettered job",
    ("services/gradescope/jobs.py", "finish_inline", "runs_as_service"):
        "#116 gradescope_syncs: an inline run records its outcome",
    ("services/gradescope/jobs.py", "latest_sync", "runs_as_service"):
        "#116 gradescope_syncs: the status route's read (filtered to the caller)",
    ("services/legal.py", "record_acceptances", "service_scope"):
        "legal_acceptances is service-only (bucket E): the Terms/Privacy versions accepted at onboarding",
    ("services/ai_plans/limits.py", "daily_limit_usd", "runs_as_service"):
        "ai_tiers / user_ai_plans are service-only (bucket E); ai_budget reads the plan's limit",
    ("services/llm_budget.py", "read_status", "runs_as_service"):
        "#119 ai_tiers / user_ai_plans / llm_usage are service-only (bucket E)",
    ("services/profile/deletion.py", "delete_account", "service_scope"): "users.deleted_at: account state",
    ("services/profile/full_export.py", "_page", "runs_as_service"):
        "the student's own data export (require_self): many exported tables are service-only "
        "(learning loop, plans, quiz v2); every read is filtered to the student's id or their "
        "own parent rows' ids, and each row's owner is re-checked",
    ("services/profiles.py", "get_display_name", "runs_as_service"): "other users' names",
    ("services/profiles.py", "get_display_names", "runs_as_service"): "other users' names",
    ("services/profiles.py", "live_user_ids", "runs_as_service"):
        "other users' account state (deleted_at) for cross-user lists",
    ("services/request_limits.py", "_claim_db", "service_scope"):
        "#117 rate limiter: rate_limit_hits + claim_rate_limit() are service-only",
    ("services/request_limits.py", "_aclaim_db", "service_scope"):
        "#117 rate limiter: the async twin of _claim_db",
    ("services/request_limits.py", "_refund_db", "service_scope"):
        "#117 rate limiter: deletes the call's own rate_limit_hits row",
    ("services/pg_lease.py", "_claim_db", "service_scope"):
        "#117 pg_lease: app_leases + claim_lease() are service-only",
    ("services/pg_lease.py", "_renew_db", "service_scope"):
        "#117 pg_lease: renew_lease() extends the caller's own lease",
    ("services/auth/handoff.py", "_consume_jti", "service_scope"):
        "sec2 M2: auth_handoff_consumptions + consume_auth_handoff() are service-only",
    ("services/pg_lease.py", "_release_db", "service_scope"):
        "#117 pg_lease: release_lease() drops the caller's own lease",
    ("services/tutor_sessions.py", "_store_row", "runs_as_service"):
        "#117 stateless_tutor_sessions: tutor_pending_sessions is service-only (bucket E)",
    ("services/tutor_sessions.py", "_astore_row", "runs_as_service"):
        "#117 stateless_tutor_sessions: the async twin of _store_row",
    ("services/tutor_sessions.py", "_store_stash", "runs_as_service"):
        "#117 stateless_tutor_sessions: stash_tutor_session() is service_role-only",
    ("services/tutor_sessions.py", "_store_discard", "runs_as_service"):
        "#117 stateless_tutor_sessions: discard_tutor_session() is service_role-only",
    ("services/tutor_sessions.py", "_store_rename", "runs_as_service"):
        "#117 stateless_tutor_sessions: renames the caller's own pending row",
    ("services/tutor_sessions.py", "amaterialize_stored", "runs_as_service"):
        "#117 stateless_tutor_sessions: materialize_tutor_session() writes the caller's "
        "own sessions row + greeting from the service-only pending row",
    ("services/tutor_sessions.py", "materialize_stored", "runs_as_service"):
        "#117 stateless_tutor_sessions: the sync twin of amaterialize_stored (learning-loop routes)",
    ("services/tutor_sessions.py", "_store_claim", "runs_as_service"):
        "#117 stateless_tutor_sessions: claims and tombstones the caller's own pending row (loop close)",
    ("services/tutor_sessions.py", "_store_release", "runs_as_service"):
        "#117 stateless_tutor_sessions: drops the caller's claim tombstone once the close stored the row",
    ("services/rag_service.py", "index_document_chunks", "runs_as_service"): "shared content-addressed chunks",
    ("services/rag_service.py", "index_document_chunks_detailed", "runs_as_service"): "shared chunks",
    ("services/rag_service.py", "_uploaders_of", "runs_as_service"):
        "M6 per-uploader cap: uploader ids of rows already retrieved for this reader, never text",
    ("services/rag_service.py", "_own_chunk_ids", "runs_as_service"):
        "own_only retrieval: uploader / contributor ids of rows already retrieved for this reader, never text",
    # The scope="documents" read (study guides, quiz v2, tutor attachments):
    # its three reads name what a student's token cannot (course_chunk_sources,
    # `embedding`, `visibility`/`uploader_id`), so as the student it failed
    # every time and the generators silently lost their passages.
    ("services/rag_service.py", "_ledger_rows", "runs_as_service"):
        "course_chunk_sources is service-only: chunk ids of documents the caller proved are the reader's own",
    ("services/rag_service.py", "_chunk_embeddings", "runs_as_service"):
        "embedding is not the student's column: vectors of those chunks, ranked in code, never text",
    ("services/rag_service.py", "chunks_for_ids", "runs_as_service"):
        "the #629 visibility rule for the ONE named reader, applied in code (shared, uploaded or contributed)",
    ("services/social_cache_service.py", "get_cached_summary", "runs_as_service"): "room_summaries cache",
    ("services/social_cache_service.py", "invalidate", "runs_as_service"): "room_summaries cache",
    ("services/social_cache_service.py", "save_summary", "runs_as_service"): "room_summaries cache",
    ("services/streak_service.py", "touch_streak", "runs_as_service"): "users streak columns",
    ("services/users_search.py", "paginate_users", "runs_as_service"): "admin directory of every user",
    # Quiz v2 §3.5b: chunk_profiles is service-only (bucket E). A profile
    # describes a chunk, and who may read a chunk is decided by
    # chunk_visibility on the chunk itself, not by RLS on its description.
    ("services/quiz_v2/profiles.py", "profiles_for", "runs_as_service"):
        "chunk_profiles is service-only; the planner reads it for every student",
    ("services/quiz_v2/profiles.py", "save", "runs_as_service"):
        "the profile job is the table's only writer",
    ("services/quiz_v2/profiles.py", "unprofiled", "runs_as_service"):
        "the backfill's work list, over the same service-only table",
    ("services/quiz_v2_profile_jobs.py", "profile_chunk", "runs_as_service"):
        "reads any uploader's chunk to describe it; nothing is served from here",
    # Quiz v2 §3.1-3.4: the four quiz v2 tables are service-only (bucket E),
    # like quiz_attempts. Every read here filters on the owner's user_id (or
    # on a session that was), so RLS is replaced by the filter, not dropped.
    **{
        ("services/quiz_v2/store.py", name, "runs_as_service"): reason
        for name, reason in {
            "create_session": "opens the student's own session row",
            "save_draft": "the student's own half-written answer, on their own session row",
            "set_title": "the student's own session's title, on their own session row",
            "bump_version": "counts an answer on the student's own session row",
            "count_item_events": "counts one action on an item the caller proved is theirs",
            "max_hint_rung": "the hints served on an item the caller proved is theirs",
            "settle_ungraded": "the student's own verdict on their own ungraded answer",
            "get_session": "filters on user_id; a wrong owner matches nothing",
            "update_session": "same filter, on the student's own row",
            "resumable_sessions": "the student's own sessions, scoped by user_id",
            "completed_sessions": "the student's own finished sessions, scoped by user_id",
            "session_items": "items of a session the caller already proved is theirs",
            "get_item": "resolves the item, then proves the session is the caller's",
            "item_key": "the answer key, for the grader and the post-answer reveal",
            "item_hints": "a hint is a partial answer; same narrow caller set",
            "insert_items": "writes a generated session's items",
            "mark_returning": "moves a skipped item to the end of its own session",
            "save_response": "writes the student's own answer",
            "responses_for": "answers to items of a session proved to be theirs",
            "log_item_event": "quiz_v2_item_events is INSERT-only for the backend",
            "item_counts": "counts a session's items without decrypting them",
            "item_keys": "every key of a finished session, in one read",
            "item_positions": "which plan slots of a session the caller owns hold a question",
            "last_position": "the highest position in the session of an item proved to be theirs",
            "recent_questions": "the student's own recent items, through sessions!inner(user_id)",
            "list_source_sets": "the student's own source sets, filtered on user_id",
            "source_set_context": "titles of the student's own documents and the practice "
                                  "sessions built from a set, each filtered on user_id",
        }.items()
    },
    # Quiz v2 §3.5: the source sets and blueprints are service-only too. Each
    # read is scoped through the set's own user_id, and `_owned_documents`
    # exists precisely to prove a document is the student's before anything
    # is read from it.
    **{
        ("services/quiz_v2/sources.py", name, "runs_as_service"): reason
        for name, reason in {
            "_owned_documents": "proves the documents are the student's own",
            "mark_failed": "marks the student's own set failed; the sets table is service-only",
            "create_set": "opens the student's own set row",
            "save_blueprints": "writes what the blueprint agent read",
            "read_set": "filters on user_id; another student's set matches nothing",
            "set_included": "applies the ticks, scoped through the set's owner",
            "read_documents": "reads documents _owned_documents already proved are theirs",
        }.items()
    },
    ("services/xp_service.py", "award_xp", "runs_as_service"): "xp_events + users.total_xp",
    ("services/xp_service.py", "record_ledger_row", "runs_as_service"): "xp_events is SELECT-only for students",
    ("services/xp_service.py", "settle_ledger_writes", "runs_as_service"): "users.total_xp",
}


def _kind_of(segment: str) -> str | None:
    if "admin_service_route" in segment or "_ADMIN_SVC" in segment:
        return "admin_service_route"
    if "service_route" in segment or "_SVC" in segment:
        return "service_route"
    return None


def scan() -> set[tuple[str, str, str]]:
    found: set[tuple[str, str, str]] = set()
    files = [BACKEND / "main.py"] + sorted(
        p for d in ("routes", "services", "agents", "learning") for p in (BACKEND / d).rglob("*.py")
    )
    for path in files:
        rel = path.relative_to(BACKEND).as_posix()
        src = path.read_text(encoding="utf-8")
        tree = ast.parse(src)
        parents = {child: node for node in ast.walk(tree) for child in ast.iter_child_nodes(node)}

        def enclosing(n):
            while n in parents:
                n = parents[n]
                if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    return n.name
            return "<module>"

        for node in ast.walk(tree):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                for dec in node.decorator_list:
                    if isinstance(dec, ast.Name) and dec.id == "runs_as_service":
                        found.add((rel, node.name, "runs_as_service"))
                    elif isinstance(dec, ast.Call):
                        kind = _kind_of(ast.get_source_segment(src, dec) or "")
                        if kind:
                            found.add((rel, node.name, kind))
            elif isinstance(node, (ast.With, ast.AsyncWith)):
                for item in node.items:
                    call = item.context_expr
                    if isinstance(call, ast.Call) and getattr(call.func, "id", None) == "service_scope":
                        found.add((rel, enclosing(node), "service_scope"))
            elif isinstance(node, ast.Call) and getattr(node.func, "id", None) in (
                "service_route", "admin_service_route",
            ):
                # a direct call marking the request (a conditional opt-out)
                found.add((rel, enclosing(node), node.func.id))
            elif isinstance(node, ast.Call) and getattr(node.func, "attr", None) == "include_router":
                deps = next((k.value for k in node.keywords if k.arg == "dependencies"), None)
                kind = _kind_of(ast.get_source_segment(src, deps) or "") if deps is not None else None
                if kind:
                    prefix = next(k.value.value for k in node.keywords if k.arg == "prefix")
                    found.add((rel, f"{prefix} {ast.get_source_segment(src, node.args[0])}", kind))
    return found


def test_every_service_role_opt_out_is_listed_with_a_reason():
    found = scan()
    unlisted = sorted(found - set(ALLOWLIST))
    stale = sorted(set(ALLOWLIST) - found)
    assert not unlisted, (
        "new service-role opt-out(s); add each to ALLOWLIST with a "
        f"one-line reason (they bypass RLS): {unlisted}"
    )
    assert not stale, f"ALLOWLIST names opt-outs that no longer exist; remove them: {stale}"
    assert all(reason.strip() for reason in ALLOWLIST.values())
