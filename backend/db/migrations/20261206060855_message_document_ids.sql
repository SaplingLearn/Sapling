-- The Library files a student attached to a tutor message (the composer's
-- "+", services/tutor_attachments.py), kept with that message so the file
-- chips under it are still there after a reload.
--
-- public.messages.document_ids: the ids of the student's own documents the
--   user row carried, in the order attached (at most five, the request
--   bound). Plaintext: ids only. The file names are read off `documents` at
--   read time (the student's own live documents), so nothing sensitive is
--   stored here and a file deleted since simply drops out. NULL on every row
--   that carried none (and on every row written before this migration).
--
-- Additive: a nullable column, no default, no backfill. It rides the
-- messages row everywhere the row goes (the account wipe and purge delete
-- messages; the account bundle copies every column, and document ids are
-- preserved by the bundle, so the ids still name the copied documents).
--
-- Reverse (by hand, as the migration role):
--   ALTER TABLE public.messages DROP COLUMN IF EXISTS document_ids;

ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS document_ids TEXT[];

COMMENT ON COLUMN public.messages.document_ids IS
    'Ids of the student''s own documents this user message carried (services/tutor_attachments.py); NULL when none.';
