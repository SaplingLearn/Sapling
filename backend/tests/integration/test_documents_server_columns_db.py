"""documents: the columns the server decides are not a student's to write.

Pins 20261203211425_schema_hardening_document_server_columns.sql (schema audit
2026-12, security finding M3) at the database level, the way PostgREST runs a
request under `db_user_scope`: `SET LOCAL ROLE authenticated` plus
`request.jwt.claims`.

Whether a document's chunks join the class pool is decided from its row:
`shareability`, `shareability_confidence`, `share_block_reason` and the text
(`services/chunk_visibility.py::decide_visibility`); the `index_*` columns are
the indexing queue. The audit's probe wrote all of them under a student's
token, into an offering the student was not enrolled in. Here that probe is
refused, the same values sent into the student's own offering are stored as a
private, pending document, every edit the Library makes as the student still
works, and the service role writes what it is given.

The insert is overridden rather than refused on purpose: the release before
this one sends these columns under the student's token when the flag is
`enforce`, and its uploads must keep succeeding whichever of the migration and
the code lands first (`test_the_previous_releases_insert_still_succeeds`).

Every test seeds its own `dsc-*` rows as `postgres` inside one transaction
that is always rolled back.
"""
import psycopg
import pytest

from tests.integration.test_rls_policies_db import (
    DENIED,
    FOREIGN_TOKENS,
    _api,
    _as,
    _as_owner,
    _as_service,
    _try,
)

pytestmark = pytest.mark.integration

A, B = "dsc-user-a", "dsc-user-b"

#: What the trigger holds a student's token to, and what a new upload starts as.
SERVER_DEFAULTS = {
    "shareability": None, "shareability_confidence": None, "share_block_reason": None,
    "index_status": "pending", "index_attempts": 0, "index_leased_at": None,
    "index_chunk_count": None, "index_error": None,
}

_SEED = [
    "INSERT INTO schools (id, name, slug) VALUES ('dsc-school', 'dsc', 'dsc-school')",
    "INSERT INTO courses (id, school_id, course_code, course_name) "
    "VALUES ('dsc-course', 'dsc-school', 'DSC101', 'dsc')",
    "INSERT INTO terms (id, term, year, label, start_date, end_date, sort_key) "
    "VALUES ('dsc-term', 'Fall', 2098, 'dsc Fall 2098', '2098-09-01', '2098-12-20', 2098999)",
    # A is enrolled in offerings 1 and 3, B in 2. `dsc-off-left` is an offering
    # A uploaded to and then left.
    "INSERT INTO course_offerings (id, course_id, term_id, section) VALUES "
    "('dsc-off-1', 'dsc-course', 'dsc-term', 'dsc-1'), ('dsc-off-2', 'dsc-course', 'dsc-term', 'dsc-2'), "
    "('dsc-off-3', 'dsc-course', 'dsc-term', 'dsc-3'), ('dsc-off-left', 'dsc-course', 'dsc-term', 'dsc-4')",
    f"INSERT INTO users (id, email) VALUES ('{A}', 'dsc-a@example.com'), ('{B}', 'dsc-b@example.com')",
    f"INSERT INTO enrollments (id, user_id, offering_id) VALUES ('dsc-enr-a1', '{A}', 'dsc-off-1'), "
    f"('dsc-enr-a3', '{A}', 'dsc-off-3'), ('dsc-enr-b2', '{B}', 'dsc-off-2')",
    f"INSERT INTO document_folders (id, user_id, course_id, name) "
    f"VALUES ('dsc-folder-a', '{A}', 'dsc-course', 'folder')",
    # What the upload (service role) saved for A: shared, indexed, sealed text.
    f"INSERT INTO documents (id, user_id, offering_id, file_name, category, shareability, "
    f"shareability_confidence, index_status, index_attempts, index_chunk_count, extracted_text) VALUES "
    f"('dsc-doc-a', '{A}', 'dsc-off-1', 'a.pdf', 'lecture_notes', 'course_material', 0.9, "
    f"'indexed', 1, 4, 'enc2:0:sealed'), "
    f"('dsc-doc-left', '{A}', 'dsc-off-left', 'old.pdf', 'lecture_notes', 'course_material', 0.9, "
    f"'indexed', 1, 2, 'enc2:0:sealed')",
]

