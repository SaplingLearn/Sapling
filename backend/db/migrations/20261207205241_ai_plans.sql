-- AI plans: Free / Plus / Pro tiers with a daily USD limit, a per-user tier
-- and limit override, and the reads behind the AI-plan admin and the
-- student's Settings card (owner decision 2026-12-07: "per user AI cost
-- tracking, a way to tweak the limit per user, a simple user tier system";
-- limits in USD per UTC day, tiers Free / Plus / Pro, tiers set the AI limit
-- only).
--
-- What this adds
-- --------------
-- public.ai_tiers: the three tiers, one row each, seeded below. `slug` is
-- fixed (free | plus | pro); an admin edits the display `name` and the
-- `daily_usd_limit` from /api/admin/llm/tiers. daily_usd_limit NULL =
-- unlimited, 0 = no AI work at all. The plan's limit is enforced twice:
-- always by services/ai_budget.py, as the learning loop's daily $ cap (it
-- calls ai_plan_resolve), and for every feature by services/llm_budget.py
-- while the `llm_budget` flag is on (it calls llm_spend_status).
--
-- public.user_ai_plans: at most one row per student. No row = the Free tier
-- with its limit. `tier` names the student's tier; `limit_mode` says which
-- limit applies to them:
--   'tier'      the tier's limit (daily_usd_limit must be NULL)
--   'custom'    daily_usd_limit, whatever the tier says
--   'unlimited' no limit, whatever the tier says
-- Admin-set account configuration, like user_roles: the admin wipe keeps it
-- (services/account_wipe.py KEPT_PER_USER), the 30-day purge deletes it
-- (services/account_purge.py PURGE_DELETES), the account copy never moves it.
--
-- public.ai_plan_resolve(p_user_id) -> jsonb
--   {tier, tier_name, limit_mode, limit_usd, source}: the ONE resolution rule
--   (custom / unlimited override -> the student's tier -> the Free tier ->
--   the built-in Free limit, source 'tier:free:builtin', so a missing tier row
--   never reads as "unlimited"). Both functions below go through it.
--
-- public.llm_spend_status(p_user_id) -> jsonb
--   ai_plan_resolve(...) plus {user_id, used_usd, calls, window_start,
--   reset_at}: today's (UTC) SUM(llm_usage.cost_usd) for the student, in one
--   round trip over idx_llm_usage_user_created. services/llm_budget.py calls it
--   before the first model request of an agent run while the `llm_budget`
--   flag is on; the Settings card and the admin read it too. It replaces
--   llm_budget_status (daily TOKENS, 20261108213311) as the gate's read; that
--   function and the llm_budgets table stay until a later migration drops
--   them, so a backend still on the old code keeps working through a deploy.
--
-- public.llm_user_spend(p_user_id, p_days) -> jsonb
--   One student's spend: a zero-filled UTC-day series over the last p_days
--   (1..90, today included), the same window grouped by feature and by model,
--   its totals, the UTC month to date and all time.
--
-- public.llm_top_spenders(p_days, p_limit) -> jsonb
--   The students who spent the most over the last p_days UTC days (1 = today),
--   each with ai_plan_resolve(...). Admin only.
--
-- Every function: STABLE, search_path pinned to '', EXECUTE for service_role
-- only (llm_usage / the two new tables are service-only, RLS bucket E).
--
-- Idempotent (IF NOT EXISTS / OR REPLACE / ON CONFLICT DO NOTHING / guarded DO
-- blocks), additive, and touches no existing row.
--
-- Reverse (by hand, as the migration role). Turn `llm_budget` off first
-- (SAPLING_FLAG_LLM_BUDGET=off) and deploy the previous backend, then:
--   DROP FUNCTION IF EXISTS public.llm_top_spenders(integer, integer);
--   DROP FUNCTION IF EXISTS public.llm_user_spend(text, integer);
--   DROP FUNCTION IF EXISTS public.llm_spend_status(text);
--   DROP FUNCTION IF EXISTS public.ai_plan_resolve(text);
--   DROP TABLE IF EXISTS public.user_ai_plans;  -- admin config only; no study data
--   DROP TABLE IF EXISTS public.ai_tiers;

SET LOCAL lock_timeout = '5s';

