-- Embedding cache (#1087 step 4): identical chunk text is embedded once.
--
-- What: `embedding_cache`, one row per (sha256 of the chunk's PLAINTEXT,
-- embedding model, output dimension, task type) holding the vector that
-- model returned for it. No text is stored: the key is a hash, the value a
-- vector. Plus the `embedding_cache` feature flag row, default off.
--
-- Why: indexing (services/document_indexing.py -> services/rag_service.py)
-- embeds every chunk of every upload with gemini-embedding-001 before the
-- content-addressed upsert into course_chunks. A course_chunks id hashes the
-- course code (and, for a private row, the uploader), so the same slides
-- uploaded in two courses, by an opted-out student, or re-uploaded into the
-- same course are embedded again every time; nothing reads the existing row
-- first. With the flag on, services/embedding_cache.py looks every chunk's
-- hash up here first and embeds only the misses.
--
-- Key: `task_type` is part of the key with `model` and `output_dim`, because
-- gemini-embedding-001 returns a different vector for the same text as a
-- RETRIEVAL_QUERY than as a RETRIEVAL_DOCUMENT. Only document embeddings are
-- cached today. A change of model or dimension never hits an old row.
--
-- Vector: VECTOR(768), the course_chunks.embedding type (0039). A later
-- dimension needs its own column or table; the CHECK keeps the stored
-- `output_dim` honest about the column's width. No ANN index: rows are only
-- ever read by exact key.
--
-- Who writes it: only shared-visibility indexing (rag_service). A private
-- chunk's text never gets a row, because this table has no owner and so the
-- account wipe and purge cannot find a row derived from one student's text.
--
-- Lookup: a plain PostgREST select (`text_sha256=in.(...)` plus the three key
-- filters, batched in Python), so no RPC and no new function.
--
-- Posture: service-only (RLS on, no policy, nothing for anon/authenticated).
-- Not a per-user table: no user_id, so the account wipe, purge and bundle do
-- not list it.
--
-- Reverse:
--   DROP TABLE IF EXISTS public.embedding_cache;
--   DELETE FROM public.feature_flag_targets WHERE flag_key = 'embedding_cache';
--   DELETE FROM public.feature_flags WHERE key = 'embedding_cache';

SET LOCAL lock_timeout = '5s';

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.embedding_cache (
    text_sha256  TEXT NOT NULL,
    model        TEXT NOT NULL,
    output_dim   INTEGER NOT NULL,
    task_type    TEXT NOT NULL,
    embedding    VECTOR(768) NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT embedding_cache_pkey PRIMARY KEY (text_sha256, model, output_dim, task_type),
    CONSTRAINT embedding_cache_sha256_hex CHECK (text_sha256 ~ '^[0-9a-f]{64}$'),
    CONSTRAINT embedding_cache_output_dim CHECK (output_dim = 768)
);

COMMENT ON TABLE public.embedding_cache IS
    'Chunk embeddings keyed by sha256(plaintext) + model + dim + task type; no text. Service-only (#1087).';

ALTER TABLE public.embedding_cache ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    r TEXT;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON TABLE public.embedding_cache FROM %I', r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.embedding_cache TO service_role;
    END IF;
END $$;

-- services/feature_flags.py REGISTRY: `embedding_cache`, default off. Off =
-- indexing embeds every chunk, exactly as before this file.
INSERT INTO public.feature_flags (key, default_variant)
VALUES ('embedding_cache', 'off')
ON CONFLICT (key) DO NOTHING;
