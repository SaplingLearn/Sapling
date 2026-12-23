-- Achievements redesign (owner design, December 2026; the Claude Design board
-- "Sapling Achievements Redesign").
--
-- 1. A badge can level up. `track` names the badge a row belongs to and `tier`
--    its place on it (1 = first): Kindling, On Fire, Bonfire, Wildfire and
--    Eternal Flame are the five tiers of one Streak badge. Every catalog row
--    gets a track, a one-tier badge included, so the app groups by track
--    alone; a row with no track (one an admin made in the wiki) is its own
--    badge. `track` also names the badge's art (`/achievements/badges/<track>.svg`).
-- 2. Six categories replace four, one per part of the app a badge rewards:
--    habits, practice, mastery, toolkit, community, rare. Rows outside the
--    catalog move by the old category's nearest new one.
-- 3. `lore` (the line of personality under a badge), `hint` (what a secret
--    badge shows before it is found) and `is_limited` (a badge only earnable
--    at certain times, Finals Survivor) are new and optional.
-- 4. The catalog itself: existing slugs keep their rows, so every badge
--    anyone has earned stays theirs; some are renamed to the tier they now
--    are (marathon is Bonfire, popular is Social Butterfly, mentor is Top
--    Seed). XP already paid is untouched. New rows are added.
-- 5. Each catalog row's triggers are replaced by the one below. New trigger
--    types are read by services/achievement_service.py::_STAT_READERS:
--    streak_rebuilt, quiz_perfect_score, study_guides_saved, notes_created,
--    calendar_items_added, grades_logged, seasonal_study_days,
--    session_sunday_night, return_after_days. planner_semesters has no
--    reader yet (Course Planner is not built), so Map It Out ships as a draft.
--    Top Seed stays an admin grant: there is no per-room weekly leaderboard.
-- 6. The generic `secret` badge is retired (draft): Sunday Scaries and Touch
--    Grass are the secrets now.

SET LOCAL lock_timeout = '5s';

ALTER TABLE achievements
    ADD COLUMN IF NOT EXISTS track      TEXT,
    ADD COLUMN IF NOT EXISTS tier       SMALLINT,
    ADD COLUMN IF NOT EXISTS lore       TEXT,
    ADD COLUMN IF NOT EXISTS hint       TEXT,
    ADD COLUMN IF NOT EXISTS is_limited BOOLEAN NOT NULL DEFAULT false;

-- Categories: lift the old rule, move every row, then add the new rule NOT
-- VALID and validate it on its own (a row that still breaks it, which the
-- UPDATE makes impossible, would drop the rule again with a warning).
ALTER TABLE achievements DROP CONSTRAINT IF EXISTS achievements_category_check;

UPDATE achievements SET category = CASE category
    WHEN 'activity'  THEN 'habits'
    WHEN 'social'    THEN 'community'
    WHEN 'milestone' THEN 'mastery'
    WHEN 'special'   THEN 'rare'
    ELSE category END
WHERE category IN ('activity', 'social', 'milestone', 'special');

ALTER TABLE achievements ADD CONSTRAINT achievements_category_check
    CHECK (category IN ('habits', 'practice', 'mastery', 'toolkit', 'community', 'rare')) NOT VALID;

DO $$
DECLARE bad INT;
BEGIN
    SELECT count(*) INTO bad FROM achievements
     WHERE category IS NOT NULL
       AND category NOT IN ('habits', 'practice', 'mastery', 'toolkit', 'community', 'rare');
    IF bad = 0 THEN
        ALTER TABLE achievements VALIDATE CONSTRAINT achievements_category_check;
    ELSE
        RAISE WARNING 'achievements: % row(s) outside the six categories; dropping the rule', bad;
        ALTER TABLE achievements DROP CONSTRAINT achievements_category_check;
    END IF;
END $$;

ALTER TABLE achievements DROP CONSTRAINT IF EXISTS achievements_tier_positive;
ALTER TABLE achievements ADD CONSTRAINT achievements_tier_positive
    CHECK (tier IS NULL OR tier >= 1) NOT VALID;
ALTER TABLE achievements VALIDATE CONSTRAINT achievements_tier_positive;

