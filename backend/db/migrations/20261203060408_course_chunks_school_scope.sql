-- ── course_chunks: a shared chunk stays inside its own school (P4-02) ──────
--
-- `course_chunks.course_id` holds the bare course CODE ("CS101"), but codes
-- are only unique per school (0020: UNIQUE (school_id, course_code)). So a
-- student at another school, enrolled in a course that happens to share the
-- code, was served this class's shared pool through `match_course_chunks`
-- (tests/integration/test_cross_student_retrieval_db.py::test_k3).
--
-- Fix, inside the RPC, with no data change: a SHARED chunk that has recorded
-- sources is served only when at least one live source document belongs to a
-- course at a school the reader is enrolled at. The school comes from the
-- source document itself (documents.offering_id → course_offerings →
-- courses.school_id), so no backfill, no chunk-id change and no re-index.
--
-- The source-document checks live in SECURITY DEFINER helpers (code review
-- of #980). Under db_user_scope=enforce the RPC runs as the student, and
-- `documents_select_own` hides a classmate's documents, so a join on
-- `documents` inside the RPC sees only the reader's own and would drop every
-- classmate's shared chunk. That already broke #758's live-source clause in
-- enforce mode; it moves into a helper here too. The helpers follow
-- 20261108092633's convention: schema app_auth (not served by PostgREST, so
-- a student cannot call them directly), `SET search_path = ''`, EXECUTE for
-- authenticated + service_role only.
--
-- Unchanged:
--   * the reader's OWN rows (uploader, or a recorded contributor) are always
--     theirs, whatever the school;
--   * a row with NO recorded source (catalog text, a fixture) is unaffected,
--     exactly as #758 left it. Catalog rows are public course-catalog data;
--   * #758's rule that a sourced chunk needs at least one live source;
--   * a NULL reader still gets shared rows only, and now, for a sourced
--     shared row, nothing: with no reader there is no school to match, so
--     it fails closed. Both request-path callers (tutor turns, quiz
--     grounding) pass the reader.
--
-- Same name, argument names and types as 20261106055333, so CREATE OR
-- REPLACE keeps one function (no live overload) and its grants.

-- #758: a chunk with recorded sources is served only while at least one of
-- them is a live document. A chunk with no recorded source passes.
CREATE OR REPLACE FUNCTION app_auth.chunk_has_live_source(p_chunk_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT NOT EXISTS (
               SELECT 1 FROM public.course_chunk_sources s WHERE s.chunk_id = p_chunk_id
           )
        OR EXISTS (
               SELECT 1
                 FROM public.course_chunk_sources s
                 JOIN public.documents d ON d.id = s.doc_id
                WHERE s.chunk_id = p_chunk_id
                  AND d.deleted_at IS NULL
           )
$$;

-- P4-02: a chunk with recorded sources is served to `p_reader` only when one
-- of its live source documents is at a school the reader is enrolled at.
-- IS NOT DISTINCT FROM, not IN: courses.school_id is nullable, and IN would
-- drop a NULL-school class's own shared pool instead of matching it to
-- itself. A chunk with no recorded source passes.
CREATE OR REPLACE FUNCTION app_auth.chunk_in_reader_school(p_chunk_id text, p_reader text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT NOT EXISTS (
               SELECT 1 FROM public.course_chunk_sources s WHERE s.chunk_id = p_chunk_id
           )
        OR EXISTS (
               SELECT 1
                 FROM public.course_chunk_sources s
                 JOIN public.documents d        ON d.id  = s.doc_id
                 JOIN public.course_offerings o ON o.id  = d.offering_id
                 JOIN public.courses co         ON co.id = o.course_id
                WHERE s.chunk_id = p_chunk_id
                  AND d.deleted_at IS NULL
                  AND EXISTS (
                        SELECT 1
                          FROM public.enrollments e
                          JOIN public.course_offerings ro ON ro.id  = e.offering_id
                          JOIN public.courses rc          ON rc.id = ro.course_id
                         -- Under a user token the JWT names the reader, so a
                         -- caller cannot widen this by passing someone else.
                         WHERE e.user_id = COALESCE(app_auth.uid(), p_reader)
                           AND rc.school_id IS NOT DISTINCT FROM co.school_id
                      )
           )
$$;

REVOKE ALL ON FUNCTION app_auth.chunk_has_live_source(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_auth.chunk_in_reader_school(text, text) FROM PUBLIC;

DO $$
DECLARE
    r TEXT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION app_auth.chunk_has_live_source(text) FROM anon;
        REVOKE ALL ON FUNCTION app_auth.chunk_in_reader_school(text, text) FROM anon;
    END IF;
    FOREACH r IN ARRAY ARRAY['authenticated', 'service_role'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION app_auth.chunk_has_live_source(text) TO %I', r);
            EXECUTE format('GRANT EXECUTE ON FUNCTION app_auth.chunk_in_reader_school(text, text) TO %I', r);
        END IF;
    END LOOP;
END $$;

CREATE OR REPLACE FUNCTION match_course_chunks(
    query_embedding  VECTOR(768),
    match_count      INTEGER DEFAULT 5,
    filter_course_id TEXT DEFAULT NULL,
    filter_user_id   TEXT DEFAULT NULL
)
RETURNS TABLE (
    id         TEXT,
    course_id  TEXT,
    chunk_text TEXT,
    category   TEXT,
    similarity FLOAT
)
LANGUAGE sql STABLE
AS $$
    SELECT
        c.id,
        c.course_id,
        c.chunk_text,
        c.category,
        1 - (c.embedding <=> query_embedding) AS similarity
    FROM course_chunks c
    WHERE c.embedding IS NOT NULL
      AND (filter_course_id IS NULL OR c.course_id = filter_course_id)
      AND (
        -- The reader's own rows: always theirs.
        (
          filter_user_id IS NOT NULL
          AND (
            c.uploader_id = filter_user_id
            OR EXISTS (
              SELECT 1 FROM course_chunk_contributors k
               WHERE k.chunk_id = c.id AND k.user_id = filter_user_id
            )
          )
        )
        -- Someone else's shared row: only inside the reader's school.
        OR (
          c.visibility = 'shared'
          AND app_auth.chunk_in_reader_school(c.id, filter_user_id)
        )
      )
      AND app_auth.chunk_has_live_source(c.id)
    ORDER BY c.embedding <=> query_embedding
    LIMIT match_count;
$$;
