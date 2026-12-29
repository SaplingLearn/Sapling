"""The account copy across a schema that has dropped a dead column.

`documents.flashcards` and `sessions.name` are columns nothing reads. A bundle
is exported with `select=*` on one environment and inserted row-for-row on the
other, and the two can be on different schema versions: a bundle from the
environment that still has such a column carries its key, and PostgREST
refuses an insert that names a column the target no longer has. The bundle
therefore never moves a retired column: export leaves it out, and import
drops it from a bundle an older peer produced.
"""
from __future__ import annotations

import pytest

from services import account_bundle
from tests.support.account_bundle import (
    KEY_A,
    KEY_B,
    UID,
    consent_clears as consent_clears,
    export_from_source,
    source_db,
    target_db,
    use as use,
    wipes as wipes,
)

#: The columns of each table on an environment where the drop has been applied.
_DOCUMENTS_AFTER_DROP = {
    "id", "user_id", "offering_id", "file_name", "category", "summary", "concept_notes",
    "extracted_text", "deleted_at", "shareability", "shareability_confidence",
    "index_status", "index_attempts", "index_chunk_count", "index_leased_at", "index_error",
}
_SESSIONS_AFTER_DROP = {
    "id", "user_id", "offering_id", "mode", "topic", "summary_json",
    # the learning loop's session columns (20261206174653_learning_system.sql)
    "close_json", "close_phase", "loop_brief", "loop_state", "loop_state_rev",
}


def _old_source():
    """A source that still has both columns, with a value in each."""
    db = source_db()
    db.data["documents"][0]["flashcards"] = [{"front": "legacy", "back": "json"}]
    db.data["sessions"][0]["name"] = "Old session label"
    return db


def test_the_retired_columns_are_the_dead_ones_and_nothing_encrypted():
    assert account_bundle.RETIRED_COLUMNS == {
        "documents": frozenset({"flashcards"}),
        "sessions": frozenset({"name"}),
    }
    for name, columns in account_bundle.RETIRED_COLUMNS.items():
        assert not columns & set(account_bundle.ENCRYPTED.get(name, {})), name


def test_export_leaves_a_retired_column_out(use):  # noqa: F811
    use(_old_source(), KEY_A, "staging")
    bundle = account_bundle.export_account(UID)
    assert all("flashcards" not in row for row in bundle["tables"]["documents"])
    assert all("name" not in row for row in bundle["tables"]["sessions"])
    # Only the retired keys go: the rest of each row still travels.
    assert bundle["tables"]["documents"][0]["file_name"] == "syllabus.pdf"
    assert bundle["tables"]["sessions"][0]["topic"] == "Cells"


def test_import_of_an_older_peers_bundle_does_not_name_a_dropped_column(use, wipes, consent_clears):  # noqa: F811
    bundle = export_from_source(use)
    # What a peer on the previous release sends: the keys are still in the rows.
    bundle["tables"]["documents"][0]["flashcards"] = None
    bundle["tables"]["sessions"][0]["name"] = "Old session label"

    dst = target_db()
    dst.schemas["documents"] = _DOCUMENTS_AFTER_DROP
    dst.schemas["sessions"] = _SESSIONS_AFTER_DROP
    use(dst, KEY_B, "production")
    counts = account_bundle.import_account(UID, bundle)

    assert wipes == [UID]
    assert counts["documents"] == 1 and counts["sessions"] == 1
    (doc,) = dst.data["documents"]
    (session,) = dst.data["sessions"]
    assert "flashcards" not in doc and "name" not in session
    assert set(doc) <= _DOCUMENTS_AFTER_DROP and set(session) <= _SESSIONS_AFTER_DROP


def test_a_column_that_is_not_retired_still_fails_before_the_wipe(use, wipes):  # noqa: F811
    """The tolerance is a named list, not "drop whatever the target lacks":
    a real column the target is missing must still stop the copy."""
    bundle = export_from_source(use)
    dst = target_db()
    dst.schemas["documents"] = _DOCUMENTS_AFTER_DROP - {"shareability"}
    use(dst, KEY_B, "production")
    with pytest.raises(account_bundle.BundleError, match="documents table cannot take"):
        account_bundle.import_account(UID, bundle)
    assert wipes == []
