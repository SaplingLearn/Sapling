-- Schema hardening, follow-up 1 of 2: drop dead schema.
--
-- The schema audit (2026-12) listed objects nothing reads or writes. This file
-- removes the four it was sure of, after each was checked again against the
-- tree and the migrated catalog:
--
--   course_offerings.syllabus_url                 text    no reference anywhere since the baseline
--   documents.flashcards                          jsonb   cards live in the `flashcards` table
--   offering_concept_stats.effective_explanations text[]  never written; its last read went in #587
--   canopy_active_users()                         superseded by canopy_metrics() (20260921055024)
--
-- For each: no select, filter, write payload, embed or rpc names it in the
-- backend, the worker, the scripts, the seeds, the oracles or the frontend; no
-- SQL function body, policy, index, constraint, trigger or view names it. The
-- release before this one (origin/main) does not name any of them either, so
-- the old code keeps working once this file alone has been applied.
--
-- NOT dropped here, on purpose:
--   * sessions.name. Nothing reads it, but the previous release's admin
--     account seeder and two local seeds still WRITE it, and PostgREST refuses
--     an insert naming a column that is gone (a seed would fail after its
--     wipe). This release stops those writes and stops the account copy from
--     moving the column; a later migration can then drop it the same way.
--   * The audit's medium and low confidence rows (graph_nodes.color/subject,
--     users.auth_provider, course_offerings.instructor_name/meeting_times,
--     course_chunks.chunk_hash/semester/section_id,
--     idx_llm_usage_feature_created, schools.name): each still has a writer
--     or a reader that needs a decision first.
--
-- This is the one destructive file of the schema-hardening work, so the
-- promotion preflight stops on it (DROP COLUMN) until the operator passes
-- --allow-destructive. Nothing here can lose data:
--
--   * A column is dropped only when NO row holds a value in it, counted under
--     an ACCESS EXCLUSIVE lock on its table (taken first, so no row can gain
--     a value between the count and the drop). "Holds a value" is IS NOT NULL
--     for the text column; for the jsonb column also not JSON null, [] or {};
--     for the array also not empty. If any row does, the column stays and a
--     WARNING gives the count.
--   * A column is dropped only when nothing depends on it. DROP COLUMN would
--     silently take an index or a table constraint that involves the column
--     with it, even without CASCADE, so the block reads pg_depend first: any
--     dependent other than the column's own DEFAULT keeps the column, with a
--     WARNING naming what depends on it. There is no CASCADE anywhere.
--   * Privileges on a column go with the column. documents.flashcards is
--     named in a column-level grant (UPDATE, 20261108094130); a migration
--     that restates that grant after this one must not list the column.
--   * The function is dropped only when no other function body, policy or
--     view names it and nothing in pg_depend refers to it. Its definition
--     stays in the migration history (20260921041555).
--
-- The account copy tool moves rows between two environments that can be on
-- different schema versions; services/account_bundle.py::RETIRED_COLUMNS is
-- what keeps a bundle from the side that still has documents.flashcards
-- importable on the side that does not.
--
-- Locks: ACCESS EXCLUSIVE on course_offerings, documents and
-- offering_concept_stats, held to the end of the file's transaction. A column
-- drop does not rewrite the table (the column is only marked dropped), and
-- the count is one scan of a small table. lock_timeout makes a busy table
-- fail the file cleanly (nothing applied, safe to re-run).
--
-- Idempotent: a second run finds the columns and the function gone and does
-- nothing.

SET LOCAL lock_timeout = '5s';

-- ── 1. The three dead columns ──────────────────────────────────────────────

DO $$
DECLARE
    c          record;
    col_num    smallint;
    held       bigint;
    dependents text;
