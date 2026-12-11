"""The ciphertext oracle samples what the encryption registry lists.

`e2e_oracles/gather.py` used to keep its own list of 🔒 columns beside
`services/encryption.py::ENCRYPTED_COLUMNS` and had fallen ten columns behind
it. The list is derived from the registry now; these tests fail when the two
disagree, and when a column is left out without being named, with a reason,
in `CIPHERTEXT_EXCLUDED`.
"""
import re
import subprocess
import sys
from pathlib import Path

from e2e_oracles import gather
from services import encryption
from services.encryption import bind, encrypt

BACKEND = Path(__file__).resolve().parents[1]

#: The only 🔒 columns the oracle may leave out. Excluding another one is a
#: decision: add it here with the change that adds it to `CIPHERTEXT_EXCLUDED`.
DELIBERATELY_EXCLUDED = {
    ("document_uploads", "file_data"),      # binary
    ("encryption_key_check", "canary"),     # the key canary, v1 on purpose
}


def _registry() -> set[tuple[str, str]]:
    return {(s.table, s.column) for s in encryption.ENCRYPTED_COLUMNS}


def test_every_registered_column_is_sampled_or_excluded_for_a_stated_reason():
    sampled = {(t, c) for t, _pk, c in gather.ciphertext_manifest()}
    excluded = set(gather.CIPHERTEXT_EXCLUDED)
    assert sampled | excluded == _registry()
    assert not sampled & excluded
    stale = sorted(excluded - _registry())
    assert not stale, f"CIPHERTEXT_EXCLUDED names columns the registry does not list: {stale}"
    assert all(reason.strip() for reason in gather.CIPHERTEXT_EXCLUDED.values())


def test_the_exclusions_are_exactly_the_deliberate_ones():
    assert set(gather.CIPHERTEXT_EXCLUDED) == DELIBERATELY_EXCLUDED


def test_the_columns_the_hand_kept_list_had_missed_are_sampled():
    sampled = {(t, c) for t, _pk, c in gather.ciphertext_manifest()}
    assert {
        ("user_profiles", "bio"), ("user_profiles", "location"),
        ("oauth_tokens", "access_token"), ("oauth_tokens", "refresh_token"),
        ("gradescope_credentials", "email_encrypted"),
        ("gradescope_credentials", "password_encrypted"),
        ("gradescope_credentials", "cookies_encrypted"),
        ("newsletter_emails", "first_name"),
    } <= sampled


def test_each_entry_names_its_tables_primary_key():
    for table, pk_col, column in gather.ciphertext_manifest():
        assert encryption.column_spec(table, column).pk == (pk_col,), (table, column)


def test_a_column_added_to_the_registry_is_sampled_without_touching_the_oracle(monkeypatch):
    spec = encryption.ColumnSpec("new_table", "secret", key=("owner_id",), pk=("owner_id",))
    monkeypatch.setattr(encryption, "ENCRYPTED_COLUMNS", (*encryption.ENCRYPTED_COLUMNS, spec))
    assert ("new_table", "owner_id", "secret") in gather.ciphertext_manifest()


class _Conn:
    """psycopg's connection, as far as `run_ciphertext` uses it."""

    def __init__(self, rows):
        self.rows, self.read = rows, []

    def execute(self, sql, *_):
        table, column = re.search(r'FROM "(\w+)" WHERE "(\w+)" IS NOT NULL', sql).groups()
        self.read.append((table, column))
        conn = self

        class _Result:
            def fetchall(self):
                return [dict(r) for r in conn.rows.get((table, column), [])]

        return _Result()


def test_the_oracle_reads_every_sampled_column_and_judges_a_newly_covered_one(monkeypatch):
    sealed = encrypt("Boston", bind=bind("user_profiles", "location", "u1"))
    conn = _Conn({
        ("user_profiles", "location"): [{"user_id": "u1", "location": sealed}],
        ("user_profiles", "bio"): [{"user_id": "u2", "bio": "left in the clear"}],
        # Keyed on the email, not the pk: the binding comes off the registry.
        ("newsletter_emails", "first_name"): [{
            "id": "n1", "email": "a@bu.edu",
            "first_name": encrypt("Ada", bind=bind("newsletter_emails", "first_name", "a@bu.edu")),
        }],
    })
    monkeypatch.setattr(gather, "_db_conn", lambda: conn)
    monkeypatch.delenv("ENCRYPTION_WRITE_V2", raising=False)

    findings, code = gather.run_ciphertext(None)

    assert code == 0
    assert sorted(conn.read) == sorted((t, c) for t, _pk, c in gather.ciphertext_manifest())
    assert [f.summary for f in findings] == ["user_profiles.bio not encrypted at rest (pk=u2)"]


def test_the_gatherers_still_import_without_any_service_module():
    """The module's contract (its docstring): no `services.*` at import, so
    the CLI's `load_dotenv()` runs before config is frozen. Deriving the
    manifest must stay inside the function."""
    code = (
        "import sys; import e2e_oracles.gather; "
        "bad = sorted(m for m in sys.modules if m == 'services' or m.startswith('services.')); "
        "assert not bad, bad"
    )
    done = subprocess.run([sys.executable, "-c", code], cwd=BACKEND, capture_output=True, text=True)
    assert done.returncode == 0, done.stderr
