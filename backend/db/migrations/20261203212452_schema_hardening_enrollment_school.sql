-- Schema hardening follow-up: an account's enrollments stay in one school,
-- and the integrity leftovers that are safe to add.
--
-- 1. Enrollment scope (security M6).
--    Enrollment is what the class aggregates (`app_auth.enrolled_in_offering`),
--    the school directory and the school scope of the shared chunk pool
--    (`app_auth.chunk_in_reader_school`) key on, and a student's token could
--    INSERT an enrollment in any offering, or UPDATE one onto any offering.
--    "My school" was therefore whatever a student enrolled into.
--
--    The rule: an account belongs to one school, the school of the courses it
--    is enrolled in (enrollments -> course_offerings.course_id ->
--    courses.school_id). Among an account's enrollments in courses that HAVE
--    a school there is at most one school: the first such enrollment fixes
--    it, a later one must be in a course at that school.
--      * A course with no school recorded (courses.school_id NULL) is outside
--        the rule: anyone may join it, and it does not fix an account's
--        school. That opens no school's data. chunk_in_reader_school matches
--        the reader's course to the document's with IS NOT DISTINCT FROM, so
--        NULL matches only NULL: an enrollment in a schoolless course reads
--        the schoolless pool and nothing of a school's, and the class
--        aggregates are per offering. Holding such a course to the rule
--        would refuse real students wherever only some courses have their
--        school filled in (the admin seeder's fallback school makes exactly
--        that mix).
--      * Rows older than the rule are not touched. An account that already
--        spans schools may add courses at each school it holds, at no other;
--        the block below reports how many there are.
--      * Only a student's own token is held to it (`app_auth.uid()` set). The
--        service role is exempt: the admin account seeder may put a course
--        the catalog lacks in a sample school, and the account copy lands
--        rows the other environment already accepted.
--    Enforced by a BEFORE trigger rather than the policy's WITH CHECK because
--    it must read the account's other enrollments, serialise two first
--    enrollments racing each other (a per-account advisory lock), and also
--    hold on an UPDATE that moves a row. The API answers before the write
--    (services/academics.py::require_courses_in_account_school: 409 on
--    add-course, 422 on onboarding); with db_user_scope off or shadow the
--    request path writes as the service role and that check is the only one.
--
-- 2. Leftover value CHECKs (integrity L11): the class-aggregate counters.
--    `student_count` is a len() and each `pct_*` is count / student_count
--    (services/course_context_service.py), so 0..1 holds by construction.
--    Added NOT VALID, validated, and dropped again with a WARNING where an
--    existing row breaks one (both tables are rewritten by every refresh).
--
-- 3. Leftover NOT NULLs (integrity L13): columns with a default, or a value
--    every writer supplies, that the code reads as always present and that no
--    writer ever sends as null. A column that holds a NULL today is left
--    nullable with a WARNING and its count; nothing is backfilled (a made-up
--    created_at is not a fact).
--
-- Not in this file, on purpose (reasons in the commit that added it): CHECKs on
-- llm_usage tokens/cost, offering avg_* ranges, sessions date ordering, the
-- other L13 columns (bundled between environments, written from a raw admin
-- PATCH body, or meaningfully NULL: study_guides.generated_at), and the L14
-- soft references.
--
-- Old code keeps working after this file alone: it never sends a null for a
-- column in 3, never writes a value 2 refuses, and an enrollment the trigger
-- refuses is one its own token could only have made by crossing schools.
--
-- Idempotent: CREATE OR REPLACE, DROP TRIGGER IF EXISTS + CREATE, constraint
-- and nullability checks before each ALTER.
--
-- Reverse (by hand, as the migration role):
--   DROP TRIGGER IF EXISTS trg_enrollments_account_school ON public.enrollments;
--   DROP FUNCTION IF EXISTS app_auth.check_enrollment_account_school();
--   ALTER TABLE public.offering_concept_stats DROP CONSTRAINT IF EXISTS offering_concept_stats_counts_check;
--   ALTER TABLE public.offering_summary DROP CONSTRAINT IF EXISTS offering_summary_student_count_check;
--   ALTER TABLE public.<table> ALTER COLUMN <column> DROP NOT NULL;  -- per column in 3

SET LOCAL lock_timeout = '5s';

-- ── 1. enrollments: one school per account ─────────────────────────────────

CREATE OR REPLACE FUNCTION app_auth.check_enrollment_account_school() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_self   text;
    v_school text;
