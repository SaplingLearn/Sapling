-- Quiz v2 (docs/design/quiz-v2.md) ships dark: both flags default OFF, so with
-- this migration applied and the code merged, every student still gets the old
-- quiz and the old XP numbers.
--
-- `quiz_v2` is PER USER: it is rolled out staff -> 10% -> 50% -> 100%
-- (spec §14), so per-user rules and the percentage bucket both apply. It is
-- client-visible because /quiz has to choose which root to render.
INSERT INTO feature_flags (key, default_variant) VALUES ('quiz_v2', 'off')
ON CONFLICT (key) DO NOTHING;

-- `mastery_xp` replaces the activity-XP ledger with 1,000 x the mastery the
-- knowledge graph shows (spec §9.4). It is turned on for EVERYONE at once,
-- never by percentage: two students on different XP scales would make the
-- leaderboard meaningless. Client-visible: the XP chip, the hero card and the
-- daily-goal ring all read the scale from it.
--
-- Turning it back off is lossless. award_xp keeps writing xp_events the whole
-- time; while this is on those rows are simply not counted.
INSERT INTO feature_flags (key, default_variant) VALUES ('mastery_xp', 'off')
ON CONFLICT (key) DO NOTHING;
