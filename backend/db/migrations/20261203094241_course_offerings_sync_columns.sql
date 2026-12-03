-- course_offerings: the columns a per-school, per-term offerings sync needs,
-- and two columns production is missing.
--
-- 1. Drift repair. `meeting_times`, `location` and `syllabus_url` come from the
--    0001 baseline and survive 0020's rename on a database built from the
--    migrations (and on staging). Production does not have them (read-only
--    check, 2026-12-03): they were dropped there out of band. Anything that
--    writes a section's meeting pattern would fail on production only.
--    ADD COLUMN IF NOT EXISTS is a no-op everywhere else.
--
-- 2. Sync provenance, all nullable, all NULL on every existing row:
--      component   the section's kind as the registrar names it (LEC, LAB, DIS)
--      source      which feed wrote the row ('bu-class-search'); NULL = the app
--                  created it on demand (services/academics.py::resolve_offering)
--      source_ref  the feed's own stable key for the section (term code + class
--                  number), so a re-run updates the same row even if the
--                  registrar renames the section
--      synced_at   when the feed last confirmed the row
--    UNIQUE (source, source_ref) where a ref is set: one row per feed section.
--
-- 3. Two indexes the term-scoped reads have been scanning without:
--    "every offering of a term" and "every student in an offering".
--
-- Additive; safe in either deploy order (no request-path code reads the new
-- columns; scripts/sync_offerings.py needs them and says so). The table keeps
-- its RLS, its signed-in SELECT policy and its table-level SELECT grant to
-- `authenticated`, which new columns inherit; none of this is personal data.
ALTER TABLE course_offerings
    ADD COLUMN IF NOT EXISTS meeting_times TEXT,
    ADD COLUMN IF NOT EXISTS location      TEXT,
    ADD COLUMN IF NOT EXISTS syllabus_url  TEXT,
    ADD COLUMN IF NOT EXISTS component     TEXT,
    ADD COLUMN IF NOT EXISTS source        TEXT,
    ADD COLUMN IF NOT EXISTS source_ref    TEXT,
    ADD COLUMN IF NOT EXISTS synced_at     TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS course_offerings_source_ref_key
    ON course_offerings (source, source_ref)
    WHERE source_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_course_offerings_term
    ON course_offerings (term_id);

CREATE INDEX IF NOT EXISTS idx_enrollments_offering
    ON enrollments (offering_id);
