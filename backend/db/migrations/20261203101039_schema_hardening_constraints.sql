-- Schema hardening, part 2 of 2: integrity constraints.
--
-- A schema audit found rules the backend relies on that only Python enforced.
-- Every request-path writer already obeys them; a seeder, an account copy, a
-- backfill script or a future SQL function did not have to. This file moves
-- those rules into the database. No application code changes with it.
--
-- What it adds
--
--  1. Range and enum CHECKs (section 1): flashcard ratings are 1..3; a quiz
--     score lies between 0 and its total; mastery and edge strength lie in
--     0..1; a graph edge does not join a node to itself; a tutor message's
--     role, a feedback row's type and rating, and a gradebook weight are in
--     the sets the API already accepts; counters are not negative; a term ends
--     after it starts.
--  2. user_profiles.username is stored in lowercase (section 2). The app has
--     lowercased on write since 20261115031302, and that migration lowercased
--     the stored handles, so the existing UNIQUE (username) already means "no
--     two handles differ only by case" as long as nothing stores a capital.
--     This CHECK is what makes that hold for every writer, and it needs no
--     second index. (A unique index on lower(username) would still let a
--     mixed-case handle be stored, and the account copy's case-sensitive `eq`
--     check for a taken handle would still not see it.)
--  3. assignments.enrollment_id is NOT NULL (section 3). A row without one
--     belongs to nobody: no read finds it and no account wipe reaches it.
--  4. Foreign keys (section 4):
--       - user_settings.equipped_*_id and featured_role_id become ON DELETE
--         SET NULL. They had no delete action, so an admin deleting a cosmetic
--         a student had equipped (or a role a student featured) failed.
--       - achievement_cosmetics.cosmetic_id gets the foreign key it never had
--         (ON DELETE CASCADE, like role_cosmetics). Links to a cosmetic that
--         no longer exists are deleted first: each one made the achievement
--         heal pass fail and log for every holder, forever.
--       - rooms.owner_id references users, as rooms.created_by always has.
--  5. The two CHECKs that were added NOT VALID and never validated are
--     validated (section 5): assignments.source and room_messages image size.
--  6. The second copy of the enrollments.curve_mode CHECK is dropped
--     (section 6). 0001 and 0021 each added the same rule.
--
-- How it stays safe on a database nobody has checked
--
-- Staging and production hold rows these rules were never applied to, and
-- their constraint names have drifted from a clean replay before
-- (20260828172725). So:
--
--  * Every CHECK and foreign key is added NOT VALID, only when no constraint
--    of that name is there, and then validated inside its own BEGIN/EXCEPTION
--    block (a subtransaction). If existing rows break the rule, that one
--    validation is rolled back, a WARNING names the constraint and how many
--    rows broke it, and the migration carries on. What is left behind depends
--    on the kind of constraint:
--
--      - A CHECK on a table whose rows are ever updated is DROPPED again.
--        A NOT VALID CHECK is not only checked on new rows: Postgres re-checks
--        every CHECK of a row on ANY update of it, even one that changes some
--        other column. Left in place, one old users row with a bad counter
--        would refuse that student's sign-in writes, and an old flashcard with
--        a bad rating could not have its text edited. So where old rows break
--        the rule, the table gets no rule yet: repair the rows, then add the
--        constraint in a later migration. That is every CHECK here but one.
--      - A CHECK on an insert-only table stays NOT VALID, so new rows are
--        checked and the old ones, which nothing rewrites, are left alone.
--        Only xp_events qualifies: it is an append-only ledger (inserts in
--        xp_service, the account copy and the seeders; no UPDATE in Python or
--        SQL, no encrypted column for a backfill to rewrite, and its only
--        foreign key cascades a DELETE). messages and feedback do NOT qualify:
--        the encryption backfills rewrite both, and deleting a tutor session
--        sets feedback.session_id to NULL, which is an update.
--      - A FOREIGN KEY stays NOT VALID. Unlike a CHECK it is re-checked only
--        when its own column changes, so a room whose owner is not a user can
--        still be renamed or touched, and an ownership transfer, which writes
--        a real member into owner_id, repairs it.
--      - The two CHECKs validated in section 5 were NOT VALID before this file
--        and are left exactly as they were if validation fails.
--
--    Run the queries at the bottom of this file BEFORE applying it; each
--    should return 0, and then every rule lands valid.
--  * Existing constraints are found by what they are (table, column,
--    referenced table, definition), never by an assumed name.
--  * SET NOT NULL runs only after its CHECK validated, so it cannot fail and
--    does not scan (Postgres uses the valid CHECK as proof).
--
-- Locks. One transaction (db/migrate.py), so every lock taken here is held
-- until the file commits: adding a constraint takes a brief exclusive lock on
-- its table and validation then scans it. The tables are small today, so this
-- is seconds. lock_timeout makes a busy table fail the file cleanly (nothing
-- applied, safe to re-run) instead of stalling requests behind it.
--
-- Idempotent: a second run finds every constraint present and valid and does
-- nothing.

