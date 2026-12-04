"""No seeder writes a column that is on its way out of the schema.

`sessions.name` and `documents.flashcards` are dead columns
(`account_bundle.RETIRED_COLUMNS`). `documents.flashcards` is dropped by
20261203*_schema_hardening_drop_dead_schema.sql. `sessions.name` is not
dropped yet: the admin account seeder of the previous release still writes
it, and PostgREST refuses an insert naming a column that is gone, which
would fail a seed after its wipe. This pins the first half of that drop:
nothing writes the column any more, so a later migration can remove it.
"""
from db import seed_local_rich
from services.account_bundle import RETIRED_COLUMNS
from tests.test_account_seeder import _seed, db  # noqa: F401  (fixture)
from tests.test_local_study_data import rows  # noqa: F401  (fixture)


def _retired_keys_written(rows_by_table) -> set[tuple[str, str]]:
    return {
        (name, column)
        for name, retired in RETIRED_COLUMNS.items()
        for row in rows_by_table.get(name, [])
        for column in retired & set(row)
    }


def test_the_admin_account_seeder_writes_no_retired_column(db):  # noqa: F811
    _seed(db)
    assert db.rows["sessions"] and db.rows["documents"]
    assert _retired_keys_written(db.rows) == set()


def test_the_local_study_seed_writes_no_retired_column(rows):  # noqa: F811
    assert rows["sessions"] and rows["documents"]
    assert _retired_keys_written(rows) == set()


def test_the_rich_seed_writes_no_retired_column():
    class Writer:
        def __init__(self):
            self.rows = {}

        def insert_if_absent(self, name, row_id, row):
            self.rows.setdefault(name, []).append({"id": row_id, **row})

    writer = Writer()
    seed_local_rich.seed_sessions(writer)
    assert writer.rows["sessions"]
    assert _retired_keys_written(writer.rows) == set()


def test_the_local_catalog_pull_drops_a_column_the_source_still_has(monkeypatch, capsys):
    """`seed_local_catalog` reads the catalog with `select=*` from staging or
    production and upserts each row locally. A source that has not applied the
    drop yet still sends `course_offerings.syllabus_url`, which the local
    schema no longer has."""
    from db import seed_local_catalog

    written = []

    class Handle:
        def upsert(self, payload, on_conflict):
            written.extend(payload)

    monkeypatch.setattr(seed_local_catalog, "table", lambda name: Handle())
    done = seed_local_catalog.upsert_local("course_offerings", [
        {"id": "off-1", "course_id": "c-1", "term_id": "fall-2026", "section": "",
         "syllabus_url": None},
    ])
    capsys.readouterr()
    assert done == 1
    assert written == [{"id": "off-1", "course_id": "c-1", "term_id": "fall-2026", "section": ""}]
