-- 20261205204901_tutor_plans.sql
-- Tutor plans (docs/design/tutor-plans-backend.md, owner-approved 2026-12-05).
--
-- What this adds
-- --------------
-- public.plans: one row per plan, a stored goal a student works through in a
-- few tutor sessions (services/plans/store.py is the only writer).
--
--   course_id        the ABSTRACT course (the id the HTTP boundary speaks).
--   target_*         what the plan is for. The title and date of an exam or
--                    assignment are COPIED at creation, so a later syllabus
--                    change never moves a plan.
--   status           'active' | 'finished' | 'stopped'; at most one active
--                    plan per (student, course), by the partial unique index
--                    below (a second create is the API's 409 plan_active).
--   concept_ids      every concept in learning order (graph_nodes ids).
--   prerequisite_ids the ones added because a picked concept builds on them;
--                    a subset of concept_ids.
--   note             🔒 TEXT: the student's note for the tutor
--                    (services/encryption.py, bound to the row id, which is
--                    minted in Python before the insert).
--   readiness_start  node id -> belief (or null) when the plan was made.
--   readiness_end    the same snapshot when it finished or was stopped.
--
-- public.plan_sessions: the plan's sessions, PK (plan_id, idx). `idx` is the
-- 1-based index (`index` on the wire). `session_id` is the tutor session that
-- ran it (UNIQUE: one tutor session runs at most one plan session; SET NULL
-- when that session is deleted). Sessions not yet started are rewritten when
-- the plan is replanned; a started or finished one never is.
--
-- public.sessions.plan_id: the plan a tutor session belongs to (SET NULL when
-- the plan goes).
--
-- Access: service-only (bucket E), the learning loop's idiom
-- (20261120205818_learning_system.sql, e.g. learning_reveals): RLS on, no
-- policies, PUBLIC/anon/authenticated revoked, service_role gets SELECT,
-- INSERT, UPDATE, DELETE. The plan routes check ownership in code.
--
-- Account data: wiped by services/account_wipe.py (plan_sessions by cascade),
-- copied by services/account_bundle.py (note re-sealed per row, course_id
-- remapped, session ids preserved), purged with the wipe.
--
-- Order: additive; apply before the code that reads it.
--
-- Idempotent, additive, touches no existing data.
--
-- Reverse (by hand, as the migration role):
--   ALTER TABLE public.sessions DROP COLUMN IF EXISTS plan_id;
--   DROP TABLE IF EXISTS public.plan_sessions;
--   DROP TABLE IF EXISTS public.plans;

CREATE TABLE IF NOT EXISTS plans (
    id               TEXT        PRIMARY KEY,
    user_id          TEXT        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id        TEXT        NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    target_kind      TEXT        NOT NULL CHECK (target_kind IN ('exam', 'assignment', 'course', 'custom')),
    target_ref       TEXT,
    target_title     TEXT        NOT NULL,
    target_date      DATE,
    status           TEXT        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'finished', 'stopped')),
    concept_ids      TEXT[]      NOT NULL,
    prerequisite_ids TEXT[]      NOT NULL DEFAULT '{}',
    note             TEXT,
    session_minutes  SMALLINT    NOT NULL CHECK (session_minutes IN (20, 30, 45)),
    check_in         BOOLEAN     NOT NULL,
    practice_exam    BOOLEAN     NOT NULL,
    readiness_start  JSONB       NOT NULL DEFAULT '{}'::jsonb,
    readiness_end    JSONB,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at         TIMESTAMPTZ,
    CONSTRAINT plans_prerequisites_in_plan CHECK (prerequisite_ids <@ concept_ids),
    CONSTRAINT plans_ended_iff_not_active CHECK ((status = 'active') = (ended_at IS NULL))
);

COMMENT ON TABLE plans IS
    'Tutor plans: a goal worked through in a few tutor sessions. note is encrypted (services/encryption.py).';
COMMENT ON COLUMN plans.note IS '🔒 encrypted (services/encryption.py, bound to plans.id)';

-- One active plan per course per student (the API's 409 plan_active).
CREATE UNIQUE INDEX IF NOT EXISTS plans_one_active_per_course
    ON plans (user_id, course_id) WHERE status = 'active';
-- The Plans page lists a student's plans newest first; the wipe lists them too.
CREATE INDEX IF NOT EXISTS plans_user_created
    ON plans (user_id, created_at DESC);
-- The courses ON DELETE CASCADE looks rows up by course alone.
CREATE INDEX IF NOT EXISTS plans_course
    ON plans (course_id);

CREATE TABLE IF NOT EXISTS plan_sessions (
    plan_id      TEXT        NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
    idx          SMALLINT    NOT NULL CHECK (idx >= 1),
    kind         TEXT        NOT NULL CHECK (kind IN ('learn', 'practice_exam')),
    planned_date DATE,
    concept_ids  TEXT[]      NOT NULL,
    check_in     BOOLEAN     NOT NULL DEFAULT false,
    session_id   TEXT        UNIQUE REFERENCES sessions(id) ON DELETE SET NULL,
    finished_at  TIMESTAMPTZ,
    PRIMARY KEY (plan_id, idx)
);

COMMENT ON TABLE plan_sessions IS
    'The sessions of a tutor plan (1-based idx). Rows not yet started are rewritten on replan.';

ALTER TABLE sessions
    ADD COLUMN IF NOT EXISTS plan_id TEXT REFERENCES plans(id) ON DELETE SET NULL;

-- The plans ON DELETE SET NULL, and "the sessions of this plan", look up by it.
CREATE INDEX IF NOT EXISTS idx_sessions_plan_id
    ON sessions (plan_id) WHERE plan_id IS NOT NULL;

-- ── access: service-only (bucket E), the learning loop's idiom ──────────────

ALTER TABLE plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE plans FROM PUBLIC;
REVOKE ALL ON TABLE plan_sessions FROM PUBLIC;
DO $$
DECLARE
    r TEXT;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON TABLE plans FROM %I', r);
            EXECUTE format('REVOKE ALL ON TABLE plan_sessions FROM %I', r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE plans TO service_role;
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE plan_sessions TO service_role;
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';