SET LOCAL lock_timeout = '5s';

-- ── 1. Range and enum CHECKs ───────────────────────────────────────────────
--
-- One row per constraint: (table, constraint name, expression, insert-only).
-- The loop adds it NOT VALID when the name is free, then validates it in its
-- own guarded block. If old rows break it, it is dropped again, unless the
-- table is insert-only (the last column; see the header), where it stays NOT
-- VALID. A NULL passes a CHECK, so nullable columns need no IS NULL arm; the
-- quiz score keeps one because its rule involves a second column.

DO $$
DECLARE
    c     record;
    added boolean;
    bad   bigint;
BEGIN
    FOR c IN
        SELECT * FROM (VALUES
            -- 1 = forgot, 2 = hard, 3 = easy (the review screen's three buttons).
            ('flashcards', 'flashcards_last_rating_check',
                'last_rating BETWEEN 1 AND 3', false),
            ('flashcards', 'flashcards_times_reviewed_check',
                'times_reviewed >= 0', false),

            -- score and total are written together at submit; an open or
            -- abandoned attempt has neither.
            ('quiz_attempts', 'quiz_attempts_score_check',
                'score IS NULL OR (total IS NOT NULL AND score >= 0 AND score <= total)', false),
            ('quiz_attempts', 'quiz_attempts_total_check',
                'total >= 0', false),
            ('quiz_attempts', 'quiz_attempts_mastery_range_check',
                'mastery_before BETWEEN 0 AND 1 AND mastery_after BETWEEN 0 AND 1', false),

            ('graph_nodes', 'graph_nodes_mastery_score_check',
                'mastery_score BETWEEN 0 AND 1', false),
            ('graph_nodes', 'graph_nodes_times_studied_check',
                'times_studied >= 0', false),
            ('graph_edges', 'graph_edges_strength_check',
                'strength BETWEEN 0 AND 1', false),
            ('graph_edges', 'graph_edges_no_self_loop',
                'source_node_id <> target_node_id', false),

            -- 'model' and 'system' are legacy values the history reader still
            -- handles; anything else is silently dropped from the tutor's context.
            ('messages', 'messages_role_check',
                $e$role IN ('user', 'assistant', 'model', 'system')$e$, false),

            ('feedback', 'feedback_type_check',
                $e$type IN ('global', 'session')$e$, false),
            ('feedback', 'feedback_rating_check',
                'rating BETWEEN 1 AND 5', false),

            -- The API takes 0..100 (percent); the account seed packs write a
            -- 0..1 fraction. Both fit.
            ('gradebook_categories', 'gradebook_categories_weight_check',
                'weight >= 0 AND weight <= 100', false),

            ('users', 'users_total_xp_check',       'total_xp >= 0', false),
            ('users', 'users_level_check',          'level >= 1', false),
            ('users', 'users_streak_count_check',   'streak_count >= 0', false),
            ('users', 'users_longest_streak_check', 'longest_streak >= 0', false),
            ('users', 'users_daily_goal_xp_check',  'daily_goal_xp > 0', false),

            -- award_xp never writes a non-positive award; a rule may be set to 0.
            -- xp_events is the one insert-only table here (true).
            ('xp_events', 'xp_events_amount_check', 'amount > 0', true),
            ('xp_rules',  'xp_rules_amount_check',  'amount >= 0', false),
            ('achievements', 'achievements_xp_reward_check',
                'xp_reward >= 0', false),
            ('achievement_triggers', 'achievement_triggers_trigger_threshold_check',
                'trigger_threshold >= 0', false),

            ('documents', 'documents_index_counters_check',
                'index_attempts >= 0 AND index_chunk_count >= 0 AND page_count >= 0', false),
            ('email_broadcasts', 'email_broadcasts_counts_check',
                'recipient_count >= 0 AND sent_count >= 0 AND skipped_count >= 0 AND failed_count >= 0', false),

            -- current_term() picks the term whose dates contain today, so an
            -- inverted term can never be current.
            ('terms', 'terms_dates_check', 'end_date > start_date', false)
        ) AS t(tbl, con, expr, insert_only)
    LOOP
        added := NOT EXISTS (
            SELECT 1 FROM pg_constraint
             WHERE conrelid = format('public.%I', c.tbl)::regclass
               AND conname = c.con
        );
        IF added THEN
            EXECUTE format(
                'ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (%s) NOT VALID',
                c.tbl, c.con, c.expr
            );
        END IF;

        BEGIN
            EXECUTE format('ALTER TABLE public.%I VALIDATE CONSTRAINT %I', c.tbl, c.con);
        EXCEPTION WHEN check_violation THEN
            -- NOT (expr) is false for the rows the CHECK rejects and NULL for
            -- the ones it lets through, so this counts exactly the violators.
            EXECUTE format('SELECT count(*) FROM public.%I WHERE NOT (%s)', c.tbl, c.expr)
               INTO bad;
            IF c.insert_only THEN
                RAISE WARNING 'schema hardening: %.% left NOT VALID: % existing row(s) violate it. The table is insert-only, so they are left alone and new rows are checked.',
                    c.tbl, c.con, bad;
            ELSIF added THEN
                EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', c.tbl, c.con);
                RAISE WARNING 'schema hardening: %.% NOT added: % existing row(s) violate it. Repair them, then add the constraint in a later migration.',
                    c.tbl, c.con, bad;
            ELSE
                -- A constraint of this name was here before this file ran; it
                -- is not this file's to remove.
                RAISE WARNING 'schema hardening: %.% was already present and NOT VALID, and % existing row(s) violate it. Left as found.',
                    c.tbl, c.con, bad;
            END IF;
        END;
    END LOOP;
END $$;

-- ── 2. Usernames are stored in lowercase ───────────────────────────────────
--
-- Added, validated, and taken straight back off if any stored handle has a
-- capital: a profile row is edited by its student all the time (the header's
-- rule for updated tables). Adding it first, under its lock, means no handle
-- can be written between the check and the decision.

DO $$
DECLARE
    mixed bigint;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.user_profiles'::regclass
           AND conname = 'user_profiles_username_lowercase'
    ) THEN
        ALTER TABLE public.user_profiles
            ADD CONSTRAINT user_profiles_username_lowercase
            CHECK (username = lower(username)) NOT VALID;
    END IF;

    BEGIN
        ALTER TABLE public.user_profiles
            VALIDATE CONSTRAINT user_profiles_username_lowercase;
    EXCEPTION WHEN check_violation THEN
        SELECT count(*) INTO mixed
          FROM public.user_profiles
         WHERE username <> lower(username);
        ALTER TABLE public.user_profiles
            DROP CONSTRAINT user_profiles_username_lowercase;
        RAISE WARNING 'schema hardening: user_profiles_username_lowercase NOT added: % stored username(s) contain a capital letter. Rename them, then add the constraint in a later migration.',
            mixed;
    END;
