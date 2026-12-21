-- Sapling MCP, phase 1 (Trov #163, #164): Claude connects to a student's
-- Sapling over OAuth 2.1 and calls tools at /mcp.
--
-- Contract: the MCP phase 1 shared contract (data section). Code:
-- services/mcp/ (store.py is the only reader and writer of the four mcp_*
-- tables), routes/mcp.py, routes/mcp_oauth.py, routes/mcp_server.py.
--
-- What this file adds
--
--  1. mcp_clients: one row per OAuth dynamic client registration (RFC 7591).
--     Public clients only (PKCE, no secret). Claude registers a new client on
--     every fresh connection, so rows accumulate; nothing here is secret.
--  2. mcp_connections: one row per grant a student made on the consent page.
--     `id` is minted in Python. `scopes` are the Settings switches (read is
--     implicit). `course_ids` NULL means every course, including future ones.
--     At most one live (not revoked) connection per student: a new consent
--     replaces the old one (services/mcp/oauth.py).
--  3. mcp_tokens: access (1 h) and refresh (30 d) tokens, stored as the
--     sha256 of the token, never the token. Audience `sapling-mcp`: these are
--     accepted only at /mcp, never on /api/*. A refresh rotates: the old one
--     is revoked in the same request that issues the new pair.
--  4. mcp_auth_codes: one row per authorization request. Created at
--     /authorize (the consent page's handle is the sha256 of its opaque id),
--     decided on the consent page, then redeemed once at the token endpoint
--     with the PKCE verifier (S256). 10 minutes.
--  5. Provenance on notes, documents and assignments: who made the row (the
--     app or the MCP), which connection, and the review state of an MCP-made
--     row. On notes and documents the column is `source`; on assignments it is
--     `origin`, because assignments.source already exists and means where a
--     deadline came from (manual / syllabus / gradescope).
--  6. A trigger that keeps provenance the server's: under a student's token
--     (db_user_scope `enforce`) an INSERT is always stored as made by the app,
--     `source`/`origin` and `mcp_connection_id` never change, and
--     `review_state` may only move from 'pending' to 'kept'. The service role
--     writes what it is given (the MCP tools stamp provenance as the service,
--     like every other server-decided column, CLAUDE.md).
--  7. The `mcp_connect` feature flag, default off.
--
-- Posture: the four mcp_* tables are service-only (RLS on, no policy, nothing
-- for anon/authenticated). The admin wipe keeps mcp_connections and
-- mcp_auth_codes (grants and sign-in state, like oauth_tokens; mcp_tokens and
-- the codes go with their connection by cascade); the 30-day purge deletes
-- them; the account bundle never carries them, and nulls
-- `mcp_connection_id` on the rows it does carry (a connection belongs to its
-- environment).
--
-- Existing rows: the provenance columns are new, with a constant default, so
-- every existing row is 'app' with NULLs and passes every rule. The CHECKs and
-- the foreign key are still added NOT VALID and validated in their own guarded
-- blocks (20261203101039's pattern), so a surprise warns instead of failing
-- the deploy. One transaction (db/migrate.py).
--
-- Reverse:
--   DROP TRIGGER IF EXISTS trg_notes_mcp_provenance ON public.notes;
--   DROP TRIGGER IF EXISTS trg_documents_mcp_provenance ON public.documents;
--   DROP TRIGGER IF EXISTS trg_assignments_mcp_provenance ON public.assignments;
--   DROP FUNCTION IF EXISTS app_auth.guard_mcp_provenance();
--   ALTER TABLE public.notes DROP COLUMN IF EXISTS source, DROP COLUMN IF EXISTS mcp_connection_id,
--       DROP COLUMN IF EXISTS review_state;  (and documents; assignments: origin)
--   DROP TABLE IF EXISTS public.mcp_tokens, public.mcp_auth_codes, public.mcp_connections,
--       public.mcp_clients;
--   DELETE FROM public.feature_flags WHERE key = 'mcp_connect';

SET LOCAL lock_timeout = '5s';

-- ── 1-4. The MCP tables ─────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.mcp_clients (
    client_id      TEXT NOT NULL,
    client_name    TEXT NOT NULL,
    redirect_uris  TEXT[] NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT mcp_clients_pkey PRIMARY KEY (client_id),
    CONSTRAINT mcp_clients_name_length CHECK (char_length(client_name) BETWEEN 1 AND 100),
    CONSTRAINT mcp_clients_redirect_uris_count CHECK (cardinality(redirect_uris) BETWEEN 1 AND 10)
);

COMMENT ON TABLE public.mcp_clients IS
    'MCP OAuth dynamic client registrations (public PKCE clients). Service-only.';

CREATE TABLE IF NOT EXISTS public.mcp_connections (
    id            TEXT NOT NULL,
    user_id       TEXT NOT NULL,
    client_id     TEXT NOT NULL,
    client_name   TEXT NOT NULL,
    scopes        TEXT[] NOT NULL DEFAULT ARRAY['notes', 'files', 'deadlines', 'bugs']::text[],
    course_ids    TEXT[],
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at  TIMESTAMPTZ,
    revoked_at    TIMESTAMPTZ,
    CONSTRAINT mcp_connections_pkey PRIMARY KEY (id),
    CONSTRAINT mcp_connections_user_id_fkey FOREIGN KEY (user_id)
        REFERENCES public.users(id) ON DELETE CASCADE,
    CONSTRAINT mcp_connections_client_id_fkey FOREIGN KEY (client_id)
        REFERENCES public.mcp_clients(client_id) ON DELETE CASCADE,
    CONSTRAINT mcp_connections_scopes_check
        CHECK (scopes <@ ARRAY['notes', 'files', 'deadlines', 'bugs']::text[]),
    CONSTRAINT mcp_connections_course_ids_count CHECK (cardinality(course_ids) <= 100),
    CONSTRAINT mcp_connections_client_name_length CHECK (char_length(client_name) BETWEEN 1 AND 100)
);

CREATE INDEX IF NOT EXISTS mcp_connections_user_id_idx ON public.mcp_connections (user_id);
CREATE INDEX IF NOT EXISTS mcp_connections_client_id_idx ON public.mcp_connections (client_id);
-- One live connection per student (a new consent revokes the old one first).
CREATE UNIQUE INDEX IF NOT EXISTS mcp_connections_one_live_per_user
    ON public.mcp_connections (user_id) WHERE revoked_at IS NULL;

COMMENT ON TABLE public.mcp_connections IS
    'A student''s grant to an MCP client (Claude): scopes, courses, revocation. Service-only.';

CREATE TABLE IF NOT EXISTS public.mcp_tokens (
    token_hash     TEXT NOT NULL,
    connection_id  TEXT NOT NULL,
    kind           TEXT NOT NULL,
    audience       TEXT NOT NULL DEFAULT 'sapling-mcp',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at     TIMESTAMPTZ NOT NULL,
    revoked_at     TIMESTAMPTZ,
    CONSTRAINT mcp_tokens_pkey PRIMARY KEY (token_hash),
    CONSTRAINT mcp_tokens_connection_id_fkey FOREIGN KEY (connection_id)
        REFERENCES public.mcp_connections(id) ON DELETE CASCADE,
    CONSTRAINT mcp_tokens_kind_check CHECK (kind IN ('access', 'refresh')),
    CONSTRAINT mcp_tokens_audience_check CHECK (audience IN ('sapling-mcp')),
    CONSTRAINT mcp_tokens_hash_shape CHECK (token_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX IF NOT EXISTS mcp_tokens_connection_id_idx ON public.mcp_tokens (connection_id);

COMMENT ON TABLE public.mcp_tokens IS
    'MCP access/refresh tokens, sha256-hashed (aud sapling-mcp). Service-only.';

CREATE TABLE IF NOT EXISTS public.mcp_auth_codes (
    id              TEXT NOT NULL,
    code_hash       TEXT,
    user_id         TEXT,
    client_id       TEXT NOT NULL,
    redirect_uri    TEXT NOT NULL,
    code_challenge  TEXT NOT NULL,
    scopes          TEXT[] NOT NULL DEFAULT '{}'::text[],
    resource        TEXT,
    state           TEXT,
    decision        TEXT,
    connection_id   TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at      TIMESTAMPTZ NOT NULL,
    decided_at      TIMESTAMPTZ,
    used_at         TIMESTAMPTZ,
    CONSTRAINT mcp_auth_codes_pkey PRIMARY KEY (id),
    CONSTRAINT mcp_auth_codes_code_hash_key UNIQUE (code_hash),
    CONSTRAINT mcp_auth_codes_user_id_fkey FOREIGN KEY (user_id)
        REFERENCES public.users(id) ON DELETE CASCADE,
    CONSTRAINT mcp_auth_codes_client_id_fkey FOREIGN KEY (client_id)
        REFERENCES public.mcp_clients(client_id) ON DELETE CASCADE,
    CONSTRAINT mcp_auth_codes_connection_id_fkey FOREIGN KEY (connection_id)
        REFERENCES public.mcp_connections(id) ON DELETE SET NULL,
    CONSTRAINT mcp_auth_codes_decision_check CHECK (decision IN ('allowed', 'denied')),
    CONSTRAINT mcp_auth_codes_id_shape CHECK (id ~ '^[0-9a-f]{64}$'),
    CONSTRAINT mcp_auth_codes_code_hash_shape CHECK (code_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT mcp_auth_codes_challenge_shape CHECK (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
    CONSTRAINT mcp_auth_codes_state_length CHECK (char_length(state) <= 512),
    -- A code exists only for an allowed request, and only once it is decided.
    CONSTRAINT mcp_auth_codes_code_after_allow CHECK (code_hash IS NULL OR decision = 'allowed')
);

CREATE INDEX IF NOT EXISTS mcp_auth_codes_user_id_idx ON public.mcp_auth_codes (user_id);
CREATE INDEX IF NOT EXISTS mcp_auth_codes_client_id_idx ON public.mcp_auth_codes (client_id);
CREATE INDEX IF NOT EXISTS mcp_auth_codes_connection_id_idx ON public.mcp_auth_codes (connection_id);
CREATE INDEX IF NOT EXISTS mcp_auth_codes_expires_at_idx ON public.mcp_auth_codes (expires_at);

COMMENT ON TABLE public.mcp_auth_codes IS
    'MCP authorization requests and their one-time codes (PKCE S256, 10 min). Service-only.';

ALTER TABLE public.mcp_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcp_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcp_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcp_auth_codes ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    t TEXT;
    r TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['mcp_clients', 'mcp_connections', 'mcp_tokens', 'mcp_auth_codes'] LOOP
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

-- ── 5. Provenance columns ───────────────────────────────────────────────────
-- Constant defaults: no table rewrite, and every existing row reads 'app'.

ALTER TABLE public.notes
    ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'app',
    ADD COLUMN IF NOT EXISTS mcp_connection_id TEXT,
    ADD COLUMN IF NOT EXISTS review_state TEXT;

ALTER TABLE public.documents
    ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'app',
    ADD COLUMN IF NOT EXISTS mcp_connection_id TEXT,
    ADD COLUMN IF NOT EXISTS review_state TEXT;

ALTER TABLE public.assignments
    ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'app',
    ADD COLUMN IF NOT EXISTS mcp_connection_id TEXT,
    ADD COLUMN IF NOT EXISTS review_state TEXT;

-- The rules, each added NOT VALID when absent, then validated on its own. All
-- three tables are updated by the app, so a CHECK that existing rows break is
-- dropped again with a WARNING (a NOT VALID CHECK is re-checked on every
-- update of a row). Nothing can break them today: the columns are new.
DO $$
DECLARE
    c   record;
    bad bigint;
BEGIN
    FOR c IN
        SELECT * FROM (VALUES
            ('notes', 'notes_source_check', $e$source IN ('app', 'mcp')$e$),
            ('notes', 'notes_mcp_connection_check',
                $e$mcp_connection_id IS NULL OR source = 'mcp'$e$),
            ('notes', 'notes_review_state_check',
                $e$review_state IS NULL OR (review_state IN ('pending', 'kept') AND source = 'mcp')$e$),
            ('documents', 'documents_source_check', $e$source IN ('app', 'mcp')$e$),
            ('documents', 'documents_mcp_connection_check',
                $e$mcp_connection_id IS NULL OR source = 'mcp'$e$),
            ('documents', 'documents_review_state_check',
                $e$review_state IS NULL OR (review_state IN ('pending', 'kept') AND source = 'mcp')$e$),
            ('assignments', 'assignments_origin_check', $e$origin IN ('app', 'mcp')$e$),
            ('assignments', 'assignments_mcp_connection_check',
                $e$mcp_connection_id IS NULL OR origin = 'mcp'$e$),
            ('assignments', 'assignments_review_state_check',
                $e$review_state IS NULL OR (review_state IN ('pending', 'kept') AND origin = 'mcp')$e$)
        ) AS t(tbl, con, expr)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
             WHERE conrelid = format('public.%I', c.tbl)::regclass AND conname = c.con
        ) THEN
            EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (%s) NOT VALID',
                           c.tbl, c.con, c.expr);
        END IF;
        BEGIN
            EXECUTE format('ALTER TABLE public.%I VALIDATE CONSTRAINT %I', c.tbl, c.con);
        EXCEPTION WHEN check_violation THEN
            EXECUTE format('SELECT count(*) FROM public.%I WHERE NOT (%s)', c.tbl, c.expr) INTO bad;
            EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', c.tbl, c.con);
            RAISE WARNING 'mcp provenance: %.% NOT added: % existing row(s) violate it. Repair them, then add the constraint in a later migration.',
                c.tbl, c.con, bad;
        END;
    END LOOP;
END $$;

-- The connection a row came from. ON DELETE SET NULL: the purge deletes a
-- student's connections, and the rows they made stay (still marked 'mcp').
-- A foreign key that fails validation stays NOT VALID: it is re-checked only
-- when its own column changes.
DO $$
DECLARE
    tbl text;
    con text;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['notes', 'documents', 'assignments'] LOOP
        con := tbl || '_mcp_connection_id_fkey';
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
             WHERE conrelid = format('public.%I', tbl)::regclass AND conname = con
        ) THEN
            EXECUTE format(
                'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (mcp_connection_id) '
                'REFERENCES public.mcp_connections(id) ON DELETE SET NULL NOT VALID',
                tbl, con);
        END IF;
        BEGIN
            EXECUTE format('ALTER TABLE public.%I VALIDATE CONSTRAINT %I', tbl, con);
        EXCEPTION WHEN foreign_key_violation THEN
            RAISE WARNING 'mcp provenance: %.% left NOT VALID: existing rows name a connection that does not exist.',
                tbl, con;
        END;
    END LOOP;
END $$;

-- The connection's activity log and "Claude added N" read only MCP-made rows.
CREATE INDEX IF NOT EXISTS notes_mcp_made_idx
    ON public.notes (user_id, created_at DESC) WHERE source = 'mcp';
CREATE INDEX IF NOT EXISTS documents_mcp_made_idx
    ON public.documents (user_id, created_at DESC) WHERE source = 'mcp';
CREATE INDEX IF NOT EXISTS assignments_mcp_made_idx
    ON public.assignments (enrollment_id, created_at DESC) WHERE origin = 'mcp';
-- The foreign key's ON DELETE SET NULL looks rows up by connection.
CREATE INDEX IF NOT EXISTS notes_mcp_connection_id_idx
    ON public.notes (mcp_connection_id) WHERE mcp_connection_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS documents_mcp_connection_id_idx
    ON public.documents (mcp_connection_id) WHERE mcp_connection_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS assignments_mcp_connection_id_idx
    ON public.assignments (mcp_connection_id) WHERE mcp_connection_id IS NOT NULL;

-- ── 6. Provenance stays the server's ────────────────────────────────────────
-- Only a student's session is held to this, told the way
-- app_auth.guard_document_server_columns tells it. On INSERT the provenance
-- is overridden (not refused); on UPDATE a change of who made the row is
-- refused, and review_state may only go from 'pending' to 'kept' (the Notes
-- page's Keep). Remove is the existing trash path (deleted_at), untouched.

CREATE OR REPLACE FUNCTION app_auth.guard_mcp_provenance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NOT (coalesce(current_setting('role', true), '') IN ('authenticated', 'anon')
            OR coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
               IN ('authenticated', 'anon')) THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF TG_TABLE_NAME = 'assignments' THEN
            NEW.origin := 'app';
        ELSE
            NEW.source := 'app';
        END IF;
        NEW.mcp_connection_id := NULL;
        NEW.review_state := NULL;
        RETURN NEW;
    END IF;

    IF TG_TABLE_NAME = 'assignments' THEN
        IF NEW.origin IS DISTINCT FROM OLD.origin THEN
            RAISE EXCEPTION 'provenance is set by the server' USING ERRCODE = '42501';
        END IF;
    ELSIF NEW.source IS DISTINCT FROM OLD.source THEN
        RAISE EXCEPTION 'provenance is set by the server' USING ERRCODE = '42501';
    END IF;
    IF NEW.mcp_connection_id IS DISTINCT FROM OLD.mcp_connection_id THEN
        RAISE EXCEPTION 'provenance is set by the server' USING ERRCODE = '42501';
    END IF;
    IF NEW.review_state IS DISTINCT FROM OLD.review_state
       AND NOT (OLD.review_state = 'pending' AND NEW.review_state = 'kept') THEN
        RAISE EXCEPTION 'review_state may only move from pending to kept' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notes_mcp_provenance ON public.notes;
CREATE TRIGGER trg_notes_mcp_provenance
    BEFORE INSERT OR UPDATE ON public.notes
    FOR EACH ROW EXECUTE FUNCTION app_auth.guard_mcp_provenance();

DROP TRIGGER IF EXISTS trg_documents_mcp_provenance ON public.documents;
CREATE TRIGGER trg_documents_mcp_provenance
    BEFORE INSERT OR UPDATE ON public.documents
    FOR EACH ROW EXECUTE FUNCTION app_auth.guard_mcp_provenance();

DROP TRIGGER IF EXISTS trg_assignments_mcp_provenance ON public.assignments;
CREATE TRIGGER trg_assignments_mcp_provenance
    BEFORE INSERT OR UPDATE ON public.assignments
    FOR EACH ROW EXECUTE FUNCTION app_auth.guard_mcp_provenance();

-- ── 7. The feature flag ─────────────────────────────────────────────────────
-- services/feature_flags.py REGISTRY: `mcp_connect`, default off. While off,
-- every /mcp, /mcp/oauth/*, /.well-known/oauth-* and /api/mcp/* path 404s.
INSERT INTO public.feature_flags (key, default_variant)
VALUES ('mcp_connect', 'off')
ON CONFLICT (key) DO NOTHING;

-- Footer checks (each should return 0 after this file):
--   SELECT count(*) FROM public.notes WHERE source <> 'app';
--   SELECT count(*) FROM public.documents WHERE source <> 'app';
--   SELECT count(*) FROM public.assignments WHERE origin <> 'app';
