-- ── chunk_term_affinity: which term a retrieved chunk came from ────────────
--
-- `course_chunks.course_id` holds the bare course CODE ("CS101"), so a
-- class's shared RAG pool spans every term the course has run. A student in
-- this term's offering is served last year's uploads at the same rank as
-- their own classmates': an old syllabus, an old exam date, a topic the
-- course no longer covers.
--
-- This does not hide anything. `match_course_chunks` decides what a reader
-- may be served, and it is unchanged (20261203060408 is still its latest
-- definition). This function only answers, for chunk ids the caller already
-- holds from that RPC, how each one relates to the reader's own term, so
-- `services/rag_service.py` can put the reader's term first and let other
-- terms fill what is left (flag `rag_term_preference`, default off).
--
-- affinity, one row per id asked:
--   0  same term, not term-bound, or nothing to say. Any of: the chunk has
--      no live source document (catalog text, a fixture); the reader
--      uploaded or contributed to it; one of its live sources is in the
--      reader's term; the reader has no enrollment in a course with that
--      code, so there is no term to compare with; or the function will not
--      say anything about it at all (the list under "Why in `public`").
--   1  no live source is in the reader's term and at least one is EARLIER.
--   2  every live source is in a LATER term.
-- The reader's term is the highest terms.sort_key among their enrollments in
-- a course whose course_code is the chunk's code. A soft-deleted source
-- document does not count, as in #758.
--
-- Why SECURITY DEFINER: under db_user_scope=enforce the call runs as the
-- student, and `documents_select_own` hides classmates' documents, so an
-- INVOKER join on `documents` would see only the reader's own sources and
-- call every classmate's chunk "not term-bound". Same reason as the app_auth
-- helpers in 20261203060408.
--
-- Why in `public`: the backend calls it through PostgREST, which serves
-- `public` only (app_auth is deliberately not exposed). So a signed-in
-- student can call it directly, and it is written for that:
--   * the reader is COALESCE(app_auth.uid(), p_reader), and for a caller in
--     the `authenticated` (or `anon`) role it is app_auth.uid() alone. Under
--     a user token the JWT names the reader and p_reader is ignored, so
--     nobody learns about another student's enrollments; a token the backend
--     did not mint (app_auth.uid() is NULL) is no reader at all and gets 0
--     for everything. Only service_role is answered for the p_reader it
--     passes. `current_setting('role')` is the role PostgREST switched to;
--     SECURITY DEFINER changes current_user, not that setting;
--   * it returns one small integer per chunk id the caller passed, never
--     text, a document id or a user id;
--   * the answer does not depend on whether a chunk exists or is readable.
--     Chunk ids are content hashes, so a row that came back only for a real,
--     shared chunk would confirm a guessed text. EVERY id asked gets exactly
--     one row, and it is non-zero only for a chunk `match_course_chunks`
--     could have served this reader as a classmate's: shared, not the
--     reader's own, and inside the reader's school
--     (app_auth.chunk_in_reader_school, the #980 helper, given the same
--     reader). An id that names no chunk, a classmate's PRIVATE chunk,
--     another school's chunk and a call with no reader all answer 0, the
--     same 0 a same-term chunk gets;
--   * only the first 200 ids are read (retrieval asks for at most 30), so it
--     cannot be used to probe in bulk.
-- `SET search_path = ''` with every relation schema-qualified, EXECUTE for
-- authenticated + service_role only (20261108092633's convention).
--
-- Additive and re-runnable: CREATE OR REPLACE, no table or data change.

CREATE OR REPLACE FUNCTION public.chunk_term_affinity(p_chunk_ids text[], p_reader text)
RETURNS TABLE (chunk_id text, affinity smallint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    WITH who AS (
        -- Under a user token the JWT names the reader, so a caller cannot
        -- ask about someone else by passing their id; p_reader is read only
        -- for a caller that is not a user-token role (service_role).
        SELECT CASE
                   WHEN COALESCE(current_setting('role', true), '') IN ('authenticated', 'anon')
                       THEN app_auth.uid()
                   ELSE COALESCE(app_auth.uid(), p_reader)
               END AS reader
    ),
    asked AS (
        SELECT DISTINCT a.id
          FROM unnest(p_chunk_ids[1:200]) AS a(id)
         WHERE a.id IS NOT NULL
    ),
    -- The only chunks that can be demoted: a classmate's shared chunk the
    -- reader could have been served. Everything else keeps the default 0.
    eligible AS (
        SELECT c.id,
               c.course_id AS code,
               w.reader
          FROM asked a
          JOIN public.course_chunks c ON c.id = a.id
         CROSS JOIN who w
         WHERE w.reader IS NOT NULL
           AND c.visibility = 'shared'
           AND c.uploader_id IS DISTINCT FROM w.reader
           AND NOT EXISTS (
                   SELECT 1
                     FROM public.course_chunk_contributors k
                    WHERE k.chunk_id = c.id
                      AND k.user_id = w.reader
               )
           AND app_auth.chunk_in_reader_school(c.id, w.reader)
    ),
    scored AS (
        SELECT e.id,
               CASE
                   WHEN rt.term IS NULL THEN 0
                   WHEN COALESCE(st.n, 0) = 0 THEN 0
                   WHEN st.same_term THEN 0
                   WHEN st.earlier THEN 1
                   ELSE 2
               END AS affinity
          FROM eligible e
          LEFT JOIN LATERAL (
                SELECT max(rterm.sort_key) AS term
                  FROM public.enrollments en
                  JOIN public.course_offerings ro ON ro.id = en.offering_id
                  JOIN public.courses rc          ON rc.id = ro.course_id
                  JOIN public.terms rterm         ON rterm.id = ro.term_id
                 WHERE en.user_id = e.reader
                   AND rc.course_code = e.code
               ) rt ON true
          LEFT JOIN LATERAL (
                SELECT count(*)                            AS n,
                       bool_or(sterm.sort_key = rt.term)   AS same_term,
                       bool_or(sterm.sort_key < rt.term)   AS earlier
                  FROM public.course_chunk_sources s
                  JOIN public.documents d         ON d.id = s.doc_id
                  JOIN public.course_offerings so ON so.id = d.offering_id
                  JOIN public.terms sterm         ON sterm.id = so.term_id
                 WHERE s.chunk_id = e.id
                   AND d.deleted_at IS NULL
               ) st ON true
    )
    SELECT a.id AS chunk_id,
           COALESCE(sc.affinity, 0)::smallint AS affinity
      FROM asked a
      LEFT JOIN scored sc ON sc.id = a.id
$$;

REVOKE ALL ON FUNCTION public.chunk_term_affinity(text[], text) FROM PUBLIC;

DO $$
DECLARE
    r TEXT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION public.chunk_term_affinity(text[], text) FROM anon;
    END IF;
    FOREACH r IN ARRAY ARRAY['authenticated', 'service_role'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format(
                'GRANT EXECUTE ON FUNCTION public.chunk_term_affinity(text[], text) TO %I', r);
        END IF;
    END LOOP;
END $$;
