-- tutor_screenshot_storage(): what the tutor-screenshot bucket is holding, for
-- `GET /api/admin/analytics/screenshot-storage`.
--
-- The reason this exists: screenshots a student SENT are transcript, so
-- nothing deletes them until the student deletes the session or the account.
-- That is correct, and it means the store only ever grows, and nothing
-- reported the number. "It is small" was true on the day the feature shipped
-- and is not a property anybody was watching.
--
-- PostgREST has no GROUP BY, so this does the aggregation in SQL rather than
-- the route scanning every row to sum a column (the same reason
-- `db_scope_divergences()` exists). One row:
--
--   live_rows / live_bytes      every screenshot that still exists
--   unsent_rows / unsent_bytes  uploaded, no turn ever carried them: the
--                               orphan sweep's backlog, already reclaimable
--   sent_rows / sent_bytes      carried by a turn: the part that only grows
--   oldest / newest             the age of what is held
--   top_users                   [{user_id, rows, bytes}], biggest first,
--                               `p_top` of them — who to ask about, and the
--                               shape of the curve (one heavy user or many)
--
-- `byte_size` is the STORED size (the normalised WebP), not the upload, so
-- these are the bytes in the bucket.
--
-- A full aggregate over the table, which is a sequential scan: this is an
-- admin endpoint read occasionally, never a request path. STABLE, read-only,
-- SECURITY INVOKER, search_path pinned to ''; EXECUTE for service_role only
-- (tutor_screenshots is service-only, like `events`).
--
-- Reverse (by hand, as the migration role):
--   DROP FUNCTION IF EXISTS public.tutor_screenshot_storage(integer);

CREATE OR REPLACE FUNCTION public.tutor_screenshot_storage(p_top INTEGER DEFAULT 10)
RETURNS TABLE (
    live_rows    BIGINT,
    live_bytes   BIGINT,
    unsent_rows  BIGINT,
    unsent_bytes BIGINT,
    sent_rows    BIGINT,
    sent_bytes   BIGINT,
    oldest       TIMESTAMPTZ,
    newest       TIMESTAMPTZ,
    top_users    JSONB
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH live AS (
        SELECT s.user_id, s.byte_size, s.created_at, s.used_at
          FROM public.tutor_screenshots s
         WHERE s.deleted_at IS NULL
    ),
    totals AS (
        SELECT count(*)::BIGINT AS live_rows,
               COALESCE(sum(l.byte_size), 0)::BIGINT AS live_bytes,
               count(*) FILTER (WHERE l.used_at IS NULL)::BIGINT AS unsent_rows,
               COALESCE(sum(l.byte_size) FILTER (WHERE l.used_at IS NULL), 0)::BIGINT
                   AS unsent_bytes,
               count(*) FILTER (WHERE l.used_at IS NOT NULL)::BIGINT AS sent_rows,
               COALESCE(sum(l.byte_size) FILTER (WHERE l.used_at IS NOT NULL), 0)::BIGINT
                   AS sent_bytes,
               min(l.created_at) AS oldest,
               max(l.created_at) AS newest
          FROM live l
    ),
    per_user AS (
        SELECT l.user_id,
               count(*)::BIGINT AS rows,
               COALESCE(sum(l.byte_size), 0)::BIGINT AS bytes
          FROM live l
         GROUP BY l.user_id
         ORDER BY bytes DESC, l.user_id
         LIMIT GREATEST(COALESCE(p_top, 10), 0)
    )
    SELECT t.live_rows, t.live_bytes, t.unsent_rows, t.unsent_bytes,
           t.sent_rows, t.sent_bytes, t.oldest, t.newest,
           COALESCE(
               (SELECT jsonb_agg(jsonb_build_object(
                           'user_id', p.user_id, 'rows', p.rows, 'bytes', p.bytes)
                        ORDER BY p.bytes DESC, p.user_id)
                  FROM per_user p),
               '[]'::JSONB)
      FROM totals t;
$$;

COMMENT ON FUNCTION public.tutor_screenshot_storage(INTEGER) IS
    'Tutor-screenshot bucket totals and the heaviest holders, for /api/admin/analytics/screenshot-storage.';

DO $$
DECLARE
    fn CONSTANT TEXT := 'public.tutor_screenshot_storage(integer)';
    r  TEXT;
BEGIN
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', fn, r);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn);
    END IF;
END $$;
