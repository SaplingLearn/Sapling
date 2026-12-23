-- Promo cards (/card): a QR code handed out at launch. Scanning it and
-- signing in with Google lets the person in without the waitlist, and the
-- first `premium_slots` people to claim it get a paid AI tier.
--
-- What this adds
-- --------------
-- public.promo_cards: one row per printed card (one QR code). `code_hash` is
-- sha256(code) in hex; the code itself is never stored, so the repo and the
-- database never hold a working code (scripts/create_promo_card.py makes
-- one and prints its URL once). `tier` is the AI tier the premium slots
-- give (ai_tiers.slug). `premium_claimed` counts slots handed out; it only
-- ever goes up, so deleting a claim (account purge) never reopens a slot.
-- `active = false` or a past `expires_at` turns the card off at once.
--
-- public.promo_card_claims: who claimed which card, and whether they got
-- premium. ONE claim per account, whatever the card (UNIQUE user_id): a
-- second card, or the same one again, reads back the first claim. Account configuration like
-- user_ai_plans: the admin wipe keeps it, the 30-day purge deletes it, the
-- account copy never moves it.
--
-- public.promo_card_claim(p_code_hash, p_user_id) -> jsonb
--   Claims the card for the user, once per account. The account is locked
--   first (a transaction advisory lock), then the card row FOR UPDATE, so
--   two scans by one account queue (the second reads `already`) and
--   concurrent claims on one card keep the slot count exact.
--   Gives the card's tier only to a student with NO user_ai_plans row (the
--   default plan: services/ai_plans deletes the row when an admin saves the
--   default). Any stored plan is an admin's choice and is never overwritten,
--   and such a student uses no slot. The plan is written with ON CONFLICT DO
--   NOTHING, so an admin plan saved during the claim wins too.
--   `already` answers with the FIRST claim's premium and tier.
--   {status: invalid | claimed | already, premium, tier, slots_left}
--
-- public.promo_card_preview(p_code_hash) -> jsonb
--   {valid, tier, tier_name, slots_left} for the /card page before sign-in.
--
-- Service-only (RLS on, no policy; EXECUTE for service_role only).
-- Idempotent and additive; touches no existing row.
--
-- Reverse (by hand): deploy the previous backend, then
--   DROP FUNCTION IF EXISTS public.promo_card_preview(text);
--   DROP FUNCTION IF EXISTS public.promo_card_claim(text, text);
--   DROP TABLE IF EXISTS public.promo_card_claims;
--   DROP TABLE IF EXISTS public.promo_cards;
-- (plans already granted stay in user_ai_plans; reset them from the admin)

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.promo_cards (
    id              UUID NOT NULL DEFAULT gen_random_uuid(),
    code_hash       TEXT NOT NULL,
    label           TEXT NOT NULL,
    tier            TEXT NOT NULL DEFAULT 'pro',
    premium_slots   INTEGER NOT NULL DEFAULT 100,
    premium_claimed INTEGER NOT NULL DEFAULT 0,
    active          BOOLEAN NOT NULL DEFAULT true,
    expires_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT promo_cards_pkey PRIMARY KEY (id),
    CONSTRAINT promo_cards_code_hash_key UNIQUE (code_hash),
    CONSTRAINT promo_cards_tier_fkey FOREIGN KEY (tier) REFERENCES public.ai_tiers (slug),
    CONSTRAINT promo_cards_code_hash_check CHECK (code_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT promo_cards_label_check CHECK (char_length(btrim(label)) BETWEEN 1 AND 80),
    CONSTRAINT promo_cards_slots_check CHECK (premium_slots >= 0 AND premium_claimed >= 0)
);

COMMENT ON TABLE public.promo_cards IS
    'Launch QR cards (/card): sign-in without the waitlist, plus a paid AI tier for the first premium_slots claims. code_hash = sha256(code); the code is never stored. Service-only.';

CREATE TABLE IF NOT EXISTS public.promo_card_claims (
    card_id    UUID NOT NULL,
    user_id    TEXT NOT NULL,
    premium    BOOLEAN NOT NULL DEFAULT false,
    -- The tier this claim gave, when it gave one (the card's tier can change later).
    tier       TEXT,
    claimed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT promo_card_claims_pkey PRIMARY KEY (card_id, user_id),
    CONSTRAINT promo_card_claims_user_key UNIQUE (user_id),
    CONSTRAINT promo_card_claims_card_fkey FOREIGN KEY (card_id)
        REFERENCES public.promo_cards (id) ON DELETE CASCADE,
    CONSTRAINT promo_card_claims_user_fkey FOREIGN KEY (user_id)
        REFERENCES public.users (id) ON DELETE CASCADE,
    CONSTRAINT promo_card_claims_tier_fkey FOREIGN KEY (tier) REFERENCES public.ai_tiers (slug),
    CONSTRAINT promo_card_claims_tier_check CHECK (premium = (tier IS NOT NULL))
);

COMMENT ON TABLE public.promo_card_claims IS
    'Who claimed which promo card and whether it gave them premium. Service-only.';

ALTER TABLE public.promo_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_card_claims ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    t TEXT;
    r TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['promo_cards', 'promo_card_claims'] LOOP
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

-- ── promo_card_claim ────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.promo_card_claim(p_code_hash TEXT, p_user_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $$
DECLARE
    card    public.promo_cards%ROWTYPE;
    prior   public.promo_card_claims%ROWTYPE;
    granted TEXT;
    premium BOOLEAN := false;
BEGIN
    -- One account at a time: lock the account before reading its claim
    -- (always account first, then card, so two claims never deadlock).
    PERFORM pg_advisory_xact_lock(hashtextextended('promo_card_claim:' || p_user_id, 0));

    SELECT * INTO card FROM public.promo_cards c
     WHERE c.code_hash = p_code_hash
       FOR UPDATE;
    IF NOT FOUND OR NOT card.active
       OR (card.expires_at IS NOT NULL AND card.expires_at <= now()) THEN
        RETURN jsonb_build_object('status', 'invalid', 'premium', false);
    END IF;

    -- One claim per account, across every card: answer with that claim.
    SELECT * INTO prior FROM public.promo_card_claims k
     WHERE k.user_id = p_user_id;
    IF FOUND THEN
        RETURN jsonb_build_object(
            'status', 'already', 'premium', prior.premium, 'tier', prior.tier,
            'slots_left', GREATEST(card.premium_slots - card.premium_claimed, 0));
    END IF;

    IF card.premium_claimed < card.premium_slots THEN
        INSERT INTO public.user_ai_plans (user_id, tier, limit_mode, daily_usd_limit, note, updated_by)
        VALUES (p_user_id, card.tier, 'tier', NULL, left('Promo card: ' || card.label, 500), 'promo_card')
        ON CONFLICT (user_id) DO NOTHING
        RETURNING tier INTO granted;
        IF granted IS NOT NULL THEN
            UPDATE public.promo_cards SET premium_claimed = premium_claimed + 1 WHERE id = card.id;
            card.premium_claimed := card.premium_claimed + 1;
            premium := true;
        END IF;
    END IF;

    INSERT INTO public.promo_card_claims (card_id, user_id, premium, tier)
    VALUES (card.id, p_user_id, premium, granted);

    RETURN jsonb_build_object(
        'status', 'claimed', 'premium', premium, 'tier', granted,
        'slots_left', GREATEST(card.premium_slots - card.premium_claimed, 0));
END;
$$;

-- ── promo_card_preview ──────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.promo_card_preview(p_code_hash TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT COALESCE((
        SELECT jsonb_build_object(
                   'valid', true,
                   'tier', c.tier,
                   'tier_name', COALESCE(t.name, c.tier),
                   'slots_left', GREATEST(c.premium_slots - c.premium_claimed, 0))
          FROM public.promo_cards c
          LEFT JOIN public.ai_tiers t ON t.slug = c.tier
         WHERE c.code_hash = p_code_hash
           AND c.active
           AND (c.expires_at IS NULL OR c.expires_at > now())
    ), jsonb_build_object('valid', false));
$$;

DO $$
DECLARE
    fn TEXT;
    r  TEXT;
BEGIN
    FOREACH fn IN ARRAY ARRAY[
        'public.promo_card_claim(text, text)',
        'public.promo_card_preview(text)'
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