BEGIN
    FOR c IN
        SELECT * FROM (VALUES
            ('course_offerings', 'syllabus_url',
                'syllabus_url IS NOT NULL'),
            ('documents', 'flashcards',
                $e$flashcards IS NOT NULL AND flashcards NOT IN ('null'::jsonb, '[]'::jsonb, '{}'::jsonb)$e$),
            ('offering_concept_stats', 'effective_explanations',
                'cardinality(effective_explanations) > 0')
        ) AS t(tbl, col, holds_a_value)
    LOOP
        IF to_regclass(format('public.%I', c.tbl)) IS NULL THEN
            CONTINUE;
        END IF;
        SELECT a.attnum INTO col_num
          FROM pg_attribute a
         WHERE a.attrelid = format('public.%I', c.tbl)::regclass
           AND a.attname = c.col
           AND NOT a.attisdropped;
        IF col_num IS NULL THEN
            CONTINUE;  -- already dropped (a re-run)
        END IF;

        EXECUTE format('LOCK TABLE public.%I IN ACCESS EXCLUSIVE MODE', c.tbl);

        EXECUTE format('SELECT count(*) FROM public.%I WHERE %s', c.tbl, c.holds_a_value)
           INTO held;
        IF held > 0 THEN
            RAISE WARNING 'drop dead schema: %.% NOT dropped: % row(s) hold a value in it. Look at them, clear or move them, then drop the column in a later migration.',
                c.tbl, c.col, held;
            CONTINUE;
        END IF;

        -- Everything that depends on the column except its own DEFAULT: an
        -- index, a constraint, a policy, a view, a trigger's column list, a
        -- generated column, extended statistics.
        SELECT string_agg(pg_describe_object(d.classid, d.objid, d.objsubid), '; ')
          INTO dependents
          FROM pg_depend d
         WHERE d.refclassid = 'pg_class'::regclass
           AND d.refobjid = format('public.%I', c.tbl)::regclass
           AND d.refobjsubid = col_num
           AND d.classid <> 'pg_attrdef'::regclass;
        IF dependents IS NOT NULL THEN
            RAISE WARNING 'drop dead schema: %.% NOT dropped: other objects depend on it (%). Decide what happens to them, then drop the column in a later migration.',
                c.tbl, c.col, dependents;
            CONTINUE;
        END IF;

        EXECUTE format('ALTER TABLE public.%I DROP COLUMN IF EXISTS %I', c.tbl, c.col);
        RAISE NOTICE 'drop dead schema: dropped %.% (no row held a value)', c.tbl, c.col;
    END LOOP;
END $$;

-- ── 2. canopy_active_users() ───────────────────────────────────────────────
--
-- 20260921055024 kept it for the image that still called it mid-deploy and
-- said a later migration could drop it once no deployed image did. The route
-- has called canopy_metrics() only since then.

DO $$
DECLARE
    fn      regprocedure := to_regprocedure('public.canopy_active_users()');
    callers text;
BEGIN
    IF fn IS NULL THEN
        RETURN;  -- already dropped (a re-run)
    END IF;

    SELECT string_agg(who, '; ') INTO callers
      FROM (
            SELECT 'function ' || p.oid::regprocedure::text AS who
              FROM pg_proc p
             WHERE p.oid <> fn
               AND p.pronamespace IN ('public'::regnamespace, to_regnamespace('app_auth'))
               AND p.prosrc ~* '\mcanopy_active_users\M'
            UNION ALL
            SELECT 'policy ' || pol.policyname || ' on ' || pol.tablename
              FROM pg_policies pol
             WHERE coalesce(pol.qual, '') || ' ' || coalesce(pol.with_check, '')
                   ~* '\mcanopy_active_users\M'
            UNION ALL
            SELECT 'view ' || v.schemaname || '.' || v.viewname
              FROM pg_views v
             WHERE v.schemaname NOT IN ('pg_catalog', 'information_schema')
               AND v.definition ~* '\mcanopy_active_users\M'
            UNION ALL
            SELECT pg_describe_object(d.classid, d.objid, d.objsubid)
              FROM pg_depend d
             WHERE d.refclassid = 'pg_proc'::regclass
               AND d.refobjid = fn
               AND d.deptype <> 'i'
           ) x;
    IF callers IS NOT NULL THEN
        RAISE WARNING 'drop dead schema: canopy_active_users() NOT dropped: it is still referred to by %', callers;
        RETURN;
    END IF;

    DROP FUNCTION IF EXISTS public.canopy_active_users();
    RAISE NOTICE 'drop dead schema: dropped function canopy_active_users()';
END $$;

-- ── Preflight: run these on an environment BEFORE applying this file ───────
--
-- Each returns the number of rows that hold a value in a column this file
-- wants to drop; every one should be 0. A non-zero count does not fail the
-- migration: that column is kept, with a WARNING. The last one counts the
-- sessions rows that hold a name, for the later migration that drops it (the
-- admin account seeder wrote one per seeded account until this release).
--
--   SELECT count(*) FROM course_offerings WHERE syllabus_url IS NOT NULL;
--   SELECT count(*) FROM documents WHERE flashcards IS NOT NULL AND flashcards NOT IN ('null'::jsonb, '[]'::jsonb, '{}'::jsonb);
--   SELECT count(*) FROM offering_concept_stats WHERE cardinality(effective_explanations) > 0;
--   SELECT count(*) FROM pg_proc p WHERE p.proname <> 'canopy_active_users' AND p.pronamespace = 'public'::regnamespace AND p.prosrc ~* '\mcanopy_active_users\M';
--   SELECT count(*) FROM sessions WHERE name IS NOT NULL;
