-- Quiz v2 (docs/design/quiz-v2.md §3.5b, §16.1): what each chunk can be
-- asked about.
--
-- The planner's fit rules (§16.2) need to know whether a concept's material
-- contains a dataset, a process, a worked quantity — a `data` item cannot be
-- written from a page of definitions, however relevant that page is. Asking a
-- model that question per quiz would mean re-reading the same lecture notes
-- for every student every session, so it is answered ONCE per chunk, at index
-- time, by the `quiz_v2.profile_chunk` job.
--
-- Deploy order: BEFORE the code. Posture: service-only, as the other quiz v2
-- tables are.
--
-- `affordances` is PLAINTEXT and must stay that way: it is a list of enums
-- with graph node ids, a section name and a locator — the planner reads it on
-- every generation, and encrypting it would mean decrypting hundreds of rows
-- to answer "can this concept carry a calc question". `excerpt` is the one
-- place a fragment of the student's own material may be kept, so it is 🔒.

CREATE TABLE IF NOT EXISTS chunk_profiles (
    -- The chunk IS the row key: one profile per chunk, and the cascade below
    -- is what guarantees a withdrawn chunk leaves no description of itself
    -- behind (#629/#630 — a profile of a private chunk is still about it).
    chunk_id     TEXT PRIMARY KEY
                     REFERENCES course_chunks(id) ON DELETE CASCADE,
    affordances  JSONB NOT NULL DEFAULT '[]'::jsonb,
    excerpt      TEXT,                                   -- 🔒 optional
    profiled_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Which model said so, so a re-profile after a model change can find the
    -- rows written by the old one.
    model        TEXT
);

-- The planner's read is "profiles for these chunk ids", which the primary key
-- already serves. This one is for the re-profile sweep: the rows a given
-- model wrote, oldest first.
CREATE INDEX IF NOT EXISTS chunk_profiles_model_profiled_idx
    ON chunk_profiles (model, profiled_at);


DO $$
DECLARE
    r TEXT;
BEGIN
    ALTER TABLE chunk_profiles ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE chunk_profiles FROM PUBLIC;
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON TABLE chunk_profiles FROM %I', r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        -- UPDATE and DELETE are real here, unlike the events table: a
        -- re-indexed document re-profiles its chunks, and a re-profile that
        -- could only insert would fail on the primary key.
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE chunk_profiles TO service_role;
    END IF;
END $$;
