-- Screenshots a student attaches to a tutor message (the learning loop's
-- composer). Code: backend/services/tutor_screenshots.py (the only reader and
-- writer of this table), services/loop/images.py, routes/learn_loop.py.
--
-- The convention this follows is Claude's own for images (docs/learning-loop/
-- screenshots.md): the bytes are a content block of the ONE turn that carries
-- them, and what persists into the session's memory is a TEXT record of the
-- image, never the bytes. So the row here is a reference plus a record:
--
--  * `storage_path` names the object in the private `tutor-screenshots`
--    bucket (service-role write, never a public URL). The bytes are read back
--    only to build the owning turn's image block and to serve the student
--    their own thumbnail.
--  * `note` is the record: a bounded transcription/description written by
--    `agents/screenshot_note.py` when the file is uploaded. Every turn AFTER
--    the owning one reads this instead of the pixels, exactly as a text
--    memory stands in for an image that is no longer in context.
--
-- `note` is 🔒 column-encrypted (CLAUDE.md): it is a verbatim transcription of
-- whatever the student photographed — a graded exam, a medical worksheet, a
-- page of their own notes — and is as sensitive as `documents.extracted_text`,
-- which is encrypted for the same reason.
--
-- Posture: service-only (RLS on, no policy, nothing for anon/authenticated),
-- like the mcp_* tables. Everything a student can reach goes through the
-- backend, which checks `user_id` on every read. Rows cascade with the user,
-- so the 30-day purge and a hard account delete take them; the bucket objects
-- are deleted by services/account_purge.py, which has the paths from here.
--
-- `messages.image_ids` mirrors `messages.document_ids` (ids only, plaintext):
-- the screenshots one stored user message carried, named back at transcript
-- read time off the student's own live rows, so a deleted screenshot simply
-- drops out of the transcript.
--
-- Rollback:
--   ALTER TABLE public.messages DROP COLUMN IF EXISTS image_ids;
--   DROP TABLE IF EXISTS public.tutor_screenshots;

SET LOCAL lock_timeout = '5s';

-- ── 1. The screenshots ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.tutor_screenshots (
    id            TEXT NOT NULL,
    user_id       TEXT NOT NULL,
    storage_path  TEXT NOT NULL,
    media_type    TEXT NOT NULL,
    width         INTEGER NOT NULL,
    height        INTEGER NOT NULL,
    byte_size     INTEGER NOT NULL,
    -- 🔒 the image's text record (agents/screenshot_note.py), or NULL when the
    -- note could not be written (the upload still stands: the turn that
    -- carries the image does not need it, only later turns do).
    note          TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- set the first time a turn carries this screenshot; an upload a student
    -- never sent stays NULL and is swept by the orphan sweep.
    used_at       TIMESTAMPTZ,
    deleted_at    TIMESTAMPTZ,
    CONSTRAINT tutor_screenshots_pkey PRIMARY KEY (id),
    CONSTRAINT tutor_screenshots_user_id_fkey FOREIGN KEY (user_id)
        REFERENCES public.users(id) ON DELETE CASCADE,
    -- The four types Claude accepts as an image block, and the only four the
    -- upload route stores (services/tutor_screenshots.py::MEDIA_TYPES).
    CONSTRAINT tutor_screenshots_media_type_check
        CHECK (media_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
    -- The long edge is normalised to 1568 px before the row is written, so a
    -- stored screenshot is always inside Claude's image bounds.
    CONSTRAINT tutor_screenshots_dimensions_check
        CHECK (width BETWEEN 1 AND 8000 AND height BETWEEN 1 AND 8000),
    CONSTRAINT tutor_screenshots_byte_size_check
        CHECK (byte_size BETWEEN 1 AND 5242880)
);

CREATE INDEX IF NOT EXISTS tutor_screenshots_user_id_idx
    ON public.tutor_screenshots (user_id, created_at DESC);
-- The orphan sweep: uploads no turn ever carried.
CREATE INDEX IF NOT EXISTS tutor_screenshots_unused_idx
    ON public.tutor_screenshots (created_at) WHERE used_at IS NULL AND deleted_at IS NULL;

COMMENT ON TABLE public.tutor_screenshots IS
    'A screenshot a student attached to a tutor message: the bucket path, and '
    'the text record later turns read instead of the pixels. Service-only.';

ALTER TABLE public.tutor_screenshots ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    r TEXT;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON TABLE public.tutor_screenshots FROM %I', r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.tutor_screenshots TO service_role;
    END IF;
END $$;

-- ── 2. The screenshots one message carried ──────────────────────────────────
-- No default and no rewrite: an existing message reads NULL, the same as a
-- message that carried no files reads NULL for document_ids.

ALTER TABLE public.messages
    ADD COLUMN IF NOT EXISTS image_ids TEXT[];

COMMENT ON COLUMN public.messages.image_ids IS
    'tutor_screenshots ids a student message carried (ids only, plaintext).';
