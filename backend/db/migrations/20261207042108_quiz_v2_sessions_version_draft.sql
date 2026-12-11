-- Quiz v2: one session open in two tabs, and an answer half written when
-- the page is refreshed (handoff §3.6, §9.2).
--
-- version: counts the answers and skips a session has taken. A tab sends
--   the number it last saw with each write; when another tab has moved the
--   session on, the numbers differ and the write is refused with 409, so
--   the stale tab says "This quiz is open in another tab" instead of
--   answering a question the student has already answered elsewhere.
--   NOT NULL DEFAULT 0, so every existing session starts counting from 0.
--
-- draft_json: 🔒 the answer being written to the current question, saved
--   every few seconds and when the tab is hidden, so a refresh or a Leave
--   restores it. One draft per session: there is one current question.
--   Encrypted like the answers it becomes (services/encryption.py, AAD =
--   table|column|row id). Null = nothing being written.

ALTER TABLE quiz_v2_sessions
    ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS draft_json TEXT;
