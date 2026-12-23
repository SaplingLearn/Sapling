-- Custom school + custom courses (owner decision 2026-12-11).
--
-- A student not at a catalog school types their school's NAME, and any
-- student may type a course of their own (an optional code and a name). A
-- typed course is PRIVATE to the student who made it: no classmate can find
-- or join it, and its chunks are never shared. Two students typing
-- "CHEM 101" get two separate courses. Linking these to a real school or
-- catalog later goes through the owner: courses.owner_user_id ->
-- user_profiles.school_name (encrypted). The school name is never copied onto
-- the course, so it is never stored in plaintext.
--
-- A deliberate exception to column encryption: an owned course's
-- course_code and course_name stay PLAINTEXT, like every catalog course's.
-- They live in the same columns, which SQL joins, RLS policies, the unique
-- index below and the catalog search read; a typed course label is no more
-- sensitive than a catalog one.
--
-- What it adds
--
--  1. courses.owner_user_id: NULL = a catalog course; set = one student's
--     private course (ON DELETE CASCADE with the user). Indexed.
--  2. A CHECK: an owned course has no school (`school_id` NULL, so the
--     one-school rule and the school-scoped chunk pool never meet it).
--  3. A unique index: one owned course per (owner, code, name), letter case
--     ignored, so a retried or racing create lands on one row.
--  4. user_profiles.school_name: the student's typed school, 🔒 encrypted by
--     the backend (services/encryption.py, bound to user_id). NULL = none.
--  5. RLS: a student's token reads catalog courses and their OWN owned
--     courses, and only those courses' offerings, never another student's.
--     Students still cannot insert courses: the backend creates them as the
--     service role.
--  6. trg_enrollments_owned_course: an enrollment in an offering of an owned
--     course must be its owner's, for every role (the service role included:
--     no writer has a reason to enrol anyone else in a private course).
--
-- New columns hold only NULLs, so every constraint validates at once; it is
-- still added NOT VALID and validated in a guarded block, and the unique
-- index counts duplicates first (CLAUDE.md, pattern
-- 20261203101039_schema_hardening_constraints.sql). Idempotent.

SET LOCAL lock_timeout = '5s';

-- ── 1, 4. Columns ──────────────────────────────────────────────────────────

ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS owner_user_id TEXT;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS school_name TEXT;

CREATE INDEX IF NOT EXISTS idx_courses_owner_user_id
    ON public.courses (owner_user_id) WHERE owner_user_id IS NOT NULL;

-- ── 1, 2. Foreign key and CHECK, added NOT VALID then validated ────────────

DO $$
DECLARE
    c   record;
    bad bigint;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = 'public.courses'::regclass
                      AND conname = 'courses_owner_user_id_fkey') THEN
        ALTER TABLE public.courses
            ADD CONSTRAINT courses_owner_user_id_fkey
            FOREIGN KEY (owner_user_id) REFERENCES public.users(id) ON DELETE CASCADE NOT VALID;
    END IF;
    BEGIN
        ALTER TABLE public.courses VALIDATE CONSTRAINT courses_owner_user_id_fkey;
    EXCEPTION WHEN foreign_key_violation THEN
        -- An FK stays NOT VALID: it is re-checked only when its own column changes.
        RAISE WARNING 'custom courses: courses_owner_user_id_fkey left NOT VALID (rows name a missing user)';
    END;

    FOR c IN
        SELECT * FROM (VALUES
            ('courses_owned_schoolless', 'owner_user_id IS NULL OR school_id IS NULL')
        ) AS v(name, expr)
    LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_constraint
                        WHERE conrelid = 'public.courses'::regclass AND conname = c.name) THEN
            EXECUTE format('ALTER TABLE public.courses ADD CONSTRAINT %I CHECK (%s) NOT VALID',
                           c.name, c.expr);
        END IF;
        BEGIN
            EXECUTE format('ALTER TABLE public.courses VALIDATE CONSTRAINT %I', c.name);
        EXCEPTION WHEN check_violation THEN
            -- courses rows are updated (catalog syncs), and a NOT VALID CHECK
            -- is re-checked on any update: drop it rather than block them.
            EXECUTE format('SELECT count(*) FROM public.courses WHERE NOT (%s)', c.expr) INTO bad;
            EXECUTE format('ALTER TABLE public.courses DROP CONSTRAINT %I', c.name);
            RAISE WARNING 'custom courses: % row(s) break %, so the CHECK was dropped; repair them and add it again',
                bad, c.name;
        END;
    END LOOP;
