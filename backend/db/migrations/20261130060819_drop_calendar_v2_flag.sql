-- The redesigned calendar is the calendar now: its flag (`calendar_v2`) left
-- the registry (backend/services/feature_flags.py) with the old calendar's
-- code. A stored row for an unregistered key is never read, so this only
-- clears what an admin may have saved while the redesign was being rolled
-- out. Its per-user and per-role rules go with it (feature_flag_targets
-- cascades on the flag's key). Running it again deletes nothing.
DELETE FROM feature_flags WHERE key = 'calendar_v2';
