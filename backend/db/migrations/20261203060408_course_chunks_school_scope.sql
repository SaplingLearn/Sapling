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
          AND (
            NOT EXISTS (
              SELECT 1 FROM course_chunk_sources s WHERE s.chunk_id = c.id
            )
            OR EXISTS (
              SELECT 1
                FROM course_chunk_sources s
                JOIN documents d          ON d.id  = s.doc_id
                JOIN course_offerings o   ON o.id  = d.offering_id
                JOIN courses co           ON co.id = o.course_id
               WHERE s.chunk_id = c.id
                 AND d.deleted_at IS NULL
                 -- IS NOT DISTINCT FROM, not IN: courses.school_id is
                 -- nullable, and IN would drop a NULL-school class's own
                 -- shared pool instead of matching it to itself.
                 AND EXISTS (
                   SELECT 1
                     FROM enrollments e
                     JOIN course_offerings ro ON ro.id  = e.offering_id
                     JOIN courses rc          ON rc.id = ro.course_id
                    WHERE e.user_id = filter_user_id
                      AND rc.school_id IS NOT DISTINCT FROM co.school_id
                 )
            )
          )
        )
      )
      -- #758: a chunk with recorded sources is served only while at least one
      -- of them is a live document. A row with NO source (catalog text, a
      -- fixture) is unaffected.
      AND (
        NOT EXISTS (
          SELECT 1 FROM course_chunk_sources s WHERE s.chunk_id = c.id
        )
        OR EXISTS (
          SELECT 1
            FROM course_chunk_sources s
            JOIN documents d ON d.id = s.doc_id
           WHERE s.chunk_id = c.id
             AND d.deleted_at IS NULL
        )
      )
    ORDER BY c.embedding <=> query_embedding
    LIMIT match_count;
$$;
