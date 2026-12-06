-- The Tutor makes study guides in the conversation, through the Study guide
-- section's own maker (the owner's "Tutor artifacts: what goes where",
-- 2026-12-06, phase 2).
--
-- What this changes
-- -----------------
-- public.tutor_artifacts.kind may now also be 'guide'. Such a row is a
-- REFERENCE (models/tutor_artifact.py::GuideRef): the guide itself is a
-- normal `study_guides` row, made by services/study_guides (its create, its
-- hourly limits, and its generation run and claim when the reader opens it),
-- which the Study page lists like any other. The row only ties the guide to
-- the session that asked for it, so the session's artifacts list it after a
-- reload. `content` stays 🔒 JSON (the guide's id); nothing else about the
-- table changes.
--
-- Order: apply before the code that writes the new kind. Old code reads a row
-- of a new kind as nothing (the pane's adapter drops an unknown kind).
--
-- Idempotent, touches no existing row (every stored kind is in the new list).
--
-- Reverse (by hand, as the migration role; first delete the reference rows,
-- which leaves the guides themselves in Study):
--   DELETE FROM public.tutor_artifacts WHERE kind = 'guide';
--   ALTER TABLE public.tutor_artifacts DROP CONSTRAINT IF EXISTS tutor_artifacts_kind_check;
--   ALTER TABLE public.tutor_artifacts ADD CONSTRAINT tutor_artifacts_kind_check
--       CHECK (kind IN ('example', 'trace', 'diagram', 'sheet', 'flashcards', 'practice'));

ALTER TABLE public.tutor_artifacts DROP CONSTRAINT IF EXISTS tutor_artifacts_kind_check;
ALTER TABLE public.tutor_artifacts ADD CONSTRAINT tutor_artifacts_kind_check
    CHECK (kind IN ('example', 'trace', 'diagram', 'sheet', 'flashcards', 'practice', 'guide'));

COMMENT ON TABLE public.tutor_artifacts IS
    'Artifacts the Tutor made for a student: lesson artifacts (worked example, step-through, diagram, cheat sheet) and references to a deck, practice set or study guide made in a chat. title/topic/content are encrypted (services/encryption.py).';
