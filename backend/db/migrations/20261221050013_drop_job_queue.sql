-- Drop the Postgres job queue (#116) and the two staging tables only it used
-- (Trov ticket 199).
--
-- Owner decision, 2026-12-20: no job queue (not at that scale). Production
-- never ran a worker, so the `jobs_queue` flag was never on anywhere and every
-- upload, first index, course-context refresh, check-item chain and
-- Gradescope sync already ran inline. The code that wrote these tables left in
-- the same change as this file: services/jobs.py, worker/,
-- services/document_jobs.py, services/staged_jobs.py,
-- services/check_item_jobs.py, services/gradescope/jobs.py and
-- routes/admin_jobs.py. Quiz v2 chunk profiles, the one job enqueued with no
-- flag check (so they sat in `jobs` and never ran), now run in-process after
-- indexing (services/quiz_v2_chunk_profiles.py).
--
-- What this drops
-- ---------------
--   public.jobs               the queue (20261108095241), ids and statuses only.
--                             Whatever rows it holds are `quiz_v2.profile_chunk`
--                             and `jobs.prune` jobs nothing will ever run;
--                             scripts/backfill_chunk_profiles.py profiles the
--                             chunks they named.
--   public.document_uploads   queued-upload staging (20261108212226). Written
--                             only with `jobs_queue` on, so empty.
--   public.gradescope_syncs   queued-sync staging (20261108214227). Written only
--                             with `jobs_queue` on, so empty.
--   enqueue_job, claim_jobs, complete_job, fail_job (20261108095241),
--   heartbeat_job, prune_jobs (20261108213623), jobs_overview (20261109023347),
--   prune_document_uploads (20261108212226), prune_gradescope_syncs
--   (20261108214227): the queue's functions. claim_jobs returns the `jobs`
--   row type, so the functions go before the tables.
--
-- canopy_metrics(): CREATE OR REPLACE of the CURRENT definition
-- (20261108213623_jobs_upkeep.sql), copied verbatim except for the two queue
-- keys, which read `jobs` and so must go before it does (a LANGUAGE sql body
-- is not a dependency Postgres tracks; dropped first, the function would fail
-- on its next call):
--   counts.jobs_dead_lettered, totals.jobs_queue_depth
-- Every other key, and the contract in 20260921055024_canopy_metrics.sql's
-- header, is unchanged. The route (routes/internal_metrics.py) forwards what
-- it gets, so an older image serves the shorter document too.
--
-- Nothing else references these objects: no foreign key points at any of the
-- three tables, and no view, trigger or other function reads them. Without
-- CASCADE, an object this file does not know about stops the migration
-- instead of being dropped with them.
--
-- DESTRUCTIVE (DROP TABLE): promotion stops on it until run with
-- `make promote ARGS="--allow-destructive"` (promotion/preflight.py). The
-- promotion's backup holds the rows. In the window between this migration
-- and the new image (promotion migrates before it merges), the OLD image's
-- admin account wipe and purge still delete from document_uploads and would
-- fail on the missing table, and its quiz v2 profile enqueue logs a warning
-- per indexed document (it never raises). Do not run an account wipe until
-- the deploy is verified.
--
-- Reverse (by hand, as the migration role): re-run 20261108095241,
-- 20261108212226, 20261108213623, 20261108214227 and 20261109023347 in that
-- order (each is idempotent). 20261108213623 also restores the canopy_metrics()
-- definition with the two queue keys. The dropped rows come back only from
-- the promotion's backup.
SET LOCAL lock_timeout = '5s';

-- ── canopy_metrics(): the two queue keys out ────────────────────────────────
--
-- Everything below up to the grants is 20261108213623's definition verbatim
-- except for the removed `jobs_dead_lettered` count and `jobs_queue_depth`
-- total.
CREATE OR REPLACE FUNCTION canopy_metrics()
RETURNS JSONB
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
WITH
-- #119 (20261108213623): one read of the weekly LLM cost signal, as numerics.
llm_cost AS (
    SELECT (s->>'usd_per_active_user_7d')::numeric       AS cur,
           (s->>'baseline_usd_per_active_user')::numeric AS base,
           (s->>'ratio')::numeric                        AS ratio
    FROM (SELECT public.llm_cost_per_active_user_weekly() AS s) f
),
-- v1's definition, unchanged: distinct users with at least one attributed
-- `events` row. NULL is the anonymous/system actor (0035); '' mirrors
-- admin_analytics' truthiness test, so the two dashboards agree.
active AS (
    SELECT
        COUNT(DISTINCT e.user_id) FILTER (WHERE e.created_at >= now() - interval '24 hours') AS d1,
        COUNT(DISTINCT e.user_id) FILTER (WHERE e.created_at >= now() - interval '7 days')   AS d7,
        COUNT(DISTINCT e.user_id)                                                            AS d30
    FROM events e
    WHERE e.user_id IS NOT NULL
      AND e.user_id <> ''
      AND e.created_at >= now() - interval '30 days'
),
event_keys (event_type, key) AS (
    VALUES
        ('session.started',              'tutor_sessions'),
        ('chat.message_sent',            'chat_messages'),
        ('document.upload',              'documents_uploaded'),
        ('auth.login',                   'logins'),
        ('error.5xx',                    'errors_5xx'),
        ('error.4xx',                    'errors_4xx'),
        ('quiz.generation_failed',       'quiz_generation_failed'),
        ('quiz.context_write_failed',    'quiz_context_write_failed'),
        ('rag.retrieval_failed',         'rag_retrieval_failed'),
        ('rag.chunks_dropped',           'rag_chunks_dropped'),
        ('rag.visibility_resync_failed', 'rag_visibility_resync_failed')
),
-- LEFT JOIN: a type nothing emitted this month is a MEASURED zero and keeps its
-- key — but only while `events` is being written at all (the WHERE).
event_counts AS (
    SELECT
        k.key,
        COUNT(e.created_at) FILTER (WHERE e.created_at >= now() - interval '24 hours') AS d1,
        COUNT(e.created_at) FILTER (WHERE e.created_at >= now() - interval '7 days')   AS d7,
        COUNT(e.created_at)                                                            AS d30
    FROM event_keys k
    LEFT JOIN events e
           ON e.event_type = k.event_type
          AND e.created_at >= now() - interval '30 days'
    WHERE EXISTS (SELECT 1 FROM events x WHERE x.created_at >= now() - interval '30 days')
    GROUP BY k.key
),
llm AS (
    SELECT
        COUNT(*)                                                             AS calls_d30,
        COUNT(*) FILTER (WHERE u.created_at >= now() - interval '7 days')    AS calls_d7,
        COUNT(*) FILTER (WHERE u.created_at >= now() - interval '24 hours')  AS calls_d1,
        COUNT(u.cost_usd)                                                    AS priced_d30,
        COALESCE(SUM(u.total_tokens) FILTER (WHERE u.total_tokens > 0), 0)   AS tokens_d30,
        COALESCE(SUM(u.total_tokens) FILTER (WHERE u.total_tokens > 0
                 AND u.created_at >= now() - interval '7 days'), 0)          AS tokens_d7,
        COALESCE(SUM(u.total_tokens) FILTER (WHERE u.total_tokens > 0
                 AND u.created_at >= now() - interval '24 hours'), 0)        AS tokens_d1,
        COALESCE(SUM(u.cost_usd) FILTER (WHERE u.cost_usd > 0), 0)           AS usd_d30,
        COALESCE(SUM(u.cost_usd) FILTER (WHERE u.cost_usd > 0
                 AND u.created_at >= now() - interval '7 days'), 0)          AS usd_d7,
        COALESCE(SUM(u.cost_usd) FILTER (WHERE u.cost_usd > 0
                 AND u.created_at >= now() - interval '24 hours'), 0)        AS usd_d1
    FROM llm_usage u
    WHERE u.created_at >= now() - interval '30 days'
),
counts (key, d1, d7, d30) AS (
    SELECT key, d1, d7, d30 FROM event_counts

    UNION ALL
    SELECT 'signups',
           COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours'),
           COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days'),
           COUNT(*)
    FROM users
    WHERE created_at >= now() - interval '30 days' AND google_id IS NOT NULL

    UNION ALL
    SELECT 'approvals',
           COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours'),
           COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days'),
           COUNT(*)
    FROM admin_audit_log
    WHERE created_at >= now() - interval '30 days' AND action = 'user.approve'

    UNION ALL
    SELECT 'quizzes_started',
           COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours'),
           COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days'),
           COUNT(*)
    FROM quiz_attempts
    WHERE created_at >= now() - interval '30 days'

    UNION ALL
    SELECT 'quizzes_completed',
           COUNT(*) FILTER (WHERE completed_at >= now() - interval '24 hours'),
           COUNT(*) FILTER (WHERE completed_at >= now() - interval '7 days'),
           COUNT(*)
    FROM quiz_attempts
    WHERE completed_at >= now() - interval '30 days' AND score IS NOT NULL

    UNION ALL
    SELECT 'documents_processed',
           COUNT(*) FILTER (WHERE processed_at >= now() - interval '24 hours'),
           COUNT(*) FILTER (WHERE processed_at >= now() - interval '7 days'),
           COUNT(*)
    FROM documents
    WHERE processed_at >= now() - interval '30 days'

    UNION ALL
    SELECT 'notes_created',
           COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours'),
           COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days'),
           COUNT(*)
    FROM notes
    WHERE created_at >= now() - interval '30 days'

    UNION ALL
    SELECT 'flashcards_created',
           COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours'),
           COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days'),
           COUNT(*)
    FROM flashcards
    WHERE created_at >= now() - interval '30 days'

    UNION ALL
    SELECT 'xp_events',
           COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours'),
           COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days'),
           COUNT(*)
    FROM xp_events
    WHERE created_at >= now() - interval '30 days'

    UNION ALL
    SELECT 'achievements_earned',
           COUNT(*) FILTER (WHERE earned_at >= now() - interval '24 hours'),
           COUNT(*) FILTER (WHERE earned_at >= now() - interval '7 days'),
           COUNT(*)
    FROM user_achievements
    WHERE earned_at >= now() - interval '30 days'

    UNION ALL
    SELECT 'room_messages',
           COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours'),
           COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days'),
           COUNT(*)
    FROM room_messages
    WHERE created_at >= now() - interval '30 days'

    UNION ALL
    SELECT 'feedback',
           COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours'),
           COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days'),
           COUNT(*)
    FROM feedback
    WHERE created_at >= now() - interval '30 days'

    UNION ALL
    SELECT 'issue_reports',
           COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours'),
           COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days'),
           COUNT(*)
    FROM issue_reports
    WHERE created_at >= now() - interval '30 days'

    UNION ALL
    SELECT 'llm_calls', calls_d1, calls_d7, calls_d30
    FROM llm WHERE calls_d30 > 0

    UNION ALL
    SELECT 'llm_tokens', tokens_d1, tokens_d7, tokens_d30
    FROM llm WHERE calls_d30 > 0

    -- ROUND(numeric) rounds half away from zero, which for these non-negative
    -- sums is the contract's half-up. It is monotone, so the cents nest
    -- because the dollars do.
    UNION ALL
    SELECT 'llm_cost_cents',
           ROUND(usd_d1 * 100)::BIGINT, ROUND(usd_d7 * 100)::BIGINT, ROUND(usd_d30 * 100)::BIGINT
    FROM llm WHERE priced_d30 > 0
)
SELECT jsonb_build_object(
    'active_users',
        (SELECT jsonb_build_object('24h', d1, '7d', d7, '30d', d30) FROM active),
    'counts',
        (SELECT COALESCE(
                    jsonb_object_agg(key, jsonb_build_object('24h', d1, '7d', d7, '30d', d30)),
                    '{}'::jsonb)
         FROM counts),
    -- jsonb_strip_nulls: only the #119 keys below can be NULL (no honest
    -- answer); stripping turns that into an omitted key, never a fake 0.
    'totals', jsonb_strip_nulls(jsonb_build_object(
        'users',               (SELECT COUNT(*) FROM users
                                WHERE google_id IS NOT NULL AND deleted_at IS NULL),
        'users_pending',       (SELECT COUNT(*) FROM users
                                WHERE google_id IS NOT NULL AND deleted_at IS NULL
                                  AND NOT is_approved),
        'documents',           (SELECT COUNT(*) FROM documents  WHERE deleted_at IS NULL),
        'notes',               (SELECT COUNT(*) FROM notes      WHERE deleted_at IS NULL),
        'flashcards',          (SELECT COUNT(*) FROM flashcards),
        'rooms',               (SELECT COUNT(*) FROM rooms),
        'rag_chunks',          (SELECT COUNT(*) FROM course_chunks),
        'rag_document_chunks', (SELECT COUNT(*) FROM course_chunks
                                WHERE category IS DISTINCT FROM 'catalog'),
        -- #119 (20261108213623): weekly LLM cost per active user. NULL (no
        -- answer, or past the route's 1e12 cap) is stripped above.
        'llm_microusd_per_user_7d',
            (SELECT CASE WHEN cur * 1000000 <= 1000000000000
                         THEN ROUND(cur * 1000000)::BIGINT END FROM llm_cost),
        'llm_microusd_per_user_4w_base',
            (SELECT CASE WHEN base * 1000000 <= 1000000000000
                         THEN ROUND(base * 1000000)::BIGINT END FROM llm_cost),
        -- FLOOR, not ROUND: pct >= 200 exactly when ratio >= 2.0 (the jump).
        'llm_cost_jump_ratio_pct',
            (SELECT CASE WHEN ratio * 100 <= 1000000000
                         THEN FLOOR(ratio * 100)::BIGINT END FROM llm_cost),
        'llm_cost_jump',
            (SELECT CASE WHEN ratio >= 2.0 THEN 1 WHEN ratio < 2.0 THEN 0 END FROM llm_cost)
    ))
);
$$;

