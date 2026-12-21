-- match_course_chunks returns each row's provenance (Trov #172, #174, #175).
--
-- The owner's rule (2026-12): only material the course itself produced
-- (slides, handouts, readings, syllabus, past exams, instructor notes) may be
-- shared with the class or write answer keys that count toward mastery. A
-- student's own notes, recaps, AI summaries and graded work still ground that
-- student's own tutor, labelled as theirs, but a question built from them is
-- practice only.
--
-- The RPC returned `id, course_id, chunk_text, category, similarity` and
-- nothing else, so no reader could tell a classmate's shared slide from the
-- reader's own private notes. It now also returns, per row:
--
--   visibility           the row's `course_chunks.visibility`;
--   is_own               the reader uploaded it or is a recorded contributor
--                        (the same test as the access rule's own-rows branch);
--   is_course_material   some LIVE source document of the row is course
--                        material under the rule the share decision uses:
--                        made in the app (`documents.source = 'app'`, from
--                        20261212223706_mcp_connect.sql: a document the MCP
--                        connector wrote is never course material),
--                        `shareability = 'course_material'`, its stored
--                        confidence at or above the share floor
--                        (`services/chunk_visibility.py::MIN_SHARE_CONFIDENCE`,
--                        0.6, pinned to this file by
--                        tests/test_match_course_chunks_provenance.py) and no
--                        stored share-screen reason. A missing confidence is
--                        an unknown answer and counts as no;
--   source_shareability  the label `services/grounding` turns into a source
--                        kind: 'course_material' when is_course_material,
--                        else 'completed_work' when any live source is, else
--                        'personal_notes' when it has any live source at all,
--                        else NULL (catalog text and unsourced rows).
--
-- Sources are the #758 ledger (`course_chunk_sources`) plus the row's own
-- `doc_id` (its last writer, the only attribution of a row written before the
-- ledger), the same pair `chunk_visibility.withdraw_document_chunks` reads.
--
-- Nothing about WHICH rows come back changes: the WHERE clause, the reader
-- resolution (`app_auth.effective_reader`, `app_auth.is_token_session()`),
-- SECURITY DEFINER, the school scope, the live-source check and the order are
-- 20261203211919's, word for word. The new columns name nothing a reader
-- could not already be served: the reader's own ownership, a visibility, and
-- a document label with no document id.
--
-- A RETURNS TABLE change is not something CREATE OR REPLACE can do, so the
-- function is dropped and created again in this one transaction. That clears
-- its grants and its function-level settings; both are restored below: the
-- grants as 20261108094130 and 20261203211919 left them (authenticated and
-- service_role, never anon or PUBLIC), and the settings block of
-- 20261203211919 / 20261203101453 section 3 repeated verbatim (search_path
-- with pgvector's schema, hnsw.ef_search, hnsw.iterative_scan), which
-- tests/integration/test_rls_lockdown_db.py and
-- tests/integration/test_permission_narrowings_db.py pin.
--
-- Deploy order: safe both ways. The backend reads the new keys with .get()
-- and treats a missing `is_course_material` as "not course material", so the
-- previous schema with the new code only makes quiz and guide answers
-- practice until this file runs; the previous code ignores the new columns.
--
-- Rollback (by hand, only with the previous release's code):
--   re-run section 2 of 20261203211919_schema_hardening_permission_narrowings.sql
--   after `DROP FUNCTION public.match_course_chunks(vector, integer, text, text);`
--   and re-grant EXECUTE to authenticated.

SET LOCAL lock_timeout = '5s';

DROP FUNCTION IF EXISTS public.match_course_chunks(vector, integer, text, text);

-- No SET clause in the CREATE, for 20261203211919's reason: the body is
-- checked under the function's own SET clauses at create time and needs
-- pgvector's `<=>`, which a hosted project may hold outside `public`. The path
-- is pinned by the statement straight after, inside this transaction.
CREATE FUNCTION public.match_course_chunks(
    query_embedding  VECTOR(768),
    match_count      INTEGER DEFAULT 5,
    filter_course_id TEXT DEFAULT NULL,
    filter_user_id   TEXT DEFAULT NULL
)
RETURNS TABLE (
    id                  TEXT,
    course_id           TEXT,
    chunk_text          TEXT,
    category            TEXT,
    similarity          FLOAT,
    visibility          TEXT,
    is_own              BOOLEAN,
    is_course_material  BOOLEAN,
    source_shareability TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
    WITH reader AS MATERIALIZED (
        SELECT app_auth.effective_reader(filter_user_id) AS id,
               app_auth.is_token_session()               AS by_token
    ),
    nearest AS MATERIALIZED (
        SELECT
            c.id,
            c.course_id,
            c.chunk_text,
            c.category,
            c.visibility,
            c.uploader_id,
            c.doc_id,
            c.embedding <=> query_embedding AS distance
        FROM public.course_chunks c
        WHERE c.embedding IS NOT NULL
          AND (filter_course_id IS NULL OR c.course_id = filter_course_id)
          -- A token the backend did not mint names no reader: nothing. (The
          -- service role may ask with no reader, for shared rows only.)
          AND (SELECT NOT r.by_token OR r.id IS NOT NULL FROM reader r)
          AND (
            -- The reader's own rows: always theirs.
            (
              (SELECT r.id FROM reader r) IS NOT NULL
              AND (
                c.uploader_id = (SELECT r.id FROM reader r)
                OR EXISTS (
                  SELECT 1 FROM public.course_chunk_contributors k
                   WHERE k.chunk_id = c.id AND k.user_id = (SELECT r.id FROM reader r)
                )
              )
            )
            -- Someone else's shared row: only inside the reader's school.
            OR (
              c.visibility = 'shared'
              AND app_auth.chunk_in_reader_school(c.id, (SELECT r.id FROM reader r))
            )
          )
          AND app_auth.chunk_has_live_source(c.id)
        ORDER BY c.embedding <=> query_embedding
        LIMIT match_count
    )
    SELECT
        n.id,
        n.course_id,
        n.chunk_text,
        n.category,
        1 - n.distance AS similarity,
        n.visibility,
        coalesce(
            (SELECT r.id FROM reader r) IS NOT NULL
            AND (
              n.uploader_id = (SELECT r.id FROM reader r)
              OR EXISTS (
                SELECT 1 FROM public.course_chunk_contributors k
                 WHERE k.chunk_id = n.id AND k.user_id = (SELECT r.id FROM reader r)
              )
            ),
            false
        ) AS is_own,
        coalesce(p.course_material, false) AS is_course_material,
        CASE
            WHEN p.course_material THEN 'course_material'
            WHEN p.completed_work  THEN 'completed_work'
            WHEN p.sourced         THEN 'personal_notes'
        END AS source_shareability
    FROM nearest n
    LEFT JOIN LATERAL (
        SELECT
            bool_or(
                d.source = 'app'
                AND d.shareability = 'course_material'
                AND d.shareability_confidence >= 0.6
                AND coalesce(btrim(d.share_block_reason), '') = ''
            ) AS course_material,
            bool_or(d.shareability = 'completed_work') AS completed_work,
            count(*) > 0 AS sourced
          FROM public.documents d
         WHERE d.deleted_at IS NULL
           AND d.id IN (
               SELECT s.doc_id FROM public.course_chunk_sources s WHERE s.chunk_id = n.id
               UNION
               SELECT n.doc_id WHERE n.doc_id IS NOT NULL
           )
    ) p ON true
    ORDER BY n.distance + 0, n.id;
$$;

-- A SECURITY DEFINER function always has a pinned path: this one first,
-- unconditionally, so every way through the block below ends with one.
ALTER FUNCTION public.match_course_chunks(vector, integer, text, text) SET search_path = public, pg_temp;

-- The function settings of 20261203211919 (and 20261203101453 section 3),
-- repeated because DROP + CREATE cleared them: the search_path with
-- pgvector's schema on it, hnsw.ef_search, and hnsw.iterative_scan where the
-- installed pgvector has it. tests/integration/test_rls_lockdown_db.py pins
-- all three.
DO $$
DECLARE
    f          regprocedure;
    v_schema   text;
    v_raw      text;
    v_version  int[];
    v_path     text := 'public, pg_temp';
BEGIN
    SELECT n.nspname, e.extversion
      INTO v_schema, v_raw
      FROM pg_extension e
      JOIN pg_namespace n ON n.oid = e.extnamespace
     WHERE e.extname = 'vector';
    IF v_schema IS NULL THEN
        RAISE NOTICE 'pgvector is not installed: match_course_chunks keeps search_path = public, pg_temp and no hnsw settings';
        RETURN;
    END IF;
    IF v_schema <> 'public' THEN
        v_path := format('public, %I, pg_temp', v_schema);
    END IF;
    BEGIN
        v_version := string_to_array(substring(v_raw FROM '^[0-9]+(?:\.[0-9]+)*'), '.')::int[];
    EXCEPTION WHEN OTHERS THEN
        v_version := NULL;
    END;
    v_version := (coalesce(v_version, ARRAY[0]) || ARRAY[0, 0, 0])[1:3];

    FOR f IN
        SELECT p.oid::regprocedure
          FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname = 'match_course_chunks'
    LOOP
        EXECUTE format('ALTER FUNCTION %s SET search_path = %s', f, v_path);

        BEGIN
            IF v_version < ARRAY[0, 5, 0] THEN
                RAISE NOTICE 'pgvector % has no HNSW index: hnsw settings on match_course_chunks skipped', v_raw;
            ELSE
                -- Load pgvector's library into this session, so hnsw.* are
                -- known settings rather than unverifiable placeholders.
                EXECUTE format('SELECT %L::%I.vector', '[1]', v_schema);
                EXECUTE format('ALTER FUNCTION %s SET hnsw.ef_search = %L', f, '100');
                IF v_version >= ARRAY[0, 8, 0] THEN
                    EXECUTE format('ALTER FUNCTION %s SET hnsw.iterative_scan = %L', f, 'relaxed_order');
                ELSE
                    RAISE NOTICE 'pgvector % is older than 0.8.0: hnsw.iterative_scan not set on match_course_chunks (ef_search only).', v_raw;
                END IF;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            -- A tuning setting must not hold back the grants below.
            RAISE WARNING 'could not store the hnsw settings on match_course_chunks (%): retrieval keeps the default scan', SQLERRM;
        END;
    END LOOP;
END $$;

-- The grants DROP cleared: EXECUTE for the backend's two roles, never for
-- anon or PUBLIC (the default privileges of 20261108092633 already leave a
-- new public function to service_role only; this says so outright).
REVOKE ALL ON FUNCTION public.match_course_chunks(vector, integer, text, text) FROM PUBLIC;
DO $$
DECLARE
    r text;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION public.match_course_chunks(vector, integer, text, text) FROM anon;
    END IF;
    FOREACH r IN ARRAY ARRAY['authenticated', 'service_role'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format(
                'GRANT EXECUTE ON FUNCTION public.match_course_chunks(vector, integer, text, text) TO %I', r);
        END IF;
    END LOOP;
END $$;