END $$;

-- ── 3. assignments.enrollment_id is NOT NULL ───────────────────────────────

DO $$
DECLARE
    bad bigint;
BEGIN
    IF (
        SELECT a.attnotnull FROM pg_attribute a
         WHERE a.attrelid = 'public.assignments'::regclass
           AND a.attname = 'enrollment_id'
    ) THEN
        -- Already NOT NULL (a re-run): only the helper CHECK could be left.
        ALTER TABLE public.assignments
            DROP CONSTRAINT IF EXISTS assignments_enrollment_id_not_null;
        RETURN;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.assignments'::regclass
           AND conname = 'assignments_enrollment_id_not_null'
    ) THEN
        ALTER TABLE public.assignments
            ADD CONSTRAINT assignments_enrollment_id_not_null
            CHECK (enrollment_id IS NOT NULL) NOT VALID;
    END IF;

    BEGIN
        ALTER TABLE public.assignments
            VALIDATE CONSTRAINT assignments_enrollment_id_not_null;
    EXCEPTION WHEN check_violation THEN
        -- Assignments are edited all the time, so the helper CHECK goes too
        -- (the header's rule for updated tables).
        SELECT count(*) INTO bad FROM public.assignments WHERE enrollment_id IS NULL;
        ALTER TABLE public.assignments DROP CONSTRAINT assignments_enrollment_id_not_null;
        RAISE WARNING 'schema hardening: assignments.enrollment_id stays nullable and assignments_enrollment_id_not_null was NOT added: % existing row(s) have no enrollment. Delete or re-home them, then set NOT NULL in a later migration.',
            bad;
        RETURN;
    END;

    -- The valid CHECK proves there is no NULL, so this does not scan.
    ALTER TABLE public.assignments ALTER COLUMN enrollment_id SET NOT NULL;
    ALTER TABLE public.assignments DROP CONSTRAINT assignments_enrollment_id_not_null;
END $$;

-- ── 4a. user_settings: equipped cosmetics and the featured role SET NULL ───
--
-- For each column: drop whatever foreign key to that parent does NOT set null
-- (found by table, column and referenced table, whatever it is called), add
-- the replacement under a fixed name unless a SET NULL one is already there,
-- and validate it. The old key guaranteed every value, so validation can only
-- fail where the old key was missing.

DO $$
DECLARE
    f        record;
    old      record;
    col_num  smallint;
    parent   regclass;
    new_name text;
BEGIN
    FOR f IN
        SELECT * FROM (VALUES
            ('equipped_avatar_frame_id', 'cosmetics'),
            ('equipped_banner_id',       'cosmetics'),
            ('equipped_name_color_id',   'cosmetics'),
            ('equipped_title_id',        'cosmetics'),
            ('featured_role_id',         'roles')
        ) AS t(col, parent_table)
    LOOP
        parent   := format('public.%I', f.parent_table)::regclass;
        new_name := format('user_settings_%s_fkey', f.col);
        SELECT a.attnum INTO col_num
          FROM pg_attribute a
         WHERE a.attrelid = 'public.user_settings'::regclass
           AND a.attname = f.col;

        FOR old IN
            SELECT k.conname FROM pg_constraint k
             WHERE k.conrelid = 'public.user_settings'::regclass
               AND k.contype = 'f'
               AND k.confrelid = parent
               AND k.conkey = ARRAY[col_num]
               AND k.confdeltype <> 'n'
        LOOP
            EXECUTE format('ALTER TABLE public.user_settings DROP CONSTRAINT %I', old.conname);
        END LOOP;

        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint k
             WHERE k.conrelid = 'public.user_settings'::regclass
               AND k.contype = 'f'
               AND k.confrelid = parent
               AND k.conkey = ARRAY[col_num]
               AND k.confdeltype = 'n'
        ) THEN
            EXECUTE format(
                'ALTER TABLE public.user_settings ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I (id) ON DELETE SET NULL NOT VALID',
                new_name, f.col, f.parent_table
            );
        END IF;

        FOR old IN
            SELECT k.conname FROM pg_constraint k
             WHERE k.conrelid = 'public.user_settings'::regclass
               AND k.contype = 'f'
               AND k.confrelid = parent
               AND k.conkey = ARRAY[col_num]
               AND NOT k.convalidated
        LOOP
            BEGIN
                EXECUTE format('ALTER TABLE public.user_settings VALIDATE CONSTRAINT %I', old.conname);
            EXCEPTION WHEN foreign_key_violation THEN
                RAISE WARNING 'schema hardening: user_settings.% left NOT VALID: existing rows name a % row that does not exist (a foreign key is re-checked only when its own column changes, so those rows stay writable)',
                    old.conname, f.parent_table;
            END;
        END LOOP;
    END LOOP;
