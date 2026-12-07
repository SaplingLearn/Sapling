-- Quiz v2 (docs/design/quiz-v2.md §3.4): what a student DID, as analytics.
--
-- One row per action — a hint taken, a skip, the stopwatch hidden, "How does
-- this work?" opened, a problem reported. None of it is evidence and none of
-- it moves mastery; it exists so the questions §13 asks can be answered:
-- which types people skip, where the hints run out, whether anyone uses the
-- stopwatch.
--
-- Deploy order: BEFORE the code. Posture: service-only, as the other quiz v2
-- tables are.
--
-- PLAINTEXT, and deliberately so. `meta` holds counts and enums only — never
-- a student's words, never a model's (learning-loop invariant 14). A column
-- that could hold a sentence would eventually hold one, so there is none:
-- what a student typed lives encrypted in quiz_v2_item_responses.answer_json
-- and nowhere else.

CREATE TABLE IF NOT EXISTS quiz_v2_item_events (
    id          TEXT PRIMARY KEY,                        -- minted in Python
    session_id  TEXT NOT NULL
                    REFERENCES quiz_v2_sessions(id) ON DELETE CASCADE,
    -- Nullable: a stopwatch pause or a guide open belongs to the session, not
    -- to any one question. A session-level event with a made-up item id would
    -- be worse than an honest NULL.
    item_id     TEXT REFERENCES quiz_v2_items(id) ON DELETE CASCADE,
    type        TEXT NOT NULL CHECK (type IN (
                    'hint', 'skip', 'unskip',
                    'stopwatch_pause', 'stopwatch_resume', 'stopwatch_hide',
                    'how_open', 'guide_open', 'report',
                    'dialogue_turn', 'dictation_start', 'dictation_stop'
                )),
    at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    meta        JSONB NOT NULL DEFAULT '{}'::jsonb       -- counts and enums ONLY
);

-- The two reads this table has: a session's own trail (the results screen's
-- per-item detail) and the §13 rollups by type.
CREATE INDEX IF NOT EXISTS quiz_v2_item_events_session_at_idx
    ON quiz_v2_item_events (session_id, at);
CREATE INDEX IF NOT EXISTS quiz_v2_item_events_type_at_idx
    ON quiz_v2_item_events (type, at DESC);


DO $$
DECLARE
    r TEXT;
BEGIN
    ALTER TABLE quiz_v2_item_events ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE quiz_v2_item_events FROM PUBLIC;
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format(
                'REVOKE ALL ON TABLE quiz_v2_item_events FROM %I', r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        -- Append-only in practice: an action a student took is a fact about
        -- the past, and nothing in the product edits one. The grant says so
        -- (tests/integration/test_rls_lockdown_db.py::SERVICE_ROLE_NARROWED)
        -- rather than leaving a DELETE nobody intends to use.
        REVOKE ALL ON TABLE quiz_v2_item_events FROM service_role;
        GRANT SELECT, INSERT ON TABLE quiz_v2_item_events TO service_role;
    END IF;
END $$;