END $$;

-- ── 3. One owned course per (owner, code, name), any case ─────────────────

DO $$
DECLARE
    dup bigint;
BEGIN
    IF to_regclass('public.courses_owner_code_name_key') IS NOT NULL THEN
        RETURN;
    END IF;
    SELECT count(*) INTO dup FROM (
        SELECT 1 FROM public.courses
         WHERE owner_user_id IS NOT NULL
         GROUP BY owner_user_id, lower(course_code), lower(course_name)
        HAVING count(*) > 1
    ) d;
    IF dup > 0 THEN
        RAISE WARNING 'custom courses: % duplicate owned course group(s); courses_owner_code_name_key not created — merge them and add it again', dup;
        RETURN;
    END IF;
    CREATE UNIQUE INDEX courses_owner_code_name_key
        ON public.courses (owner_user_id, lower(course_code), lower(course_name))
        WHERE owner_user_id IS NOT NULL;
END $$;

-- ── 5. RLS: another student's owned course is invisible to a student token ─

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE $q$DROP POLICY IF EXISTS courses_select_signed_in ON public.courses$q$;
        EXECUTE $q$CREATE POLICY courses_select_signed_in ON public.courses FOR SELECT TO authenticated
                USING ((SELECT app_auth.uid()) IS NOT NULL
                       AND (owner_user_id IS NULL OR owner_user_id = (SELECT app_auth.uid())))$q$;
        -- An offering is visible exactly when its course is: a catalog
        -- course's, or one of the caller's own courses'.
        EXECUTE $q$DROP POLICY IF EXISTS course_offerings_select_signed_in ON public.course_offerings$q$;
        EXECUTE $q$CREATE POLICY course_offerings_select_signed_in ON public.course_offerings FOR SELECT TO authenticated
                USING ((SELECT app_auth.uid()) IS NOT NULL
                       AND EXISTS (SELECT 1 FROM public.courses c
                                    WHERE c.id = course_offerings.course_id
                                      AND (c.owner_user_id IS NULL
                                           OR c.owner_user_id = (SELECT app_auth.uid()))))$q$;
    END IF;
END $$;

-- ── 6. An owned course's enrollments are its owner's ──────────────────────
--
-- SECURITY DEFINER: under a student's token RLS hides another student's owned
-- course, and a trigger that could not see the course would let the
-- enrollment through.

CREATE OR REPLACE FUNCTION app_auth.check_enrollment_owned_course() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_owner text;
BEGIN
    IF TG_OP = 'UPDATE'
       AND NEW.offering_id IS NOT DISTINCT FROM OLD.offering_id
       AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id THEN
        RETURN NEW;
    END IF;
    SELECT c.owner_user_id INTO v_owner
      FROM public.course_offerings o
      JOIN public.courses c ON c.id = o.course_id
     WHERE o.id = NEW.offering_id;
    IF v_owner IS NOT NULL AND v_owner IS DISTINCT FROM NEW.user_id THEN
        RAISE EXCEPTION 'enrollments_owned_course: this course belongs to another student'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION app_auth.check_enrollment_owned_course() FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION app_auth.check_enrollment_owned_course() FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON FUNCTION app_auth.check_enrollment_owned_course() FROM authenticated;
    END IF;
END $$;

DROP TRIGGER IF EXISTS trg_enrollments_owned_course ON public.enrollments;
CREATE TRIGGER trg_enrollments_owned_course
    BEFORE INSERT OR UPDATE OF offering_id, user_id
    ON public.enrollments
    FOR EACH ROW EXECUTE FUNCTION app_auth.check_enrollment_owned_course();
