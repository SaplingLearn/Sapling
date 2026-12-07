-- #685: the daily PostHog erasure reconciliation
-- (backend/services/account_purge_sweeper.py::reconcile_posthog_erasures) is ON
-- by default: it finishes an erasure that PostHog ingestion lag, or the SDK's
-- retry backoff during a /batch outage, undid after the account delete's own
-- two passes. It issues third-party person deletes every pass, so it has a
-- switch of its own: admins switch it off at /api/admin/flags;
-- SAPLING_FLAG_POSTHOG_ERASURE_SWEEP=off overrides it from the environment.
INSERT INTO feature_flags (key, default_variant) VALUES ('posthog_erasure_sweep', 'on')
ON CONFLICT (key) DO NOTHING;
