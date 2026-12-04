-- Schema hardening: two unique keys the code already relies on, and the XP
-- ledger sum as one aggregate (schema audit 2026-12: integrity M1 and L1,
-- performance M8). NON-DESTRUCTIVE: nothing here deletes or changes a row.
--
-- 1. documents_user_request_key: UNIQUE (user_id, request_id) over LIVE rows
--    (request_id IS NOT NULL AND deleted_at IS NULL).
--    The upload routes replay a retried upload by looking up the document its
--    X-Request-ID already saved (services/documents/persistence.py). That
--    lookup is check-then-act, and the unique index it was written against
--    (0018's documents_request_id_user_unique) was lost when 0025 dropped and
--    recreated the table, so two retries that both missed the lookup each
--    saved a document. With the key back, the second insert is refused
--    (23505) and that request answers with the first one's row.
--    The predicate is the lookup's own filter. A document in the Trash does
--    not hold its key: a retry after a soft delete runs the upload again
--    (the queued path says the same, document_jobs._restageable), and a
--    restore that would collide with the newer document gives the key up
--    (services/documents/library.py::restore_document).
--
-- 2. gradescope_course_links_enrollment_key: UNIQUE (enrollment_id).
--    A link is replaced by delete-then-insert and every reader assumes one
--    link per enrollment. Two concurrent POST /link calls could leave two,
--    after which every sync answered "Multiple Gradescope links match" until
--    the student linked again. With the key, the losing insert is refused and
--    services/gradescope/links.py::link_course replaces the link again.
--    idx_gradescope_links_enrollment and the two-column unique key become
--    redundant; this file leaves both in place.
--
-- Both keys are built ONLY where the table is already clean. Each block locks
-- its table IN SHARE MODE (what CREATE INDEX takes anyway, so no duplicate
-- can arrive between the check and the build), counts the duplicate keys,
-- and when there are any raises a WARNING with the count and builds nothing:
-- which copy of a student's document or link to keep is a human decision.
-- The runner prints the warning. Check before applying:
--   SELECT user_id, request_id, count(*) FROM public.documents
--    WHERE request_id IS NOT NULL AND deleted_at IS NULL
--    GROUP BY 1, 2 HAVING count(*) > 1;
--   SELECT enrollment_id, count(*) FROM public.gradescope_course_links
--    GROUP BY 1 HAVING count(*) > 1;
-- An environment that was skipped gets its key from a later migration that
-- repeats the same guarded block once the duplicates are resolved. The code
-- works with or without either key: without one it behaves as it did before.
--
-- Plain CREATE INDEX, not CONCURRENTLY: a migration is one transaction
-- (db/migrate.py). Both tables are small; writes to them wait for the build,
-- reads do not. lock_timeout bounds the wait for the locks, so a busy table
-- fails this file quickly instead of queueing every writer behind it.
--
-- 3. public.xp_ledger_total(p_user_id text) -> bigint
--    The sum of one student's xp_events.amount (0 for no rows).
--    services/xp_service.py recomputes users.total_xp from the ledger on
--    every award and used to page the whole ledger to add it up in Python.
--    STABLE, read-only, SECURITY INVOKER with search_path pinned to '';
--    EXECUTE for service_role only: every caller runs under
--    @runs_as_service (award_xp, settle_ledger_writes), so no student token
--    ever needs it.
--
-- Rollout: in either order. Code from before this file keeps working with the
-- keys in place (the upload paths already answer a refused insert with the
-- saved row; a refused link insert was a silent duplicate before and is a 500
-- for that one racing request until the new code ships). The new code falls
-- back to the paged read while xp_ledger_total() is missing.
--
-- Idempotent (guarded DO blocks, CREATE OR REPLACE, guarded grants), additive.
--
-- Reverse (by hand, as the migration role; the code falls back on its own):
--   DROP INDEX IF EXISTS public.documents_user_request_key;
--   DROP INDEX IF EXISTS public.gradescope_course_links_enrollment_key;
--   DROP FUNCTION IF EXISTS public.xp_ledger_total(text);

SET LOCAL lock_timeout = '5s';

-- ── 1. documents: one live document per (user_id, request_id) ───────────────

DO $$
DECLARE
    v_dupes BIGINT;
BEGIN
    IF pg_catalog.to_regclass('public.documents_user_request_key') IS NOT NULL THEN
        RETURN;
    END IF;

    LOCK TABLE public.documents IN SHARE MODE;

    SELECT pg_catalog.count(*) INTO v_dupes
      FROM (SELECT 1
              FROM public.documents
             WHERE request_id IS NOT NULL AND deleted_at IS NULL
             GROUP BY user_id, request_id
            HAVING pg_catalog.count(*) > 1) d;

    IF v_dupes > 0 THEN
        RAISE WARNING 'documents: % (user_id, request_id) key(s) have more than one live row; '
                      'NOT creating documents_user_request_key (no rows changed). Resolve the '
                      'duplicates, then repeat this block in a new migration.', v_dupes;
        RETURN;
    END IF;

    CREATE UNIQUE INDEX IF NOT EXISTS documents_user_request_key
        ON public.documents (user_id, request_id)
        WHERE request_id IS NOT NULL AND deleted_at IS NULL;
END $$;

-- ── 2. gradescope_course_links: one link per enrollment ─────────────────────

DO $$
DECLARE
    v_dupes BIGINT;
BEGIN
    IF pg_catalog.to_regclass('public.gradescope_course_links_enrollment_key') IS NOT NULL THEN
        RETURN;
    END IF;

    LOCK TABLE public.gradescope_course_links IN SHARE MODE;

    SELECT pg_catalog.count(*) INTO v_dupes
      FROM (SELECT 1
              FROM public.gradescope_course_links
             GROUP BY enrollment_id
            HAVING pg_catalog.count(*) > 1) d;

    IF v_dupes > 0 THEN
        RAISE WARNING 'gradescope_course_links: % enrollment(s) have more than one link; '
                      'NOT creating gradescope_course_links_enrollment_key (no rows changed). '
                      'Resolve the duplicates, then repeat this block in a new migration.', v_dupes;
        RETURN;
    END IF;

    CREATE UNIQUE INDEX IF NOT EXISTS gradescope_course_links_enrollment_key
        ON public.gradescope_course_links (enrollment_id);
END $$;

-- ── 3. xp_ledger_total(): a student's XP ledger, summed in the database ─────

CREATE OR REPLACE FUNCTION public.xp_ledger_total(p_user_id TEXT)
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    SELECT COALESCE(pg_catalog.sum(e.amount), 0)::BIGINT
      FROM public.xp_events e
     WHERE e.user_id = p_user_id;
$$;

COMMENT ON FUNCTION public.xp_ledger_total(TEXT) IS
    'Sum of one student''s xp_events.amount; services/xp_service.py refreshes users.total_xp from it.';

DO $$
DECLARE
    r TEXT;
BEGIN
    REVOKE ALL ON FUNCTION public.xp_ledger_total(TEXT) FROM PUBLIC;
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON FUNCTION public.xp_ledger_total(TEXT) FROM %I', r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.xp_ledger_total(TEXT) TO service_role;
    END IF;
END $$;
