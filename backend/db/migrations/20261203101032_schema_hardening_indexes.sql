-- Schema hardening, part 1 of 2: indexes.
--
-- A schema audit replayed every migration into an empty database and checked
-- each query the backend issues against the indexes that exist. This file adds
-- the ones that were missing and drops the ones that only cost writes. Nothing
-- here changes what a query returns; it changes how the database finds it.
--
-- What was slow, and the index that fixes it
--
--  * room_messages by user_id. Every message posted re-counts the sender's
--    messages up to three times for the achievement stats (post_count,
--    room_replies, rooms_active), and nothing led with user_id, so each count
--    read the whole table. (user_id, room_id) answers all three from the index.
--  * enrollments by offering_id. The class roster behind every course-context
--    refresh, and the school-wide reader in academics.py, filter on
--    offering_id, which was only the SECOND column of the unique key.
--  * quiz_context by concept_node_id. The course-context refresh reads it in
--    batches of 80 node ids, one table scan per batch; deleting a graph node
--    cascades into it the same way.
--  * room_members by user_id. "My rooms", the friends list, room matching and
--    the purge all filter on user_id alone; the primary key leads with room_id.
--  * quiz_attempts history. The history page orders one student's attempts by
--    (created_at DESC, id DESC) and pages them; with only (user_id) indexed,
--    every page fetched and sorted all of that student's wide rows.
--  * sessions list. Same shape: one student's sessions ordered by started_at
--    DESC with a limit.
--  * assignments.category_id and room_messages.reply_to_id. Both are ON DELETE
--    SET NULL foreign keys with no index, so deleting a gradebook category
--    scanned assignments, and deleting a room scanned room_messages once per
--    message in it. Partial, because most rows hold NULL there.
--  * note_concepts.concept_node_id (cascade from a deleted graph node) and
--    feedback.session_id (set null from a deleted tutor session): the same
--    unindexed-foreign-key scan on a student's own delete.
--  * friendships.friend_id. The purge deletes by it, and the row-level policy
--    tests `user_id = me OR friend_id = me`; only user_id was indexed.
--  * quiz_attempts.created_at and flashcards.created_at. canopy_metrics() counts
--    the last 30 days of each, every hour, by scanning the whole table.
--  * course_chunks catalog rows. Three readers ask for one course's
--    category = 'catalog' rows, newest first; the catalog rows are a handful
--    among every student's document chunks for that course.
--  * room_activity by room. The room page reads the newest 20 for one room and
--    the table had only its primary key.
--
-- What is dropped
--
-- An index is dropped only when the catalog shows another valid index ON THE
-- SAME TABLE that starts with the same columns (same order, operator class and
-- collation, no WHERE clause). That is checked here, at apply time, rather
-- than assumed from the names a clean replay produces: index names in staging
-- and production have drifted from the replay before. Where no covering index
-- is found the index is kept and a WARNING says so.
--
--   users.idx_users_google_id                 = users_google_id_key (unique)
--   newsletter_emails.newsletter_emails_email_idx = newsletter_emails_email_key (unique)
--   enrollments.idx_user_courses_user_id      prefix of the (user_id, offering_id) unique key
--   user_roles.idx_user_roles_user_id         prefix of the primary key
--   room_reactions.idx_room_reactions_message_id  prefix of the (message_id, user_id, emoji) unique key
--   gradescope_course_links.idx_gradescope_links_enrollment  prefix of the enrollment unique key(s)
--   course_chunks.idx_course_chunks_course_id prefix of idx_course_chunks_course_visibility
--   quiz_attempts.idx_quiz_attempts_user      prefix of the new idx_quiz_attempts_user_created
--   sessions.idx_sessions_user                prefix of the new idx_sessions_user_started
--
-- idx_graph_nodes_user and idx_graph_edges_user are deliberately NOT dropped:
-- the unique keys that cover them are much wider, and "all of this student's
-- nodes/edges" is the hottest graph read.
--
-- Locks. A migration is one transaction (db/migrate.py), so CREATE INDEX
-- CONCURRENTLY is not available. A plain build blocks writes to its table, not
-- reads, until this file commits; a drop takes a brief exclusive lock. Every
-- table here is small today. lock_timeout bounds the wait for each lock, so a
-- busy table fails this file cleanly (nothing applied, safe to re-run) instead
-- of queueing every request behind it.
--
-- Idempotent: IF NOT EXISTS / IF EXISTS throughout. Reverse by dropping the
-- new indexes and re-creating the dropped ones from the list above.

SET LOCAL lock_timeout = '5s';

