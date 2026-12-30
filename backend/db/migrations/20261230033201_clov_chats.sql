-- A student's saved chats with Clov, the Library's tutor.
--
-- What this adds
-- --------------
-- public.clov_chats: one row per chat.
--   title 🔒 the chat's name: its first question, until the student renames it
--   turns 🔒 JSON list of its turns: who spoke, the text, the passage asked
--     about, the documents that were read, and the quotes an answer rests on
-- Both are AES-GCM encrypted by services/clov/chats.py and bound to the row's
-- id. They hold what the student wrote and quotes from their documents. A turn
-- that drew a crisis card is never stored (docs/safety/crisis-support.md).
-- Documents are named inside `turns` by id, with no foreign key: a chat
-- outlives them.
--
-- Access: owned directly (RLS bucket A, docs/security/rls-step2-plan.md §1.2),
-- the same shape as `document_notes`: RLS on; anon gets nothing;
-- `authenticated` gets SELECT/INSERT/UPDATE/DELETE behind own-row policies on
-- `user_id = (SELECT app_auth.uid())`; service_role gets ALL.
--
-- Idempotent, additive, touches no existing row.
--
-- Reverse (by hand, as the migration role):
--   DROP TABLE IF EXISTS public.clov_chats;
-- (The saved chats are lost; no document or note is.)

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.clov_chats (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title      TEXT,                                  -- 🔒 AES-GCM
    turns      TEXT NOT NULL,                         -- 🔒 AES-GCM (JSON)
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.clov_chats IS
    'A student''s saved chats with Clov in the Library. title/turns are AES-GCM encrypted.';

CREATE INDEX IF NOT EXISTS idx_clov_chats_user_updated
    ON public.clov_chats (user_id, updated_at DESC);

-- No updated_at trigger: it says when something was last asked, and is the
-- version an added turn is checked against. A rename must not move the chat.

ALTER TABLE public.clov_chats ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    r TEXT;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON TABLE public.clov_chats FROM %I', r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.clov_chats TO service_role;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        RETURN;
    END IF;
    DROP POLICY IF EXISTS clov_chats_select_own ON public.clov_chats;
    CREATE POLICY clov_chats_select_own ON public.clov_chats FOR SELECT TO authenticated
        USING (user_id = (SELECT app_auth.uid()));
    DROP POLICY IF EXISTS clov_chats_insert_own ON public.clov_chats;
    CREATE POLICY clov_chats_insert_own ON public.clov_chats FOR INSERT TO authenticated
        WITH CHECK (user_id = (SELECT app_auth.uid()));
    DROP POLICY IF EXISTS clov_chats_update_own ON public.clov_chats;
    CREATE POLICY clov_chats_update_own ON public.clov_chats FOR UPDATE TO authenticated
        USING (user_id = (SELECT app_auth.uid()))
        WITH CHECK (user_id = (SELECT app_auth.uid()));
    DROP POLICY IF EXISTS clov_chats_delete_own ON public.clov_chats;
    CREATE POLICY clov_chats_delete_own ON public.clov_chats FOR DELETE TO authenticated
        USING (user_id = (SELECT app_auth.uid()));
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.clov_chats TO authenticated;
END $$;
