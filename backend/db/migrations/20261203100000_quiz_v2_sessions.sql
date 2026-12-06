-- Quiz v2 (docs/design/quiz-v2.md §3.1): one quiz run.
--
-- Deploy order: BEFORE the code. services/quiz_v2/sessions.py names every
-- column here; without the table every /api/quiz/v2/sessions call 500s. The
-- quiz_v2 flag is off, so nothing calls it until an operator turns it on.
--
-- Posture: service-only (RLS step 2, #115 bucket E), the same as the learning
-- loop's tables and quiz_attempts. RLS on with NO policy denies every role
-- that does not bypass it; the backend is service_role, which does. The role
-- statements are guarded because anon/authenticated/service_role are
-- Supabase's: a plain Postgres has none of them and an unguarded REVOKE
-- naming one aborts the whole migration.
--
-- plan_json is 🔒 (services/encryption.py, AAD = table|column|row id): it
-- holds the concept names and focus sections the student picked.
-- generation_json is PLAINTEXT on purpose — step statuses, counts, model ids
-- and the request id, never a word the student or the model wrote — so an
-- operator can read why a generation failed without a key.

CREATE TABLE IF NOT EXISTS quiz_v2_sessions (
    id              TEXT PRIMARY KEY,                    -- 'qs_' + uuid, minted in Python
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id       TEXT REFERENCES courses(id) ON DELETE SET NULL,
    -- Where the student came from, so Back and the summary's next step return
    -- there (spec §9.1).
    entry           TEXT NOT NULL CHECK (entry IN (
                        'hub_up_next', 'builder', 'study_guide', 'tree',
                        'quick_review', 'files', 'notes', 'dashboard')),
    status          TEXT NOT NULL DEFAULT 'generating' CHECK (status IN (
                        'generating', 'ready', 'in_progress', 'retry',
                        'completed', 'abandoned', 'failed')),
    plan_json       TEXT,                                -- 🔒 concepts, sections, length, types
    length          TEXT NOT NULL CHECK (length IN ('quick', 'standard', 'deep')),
    preset          TEXT NOT NULL CHECK (preset IN (
                        'ai_next_exam', 'exam_style', 'learn', 'concept',
                        'calc', 'recall', 'custom')),
    types           TEXT[] NOT NULL DEFAULT '{}',        -- the enabled type keys (spec §4)
    stopwatch_on    BOOLEAN NOT NULL DEFAULT true,
    -- Client-reported, server-clamped (spec §9.5): time never moves mastery,
    -- so a wrong number here costs an estimate, never a grade.
    elapsed_ms      INTEGER NOT NULL DEFAULT 0 CHECK (elapsed_ms >= 0),
    -- The sum of the served items' recommended times (services/quiz_v2/catalog.py).
    budget_ms       INTEGER NOT NULL DEFAULT 0 CHECK (budget_ms >= 0),
    -- Written at completion. Signed: mastery XP can fall over a session
    -- (spec §9.4), so this is not >= 0.
    xp_delta        INTEGER,
    generation_json JSONB NOT NULL DEFAULT '{}'::jsonb,  -- plaintext: statuses, counts, ids
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at      TIMESTAMPTZ,
    completed_at    TIMESTAMPTZ,
    abandoned_at    TIMESTAMPTZ
);

-- Resume (GET /resume) and history both read newest-first for one student,
-- filtered by status (spec §9.6, §7).
CREATE INDEX IF NOT EXISTS quiz_v2_sessions_user_status_created_idx
    ON quiz_v2_sessions (user_id, status, created_at DESC);

ALTER TABLE quiz_v2_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE quiz_v2_sessions FROM PUBLIC;
DO $$
DECLARE
    r TEXT;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON TABLE quiz_v2_sessions FROM %I', r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE quiz_v2_sessions TO service_role;
    END IF;
END $$;