END $$;

-- ── 4b. achievement_cosmetics.cosmetic_id references cosmetics ─────────────
--
-- The key goes on first (NOT VALID, which already stops new orphans), then the
-- links to cosmetics that no longer exist are deleted, then it is validated.

DO $$
DECLARE
    col_num smallint;
    removed bigint;
    k       record;
BEGIN
    SELECT a.attnum INTO col_num
      FROM pg_attribute a
     WHERE a.attrelid = 'public.achievement_cosmetics'::regclass
       AND a.attname = 'cosmetic_id';

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint c
         WHERE c.conrelid = 'public.achievement_cosmetics'::regclass
           AND c.contype = 'f'
           AND c.confrelid = 'public.cosmetics'::regclass
           AND c.conkey = ARRAY[col_num]
    ) THEN
        ALTER TABLE public.achievement_cosmetics
            ADD CONSTRAINT achievement_cosmetics_cosmetic_id_fkey
            FOREIGN KEY (cosmetic_id) REFERENCES public.cosmetics (id)
            ON DELETE CASCADE NOT VALID;

        DELETE FROM public.achievement_cosmetics ac
         WHERE NOT EXISTS (
            SELECT 1 FROM public.cosmetics c WHERE c.id = ac.cosmetic_id
         );
        GET DIAGNOSTICS removed = ROW_COUNT;
        IF removed > 0 THEN
            RAISE WARNING 'schema hardening: deleted % achievement_cosmetics row(s) that named a cosmetic which no longer exists',
                removed;
        END IF;
    END IF;

    FOR k IN
        SELECT c.conname FROM pg_constraint c
         WHERE c.conrelid = 'public.achievement_cosmetics'::regclass
           AND c.contype = 'f'
           AND c.confrelid = 'public.cosmetics'::regclass
           AND c.conkey = ARRAY[col_num]
           AND NOT c.convalidated
    LOOP
        BEGIN
            EXECUTE format('ALTER TABLE public.achievement_cosmetics VALIDATE CONSTRAINT %I', k.conname);
        EXCEPTION WHEN foreign_key_violation THEN
            RAISE WARNING 'schema hardening: achievement_cosmetics.% left NOT VALID: existing rows name a cosmetic that does not exist',
                k.conname;
        END;
    END LOOP;
