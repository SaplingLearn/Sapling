-- Schema hardening, documents: the columns the server decides stay the
-- server's (schema audit 2026-12, security finding M3).
--
-- Background. Whether an uploaded document's chunks join the class pool is
-- decided from what is stored on its `documents` row
-- (services/chunk_visibility.py::decide_visibility): the classifier's
-- `shareability` and `shareability_confidence`, the deterministic share
-- screen's `share_block_reason`, and the text itself (`extracted_text`). The
-- `index_*` columns are the indexing queue the sweeper claims from. Behind the
-- `db_user_scope` flag a request reaches PostgREST with a backend-minted token
-- (iss 'sapling-api', role `authenticated`), and under that token the audit's
-- probe got through: a student not enrolled in an offering inserted a
-- document into it with shareability 'course_material', confidence 1.0, no
-- block reason and index_status 'pending', and the sweeper (service role)
-- would have indexed it into that class. `authenticated` holds table-level
-- INSERT, UPDATE on shareability / shareability_confidence / extracted_text /
-- offering_id, and `documents_insert_own` checks the owner and the folder
-- only.
--
-- The code half (same release): the upload's insert runs as the service role
-- (services/documents/persistence.py::_persist_document), so nothing the
-- backend does under a student's token writes these columns any more. A
-- student's token still reads their documents and still makes the Library's
-- edits: rename, category, folder, move to another course, trash, restore,
-- delete.
--
-- What this file adds.
--
-- 1. A trigger, `trg_documents_server_columns` (BEFORE INSERT OR UPDATE, each
--    row), running `app_auth.guard_document_server_columns()`. It acts only
--    under a student's session, told the way `app_auth.effective_reader`
--    tells it: the session role PostgREST set for the request, or the token's
--    role claim, is `authenticated` or `anon`. The service role, the
--    migration role and direct SQL pass through untouched.
--
--    On INSERT under a student's session:
--      * shareability, shareability_confidence, share_block_reason,
--        index_leased_at, index_chunk_count and index_error are set to NULL,
--        index_status to 'pending' and index_attempts to 0, whatever the
--        statement said. A NULL shareability is private at index time, so the
--        row can only ever produce its owner's private chunks; 'pending' with
--        no attempts is what every new upload starts as.
--      * the row is refused (42501) unless the token's user is enrolled in
--        `offering_id` (`app_auth.enrolled_in_offering`). Both upload routes
--        and the queued worker resolve the offering through
--        `academics.require_course_enrollment`, which only answers an
--        offering the student is enrolled in, so no upload is refused by it.
--
--    On UPDATE under a student's session:
--      * a change to any of those eight columns, or to `extracted_text`, is
--        refused (42501). No code path under a student's token updates any
--        of them: the indexer, the sweeper, the re-index and the backfills
--        all run as the service role.
--      * a change of `offering_id` is refused (42501) unless the token's user
--        is enrolled in the new offering. The Library's "move to course"
--        resolves it the same way the upload does. A row whose offering does
--        not change is not checked, so a student who has left a course can
--        still rename, file, trash, restore and delete what they uploaded
--        to it.
--
-- 2. REVOKE UPDATE (shareability, shareability_confidence) from
--    `authenticated`. Nothing under a student's token has ever updated them.
--    (share_block_reason and the index_* columns were never in the UPDATE
--    grant; the trigger covers them in case a later grant adds one.)
--
-- Why a trigger and not a narrower INSERT grant. Deploy order is not
-- guaranteed, and the release before this one inserts the eight columns under
-- the student's token whenever `db_user_scope` is `enforce`. Replacing the
-- table-level INSERT grant with a column list would refuse every upload of
-- that release in that mode until the new code is out. The trigger does not
-- refuse the statement, it overrides the values. So, with this file applied:
--
--   * new code, any flag mode: the insert is the service role's, the trigger
--     does not act, shareability is stored as before.
--   * old code, flag `off` or `shadow` (the registry default is `off`;
--     staging is `shadow` at 0 %): the insert is the service role's too.
--     Nothing changes.
--   * old code, flag `enforce`: the upload succeeds, and the document is
--     stored with shareability NULL, so it is indexed PRIVATE even if the
--     classifier called it course material. It stays that way until
--     scripts/backfill_document_shareability.py is run (it picks up live rows
--     with shareability NULL). The second footer query counts those rows.
--     That is the only behaviour this file changes for released code, and it
--     fails closed.
--
-- New code before this file: it works in every mode. The insert already runs
-- as the service role; the student's token simply still holds what the audit
-- found until this file lands.
--
-- Once no release that inserts as the student is deployed anywhere, a later
-- migration can take INSERT on `documents` away from `authenticated`
-- altogether; the trigger then only guards UPDATE.
--
-- The column list here does not name `documents.flashcards`, which
-- 20261203211239 drops.
--
-- Existing rows: nothing here reads or rewrites them, so there is no rule an
-- existing row can break and nothing to skip. Locks: CREATE TRIGGER takes
-- SHARE ROW EXCLUSIVE on `documents` for an instant; lock_timeout bounds the
-- wait. One transaction (db/migrate.py).
--
-- Reverse:
--   DROP TRIGGER IF EXISTS trg_documents_server_columns ON public.documents;
--   DROP FUNCTION IF EXISTS app_auth.guard_document_server_columns();
--   GRANT UPDATE (shareability, shareability_confidence) ON public.documents TO authenticated;

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION app_auth.guard_document_server_columns() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_column text;
BEGIN
    -- Only a student's session is held to this (same test as
    -- app_auth.effective_reader). The service role, the migration role and
    -- direct SQL write what they are given.
    IF NOT (coalesce(current_setting('role', true), '') IN ('authenticated', 'anon')
            OR coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
               IN ('authenticated', 'anon')) THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        -- Overridden, not refused: the release before this one sends these
        -- under the student's token when db_user_scope is `enforce`.
        NEW.shareability := NULL;
        NEW.shareability_confidence := NULL;
        NEW.share_block_reason := NULL;
        NEW.index_status := 'pending';
        NEW.index_attempts := 0;
        NEW.index_leased_at := NULL;
        NEW.index_chunk_count := NULL;
        NEW.index_error := NULL;
        IF NEW.offering_id IS NOT NULL AND NOT app_auth.enrolled_in_offering(NEW.offering_id) THEN
            RAISE EXCEPTION 'not enrolled in the offering this document is uploaded to'
                USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    v_column := CASE
        WHEN NEW.shareability IS DISTINCT FROM OLD.shareability THEN 'shareability'
        WHEN NEW.shareability_confidence IS DISTINCT FROM OLD.shareability_confidence THEN 'shareability_confidence'
        WHEN NEW.share_block_reason IS DISTINCT FROM OLD.share_block_reason THEN 'share_block_reason'
        WHEN NEW.index_status IS DISTINCT FROM OLD.index_status THEN 'index_status'
        WHEN NEW.index_attempts IS DISTINCT FROM OLD.index_attempts THEN 'index_attempts'
        WHEN NEW.index_leased_at IS DISTINCT FROM OLD.index_leased_at THEN 'index_leased_at'
        WHEN NEW.index_chunk_count IS DISTINCT FROM OLD.index_chunk_count THEN 'index_chunk_count'
        WHEN NEW.index_error IS DISTINCT FROM OLD.index_error THEN 'index_error'
        WHEN NEW.extracted_text IS DISTINCT FROM OLD.extracted_text THEN 'extracted_text'
    END;
    IF v_column IS NOT NULL THEN
        RAISE EXCEPTION 'documents.% is set by the server', v_column USING ERRCODE = '42501';
    END IF;

    IF NEW.offering_id IS DISTINCT FROM OLD.offering_id
       AND NEW.offering_id IS NOT NULL
       AND NOT app_auth.enrolled_in_offering(NEW.offering_id) THEN
        RAISE EXCEPTION 'not enrolled in the offering this document is moved to'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION app_auth.guard_document_server_columns() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_documents_server_columns ON public.documents;
