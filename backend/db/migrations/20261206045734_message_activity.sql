-- The Tutor's activity trail (docs/design/tutor-activity-trail.md): what the
-- tutor did while it answered a turn — read course passages, searched the
-- student's files, checked their mastery, made an artifact, thought — kept
-- with the reply it belongs to, so the rows above that reply are still there
-- after a reload.
--
-- public.messages.activity_json: the trail of one assistant row, a JSON list
--   of rows (services/tutor_activity.py). 🔒 encrypted JSON
--   (services/encryption.py::ENCRYPTED_COLUMNS, bound to the message's own
--   id): it names the student's documents and may hold the model's reasoning.
--   NULL on every row a turn wrote without doing anything (and on every row
--   written before this migration).
--
-- Additive: a nullable column, no default, no backfill. It rides the
-- messages row everywhere the row goes (the account wipe and purge delete
-- messages; the account bundle copies every column and re-seals the 🔒 ones).
--
-- Reverse (by hand, as the migration role):
--   ALTER TABLE public.messages DROP COLUMN IF EXISTS activity_json;

ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS activity_json TEXT;

COMMENT ON COLUMN public.messages.activity_json IS
    'Encrypted JSON: the tutor''s activity trail for this reply (services/tutor_activity.py); NULL when the turn did nothing.';