BEGIN
    -- Only a student's own token is held to this. The service role, the
    -- seeders and the account bundle import write what they are given.
    IF app_auth.uid() IS NULL THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' THEN
        IF NEW.offering_id IS NOT DISTINCT FROM OLD.offering_id
           AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id THEN
            RETURN NEW;
        END IF;
        v_self := OLD.id;
    END IF;

    SELECT c.school_id INTO v_school
      FROM public.course_offerings o
      JOIN public.courses c ON c.id = o.course_id
     WHERE o.id = NEW.offering_id;
    -- No such offering: the foreign key answers it. A course with no school
    -- recorded is outside the rule: anyone may join it (it reads no school's
    -- pool: chunk_in_reader_school matches NULL only to NULL).
    IF NOT FOUND OR v_school IS NULL THEN
        RETURN NEW;
    END IF;

    -- One enrollment decision per account at a time: two first enrollments
    -- racing each other would each see an account with no school yet.
    PERFORM pg_advisory_xact_lock(hashtextextended('enrollments_account_school:' || NEW.user_id, 0));

    -- The account's school is the school of its other enrollments whose
    -- course has one. None yet: this enrollment fixes it.
    IF NOT EXISTS (SELECT 1
                     FROM public.enrollments e
                     JOIN public.course_offerings o ON o.id = e.offering_id
                     JOIN public.courses c ON c.id = o.course_id
                    WHERE e.user_id = NEW.user_id
                      AND e.id IS DISTINCT FROM v_self
                      AND c.school_id IS NOT NULL) THEN
        RETURN NEW;
    END IF;

    IF EXISTS (SELECT 1
                 FROM public.enrollments e
                 JOIN public.course_offerings o ON o.id = e.offering_id
                 JOIN public.courses c ON c.id = o.course_id
                WHERE e.user_id = NEW.user_id
                  AND e.id IS DISTINCT FROM v_self
                  AND c.school_id = v_school) THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'enrollments_account_school: this course is at a different school from the account''s other courses'
        USING ERRCODE = '42501';
END $$;

REVOKE ALL ON FUNCTION app_auth.check_enrollment_account_school() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_enrollments_account_school ON public.enrollments;
CREATE TRIGGER trg_enrollments_account_school
    BEFORE INSERT OR UPDATE OF offering_id, user_id
    ON public.enrollments
    FOR EACH ROW EXECUTE FUNCTION app_auth.check_enrollment_account_school();

DO $$
DECLARE
    spanning bigint;
    loose    bigint;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION app_auth.check_enrollment_account_school() FROM anon;
    END IF;

    -- Existing rows are left as they are; say what the rule will meet.
    -- count(DISTINCT) skips a NULL: a course with no school is not a second
    -- school.
    SELECT count(*) INTO spanning FROM (
        SELECT e.user_id
          FROM public.enrollments e
          JOIN public.course_offerings o ON o.id = e.offering_id
          JOIN public.courses c ON c.id = o.course_id
         GROUP BY e.user_id
        HAVING count(DISTINCT c.school_id) > 1
    ) s;
    IF spanning > 0 THEN
        RAISE WARNING 'schema hardening: % account(s) are already enrolled at more than one school. Their rows are kept; each can still add courses at the schools it holds, and at no other.',
            spanning;
    END IF;

    SELECT count(*) INTO loose FROM public.courses c WHERE c.school_id IS NULL;
    IF loose > 0 THEN
        RAISE NOTICE 'schema hardening: % course(s) have no school recorded. Anyone may enroll in them and they fix no account''s school, until courses.school_id is set.',
            loose;
    END IF;
END $$;

-- ── 2. Class-aggregate counters ────────────────────────────────────────────

DO $$
DECLARE
    c     record;
    added boolean;
    bad   bigint;
BEGIN
    FOR c IN
        SELECT * FROM (VALUES
            ('offering_concept_stats', 'offering_concept_stats_counts_check',
                'student_count >= 0 AND pct_mastered BETWEEN 0 AND 1 AND pct_struggling BETWEEN 0 AND 1 AND pct_unexplored BETWEEN 0 AND 1'),
            ('offering_summary', 'offering_summary_student_count_check',
                'student_count >= 0')
        ) AS t(tbl, con, expr)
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
            EXECUTE format('SELECT count(*) FROM public.%I WHERE NOT (%s)', c.tbl, c.expr)
               INTO bad;
            IF added THEN
                -- Both tables are rewritten by every class-context refresh: a
                -- NOT VALID check would refuse the next update of a bad row.
                EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', c.tbl, c.con);
                RAISE WARNING 'schema hardening: %.% NOT added: % existing row(s) violate it. Repair them, then add the constraint in a later migration.',
                    c.tbl, c.con, bad;
            ELSE
                RAISE WARNING 'schema hardening: %.% was already present and NOT VALID, and % existing row(s) violate it. Left as found.',
                    c.tbl, c.con, bad;
            END IF;
        END;
    END LOOP;
