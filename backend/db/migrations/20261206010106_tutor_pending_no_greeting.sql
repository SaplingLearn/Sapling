-- Tutor hierarchy (docs/design/tutor-plans-hierarchy.md, owner's call 3): a
-- chat starts on the student's own message, with no canned greeting.
--
-- A "Just ask" chat is stashed lazily like every tutor session, but with no
-- greeting (`assistant_reply` NULL): the first thing its transcript holds is
-- the student's own message. Two changes to the #117 pending-session store:
--
-- public.tutor_pending_sessions_pending_shape_check: a pending row may carry
--   no greeting when it is a learning-loop session (its loop document set);
--   a legacy tutor session still always has one.
-- public.materialize_tutor_session (same signature and result): the greeting
--   message is written only when there is one. Everything else is the
--   previous definition (20261111030007_tutor_pending_loop_state.sql), copied
--   verbatim.
--
-- Additive and idempotent (a guarded constraint swap; CREATE OR REPLACE keeps
-- the function's owner and grants). Inert until the backend stashes a pending
-- row with no greeting, and only with `stateless_tutor_sessions` on.
--
-- Reverse (by hand, as the migration role): first make sure no pending row
-- has a NULL greeting (DELETE FROM public.tutor_pending_sessions WHERE state =
-- 'pending' AND assistant_reply IS NULL), then restore the constraint of
-- 20261109024225_tutor_pending_sessions.sql and re-run the
-- materialize_tutor_session definition of 20261111030007.

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conname = 'tutor_pending_sessions_pending_shape_check'
           AND conrelid = 'public.tutor_pending_sessions'::regclass
           AND pg_get_constraintdef(oid) LIKE '%loop_state IS NOT NULL%'
    ) THEN
        ALTER TABLE public.tutor_pending_sessions
            DROP CONSTRAINT IF EXISTS tutor_pending_sessions_pending_shape_check;
        ALTER TABLE public.tutor_pending_sessions
            ADD CONSTRAINT tutor_pending_sessions_pending_shape_check
            CHECK (state <> 'pending' OR (mode IS NOT NULL AND topic IS NOT NULL
                                          AND (assistant_reply IS NOT NULL
                                               OR loop_state IS NOT NULL)));
    END IF;
END $$;

-- ── materialize_tutor_session ───────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.materialize_tutor_session(
    p_session_id            TEXT,
    p_user_id               TEXT,
    p_ttl_seconds           INTEGER,
    p_tombstone_ttl_seconds INTEGER,
    p_created_at            TIMESTAMPTZ
)
RETURNS TABLE (outcome TEXT, session_mode TEXT, session_topic TEXT, session_offering_id TEXT)
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    r     public.tutor_pending_sessions%ROWTYPE;
BEGIN
    SELECT * INTO r
      FROM public.tutor_pending_sessions t
     WHERE t.session_id = p_session_id
       FOR UPDATE;

    IF NOT FOUND THEN
        outcome := 'none';
        RETURN NEXT;
        RETURN;
    END IF;

    IF r.state <> 'pending' THEN
        -- A tombstone answers only its own user, and only within its TTL.
        IF r.user_id = p_user_id
           AND r.discarded_at >= v_now - pg_catalog.make_interval(secs => p_tombstone_ttl_seconds) THEN
            outcome := r.state;
        ELSE
            outcome := 'none';
        END IF;
        RETURN NEXT;
        RETURN;
    END IF;

    IF r.stashed_at < v_now - pg_catalog.make_interval(secs => p_ttl_seconds) THEN
        outcome := 'none';  -- expired: answers like an evicted session
        RETURN NEXT;
        RETURN;
    END IF;

    IF r.user_id <> p_user_id THEN
        outcome := 'foreign';
        RETURN NEXT;
        RETURN;
    END IF;

    -- A learning-loop session keeps the document it started with (a quiz-ask
    -- session's teach phase, a goal); a tutor session gets the column default.
    INSERT INTO public.sessions (id, user_id, mode, topic, offering_id, loop_state)
    VALUES (r.session_id, r.user_id, r.mode, r.topic, NULLIF(r.offering_id, ''),
            COALESCE(r.loop_state, '{}'::jsonb))
    ON CONFLICT (id) DO NOTHING;

    -- A chat starts on the student's own message: no greeting, no row.
    IF r.assistant_reply IS NOT NULL THEN
        INSERT INTO public.messages (session_id, role, content, graph_update_json, created_at)
        VALUES (r.session_id, 'assistant', r.assistant_reply, r.graph_update,
                COALESCE(p_created_at, v_now));
    END IF;

    DELETE FROM public.tutor_pending_sessions t WHERE t.session_id = p_session_id;

    outcome := 'materialized';
    session_mode := r.mode;
    session_topic := r.topic;
    session_offering_id := r.offering_id;
    RETURN NEXT;
END;
$$;

COMMENT ON FUNCTION public.materialize_tutor_session(TEXT, TEXT, INTEGER, INTEGER, TIMESTAMPTZ) IS
    'The first turn of a pending tutor session, atomically: its sessions row (with its loop document) and its greeting when it has one; the pending row removed. Service-only (#117).';

NOTIFY pgrst, 'reload schema';
