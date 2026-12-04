-- Terms after Fall 2026: Spring 2027, Fall 2027, Spring 2028.
--
-- 0019 seeded terms through `fall-2026`, which ends 2027-01-03, and nothing
-- else ever writes `terms` (no route, no admin tool, no script). With no later
-- row, services/academics.py::current_term falls back to "the most recently
-- started term" for ever: from 2027-01-04 every onboarding, every added course
-- and every gradebook label would silently stay "Fall 2026".
--
-- Same conventions as the rows already there:
--   * fixed, readable ids (`spring-2027`). The admin account copy
--     (services/account_bundle.py) matches terms across environments by id, so
--     a row minted by hand with a random uuid would break staging<->prod copy.
--   * contiguous, non-overlapping ranges, so exactly one term contains any
--     date and there is no gap in which "current" means the term that ended.
--     A term therefore starts the day after the previous one ends, a couple of
--     weeks before BU's first day of classes (Spring 2027: Jan 19), exactly as
--     `spring-2026` starts 2026-01-05.
--   * no Summer term: 0032 retired Summer 2026 and let Fall absorb its window.
--     Fall 2027 does the same (it starts the day after Spring 2027 ends).
--   * sort_key = year*10 + ordinal (Spring=1, Fall=3).
--
-- BU registrar dates these windows contain: Spring 2027 classes Jan 19 - Apr 29,
-- finals to May 7, Commencement May 16; Fall 2027 classes Sep 2 - Dec 9, finals
-- to Dec 17; Spring 2028 classes Jan 20 - May 3, finals to May 12.
--
-- Additive and idempotent: three reference rows, nothing existing is touched
-- (`fall-2026` keeps its dates). Safe in either deploy order: old code simply
-- starts resolving `spring-2027` as current on 2027-01-04. The table already
-- has RLS on with its signed-in SELECT policy; new rows inherit it.
--
-- The cover now ends 2028-05-14. services/academics.py logs a WARNING when
-- today is past the last seeded term or the last term ends within 120 days, so
-- the next extension is a prompted migration, not a silent mislabel.
INSERT INTO terms (id, term, year, label, start_date, end_date, sort_key) VALUES
    ('spring-2027', 'Spring', 2027, 'Spring 2027', '2027-01-04', '2027-05-16', 20271),
    ('fall-2027',   'Fall',   2027, 'Fall 2027',   '2027-05-17', '2028-01-02', 20273),
    ('spring-2028', 'Spring', 2028, 'Spring 2028', '2028-01-03', '2028-05-14', 20281)
ON CONFLICT DO NOTHING;