_SERVER_STATE = ("shareability, shareability_confidence, share_block_reason, index_status, "
                 "index_attempts, index_leased_at, index_chunk_count, index_error")


@pytest.fixture
def world(db_conn):
    """The dsc-* rows, inside one transaction that is always rolled back."""
    if not db_conn.execute("SELECT 1 FROM pg_roles WHERE rolname = 'authenticated'").fetchone():
        pytest.fail("no authenticated role; is this Supabase?")
    with db_conn.transaction() as tx:
        for stmt in _SEED:
            db_conn.execute(stmt)
        yield db_conn
        raise psycopg.Rollback(tx)


def _server_state(conn, doc_id: str) -> dict:
    """The row's server-decided columns, read as the table owner."""
    _as_owner(conn)
    return dict(conn.execute(
        f"SELECT {_SERVER_STATE} FROM documents WHERE id = %s", (doc_id,)).fetchone())


# ── Catalog ─────────────────────────────────────────────────────────────────


def test_the_trigger_is_on_documents_and_its_function_is_pinned(db_conn):
    trigger = db_conn.execute(
        "SELECT pg_get_triggerdef(t.oid) AS def, p.prosecdef, p.proconfig, "
        "       has_function_privilege('anon', p.oid, 'execute') AS anon_exec "
        "  FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid "
        " WHERE t.tgrelid = 'public.documents'::regclass "
        "   AND t.tgname = 'trg_documents_server_columns'").fetchone()
    assert trigger, "trg_documents_server_columns is missing"
    assert "BEFORE INSERT OR UPDATE ON public.documents FOR EACH ROW" in trigger["def"]
    assert "app_auth.guard_document_server_columns()" in trigger["def"]
    assert trigger["prosecdef"] is True
    assert 'search_path=""' in (trigger["proconfig"] or [])
    assert trigger["anon_exec"] is False


def test_authenticated_holds_no_update_grant_on_a_server_column(db_conn):
    granted = {r["column_name"] for r in db_conn.execute(
        "SELECT column_name FROM information_schema.column_privileges "
        " WHERE table_schema = 'public' AND table_name = 'documents' "
        "   AND grantee = 'authenticated' AND privilege_type = 'UPDATE'").fetchall()}
    assert not granted & set(SERVER_DEFAULTS), granted & set(SERVER_DEFAULTS)
    # The Library's edits keep theirs.
    assert {"file_name", "category", "folder_id", "offering_id", "deleted_at"} <= granted


# ── INSERT under a student's token ──────────────────────────────────────────


def test_the_audit_probe_is_refused(world):
    """A, not enrolled in offering 2, self-declares course material there."""
    _as(world, _api(A))
    rows, err = _try(
        world,
        f"INSERT INTO documents (id, user_id, offering_id, file_name, category, shareability, "
        f"shareability_confidence, share_block_reason, index_status, extracted_text) "
        f"VALUES ('dsc-forged', '{A}', 'dsc-off-2', 'x.pdf', 'lecture_notes', 'course_material', "
        f"1.0, NULL, 'pending', 'plaintext') RETURNING id")
    assert (rows, err) == ([], DENIED)
    _as_owner(world)
    assert world.execute("SELECT count(*) AS n FROM documents WHERE id = 'dsc-forged'").fetchone()["n"] == 0


def test_forged_values_in_the_students_own_offering_are_stored_private_and_pending(world):
    _as(world, _api(A))
    rows, err = _try(
        world,
        f"INSERT INTO documents (id, user_id, offering_id, file_name, category, shareability, "
        f"shareability_confidence, share_block_reason, index_status, index_attempts, index_leased_at, "
        f"index_chunk_count, index_error) "
        f"VALUES ('dsc-forged', '{A}', 'dsc-off-1', 'x.pdf', 'lecture_notes', 'course_material', "
        f"1.0, 'rule:name', 'indexed', 7, now(), 99, 'boom') RETURNING id, {_SERVER_STATE}")
    assert err is None
    (row,) = rows
    # What the statement returns is what was stored, not what was sent.
    assert {k: row[k] for k in SERVER_DEFAULTS} == SERVER_DEFAULTS
    assert _server_state(world, "dsc-forged") == SERVER_DEFAULTS