-- ── ai_tiers ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.ai_tiers (
    slug            TEXT NOT NULL,
    name            TEXT NOT NULL,
    daily_usd_limit NUMERIC(12,4),
    position        SMALLINT NOT NULL DEFAULT 0,
    updated_by      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ai_tiers_pkey PRIMARY KEY (slug),
    CONSTRAINT ai_tiers_slug_check CHECK (slug IN ('free', 'plus', 'pro')),
    CONSTRAINT ai_tiers_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 40),
    CONSTRAINT ai_tiers_limit_check CHECK (daily_usd_limit IS NULL OR daily_usd_limit >= 0)
);

COMMENT ON TABLE public.ai_tiers IS
    'AI plan tiers (free / plus / pro): the daily USD limit each gives. Edited at /api/admin/llm/tiers; always the learning loop''s daily $ cap (services/ai_budget.py), every feature''s while the llm_budget flag is on. Service-only.';
COMMENT ON COLUMN public.ai_tiers.daily_usd_limit IS
    'USD of llm_usage.cost_usd per UTC day. NULL = unlimited, 0 = no AI work.';

-- Free is the learning loop's owner-approved $0.20 a day (the default of
-- config.STUDENT_DAILY_BUDGET_USD), so no student's caps move when plans
-- ship; Plus and Pro scale it. A Sonnet tutor turn with RAG and a tool loop
-- is a few US cents, a Haiku quiz well under one. Tune them from the admin;
-- a re-run never overwrites a value an admin set.
INSERT INTO public.ai_tiers (slug, name, daily_usd_limit, position) VALUES
    ('free', 'Free', 0.2000, 1),
    ('plus', 'Plus', 0.5000, 2),
    ('pro',  'Pro',  1.5000, 3)
ON CONFLICT (slug) DO NOTHING;

-- ── user_ai_plans ───────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.user_ai_plans (
    user_id         TEXT NOT NULL,
    tier            TEXT NOT NULL DEFAULT 'free',
    limit_mode      TEXT NOT NULL DEFAULT 'tier',
    daily_usd_limit NUMERIC(12,4),
    note            TEXT,
    updated_by      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT user_ai_plans_pkey PRIMARY KEY (user_id),
    CONSTRAINT user_ai_plans_user_fkey FOREIGN KEY (user_id)
        REFERENCES public.users (id) ON DELETE CASCADE,
    CONSTRAINT user_ai_plans_tier_fkey FOREIGN KEY (tier)
        REFERENCES public.ai_tiers (slug),
    CONSTRAINT user_ai_plans_mode_check CHECK (limit_mode IN ('tier', 'custom', 'unlimited')),
    CONSTRAINT user_ai_plans_custom_check CHECK ((limit_mode = 'custom') = (daily_usd_limit IS NOT NULL)),
    CONSTRAINT user_ai_plans_limit_check CHECK (daily_usd_limit IS NULL OR daily_usd_limit >= 0),
    CONSTRAINT user_ai_plans_note_check CHECK (note IS NULL OR char_length(note) <= 500)
);

COMMENT ON TABLE public.user_ai_plans IS
    'A student''s AI plan: tier (ai_tiers) and limit override (tier | custom | unlimited). No row = Free, tier limit. Service-only.';

CREATE INDEX IF NOT EXISTS idx_user_ai_plans_tier ON public.user_ai_plans (tier);

DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['ai_tiers', 'user_ai_plans'] LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_trigger
             WHERE tgname = 'trg_' || t || '_updated_at'
               AND tgrelid = ('public.' || t)::regclass
        ) THEN
            EXECUTE format(
                'CREATE TRIGGER %I BEFORE UPDATE ON public.%I '
                'FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
                'trg_' || t || '_updated_at', t);
        END IF;
    END LOOP;
END $$;

-- ── access: service-only ────────────────────────────────────────────────────

ALTER TABLE public.ai_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_ai_plans ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    t TEXT;
    r TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['ai_tiers', 'user_ai_plans'] LOOP
        FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
                EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t, r);
            END IF;
        END LOOP;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
            EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
        END IF;
    END LOOP;
END $$;

