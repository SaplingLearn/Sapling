-- Quiz v2 (docs/design/quiz-v2.md) ships dark: the flag defaults OFF, so with
-- this migration applied and the code merged, every student still gets the old
-- quiz.
--
-- `quiz_v2` is PER USER: it is rolled out staff -> 10% -> 50% -> 100%
-- (spec §14), so per-user rules and the percentage bucket both apply. It is
-- client-visible because /quiz has to choose which root to render.
INSERT INTO feature_flags (key, default_variant) VALUES ('quiz_v2', 'off')
ON CONFLICT (key) DO NOTHING;
