-- Sapling MCP, phase 2 (Trov #167): the `report_bug` tool's bug reports.
--
-- Code: services/issue_reports.py (the one writer of issue_reports, used by
-- POST /api/issue-reports and the MCP tool), services/mcp/bugs.py.
--
-- What this file adds to issue_reports
--
--  1. `details`: the structured report a coding agent fills in (expected
--     result, steps, where, when, error text, request ids, environment,
--     client, severity) plus what the server adds (app version). TEXT holding
--     an AES-GCM ciphertext of a JSON object, bound to (issue_reports,
--     details, id) exactly like `description` (services/encryption.py
--     ENCRYPTED_COLUMNS). NULL on reports sent from the app.
--  2. `source`: 'app' (the app's Report a bug form) or 'mcp' (Claude, through
--     the student's MCP connection).
--  3. `mcp_connection_id`: the connection an MCP report came through. ON
--     DELETE SET NULL: the purge deletes a student's connections first and
--     the report keeps saying it came from Claude.
--  4. A trigger that keeps the provenance the server's: under a student's
--     token (db_user_scope `enforce`) an insert is always stored as 'app'
--     with no connection, and a change of either is refused. The service role
--     writes what it is given (the MCP tool writes as the service, like the
--     notes/documents/assignments provenance of 20261212223706).
--
-- Existing rows: the columns are new with a constant default, so every row
-- is 'app' with NULLs and passes every rule. The CHECKs and the FK are still
-- added NOT VALID and validated in guarded blocks (20261203101039's
-- pattern), so a surprise warns instead of failing the deploy. One
-- transaction (db/migrate.py).
--
-- Wipe / purge / bundle: unchanged. issue_reports is kept by the admin wipe
-- and deleted by the purge (services/account_purge.py PURGE_DELETES); the
-- account bundle never carries it.
--
-- Reverse:
--   DROP TRIGGER IF EXISTS trg_issue_reports_mcp_provenance ON public.issue_reports;
--   DROP FUNCTION IF EXISTS app_auth.guard_issue_report_provenance();
--   ALTER TABLE public.issue_reports DROP COLUMN IF EXISTS details,
--       DROP COLUMN IF EXISTS source, DROP COLUMN IF EXISTS mcp_connection_id;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.issue_reports
    ADD COLUMN IF NOT EXISTS details TEXT,
    ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'app',
    ADD COLUMN IF NOT EXISTS mcp_connection_id TEXT;

COMMENT ON COLUMN public.issue_reports.details IS
    '🔒 AES-GCM ciphertext of a JSON object (the MCP report_bug fields), bound to (issue_reports, details, id).';
COMMENT ON COLUMN public.issue_reports.source IS
    'Who sent the report: app (the Report a bug form) or mcp (Claude). Set by the server.';

-- The rules. issue_reports is insert-only for the app today, but a CHECK the
-- existing rows break is still dropped with a WARNING, the stricter rule.
DO $$
DECLARE
    c   record;
    bad bigint;
BEGIN
    FOR c IN
        SELECT * FROM (VALUES
            ('issue_reports_source_check', $e$source IN ('app', 'mcp')$e$),
            ('issue_reports_mcp_connection_check',
                $e$mcp_connection_id IS NULL OR source = 'mcp'$e$)
        ) AS t(con, expr)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
             WHERE conrelid = 'public.issue_reports'::regclass AND conname = c.con
        ) THEN
            EXECUTE format('ALTER TABLE public.issue_reports ADD CONSTRAINT %I CHECK (%s) NOT VALID',
                           c.con, c.expr);
        END IF;
        BEGIN
            EXECUTE format('ALTER TABLE public.issue_reports VALIDATE CONSTRAINT %I', c.con);
        EXCEPTION WHEN check_violation THEN
            EXECUTE format('SELECT count(*) FROM public.issue_reports WHERE NOT (%s)', c.expr) INTO bad;
            EXECUTE format('ALTER TABLE public.issue_reports DROP CONSTRAINT %I', c.con);
            RAISE WARNING 'mcp issue reports: % NOT added: % existing row(s) violate it. Repair them, then add the constraint in a later migration.',
                c.con, bad;
        END;
    END LOOP;
END $$;

-- A foreign key that fails validation stays NOT VALID: it is re-checked only
-- when its own column changes.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.issue_reports'::regclass
           AND conname = 'issue_reports_mcp_connection_id_fkey'
    ) THEN
        ALTER TABLE public.issue_reports ADD CONSTRAINT issue_reports_mcp_connection_id_fkey
            FOREIGN KEY (mcp_connection_id) REFERENCES public.mcp_connections(id)
            ON DELETE SET NULL NOT VALID;
    END IF;
    BEGIN
        ALTER TABLE public.issue_reports VALIDATE CONSTRAINT issue_reports_mcp_connection_id_fkey;
    EXCEPTION WHEN foreign_key_violation THEN
        RAISE WARNING 'mcp issue reports: issue_reports_mcp_connection_id_fkey left NOT VALID: existing rows name a connection that does not exist.';
    END;
END $$;

-- The connection's activity log reads only MCP-made reports; the foreign
-- key's ON DELETE SET NULL looks rows up by connection.
CREATE INDEX IF NOT EXISTS issue_reports_mcp_made_idx
    ON public.issue_reports (user_id, created_at DESC) WHERE source = 'mcp';
CREATE INDEX IF NOT EXISTS issue_reports_mcp_connection_id_idx
    ON public.issue_reports (mcp_connection_id) WHERE mcp_connection_id IS NOT NULL;

-- Provenance stays the server's: only a student's session is held to this,
-- told the way app_auth.guard_mcp_provenance (20261212223706) tells it. On
-- INSERT the provenance is overridden (not refused); on UPDATE (no grant
-- allows one today) a change of either column is refused.
CREATE OR REPLACE FUNCTION app_auth.guard_issue_report_provenance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NOT (coalesce(current_setting('role', true), '') IN ('authenticated', 'anon')
            OR coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
               IN ('authenticated', 'anon')) THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        NEW.source := 'app';
        NEW.mcp_connection_id := NULL;
        RETURN NEW;
    END IF;

    IF NEW.source IS DISTINCT FROM OLD.source
       OR NEW.mcp_connection_id IS DISTINCT FROM OLD.mcp_connection_id THEN
        RAISE EXCEPTION 'provenance is set by the server' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_issue_reports_mcp_provenance ON public.issue_reports;
CREATE TRIGGER trg_issue_reports_mcp_provenance
    BEFORE INSERT OR UPDATE ON public.issue_reports
    FOR EACH ROW EXECUTE FUNCTION app_auth.guard_issue_report_provenance();

-- Footer check (should return 0 after this file):
--   SELECT count(*) FROM public.issue_reports WHERE source <> 'app';