-- ── New indexes ────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_room_messages_user_room
    ON public.room_messages (user_id, room_id);

CREATE INDEX IF NOT EXISTS idx_room_messages_reply_to
    ON public.room_messages (reply_to_id)
    WHERE reply_to_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_room_members_user
    ON public.room_members (user_id, room_id);

CREATE INDEX IF NOT EXISTS idx_room_activity_room_created
    ON public.room_activity (room_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_friendships_friend
    ON public.friendships (friend_id);

CREATE INDEX IF NOT EXISTS idx_enrollments_offering
    ON public.enrollments (offering_id, user_id);

CREATE INDEX IF NOT EXISTS idx_assignments_category
    ON public.assignments (category_id)
    WHERE category_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_quiz_context_concept
    ON public.quiz_context (concept_node_id);

-- `id DESC` matches the history page's tiebreaker (order=created_at.desc,id.desc),
-- so the page is read straight off the index with no sort.
CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user_created
    ON public.quiz_attempts (user_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_quiz_attempts_created
    ON public.quiz_attempts (created_at);

CREATE INDEX IF NOT EXISTS idx_flashcards_created
    ON public.flashcards (created_at);

CREATE INDEX IF NOT EXISTS idx_sessions_user_started
    ON public.sessions (user_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_note_concepts_concept
    ON public.note_concepts (concept_node_id);

CREATE INDEX IF NOT EXISTS idx_feedback_session
    ON public.feedback (session_id)
    WHERE session_id IS NOT NULL;

-- Matches order=created_at.desc,id on the catalog readers.
CREATE INDEX IF NOT EXISTS idx_course_chunks_catalog
    ON public.course_chunks (course_id, created_at DESC, id)
    WHERE category = 'catalog';

-- ── Redundant indexes ──────────────────────────────────────────────────────
--
-- Runs after the CREATEs above, so the two composites that replace a
-- single-column index already exist when their predecessor is checked.

DO $$
DECLARE
    cand  text;
    cover text;
BEGIN
    FOREACH cand IN ARRAY ARRAY[
        'idx_users_google_id',
        'newsletter_emails_email_idx',
        'idx_user_courses_user_id',
        'idx_user_roles_user_id',
        'idx_room_reactions_message_id',
        'idx_gradescope_links_enrollment',
        'idx_course_chunks_course_id',
        'idx_quiz_attempts_user',
        'idx_sessions_user'
    ] LOOP
        IF to_regclass(format('public.%I', cand)) IS NULL THEN
            CONTINUE;  -- already gone, or never existed here
        END IF;

        -- Another index on the same table whose leading columns are exactly
        -- this index's columns. indkey/indclass/indcollation/indoption are
        -- per-column vectors; comparing the covering index's first N entries
        -- with all N of the candidate's is the "is a prefix of" test.
        SELECT j.indexrelid::regclass::text
          INTO cover
          FROM pg_index i
          JOIN pg_class ci ON ci.oid = i.indexrelid
          JOIN pg_index j  ON j.indrelid = i.indrelid AND j.indexrelid <> i.indexrelid
          JOIN pg_class cj ON cj.oid = j.indexrelid
         WHERE i.indexrelid = to_regclass(format('public.%I', cand))
           AND NOT i.indisunique
           AND i.indpred IS NULL AND i.indexprs IS NULL
           AND i.indnatts = i.indnkeyatts
           AND j.indisvalid AND j.indisready AND j.indislive
           AND j.indpred IS NULL AND j.indexprs IS NULL
           AND cj.relam = ci.relam
           AND j.indnkeyatts >= i.indnkeyatts
           AND (string_to_array(j.indkey::text, ' '))[1:i.indnkeyatts]
               = string_to_array(i.indkey::text, ' ')
           AND (string_to_array(j.indclass::text, ' '))[1:i.indnkeyatts]
               = string_to_array(i.indclass::text, ' ')
           AND (string_to_array(j.indcollation::text, ' '))[1:i.indnkeyatts]
               = string_to_array(i.indcollation::text, ' ')
           AND (string_to_array(j.indoption::text, ' '))[1:i.indnkeyatts]
               = string_to_array(i.indoption::text, ' ')
         LIMIT 1;

        IF cover IS NULL THEN
            RAISE WARNING 'schema hardening: kept index % (no other index on its table covers it here)', cand;
            CONTINUE;
        END IF;

        EXECUTE format('DROP INDEX IF EXISTS public.%I', cand);
        RAISE NOTICE 'schema hardening: dropped index % (covered by %)', cand, cover;
    END LOOP;
END $$;
