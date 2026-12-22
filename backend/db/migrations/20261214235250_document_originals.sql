-- Document originals, core (#1087): keep the file a student uploaded, once
-- per school, in Cloudflare R2, and link each document to it.
--
-- Background. An upload's bytes are staged encrypted in
-- document_uploads.file_data and cleared at a terminal stage; the inline path
-- never keeps them. No original survives, so a student cannot open their file
-- again and nothing can be re-read later (better OCR, a new chunker). With
-- the `document_originals` flag on for the uploader, the backend now hashes
-- the bytes (sha256 of the exact bytes), encrypts them in the app
-- (services/encryption.py, bound to the object's key) and puts them to R2
-- under `originals/{school_scope}/{sha256}`, once per school. A second upload
-- of the same bytes in the same school writes no object and reuses the first
-- document's extracted text (decrypted and re-sealed in Python for the new
-- row, never copied by SQL). Code: services/blob_store.py (the R2 adapter),
-- services/documents/originals.py (the only reader and writer of the two
-- tables below), services/documents/intake.py (the upload's use of it).
--
-- What this file adds.
--
-- 1. document_blobs: one row per stored object, keyed (school_scope, sha256).
--    `school_scope` is the school of the document's course
--    (documents.offering_id -> course_offerings.course_id -> courses.school_id),
--    or the literal 'none' for a course with no school: those share one
--    scope, as they share the schoolless chunk pool (a course with no school
--    reads only that pool). Dedupe never crosses a school. A row exists only
--    after its object was written, so "the row is there" means "the object
--    is there". No user_id: an object is shared by every document in the
--    school that has the same bytes, so it is not any one student's row (the
--    account wipe, purge and bundle do not name it; the GC sweeper removes an
--    object once no live document links it, a later change).
-- 2. document_blob_blocks: sha256 values refused at upload (a takedown,
--    written by the admin takedown tool, a later change). Global: a takedown
--    holds in every school. `created_by` is the acting admin's user id or
--    'system'; like admin_audit_log, a record of a takedown outlives the
--    admin who made it.
-- 3. documents.blob_sha256: nullable, the sha256 of the original this
--    document was uploaded as (no foreign key: the blob's key also needs the
--    school, which the document reaches through its offering). NULL for
--    every existing row, for every upload while the flag is off, and for
--    documents copied in by the account bundle (objects do not travel
--    between environments). A partial index serves the two lookups by hash:
--    the upload's "a document in this school already has this text" and the
--    sweeper's "is any live document still linked".
-- 4. app_auth.guard_document_server_columns(): blob_sha256 is server-decided,
--    so it joins the columns a student's token cannot write. The function is
--    20261203211425's, unchanged except for blob_sha256 in the INSERT reset
--    and in the UPDATE refusal. Column INSERT/UPDATE on it is revoked from
--    authenticated as well (a no-op where it was never granted).
-- 5. The `document_originals` feature flag, default off.
--
-- Posture: both tables are service-only (RLS on, no policy, nothing for
-- anon/authenticated, service_role full).
--
-- Existing rows: the column is new and nullable (no rewrite, nothing to
-- check); the tables are new. Locks: ALTER TABLE ... ADD COLUMN and CREATE
-- TRIGGER take a brief lock on documents; lock_timeout bounds the wait. The
-- index is built in this transaction (no CONCURRENTLY in db/migrate.py); it
-- covers only non-NULL values, so it is empty when built. Idempotent: every
-- statement is IF NOT EXISTS / OR REPLACE / ON CONFLICT DO NOTHING.
--
-- Reverse:
--   (re-apply 20261203211425's CREATE OR REPLACE of app_auth.guard_document_server_columns)
--   DROP INDEX IF EXISTS public.documents_blob_sha256_idx;
--   ALTER TABLE public.documents DROP COLUMN IF EXISTS blob_sha256;
--   DROP TABLE IF EXISTS public.document_blob_blocks, public.document_blobs;
--   DELETE FROM public.feature_flags WHERE key = 'document_originals';
--   (and empty the R2 bucket's originals/ prefix if nothing else will read it)

SET LOCAL lock_timeout = '5s';

-- ── 1. document_blobs ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.document_blobs (
    school_scope  TEXT NOT NULL,
    sha256        TEXT NOT NULL,
    byte_size     BIGINT NOT NULL,
    mime_type     TEXT NOT NULL,
    storage_key   TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT document_blobs_pkey PRIMARY KEY (school_scope, sha256),
    CONSTRAINT document_blobs_storage_key_key UNIQUE (storage_key),
    CONSTRAINT document_blobs_sha256_shape CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    CONSTRAINT document_blobs_school_scope_shape
        CHECK (char_length(school_scope) BETWEEN 1 AND 200 AND position('/' IN school_scope) = 0),
    CONSTRAINT document_blobs_byte_size_check CHECK (byte_size >= 0),
    CONSTRAINT document_blobs_mime_type_length CHECK (char_length(mime_type) BETWEEN 1 AND 255),
    CONSTRAINT document_blobs_storage_key_shape
        CHECK (storage_key = 'originals/' || school_scope || '/' || sha256)
);

-- A takedown is by hash, across every school.
CREATE INDEX IF NOT EXISTS document_blobs_sha256_idx ON public.document_blobs (sha256);

COMMENT ON TABLE public.document_blobs IS
    'Encrypted document originals in R2, one per (school scope, sha256). Service-only.';

-- ── 2. document_blob_blocks ─────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.document_blob_blocks (
    sha256      TEXT NOT NULL,
    reason      TEXT NOT NULL,
    created_by  TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT document_blob_blocks_pkey PRIMARY KEY (sha256),
    CONSTRAINT document_blob_blocks_sha256_shape CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    CONSTRAINT document_blob_blocks_reason_length CHECK (char_length(reason) BETWEEN 1 AND 2000),
    CONSTRAINT document_blob_blocks_created_by_length CHECK (char_length(created_by) BETWEEN 1 AND 200)
);

COMMENT ON TABLE public.document_blob_blocks IS
    'Upload blocklist by sha256 (takedowns), global. Service-only.';

ALTER TABLE public.document_blobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_blob_blocks ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    t TEXT;
    r TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['document_blobs', 'document_blob_blocks'] LOOP
        FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
                EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t, r);
            END IF;
        END LOOP;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
            EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
        END IF;
    END LOOP;
END $$;

-- ── 3. documents.blob_sha256 ────────────────────────────────────────────────

ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS blob_sha256 TEXT;

-- New and NULL everywhere, so it is added valid: no existing row can break it.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = 'public.documents'::regclass
                      AND conname = 'documents_blob_sha256_shape') THEN
        ALTER TABLE public.documents ADD CONSTRAINT documents_blob_sha256_shape
            CHECK (blob_sha256 IS NULL OR blob_sha256 ~ '^[0-9a-f]{64}$');
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS documents_blob_sha256_idx
    ON public.documents (blob_sha256) WHERE blob_sha256 IS NOT NULL;

COMMENT ON COLUMN public.documents.blob_sha256 IS
    'sha256 of the uploaded original (document_blobs, in the school of the document''s course). Server-decided.';

-- ── 4. blob_sha256 is the server's ──────────────────────────────────────────
-- 20261203211425's function with blob_sha256 added to the INSERT reset and
-- the UPDATE refusal; nothing else changes.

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
        NEW.blob_sha256 := NULL;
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
        WHEN NEW.blob_sha256 IS DISTINCT FROM OLD.blob_sha256 THEN 'blob_sha256'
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

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION app_auth.guard_document_server_columns() FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE INSERT (blob_sha256), UPDATE (blob_sha256) ON public.documents FROM authenticated;
    END IF;
END $$;

-- The trigger itself (20261203211425) already runs this function; it is not
-- re-created here.

-- ── 5. The feature flag ─────────────────────────────────────────────────────
-- services/feature_flags.py REGISTRY: `document_originals`, default off.
INSERT INTO public.feature_flags (key, default_variant)
VALUES ('document_originals', 'off')
ON CONFLICT (key) DO NOTHING;

-- Footer checks (read-only):
--   SELECT count(*) FROM public.documents WHERE blob_sha256 IS NOT NULL;   -- 0 after this file
--   SELECT count(*) FROM public.document_blobs;                            -- 0 after this file
--   SELECT relrowsecurity FROM pg_class WHERE oid IN
--       ('public.document_blobs'::regclass, 'public.document_blob_blocks'::regclass);  -- both true
