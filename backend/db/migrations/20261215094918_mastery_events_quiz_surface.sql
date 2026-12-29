-- Learning-loop spec §13 A162 (quiz v2 §3.6, §19.4 Q3): two plaintext columns
-- on the mastery journal, so a quiz v2 observation says what KIND of question
-- produced it and which part of that question it was.
--
-- Deploy order: BEFORE the code. apply_graph_update names both columns as
-- soon as quiz v2 writes evidence (`services/quiz_v2/wire.py`
-- LEARNING_SYSTEM on), and `learning_evidence_commit` learns them in the next
-- file; without the two, every graded quiz v2 answer would fail its evidence
-- write.
--
-- Written 2026-12-06 on the branch that connects quiz v2 to the learning
-- system and restamped when that branch was brought up to main, so it sorts
-- after everything main applied in between. Every statement is guarded, so
-- a database that somehow met the old name runs it again as a no-op.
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

SET LOCAL lock_timeout = '5s';

ALTER TABLE node_mastery_events
    -- One of the 26 quiz v2 type keys (services/quiz_v2/catalog.py), or NULL
    -- for every row the loop writes. Deliberately NOT a CHECK against a fixed
    -- list: the list lives in code and grows with the product, and a CHECK
    -- would turn adding a type into a migration.
    ADD COLUMN IF NOT EXISTS surface_type TEXT,
    -- 0-based, for a multi-part item (§13 A171): which part of the case, the
    -- passage or the worked problem this observation came from. NULL for a
    -- single-answer item, so a row that has one is a part and a row that does
    -- not is whole.
    ADD COLUMN IF NOT EXISTS part_index SMALLINT;

-- Added NOT VALID when the name is free, then validated on its own. The
-- column is new, so no stored row can break it; the guard is the house
-- pattern (20261203101039) and makes the file safe to re-run.
DO $$
DECLARE bad bigint;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.node_mastery_events'::regclass
          AND conname = 'node_mastery_events_part_index_nonneg'
    ) THEN
        ALTER TABLE public.node_mastery_events
            ADD CONSTRAINT node_mastery_events_part_index_nonneg
                CHECK (part_index IS NULL OR part_index >= 0) NOT VALID;
    END IF;
    BEGIN
        ALTER TABLE public.node_mastery_events
            VALIDATE CONSTRAINT node_mastery_events_part_index_nonneg;
    EXCEPTION WHEN check_violation THEN
        SELECT count(*) INTO bad FROM public.node_mastery_events WHERE part_index < 0;
        ALTER TABLE public.node_mastery_events
            DROP CONSTRAINT node_mastery_events_part_index_nonneg;
        RAISE WARNING 'node_mastery_events_part_index_nonneg NOT added: % existing row(s) have a negative part_index. Repair them, then add the constraint in a later migration.', bad;
    END;
END $$;

-- The per-type item statistics and the format profile both ask "this
-- student's rows, by surface type". Partial: the loop's rows are the large
-- majority and all have NULL here, and indexing them would double the index
-- for no reader.
CREATE INDEX IF NOT EXISTS node_mastery_events_surface_type_idx
    ON node_mastery_events (surface_type)
    WHERE surface_type IS NOT NULL;
