-- Quiz v2: quiz_v2_item_events.id is TEXT, as its writer has always assumed.
--
-- Two migrations declare this table. 20261203100100 created it first, with
-- `id BIGSERIAL`. 20261203120000 then declared it again with `id TEXT`
-- ("minted in Python") under CREATE TABLE IF NOT EXISTS, which on a database
-- that had run the first did nothing at all. So everywhere the migrations
-- were applied in order the column is bigint, while
-- services/quiz_v2/store.py::log_item_event inserts `qe_<uuid>`. Postgres
-- refuses that, the writer swallows the error by design (an analytics row
-- must not fail an answer), and every hint, skip, report and dialogue-turn
-- event has been lost without a trace.
--
-- Neither applied migration may be edited, so this one makes the column what
-- the second intended. The guard makes it a no-op on a database where the
-- column is already TEXT (one that somehow ran only the later migration).
-- Rows cannot exist under the bigint column in practice, since no writer
-- ever supplied a bigint or omitted the id; the USING clause keeps any that
-- do, under an id that cannot collide with a minted one.
--
-- Deploy order: BEFORE or AFTER the code, either is safe. Nothing else
-- about the table changes: same columns, same CHECK, same indexes, same
-- service-only grants (a privilege is on the table, not on a column type).

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'quiz_v2_item_events'
           AND column_name = 'id'
           AND data_type = 'bigint'
    ) THEN
        ALTER TABLE quiz_v2_item_events ALTER COLUMN id DROP DEFAULT;
        ALTER TABLE quiz_v2_item_events
            ALTER COLUMN id TYPE TEXT USING ('qe_legacy_' || id::text);
        DROP SEQUENCE IF EXISTS quiz_v2_item_events_id_seq;
    END IF;
END $$;