-- The catalog.
INSERT INTO achievements (slug, name, description, category, rarity, is_secret, xp_reward,
                          sort_order, status, track, tier, lore, hint, is_limited) VALUES
  ('streak-3', 'Kindling', 'Study 3 days in a row.', 'habits', 'common', false, 20, 0, 'live', 'streak', 1, 'Every big fire started as someone who refused to skip a Tuesday.', NULL, false),
  ('on-fire', 'On Fire', 'Study 7 days in a row.', 'habits', 'uncommon', false, 60, 1, 'live', 'streak', 2, 'Every big fire started as someone who refused to skip a Tuesday.', NULL, false),
  ('marathon', 'Bonfire', 'Study 30 days in a row.', 'habits', 'rare', false, 150, 2, 'live', 'streak', 3, 'Every big fire started as someone who refused to skip a Tuesday.', NULL, false),
  ('wildfire', 'Wildfire', 'Study 60 days in a row.', 'habits', 'epic', false, 300, 3, 'live', 'streak', 4, 'Every big fire started as someone who refused to skip a Tuesday.', NULL, false),
  ('streak-100', 'Eternal Flame', 'Study 100 days in a row.', 'habits', 'legendary', false, 500, 4, 'live', 'streak', 5, 'Every big fire started as someone who refused to skip a Tuesday.', NULL, false),
  ('perfect-week', 'Perfect Week', 'Hit your daily XP goal 7 days in a row.', 'habits', 'rare', false, 150, 5, 'live', 'perfect-week', 1, 'Seven for seven. Your calendar has never looked this smug.', NULL, false),
  ('perfect-month', 'Perfect Month', 'Hit your daily XP goal 30 days in a row.', 'habits', 'epic', false, 300, 6, 'live', 'perfect-week', 2, 'Seven for seven. Your calendar has never looked this smug.', NULL, false),
  ('early-bird', 'Early Bird', 'Finish a study session before 7am.', 'habits', 'uncommon', false, 60, 7, 'live', 'early-bird', 1, 'The worm never stood a chance.', NULL, false),
  ('night-owl', 'Night Owl', 'Finish a study session after midnight.', 'habits', 'uncommon', false, 60, 8, 'live', 'night-owl', 1, 'Whooo is still up? You. It is you.', NULL, false),
  ('deep-focus', 'Deep Focus', 'Study for two hours in a single session.', 'habits', 'rare', false, 120, 9, 'live', 'deep-focus', 1, 'Two hours, one tab. Allegedly.', NULL, false),
  ('golden-hour', 'Golden Hour', 'Earn 500 XP in a single day.', 'habits', 'rare', false, 150, 10, 'live', 'golden-hour', 1, 'Some days everything clicks. This is proof it happened.', NULL, false),
  ('comeback', 'Second Wind', 'Lose a streak, then build it back to 7 days.', 'habits', 'rare', false, 150, 11, 'live', 'second-wind', 1, 'Dandelions get mowed on Monday and are back by Thursday. Be the dandelion.', NULL, false),
  ('quiz-1', 'Pop Quiz', 'Complete your first quiz.', 'practice', 'common', false, 20, 12, 'live', 'quiz', 1, 'You have started predicting the trick questions.', NULL, false),
  ('quiz-10', 'Quiz Whiz', 'Complete 10 quizzes.', 'practice', 'uncommon', false, 60, 13, 'live', 'quiz', 2, 'You have started predicting the trick questions.', NULL, false),
  ('quiz-50', 'Quizzard', 'Complete 50 quizzes.', 'practice', 'rare', false, 150, 14, 'live', 'quiz', 3, 'You have started predicting the trick questions.', NULL, false),
  ('quiz-master', 'Quiz Master', 'Complete 100 quizzes.', 'practice', 'epic', false, 250, 15, 'live', 'quiz', 4, 'You have started predicting the trick questions.', NULL, false),
  ('bullseye', 'Bullseye', 'Score 100% on a quiz with 10 or more questions.', 'practice', 'rare', false, 120, 16, 'live', 'bullseye', 1, 'No notes. Well, yes notes. That was the point.', NULL, false),
  ('flash', 'Quick Draw', 'Review 100 flashcards.', 'practice', 'common', false, 30, 17, 'live', 'flashcards', 1, 'Recall gets sharper every pass. So do you.', NULL, false),
  ('flashcards-500', 'Card Shark', 'Review 500 flashcards.', 'practice', 'rare', false, 150, 18, 'live', 'flashcards', 2, 'Recall gets sharper every pass. So do you.', NULL, false),
  ('flashcards-2000', 'Total Recall', 'Review 2,000 flashcards.', 'practice', 'epic', false, 300, 19, 'live', 'flashcards', 3, 'Recall gets sharper every pass. So do you.', NULL, false),
  ('first-steps', 'Icebreaker', 'Finish your first tutor session with Clov.', 'practice', 'common', false, 20, 20, 'live', 'tutor', 1, 'Clov does not have favorites. Clov absolutely has favorites.', NULL, false),
  ('tutor-10', 'Office Hours', 'Finish 10 tutor sessions with Clov.', 'practice', 'uncommon', false, 60, 21, 'live', 'tutor', 2, 'Clov does not have favorites. Clov absolutely has favorites.', NULL, false),
  ('tutor-50', 'Teacher''s Pet', 'Finish 50 tutor sessions with Clov.', 'practice', 'rare', false, 150, 22, 'live', 'tutor', 3, 'Clov does not have favorites. Clov absolutely has favorites.', NULL, false),
  ('field-guide', 'Field Guide', 'Save an AI study guide to your library.', 'practice', 'uncommon', false, 60, 23, 'live', 'field-guide', 1, 'Now you know what you are looking at.', NULL, false),
  ('rooted', 'Rooted', 'Master 10 concepts.', 'mastery', 'uncommon', false, 80, 24, 'live', 'concepts', 1, 'What you cannot see is doing most of the work.', NULL, false),
  ('branching', 'Branching Out', 'Master 50 concepts.', 'mastery', 'rare', false, 180, 25, 'live', 'concepts', 2, 'What you cannot see is doing most of the work.', NULL, false),
  ('canopy', 'Canopy', 'Master 100 concepts.', 'mastery', 'epic', false, 280, 26, 'live', 'concepts', 3, 'What you cannot see is doing most of the work.', NULL, false),
  ('web-25', 'First Threads', 'Grow your knowledge graph to 25 concepts.', 'mastery', 'common', false, 30, 27, 'live', 'knowledge-web', 1, 'Everything connects eventually. The spider is just along for the ride.', NULL, false),
  ('web-100', 'Knowledge Web', 'Grow your knowledge graph to 100 concepts.', 'mastery', 'rare', false, 150, 28, 'live', 'knowledge-web', 2, 'Everything connects eventually. The spider is just along for the ride.', NULL, false),
  ('web', 'Grand Tapestry', 'Grow your knowledge graph to 200 concepts.', 'mastery', 'epic', false, 300, 29, 'live', 'knowledge-web', 3, 'Everything connects eventually. The spider is just along for the ride.', NULL, false),
  ('sprout', 'Sprouted', 'Reach Level 5.', 'mastery', 'common', false, 25, 30, 'live', 'growth', 1, 'Count the rings. Every one was a semester somebody survived.', NULL, false),
  ('rings', 'Seasoned', 'Reach Level 15.', 'mastery', 'rare', false, 180, 31, 'live', 'growth', 2, 'Count the rings. Every one was a semester somebody survived.', NULL, false),
  ('old-growth', 'Old Growth', 'Reach Level 50.', 'mastery', 'legendary', false, 500, 32, 'live', 'growth', 3, 'Count the rings. Every one was a semester somebody survived.', NULL, false),
  ('grade-a', 'Top Marks', 'Finish a course with an A in Grades.', 'mastery', 'uncommon', false, 100, 33, 'live', 'top-marks', 1, 'Fridge-worthy.', NULL, false),
  ('polymath', 'Polymath', 'Master concepts in five different courses.', 'mastery', 'legendary', false, 500, 34, 'live', 'polymath', 1, 'A tool for every occasion, and the corkscrew for after finals.', NULL, false),
  ('library-5', 'Paper Trail', 'Upload 5 documents to your library.', 'toolkit', 'common', false, 20, 35, 'live', 'library', 1, 'The worm has read all of them. The worm has notes.', NULL, false),
  ('library-25', 'Bookworm', 'Upload 25 documents to your library.', 'toolkit', 'uncommon', false, 80, 36, 'live', 'library', 2, 'The worm has read all of them. The worm has notes.', NULL, false),
  ('library-75', 'Head Librarian', 'Upload 75 documents to your library.', 'toolkit', 'rare', false, 180, 37, 'live', 'library', 3, 'The worm has read all of them. The worm has notes.', NULL, false),
  ('notes-1', 'Scribbler', 'Take your first note in Notetaker.', 'toolkit', 'common', false, 20, 38, 'live', 'notes', 1, 'Future you can read this handwriting.', NULL, false),
  ('notes-10', 'Noted', 'Take 10 notes in Notetaker.', 'toolkit', 'uncommon', false, 60, 39, 'live', 'notes', 2, 'Future you can read this handwriting.', NULL, false),
  ('notes-50', 'Ink Well', 'Take 50 notes in Notetaker.', 'toolkit', 'rare', false, 150, 40, 'live', 'notes', 3, 'Future you can read this handwriting.', NULL, false),
  ('ahead-of-schedule', 'Ahead of Schedule', 'Add 10 assignments to your calendar.', 'toolkit', 'uncommon', false, 60, 41, 'live', 'schedule', 1, 'Nothing is due tomorrow if you saw it coming last week.', NULL, false),
  ('map-it-out', 'Map It Out', 'Plan a full semester in Course Planner.', 'toolkit', 'uncommon', false, 60, 42, 'draft', 'planner', 1, 'X marks graduation.', NULL, false),
  ('number-cruncher', 'Number Cruncher', 'Log 25 graded assignments in Grades.', 'toolkit', 'uncommon', false, 70, 43, 'live', 'number-cruncher', 1, 'It did the math so you can stop refreshing the portal.', NULL, false),
  ('first-friend', 'Plus One', 'Add your first friend.', 'community', 'common', false, 20, 44, 'live', 'friends', 1, 'Learning grows in company.', NULL, false),
  ('friends-5', 'Well-Connected', 'Add 5 friends.', 'community', 'uncommon', false, 80, 45, 'live', 'friends', 2, 'Learning grows in company.', NULL, false),
  ('popular', 'Social Butterfly', 'Add 10 friends.', 'community', 'rare', false, 150, 46, 'live', 'friends', 3, 'Learning grows in company.', NULL, false),
  ('study-circle', 'Study Circle', 'Join your first study room.', 'community', 'uncommon', false, 60, 47, 'live', 'study-circle', 1, 'A ring of mushrooms is a fairy ring. A ring of students is a study room.', NULL, false),
  ('helping-hand', 'Helping Hand', 'Answer a question in someone else''s study room.', 'community', 'uncommon', false, 70, 48, 'live', 'helping-hand', 1, 'Somebody''s seedling made it because of you.', NULL, false),
  ('room-leader', 'Grovekeeper', 'Create a study room that five people join.', 'community', 'rare', false, 150, 49, 'live', 'grovekeeper', 1, 'No dues. No secret handshake. Okay, one secret handshake.', NULL, false),
  ('social-butterfly', 'Cross-Pollinator', 'Stay active in five study rooms.', 'community', 'epic', false, 250, 50, 'live', 'cross-pollinator', 1, 'Carrying good ideas from one room to the next.', NULL, false),
  ('mentor', 'Top Seed', 'Finish first on a study room''s weekly leaderboard.', 'community', 'epic', false, 280, 51, 'live', 'top-seed', 1, 'Seeded first. Literally.', NULL, false),
  ('methuselah', 'Methuselah', 'Awarded to founding members from Sapling''s earliest days.', 'rare', 'legendary', false, 300, 52, 'live', 'methuselah', 1, 'Named for a bristlecone pine in California, about 4,800 years old and still growing.', NULL, false),
  ('bug-catcher', 'Bug Catcher', 'Report a bug the Sapling team confirms.', 'rare', 'rare', false, 150, 53, 'live', 'bug-catcher', 1, 'Not every bug is welcome in the garden.', NULL, false),
  ('finals-survivor', 'Finals Survivor', 'Study on five days during finals week.', 'rare', 'epic', false, 250, 54, 'live', 'finals-survivor', 1, 'Stay afloat. It is almost over.', NULL, true),
  ('sunday-scaries', 'Sunday Scaries', 'Finish a study session after 9pm on a Sunday.', 'rare', 'epic', true, 200, 55, 'live', 'sunday-scaries', 1, 'Monday is coming either way. You might as well be ready.', 'It shows up at the end of the weekend.', false),
  ('touch-grass', 'Touch Grass', 'Come back to study after two weeks away.', 'rare', 'rare', true, 100, 56, 'live', 'touch-grass', 1, 'Welcome back. The grass says hi.', 'Some things you only find by stepping away.', false)