def test_a_plain_insert_by_the_student_still_works(world):
    _as(world, _api(A))
    rows, err = _try(
        world,
        f"INSERT INTO documents (id, user_id, offering_id, file_name, category, folder_id) "
        f"VALUES ('dsc-plain', '{A}', 'dsc-off-1', 'p.pdf', 'other', 'dsc-folder-a') RETURNING id")
    assert (err, len(rows)) == (None, 1)
    assert _server_state(world, "dsc-plain") == SERVER_DEFAULTS


def test_the_previous_releases_insert_still_succeeds(world):
    """Deploy order. The release before this one inserts the upload's whole
    row under the student's token when `db_user_scope` is `enforce`
    (services/documents/persistence.py::_persist_document, before it moved to
    the service role). With this migration applied first, that upload must
    still be saved: its text, summary and replay key are kept, the sharing
    decision is not, so the document is private until the backfill
    (scripts/backfill_document_shareability.py) classifies it again."""
    _as(world, _api(A))
    rows, err = _try(
        world,
        f"INSERT INTO documents (id, user_id, offering_id, file_name, category, shareability, "
        f"shareability_confidence, share_block_reason, extracted_text, page_count, index_status, "
        f"index_attempts, summary, concept_notes, created_at, processed_at, request_id) "
        f"VALUES ('dsc-old', '{A}', 'dsc-off-1', 'notes.pdf', 'lecture_notes', 'course_material', "
        f"0.93, 'graded_work:score_line', 'enc2:0:text', 3, 'pending', 0, 'enc2:0:summary', "
        f"'enc2:0:notes', now(), now(), 'dsc-req-1') "
        f"RETURNING id, extracted_text, summary, request_id, page_count")
    assert err is None
    assert dict(rows[0]) == {
        "id": "dsc-old", "extracted_text": "enc2:0:text", "summary": "enc2:0:summary",
        "request_id": "dsc-req-1", "page_count": 3,
    }
    assert _server_state(world, "dsc-old") == SERVER_DEFAULTS


@pytest.mark.parametrize("claims", FOREIGN_TOKENS.values(), ids=FOREIGN_TOKENS.keys())
def test_a_token_the_backend_did_not_mint_inserts_nothing(world, claims):
    _as(world, claims)
    rows, err = _try(
        world,
        f"INSERT INTO documents (id, user_id, offering_id, file_name, category) "
        f"VALUES ('dsc-foreign', '{A}', 'dsc-off-1', 'x.pdf', 'other') RETURNING id")
    assert (rows, err) == ([], DENIED)


# ── UPDATE under a student's token ──────────────────────────────────────────

_LIBRARY_EDITS = [
    ("rename", "file_name = 'renamed.pdf'"),
    ("category", "category = 'slides'"),
    ("file into a folder", "folder_id = 'dsc-folder-a'"),
    ("move to another enrolled course", "offering_id = 'dsc-off-3'"),
    ("trash", "deleted_at = now()"),
    ("everything the edit form sends",
     "file_name = 'r.pdf', category = 'other', folder_id = 'dsc-folder-a', offering_id = 'dsc-off-3'"),
    # PostgREST sends the columns it was given; an unchanged value is not a change.
    ("same text written back", "extracted_text = extracted_text, file_name = 'same.pdf'"),
]


@pytest.mark.parametrize(("what", "assignment"), _LIBRARY_EDITS, ids=[e[0] for e in _LIBRARY_EDITS])
def test_the_librarys_edits_still_work_as_the_student(world, what, assignment):
    before = _server_state(world, "dsc-doc-a")
    _as(world, _api(A))
    rows, err = _try(world, f"UPDATE documents SET {assignment} WHERE id = 'dsc-doc-a' RETURNING id")
    assert (err, len(rows)) == (None, 1), what
    # The edit leaves the server's columns as the server left them.
    assert _server_state(world, "dsc-doc-a") == before