-- ── ai_plan_resolve ─────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.ai_plan_resolve(p_user_id TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    WITH plan AS (
        SELECT p.tier, p.limit_mode, p.daily_usd_limit
          FROM public.user_ai_plans p
         WHERE p.user_id = p_user_id
    ),
    tier AS (
        SELECT t.slug, t.name, t.daily_usd_limit
          FROM public.ai_tiers t
         WHERE t.slug = COALESCE((SELECT plan.tier FROM plan), 'free')
    ),
    candidates AS (
        SELECT plan.daily_usd_limit AS limit_usd, 'user'::text AS source, 1 AS rank
          FROM plan WHERE plan.limit_mode = 'custom'
        UNION ALL
        SELECT NULL::numeric, 'user', 1
          FROM plan WHERE plan.limit_mode = 'unlimited'
        UNION ALL
        SELECT tier.daily_usd_limit, 'tier:' || tier.slug, 2
          FROM tier
        UNION ALL
        -- No tier row (a truncated test database): the seeded Free limit
        -- still applies. Keep in step with the INSERT above and
        -- services/llm_budget.py BUILTIN_FREE_USD.
        SELECT 0.2000::numeric, 'tier:free:builtin', 3
    ),
    chosen AS (
        SELECT c.limit_usd, c.source FROM candidates c ORDER BY c.rank LIMIT 1
    )
    SELECT jsonb_build_object(
        'tier',       COALESCE((SELECT tier.slug FROM tier), (SELECT plan.tier FROM plan), 'free'),
        'tier_name',  COALESCE((SELECT tier.name FROM tier), 'Free'),
        'limit_mode', COALESCE((SELECT plan.limit_mode FROM plan), 'tier'),
        'limit_usd',  (SELECT chosen.limit_usd FROM chosen),
        'source',     (SELECT chosen.source FROM chosen)
    );
$$;

-- ── llm_spend_status ────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.llm_spend_status(p_user_id TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    WITH day AS (
        SELECT date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS start
    ),
    used AS (
        SELECT COALESCE(SUM(u.cost_usd), 0)::numeric AS usd, COUNT(*) AS calls
          FROM public.llm_usage u, day
         WHERE u.user_id = p_user_id
           AND u.created_at >= day.start
    )
    SELECT public.ai_plan_resolve(p_user_id) || jsonb_build_object(
        'user_id',      p_user_id,
        'used_usd',     round((SELECT used.usd FROM used), 6),
        'calls',        (SELECT used.calls FROM used),
        'window_start', (SELECT day.start FROM day),
        'reset_at',     (SELECT day.start FROM day) + interval '1 day'
    );
$$;

-- ── llm_user_spend ──────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.llm_user_spend(p_user_id TEXT, p_days INTEGER)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    WITH bounds AS (
        SELECT LEAST(GREATEST(COALESCE(p_days, 30), 1), 90) AS days,
               date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS today
    ),
    win AS (
        SELECT b.days,
               b.today - make_interval(days => b.days - 1) AS from_ts,
               b.today + interval '1 day' AS to_ts,
               date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS month_start
          FROM bounds b
    ),
    usage_rows AS (
        SELECT u.feature, u.model, u.total_tokens, COALESCE(u.cost_usd, 0) AS usd,
               (u.created_at AT TIME ZONE 'UTC')::date AS day
          FROM public.llm_usage u, win
         WHERE u.user_id = p_user_id
           AND u.created_at >= win.from_ts
           AND u.created_at < win.to_ts
    ),
    days AS (
        SELECT (win.from_ts AT TIME ZONE 'UTC')::date + g AS day
          FROM win, generate_series(0, win.days - 1) AS g
    ),
    per_day AS (
        SELECT d.day,
               COALESCE(SUM(r.usd), 0) AS usd,
               COALESCE(SUM(r.total_tokens), 0) AS tokens,
               COUNT(r.day) AS calls
          FROM days d
          LEFT JOIN usage_rows r ON r.day = d.day
         GROUP BY d.day
    ),
    by_feature AS (
        SELECT COALESCE(r.feature, '') AS key, SUM(r.usd) AS usd,
               SUM(r.total_tokens) AS tokens, COUNT(*) AS calls
          FROM usage_rows r GROUP BY COALESCE(r.feature, '')
    ),
    by_model AS (
        SELECT COALESCE(r.model, '') AS key, SUM(r.usd) AS usd,
               SUM(r.total_tokens) AS tokens, COUNT(*) AS calls
          FROM usage_rows r GROUP BY COALESCE(r.model, '')
    ),
    month AS (
        SELECT COALESCE(SUM(u.cost_usd), 0) AS usd
          FROM public.llm_usage u, win
         WHERE u.user_id = p_user_id AND u.created_at >= win.month_start
    ),
    ever AS (
        SELECT COALESCE(SUM(u.cost_usd), 0) AS usd, COUNT(*) AS calls,
               MIN(u.created_at) AS first_at
          FROM public.llm_usage u
         WHERE u.user_id = p_user_id
    )
    SELECT jsonb_build_object(
        'user_id', p_user_id,
        'days',    (SELECT win.days FROM win),
        'from',    (SELECT win.from_ts FROM win),
        'to',      (SELECT win.to_ts FROM win),
        'series', (
            SELECT jsonb_agg(jsonb_build_object(
                       'date',   to_char(p.day, 'YYYY-MM-DD'),
                       'usd',    round(p.usd, 6),
                       'tokens', p.tokens,
                       'calls',  p.calls
                   ) ORDER BY p.day)
              FROM per_day p
        ),
        'by_feature', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                       'key', f.key, 'usd', round(f.usd, 6),
                       'tokens', f.tokens, 'calls', f.calls
                   ) ORDER BY f.usd DESC, f.key)
              FROM by_feature f
        ), '[]'::jsonb),
        'by_model', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                       'key', m.key, 'usd', round(m.usd, 6),
                       'tokens', m.tokens, 'calls', m.calls
                   ) ORDER BY m.usd DESC, m.key)
              FROM by_model m
        ), '[]'::jsonb),
        'totals', (
            SELECT jsonb_build_object(
                       'usd',    round(COALESCE(SUM(p.usd), 0), 6),
                       'tokens', COALESCE(SUM(p.tokens), 0),
                       'calls',  COALESCE(SUM(p.calls), 0))
              FROM per_day p
        ),
        'month_usd',     (SELECT round(month.usd, 6) FROM month),
        'all_time_usd',  (SELECT round(ever.usd, 6) FROM ever),
        'all_time_calls', (SELECT ever.calls FROM ever),
        'first_call_at', (SELECT ever.first_at FROM ever)
    );
