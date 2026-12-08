-- #597: /answer can record a response on an attempt discarded mid-request.
--
-- `answer_question` (services/quiz/attempts.py) reads the attempt, refuses a
-- completed or abandoned one from what it read, and then INSERTs into
-- `quiz_responses`. Between those two steps the attempt can close. Before
-- #537 G4 the only closer was the 24h TTL sweep — a window measured in "the
-- student has been idle for a day" — but G4 made Discard a BUTTON, so the
-- interleaving is reachable from the UI in seconds (quiz open in one tab,
-- Discard pressed in another or on a phone). The result is a graded
-- `quiz_responses` row against an attempt whose `abandoned_at` is set: inert
-- (submit's claim filters `abandoned_at IS NULL`, so no mastery, XP or
-- achievement follows) but visible on `GET /attempts/{id}` and counted as
-- `last_activity_at` on a row nobody can resume.
--
-- The write is a cross-table INSERT conditioned on another table's state, and
-- PostgREST has no atomic form for that: `insert … where` does not exist on
-- the wire. Hence SQL.
--
-- WHY A FUNCTION AND NOT A CONSTRAINT OR A TRIGGER
--
--   * A CHECK cannot reference another table at all, so "a BEFORE INSERT
--     check constraint on quiz_responses" is not available in Postgres.
--   * A TRIGGER would be correct and atomic, and it would also fire for every
--     OTHER writer of this table — and the other writers legitimately insert
--     responses for CLOSED attempts, because that is what a finished quiz
--     looks like: `services/account_seed/seeder.py`, `db/local_study_data/
--     quizzes.py` and the `account_bundle` import all write a completed
--     attempt and then its answers. A blanket trigger would break seeding,
--     the account copy and every local study fixture.
--
-- So the guard belongs to the request path, which is exactly what a function
-- scopes it to. This follows the existing claim-function pattern
-- (`claim_documents_for_indexing`, `discard_tutor_session`): plpgsql, SECURITY
-- INVOKER, `search_path` pinned, EXECUTE for `service_role` only, reached
-- through `db/connection.py::rpc` / `db/async_connection.py::arpc`. There is
-- no new seam here; `rpc` already backs four functions.
--
-- WHY NO `NOT VALID` + GUARDED VALIDATION
--
-- That pattern (20261203101039) exists to add a RULE to a populated table
-- without failing on rows that predate it. This file adds no constraint and
-- no column, so there is nothing to validate and no existing row is looked
-- at. The orphan rows already out there are left exactly where they are: they
-- are inert, deleting a student's recorded answer is not something a
-- migration should decide, and `answered_at` on an abandoned attempt is still
-- a true record of what the student did.
--
-- WHY THE ENCRYPTED COLUMN IS SAFE
--
-- `quiz_responses.answer_text` is 🔒 (encrypt_json, bound to
-- `(attempt_id, question_index)` — `encryption.ENCRYPTED_COLUMNS`). This
-- function never copies it between rows: Python seals the value against the
-- row keys it is about to insert and passes the ciphertext in as a parameter,
-- so the AAD binding is the same as a direct PostgREST insert. Nothing here
-- reads, re-writes or moves a sealed value.
--
-- Idempotent: CREATE OR REPLACE plus guarded role statements.
--
-- Reverse (by hand, as the migration role) — services/quiz/attempts.py must be
-- put back on the plain insert first, or /answer 500s:
--   DROP FUNCTION IF EXISTS public.insert_quiz_response_if_attempt_open(
--       text, text, integer, integer, boolean, integer, real, text);

SET LOCAL lock_timeout = '5s';