END $$;

-- ── 4c. rooms.owner_id references users ────────────────────────────────────
--
-- No delete action, matching rooms.created_by: a user row is anonymised by the
-- purge, never deleted.

DO $$
DECLARE
    col_num smallint;
    k       record;
BEGIN
    SELECT a.attnum INTO col_num
      FROM pg_attribute a
     WHERE a.attrelid = 'public.rooms'::regclass
       AND a.attname = 'owner_id';

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint c
         WHERE c.conrelid = 'public.rooms'::regclass
           AND c.contype = 'f'
           AND c.confrelid = 'public.users'::regclass
           AND c.conkey = ARRAY[col_num]
    ) THEN
        ALTER TABLE public.rooms
            ADD CONSTRAINT rooms_owner_id_fkey
            FOREIGN KEY (owner_id) REFERENCES public.users (id) NOT VALID;
    END IF;

    FOR k IN
        SELECT c.conname FROM pg_constraint c
         WHERE c.conrelid = 'public.rooms'::regclass
           AND c.contype = 'f'
           AND c.confrelid = 'public.users'::regclass
           AND c.conkey = ARRAY[col_num]
           AND NOT c.convalidated
    LOOP
        BEGIN
            EXECUTE format('ALTER TABLE public.rooms VALIDATE CONSTRAINT %I', k.conname);
        EXCEPTION WHEN foreign_key_violation THEN
            RAISE WARNING 'schema hardening: rooms.% left NOT VALID: % existing room(s) name an owner that is not a user (a foreign key is re-checked only when owner_id changes, so those rooms stay writable)',
                k.conname,
                (SELECT count(*) FROM public.rooms r
                  WHERE NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = r.owner_id));
        END;
    END LOOP;
END $$;

-- ── 5. Validate the two CHECKs that were left NOT VALID ────────────────────
--
-- assignments.source (0042, re-applied by 20260828172725 under whatever name
-- the environment has) and room_messages image dimensions. Found by
-- definition, for the reason 20260828172725 exists. Both were NOT VALID before
-- this file, so a failed validation changes nothing: they stay as they were.

DO $$
DECLARE
    k record;
BEGIN
    FOR k IN
        SELECT c.conrelid::regclass AS tbl, c.conname
          FROM pg_constraint c
         WHERE c.contype = 'c'
           AND NOT c.convalidated
           AND (
                (c.conrelid = 'public.assignments'::regclass
                 AND pg_get_constraintdef(c.oid) ILIKE '%source%'
                 AND pg_get_constraintdef(c.oid) ILIKE '%gradescope%')
             OR (c.conrelid = 'public.room_messages'::regclass
                 AND pg_get_constraintdef(c.oid) ILIKE '%image_width%')
           )
    LOOP
        BEGIN
            EXECUTE format('ALTER TABLE %s VALIDATE CONSTRAINT %I', k.tbl, k.conname);
        EXCEPTION WHEN check_violation THEN
            RAISE WARNING 'schema hardening: %.% stays NOT VALID, as it was before this migration: existing rows violate it',
                k.tbl, k.conname;
        END;
    END LOOP;
