-- Typed-course parity (PR #1055, round 3): a student's own course carries
-- credits (the GPA weight) and a description, like a catalog course.
--
-- Both columns already exist (`courses.credits` INTEGER, `courses.description`
-- TEXT, 0020_academics_split.sql); nothing changes type. This adds one rule on
-- owned courses only (`owner_user_id` set): credits are NULL or a whole number
-- in 1..12, the API's own bound. Catalog rows are untouched (a zero-unit lab
-- is 0 there). An owned course's description, like its code and name, stays
-- PLAINTEXT: the same deliberate exception as 20261212032606 documents (the
-- catalog's columns, which reads and joins share).
--
-- Added NOT VALID and validated in a guarded block (CLAUDE.md, pattern
-- 20261203101039_schema_hardening_constraints.sql); owned rows hold no
-- credits yet, so it validates. Idempotent.

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
    expr CONSTANT text :=
        'owner_user_id IS NULL OR credits IS NULL OR (credits >= 1 AND credits <= 12)';
    bad bigint;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = 'public.courses'::regclass
                      AND conname = 'courses_owned_credits_range') THEN
        EXECUTE format('ALTER TABLE public.courses ADD CONSTRAINT courses_owned_credits_range CHECK (%s) NOT VALID', expr);
    END IF;
    BEGIN
        ALTER TABLE public.courses VALIDATE CONSTRAINT courses_owned_credits_range;
    EXCEPTION WHEN check_violation THEN
        -- courses rows are updated (catalog syncs, the typed-course edit), and
        -- a NOT VALID CHECK is re-checked on any update: drop it rather than
        -- block them.
        EXECUTE format('SELECT count(*) FROM public.courses WHERE NOT (%s)', expr) INTO bad;
        ALTER TABLE public.courses DROP CONSTRAINT courses_owned_credits_range;
        RAISE WARNING 'course credits: % owned row(s) break courses_owned_credits_range, so the CHECK was dropped; repair them and add it again', bad;
    END;
END $$;
