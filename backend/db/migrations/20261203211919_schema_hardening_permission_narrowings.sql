-- Schema hardening, follow-up: the permission narrowings 20261203101453 left
-- for later (schema audit 2026-12, security findings L2, L5, L6 and the
-- residuals of M4 and M5).
--
-- Each of these needed a code path moved first, because the path ran under
-- the student's database token (`db_user_scope` = enforce) and the narrowing
-- would have refused it. The release that carries this file moves them:
--
--   services/quiz/grounding.py          the coverage count runs as service
--   services/gradescope/credentials.py  every credentials read/write as service
--   services/graph_service.py           the mastery move, its journal row and a
--                                       starting mastery as service; a new
--                                       concept is created with no mastery value
--   services/quiz/attempts.py           the discard and the abandon sweep as
--   services/quiz/submission.py         service; the submit claim, score and
--                                       mastery snapshot as service
--
-- DEPLOY ORDER. `db_user_scope` is off by default and no migration seeds it,
-- but an admin can set it per user, per role, by rollout or as the default
-- (staging's default is `shadow` today), so this file assumes any mode.
--
--   Sections 1-4 are safe in both orders, in every mode:
--     * new code before this file: it only stops using things the token may
--       still do;
--     * this file before new code: every statement the PREVIOUS release makes
--       still succeeds, with one deliberate exception that degrades instead
--       of failing (section 1, the quiz coverage count; see there).
--
--   Section 5 is NOT safe before the new code when a request can run under
--   `enforce`: the previous release reads Gradescope credentials, moves
--   mastery, journals it and scores a quiz under the student's token, and
--   every one of those would be refused (Gradescope connect/sync/status,
--   quiz submit and discard answer 404; the mastery journal loses rows).
--   So section 5 is behind the guard `v_enforce_configured`: it reads the
--   stored configuration of the `db_user_scope` flag and applies the revokes
--   only where nothing stored can resolve to `enforce` (`off` and `shadow`
--   run every request as the service role, so the previous release is not
--   affected there). Where `enforce` is configured it raises a WARNING and
--   changes nothing; sections 1-4 still apply.
--
--   What the operator does, and when:
--     1. Environment NOT on `enforce` (the guard applied section 5): nothing
--        extra. Do not move the flag to `enforce`, and do not set
--        SAPLING_FLAG_DB_USER_SCOPE=enforce (the guard cannot see an
--        environment variable), until this release's backend AND worker are
--        the only versions running. A rollback to the previous release is
--        safe only with the flag back at `off` or `shadow`.
--     2. Environment on `enforce` (WARNING "section 5 skipped"): deploy this
--        release first. Once it is the only version running, apply section 5
--        with a NEW migration that repeats the block between the
--        "BEGIN section 5 body" and "END section 5 body" markers without the
--        guard. Every statement in it is idempotent, so the same new
--        migration is a no-op where section 5 already applied.
--     Under `shadow` with the previous release still running, the sampled
--     user-token re-run of a credentials read is refused and shows up as a
--     `db.rls_shadow_divergence` "error" row until the new code is live.
--     That is the comparison working; no request is affected.
--
-- 1. course_chunks: what a student's token may read (L2).
--    Every signed-in user could read `uploader_id`, `doc_id` and `embedding`
--    of every shared chunk, and all of `course_chunk_sources`: who uploaded
--    what, which document a chunk came from, and the raw vectors. SELECT for
--    `authenticated` is now the five columns the student-scoped readers use
--    (the tutor's and the topic checklist's catalog read): id, course_id,
--    chunk_text, category, created_at. `course_chunk_sources` is closed to
--    `authenticated` outright; its only readers are SECURITY DEFINER helpers
--    and service-role code.
--      * The table's SELECT policy still names uploader_id and visibility. A
--        policy's own column references are not checked against the caller's
--        column privileges (verified on Postgres 15), only the tables its
--        subqueries read, and those are unchanged.
--      * `match_course_chunks` reads `embedding` and `uploader_id`, so as a
--        SECURITY INVOKER function it would now fail for a student's token.
--        It becomes SECURITY DEFINER. Its WHERE clause already was the
--        table's policy plus the live-source rule, with the reader resolved
--        by app_auth.effective_reader (the token's own user under a token,
--        the argument only for the service role), so the token still decides
--        whose rows come back. One clause is added for what the policy used
--        to supply: a token session with no backend-minted user (the
--        browser-held Realtime token, an anon key) gets no row at all.
--        Name, arguments, result columns and grants are unchanged, and the
--        function settings 20261203101453 stored are restated (CREATE OR
--        REPLACE clears them).
--      * The previous release counts a course's chunks for the quiz with a
--        filter on `uploader_id`. Under `enforce` that read is now refused;
--        the caller already treats a failed count as "coverage unknown"
--        (a diagnostic field of the quiz.rag_uncovered event), so no request
--        fails. The new code counts as the service role.
--
-- 2. Friend requests: a status only moves the way consent allows (M4).
--    20261203101453 made a friendship need an accepted request. Two ways
--    around that were left:
--      (i)  an accepted request outlived an unfriend, so either party's
--           token could write the friendship back with no new consent;
--      (ii) the recipient of a DECLINED request could set it to accepted.
--    Now:
--      * A fourth status, 'unfriended'. When a friendship row is deleted the
--        accepted request between the two becomes 'unfriended' in the same
--        transaction (AFTER DELETE trigger, every role), so an accepted
--        request exists only while the friendship does.
--      * A trigger on status changes, for EVERY role:
--            pending    -> accepted | declined   (a token: the recipient)
--            declined   -> pending               (a token: the sender; re-send)
--            unfriended -> pending               (a token: the sender; re-send)
--            accepted   -> pending               (never by a token: an accept
--                                                 taken back when the
--                                                 friendship write failed)
--            accepted   -> unfriended            (never by a token: the
--                                                 trigger above)
--        Anything else is refused, in particular declined -> accepted and
--        unfriended -> accepted: 42501 under a student's token (what its
--        UPDATE policy answers), 23514 for every other role.
--      * Existing accepted requests with no friendship in either direction
--        are relabelled 'unfriended' (counted in a NOTICE). Rows answered in
--        the last five minutes are left alone: an accept whose friendship
--        rows are about to be written looks the same.
--    /api/social runs as the service role in every mode, and the service
--    makes exactly the transitions above (services/social/friends.py), in
--    this release and the previous one; `send_friend_request` re-sends over
--    any non-pending row by its status as read, so an 'unfriended' row needs
--    no new code. After an unfriend or a decline a new request still works:
--    the sender's re-send returns the row to 'pending' (after the decline
--    cooldown, which is the service's rule), and the other party's request
--    is a row of its own.
--
-- 3. A revoked role or removed cosmetic stops being displayed (M5).
--    trg_user_settings_display_held checks the featured role and equipped
--    cosmetics when a student's token WRITES them. Nothing cleared them when
--    the role was revoked afterwards, so a former moderator kept the badge.
--    AFTER DELETE triggers on user_roles and user_cosmetics now clear the
--    matching user_settings pointer in the same transaction, for every role
--    (an admin's revoke is a service-role delete). Rows that already point
--    at something not held are cleared once here (counted in a NOTICE); this
--    only sets a display pointer to NULL. `user_settings.updated_at` moves
--    with it (its own trigger), which is the settings ETag's change key.
--
-- 4. Mastery on graph_nodes is server-decided (L6), safe in both orders.
--    mastery_score, mastery_tier, times_studied and last_studied_at feed the
--    class aggregates classmates read, and the owner's token could set them
--    to anything.
--      * A trigger refuses (42501) a write made as `authenticated` that
--        inserts a node with anything but the column defaults in those four,
--        or changes any of them on update. The service role, the migration
--        role and SECURITY DEFINER functions are not affected.
--      * `apply_mastery_delta` becomes SECURITY DEFINER so the previous
--        release, which calls it under the student's token, passes that
--        trigger. It resolves whose node it may touch through
--        app_auth.effective_reader, so a token can only ever move its own.
--        (Section 5 then takes the function away from the token altogether.)
--      The previous release creates a node with mastery_score 0.0 and tier
--      'unexplored', the defaults, so its create passes.
--
-- 5. Service-only writes (L5, L6), behind `v_enforce_configured` (see DEPLOY
--    ORDER). For `authenticated`:
--      * gradescope_credentials: every privilege revoked, its four policies
--        dropped. The table holds the student's sealed Gradescope session;
--        the data inventory already called it service-only.
--      * apply_mastery_delta: EXECUTE revoked. With section 4 no path is
--        left for a student's token to write a mastery value.
--      * node_mastery_events: INSERT revoked, its insert policy dropped.
--      * quiz_attempts: UPDATE revoked, its update policy dropped; INSERT
--        only on the columns generation writes (id, user_id,
--        concept_node_id, difficulty, questions_json, exam_days_away,
--        created_at). A token can no longer write a score, a completion or
--        abandon stamp, the graded answers or the mastery snapshot, nor
--        insert an attempt that already carries them. SELECT and DELETE are
--        unchanged.
--    Still the student's own input, by design: which answers they give
--    (quiz_responses), and the attempt's questions at INSERT. A token that
--    planted its own plaintext questions is closed by
--    ENCRYPTION_LEGACY_READS=refuse (services/encryption.py), not here.
--
-- Column lists are built from information_schema, so a column a later (or
-- concurrent) migration drops does not fail a GRANT here.
--
-- Idempotent: CREATE OR REPLACE, DROP ... IF EXISTS + CREATE, REVOKE/GRANT,
-- guarded UPDATEs that find nothing the second time. Role and table guards
-- keep it appliable on a bare Postgres.
--
-- Reverse (by hand, as the migration role):
--   -- 1: re-run match_course_chunks and its settings block from
--   --    20261203101453, then
--   GRANT SELECT ON public.course_chunks, public.course_chunk_sources TO authenticated;
--   --    and the course_chunk_sources_select_readable policy from 20261108094129.
--   DROP FUNCTION IF EXISTS app_auth.is_token_session();
--   -- 2:
--   DROP TRIGGER IF EXISTS trg_friend_requests_status ON public.friend_requests;
--   DROP TRIGGER IF EXISTS trg_friendships_retire_request ON public.friendships;
--   DROP FUNCTION IF EXISTS app_auth.check_friend_request_status();
--   DROP FUNCTION IF EXISTS app_auth.retire_friend_request();
--   UPDATE public.friend_requests SET status = 'accepted' WHERE status = 'unfriended';
--   --    then the three-value friend_requests_status_check.
--   -- 3:
--   DROP TRIGGER IF EXISTS trg_user_roles_clear_display ON public.user_roles;
--   DROP TRIGGER IF EXISTS trg_user_cosmetics_clear_display ON public.user_cosmetics;
--   DROP FUNCTION IF EXISTS app_auth.clear_revoked_role_display();
--   DROP FUNCTION IF EXISTS app_auth.clear_removed_cosmetic_display();
--   -- 4: re-run apply_mastery_delta from 20261106055333, then
--   ALTER FUNCTION public.apply_mastery_delta(text, text, double precision, double precision, double precision, double precision) SET search_path = public, pg_temp;
--   DROP TRIGGER IF EXISTS trg_graph_nodes_server_columns ON public.graph_nodes;
--   DROP FUNCTION IF EXISTS app_auth.guard_graph_node_server_columns();
--   -- 5:
--   GRANT SELECT, INSERT, UPDATE, DELETE ON public.gradescope_credentials TO authenticated;
--   GRANT EXECUTE ON FUNCTION public.apply_mastery_delta(text, text, double precision, double precision, double precision, double precision) TO authenticated;
--   GRANT INSERT ON public.node_mastery_events TO authenticated;
--   GRANT INSERT, UPDATE ON public.quiz_attempts TO authenticated;
--   --    and the dropped policies from 20261108094129 / 20261203101852.

SET LOCAL lock_timeout = '5s';

-- ── 1. course_chunks ────────────────────────────────────────────────────────

-- Whether the session is a PostgREST / Realtime token session (the request's
-- role, or the token's role claim: the same two signals
-- app_auth.effective_reader reads, and both stay visible inside a SECURITY
-- DEFINER function). False for the service role, the migration role and
-- direct SQL.
CREATE OR REPLACE FUNCTION app_auth.is_token_session() RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT coalesce(current_setting('role', true), '') IN ('authenticated', 'anon')
        OR coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
           IN ('authenticated', 'anon')
$$;

REVOKE ALL ON FUNCTION app_auth.is_token_session() FROM PUBLIC;

-- Same name, argument names and types, and result columns as 20261203101453,
-- so CREATE OR REPLACE keeps one function and its grants. Against that body:
-- SECURITY DEFINER (see the header), and the `by_token` clause. The WHERE
-- clause is otherwise the same, and it is the whole access rule now: there
-- is no row-level policy behind a SECURITY DEFINER read.
--
-- No SET clause in the CREATE, on purpose. Postgres checks a LANGUAGE sql
-- body when the function is created, under the function's own SET clauses,
-- and the body needs pgvector's `<=>`. With `SET search_path = public,
-- pg_temp` here, a database that holds pgvector outside `public` (a hosted
-- project's `extensions` schema) fails the CREATE with "operator does not
-- exist", and this file rolls back. Without one, the body is checked under
-- the migration session's path, which is also what resolves VECTOR(768) in
-- the signature (as in 0039 and 20261203101453). The path is pinned by the
-- statement straight after the CREATE, inside this file's transaction, so no
-- other session ever sees the function without one.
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
        1 - n.distance AS similarity
    FROM nearest n
    ORDER BY n.distance + 0, n.id;
$$;

-- A SECURITY DEFINER function always has a pinned path: this one first,
-- unconditionally (ALTER does not re-check the body), so every way through
-- the block below ends with one, its early exit included.
ALTER FUNCTION public.match_course_chunks(vector, integer, text, text) SET search_path = public, pg_temp;

-- The function settings of 20261203101453 section 3, for match_course_chunks
-- only (CREATE OR REPLACE cleared them): the search_path with pgvector's
-- schema on it (where that is not `public`, the body cannot run without it),
-- hnsw.ef_search, and hnsw.iterative_scan where the installed pgvector has
-- it. The path ALTER is outside the inner exception block: if it fails, the
-- file fails. tests/integration/test_rls_lockdown_db.py pins all three.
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
            -- A tuning setting must not hold back the access rules below.
            RAISE WARNING 'could not store the hnsw settings on match_course_chunks (%): retrieval keeps the default scan', SQLERRM;
        END;
    END LOOP;
END $$;

DO $$
DECLARE
    v_cols text;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION app_auth.is_token_session() FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION app_auth.is_token_session() TO service_role;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        RAISE NOTICE 'no authenticated role: course_chunks grants skipped';
        RETURN;
    END IF;
    -- Called inside match_course_chunks (as its owner) only; the grant keeps
    -- it usable from a policy later without another migration.
    GRANT EXECUTE ON FUNCTION app_auth.is_token_session() TO authenticated;

    -- The columns a student-scoped read may name. REVOKE at table level also
    -- removes every column-level SELECT, so this is the whole list.
    SELECT string_agg(quote_ident(c.column_name), ', ' ORDER BY c.ordinal_position)
      INTO v_cols
      FROM information_schema.columns c
     WHERE c.table_schema = 'public' AND c.table_name = 'course_chunks'
       AND c.column_name IN ('id', 'course_id', 'chunk_text', 'category', 'created_at');
    REVOKE SELECT ON public.course_chunks FROM authenticated;
    IF v_cols IS NOT NULL THEN
        EXECUTE format('GRANT SELECT (%s) ON public.course_chunks TO authenticated', v_cols);
    END IF;

    -- The source ledger: SECURITY DEFINER helpers and service-role code only.
    REVOKE ALL ON public.course_chunk_sources FROM authenticated;
    DROP POLICY IF EXISTS course_chunk_sources_select_readable ON public.course_chunk_sources;
END $$;

-- ── 2. Friend requests ──────────────────────────────────────────────────────

-- The fourth status. The old CHECK allowed a subset of the new one, so every
-- existing row passes; validated in its own block anyway, and if a row does
-- not pass (an environment that had lost the old CHECK), the constraint is
-- dropped again with a WARNING rather than left NOT VALID: a row that breaks
-- a NOT VALID CHECK cannot be updated at all.
DO $$
DECLARE
    v_bad bigint;
BEGIN
    ALTER TABLE public.friend_requests DROP CONSTRAINT IF EXISTS friend_requests_status_check;
    ALTER TABLE public.friend_requests
        ADD CONSTRAINT friend_requests_status_check
        CHECK (status IN ('pending', 'accepted', 'declined', 'unfriended')) NOT VALID;
    SELECT count(*) INTO v_bad
      FROM public.friend_requests
     WHERE status NOT IN ('pending', 'accepted', 'declined', 'unfriended');
    IF v_bad > 0 THEN
        ALTER TABLE public.friend_requests DROP CONSTRAINT friend_requests_status_check;
        RAISE WARNING 'friend_requests: % row(s) hold a status outside pending/accepted/declined/unfriended; friend_requests_status_check not added', v_bad;
    ELSE
        ALTER TABLE public.friend_requests VALIDATE CONSTRAINT friend_requests_status_check;
    END IF;
END $$;

-- Which status changes are legal, and (under a student's token) whose they
-- are to make. SECURITY INVOKER on purpose: current_user is who is writing.
-- `authenticated` is a token; the service role, the migration role and the
-- SECURITY DEFINER trigger below are not.
CREATE OR REPLACE FUNCTION app_auth.check_friend_request_status() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    v_uid text;
BEGIN
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
        RETURN NEW;
    END IF;

    IF current_user IN ('authenticated', 'anon') THEN
        -- A student's token: the recipient answers a pending request, the
        -- sender re-sends one that was declined or retired. Nothing else.
        v_uid := app_auth.uid();
        IF OLD.status = 'pending' AND NEW.status IN ('accepted', 'declined')
           AND v_uid IS NOT DISTINCT FROM OLD.to_user_id THEN
            RETURN NEW;
        END IF;
        IF NEW.status = 'pending' AND OLD.status IN ('declined', 'unfriended')
           AND v_uid IS NOT DISTINCT FROM OLD.from_user_id THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'this friend request cannot go from % to % here', OLD.status, NEW.status
            USING ERRCODE = '42501';
    END IF;

    IF (OLD.status = 'pending' AND NEW.status IN ('accepted', 'declined'))
       OR (NEW.status = 'pending' AND OLD.status IN ('declined', 'unfriended', 'accepted'))
       OR (OLD.status = 'accepted' AND NEW.status = 'unfriended') THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'friend request status cannot go from % to %', OLD.status, NEW.status
        USING ERRCODE = '23514';
END $$;

REVOKE ALL ON FUNCTION app_auth.check_friend_request_status() FROM PUBLIC;

-- Unfriending retires the consent: the accepted request between the two
-- (either direction, both if they had requested each other) stops being
-- 'accepted' in the same transaction as the friendship row's delete.
-- SECURITY DEFINER: it must write the request whoever deleted the friendship,
-- and it runs the status trigger above as its owner, not as a token.
CREATE OR REPLACE FUNCTION app_auth.retire_friend_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    UPDATE public.friend_requests r
       SET status = 'unfriended'
     WHERE r.status = 'accepted'
       AND ((r.from_user_id = OLD.user_id   AND r.to_user_id = OLD.friend_id)
         OR (r.from_user_id = OLD.friend_id AND r.to_user_id = OLD.user_id));
    RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION app_auth.retire_friend_request() FROM PUBLIC;

-- Requests left 'accepted' by an unfriend before this file. Relabelled before
-- the triggers exist; a re-run finds none.
DO $$
DECLARE
    v_stale bigint := 0;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint
                WHERE conrelid = 'public.friend_requests'::regclass
                  AND conname = 'friend_requests_status_check') THEN
        UPDATE public.friend_requests r
           SET status = 'unfriended'
         WHERE r.status = 'accepted'
           AND (r.responded_at IS NULL OR r.responded_at < now() - interval '5 minutes')
           AND NOT EXISTS (
                 SELECT 1 FROM public.friendships f
                  WHERE (f.user_id = r.from_user_id AND f.friend_id = r.to_user_id)
                     OR (f.user_id = r.to_user_id   AND f.friend_id = r.from_user_id));
        GET DIAGNOSTICS v_stale = ROW_COUNT;
    END IF;
    RAISE NOTICE 'friend_requests: % accepted request(s) with no friendship relabelled unfriended', v_stale;
END $$;

DROP TRIGGER IF EXISTS trg_friend_requests_status ON public.friend_requests;
CREATE TRIGGER trg_friend_requests_status
    BEFORE UPDATE OF status ON public.friend_requests
    FOR EACH ROW EXECUTE FUNCTION app_auth.check_friend_request_status();

DROP TRIGGER IF EXISTS trg_friendships_retire_request ON public.friendships;
CREATE TRIGGER trg_friendships_retire_request
    AFTER DELETE ON public.friendships
    FOR EACH ROW EXECUTE FUNCTION app_auth.retire_friend_request();

-- ── 3. A revoked role or removed cosmetic stops being displayed ─────────────

CREATE OR REPLACE FUNCTION app_auth.clear_revoked_role_display() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    UPDATE public.user_settings s
       SET featured_role_id = NULL
     WHERE s.user_id = OLD.user_id
       AND s.featured_role_id = OLD.role_id;
    RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION app_auth.clear_removed_cosmetic_display() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    UPDATE public.user_settings s
       SET equipped_avatar_frame_id = nullif(s.equipped_avatar_frame_id, OLD.cosmetic_id),
           equipped_banner_id       = nullif(s.equipped_banner_id, OLD.cosmetic_id),
           equipped_name_color_id   = nullif(s.equipped_name_color_id, OLD.cosmetic_id),
           equipped_title_id        = nullif(s.equipped_title_id, OLD.cosmetic_id)
     WHERE s.user_id = OLD.user_id
       AND OLD.cosmetic_id IN (s.equipped_avatar_frame_id, s.equipped_banner_id,
                               s.equipped_name_color_id, s.equipped_title_id);
    RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION app_auth.clear_revoked_role_display() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_auth.clear_removed_cosmetic_display() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_user_roles_clear_display ON public.user_roles;
CREATE TRIGGER trg_user_roles_clear_display
    AFTER DELETE ON public.user_roles
    FOR EACH ROW EXECUTE FUNCTION app_auth.clear_revoked_role_display();

DROP TRIGGER IF EXISTS trg_user_cosmetics_clear_display ON public.user_cosmetics;
CREATE TRIGGER trg_user_cosmetics_clear_display
    AFTER DELETE ON public.user_cosmetics
    FOR EACH ROW EXECUTE FUNCTION app_auth.clear_removed_cosmetic_display();

-- Rows that already display something not held. Only display pointers are
-- set to NULL; nothing else on the row changes (updated_at moves, by its own
-- trigger). A re-run finds none.
DO $$
DECLARE
    v_roles     bigint;
    v_cosmetics bigint;
BEGIN
    UPDATE public.user_settings s
       SET featured_role_id = NULL
     WHERE s.featured_role_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.user_roles ur
                        WHERE ur.user_id = s.user_id AND ur.role_id = s.featured_role_id);
    GET DIAGNOSTICS v_roles = ROW_COUNT;

    UPDATE public.user_settings s
       SET equipped_avatar_frame_id = h.frame,
           equipped_banner_id       = h.banner,
           equipped_name_color_id   = h.name_color,
           equipped_title_id        = h.title
      FROM (
            SELECT x.user_id,
                   (SELECT uc.cosmetic_id FROM public.user_cosmetics uc
                     WHERE uc.user_id = x.user_id AND uc.cosmetic_id = x.equipped_avatar_frame_id) AS frame,
                   (SELECT uc.cosmetic_id FROM public.user_cosmetics uc
                     WHERE uc.user_id = x.user_id AND uc.cosmetic_id = x.equipped_banner_id)       AS banner,
                   (SELECT uc.cosmetic_id FROM public.user_cosmetics uc
                     WHERE uc.user_id = x.user_id AND uc.cosmetic_id = x.equipped_name_color_id)   AS name_color,
                   (SELECT uc.cosmetic_id FROM public.user_cosmetics uc
                     WHERE uc.user_id = x.user_id AND uc.cosmetic_id = x.equipped_title_id)        AS title
              FROM public.user_settings x
           ) h
     WHERE h.user_id = s.user_id
       AND (s.equipped_avatar_frame_id IS DISTINCT FROM h.frame
         OR s.equipped_banner_id       IS DISTINCT FROM h.banner
         OR s.equipped_name_color_id   IS DISTINCT FROM h.name_color
         OR s.equipped_title_id        IS DISTINCT FROM h.title);
    GET DIAGNOSTICS v_cosmetics = ROW_COUNT;

    RAISE NOTICE 'user_settings: featured role cleared on % row(s), an equipped cosmetic on % row(s) (not held by the user)', v_roles, v_cosmetics;
END $$;

-- ── 4. graph_nodes: mastery is server-decided ───────────────────────────────

-- 20261106055333's body with three changes: SECURITY DEFINER, the tables
-- schema-qualified under an empty search_path, and the owner resolved through
-- app_auth.effective_reader (a token's own user, whatever p_user_id says; the
-- argument for the service role). Same name, arguments and result columns,
-- so the grants carry over.
CREATE OR REPLACE FUNCTION public.apply_mastery_delta(
    p_node_id        TEXT,
    p_user_id        TEXT,
    p_delta          DOUBLE PRECISION,
    p_mastered_min   DOUBLE PRECISION,
    p_learning_min   DOUBLE PRECISION,
    p_struggling_min DOUBLE PRECISION
)
RETURNS TABLE (before_score DOUBLE PRECISION, after_score DOUBLE PRECISION, new_tier TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_owner  TEXT := app_auth.effective_reader(p_user_id);
    v_before DOUBLE PRECISION;
    v_after  DOUBLE PRECISION;
    v_tier   TEXT;
BEGIN
    IF v_owner IS NULL THEN
        RETURN;  -- a token the backend did not mint: nobody's node
    END IF;

    -- FOR UPDATE: a concurrent writer waits here and then reads the score the
    -- first one committed, instead of the stale one it would have read.
    SELECT g.mastery_score INTO v_before
      FROM public.graph_nodes g
     WHERE g.id = p_node_id AND g.user_id = v_owner
       FOR UPDATE;
    IF NOT FOUND THEN
        RETURN;  -- deleted (or not this user's): no row, the caller skips it
    END IF;

    v_after := GREATEST(0.0, LEAST(1.0, v_before + COALESCE(p_delta, 0.0)));
    v_tier := CASE
        WHEN v_after >= p_mastered_min   THEN 'mastered'
        WHEN v_after >= p_learning_min   THEN 'learning'
        WHEN v_after >= p_struggling_min THEN 'struggling'
        ELSE 'unexplored'
    END;

    UPDATE public.graph_nodes g
       SET mastery_score   = v_after,
           mastery_tier    = v_tier,
           times_studied   = g.times_studied + 1,
           last_studied_at = now()
     WHERE g.id = p_node_id;

    before_score := v_before;
    after_score  := v_after;
    new_tier     := v_tier;
    RETURN NEXT;
END;
$$;

-- SECURITY INVOKER on purpose: current_user is who is writing. A write made
-- as `authenticated` may not set the four server-decided columns; the service
-- role, the migration role and apply_mastery_delta (which runs as its owner)
-- pass. The INSERT branch compares with the column defaults of 0001/0023: a
-- change to those defaults must change this function too.
CREATE OR REPLACE FUNCTION app_auth.guard_graph_node_server_columns() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF current_user NOT IN ('authenticated', 'anon') THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.mastery_score IS DISTINCT FROM 0.0
           OR NEW.mastery_tier IS DISTINCT FROM 'unexplored'
           OR NEW.times_studied IS DISTINCT FROM 0
           OR NEW.last_studied_at IS NOT NULL THEN
            RAISE EXCEPTION 'mastery is set by the server, not by the node''s owner'
                USING ERRCODE = '42501';
        END IF;
    ELSIF NEW.mastery_score IS DISTINCT FROM OLD.mastery_score
       OR NEW.mastery_tier IS DISTINCT FROM OLD.mastery_tier
       OR NEW.times_studied IS DISTINCT FROM OLD.times_studied
       OR NEW.last_studied_at IS DISTINCT FROM OLD.last_studied_at THEN
        RAISE EXCEPTION 'mastery is set by the server, not by the node''s owner'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION app_auth.guard_graph_node_server_columns() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_graph_nodes_server_columns ON public.graph_nodes;
CREATE TRIGGER trg_graph_nodes_server_columns
    BEFORE INSERT OR UPDATE ON public.graph_nodes
    FOR EACH ROW EXECUTE FUNCTION app_auth.guard_graph_node_server_columns();

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION app_auth.check_friend_request_status() FROM anon;
        REVOKE ALL ON FUNCTION app_auth.retire_friend_request() FROM anon;
        REVOKE ALL ON FUNCTION app_auth.clear_revoked_role_display() FROM anon;
        REVOKE ALL ON FUNCTION app_auth.clear_removed_cosmetic_display() FROM anon;
        REVOKE ALL ON FUNCTION app_auth.guard_graph_node_server_columns() FROM anon;
    END IF;
END $$;

-- ── 5. Service-only writes, behind the `db_user_scope` guard ────────────────

DO $$
DECLARE
    -- THE GUARD. True when the stored configuration of the `db_user_scope`
    -- flag can resolve to `enforce` for anyone: as the default, through a
    -- rollout, or through a user/role rule. See DEPLOY ORDER in the header.
    v_enforce_configured boolean := false;
    v_cols               text;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        RAISE NOTICE 'no authenticated role: section 5 skipped';
        RETURN;
    END IF;

    IF to_regclass('public.feature_flags') IS NOT NULL
       AND to_regclass('public.feature_flag_targets') IS NOT NULL THEN
        EXECUTE $q$
            SELECT EXISTS (SELECT 1 FROM public.feature_flags f
                            WHERE f.key = 'db_user_scope'
                              AND (f.default_variant = 'enforce'
                                   OR (f.rollout_percent > 0 AND f.rollout_variant = 'enforce')))
                OR EXISTS (SELECT 1 FROM public.feature_flag_targets t
                            WHERE t.flag_key = 'db_user_scope' AND t.variant = 'enforce')
        $q$ INTO v_enforce_configured;
    END IF;

    IF v_enforce_configured THEN
        RAISE WARNING 'section 5 skipped: db_user_scope can resolve to enforce here, and the previous release would be refused under a student''s token. gradescope_credentials, apply_mastery_delta, node_mastery_events INSERT and quiz_attempts INSERT/UPDATE keep their grants for authenticated. Deploy this release, then apply section 5 with a new migration (see DEPLOY ORDER in 20261203211919).';
        RETURN;
    END IF;

    -- ── BEGIN section 5 body ────────────────────────────────────────────────
    -- L5: the stored Gradescope session is service-only.
    REVOKE ALL ON public.gradescope_credentials FROM authenticated;
    DROP POLICY IF EXISTS gradescope_credentials_select_own ON public.gradescope_credentials;
    DROP POLICY IF EXISTS gradescope_credentials_insert_own ON public.gradescope_credentials;
    DROP POLICY IF EXISTS gradescope_credentials_update_own ON public.gradescope_credentials;
    DROP POLICY IF EXISTS gradescope_credentials_delete_own ON public.gradescope_credentials;

    -- L6: no mastery write is left to a student's token.
    REVOKE ALL ON FUNCTION public.apply_mastery_delta(text, text, double precision, double precision, double precision, double precision) FROM authenticated;
    REVOKE INSERT ON public.node_mastery_events FROM authenticated;
    DROP POLICY IF EXISTS node_mastery_events_insert_own ON public.node_mastery_events;

    -- L6: a quiz attempt's state and score. REVOKE at table level also removes
    -- every column-level grant of that privilege, so the list below is whole.
    REVOKE UPDATE ON public.quiz_attempts FROM authenticated;
    DROP POLICY IF EXISTS quiz_attempts_update_own ON public.quiz_attempts;
    SELECT string_agg(quote_ident(c.column_name), ', ' ORDER BY c.ordinal_position)
      INTO v_cols
      FROM information_schema.columns c
     WHERE c.table_schema = 'public' AND c.table_name = 'quiz_attempts'
       AND c.column_name IN ('id', 'user_id', 'concept_node_id', 'difficulty',
                             'questions_json', 'exam_days_away', 'created_at');
    REVOKE INSERT ON public.quiz_attempts FROM authenticated;
    IF v_cols IS NOT NULL THEN
        EXECUTE format('GRANT INSERT (%s) ON public.quiz_attempts TO authenticated', v_cols);
    END IF;
    -- ── END section 5 body ──────────────────────────────────────────────────
END $$;

-- Preflight (read-only; run on staging and production before the deploy).
-- Each query is one line, so it can be pasted as is.
--
--   -- Would section 5 be skipped here? `t` = yes: `enforce` is configured, see DEPLOY ORDER.
--   SELECT (EXISTS (SELECT 1 FROM public.feature_flags f WHERE f.key = 'db_user_scope' AND (f.default_variant = 'enforce' OR (f.rollout_percent > 0 AND f.rollout_variant = 'enforce'))) OR EXISTS (SELECT 1 FROM public.feature_flag_targets t WHERE t.flag_key = 'db_user_scope' AND t.variant = 'enforce')) AS section_5_skipped;
--
--   -- Section 2: accepted requests with no friendship (relabelled 'unfriended';
--   -- the migration leaves any answered in its last five minutes, so its
--   -- NOTICE can be lower than this count).
--   SELECT count(*) FROM public.friend_requests r WHERE r.status = 'accepted' AND NOT EXISTS (SELECT 1 FROM public.friendships f WHERE (f.user_id = r.from_user_id AND f.friend_id = r.to_user_id) OR (f.user_id = r.to_user_id AND f.friend_id = r.from_user_id));
--
--   -- Section 2: statuses the new CHECK would refuse (expected 0; otherwise the
--   -- CHECK is not added and a WARNING gives the count).
--   SELECT count(*) FROM public.friend_requests WHERE status NOT IN ('pending', 'accepted', 'declined', 'unfriended');
--
--   -- Section 3: a featured role the user does not hold (cleared).
--   SELECT count(*) FROM public.user_settings s WHERE s.featured_role_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = s.user_id AND ur.role_id = s.featured_role_id);
--
--   -- Section 3: rows with an equipped cosmetic the user does not hold (cleared).
--   SELECT count(*) FROM public.user_settings s WHERE EXISTS (SELECT 1 FROM unnest(ARRAY[s.equipped_avatar_frame_id, s.equipped_banner_id, s.equipped_name_color_id, s.equipped_title_id]) AS e(id) WHERE e.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.user_cosmetics uc WHERE uc.user_id = s.user_id AND uc.cosmetic_id = e.id));