def test_restore_and_delete_still_work_as_the_student(world):
    _as(world, _api(A))
    for stmt in (
        "UPDATE documents SET deleted_at = now() WHERE id = 'dsc-doc-a' RETURNING id",
        "UPDATE documents SET deleted_at = NULL WHERE id = 'dsc-doc-a' RETURNING id",
        "DELETE FROM documents WHERE id = 'dsc-doc-a' RETURNING id",
    ):
        rows, err = _try(world, stmt)
        assert (err, len(rows)) == (None, 1), stmt


def test_deleting_a_folder_still_unfiles_its_documents(world):
    """`documents.folder_id` is ON DELETE SET NULL: the folder's delete updates
    the document under the student's session, through the trigger."""
    world.execute("UPDATE documents SET folder_id = 'dsc-folder-a' WHERE id = 'dsc-doc-a'")
    _as(world, _api(A))
    rows, err = _try(world, "DELETE FROM document_folders WHERE id = 'dsc-folder-a' RETURNING id")
    assert (err, len(rows)) == (None, 1)
    _as_owner(world)
    assert world.execute(
        "SELECT folder_id FROM documents WHERE id = 'dsc-doc-a'").fetchone()["folder_id"] is None


_SERVER_WRITES = [
    "shareability = 'personal_notes'",
    "shareability_confidence = 1.0",
    "share_block_reason = 'rule:name'",
    "index_status = 'pending'",
    "index_attempts = 0",
    "index_leased_at = now()",
    "index_chunk_count = 0",
    "index_error = 'x'",
    "extracted_text = 'swapped'",
    # Hidden behind a legitimate edit.
    "file_name = 'renamed.pdf', shareability = 'personal_notes'",
]


@pytest.mark.parametrize("assignment", _SERVER_WRITES)
def test_a_student_cannot_update_a_server_column(world, assignment):
    before = _server_state(world, "dsc-doc-a")
    _as(world, _api(A))
    rows, err = _try(world, f"UPDATE documents SET {assignment} WHERE id = 'dsc-doc-a' RETURNING id")
    assert (rows, err) == ([], DENIED), assignment
    assert _server_state(world, "dsc-doc-a") == before


@pytest.mark.parametrize("assignment", _SERVER_WRITES)
def test_the_trigger_refuses_it_even_if_a_grant_comes_back(world, assignment):
    """The column grants are the first refusal. If a later migration grants
    one of these columns again, the trigger is still there."""
    world.execute(
        "GRANT UPDATE (shareability, shareability_confidence, share_block_reason, index_status, "
        "index_attempts, index_leased_at, index_chunk_count, index_error, extracted_text) "
        "ON public.documents TO authenticated")
    _as(world, _api(A))
    rows, err = _try(world, f"UPDATE documents SET {assignment} WHERE id = 'dsc-doc-a' RETURNING id")
    assert (rows, err) == ([], DENIED), assignment


def test_a_student_cannot_move_a_document_into_an_offering_they_are_not_in(world):
    _as(world, _api(A))
    rows, err = _try(world, "UPDATE documents SET offering_id = 'dsc-off-2' WHERE id = 'dsc-doc-a' RETURNING id")
    assert (rows, err) == ([], DENIED)


def test_a_document_in_a_course_the_student_left_can_still_be_managed(world):
    """Enrollment is checked when the offering changes, not on every write:
    leaving a course must not freeze what the student uploaded to it."""
    _as(world, _api(A))
    for stmt in (
        "UPDATE documents SET file_name = 'kept.pdf' WHERE id = 'dsc-doc-left' RETURNING id",
        "UPDATE documents SET deleted_at = now() WHERE id = 'dsc-doc-left' RETURNING id",
        "UPDATE documents SET deleted_at = NULL WHERE id = 'dsc-doc-left' RETURNING id",
        "UPDATE documents SET offering_id = 'dsc-off-1' WHERE id = 'dsc-doc-left' RETURNING id",
    ):
        rows, err = _try(world, stmt)
        assert (err, len(rows)) == (None, 1), stmt
    # Out of the left course, it cannot be moved back in.
    rows, err = _try(world, "UPDATE documents SET offering_id = 'dsc-off-left' "
                            "WHERE id = 'dsc-doc-left' RETURNING id")
    assert (rows, err) == ([], DENIED)


