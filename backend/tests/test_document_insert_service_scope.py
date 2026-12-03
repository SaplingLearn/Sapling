"""The upload's documents insert is the server's write, not the student's.

The row carries what the server decided about the document: the classifier's
`shareability` and its confidence, the share screen's `share_block_reason`,
and the row's place in the indexing queue (`index_status`, `index_attempts`).
`services/chunk_visibility.py::decide_visibility` reads the first three back
off the row to decide whether the document's chunks join the class pool. Under
`db_user_scope=enforce` the insert used to go out under the student's own
token, which is why `authenticated` had to be able to write those columns at
all (audit finding M3). It runs as the service role now, and
20261203211425_schema_hardening_document_server_columns.sql holds a student's
own token to the defaults.
"""
from __future__ import annotations

from unittest.mock import patch

from db.scope import in_service_scope
from services.documents import persistence
from tests.split_patches import patch_documents
from tests.test_upload_request_key import OFFERING, REQUEST_ID, USER, _Documents, _result


def test_the_documents_insert_runs_as_the_service_role_and_only_the_insert():
    """The row carries the server's share decision and the indexing queue's
    columns, which a student's own token must not write
    (20261203211425_schema_hardening_document_server_columns.sql). The replay
    lookup stays the student's own read."""
    docs = _Documents()
    seen: list[tuple[str, bool]] = []
    real_insert, real_select = docs.insert, docs.select

    def _insert(row):
        seen.append(("insert", in_service_scope()))
        return real_insert(row)

    def _select(*a, **k):
        seen.append(("select", in_service_scope()))
        return real_select(*a, **k)

    with patch.object(docs, "insert", _insert), patch.object(docs, "select", _select), \
         patch_documents("table", side_effect=docs), patch_documents("award_xp_safe"), \
         patch.object(persistence.events_service, "log_event"):
        assert persistence._existing_doc_by_request_id(USER, REQUEST_ID) is None
        persistence._persist_document(
            user_id=USER, offering_id=OFFERING, filename="notes.pdf", result=_result(),
            request_id=REQUEST_ID, course_id="c-1", char_count=10, extracted_text="text",
        )

    assert seen == [("select", False), ("insert", True)]
    assert in_service_scope() is False