END $$;

-- ── 3. NOT NULL where every writer already supplies a value ────────────────
--
-- SET NOT NULL checks the rows itself; a column that holds a NULL raises
-- not_null_violation, which is caught per column: that column stays nullable,
-- with its count, and the rest go on. These are small tables (course_chunks is
-- the largest, a few thousand rows), so the scan under the lock is brief.

DO $$
DECLARE
    c   record;
    bad bigint;
BEGIN
    FOR c IN
        SELECT * FROM (VALUES
            ('users',                    'created_at'),
            ('rooms',                    'created_at'),
            ('rooms',                    'updated_at'),
            ('room_messages',            'created_at'),  -- the feed's ordering key
            ('room_members',             'joined_at'),
            ('user_roles',               'granted_at'),
            ('user_cosmetics',           'unlocked_at'),
            ('achievements',             'created_at'),
            ('achievement_triggers',     'achievement_id'),  -- a trigger of nothing
            ('cosmetics',                'created_at'),
            ('cosmetics',                'type'),
            ('course_offerings',         'created_at'),  -- resolve_offering orders by it
            ('course_chunks',            'created_at'),
            ('email_sends',              'created_at'),
            ('email_broadcasts',         'created_at'),
            ('email_suppressions',       'created_at'),
            ('email_alert_suppressions', 'created_at')
        ) AS t(tbl, col)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_attribute a
             WHERE a.attrelid = to_regclass(format('public.%I', c.tbl))
               AND a.attname = c.col AND NOT a.attisdropped AND NOT a.attnotnull
        ) THEN
            CONTINUE;  -- no such column here, or it is NOT NULL already
        END IF;
        BEGIN
            EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I SET NOT NULL', c.tbl, c.col);
        EXCEPTION WHEN not_null_violation THEN
            EXECUTE format('SELECT count(*) FROM public.%I WHERE %I IS NULL', c.tbl, c.col)
               INTO bad;
            RAISE WARNING 'schema hardening: %.% left nullable: % existing row(s) hold a NULL. Set them, then add NOT NULL in a later migration.',
                c.tbl, c.col, bad;
        END;
    END LOOP;
END $$;

-- Preflight: read-only, each should be 0. A non-zero count never fails this
-- file (it WARNs and skips that rule), it says what to look at first.
--
-- 1. Accounts already enrolled at two or more schools (a course with no
--    school recorded is not a school):
--   SELECT count(*) FROM (SELECT e.user_id FROM enrollments e JOIN course_offerings o ON o.id = e.offering_id JOIN courses c ON c.id = o.course_id GROUP BY e.user_id HAVING count(DISTINCT c.school_id) > 1) spanning;
--
-- 2. Class-aggregate counters:
--   SELECT count(*) FROM offering_concept_stats WHERE NOT (student_count >= 0 AND pct_mastered BETWEEN 0 AND 1 AND pct_struggling BETWEEN 0 AND 1 AND pct_unexplored BETWEEN 0 AND 1);
--   SELECT count(*) FROM offering_summary WHERE NOT (student_count >= 0);
--
-- 3. NULLs in the columns that become NOT NULL:
--   SELECT count(*) FROM users WHERE created_at IS NULL;
--   SELECT count(*) FROM rooms WHERE created_at IS NULL OR updated_at IS NULL;
--   SELECT count(*) FROM room_messages WHERE created_at IS NULL;
--   SELECT count(*) FROM room_members WHERE joined_at IS NULL;
--   SELECT count(*) FROM user_roles WHERE granted_at IS NULL;
--   SELECT count(*) FROM user_cosmetics WHERE unlocked_at IS NULL;
--   SELECT count(*) FROM achievements WHERE created_at IS NULL;
--   SELECT count(*) FROM achievement_triggers WHERE achievement_id IS NULL;
--   SELECT count(*) FROM cosmetics WHERE created_at IS NULL OR type IS NULL;
--   SELECT count(*) FROM course_offerings WHERE created_at IS NULL;
--   SELECT count(*) FROM course_chunks WHERE created_at IS NULL;
--   SELECT count(*) FROM email_sends WHERE created_at IS NULL;
--   SELECT count(*) FROM email_broadcasts WHERE created_at IS NULL;
--   SELECT count(*) FROM email_suppressions WHERE created_at IS NULL;
--   SELECT count(*) FROM email_alert_suppressions WHERE created_at IS NULL;
