-- Schema hardening, security: a row may only point at rows its owner owns
-- (schema audit 2026-12, security finding L3).
--
-- Six columns reference a row in another table that also has an owner, and
-- until now only Python checked that the two owners are the same student:
--
--   graph_edges.source_node_id / target_node_id -> graph_nodes
--   enrollments.syllabus_doc_id                 -> documents
--   assignments.category_id                     -> gradebook_categories
--   quiz_attempts.concept_node_id               -> graph_nodes
--   documents.folder_id                         -> document_folders
--   feedback.session_id                         -> sessions
--
-- The foreign keys say the referenced row exists; the policies checked the
-- row's own owner only. Under a student's token (`db_user_scope` = enforce)
-- a write could therefore point at another student's node, document,
-- category, folder or session: an existence oracle for their ids, and a row
-- that changes when THEY delete theirs (ON DELETE CASCADE / SET NULL).
--
-- What this does: adds "the referenced row is the caller's own (or the column
-- is NULL)" to the INSERT policy of all six tables, and to the UPDATE policy
-- of the five that can be updated (feedback has no UPDATE grant). The rest of
-- each policy is unchanged, and so is its name.
--
-- Why it is safe for the deployed code, in every flag mode:
--   * The service role bypasses RLS, so `off`, `shadow`, the sweeper, the
--     worker, the seeders and the account bundle import are not affected.
--   * Under `enforce`, every writer already passes the new clause:
--       graph_edges    services/graph_service.py::_upsert_new_edges takes both
--                      endpoints from the caller's own nodes
--                      (_existing_nodes_by_name filters on user_id).
--       enrollments    inserts never set syllabus_doc_id; the one writer of it
--                      (services/gradebook/syllabus.py) first reads the
--                      document and refuses one that is not the caller's.
--       assignments    routes/gradebook.py checks _owned_category on create
--                      and patch; the syllabus apply writes NULL; the
--                      Gradescope sync picks from the enrollment's own
--                      categories.
--       quiz_attempts  services/quiz/generation.py reads the node with the
--                      caller's user_id before any attempt row is written.
--       documents      the upload insert never sets folder_id; the Library
--                      PATCH passes it through validated_folder_id.
--       feedback       routes/feedback.py drops a session_id that is not the
--                      caller's before it inserts.
--
-- Existing rows. WITH CHECK on UPDATE judges the whole new row, so a row
-- that ALREADY points at someone else's parent would fail every later update
-- of it, whatever column that update touches. No deployed writer creates
-- such a row, but this file does not assume the data is clean: for each
-- table it counts the rows that would fail, and where there are any it
-- leaves that table's UPDATE policy as it was and raises a WARNING with the
-- count (the INSERT policy is still tightened; new rows cannot be affected
-- by old ones). The five counts at the top of the block are the queries to
-- run by hand beforehand.
-- An environment that was skipped gets the UPDATE clause from a later
-- migration that repeats the guarded block once the rows are resolved.
--
-- The subqueries in the new clauses read the parent table as the caller, so
-- the parent's own-row SELECT policy applies to them as well; the owner
-- predicate is spelled out anyway so the clause does not depend on that.
--
-- Idempotent (DROP POLICY IF EXISTS + CREATE POLICY in one DO block that
-- returns early without the `authenticated` role). Reads row counts; changes
-- no row.
--
-- Reverse (by hand, as the migration role): re-run the *_insert_own and
-- *_update_own statements for these six tables from
-- 20261108094129_rls_policies.sql.

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
    bad_edges       bigint;
    bad_enrollments bigint;
    bad_assignments bigint;
    bad_attempts    bigint;
    bad_documents   bigint;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        RAISE NOTICE 'no authenticated role: owned-reference policies skipped';
        RETURN;
    END IF;

    -- ── Rows that would fail the new UPDATE clause (all counts first, so the
    --    policy changes below hold their locks for as short a time as possible).
    SELECT count(*) INTO bad_edges
      FROM public.graph_edges e
     WHERE NOT EXISTS (SELECT 1 FROM public.graph_nodes n
                        WHERE n.id = e.source_node_id AND n.user_id = e.user_id)
        OR NOT EXISTS (SELECT 1 FROM public.graph_nodes n
                        WHERE n.id = e.target_node_id AND n.user_id = e.user_id);

    SELECT count(*) INTO bad_enrollments
      FROM public.enrollments e
     WHERE e.syllabus_doc_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.documents d
                        WHERE d.id = e.syllabus_doc_id AND d.user_id = e.user_id);

    SELECT count(*) INTO bad_assignments
      FROM public.assignments a
      JOIN public.enrollments ae ON ae.id = a.enrollment_id
     WHERE a.category_id IS NOT NULL
       AND NOT EXISTS (SELECT 1
                         FROM public.gradebook_categories c
                         JOIN public.enrollments ce ON ce.id = c.enrollment_id
                        WHERE c.id = a.category_id AND ce.user_id = ae.user_id);

    SELECT count(*) INTO bad_attempts
      FROM public.quiz_attempts q
     WHERE q.concept_node_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.graph_nodes n
                        WHERE n.id = q.concept_node_id AND n.user_id = q.user_id);

    SELECT count(*) INTO bad_documents
      FROM public.documents d
     WHERE d.folder_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.document_folders f
                        WHERE f.id = d.folder_id AND f.user_id = d.user_id);

    -- ── graph_edges: both endpoints are the caller's nodes ──────────────────
    EXECUTE $q$DROP POLICY IF EXISTS graph_edges_insert_own ON public.graph_edges$q$;
    EXECUTE $q$CREATE POLICY graph_edges_insert_own ON public.graph_edges FOR INSERT TO authenticated
        WITH CHECK (user_id = (SELECT app_auth.uid())
            AND EXISTS (SELECT 1 FROM public.graph_nodes n
                         WHERE n.id = graph_edges.source_node_id AND n.user_id = (SELECT app_auth.uid()))
            AND EXISTS (SELECT 1 FROM public.graph_nodes n
                         WHERE n.id = graph_edges.target_node_id AND n.user_id = (SELECT app_auth.uid())))$q$;
    IF bad_edges > 0 THEN
        RAISE WARNING 'graph_edges: % row(s) join a node of another user; graph_edges_update_own left unchanged', bad_edges;
    ELSE
        EXECUTE $q$DROP POLICY IF EXISTS graph_edges_update_own ON public.graph_edges$q$;
        EXECUTE $q$CREATE POLICY graph_edges_update_own ON public.graph_edges FOR UPDATE TO authenticated
            USING (user_id = (SELECT app_auth.uid()))
            WITH CHECK (user_id = (SELECT app_auth.uid())
                AND EXISTS (SELECT 1 FROM public.graph_nodes n
                             WHERE n.id = graph_edges.source_node_id AND n.user_id = (SELECT app_auth.uid()))
                AND EXISTS (SELECT 1 FROM public.graph_nodes n
                             WHERE n.id = graph_edges.target_node_id AND n.user_id = (SELECT app_auth.uid())))$q$;
    END IF;

    -- ── enrollments: the syllabus document is the caller's ──────────────────
    EXECUTE $q$DROP POLICY IF EXISTS enrollments_insert_own ON public.enrollments$q$;
    EXECUTE $q$CREATE POLICY enrollments_insert_own ON public.enrollments FOR INSERT TO authenticated
        WITH CHECK (user_id = (SELECT app_auth.uid())
            AND (syllabus_doc_id IS NULL
                 OR EXISTS (SELECT 1 FROM public.documents d
                             WHERE d.id = enrollments.syllabus_doc_id AND d.user_id = (SELECT app_auth.uid()))))$q$;
    IF bad_enrollments > 0 THEN
        RAISE WARNING 'enrollments: % row(s) name a syllabus document of another user; enrollments_update_own left unchanged', bad_enrollments;
    ELSE
        EXECUTE $q$DROP POLICY IF EXISTS enrollments_update_own ON public.enrollments$q$;
        EXECUTE $q$CREATE POLICY enrollments_update_own ON public.enrollments FOR UPDATE TO authenticated
            USING (user_id = (SELECT app_auth.uid()))
            WITH CHECK (user_id = (SELECT app_auth.uid())
                AND (syllabus_doc_id IS NULL
                     OR EXISTS (SELECT 1 FROM public.documents d
                                 WHERE d.id = enrollments.syllabus_doc_id AND d.user_id = (SELECT app_auth.uid()))))$q$;
    END IF;

    -- ── assignments: the category sits in one of the caller's enrollments ───
    EXECUTE $q$DROP POLICY IF EXISTS assignments_insert_own ON public.assignments$q$;
    EXECUTE $q$CREATE POLICY assignments_insert_own ON public.assignments FOR INSERT TO authenticated
        WITH CHECK ((SELECT app_auth.owns_enrollment(enrollment_id))
            AND (category_id IS NULL
                 OR EXISTS (SELECT 1 FROM public.gradebook_categories c
                             WHERE c.id = assignments.category_id
                               AND app_auth.owns_enrollment(c.enrollment_id))))$q$;
    IF bad_assignments > 0 THEN
        RAISE WARNING 'assignments: % row(s) name a category of another user; assignments_update_own left unchanged', bad_assignments;
    ELSE
        EXECUTE $q$DROP POLICY IF EXISTS assignments_update_own ON public.assignments$q$;
        EXECUTE $q$CREATE POLICY assignments_update_own ON public.assignments FOR UPDATE TO authenticated
            USING ((SELECT app_auth.owns_enrollment(enrollment_id)))
            WITH CHECK ((SELECT app_auth.owns_enrollment(enrollment_id))
                AND (category_id IS NULL
                     OR EXISTS (SELECT 1 FROM public.gradebook_categories c
                                 WHERE c.id = assignments.category_id
                                   AND app_auth.owns_enrollment(c.enrollment_id))))$q$;
    END IF;

    -- ── quiz_attempts: the concept node is the caller's ─────────────────────
    EXECUTE $q$DROP POLICY IF EXISTS quiz_attempts_insert_own ON public.quiz_attempts$q$;
    EXECUTE $q$CREATE POLICY quiz_attempts_insert_own ON public.quiz_attempts FOR INSERT TO authenticated
        WITH CHECK (user_id = (SELECT app_auth.uid())
            AND (concept_node_id IS NULL
                 OR EXISTS (SELECT 1 FROM public.graph_nodes n
                             WHERE n.id = quiz_attempts.concept_node_id AND n.user_id = (SELECT app_auth.uid()))))$q$;
    IF bad_attempts > 0 THEN
        RAISE WARNING 'quiz_attempts: % row(s) name a concept node of another user; quiz_attempts_update_own left unchanged', bad_attempts;
    ELSE
        EXECUTE $q$DROP POLICY IF EXISTS quiz_attempts_update_own ON public.quiz_attempts$q$;
        EXECUTE $q$CREATE POLICY quiz_attempts_update_own ON public.quiz_attempts FOR UPDATE TO authenticated
            USING (user_id = (SELECT app_auth.uid()))
            WITH CHECK (user_id = (SELECT app_auth.uid())
                AND (concept_node_id IS NULL
                     OR EXISTS (SELECT 1 FROM public.graph_nodes n
                                 WHERE n.id = quiz_attempts.concept_node_id AND n.user_id = (SELECT app_auth.uid()))))$q$;
    END IF;

    -- ── documents: the folder is the caller's ───────────────────────────────
    EXECUTE $q$DROP POLICY IF EXISTS documents_insert_own ON public.documents$q$;
    EXECUTE $q$CREATE POLICY documents_insert_own ON public.documents FOR INSERT TO authenticated
        WITH CHECK (user_id = (SELECT app_auth.uid())
            AND (folder_id IS NULL
                 OR EXISTS (SELECT 1 FROM public.document_folders f
                             WHERE f.id = documents.folder_id AND f.user_id = (SELECT app_auth.uid()))))$q$;
    IF bad_documents > 0 THEN
        RAISE WARNING 'documents: % row(s) sit in a folder of another user; documents_update_own left unchanged', bad_documents;
    ELSE
        EXECUTE $q$DROP POLICY IF EXISTS documents_update_own ON public.documents$q$;
        EXECUTE $q$CREATE POLICY documents_update_own ON public.documents FOR UPDATE TO authenticated
            USING (user_id = (SELECT app_auth.uid()))
            WITH CHECK (user_id = (SELECT app_auth.uid())
                AND (folder_id IS NULL
                     OR EXISTS (SELECT 1 FROM public.document_folders f
                                 WHERE f.id = documents.folder_id AND f.user_id = (SELECT app_auth.uid()))))$q$;
    END IF;

    -- ── feedback: the tutor session is the caller's (INSERT only) ───────────
    EXECUTE $q$DROP POLICY IF EXISTS feedback_insert_own ON public.feedback$q$;
    EXECUTE $q$CREATE POLICY feedback_insert_own ON public.feedback FOR INSERT TO authenticated
        WITH CHECK (user_id = (SELECT app_auth.uid())
            AND (session_id IS NULL
                 OR EXISTS (SELECT 1 FROM public.sessions s
                             WHERE s.id = feedback.session_id AND s.user_id = (SELECT app_auth.uid()))))$q$;
END $$;
