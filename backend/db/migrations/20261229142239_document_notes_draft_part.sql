-- How far Create Notes got, so writing that stopped part way can carry on.
--
-- What this adds
-- --------------
-- document_notes.draft_part: the part of the document (1, 2, ...) whose notes
--   were being written. NULL when the notes are complete, and for every row
--   that exists today. Set and cleared by services/documents/note_progress.py.
--
-- A number, not the student's writing, so it is not encrypted. The table's
-- own-row policies and grants (20261125065039_document_notes.sql) are
-- table-wide and cover it.
--
-- Idempotent (IF NOT EXISTS), additive, touches no existing row.
--
-- Reverse (by hand, as the migration role):
--   ALTER TABLE public.document_notes DROP COLUMN IF EXISTS draft_part;
-- (Unfinished notes stay as they are and read as finished.)

ALTER TABLE public.document_notes
    ADD COLUMN IF NOT EXISTS draft_part SMALLINT;

COMMENT ON COLUMN public.document_notes.draft_part IS
    'The part of the document Create Notes was writing from when it stopped. NULL when the notes are complete.';
