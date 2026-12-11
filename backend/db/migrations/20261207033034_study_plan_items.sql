-- Graph Mode "Plan these": the stored study plan.
--
-- What this adds
-- --------------
-- public.study_plan_items: one row per concept a student put in their plan
-- from Graph Mode (docs/design/graph-mode-spec.html 7.7, 8.6). The plan shows
-- only in Graph Mode: its open items come first in the Ready now list.
--
--   node_id   the concept, a graph_nodes row of the same student. ON DELETE
--             CASCADE: a plan item without its concept means nothing.
--   source    which Graph Mode tool added it: 'what_if' (the What-if card's
--             "Plan these"), 'ready' (the Ready now list) or 'route' (a route's
--             stops).
--   added_at  when the student added it.
--   done_at   NULL while the item is open. An item is done once its concept is
--             studied: services/graph_mode/plan.py stamps this when it reads a
--             plan and finds graph_nodes.last_studied_at later than added_at.
--             Done rows are kept (they are the plan's history) and no longer
--             appear in the plan.
--
-- A concept is in the open plan at most once: the partial unique index below.
-- It is partial so a concept that was planned, studied and planned again keeps
-- its earlier, done row. Because it is partial it cannot back a PostgREST
-- upsert (`ON CONFLICT (user_id, node_id)` without the predicate is 42P10), so
-- the app inserts and treats a 409 as "already in the plan".
--
-- Nothing here is a 🔒 column: the row holds ids, an enum and two timestamps,
-- so services/encryption.py::ENCRYPTED_COLUMNS has no entry for this table.
--
-- Access: owned directly (RLS bucket A, docs/security/rls-step2-plan.md §1.2),
-- the same shape as `flashcard_sets` and `document_folders`: RLS on; anon gets
-- nothing; `authenticated` gets SELECT/INSERT/UPDATE/DELETE behind own-row
-- policies on `user_id = (SELECT app_auth.uid())`; service_role gets ALL. The
-- backend reads and writes it through `table()` as the request's own scope
-- (service role with `db_user_scope` off, the student's token under enforce).
--
-- Idempotent (IF NOT EXISTS / guarded DO blocks / DROP POLICY IF EXISTS),
-- additive, touches no existing row.
--
-- Reverse (by hand, as the migration role):
--   DROP TABLE IF EXISTS public.study_plan_items;   -- drops its policies and indexes
-- (Only the plan is lost; no concept and no mastery is.)

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.study_plan_items (
    id       TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id  TEXT NOT NULL REFERENCES users(id)       ON DELETE CASCADE,
    node_id  TEXT NOT NULL REFERENCES graph_nodes(id) ON DELETE CASCADE,
    source   TEXT NOT NULL,
    added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    done_at  TIMESTAMPTZ,
    CONSTRAINT study_plan_items_source_check CHECK (source IN ('what_if', 'ready', 'route'))
);

COMMENT ON TABLE public.study_plan_items IS
    'Graph Mode''s stored plan: the concepts a student chose to study next. Ids, an enum and timestamps only; nothing encrypted.';
COMMENT ON COLUMN public.study_plan_items.source IS
    'The Graph Mode tool that added the item: what_if, ready or route.';
COMMENT ON COLUMN public.study_plan_items.done_at IS
    'NULL while open. Stamped once the concept was studied after added_at (services/graph_mode/plan.py).';

-- At most one OPEN item per concept. Also the plan read's index: the open
-- items of one student.
CREATE UNIQUE INDEX IF NOT EXISTS study_plan_items_user_node_open_key
    ON public.study_plan_items (user_id, node_id)
    WHERE done_at IS NULL;
-- The FK's own index, so deleting a graph node does not scan the table.
CREATE INDEX IF NOT EXISTS idx_study_plan_items_node
    ON public.study_plan_items (node_id);

-- ── access: owned directly (bucket A, the same shape as `flashcard_sets`) ──

ALTER TABLE public.study_plan_items ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    r TEXT;
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['study_plan_items'] LOOP
        FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
                EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t, r);
            END IF;
        END LOOP;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
            EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
        END IF;
    END LOOP;
END $$;

DO $$
DECLARE
    t TEXT;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        RETURN;
    END IF;
    FOREACH t IN ARRAY ARRAY['study_plan_items'] LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select_own', t);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated '
            'USING (user_id = (SELECT app_auth.uid()))', t || '_select_own', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert_own', t);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated '
            'WITH CHECK (user_id = (SELECT app_auth.uid()))', t || '_insert_own', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update_own', t);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated '
            'USING (user_id = (SELECT app_auth.uid())) '
            'WITH CHECK (user_id = (SELECT app_auth.uid()))', t || '_update_own', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete_own', t);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated '
            'USING (user_id = (SELECT app_auth.uid()))', t || '_delete_own', t);
        EXECUTE format(
            'GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    END LOOP;
END $$;
