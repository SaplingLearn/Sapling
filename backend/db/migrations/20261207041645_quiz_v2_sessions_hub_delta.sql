-- Quiz v2: what a finished quiz changed on the Study hub (handoff §8.6).
--
-- After a quiz the hub is opened as /study?after=<session> and plays one
-- short update: the concepts the quiz practised move from where they were
-- to where they are. "Where they are" has to be what it was WHEN THE QUIZ
-- ENDED. Read live, it drifts: mastery decays, and the next quiz moves the
-- same concepts, so a link opened a day later would animate a change the
-- quiz did not make.
--
-- hub_delta_json: the snapshot taken at completion. Concept ids and
--   mastery numbers only, the same numbers graph_nodes keeps in plaintext;
--   no question text, no names (§3.2 keeps text out of these rows).
-- hub_seen_at: when the update was played. Null = not yet, so the hub
--   plays it; set = a reload draws the final state with no animation.
--
-- Both nullable with no default: a session finished before this existed
-- has no snapshot, and the read computes one from the plan instead.

ALTER TABLE quiz_v2_sessions
    ADD COLUMN IF NOT EXISTS hub_delta_json JSONB,
    ADD COLUMN IF NOT EXISTS hub_seen_at TIMESTAMPTZ;
