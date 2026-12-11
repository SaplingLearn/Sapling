-- Graph Mode: stored concept bridges (build spec 8.5).
--
-- What this adds
-- --------------
-- public.concept_bridges: one row per pair of a student's concepts, in two
-- DIFFERENT courses, that are the same idea. The Bridges lens of Graph Mode
-- (services/graph_mode/bridges.py) reads them; the `graph.bridges.refresh`
-- job writes them from the concept_bridges agent's answer and replaces the
-- student's `source = 'agent'` rows on every run.
--
--   id          minted in Python, never by the database: `why` is sealed to
--               its row id (services/encryption.py ENCRYPTED_COLUMNS), so the
--               id has to exist before the value is encrypted. No DEFAULT on
--               purpose: a writer that forgets to mint one fails here instead
--               of storing a value no reader can open.
--   a_node_id / b_node_id
--               the two concepts. ON DELETE CASCADE: a bridge to a concept
--               that no longer exists means nothing. Stored in one fixed
--               order (a < b, byte order) so the UNIQUE below holds a pair
--               once whichever way round it was found. The direction the lens
--               draws (weaker concept to stronger) is NOT stored: it follows
--               mastery, which moves, and is worked out at read time.
--   strength    0..1, how surely the two are the same idea.
--   why   🔒    one line saying why, column-encrypted by the backend
--               (encrypt_if_present, bound to the row id). Model-written
--               text about the student's own course material.
--   source      who found it. Only 'agent' today; kept as a column so another
--               source can be added without rewriting the agent's rows.
--
-- A separate table rather than rows in graph_edges, so the dashboard's graph
-- and the tutor's course-scoped reads do not change.
--
-- Access: owned directly (RLS bucket A, docs/security/rls-step2-plan.md §1.2),
-- the read-only shape `xp_events` has: RLS on; anon gets nothing;
-- `authenticated` gets SELECT behind an own-row policy on
-- `user_id = (SELECT app_auth.uid())`; service_role gets ALL. Every write is
-- the worker's (service role): a student never writes a bridge.
--
-- Idempotent (IF NOT EXISTS / guarded DO blocks / DROP POLICY IF EXISTS),
-- additive, touches no existing row.
--
-- Reverse (by hand, as the migration role):
--   DROP TABLE IF EXISTS public.concept_bridges;   -- drops its policy and indexes
-- (Only derived rows are lost; the next refresh job writes them again.)

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.concept_bridges (
    id         TEXT PRIMARY KEY,                    -- minted in Python
    user_id    TEXT NOT NULL REFERENCES public.users(id)       ON DELETE CASCADE,
    a_node_id  TEXT NOT NULL REFERENCES public.graph_nodes(id) ON DELETE CASCADE,
    b_node_id  TEXT NOT NULL REFERENCES public.graph_nodes(id) ON DELETE CASCADE,
    strength   DOUBLE PRECISION NOT NULL,
    why        TEXT NOT NULL,                       -- 🔒 ciphertext
    source     TEXT NOT NULL DEFAULT 'agent',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT concept_bridges_pair_key UNIQUE (user_id, a_node_id, b_node_id),
    CONSTRAINT concept_bridges_strength_check CHECK (strength >= 0 AND strength <= 1),
    -- Written with `=`, not a one-value list: tests/test_migrations.py reads
    -- the last list-form source CHECK in the migrations as assignments.source's.
    CONSTRAINT concept_bridges_source_check CHECK (source = 'agent'),
    -- "C": plain byte order, the order Python's sorted() gives the writer.
    CONSTRAINT concept_bridges_order_check
        CHECK (a_node_id COLLATE "C" < b_node_id COLLATE "C")
);

COMMENT ON TABLE public.concept_bridges IS
    'Graph Mode bridges: pairs of one student''s concepts in two courses that are the same idea. Written by the graph.bridges.refresh job; why is column-encrypted.';
COMMENT ON COLUMN public.concept_bridges.id IS
    'Minted in Python before the row is written: why is encrypted bound to it.';
COMMENT ON COLUMN public.concept_bridges.why IS
    'Encrypted (services/encryption.py, bound to id): one line on why the two concepts are the same idea.';
COMMENT ON COLUMN public.concept_bridges.source IS
    'Who found the bridge. Only ''agent'' today; a refresh replaces the student''s agent rows.';

-- The UNIQUE constraint's index serves every read by user. The two below are
-- for the graph_nodes ON DELETE CASCADE, which looks rows up by one node.
CREATE INDEX IF NOT EXISTS idx_concept_bridges_a_node
    ON public.concept_bridges (a_node_id);
CREATE INDEX IF NOT EXISTS idx_concept_bridges_b_node
    ON public.concept_bridges (b_node_id);

-- ── access: owned directly, read-only for the student (like `xp_events`) ────

ALTER TABLE public.concept_bridges ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    r TEXT;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON TABLE public.concept_bridges FROM %I', r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.concept_bridges TO service_role;
    END IF;
END $$;

-- Skipped on a bare Postgres without the Supabase roles, like the step-2b/2c
-- migrations.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        RETURN;
    END IF;
    EXECUTE $q$DROP POLICY IF EXISTS concept_bridges_select_own ON public.concept_bridges$q$;
    EXECUTE $q$CREATE POLICY concept_bridges_select_own ON public.concept_bridges FOR SELECT TO authenticated
            USING (user_id = (SELECT app_auth.uid()))$q$;
    EXECUTE $q$GRANT SELECT ON public.concept_bridges TO authenticated$q$;
END $$;
