-- Lesson artifacts the Tutor makes for a student (the chat-first Tutor's
-- artifacts pane, `tutor_chat`; owner decision 2026-11-30; learning-loop spec
-- §13 A154).
--
-- What this adds
-- --------------
-- public.tutor_artifacts: one row per lesson artifact a student asked the
-- Tutor to make for a course: a worked example, a step-through, a diagram or
-- a cheat sheet (services/tutor_artifacts). The other artifacts in the pane
-- are views of rows that already exist (the plan, flashcards, notes, study
-- guides, quiz attempts, saved items) and store nothing here.
--
--   course_id   the ABSTRACT course (the id the HTTP boundary speaks).
--               ON DELETE CASCADE, like tutor_saved_items.
--   session_id  the tutor session it was made from, when it was (nullable).
--               ON DELETE SET NULL: the artifact belongs to the course, so
--               deleting the session keeps it.
--   kind        'example' | 'trace' | 'diagram' | 'sheet' (CHECK below).
--   title       🔒 TEXT (services/encryption.py, bound to the row id).
--   topic       🔒 TEXT: what the student asked for, as typed.
--   content     🔒 JSON: the artifact's body (models/tutor_artifact.py).
--
-- Access: owned directly (RLS bucket A, docs/security/rls-step2-plan.md §1.2),
-- exactly like tutor_saved_items (20261126055016): RLS on; anon gets nothing;
-- `authenticated` gets SELECT/INSERT/UPDATE/DELETE behind own-row policies on
-- `user_id = (SELECT app_auth.uid())`; service_role gets ALL.
--
-- Account data: wiped by services/account_wipe.py and copied by
-- services/account_bundle.py (re-sealed per row; course_id remapped).
--
-- Order: additive; apply before the code that reads it. With `tutor_chat` off
-- nothing reads or writes the table.
--
-- Idempotent, additive, touches no existing data.
--
-- Reverse (by hand, as the migration role):
--   DROP TABLE IF EXISTS public.tutor_artifacts;   -- drops its policies and indexes

CREATE TABLE IF NOT EXISTS public.tutor_artifacts (
    id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id    TEXT NOT NULL REFERENCES public.users(id)    ON DELETE CASCADE,
    course_id  TEXT NOT NULL REFERENCES public.courses(id)  ON DELETE CASCADE,
    session_id TEXT          REFERENCES public.sessions(id) ON DELETE SET NULL,
    kind       TEXT NOT NULL CHECK (kind IN ('example', 'trace', 'diagram', 'sheet')),
    title      TEXT NOT NULL,                       -- 🔒
    topic      TEXT NOT NULL,                       -- 🔒
    content    TEXT NOT NULL,                       -- 🔒 (JSON)
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.tutor_artifacts IS
    'Lesson artifacts the Tutor made for a student (worked example, step-through, diagram, cheat sheet). title/topic/content are encrypted (services/encryption.py).';

-- The pane lists one course's artifacts; the wipe lists a user's.
CREATE INDEX IF NOT EXISTS idx_tutor_artifacts_user_course
    ON public.tutor_artifacts (user_id, course_id, created_at DESC);
-- The courses and sessions ON DELETE actions look rows up by them alone.
CREATE INDEX IF NOT EXISTS idx_tutor_artifacts_course
    ON public.tutor_artifacts (course_id);
CREATE INDEX IF NOT EXISTS idx_tutor_artifacts_session
    ON public.tutor_artifacts (session_id);

-- ── access: owned directly (bucket A, the same shape as tutor_saved_items) ──

ALTER TABLE public.tutor_artifacts ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    r TEXT;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON TABLE public.tutor_artifacts FROM %I', r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.tutor_artifacts TO service_role;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        RETURN;
    END IF;
    EXECUTE $q$DROP POLICY IF EXISTS tutor_artifacts_select_own ON public.tutor_artifacts$q$;
    EXECUTE $q$CREATE POLICY tutor_artifacts_select_own ON public.tutor_artifacts FOR SELECT TO authenticated
            USING (user_id = (SELECT app_auth.uid()))$q$;
    EXECUTE $q$DROP POLICY IF EXISTS tutor_artifacts_insert_own ON public.tutor_artifacts$q$;
    EXECUTE $q$CREATE POLICY tutor_artifacts_insert_own ON public.tutor_artifacts FOR INSERT TO authenticated
            WITH CHECK (user_id = (SELECT app_auth.uid()))$q$;
    EXECUTE $q$DROP POLICY IF EXISTS tutor_artifacts_update_own ON public.tutor_artifacts$q$;
    EXECUTE $q$CREATE POLICY tutor_artifacts_update_own ON public.tutor_artifacts FOR UPDATE TO authenticated
            USING (user_id = (SELECT app_auth.uid()))
            WITH CHECK (user_id = (SELECT app_auth.uid()))$q$;
    EXECUTE $q$DROP POLICY IF EXISTS tutor_artifacts_delete_own ON public.tutor_artifacts$q$;
    EXECUTE $q$CREATE POLICY tutor_artifacts_delete_own ON public.tutor_artifacts FOR DELETE TO authenticated
            USING (user_id = (SELECT app_auth.uid()))$q$;
    EXECUTE $q$GRANT SELECT, INSERT, UPDATE, DELETE ON public.tutor_artifacts TO authenticated$q$;
END $$;
