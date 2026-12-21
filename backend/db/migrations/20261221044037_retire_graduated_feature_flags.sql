-- Retire the feature flags graduated or deleted by Trov ticket 199.
--
-- Owner decision 2026-12-20: ship the happy path; a flag stays only as a real
-- product or operations switch. Each key below left
-- backend/services/feature_flag_registry.py::REGISTRY in the same change as
-- this file, so its stored rows are never read again (the admin flags API
-- 404s on an unknown key, too). Shipped = the feature is always on and its
-- off path is deleted; deleted = the feature is gone with its flag.
--
--   async_db_client            shipped: async handlers always use the native
--                              async client inside a request.
--   stateless_rate_limit       shipped: rate-limit windows always live in
--                              Postgres (memory is the DB-down fallback).
--   stateless_locks            shipped: the per-process locks always take a
--                              Postgres lease too (fail open to the
--                              in-process lock).
--   stateless_tutor_sessions   shipped: pending tutor sessions and their
--                              tombstones always live in
--                              tutor_pending_sessions.
--   mcp_connect                shipped: the Sapling MCP (Claude connector)
--                              is open to every student.
--   rag_term_preference        shipped: retrieval always serves the
--                              reader's own term first.
--   embedding_cache            shipped: real-mode indexing always embeds
--                              identical chunk text once (seeded off by
--                              20261214234902_embedding_cache.sql).
--   document_originals         shipped: an upload's original is kept
--                              wherever the object store (ORIGINALS_R2_*)
--                              is configured (seeded off by
--                              20261214235250_document_originals.sql).
--   decision_router            deleted: the observe-only tutor router on the
--                              decision seam (services/decisions.py stays).
--   feedback_pulse             deleted: the site-wide "What's clicking?"
--                              pulse (the end-of-session prompt stays).
--   check_item_corroborated_keys
--                              deleted: the two-source key rule for check
--                              items. Its `key_uncorroborated` code no
--                              longer holds an item; the flag was off in
--                              prod, so no stored item should carry it.
--
-- The rules go first (feature_flag_targets also cascades on the flag's key).
-- Every key here is unregistered, so no resolution changes. Running it again
-- deletes nothing.
SET LOCAL lock_timeout = '5s';

DELETE FROM public.feature_flag_targets WHERE flag_key IN (
    'async_db_client',
    'stateless_rate_limit',
    'stateless_locks',
    'stateless_tutor_sessions',
    'mcp_connect',
    'rag_term_preference',
    'embedding_cache',
    'document_originals',
    'decision_router',
    'feedback_pulse',
    'check_item_corroborated_keys'
);
DELETE FROM public.feature_flags WHERE key IN (
    'async_db_client',
    'stateless_rate_limit',
    'stateless_locks',
    'stateless_tutor_sessions',
    'mcp_connect',
    'rag_term_preference',
    'embedding_cache',
    'document_originals',
    'decision_router',
    'feedback_pulse',
    'check_item_corroborated_keys'
);
