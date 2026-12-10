-- Quiz v2: a session's title, the gist of what the quiz is for in a few
-- words ("Pointers and memory", "Midterm 2: recursion and Big-O"). Shown in
-- the question screen's top bar and in History.
--
-- title: 🔒 written by the `quiz_v2_title` agent while the session's
--   questions are being written (services/quiz_v2/wire.py::_build), from
--   the session's concept names and the student's "Studying for" choice.
--   Encrypted (services/encryption.py, AAD = table|column|row id): it is
--   derived from the student's material and what they are studying for.
--   Null = no title yet, or the agent failed; the screens then name the
--   quiz by its concepts.

ALTER TABLE quiz_v2_sessions
    ADD COLUMN IF NOT EXISTS title TEXT;
