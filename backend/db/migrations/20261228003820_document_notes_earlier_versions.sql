-- The notes a Regenerate replaced, kept so the student can go back to them.
--
-- What this adds
-- --------------
-- document_notes.earlier_versions 🔒: a JSON list of {title, content, at},
--   the notes that were on the page before each Regenerate. NULL until the
--   first one. Written and read by services/documents/note_versions.py, which
--   caps how many are kept; the client is only ever told whether there are any.
--
-- It holds the student's own writing, so it is AES-GCM encrypted and bound to
-- document_id like title and content (services/encryption.py). TEXT, because
-- what is stored is ciphertext. The table's own-row policies and grants
-- (20261125065039_document_notes.sql) are table-wide and cover it.
--
-- Idempotent (IF NOT EXISTS), additive, touches no existing row.
--
-- Reverse (by hand, as the migration role):
--   ALTER TABLE public.document_notes DROP COLUMN IF EXISTS earlier_versions;
-- (The earlier versions are lost; the notes on the page are not.)

ALTER TABLE public.document_notes
    ADD COLUMN IF NOT EXISTS earlier_versions TEXT;  -- 🔒 AES-GCM (JSON)

COMMENT ON COLUMN public.document_notes.earlier_versions IS
    'The notes each Regenerate replaced, newest last. AES-GCM encrypted JSON (study content the student wrote).';
