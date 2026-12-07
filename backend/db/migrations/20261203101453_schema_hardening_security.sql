-- Schema hardening, security: what the database itself refuses when a request
-- runs as the student (schema audit 2026-12, security findings M1, M2, M4, M5,
-- L1, L4, L7, L8, the documents.folder_id grant, and performance finding H2).
--
-- Background. Behind the `db_user_scope` flag a request reaches PostgREST with
-- a backend-minted token (iss 'sapling-api', role `authenticated`), so the RLS
-- policies and grants are the second line of defence behind the route checks.
-- The audit replayed every migration and asked, table by table, what that
-- second line would let through if a route let it through. This file closes
-- the gaps that can be closed without a code change. Everything here is
-- either invisible to the service role (BYPASSRLS; policies and grants never
-- apply to it) or a rule the deployed code already follows, so it is safe in
-- all three flag modes (`off`, `shadow`, `enforce`).
--
-- 1. Who the reader is (M1, L1).
--    `match_course_chunks(…, filter_user_id)` and
--    `app_auth.chunk_in_reader_school(chunk, p_reader)` both take the reader
--    as an argument. The RPC believed it outright in its "own rows" branch,
--    so a student's token naming a student at another school got that
--    school's shared chunks, which is what P4-02 closed for the honest call.
--    The helper believed it whenever the token was not a 'sapling-api' one,
--    which includes the browser-held Realtime token.
--    New: `app_auth.effective_reader(p_reader)`. Under an `authenticated` or
--    `anon` session it answers the token's own user (app_auth.uid(), NULL for
--    a token the backend did not mint) and ignores the argument. Anywhere else
--    (the service role, the migration role, direct SQL) it answers the
--    argument, as before. "Under an authenticated session" is read from the
--    session's role (what PostgREST and Realtime SET for the request, still
--    visible inside a SECURITY DEFINER function) and from the token's role
--    claim; either one is enough. Both functions resolve the reader through
--    it. The RPC keeps its name, arguments and result columns.
--
-- 2. match_course_chunks fills its page (performance H2).
--    Every filter in the RPC runs AFTER the HNSW scan, and that scan returns
--    at most hnsw.ef_search (40) candidates from the WHOLE table. A search
--    scoped to one course kept only the candidates that happened to be that
--    course's and readable, so it under-filled; with several courses in one
--    index it could come back empty. The function now runs with
--    hnsw.iterative_scan = relaxed_order (the scan keeps going until the
--    LIMIT is met) and hnsw.ef_search = 100. relaxed_order can hand rows back
--    slightly out of distance order, so the body sorts the page it found.
--    hnsw.iterative_scan exists from pgvector 0.8.0; on an older version this
--    file sets ef_search only and says so in a NOTICE. The hnsw.* settings
--    are only known to a session once pgvector's library is loaded in it, so
--    the block loads it before ALTER FUNCTION (without that, a non-superuser
--    gets "permission denied to set parameter"). If the settings still cannot
--    be stored, a WARNING says so and the rest of the file applies.
--    A function with SET clauses is not inlined into its caller; the body is
--    planned on its own, which is what makes the settings take effect.
--
-- 3. search_path pinned on the five functions that had none (L4):
--    apply_mastery_delta, match_course_chunks, canopy_active_users,
--    claim_documents_for_indexing, set_updated_at. All SECURITY INVOKER,
--    unchanged. `public, pg_temp`, plus the schema pgvector is installed in
--    for match_course_chunks (its body needs the `<=>` operator; the schema
--    is looked up, because a hosted project may hold the extension in
--    `extensions` rather than `public`).
--
-- 4. course_chunks SELECT policy gets the school scope (M2).
--    20261203060408 put "a shared chunk stays inside its own school" into the
--    RPC and left the table's own policy at "every shared row", so a direct
--    read under a student's token still returned every school's shared pool.
--    The policy's shared branch now asks the same helper the RPC asks. Own
--    rows (uploader or contributor) and rows with no recorded source (catalog
--    text) are unchanged. course_chunk_sources reads through this policy.
--    The user-scoped direct readers are the three catalog reads (unsourced
--    rows, so unchanged) and quiz grounding's coverage count, which now
--    counts what this student can actually retrieve.
--
-- 5. Friend requests and friendships: consent (M4).
--      * friend_requests INSERT: the sender, and only as 'pending'.
--      * friend_requests UPDATE: status / responded_at / created_at only (a
--        column grant, so neither party can re-point a request), and the new
--        row must be the recipient's, or the sender's with status 'pending'
--        (re-sending). A sender can no longer accept their own request.
--      * friendships INSERT: a party to the row, AND an accepted request
--        between the two exists. A friendship can no longer be written
--        without one.
--    /api/social runs as the service role in every flag mode (main.py), so no
--    deployed path is bound by these. They match what services/social/friends
--    does anyway: a request is inserted 'pending', the recipient claims
--    'accepted', then the two friendship rows are written.
--    Not closed: an old accepted request outlives an unfriend (the service
--    keeps the row on purpose), so it would still admit a re-insert.
--
-- 6. user_settings: a featured role or equipped cosmetic must be one the
--    student holds (M5). The foreign keys only say the role or cosmetic
--    exists. A BEFORE trigger now refuses (42501) a student-token write that
--    CHANGES featured_role_id to a role with no user_roles row, or an
--    equipped_*_id to a cosmetic with no user_cosmetics row: the same two
--    lookups routes/profile.py makes before it writes. It acts only when
--    app_auth.uid() is set, so the service role, the seeders, the account
--    bundle import and an admin's writes are untouched, and only on a
--    changed value, so a row that already features something no longer held
--    can still save its other settings.
--
-- 7. room_members: a banned user cannot be inserted (L7).
--    A kick records a room_bans row and both join paths read it before they
--    insert, which leaves a window between the read and the insert. A BEFORE
--    INSERT trigger closes it for every role, the service role included
--    (which is the point: the join paths run as service). No deployed path
--    inserts a member who is banned: both joins refuse first, and a new
--    room's first member is its creator. There is no unban flow. Existing
--    rows are not looked at.
--
-- 8. documents: UPDATE (folder_id) for `authenticated`.
--    The Library files a document with PATCH /api/documents/doc/{id}, which
--    runs as the student; folder_id arrived (20261125062932) after the column
--    grants, so that write was refused (42501) under enforce. page_count is
--    written at insert only and stays out.
--
-- 9. Storage: the two private buckets exist, and are private (L8).
--    `issues-media-files` (issue-report screenshots) and `application_resumes`
--    were only ever created by hand; 0029 could only UPDATE them. They are
--    written with the service key and stored as paths, never served by a
--    public URL. Created here when missing, with the size and type limits the
--    upload routes enforce; when present only `public` is forced to false, so
--    a limit tuned in the dashboard is kept. Skipped (NOTICE) where there is
--    no storage schema; a WARNING, and nothing else lost, if the write fails.
--
-- Idempotent: CREATE OR REPLACE, DROP ... IF EXISTS + CREATE, REVOKE/GRANT,
-- INSERT ... ON CONFLICT. Role, extension and schema guards keep it appliable
-- on a bare Postgres. No row of application data is read or changed.
--
-- Reverse (by hand, as the migration role):
--   -- 1/2/3: re-run the function bodies from 20261203060408 (that also clears
--   --        the SET clauses), then
--   DROP FUNCTION IF EXISTS app_auth.effective_reader(text);
--   ALTER FUNCTION public.apply_mastery_delta(text, text, double precision, double precision, double precision, double precision) RESET ALL;
--   ALTER FUNCTION public.canopy_active_users() RESET ALL;
--   ALTER FUNCTION public.claim_documents_for_indexing(integer, integer, integer) RESET ALL;
--   ALTER FUNCTION public.set_updated_at() RESET ALL;
--   -- 4/5: re-run the course_chunks_select_readable, friend_requests_* and
--   --      friendships_insert_party statements from 20261108094129, then
--   GRANT UPDATE ON public.friend_requests TO authenticated;
--   -- 6/7:
--   DROP TRIGGER IF EXISTS trg_user_settings_display_held ON public.user_settings;
--   DROP TRIGGER IF EXISTS trg_room_members_not_banned ON public.room_members;
--   DROP FUNCTION IF EXISTS app_auth.check_user_settings_display_held();
--   DROP FUNCTION IF EXISTS app_auth.refuse_banned_room_member();
--   -- 8:
--   REVOKE UPDATE (folder_id) ON public.documents FROM authenticated;
--   -- 9: nothing to undo (the buckets were meant to be private).

