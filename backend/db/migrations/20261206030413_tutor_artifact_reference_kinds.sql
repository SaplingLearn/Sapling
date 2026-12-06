-- The Tutor makes artifacts in the conversation (docs/design/tutor-artifacts-in-chat.md):
-- a deck of flashcards and a practice set join the four lesson kinds.
--
-- What this changes
-- -----------------
-- public.tutor_artifacts.kind may now also be 'flashcards' or 'practice'.
-- Such a row is a REFERENCE (models/tutor_artifact.py::FlashcardsRef /
-- PracticeRef): the deck's cards are `flashcards` rows and the practice set
-- is the quiz the pane runs on a concept; the row ties the thing to the
-- session that asked for it, so the session's artifacts list it after a
-- reload. `content` stays 🔒 JSON (the deck's topic and count, or the concept
-- ids and name); nothing else about the table changes.
--
-- The CHECK was declared inline by 20261130225430_tutor_artifacts.sql, so
-- Postgres named it `tutor_artifacts_kind_check`; it is dropped and re-added
-- under the same name.
--
-- Order: apply before the code that writes the new kinds. Old code reads a
-- row of a new kind as nothing (the pane's adapter drops an unknown kind).
--
-- Idempotent, touches no existing row (every stored kind is in the new list).
--
-- Reverse (by hand, as the migration role; first delete the reference rows):
--   DELETE FROM public.tutor_artifacts WHERE kind IN ('flashcards', 'practice');
--   ALTER TABLE public.tutor_artifacts DROP CONSTRAINT IF EXISTS tutor_artifacts_kind_check;
--   ALTER TABLE public.tutor_artifacts ADD CONSTRAINT tutor_artifacts_kind_check
--       CHECK (kind IN ('example', 'trace', 'diagram', 'sheet'));

ALTER TABLE public.tutor_artifacts DROP CONSTRAINT IF EXISTS tutor_artifacts_kind_check;
ALTER TABLE public.tutor_artifacts ADD CONSTRAINT tutor_artifacts_kind_check
    CHECK (kind IN ('example', 'trace', 'diagram', 'sheet', 'flashcards', 'practice'));

COMMENT ON TABLE public.tutor_artifacts IS
    'Artifacts the Tutor made for a student: lesson artifacts (worked example, step-through, diagram, cheat sheet) and references to a deck or practice set made in a chat. title/topic/content are encrypted (services/encryption.py).';