$$;

-- ── llm_top_spenders ────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.llm_top_spenders(p_days INTEGER, p_limit INTEGER)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    WITH win AS (
        SELECT LEAST(GREATEST(COALESCE(p_days, 1), 1), 90) AS days,
               (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
                 - make_interval(days => LEAST(GREATEST(COALESCE(p_days, 1), 1), 90) - 1) AS from_ts
    ),
    spend AS (
        SELECT u.user_id, SUM(COALESCE(u.cost_usd, 0)) AS usd,
               SUM(u.total_tokens) AS tokens, COUNT(*) AS calls
          FROM public.llm_usage u, win
         WHERE u.created_at >= win.from_ts
           AND u.user_id IS NOT NULL AND u.user_id <> ''
         GROUP BY u.user_id
         ORDER BY SUM(COALESCE(u.cost_usd, 0)) DESC, u.user_id
         LIMIT LEAST(GREATEST(COALESCE(p_limit, 25), 1), 200)
    )
    SELECT jsonb_build_object(
        'days', (SELECT win.days FROM win),
        'from', (SELECT win.from_ts FROM win),
        'users', COALESCE((
            SELECT jsonb_agg(
                       public.ai_plan_resolve(s.user_id) || jsonb_build_object(
                           'user_id', s.user_id,
                           'usd',     round(s.usd, 6),
                           'tokens',  s.tokens,
                           'calls',   s.calls)
                       ORDER BY s.usd DESC, s.user_id)
              FROM spend s
        ), '[]'::jsonb)
    );
$$;

-- ── function privileges: service_role only ──────────────────────────────────

DO $$
DECLARE
    fn TEXT;
    r  TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'public.ai_plan_resolve(text)',
        'public.llm_spend_status(text)',
        'public.llm_user_spend(text, integer)',
        'public.llm_top_spenders(integer, integer)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
        FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
                EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', fn, r);
            END IF;
        END LOOP;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn);
        END IF;
    END LOOP;
END $$;
