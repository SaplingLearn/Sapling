-- The Gradescope page a synced, graded assignment links to (its course
-- assignment or submission path). Written only by the Gradescope sync.
--
-- Safe to re-run: the column and the CHECK are added only when missing. The
-- CHECK is added NOT VALID and validated in its own block; the column is new,
-- so every existing row is NULL and passes, but a partly applied environment
-- with bad rows gets a WARNING and no rule instead of a failed file
-- (pattern: 20261203101039_schema_hardening_constraints.sql).

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.assignments
    ADD COLUMN IF NOT EXISTS gradescope_assignment_path text;

DO $$
DECLARE
    bad bigint;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.assignments'::regclass
           AND conname = 'assignments_gradescope_assignment_path_check'
    ) THEN
        ALTER TABLE public.assignments
            ADD CONSTRAINT assignments_gradescope_assignment_path_check CHECK (
                gradescope_assignment_path ~ '^/courses/[0-9]+/assignments/[0-9]+(/submissions/[0-9]+)?$'
            ) NOT VALID;
    END IF;

    BEGIN
        ALTER TABLE public.assignments
            VALIDATE CONSTRAINT assignments_gradescope_assignment_path_check;
    EXCEPTION WHEN check_violation THEN
        SELECT count(*) INTO bad
          FROM public.assignments
         WHERE gradescope_assignment_path !~ '^/courses/[0-9]+/assignments/[0-9]+(/submissions/[0-9]+)?$';
        -- assignments rows are updated, so a NOT VALID CHECK would refuse
        -- edits to the bad rows: drop it until they are repaired.
        ALTER TABLE public.assignments
            DROP CONSTRAINT assignments_gradescope_assignment_path_check;
        RAISE WARNING 'assignments_gradescope_assignment_path_check not added: % row(s) break it', bad;
    END;
END
$$;
