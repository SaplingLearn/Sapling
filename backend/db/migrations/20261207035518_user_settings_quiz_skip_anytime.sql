-- Quiz v2, Settings > Quiz > "Hints and skip" (design handoff 6.5, 8).
-- FALSE (the default) is "Hints before skip": Skip unlocks after all three
-- hints on a question. TRUE is "Skip anytime". Read and written by
-- services/quiz_v2/prefs.py (GET/PATCH /api/quiz/v2/prefs); the skip endpoint
-- reads it too, so the lock is the server's and not only the button's.
-- user_settings already carries owner-only RLS policies (20261108094129),
-- which cover a new column without changes.
ALTER TABLE user_settings
    ADD COLUMN IF NOT EXISTS quiz_skip_anytime BOOLEAN NOT NULL DEFAULT FALSE;