ON CONFLICT (slug) DO UPDATE SET
    name        = EXCLUDED.name,
    description = EXCLUDED.description,
    category    = EXCLUDED.category,
    rarity      = EXCLUDED.rarity,
    is_secret   = EXCLUDED.is_secret,
    xp_reward   = EXCLUDED.xp_reward,
    sort_order  = EXCLUDED.sort_order,
    status      = EXCLUDED.status,
    track       = EXCLUDED.track,
    tier        = EXCLUDED.tier,
    lore        = EXCLUDED.lore,
    hint        = EXCLUDED.hint,
    is_limited  = EXCLUDED.is_limited;

-- One trigger per catalog row, replacing whatever it had.
CREATE TEMP TABLE achievement_catalog_triggers (slug TEXT, trigger_type TEXT, trigger_threshold INT)
    ON COMMIT DROP;
INSERT INTO achievement_catalog_triggers (slug, trigger_type, trigger_threshold) VALUES
    ('streak-3', 'login_streak', 3),
    ('on-fire', 'login_streak', 7),
    ('marathon', 'login_streak', 30),
    ('wildfire', 'login_streak', 60),
    ('streak-100', 'login_streak', 100),
    ('perfect-week', 'goal_streak', 7),
    ('perfect-month', 'goal_streak', 30),
    ('early-bird', 'session_before_hour', 7),
    ('night-owl', 'session_after_midnight', 1),
    ('deep-focus', 'session_minutes', 120),
    ('golden-hour', 'xp_in_day', 500),
    ('comeback', 'streak_rebuilt', 7),
    ('quiz-1', 'quizzes_completed', 1),
    ('quiz-10', 'quizzes_completed', 10),
    ('quiz-50', 'quizzes_completed', 50),
    ('quiz-master', 'quizzes_completed', 100),
    ('bullseye', 'quiz_perfect_score', 1),
    ('flash', 'flashcards_reviewed', 100),
    ('flashcards-500', 'flashcards_reviewed', 500),
    ('flashcards-2000', 'flashcards_reviewed', 2000),
    ('first-steps', 'session_count', 1),
    ('tutor-10', 'session_count', 10),
    ('tutor-50', 'session_count', 50),
    ('field-guide', 'study_guides_saved', 1),
    ('rooted', 'concepts_mastered', 10),
    ('branching', 'concepts_mastered', 50),
    ('canopy', 'concepts_mastered', 100),
    ('web-25', 'graph_nodes_count', 25),
    ('web-100', 'graph_nodes_count', 100),
    ('web', 'graph_nodes_count', 200),
    ('sprout', 'level', 5),
    ('rings', 'level', 15),
    ('old-growth', 'level', 50),
    ('grade-a', 'course_grade_a', 1),
    ('polymath', 'courses_with_mastery', 5),
    ('library-5', 'documents_uploaded', 5),
    ('library-25', 'documents_uploaded', 25),
    ('library-75', 'documents_uploaded', 75),
    ('notes-1', 'notes_created', 1),
    ('notes-10', 'notes_created', 10),
    ('notes-50', 'notes_created', 50),
    ('ahead-of-schedule', 'calendar_items_added', 10),
    ('map-it-out', 'planner_semesters', 1),
    ('number-cruncher', 'grades_logged', 25),
    ('first-friend', 'friends_count', 1),
    ('friends-5', 'friends_count', 5),
    ('popular', 'friends_count', 10),
    ('study-circle', 'rooms_joined', 1),
    ('helping-hand', 'room_replies', 1),
    ('room-leader', 'owned_room_members', 5),
    ('social-butterfly', 'rooms_active', 5),
    ('mentor', 'manual_admin_grant', 1),
    ('methuselah', 'manual_admin_grant', 1),
    ('bug-catcher', 'manual_admin_grant', 1),
    ('finals-survivor', 'seasonal_study_days', 5),
    ('sunday-scaries', 'session_sunday_night', 1),
    ('touch-grass', 'return_after_days', 14);

DELETE FROM achievement_triggers t
 USING achievements a, achievement_catalog_triggers c
 WHERE t.achievement_id = a.id AND a.slug = c.slug;

INSERT INTO achievement_triggers (achievement_id, trigger_type, trigger_threshold)
SELECT a.id, c.trigger_type, c.trigger_threshold
  FROM achievement_catalog_triggers c JOIN achievements a ON a.slug = c.slug;

-- The generic secret badge is retired; its earners keep the row.
UPDATE achievements SET status = 'draft' WHERE slug = 'secret';
