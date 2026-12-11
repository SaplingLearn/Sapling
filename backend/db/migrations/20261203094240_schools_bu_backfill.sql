-- Give the catalog its school where it has none (production's shape).
--
-- 0019 created `schools` and 0020 created the abstract `courses` catalog with
-- a nullable `school_id`, back-filled NULL. No migration ever seeded a school:
-- staging got `school-bu` from an out-of-band import, production never did.
-- Read-only counts on 2026-12-03: production has 0 rows in `schools` and all
-- 8,192 courses with school_id NULL; staging has `school-bu` on 8,507 courses.
--
-- Why it matters now:
--   * UNIQUE (school_id, course_code) treats NULLs as distinct, so with a NULL
--     school the catalog has NO uniqueness on course_code at all.
--   * #980 (20261203060408) scopes the shared RAG pool by the school of the
--     source document's course. It compares with IS NOT DISTINCT FROM, so an
--     all-NULL catalog behaves as one school and keeps working; but the first
--     course added WITH a school (a second school, or one created by the
--     offerings sync) would split classmates from their own pool.
--   * the offerings sync and school-scoped reads look a school up by slug.
--
-- What this does, and only when it is unambiguous:
--   1. ensures the Boston University row exists, under the SAME id and slug
--      staging already uses (`school-bu` / `boston-university`), so the two
--      environments agree and the account copy's catalog remap lines up;
--   2. if NO course has a school yet (the production shape: the whole catalog
--      is BU's), stamps every course with it. If any course already has a
--      school (staging, local seeds, CI fixtures) it stamps nothing: a NULL
--      there is somebody's deliberate fixture, not BU's catalog.
--
-- `courses.school_id` stays nullable and its UNIQUE unchanged: tightening it
-- (NOT NULL / NULLS NOT DISTINCT) waits until this is verified on production.
--
-- Deploy order: safe either way for the RAG pool. #980's helper compares
-- school ids with IS NOT DISTINCT FROM, and a catalog that moves from "all
-- NULL" to "all school-bu" in one statement answers that comparison the same
-- before and after. It rewrites one reference column and removes nothing.
--
-- NOT the same before and after: the school-scoped SOCIAL reads.
-- `academics.school_peer_user_ids` drops a NULL school and answers "no
-- peers", so on an all-NULL catalog (production) the student directory,
-- partner matching, friend requests, the school leaderboard and profiles set
-- to "school" visibility all show nobody. Stamping the catalog gives every
-- enrolled student the same school, and those surfaces start working there
-- as they already do on staging, with no code deploy. That is a visibility
-- change on production: applying this migration there is the decision to
-- make it. (`hide_social` hides the Social destination but not the friends
-- routes or profile visibility.)
INSERT INTO schools (id, name, slug)
VALUES ('school-bu', 'Boston University', 'boston-university')
ON CONFLICT DO NOTHING;

DO $$
DECLARE
    v_bu   TEXT;
    v_rows BIGINT;
BEGIN
    SELECT id INTO v_bu FROM schools WHERE slug = 'boston-university';
    IF v_bu IS NULL THEN
        RAISE NOTICE 'schools_bu_backfill: no boston-university row (id taken by another slug?); nothing stamped';
        RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM courses WHERE school_id IS NOT NULL) THEN
        RAISE NOTICE 'schools_bu_backfill: some courses already have a school; NULL ones left as they are';
        RETURN;
    END IF;
    -- With a NULL school UNIQUE (school_id, course_code) never fired, so the
    -- same code could have been inserted twice. Stamping both would violate
    -- it and fail the whole migration run; leave the catalog as it is and say
    -- so (production had no such pair on 2026-12-03).
    IF EXISTS (SELECT 1 FROM courses GROUP BY course_code HAVING count(*) > 1) THEN
        RAISE WARNING 'schools_bu_backfill: duplicate course_code rows; nothing stamped, de-duplicate first';
        RETURN;
    END IF;
    UPDATE courses SET school_id = v_bu WHERE school_id IS NULL;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    RAISE NOTICE 'schools_bu_backfill: stamped % course(s) with %', v_rows, v_bu;
END $$;