REVOKE ALL ON FUNCTION canopy_metrics() FROM PUBLIC;
DO $$
DECLARE
    r TEXT;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON FUNCTION canopy_metrics() FROM %I', r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION canopy_metrics() TO service_role;
    END IF;
END $$;

-- ── the queue's functions ───────────────────────────────────────────────────

DROP FUNCTION IF EXISTS public.jobs_overview();
DROP FUNCTION IF EXISTS public.prune_jobs(integer, integer);
DROP FUNCTION IF EXISTS public.heartbeat_job(uuid, text, integer);
DROP FUNCTION IF EXISTS public.fail_job(uuid, text, integer, text, integer, boolean);
DROP FUNCTION IF EXISTS public.complete_job(uuid, text, integer);
DROP FUNCTION IF EXISTS public.claim_jobs(text, text[], integer, integer);
DROP FUNCTION IF EXISTS public.enqueue_job(text, jsonb, text, timestamptz, integer);
DROP FUNCTION IF EXISTS public.prune_document_uploads(integer, integer);
DROP FUNCTION IF EXISTS public.prune_gradescope_syncs(integer, integer);

-- ── the tables ──────────────────────────────────────────────────────────────

DROP TABLE IF EXISTS public.document_uploads;
DROP TABLE IF EXISTS public.gradescope_syncs;
DROP TABLE IF EXISTS public.jobs;

NOTIFY pgrst, 'reload schema';