SET LOCAL lock_timeout = '5s';

-- ── 1. The reader ───────────────────────────────────────────────────────────

-- Who a reader-taking function should treat as the reader. See the header.
CREATE OR REPLACE FUNCTION app_auth.effective_reader(p_reader text) RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT CASE
        WHEN coalesce(current_setting('role', true), '') IN ('authenticated', 'anon')
          OR coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
             IN ('authenticated', 'anon')
        THEN app_auth.uid()
        ELSE p_reader
    END
$$;

-- P4-02 (20261203060408), with the reader resolved by effective_reader: a
-- chunk with recorded sources is served only when one of its live source
-- documents is at a school the reader is enrolled at. A chunk with no
-- recorded source passes. Nothing else in the body changed.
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
                         -- A student's token names the reader; the argument
                         -- is believed only outside one (the service role).
                         WHERE e.user_id = app_auth.effective_reader(p_reader)
                           AND rc.school_id IS NOT DISTINCT FROM co.school_id
                      )
           )
$$;

REVOKE ALL ON FUNCTION app_auth.effective_reader(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_auth.chunk_in_reader_school(text, text) FROM PUBLIC;

DO $$
DECLARE
    r TEXT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION app_auth.effective_reader(text) FROM anon;
        REVOKE ALL ON FUNCTION app_auth.chunk_in_reader_school(text, text) FROM anon;
    END IF;
    FOREACH r IN ARRAY ARRAY['authenticated', 'service_role'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION app_auth.effective_reader(text) TO %I', r);
            EXECUTE format('GRANT EXECUTE ON FUNCTION app_auth.chunk_in_reader_school(text, text) TO %I', r);
        END IF;
    END LOOP;
END $$;

-- ── 2. match_course_chunks ──────────────────────────────────────────────────
--
-- Same name, argument names and types, and result columns as 20261203060408,
-- so CREATE OR REPLACE keeps one function (no live overload) and its grants.
-- Against that body: the reader is resolved once through effective_reader
-- (the `reader` CTE) instead of trusting filter_user_id; the two tables are
-- schema-qualified; and the page the scan found is sorted before it is
-- returned (`+ 0` keeps a planner that trusts the index order from dropping
-- the sort, and id breaks ties). The WHERE clause is otherwise the same.
CREATE OR REPLACE FUNCTION public.match_course_chunks(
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
    WITH reader AS MATERIALIZED (
        SELECT app_auth.effective_reader(filter_user_id) AS id
    ),
    nearest AS MATERIALIZED (
        SELECT
            c.id,
            c.course_id,
            c.chunk_text,
            c.category,
            c.embedding <=> query_embedding AS distance
        FROM public.course_chunks c
        WHERE c.embedding IS NOT NULL
          AND (filter_course_id IS NULL OR c.course_id = filter_course_id)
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
        1 - n.distance AS similarity
    FROM nearest n
    ORDER BY n.distance + 0, n.id;
$$;

-- ── 3. Function settings: search_path, and the HNSW scan ────────────────────
--
-- After the CREATE OR REPLACE above on purpose: replacing a function clears
-- its SET clauses, so a later migration that replaces match_course_chunks
-- must repeat this block (tests/integration/test_rls_lockdown_db.py pins the
-- settings).
DO $$
DECLARE
    f          regprocedure;
    v_schema   text;
    v_raw      text;
    v_version  int[];
    v_path     text := 'public, pg_temp';
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure
          FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname IN ('apply_mastery_delta', 'canopy_active_users',
                             'claim_documents_for_indexing', 'set_updated_at')
           AND NOT EXISTS (SELECT 1 FROM pg_depend d
                            WHERE d.classid = 'pg_proc'::regclass
                              AND d.objid = p.oid AND d.deptype = 'e')
    LOOP
        EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', f);
    END LOOP;

    SELECT n.nspname, e.extversion
      INTO v_schema, v_raw
      FROM pg_extension e
      JOIN pg_namespace n ON n.oid = e.extnamespace
     WHERE e.extname = 'vector';
    IF v_schema IS NULL THEN
        RAISE NOTICE 'pgvector is not installed: match_course_chunks settings skipped';
        RETURN;
    END IF;
    IF v_schema <> 'public' THEN
        v_path := format('public, %I, pg_temp', v_schema);
    END IF;
    -- '0.8.2' -> {0,8,2}; anything unparseable compares as older than 0.5.0.
    BEGIN
        v_version := string_to_array(substring(v_raw FROM '^[0-9]+(?:\.[0-9]+)*'), '.')::int[];
    EXCEPTION WHEN OTHERS THEN
        v_version := NULL;
    END;
    -- Padded to three parts so '0.8' compares as 0.8.0.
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
                    RAISE NOTICE 'pgvector % is older than 0.8.0: hnsw.iterative_scan not set on match_course_chunks (ef_search only). Upgrade the extension, then set it in a new migration.', v_raw;
                END IF;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            -- A tuning setting must not hold back the access rules below.
            RAISE WARNING 'could not store the hnsw settings on match_course_chunks (%): retrieval keeps the default scan', SQLERRM;
        END;
    END LOOP;
END $$;

-- ── 4, 5. Policies and the friend_requests column grant ─────────────────────

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        RAISE NOTICE 'no authenticated role: policies and grants skipped';
        RETURN;
    END IF;

    -- 4. course_chunks: own rows, or a shared row inside the reader's school.
    EXECUTE $q$DROP POLICY IF EXISTS course_chunks_select_readable ON public.course_chunks$q$;
    EXECUTE $q$CREATE POLICY course_chunks_select_readable ON public.course_chunks FOR SELECT TO authenticated
        USING ((SELECT app_auth.uid()) IS NOT NULL AND (
            uploader_id = (SELECT app_auth.uid())
            OR EXISTS (SELECT 1 FROM public.course_chunk_contributors k
                        WHERE k.chunk_id = course_chunks.id AND k.user_id = (SELECT app_auth.uid()))
            OR (visibility = 'shared'
                AND app_auth.chunk_in_reader_school(id, (SELECT app_auth.uid())))
        ))$q$;

    -- 5. friend_requests: sent as 'pending'; answered by the recipient.
    EXECUTE $q$DROP POLICY IF EXISTS friend_requests_insert_sender ON public.friend_requests$q$;
    EXECUTE $q$CREATE POLICY friend_requests_insert_sender ON public.friend_requests FOR INSERT TO authenticated
        WITH CHECK (from_user_id = (SELECT app_auth.uid()) AND status = 'pending')$q$;
    EXECUTE $q$DROP POLICY IF EXISTS friend_requests_update_party ON public.friend_requests$q$;
    EXECUTE $q$CREATE POLICY friend_requests_update_party ON public.friend_requests FOR UPDATE TO authenticated
        USING (from_user_id = (SELECT app_auth.uid()) OR to_user_id = (SELECT app_auth.uid()))
        WITH CHECK (to_user_id = (SELECT app_auth.uid())
                    OR (from_user_id = (SELECT app_auth.uid()) AND status = 'pending'))$q$;
    EXECUTE $q$REVOKE UPDATE ON public.friend_requests FROM authenticated$q$;
    EXECUTE $q$GRANT UPDATE (status, responded_at, created_at) ON public.friend_requests TO authenticated$q$;

    -- 5. friendships: only on the back of an accepted request between the two.
    EXECUTE $q$DROP POLICY IF EXISTS friendships_insert_party ON public.friendships$q$;
    EXECUTE $q$CREATE POLICY friendships_insert_party ON public.friendships FOR INSERT TO authenticated
        WITH CHECK ((user_id = (SELECT app_auth.uid()) OR friend_id = (SELECT app_auth.uid()))
            AND EXISTS (SELECT 1 FROM public.friend_requests r
                         WHERE r.status = 'accepted'
                           AND ((r.from_user_id = friendships.user_id AND r.to_user_id = friendships.friend_id)
                             OR (r.from_user_id = friendships.friend_id AND r.to_user_id = friendships.user_id))))$q$;

    -- 8. The Library files a document as the student.
    EXECUTE $q$GRANT UPDATE (folder_id) ON public.documents TO authenticated$q$;
END $$;

-- ── 6. user_settings: featured role and equipped cosmetics must be held ─────

CREATE OR REPLACE FUNCTION app_auth.check_user_settings_display_held() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_cosmetic uuid;
BEGIN
    -- Only a student's own token is held to this. The service role, the
    -- seeders and the account bundle import write what they are given.
    IF app_auth.uid() IS NULL THEN
        RETURN NEW;
    END IF;

    IF NEW.featured_role_id IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW.featured_role_id IS DISTINCT FROM OLD.featured_role_id)
       AND NOT EXISTS (SELECT 1 FROM public.user_roles ur
                        WHERE ur.user_id = NEW.user_id AND ur.role_id = NEW.featured_role_id) THEN
        RAISE EXCEPTION 'featured role is not held by this user' USING ERRCODE = '42501';
    END IF;

    FOREACH v_cosmetic IN ARRAY ARRAY[
        CASE WHEN TG_OP = 'INSERT' OR NEW.equipped_avatar_frame_id IS DISTINCT FROM OLD.equipped_avatar_frame_id
             THEN NEW.equipped_avatar_frame_id END,
        CASE WHEN TG_OP = 'INSERT' OR NEW.equipped_banner_id IS DISTINCT FROM OLD.equipped_banner_id
             THEN NEW.equipped_banner_id END,
        CASE WHEN TG_OP = 'INSERT' OR NEW.equipped_name_color_id IS DISTINCT FROM OLD.equipped_name_color_id
             THEN NEW.equipped_name_color_id END,
        CASE WHEN TG_OP = 'INSERT' OR NEW.equipped_title_id IS DISTINCT FROM OLD.equipped_title_id
             THEN NEW.equipped_title_id END
    ]::uuid[] LOOP
        IF v_cosmetic IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM public.user_cosmetics uc
                            WHERE uc.user_id = NEW.user_id AND uc.cosmetic_id = v_cosmetic) THEN
            RAISE EXCEPTION 'equipped cosmetic is not held by this user' USING ERRCODE = '42501';
        END IF;
    END LOOP;
    RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION app_auth.check_user_settings_display_held() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_user_settings_display_held ON public.user_settings;
CREATE TRIGGER trg_user_settings_display_held
    BEFORE INSERT OR UPDATE OF featured_role_id, equipped_avatar_frame_id, equipped_banner_id,
                               equipped_name_color_id, equipped_title_id
    ON public.user_settings
    FOR EACH ROW EXECUTE FUNCTION app_auth.check_user_settings_display_held();

-- ── 7. room_members: a banned user cannot be inserted ──────────────────────

CREATE OR REPLACE FUNCTION app_auth.refuse_banned_room_member() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.room_bans b
                WHERE b.room_id = NEW.room_id AND b.user_id = NEW.user_id) THEN
        RAISE EXCEPTION 'this user was removed from the room' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION app_auth.refuse_banned_room_member() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_room_members_not_banned ON public.room_members;
CREATE TRIGGER trg_room_members_not_banned
    BEFORE INSERT ON public.room_members
    FOR EACH ROW EXECUTE FUNCTION app_auth.refuse_banned_room_member();

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION app_auth.check_user_settings_display_held() FROM anon;
        REVOKE ALL ON FUNCTION app_auth.refuse_banned_room_member() FROM anon;
    END IF;
END $$;

-- ── 9. Storage: the two private buckets ─────────────────────────────────────

DO $$
BEGIN
    IF to_regclass('storage.buckets') IS NULL THEN
        RAISE NOTICE 'no storage.buckets table: private buckets skipped';
        RETURN;
    END IF;
    BEGIN
        -- Limits as the upload routes enforce them (routes/feedback.py,
        -- routes/careers.py): 5 MB; images for screenshots, PDF/DOC/DOCX for
        -- résumés. An existing bucket keeps its limits; only `public` is forced.
        EXECUTE $q$
            INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
            VALUES
                ('issues-media-files', 'issues-media-files', false, 5242880,
                 ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
                ('application_resumes', 'application_resumes', false, 5242880,
                 ARRAY['application/pdf', 'application/msword',
                       'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
            ON CONFLICT (id) DO UPDATE SET public = false
        $q$;
    EXCEPTION WHEN OTHERS THEN
        -- Storage belongs to the platform: its table, owner and triggers are
        -- not ours, and a bucket row must not hold back the access rules above.
        RAISE WARNING 'could not write storage.buckets as % (%): make issues-media-files and application_resumes private by hand', current_user, SQLERRM;
    END;
END $$;
