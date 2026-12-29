-- Retire the `jobs_queue` feature flag's rows (Trov ticket 199).
--
-- Flags are declared in code (backend/services/feature_flags.py::REGISTRY,
-- ADR 0029); these tables hold only their configuration, and a stored row
-- for a key the registry does not declare is never read (the admin flags API
-- also 404s on an unknown key, so nothing can edit it either).
--
--   jobs_queue   #116's switch that moved uploads, the first index, the
--                course-context refresh, the check-item chain and the
--                Gradescope sync onto the Postgres job queue. Off in every
--                environment and never turned on; production never ran a
--                worker. The queue was dropped on 2026-12-20 (owner
--                decision: not at that scale), and the key left the registry
--                in the same change as this file. Usually no row exists; one
--                does only where an admin saved the flag.
--
-- The rules go first (feature_flag_targets also cascades on the flag's key).
-- The key is unregistered, so no resolution changes. Running it again
-- deletes nothing.
SET LOCAL lock_timeout = '5s';

DELETE FROM public.feature_flag_targets WHERE flag_key = 'jobs_queue';
DELETE FROM public.feature_flags WHERE key = 'jobs_queue';
