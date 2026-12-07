-- Learning-loop spec §13 A158 (quiz v2 §3.6, §19.4 Q3): two plaintext columns
-- on the mastery journal, so a quiz v2 observation says what KIND of question
-- produced it and which part of that question it was.
--
-- Deploy order: BEFORE the code. apply_graph_update names both columns as
-- soon as the quiz v2 code is live; without them every graded quiz v2 answer
-- would fail its evidence write. The quiz_v2 flag is off, so nothing writes
-- them until an operator turns it on.
--
-- Why they are worth a column rather than a join. The item they came from can
-- be deleted with its session, and the per-type item statistics (A131) and the
-- format profile (§19.4 Q6) have to keep working after that: "is this student
-- weak at transfer or weak at recall" is a question about the FORMATS they
-- answered, and a journal that cannot say which format a row came from cannot
-- answer it. The loop's own rows leave both NULL, exactly as they always have.
--
-- Both are PLAINTEXT and both are safe to be: `surface_type` is one of the 26
-- fixed type keys, an enum the student never writes, and `part_index` is a
-- small integer. No student text reaches the journal (learning-loop
-- invariant 14), and that stays true.
--
-- The journal is still append-only: these are new nullable columns on new
-- rows, no backfill, no row rewritten.

ALTER TABLE node_mastery_events
    -- One of the 26 quiz v2 type keys (services/quiz_v2/catalog.py), or NULL
    -- for every row the loop writes. Deliberately NOT a CHECK against a fixed
    -- list: the list lives in code and grows with the product, and a CHECK
    -- would turn adding a type into a migration.
    ADD COLUMN IF NOT EXISTS surface_type TEXT,
    -- 0-based, for a multi-part item (§13 A156): which part of the case, the
    -- passage or the worked problem this observation came from. NULL for a
    -- single-answer item, so a row that has one is a part and a row that does
    -- not is whole.
    ADD COLUMN IF NOT EXISTS part_index SMALLINT;

ALTER TABLE node_mastery_events
    ADD CONSTRAINT node_mastery_events_part_index_nonneg
        CHECK (part_index IS NULL OR part_index >= 0);

-- The per-type item statistics and the format profile both ask "this
-- student's rows, by surface type". Partial: the loop's rows are the large
-- majority and all have NULL here, and indexing them would double the index
-- for no reader.
CREATE INDEX IF NOT EXISTS node_mastery_events_surface_type_idx
    ON node_mastery_events (surface_type)
    WHERE surface_type IS NOT NULL;
