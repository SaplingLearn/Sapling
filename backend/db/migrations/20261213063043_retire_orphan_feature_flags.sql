-- Retire orphan feature flag rows (Trov ticket 189).
--
-- Flags are declared in code (backend/services/feature_flags.py::REGISTRY,
-- ADR 0029); these tables hold only their configuration, and a stored row
-- for a key the registry does not declare is never read (the admin flags API
-- also 404s on an unknown key, so nothing can edit it either). This deletes
-- the rows of keys that left the registry with no delete of their own:
--
--   realtime_rls               RLS step 2e's Realtime switch. Retired in code
--                              2026-11-09 and kept registered one release
--                              for older frontend bundles; deleted from the
--                              registry in the same change as this file.
--                              Stored default `on` on staging and prod.
--   quiz_v2                    Seeded `off` by 20261206200000_quiz_v2_flag.sql;
--                              quiz v2 shipped with no flag (owner, 2026-12-08)
--                              and the key was never registered on main.
--   mastery_xp, quiz_v2_jev,   Registered only on feature branches and
--   shell_frame,               removed before they merged ("no flag"
--   dashboard_stage,           commits), so a row exists only where an admin
--   tutor_conditional_context  saved one from a branch build. Usually none.
--
-- The rules go first (feature_flag_targets also cascades on the flag's key).
-- Every key here is unregistered, so no resolution changes. Running it again
-- deletes nothing.
SET LOCAL lock_timeout = '5s';

DELETE FROM public.feature_flag_targets WHERE flag_key IN (
    'realtime_rls',
    'quiz_v2',
    'mastery_xp',
    'quiz_v2_jev',
    'shell_frame',
    'dashboard_stage',
    'tutor_conditional_context'
);
DELETE FROM public.feature_flags WHERE key IN (
    'realtime_rls',
    'quiz_v2',
    'mastery_xp',
    'quiz_v2_jev',
    'shell_frame',
    'dashboard_stage',
    'tutor_conditional_context'
);
