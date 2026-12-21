-- Retire the `db_user_scope` feature flag's stored rows (Trov #199).
--
-- Owner decision 2026-12-20: every request's PostgREST calls run as the
-- student under RLS, with the service role only where code opts out
-- (`service_scope()` / `@runs_as_service` / a service-marked route). The flag
-- and its `off` / `shadow` modes are gone from the code
-- (backend/db/scope.py), and the registry no longer declares the key, so a
-- stored row for it is never read (the admin flags API 404s on an unknown
-- key). This deletes those rows.
--
-- Nothing else depends on them. 20261203211919's section 5 guard read this
-- flag's stored configuration once, when that migration applied; it is not
-- re-run. The rules go first (feature_flag_targets also cascades on the
-- flag's key). Running it again deletes nothing.
SET LOCAL lock_timeout = '5s';

DELETE FROM public.feature_flag_targets WHERE flag_key = 'db_user_scope';
DELETE FROM public.feature_flags WHERE key = 'db_user_scope';
