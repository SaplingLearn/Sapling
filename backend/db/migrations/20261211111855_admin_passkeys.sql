-- Admin passkeys (WebAuthn): the second factor for the admin console.
--
-- services/admin_passkeys/ is the only reader and writer. With the
-- `admin_passkeys` flag on, every admin route needs a passkey check made
-- within ADMIN_PASSKEY_WINDOW_SECONDS (destructive ones within
-- ADMIN_DESTRUCTIVE_REAUTH_WINDOW_SECONDS), proven by a signed cookie the
-- verify endpoint sets (services/admin_passkeys/proof.py).
--
-- admin_passkeys: one row per registered credential. Nothing here is secret:
-- the credential id and the COSE public key are public by design (the private
-- key never leaves the authenticator), so neither is encrypted. `name` is the
-- admin's own label ("MacBook Touch ID").
--
-- admin_passkey_challenges: one row per open ceremony (register or verify),
-- consumed by a DELETE ... RETURNING so a challenge answers exactly once,
-- whichever replica the answer reaches. Expired rows are swept when the same
-- admin starts another ceremony.
--
-- Both are service-only (RLS on, no policy, nothing for anon/authenticated).
-- The admin wipe keeps them (sign-in credentials, like oauth_tokens); the
-- purge deletes them; the account bundle never carries them (a credential is
-- bound to its environment's relying-party id).

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.admin_passkeys (
    id             UUID NOT NULL DEFAULT gen_random_uuid(),
    user_id        TEXT NOT NULL,
    credential_id  TEXT NOT NULL,
    public_key     TEXT NOT NULL,
    sign_count     BIGINT NOT NULL DEFAULT 0,
    transports     TEXT[] NOT NULL DEFAULT '{}',
    name           TEXT NOT NULL,
    aaguid         TEXT,
    backed_up      BOOLEAN NOT NULL DEFAULT false,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at   TIMESTAMPTZ,
    CONSTRAINT admin_passkeys_pkey PRIMARY KEY (id),
    CONSTRAINT admin_passkeys_user_id_fkey FOREIGN KEY (user_id)
        REFERENCES public.users(id) ON DELETE CASCADE,
    CONSTRAINT admin_passkeys_credential_id_key UNIQUE (credential_id),
    CONSTRAINT admin_passkeys_name_length CHECK (char_length(name) BETWEEN 1 AND 64),
    CONSTRAINT admin_passkeys_sign_count_nonnegative CHECK (sign_count >= 0)
);

CREATE INDEX IF NOT EXISTS admin_passkeys_user_id_idx ON public.admin_passkeys (user_id);

COMMENT ON TABLE public.admin_passkeys IS
    'Admin passkeys (WebAuthn credentials): the admin console''s second factor. Service-only.';

CREATE TABLE IF NOT EXISTS public.admin_passkey_challenges (
    id          UUID NOT NULL DEFAULT gen_random_uuid(),
    user_id     TEXT NOT NULL,
    purpose     TEXT NOT NULL,
    challenge   TEXT NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT admin_passkey_challenges_pkey PRIMARY KEY (id),
    CONSTRAINT admin_passkey_challenges_user_id_fkey FOREIGN KEY (user_id)
        REFERENCES public.users(id) ON DELETE CASCADE,
    CONSTRAINT admin_passkey_challenges_purpose_check CHECK (purpose IN ('register', 'verify'))
);

CREATE INDEX IF NOT EXISTS admin_passkey_challenges_user_id_idx
    ON public.admin_passkey_challenges (user_id);

COMMENT ON TABLE public.admin_passkey_challenges IS
    'Open admin passkey ceremonies; each challenge is consumed once. Service-only.';

ALTER TABLE public.admin_passkeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_passkey_challenges ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    t TEXT;
    r TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['admin_passkeys', 'admin_passkey_challenges'] LOOP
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

-- The feature flag (services/feature_flags.py REGISTRY: `admin_passkeys`),
-- default off: admins register passkeys first, then an admin turns it on.
INSERT INTO public.feature_flags (key, default_variant)
VALUES ('admin_passkeys', 'off')
ON CONFLICT (key) DO NOTHING;
