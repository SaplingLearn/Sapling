-- quiz_responses: the GRADE on a recorded answer is the server's.
--
-- Follow-up to the schema audit's finding L6, which stopped at quiz_attempts.
--
-- WHAT WAS OPEN. 20261108094130 gave `authenticated` SELECT, INSERT, UPDATE
-- and DELETE on quiz_responses, owner-scoped through quiz_attempts.user_id by
-- the four policies of 20261108094129. 20261203211919 left that alone and
-- said why: "Still the student's own input, by design: which answers they
-- give (quiz_responses)". That is true of selected_index, answer_text,
-- time_ms and confidence. It is NOT true of `is_correct`: the server grades
-- the answer (services/quiz/attempts.py::answer_question resolves the correct
-- option itself and never reads a verdict from the request body). So under
-- `db_user_scope = enforce` a student's own database token could INSERT their
-- answers already marked correct, or UPDATE is_correct on answers they had
-- already recorded — and the attempt's score, the mastery move, the XP and
-- the achievements that follow are all computed from these rows
-- (services/quiz/submission.py reads them back at submit).
--
-- WHY A REVOKE AND NOT A COLUMN GRANT. The quiz_attempts half of L6 narrowed
-- INSERT to the columns the student may supply (ATTEMPT_INSERT_COLUMNS).
-- There is no analogue here: `is_correct` is BOOLEAN NOT NULL with no
-- default, so EVERY insert must carry it, and a column grant that excludes it
-- refuses every answer a student gives. Giving the column a default and
-- letting the server correct the row afterwards needs UPDATE, which is the
-- same hole by another route. The coherent fix is that the server writes the
-- whole row and the token keeps no write at all:
--
--   * INSERT, UPDATE and DELETE revoked, and the three write policies
--     dropped. REVOKE at table level also removes any column-level grant of
--     the same privilege, so nothing narrower is left behind.
--   * SELECT and `quiz_responses_select_own` are kept exactly as they are: a
--     student must still read their own answers (quiz history, the resume
--     payload, the derived-status activity read, submit's recorded-rows read).
--
-- UPDATE and DELETE had no caller at all, in any role: the table's
-- idempotency contract is "one response per (attempt, question), no
-- revision", enforced by quiz_responses_attempt_question_key. A token holding
-- UPDATE could re-grade an answer and a token holding DELETE could erase a
-- wrong one and answer again, which is the same finding with more steps.
--
-- WHO WRITES THIS TABLE. The only request-path writer is the /answer insert
-- named above, which this release moves into `service_scope()` (the route has
-- already loaded the attempt as the student through `_aload_owned_attempt`,
-- and that owner check stands in for the dropped insert policy; the row's
-- columns are pinned by RESPONSE_INSERT_COLUMNS). Every other writer is
-- already the service role and runs outside any student-scoped request, so
-- none of them is affected by this file:
--
--   services/account_seed/seeder.py     admin account seed (admin_service_route)
--   services/account_bundle.py          account copy (admin / internal bearer)
--   db/local_study_data/quizzes.py      local + E2E seeds (a script, no request)
--
-- Each of those legitimately inserts responses for COMPLETED attempts, which
-- is why #597's open-attempt guard is a function and not a trigger; this file
-- adds no trigger and no constraint, so that stays true.
--
-- This file adds no rule to a populated table — it only removes privileges
-- and policies — so there is no NOT VALID constraint here to validate later.
--
-- DEPLOY ORDER. The same hazard as section 5 of 20261203211919, and the same
-- guard. The PREVIOUS release records an answer under the student's token, so
-- a revoke applied before this release's backend is live would answer
-- POST /api/quiz/attempts/{id}/answer with 404 (ScopedAccessDenied) wherever
-- the `db_user_scope` flag can resolve to `enforce`. Under `off` and `shadow`
-- every request already runs as the service role, so the revoke changes
-- nothing there. The block below therefore applies only where nothing stored
-- can resolve to `enforce`; where it can, it raises a WARNING and changes
-- nothing, and the operator repeats the body between the two markers in a
-- NEW migration once this release is the only one running (every statement
-- between them is idempotent, so that migration is a no-op where this one
-- already applied). The application-level fix — the service_scope around the
-- insert — is unconditional and lands with this file either way, so the
-- student's token stops being used for this write in every mode.
--
-- Preflight (read-only; run on staging and production before the deploy).
--
--   -- Would the revoke be skipped here? `t` = yes: `enforce` is configured.
--   SELECT (EXISTS (SELECT 1 FROM public.feature_flags f WHERE f.key = 'db_user_scope' AND (f.default_variant = 'enforce' OR (f.rollout_percent > 0 AND f.rollout_variant = 'enforce'))) OR EXISTS (SELECT 1 FROM public.feature_flag_targets t WHERE t.flag_key = 'db_user_scope' AND t.variant = 'enforce')) AS revoke_skipped;
--
--   -- What authenticated holds on the table today (expect SELECT alone after).
--   SELECT privilege_type FROM information_schema.role_table_grants WHERE grantee = 'authenticated' AND table_schema = 'public' AND table_name = 'quiz_responses' ORDER BY 1;
--
-- Reverse (by hand, as the migration role):
--   GRANT INSERT, UPDATE, DELETE ON public.quiz_responses TO authenticated;
--   -- and the quiz_responses_insert_own / _update_own / _delete_own policies
--   -- from 20261108094129.

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
    -- THE GUARD. True when the stored configuration of the `db_user_scope`
    -- flag can resolve to `enforce` for anyone: as the default, through a
    -- rollout, or through a user/role rule. See DEPLOY ORDER in the header.
    v_enforce_configured boolean := false;
BEGIN
    IF to_regclass('public.quiz_responses') IS NULL THEN
        RAISE NOTICE 'no quiz_responses table: the write revoke is skipped';
        RETURN;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        RAISE NOTICE 'no authenticated role: the write revoke is skipped';
        RETURN;
    END IF;

    IF to_regclass('public.feature_flags') IS NOT NULL
       AND to_regclass('public.feature_flag_targets') IS NOT NULL THEN
        EXECUTE $q$
            SELECT EXISTS (SELECT 1 FROM public.feature_flags f
                            WHERE f.key = 'db_user_scope'
                              AND (f.default_variant = 'enforce'
                                   OR (f.rollout_percent > 0 AND f.rollout_variant = 'enforce')))
                OR EXISTS (SELECT 1 FROM public.feature_flag_targets t
                            WHERE t.flag_key = 'db_user_scope' AND t.variant = 'enforce')
        $q$ INTO v_enforce_configured;
    END IF;

    IF v_enforce_configured THEN
        RAISE WARNING 'quiz_responses write revoke skipped: db_user_scope can resolve to enforce here, and the previous release records an answer under a student''s token (POST /api/quiz/attempts/{id}/answer would 404). INSERT, UPDATE and DELETE keep their grants for authenticated. Deploy this release, then apply the body with a new migration (see DEPLOY ORDER in 20261206172843).';
        RETURN;
    END IF;

    -- ── BEGIN quiz_responses write revoke body ──────────────────────────────
    -- L6 follow-up: is_correct is the server's grade, and there is no column
    -- subset a student's token can insert without it (BOOLEAN NOT NULL).
    REVOKE INSERT, UPDATE, DELETE ON public.quiz_responses FROM authenticated;
    DROP POLICY IF EXISTS quiz_responses_insert_own ON public.quiz_responses;
    DROP POLICY IF EXISTS quiz_responses_update_own ON public.quiz_responses;
    DROP POLICY IF EXISTS quiz_responses_delete_own ON public.quiz_responses;
    -- SELECT and quiz_responses_select_own are deliberately untouched.
    -- ── END quiz_responses write revoke body ────────────────────────────────
END $$;