# ── The service role and the table owner ────────────────────────────────────


def test_the_service_role_writes_what_it_is_given(world):
    """The upload's insert, the indexer and the sweeper run as the service
    role; neither the override nor the enrollment rule is theirs."""
    _as_service(world)
    rows, err = _try(
        world,
        f"INSERT INTO documents (id, user_id, offering_id, file_name, category, shareability, "
        f"shareability_confidence, share_block_reason, index_status, index_attempts, extracted_text) "
        f"VALUES ('dsc-svc', '{A}', 'dsc-off-2', 's.pdf', 'lecture_notes', 'course_material', 0.9, "
        f"'graded_work:score_line', 'pending', 0, 'enc2:0:y') RETURNING shareability, share_block_reason")
    assert err is None
    assert dict(rows[0]) == {"shareability": "course_material",
                             "share_block_reason": "graded_work:score_line"}
    rows, err = _try(
        world,
        "UPDATE documents SET index_status = 'indexing', index_leased_at = now(), index_attempts = 1, "
        "shareability = 'personal_notes', shareability_confidence = 0.5, extracted_text = 'enc2:0:z' "
        "WHERE id = 'dsc-svc' RETURNING index_status, shareability, extracted_text")
    assert err is None
    assert dict(rows[0]) == {"index_status": "indexing", "shareability": "personal_notes",
                             "extracted_text": "enc2:0:z"}


def test_direct_sql_with_no_token_is_not_held_to_it(world):
    """Migrations, backfills and the seeds connect as the table owner."""
    _as_owner(world)
    rows, err = _try(
        world,
        "UPDATE documents SET shareability = 'personal_notes', index_status = 'failed', "
        "offering_id = 'dsc-off-2' WHERE id = 'dsc-doc-a' RETURNING id")
    assert (err, len(rows)) == (None, 1)


# ── documents.blob_sha256 (20261214235250_document_originals.sql, #1087) ────

_SHA = "a" * 64


def test_a_student_cannot_set_or_change_the_original_link(world):
    """Which stored original a document is linked to is the server's to say:
    the student's token holds no column grant for it, and the trigger refuses
    the change if one ever comes back."""
    _as(world, _api(A))
    rows, err = _try(world, f"UPDATE documents SET blob_sha256 = '{_SHA}' WHERE id = 'dsc-doc-a' RETURNING id")
    assert (rows, err) == ([], DENIED)
    rows, err = _try(
        world,
        f"INSERT INTO documents (id, user_id, offering_id, file_name, category, blob_sha256) "
        f"VALUES ('dsc-blob', '{A}', 'dsc-off-1', 'b.pdf', 'other', '{_SHA}') RETURNING id")
    assert (rows, err) == ([], DENIED)
    _as_owner(world)
    world.execute("GRANT INSERT (blob_sha256), UPDATE (blob_sha256) ON public.documents TO authenticated")
    _as(world, _api(A))
    rows, err = _try(world, f"UPDATE documents SET blob_sha256 = '{_SHA}' WHERE id = 'dsc-doc-a' RETURNING id")
    assert (rows, err) == ([], DENIED)
    rows, err = _try(
        world,
        f"INSERT INTO documents (id, user_id, offering_id, file_name, category, blob_sha256) "
        f"VALUES ('dsc-blob', '{A}', 'dsc-off-1', 'b.pdf', 'other', '{_SHA}') RETURNING blob_sha256")
    assert err is None
    assert rows[0]["blob_sha256"] is None


def test_the_service_role_links_an_original(world):
    _as_service(world)
    rows, err = _try(
        world, f"UPDATE documents SET blob_sha256 = '{_SHA}' WHERE id = 'dsc-doc-a' RETURNING blob_sha256")
    assert err is None
    assert rows[0]["blob_sha256"] == _SHA


def test_the_blob_tables_are_service_only(world):
    for t in ("document_blobs", "document_blob_blocks"):
        _as(world, _api(A))
        rows, err = _try(world, f"SELECT * FROM {t}")
        assert (rows, err) == ([], DENIED), t
