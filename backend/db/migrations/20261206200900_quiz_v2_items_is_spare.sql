-- Quiz v2 §9.3: the retry round's spares.
--
-- The retry round serves ISOMORPHS of the items a student missed — same
-- concept, type and difficulty, a surface they have not met — because
-- re-serving a revealed item is a memory test and is never evidence.
-- §9.3 has those isomorphs written WITH the main batch, so a student at
-- the retry intro waits for nothing and the spare can be written to be
-- genuinely different from the sibling it sits beside.
--
-- Until now there was no way to mark one. `_spares_for` fell back to "the
-- session's own unanswered items", which in a finished session is the
-- empty set — so the retry round was always empty and every miss went to
-- the review queue instead. This column is the missing half.
--
-- A spare is a real item row: it has a payload, a key, hints and a hash,
-- it is deduped by the repetition guard like any other, and when the
-- retry round serves it, it is answered and graded like any other. The
-- only thing the flag changes is that the MAIN round never shows it.
--
-- Added as a plain boolean with a default rather than a nullable one: a
-- row that is neither a spare nor not-a-spare is not a state this has.

ALTER TABLE quiz_v2_items
    ADD COLUMN IF NOT EXISTS is_spare BOOLEAN NOT NULL DEFAULT false;

-- The session render asks "the main round's items, in order" on every
-- read and "this session's unserved spares" once, at the retry intro.
-- One partial index serves the second without widening the first: spares
-- are a small minority of the rows, and the main render keeps using the
-- existing (session_id, position) btree untouched.
CREATE INDEX IF NOT EXISTS quiz_v2_items_spare_idx
    ON quiz_v2_items (session_id)
    WHERE is_spare;

COMMENT ON COLUMN quiz_v2_items.is_spare IS
    'Spec §9.3: written with the main batch to stand in for a missed item '
    'in the retry round. Never served in the main round.';

-- RLS, grants and the service-only posture are the table''s own and are
-- unchanged by adding a column (the policy is on the table, not the
-- columns); nothing to restate here.
