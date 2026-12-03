-- Quiz v2 (docs/design/quiz-v2.md §3.2, §3.3): the items of a session and the
-- answers to them.
--
-- Deploy order: BEFORE the code, and after 20261203100000_quiz_v2_sessions.sql
-- (both reference it).
--
-- Posture: service-only, as quiz_v2_sessions is. Encrypted columns are marked
-- 🔒 and bound with AAD = table|column|row id (services/encryption.py).
--
-- The one rule worth stating twice: key_json NEVER leaves the server before
-- the student has answered (learning-loop invariant 6, spec §8.1). It is a
-- separate column from payload_json precisely so a read that serves an
-- unanswered item cannot carry it by accident.

CREATE TABLE IF NOT EXISTS quiz_v2_items (
    id                      TEXT PRIMARY KEY,            -- 'qi_' + uuid, minted in Python
    session_id              TEXT NOT NULL
                                REFERENCES quiz_v2_sessions(id) ON DELETE CASCADE,
    position                INTEGER NOT NULL CHECK (position >= 0),
    type                    TEXT NOT NULL,               -- one of the 26 keys (catalog.py)
    variant                 TEXT,                        -- e.g. 'mc.multi', 'sequence.rank'
    -- The mastery target. SET NULL, not CASCADE: a student who deletes a
    -- concept mid-session keeps their answers and their score; the item just
    -- stops writing evidence (spec §11, "concept deleted mid-session").
    concept_node_id         TEXT REFERENCES graph_nodes(id) ON DELETE SET NULL,
    -- Evidence also flows here at 0.3 weight (spec §8.2).
    secondary_concept_ids   TEXT[] NOT NULL DEFAULT '{}',
    difficulty              TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
    payload_json            TEXT NOT NULL,               -- 🔒 what the student sees
    key_json                TEXT,                        -- 🔒 answer key; withheld until feedback
    hints_json              TEXT,                        -- 🔒 the three ladder rungs (spec §19.3)
    -- Plaintext: the document title is the student's own and is encrypted
    -- where it lives; this carries ids, a locator and a relevance number.
    source_json             JSONB NOT NULL DEFAULT '{}'::jsonb,
    -- services/quiz_v2/shared/identity.py::question_hash — the repetition
    -- guard and the per-type item statistics key on it. Plaintext by
    -- necessity: it is a lookup key, and invariant 9 forbids an eq. filter on
    -- ciphertext.
    question_hash           TEXT,
    recommended_ms          INTEGER NOT NULL CHECK (recommended_ms > 0),
    is_prereq_warmup        BOOLEAN NOT NULL DEFAULT false,
    -- Spec §4.0: two or three consecutive items can share one scenario.
    group_id                TEXT,
    group_position          SMALLINT CHECK (group_position >= 1),
    -- Re-served at the end after a skip (spec §9.2). The spec calls this
    -- column `returning`, which is a reserved word in Postgres; named like
    -- its neighbour is_prereq_warmup instead of quoting it at every call
    -- site (spec §15, decided by Claude Code, pending owner review).
    is_returning            BOOLEAN NOT NULL DEFAULT false,
    -- Spec §16.3: the usefulness score and its parts, the Bloom level, the
    -- affordances used, any substitution note. Plaintext enums and numbers
    -- only — it feeds analytics and the "Why this question?" popover.
    generation_meta         JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT quiz_v2_items_session_position_key UNIQUE (session_id, position),
    -- A grouped item has both of its group columns or neither.
    CONSTRAINT quiz_v2_items_group_pair CHECK (
        (group_id IS NULL) = (group_position IS NULL)
    )
);

-- The session render reads every item in order; the UNIQUE above is a btree
-- on (session_id, position), which already serves it, so there is no second
-- index on session_id.

-- The repetition guard (spec §6.5 step 4) asks "has this student seen this
-- question in the last 30 days?", which is a hash lookup across sessions.
CREATE INDEX IF NOT EXISTS quiz_v2_items_question_hash_idx
    ON quiz_v2_items (question_hash)
    WHERE question_hash IS NOT NULL;