-- Outcomes, which the caller maps to a status:
--
--   'inserted'  — the attempt was open under the lock and the row is written.
--   'not_found' — no such attempt (it was deleted under us): 404.
--   'completed' — already scored: 409, the same `_already_completed`.
--   'abandoned' — discarded or swept: 409, the same `_refuse_if_abandoned`.
--   'not_owner' — the attempt belongs to somebody else. Cannot happen through
--                 the route (it loads the attempt as the student first), but
--                 this function runs as `service_role` with RLS behind it, so
--                 the owner is checked HERE too rather than trusted. A guard
--                 that only exists one layer up is a guard that a second
--                 caller will not have.
--
-- A UNIQUE violation on (attempt_id, question_index) is NOT an outcome: it
-- propagates as 23505, which is how the concurrent-same-index race is already
-- arbitrated (`db.connection.is_unique_violation`).
CREATE OR REPLACE FUNCTION public.insert_quiz_response_if_attempt_open(
    p_attempt_id     TEXT,
    p_user_id        TEXT,
    p_question_index INTEGER,
    p_selected_index INTEGER,
    p_is_correct     BOOLEAN,
    p_time_ms        INTEGER,
    p_confidence     REAL,
    p_answer_text    TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    a public.quiz_attempts%ROWTYPE;
BEGIN
    -- FOR SHARE, not a bare SELECT. This is the whole point of the function:
    -- a concurrent `/abandon` or `/submit` UPDATE of this attempt blocks here
    -- until this transaction commits, and if it got there FIRST then READ
    -- COMMITTED re-reads the row version it wrote (EvalPlanQual), so the
    -- stamps tested below are the committed ones and the refusal is the right
    -- answer. A plain read would re-open the very window this file closes,
    -- one statement lower down.
    --
    -- SHARE, specifically, and NOT KEY SHARE. Both claim paths close an
    -- attempt with a plain UPDATE of `completed_at` / `abandoned_at` —
    -- non-key columns, so each takes a FOR NO KEY UPDATE row lock, not FOR
    -- UPDATE. Postgres's row-lock matrix has FOR KEY SHARE conflicting with
    -- FOR UPDATE *only*: against FOR NO KEY UPDATE it is compatible, so a
    -- KEY SHARE read here would let /abandon commit straight through the
    -- window and the INSERT below would still record a response on a closed
    -- attempt. FOR SHARE is the weakest mode that does conflict with FOR NO
    -- KEY UPDATE, so it is the weakest one that actually closes this race.
    --
    -- It still does not block another answer to a different question of the
    -- same attempt (two FOR SHARE readers are compatible, and two answers in
    -- flight is ordinary — a student with two tabs, a retry), nor contend
    -- with the `quiz_responses` → attempt foreign key check, which takes KEY
    -- SHARE and is compatible with SHARE.
    SELECT * INTO a
      FROM public.quiz_attempts q
     WHERE q.id = p_attempt_id
       FOR SHARE;

    IF NOT FOUND THEN
        RETURN 'not_found';
    END IF;
    IF a.user_id IS DISTINCT FROM p_user_id THEN
        RETURN 'not_owner';
    END IF;
    IF a.completed_at IS NOT NULL THEN
        RETURN 'completed';
    END IF;
    IF a.abandoned_at IS NOT NULL THEN
        RETURN 'abandoned';
    END IF;

    -- `answered_at` is left to its own DEFAULT now(), as the PostgREST insert
    -- left it: the recorded time is the time the row landed.
    INSERT INTO public.quiz_responses
        (attempt_id, question_index, selected_index, is_correct, time_ms,
         confidence, answer_text)
    VALUES
        (p_attempt_id, p_question_index, p_selected_index, p_is_correct,
         p_time_ms, p_confidence, p_answer_text);

    RETURN 'inserted';
END;
$$;

COMMENT ON FUNCTION public.insert_quiz_response_if_attempt_open(
    TEXT, TEXT, INTEGER, INTEGER, BOOLEAN, INTEGER, REAL, TEXT) IS
    '#597: record one quiz answer only while its attempt is open. The check '
    'and the INSERT are one locked sequence, which PostgREST cannot express. '
    'Service-role only; services/quiz/attempts.py::answer_question is the '
    'caller.';

-- Backend-only, same reasoning as claim_documents_for_indexing: Postgres
-- grants EXECUTE on a new function to PUBLIC, Supabase's default privileges
-- add anon and authenticated, and PostgREST exposes every public-schema
-- function at /rest/v1/rpc/<name>. The frontend ships the anon key, so
-- without this anyone holding it could write a graded response onto any
-- attempt id (the function checks the owner, but it does not check a session,
-- because it has none to check). Role statements are guarded: those roles are
-- Supabase's, a plain Postgres has none of them, and an unguarded REVOKE
-- naming one aborts the whole migration.
REVOKE ALL ON FUNCTION public.insert_quiz_response_if_attempt_open(
    TEXT, TEXT, INTEGER, INTEGER, BOOLEAN, INTEGER, REAL, TEXT) FROM PUBLIC;
DO $$
DECLARE
    r TEXT;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format(
                'REVOKE ALL ON FUNCTION public.insert_quiz_response_if_attempt_open('
                'TEXT, TEXT, INTEGER, INTEGER, BOOLEAN, INTEGER, REAL, TEXT) FROM %I',
                r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.insert_quiz_response_if_attempt_open(
            TEXT, TEXT, INTEGER, INTEGER, BOOLEAN, INTEGER, REAL, TEXT) TO service_role;
    END IF;
END $$;
