-- Spec 8.7 (Graph Mode's "Circle to quiz"): the attempt's `concept_node_ids`
-- at INSERT, under a student's token.
--
-- 20261203211919_schema_hardening_permission_narrowings.sql (section 5)
-- replaced the table-level INSERT on quiz_attempts with a column list, so a
-- student's token can write an attempt's request fields and never a score or
-- a state column. `concept_node_ids` (20261207033203) is such a request field:
-- the concepts the student circled, set once when the quiz is generated and
-- never updated. Without this grant a multi-concept generate is refused under
-- `db_user_scope = enforce` (42501), and only there: the service role and a
-- local stack write it either way. The row is still the caller's own (the
-- insert policy), and /generate has already checked every id is theirs.
--
-- The application's list is services/quiz/attempts.py::ATTEMPT_INSERT_COLUMNS;
-- tests/integration/test_permission_narrowings_db.py compares the two.
--
-- Idempotent (GRANT). The role guard keeps it appliable on a bare Postgres.
--
-- Reverse (by hand, as the migration role):
--   REVOKE INSERT (concept_node_ids) ON public.quiz_attempts FROM authenticated;

SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        GRANT INSERT (concept_node_ids) ON public.quiz_attempts TO authenticated;
    END IF;
END $$;
