-- Quiz v2 (docs/design/quiz-v2.md §3.5): Practice from your files.
--
-- A student points at exams, homework or study guides already in their
-- library; a blueprint agent reads each question into a row here, they untick
-- what they do not want, and generation makes TWINS — same type and skill,
-- new numbers and context, citing the original (§6.8).
--
-- Deploy order: BEFORE the code. Posture: service-only, as the other quiz v2
-- tables are.
--
-- stem_summary is 🔒: it is a summary of the student's own exam question.
-- Everything else is an id, an enum or a count.

CREATE TABLE IF NOT EXISTS quiz_v2_source_sets (
    id            TEXT PRIMARY KEY,                      -- minted in Python (AAD row key)
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id     TEXT REFERENCES courses(id) ON DELETE SET NULL,
    kind          TEXT NOT NULL CHECK (kind IN ('exam', 'homework', 'study_guide')),
    document_ids  TEXT[] NOT NULL DEFAULT '{}',
    status        TEXT NOT NULL DEFAULT 'reading'
                      CHECK (status IN ('reading', 'ready', 'failed')),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS quiz_v2_source_sets_user_created_idx
    ON quiz_v2_source_sets (user_id, created_at DESC);


CREATE TABLE IF NOT EXISTS quiz_v2_blueprints (
    id               TEXT PRIMARY KEY,                   -- minted in Python (AAD row key)
    set_id           TEXT NOT NULL
                         REFERENCES quiz_v2_source_sets(id) ON DELETE CASCADE,
    position         INTEGER NOT NULL CHECK (position >= 0),
    type             TEXT NOT NULL,                      -- one of the 26 keys
    -- SET NULL for the same reason quiz_v2_items.concept_node_id is: deleting
    -- a concept must not delete the record of what was on the exam.
    concept_node_id  TEXT REFERENCES graph_nodes(id) ON DELETE SET NULL,
    points           REAL CHECK (points >= 0),
    skill            TEXT,
    stem_summary     TEXT,                               -- 🔒 a summary of the original question
    -- The student's tick on the Blueprint screen. Default true: the set is
    -- shown with everything selected and they remove what they do not want.
    include          BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT quiz_v2_blueprints_set_position_key UNIQUE (set_id, position)
);


-- A twin names the blueprint it came from, so the item can say "Twin of
-- Midterm 1, Q4" (spec §16.5) and the planner can avoid making two twins of
-- one question. Added here rather than in the items migration because it is
-- this table's foreign key.
ALTER TABLE quiz_v2_items
    ADD COLUMN IF NOT EXISTS blueprint_id TEXT
        REFERENCES quiz_v2_blueprints(id) ON DELETE SET NULL;


DO $$
DECLARE
    t TEXT;
    r TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['quiz_v2_source_sets', 'quiz_v2_blueprints'] LOOP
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
END $$;
