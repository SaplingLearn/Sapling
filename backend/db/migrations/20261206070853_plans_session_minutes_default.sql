-- Tutor plans: New plan no longer asks "How long each" (owner, 2026-12-06).
-- The app stops writing and reading plans.session_minutes; the column stays
-- (migrations are append-only and existing rows keep their value), so a new
-- row takes this default: 30, the old choice's default and the split's fixed
-- capacity (learning/params.py PLAN_SESSION_CAPACITY_MIN).
ALTER TABLE public.plans ALTER COLUMN session_minutes SET DEFAULT 30;