-- Per-concept review and the summary's mastery bars.
CREATE INDEX IF NOT EXISTS quiz_v2_items_concept_idx
    ON quiz_v2_items (concept_node_id)
    WHERE concept_node_id IS NOT NULL;


CREATE TABLE IF NOT EXISTS quiz_v2_item_responses (
    id                 TEXT PRIMARY KEY,                 -- minted in Python (it is the AAD row key)
    item_id            TEXT NOT NULL
                           REFERENCES quiz_v2_items(id) ON DELETE CASCADE,
    round              TEXT NOT NULL CHECK (round IN ('main', 'retry')),
    -- 1, or 2 for the one "Try again" after a wrong main-round answer.
    attempt            SMALLINT NOT NULL CHECK (attempt IN (1, 2)),
    answer_json        TEXT NOT NULL,                    -- 🔒 the type's answer shape
    outcome            TEXT NOT NULL CHECK (outcome IN (
                           'correct', 'partial', 'wrong', 'ungraded', 'skipped')),
    credit             REAL NOT NULL DEFAULT 0 CHECK (credit >= 0.0 AND credit <= 1.0),
    -- Spec §9.4: stated confidence is stored for calibration and
    -- misconceptions, and is NEVER a weight.
    wager              TEXT CHECK (wager IN ('unsure', 'fairly', 'certain')),
    hints_used         SMALLINT NOT NULL DEFAULT 0 CHECK (hints_used BETWEEN 0 AND 3),
    time_ms            INTEGER NOT NULL DEFAULT 0 CHECK (time_ms >= 0),
    grader             TEXT NOT NULL CHECK (grader IN ('deterministic', 'ai', 'self')),
    grader_confidence  REAL CHECK (grader_confidence >= 0.0 AND grader_confidence <= 1.0),
    feedback_json      TEXT,                             -- 🔒 verdict, per-part marks, misconception
    -- Signed: a wrong answer lowers mastery, so it lowers XP (spec §9.4).
    xp_delta           INTEGER NOT NULL DEFAULT 0,
    answered_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- The idempotency contract (spec §7): one row per (item, round, attempt).
    -- A retried POST with the same client_request_id returns this row instead
    -- of grading again, so a lost response can never double-count evidence.
    CONSTRAINT quiz_v2_item_responses_attempt_key UNIQUE (item_id, round, attempt)
);

-- No separate item_id index: the UNIQUE above is a btree whose leading column
-- is item_id, which serves both the per-item lookup and the session scan.


-- Spec §3.4: one row per action, PLAINTEXT, analytics only. Counts and enums,
-- never a word the student wrote (learning-loop invariant 14).
CREATE TABLE IF NOT EXISTS quiz_v2_item_events (
    id          BIGSERIAL PRIMARY KEY,
    session_id  TEXT NOT NULL REFERENCES quiz_v2_sessions(id) ON DELETE CASCADE,
    item_id     TEXT REFERENCES quiz_v2_items(id) ON DELETE CASCADE,
    type        TEXT NOT NULL CHECK (type IN (
                    'hint', 'skip', 'unskip', 'stopwatch_pause', 'stopwatch_resume',
                    'stopwatch_hide', 'how_open', 'guide_open', 'report',
                    'dialogue_turn', 'dictation_start', 'dictation_stop')),
    at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    meta        JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS quiz_v2_item_events_session_at_idx
    ON quiz_v2_item_events (session_id, at);


DO $$
DECLARE
    t TEXT;
    r TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'quiz_v2_items', 'quiz_v2_item_responses', 'quiz_v2_item_events'
    ] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC', t);
        FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
                EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', t, r);
            END IF;
        END LOOP;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
            EXECUTE format(
                'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO service_role', t);
        END IF;
    END LOOP;
    -- quiz_v2_item_events is the only one with a sequence of its own.
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format(
                'REVOKE ALL ON SEQUENCE quiz_v2_item_events_id_seq FROM %I', r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT USAGE, SELECT ON SEQUENCE quiz_v2_item_events_id_seq TO service_role;
    END IF;
END $$;
REVOKE ALL ON SEQUENCE quiz_v2_item_events_id_seq FROM PUBLIC;
