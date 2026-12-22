-- The hourly tutor-screenshot orphan sweep
-- (backend/services/tutor_screenshot_sweeper.py) is ON by default: the upload
-- is eager, so a screenshot a student pasted and then removed, or never sent,
-- leaves a row and a bucket object behind, and without the sweep that storage
-- only grows. `used_at` is what tells a sent upload from an abandoned one; the
-- read is the partial index `tutor_screenshots_unused_idx` the table was
-- created with.
--
-- It deletes bucket objects every pass, so it has a switch of its own: admins
-- switch it off at /api/admin/flags; SAPLING_FLAG_SCREENSHOT_SWEEP=off
-- overrides it from the environment. What it can reach is only uploads NO TURN
-- EVER CARRIED — a screenshot a student sent is part of a transcript and is
-- deleted by the account wipe, never by this.
INSERT INTO feature_flags (key, default_variant) VALUES ('screenshot_sweep', 'on')
ON CONFLICT (key) DO NOTHING;
