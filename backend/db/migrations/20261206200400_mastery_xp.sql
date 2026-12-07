-- Quiz v2 (docs/design/quiz-v2.md §3.6b, §9.4): XP from mastery.
--
-- With the `mastery_xp` flag on, a student's XP is 1,000 x the sum of the
-- mastery their knowledge graph shows, so it rises AND FALLS with what they
-- actually know. This is its ledger: append-only, one row per change.
--
-- Deploy order: BEFORE the code. The flag is off, so nothing writes here
-- until an operator turns it on and runs scripts/backfill_mastery_xp.py.
--
-- Why a ledger and not just the cached total: the quiz shows the change after
-- every answer ("+118 XP"), the daily goal sums today's rows, and "best day"
-- reads the history. A single number could answer none of those, and
-- recomputing from learner_state would give a different answer every time
-- decay moved. Nothing here is belief — it is DERIVED from learner_state and
-- never written back, so this is not a second writer of the learner model
-- (learning-loop invariant 1).
--
-- Posture: students may read their own rows (the leaderboard and the activity
-- feed are theirs), but only the backend writes. That is one policy more than
-- the other quiz v2 tables, and it matches xp_events, which this replaces
-- while the flag is on.

CREATE TABLE IF NOT EXISTS mastery_xp_events (
    id              TEXT PRIMARY KEY,                   -- minted in Python
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    -- SIGNED. A wrong answer lowers mastery, and decay between sessions lowers
    -- it again, so a row can be negative. The TOTAL can never go below zero —
    -- it is a sum of non-negative mastery values — but a delta can.
    amount          INTEGER NOT NULL,
    total_after     INTEGER NOT NULL CHECK (total_after >= 0),
    cause           TEXT NOT NULL CHECK (cause IN ('quiz_answer', 'sync', 'baseline')),
    -- The quiz_v2_item_responses.id for 'quiz_answer'. Deliberately NOT a
    -- foreign key: this ledger outlives any one quiz, and deleting a session
    -- must never silently rewrite a student's XP history.
    source_id       TEXT,
    -- 'quiz_answer:<response id>', 'sync:<user>:<UTC hour>', 'baseline:<user>'.
    -- The UNIQUE below is what makes a retried answer POST write nothing new
    -- and the hourly /me sync write at most one row an hour.
    idempotency_key TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT mastery_xp_events_user_key_key UNIQUE (user_id, idempotency_key)
);

-- Today's XP, best day, and the activity feed all read one student newest-first.
CREATE INDEX IF NOT EXISTS mastery_xp_events_user_created_idx
    ON mastery_xp_events (user_id, created_at DESC);


-- The cached total: the latest total_after. Read by every surface that shows
-- XP, so it is a column rather than an aggregate over the ledger.
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS mastery_xp INTEGER NOT NULL DEFAULT 0;


ALTER TABLE mastery_xp_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE mastery_xp_events FROM PUBLIC;
DO $$
DECLARE
    r TEXT;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON TABLE mastery_xp_events FROM %I', r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        -- Read-only, own rows: a student may see their own XP history. The
        -- predicate matches the other own-row policies
        -- (20261108094129_rls_policies.sql) and uses app_auth.uid().
        GRANT SELECT ON TABLE mastery_xp_events TO authenticated;
        EXECUTE $q$DROP POLICY IF EXISTS mastery_xp_events_select_own
                   ON public.mastery_xp_events$q$;
        EXECUTE $q$CREATE POLICY mastery_xp_events_select_own
                   ON public.mastery_xp_events FOR SELECT TO authenticated
                   USING (user_id = (SELECT app_auth.uid()))$q$;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        -- REVOKE first, then grant exactly two privileges: service_role holds
        -- ALL on a new public table through Supabase's default privileges, so
        -- an additive GRANT would leave it with UPDATE and DELETE. The ledger
        -- is APPEND-ONLY — an XP change is never retracted, a later row
        -- corrects it, exactly as the mastery journal is voided rather than
        -- deleted (learning-loop invariant 4). Same idiom as the loop's
        -- narrowed records (20261109032302_learning_loop_rls.sql).
        REVOKE ALL ON TABLE mastery_xp_events FROM service_role;
        GRANT SELECT, INSERT ON TABLE mastery_xp_events TO service_role;
    END IF;
END $$;