END $$;

-- ── 6. One curve_mode CHECK, not two ───────────────────────────────────────
--
-- Among the enrollments CHECKs on curve_mode with the SAME definition, keep
-- one (the named user_courses_curve_mode_valid where it exists, since that is
-- the one staging and production were given) and drop the rest.

DO $$
DECLARE
    k record;
BEGIN
    FOR k IN
        SELECT d.conname
          FROM (
            SELECT c.conname,
                   row_number() OVER (
                       PARTITION BY pg_get_constraintdef(c.oid)
                       ORDER BY (c.conname = 'user_courses_curve_mode_valid') DESC, c.conname
                   ) AS n
              FROM pg_constraint c
             WHERE c.conrelid = 'public.enrollments'::regclass
               AND c.contype = 'c'
               AND pg_get_constraintdef(c.oid) ILIKE '%curve_mode%'
          ) d
         WHERE d.n > 1
    LOOP
        EXECUTE format('ALTER TABLE public.enrollments DROP CONSTRAINT %I', k.conname);
        RAISE NOTICE 'schema hardening: dropped duplicate enrollments CHECK %', k.conname;
    END LOOP;
END $$;

-- ── Preflight: run these on an environment BEFORE applying this file ───────
--
-- Each returns the number of existing rows that break one rule; every one
-- should be 0. A non-zero count does not fail the migration. It means that
-- rule is NOT added (a CHECK on a table whose rows are updated), or is left
-- NOT VALID (xp_events, a foreign key, and the two section-5 CHECKs), with a
-- WARNING either way. Repair the rows first and every rule lands valid.
--
--   SELECT count(*) FROM flashcards    WHERE last_rating NOT BETWEEN 1 AND 3 OR times_reviewed < 0;
--   SELECT count(*) FROM quiz_attempts WHERE score < 0 OR score > total OR (score IS NOT NULL AND total IS NULL) OR total < 0;
--   SELECT count(*) FROM quiz_attempts WHERE mastery_before NOT BETWEEN 0 AND 1 OR mastery_after NOT BETWEEN 0 AND 1;
--   SELECT count(*) FROM graph_nodes   WHERE mastery_score NOT BETWEEN 0 AND 1 OR times_studied < 0;
--   SELECT count(*) FROM graph_edges   WHERE strength NOT BETWEEN 0 AND 1 OR source_node_id = target_node_id;
--   SELECT count(*) FROM messages      WHERE role NOT IN ('user', 'assistant', 'model', 'system');
--   SELECT count(*) FROM feedback      WHERE type NOT IN ('global', 'session') OR rating NOT BETWEEN 1 AND 5;
--   SELECT count(*) FROM gradebook_categories WHERE weight < 0 OR weight > 100;
--   SELECT count(*) FROM users         WHERE total_xp < 0 OR level < 1 OR streak_count < 0 OR longest_streak < 0 OR daily_goal_xp <= 0;
--   SELECT count(*) FROM xp_events     WHERE amount <= 0;
--   SELECT count(*) FROM xp_rules      WHERE amount < 0;
--   SELECT count(*) FROM achievements  WHERE xp_reward < 0;
--   SELECT count(*) FROM achievement_triggers WHERE trigger_threshold < 0;
--   SELECT count(*) FROM documents     WHERE index_attempts < 0 OR index_chunk_count < 0 OR page_count < 0;
--   SELECT count(*) FROM email_broadcasts WHERE recipient_count < 0 OR sent_count < 0 OR skipped_count < 0 OR failed_count < 0;
--   SELECT count(*) FROM terms         WHERE end_date <= start_date;
--   SELECT count(*) FROM user_profiles WHERE username <> lower(username);
--   SELECT count(*) FROM assignments   WHERE enrollment_id IS NULL;
--   SELECT count(*) FROM achievement_cosmetics ac WHERE NOT EXISTS (SELECT 1 FROM cosmetics c WHERE c.id = ac.cosmetic_id);   -- these are DELETED
--   SELECT count(*) FROM rooms r       WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = r.owner_id);
--   SELECT count(*) FROM assignments   WHERE source NOT IN ('manual', 'syllabus', 'gradescope');
--   SELECT count(*) FROM room_messages WHERE image_width NOT BETWEEN 1 AND 20000 OR image_height NOT BETWEEN 1 AND 20000;