CREATE TRIGGER trg_documents_server_columns
    BEFORE INSERT OR UPDATE ON public.documents
    FOR EACH ROW EXECUTE FUNCTION app_auth.guard_document_server_columns();

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION app_auth.guard_document_server_columns() FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE UPDATE (shareability, shareability_confidence) ON public.documents FROM authenticated;
    END IF;
END $$;

-- Read-only checks (staging / production). Neither can fail this file; they
-- say what to expect after it.
--
-- 1. Documents filed under an offering their owner is not enrolled in. These
--    rows keep working (rename, file, trash, restore, delete are not checked);
--    the number is how many documents could not be moved BACK into their
--    current offering by their owner if they were moved out of it.
--   SELECT count(*) FROM documents d
--    WHERE NOT EXISTS (SELECT 1 FROM enrollments e
--                       WHERE e.user_id = d.user_id AND e.offering_id = d.offering_id);
--
-- 2. Live documents with no stored sharing decision. Run before and after the
--    deploy: growth between this file and the new release, on an environment
--    where db_user_scope is `enforce`, is the old release's uploads that this
--    trigger stored private (scripts/backfill_document_shareability.py
--    reclassifies them).
--   SELECT count(*) FROM documents WHERE shareability IS NULL AND deleted_at IS NULL;
--
-- 3. After applying: the trigger is there and the two UPDATE grants are gone.
--   SELECT count(*) FROM pg_trigger
--    WHERE tgrelid = 'public.documents'::regclass AND tgname = 'trg_documents_server_columns';
--   SELECT count(*) FROM information_schema.column_privileges
--    WHERE table_schema = 'public' AND table_name = 'documents' AND grantee = 'authenticated'
--      AND privilege_type = 'UPDATE' AND column_name IN ('shareability', 'shareability_confidence');
