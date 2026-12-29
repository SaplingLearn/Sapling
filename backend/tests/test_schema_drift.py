"""The schema-drift check's own tests, and the pin on what it cannot see.

The backend names tables, columns, embedded relations, RPC functions and
``on_conflict`` targets as strings. When one of them is not in the migrated
schema PostgREST answers 400 / 42703 / 42P10 / PGRST202 at run time, and this
suite cannot notice: it mocks the database. ``tests/schema_drift`` closes that:
an AST inventory of every database call (``inventory``), compared with the live
catalog (``compare``) in the integration lane
(``tests/integration/test_schema_drift_db.py``).

This file is the hermetic half. No database:

* ``compare`` is fed a small hand-built catalog and source snippets, and each
  finding kind is shown to fire, with the right file:line.
* Each false-positive pattern the audit met (generic helpers, same-named
  functions, branches on the table name, generic row builders, plain-data
  specs, comprehensions / ``model_dump`` / ``append``) is shown NOT to fire.
* The real tree is inventoried and its unresolvable call sites are held to
  ``tests/schema_drift/unresolved_baseline.json``.
"""
from __future__ import annotations

import textwrap
import time
from pathlib import Path

import pytest

from tests.schema_drift import function_smoke
from tests.schema_drift.allowlist import ALLOWLIST
from tests.schema_drift.catalog import function_from_row
from tests.schema_drift.compare import compare, validate_allowlist
from tests.schema_drift.inventory import inventory, source_files, unresolved_pins
from tests.schema_drift.model import (
    Allow,
    CallSite,
    Catalog,
    Column,
    ColumnRef,
    ForeignKey,
    Function,
    UniqueIndex,
)
from tests.schema_drift.pins import check_pins, load_baseline
from tests.schema_drift.postgrest import parse_filter, parse_order, parse_select

BACKEND = Path(__file__).resolve().parents[1]


# ── A small schema, written out by hand ──────────────────────────────────────


def _table(*columns: str | Column) -> dict[str, Column]:
    """``"name"`` is a nullable column; pass a Column for anything else."""
    cols = [c if isinstance(c, Column) else Column(c) for c in columns]
    return {c.name: c for c in cols}


def _required(name: str) -> Column:
    return Column(name, nullable=False)


def _defaulted(name: str) -> Column:
    return Column(name, nullable=False, has_default=True)


@pytest.fixture
def catalog() -> Catalog:
    return Catalog(
        tables={
            "users": _table(_required("id"), "email", "deleted_at"),
            "notes": _table(_defaulted("id"), _required("user_id"), _required("title"),
                            "body", "meta", _defaulted("created_at")),
            "sessions": _table(_defaulted("id"), _required("user_id"), "topic", "started_at"),
            "messages": _table(_defaulted("id"), _required("session_id"), "role", "content"),
            "assignments": _table(_defaulted("id"), _required("enrollment_id"), "title"),
            "enrollments": _table(_defaulted("id"), _required("user_id")),
            "documents": _table(_defaulted("id"), _required("user_id"), "index_status",
                                "deleted_at"),
            "user_profiles": _table(_required("user_id"), "name"),
            "user_settings": _table(_required("user_id"), "theme"),
            "friendships": _table(_required("user_id"), _required("friend_id")),
            "uploads": _table(_defaulted("id"), "stage", "progress", "job_id"),
            "leases": _table(_required("key"), "holder", "expires_at"),
            "tags": _table(_defaulted("id"), "label"),
            "note_tags": _table(_required("note_id"), _required("tag_id")),
        },
        unique_indexes={
            "notes": [UniqueIndex("notes_pkey", ("id",))],
            "user_settings": [UniqueIndex("user_settings_pkey", ("user_id",))],
            "user_profiles": [UniqueIndex("user_profiles_pkey", ("user_id",))],
            "friendships": [UniqueIndex("friendships_pair", ("user_id", "friend_id"))],
            "leases": [UniqueIndex("leases_live", ("key",), partial=True)],
            "users": [UniqueIndex("users_pkey", ("id",)),
                      UniqueIndex("users_email_lower", ())],     # over lower(email)
        },
        foreign_keys=[
            ForeignKey("notes_user_id_fkey", "notes", ("user_id",), "users", ("id",)),
            ForeignKey("sessions_user_id_fkey", "sessions", ("user_id",), "users", ("id",)),
            ForeignKey("messages_session_id_fkey", "messages", ("session_id",), "sessions", ("id",)),
            ForeignKey("friendships_user_id_fkey", "friendships", ("user_id",), "users", ("id",)),
            ForeignKey("friendships_friend_id_fkey", "friendships", ("friend_id",), "users",
                       ("id",)),
            ForeignKey("note_tags_note_id_fkey", "note_tags", ("note_id",), "notes", ("id",)),
            ForeignKey("note_tags_tag_id_fkey", "note_tags", ("tag_id",), "tags", ("id",)),
        ],
        functions={
            "claim_lease": [Function("claim_lease", ("p_key", "p_holder", "p_ttl_sec"),
                                     ("p_key", "p_holder"))],
            "jobs_overview": [Function("jobs_overview")],
        },
    )


def _write(root: Path, files: dict[str, str]) -> None:
    for rel, source in files.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(textwrap.dedent(source).lstrip("\n"), encoding="utf-8")


@pytest.fixture
def scan(tmp_path):
    """Write source snippets into a throwaway tree and inventory it."""

    def _scan(files: dict[str, str] | str) -> list[CallSite]:
        _write(tmp_path, {"app.py": files} if isinstance(files, str) else files)
        return inventory(tmp_path)

    return _scan


@pytest.fixture
def drift(scan, catalog):
    """Snippets in, findings out: the whole check on a hand-built schema."""

    def _drift(files: dict[str, str] | str, allowlist=()):
        return compare(scan(files), catalog, allowlist)

    return _drift


def _kinds(findings) -> list[tuple[str, str]]:
    return [(f.kind, f.subject) for f in findings]


# ── The PostgREST grammar ────────────────────────────────────────────────────


def test_select_string_is_parsed_into_columns_and_embeds():
    select = parse_select(
        'id, title:name, total::int, meta->>kind, "quoted", *, '
        "author:users!notes_user_id_fkey!inner(id,email), messages(count), amount.sum()"
    )
    assert select.columns == ("id", "name", "total", "meta", "quoted", "amount")
    (author, messages) = select.embeds
    assert (author.relation, author.alias, author.hint) == ("users", "author", "notes_user_id_fkey")
    assert author.select.columns == ("id", "email")
    assert (messages.relation, messages.select.columns) == ("messages", ())   # count is no column
    assert not select.dynamic


def test_a_dynamic_fragment_is_marked_not_guessed():
    assert parse_select("id,{?}").dynamic
    assert parse_select("id,{?}").columns == ("id",)


def test_order_and_filter_keys_name_columns():
    assert parse_order("created_at.desc.nullslast,messages(id).asc,meta->>k.asc") == (
        ColumnRef("created_at"), ColumnRef("id", "messages"), ColumnRef("meta"))
    assert parse_filter("user_id", []) == [ColumnRef("user_id")]
    assert parse_filter("meta->>kind", []) == [ColumnRef("meta")]
    assert parse_filter("messages.role", []) == [ColumnRef("role", "messages")]
    assert parse_filter("limit", []) == []
    assert parse_filter("messages.order", []) == []
    assert parse_filter("or", ["(title.ilike.*a*,body.is.null,not.meta->>k.eq.1)"]) == [
        ColumnRef("body"), ColumnRef("meta"), ColumnRef("title")]


# ── The inventory: what it records ───────────────────────────────────────────


def test_inventory_records_every_part_of_a_call_with_its_line(scan):
    sites = scan("""
        from db.connection import table, page_all, rpc

        def load(user_id):
            rows = table("notes").select(
                "id,title,author:users!inner(email)",
                filters={"user_id": f"eq.{user_id}", "meta->>kind": "eq.x"},
                order="created_at.desc",
            )
            table("notes").insert({"user_id": user_id, "title": "t"})
            table("notes").update({"body": "b"}, filters={"id": "eq.1"})
            table("user_settings").upsert({"user_id": user_id, "theme": "dark"},
                                          on_conflict="user_id")
            table("notes").delete({"id": "eq.1"})
            list(page_all(table("messages"), "id,role", filters={"session_id": "eq.s"},
                          order="id"))
            return rpc("claim_lease", {"p_key": "k", "p_holder": "h"})
    """)
    by_line = {s.line: s for s in sites}
    assert [(s.line, s.verb, s.table or s.function) for s in sites] == [
        (4, "select", "notes"), (9, "insert", "notes"), (10, "update", "notes"),
        (11, "upsert", "user_settings"), (13, "delete", "notes"), (14, "select", "messages"),
        (16, "rpc", "claim_lease"),
    ]
    assert all(s.file == "app.py" and s.symbol == "load" and not s.unresolved for s in sites)
    select = by_line[4]
    assert select.selects[0].columns == ("id", "title")
    assert select.selects[0].embeds[0].relation == "users"
    assert select.filters == (ColumnRef("user_id"), ColumnRef("meta"))
    assert select.order == (ColumnRef("created_at"),)
    assert (by_line[9].payload, by_line[9].payload_complete) == (("title", "user_id"), True)
    assert by_line[11].on_conflict == (("user_id",),)
    assert by_line[14].call == "page_all" and by_line[14].order == (ColumnRef("id"),)
    assert (by_line[16].args, by_line[16].args_complete) == (("p_holder", "p_key"), True)


def test_async_twins_and_the_default_conflict_target(scan):
    sites = scan("""
        from db.async_connection import arpc, apage_all
        from db.connection import table

        async def run():
            await table("notes").aselect("id")
            await table("notes").aupsert({"id": "1", "user_id": "u", "title": "t"})
            [r async for r in apage_all(table("notes"), "id", order="id")]
            await arpc("jobs_overview", {})
    """)
    assert [(s.verb, s.call) for s in sites] == [
        ("select", "aselect"), ("upsert", "aupsert"), ("select", "apage_all"), ("rpc", "arpc")]
    assert sites[1].on_conflict == (("id",),)       # SupabaseTable.upsert's default
    assert sites[3].args_complete and not sites[3].unresolved


def test_methods_that_only_look_like_database_calls_are_ignored(scan):
    sites = scan("""
        import hashlib

        def run(router, rows, seen, sel):
            router.delete("/notes/{id}")
            rows.insert(0, {"a": 1})
            seen.update({"a"})
            hashlib.sha256().update(b"x")
            sel.select(0.5)
    """)
    assert sites == []


def test_excluded_paths_are_not_read(tmp_path):
    drifted = 'from db.connection import table\ntable("gone").select("id")\n'
    _write(tmp_path, {
        "services/live.py": drifted,
        "tests/test_x.py": drifted,
        "db/archive/seed.py": drifted,
        "db/backfill_encryption_aad.py": drifted,
        "scripts/backfill.py": drifted,
        "venv/lib/site.py": drifted,
    })
    assert [rel for _, rel in source_files(tmp_path)] == ["services/live.py"]
    assert [s.file for s in inventory(tmp_path)] == ["services/live.py"]


# ── compare: every finding kind fires ────────────────────────────────────────


def test_unknown_table(drift):
    (finding,) = drift("""
        from db.connection import table
        table("note_archive").select("id")
    """)
    assert (finding.kind, finding.subject, finding.line) == ("unknown_table", "note_archive", 2)


def test_unknown_column_in_every_position(drift):
    findings = drift("""
        from db.connection import table

        def run():
            table("notes").select("id,subtitle")
            table("notes").select("id", filters={"archived": "is.false"})
            table("notes").select("id", order="rank.desc")
            table("notes").insert({"user_id": "u", "title": "t", "colour": "red"})
            table("notes").update({"pinned": True}, filters={"id": "eq.1"})
            table("notes").delete({"owner": "eq.u"})
            table("notes").select("id", filters={"or": "(title.eq.a,slug.eq.b)"})
            table("sessions").select("id,messages(id,body)")
            table("sessions").select("id,messages!inner(id)", filters={"messages.kind": "eq.x"})
    """)
    assert _kinds(findings) == [
        ("unknown_column", "notes.subtitle"),
        ("unknown_column", "notes.archived"),
        ("unknown_column", "notes.rank"),
        ("unknown_column", "notes.colour"),
        ("unknown_column", "notes.pinned"),
        ("unknown_column", "notes.owner"),
        ("unknown_column", "notes.slug"),
        ("unknown_column", "messages.body"),
        ("unknown_column", "messages.kind"),
    ]
    assert [f.line for f in findings] == list(range(4, 13))


def test_a_finding_reads_as_place_then_problem_then_fix(drift):
    (finding,) = drift("""
        from db.connection import table

        def titles():
            return table("notes").select("id,subtitle")
    """)
    assert finding.symbol == "titles"
    assert finding.render() == (
        "app.py:4 notes.subtitle — select reads column `subtitle`, which `notes` does not have "
        "— add a migration, or fix the name")


def test_a_registry_entry_is_named_by_its_registry_not_by_a_line(catalog):
    """tests/schema_drift/registries.py builds sites from imported data."""
    site = CallSite(file="services/encryption.py", line=0, symbol="ENCRYPTED_COLUMNS",
                    verb="select", call="registry", table="notes",
                    selects=(parse_select("id,ciphertext"),))
    (finding,) = compare([site], catalog)
    assert finding.render().startswith(
        "services/encryption.py (ENCRYPTED_COLUMNS) notes.ciphertext — select reads column")


def test_unresolvable_embed(drift):
    findings = drift("""
        from db.connection import table

        def run():
            table("notes").select("id,messages(id)")
            table("users").select("id,friendships(friend_id)")
            table("notes").select("id,users!sessions_user_id_fkey(id)")
            table("notes").select("id,author(id)")
            table("sessions").select("id", filters={"messages.role": "eq.user"})
    """)
    assert _kinds(findings) == [
        ("unresolvable_embed", "notes->messages"),                      # no foreign key
        ("unresolvable_embed", "users->friendships"),                   # two, no hint
        ("unresolvable_embed", "notes->users!sessions_user_id_fkey"),   # hint of another pair
        ("unresolvable_embed", "notes->author"),                        # nothing by that name
        ("unresolvable_embed", "sessions->messages"),                   # filtered, not embedded
    ]
    assert "PGRST201" in findings[1].problem


def test_embeds_postgrest_does_resolve_are_not_findings(drift):
    assert drift("""
        from db.connection import table

        def run():
            table("notes").select("id,users(id,email)")                     # many-to-one
            table("users").select("id,notes(title)")                        # one-to-many
            table("users").select("id,friendships!friendships_friend_id_fkey(user_id)")
            table("users").select("id,friendships!friend_id(user_id)")      # hint by column
            table("notes").select("id,tags(label)")                         # through note_tags
            table("notes").select("id,author:user_id(email)")               # by referencing column
            table("sessions").select("id,m:messages!inner(id)", filters={"m.role": "eq.user"},
                                     order="messages(id).asc")
            table("sessions").select("id,messages(count)")
    """) == []


def test_unknown_function_and_argument_mismatch(drift):
    findings = drift("""
        from db.connection import rpc

        def run(extra):
            rpc("claim_leases", {"p_key": "k"})
            rpc("claim_lease", {"p_key": "k", "p_holder": "h", "p_ttl": 30})
            rpc("claim_lease", {"p_key": "k"})
            rpc("claim_lease", {"p_key": "k", **extra})
            rpc("claim_lease", {"p_key": "k", "p_holder": "h"})
    """)
    assert _kinds(findings) == [
        ("unknown_function", "claim_leases"),
        ("argument_mismatch", "claim_lease(p_ttl)"),      # no such argument
        ("argument_mismatch", "claim_lease(p_holder)"),   # required, never passed
    ]
    # Line 7 is not reported for the missing p_holder: `**extra` may carry it.
    assert [f.line for f in findings] == [4, 5, 6]


def test_on_conflict_needs_a_non_partial_unique_index_on_exactly_those_columns(drift):
    findings = drift("""
        from db.connection import table

        def run():
            table("notes").upsert({"user_id": "u", "title": "t"}, on_conflict="user_id,title")
            table("leases").upsert({"key": "k"}, on_conflict="key")
            table("users").upsert({"id": "u"}, on_conflict="email")
            table("sessions").upsert({"user_id": "u"})
            table("notes").upsert({"user_id": "u", "title": "t"}, on_conflict="slug")
            table("friendships").upsert({"user_id": "u", "friend_id": "f"},
                                        on_conflict="friend_id,user_id")
            table("user_settings").upsert({"user_id": "u"}, on_conflict="user_id")
    """)
    assert _kinds(findings) == [
        ("on_conflict_no_unique_index", "notes.user_id,title"),
        ("on_conflict_no_unique_index", "leases.key"),          # partial index only
        ("on_conflict_no_unique_index", "users.email"),         # index is on lower(email)
        ("on_conflict_no_unique_index", "sessions.id"),         # the default target
        ("unknown_column", "notes.slug"),
    ]
    assert "PARTIAL" in findings[1].problem and "leases_live" in findings[1].problem


def test_insert_omitting_a_not_null_column_only_when_the_payload_is_complete(drift):
    findings = drift("""
        from db.connection import table

        def run(extra, row):
            table("notes").insert({"user_id": "u"})
            table("notes").upsert({"title": "t"})
            table("notes").insert({"user_id": "u", **extra})
            table("notes").insert(row)
            table("notes").update({"body": "b"}, filters={"id": "eq.1"})
            table("notes").insert({"user_id": "u", "title": "t"})
    """)
    assert _kinds(findings) == [
        ("insert_missing_not_null", "notes.title"),
        ("insert_missing_not_null", "notes.user_id"),
    ]
    assert [f.line for f in findings] == [4, 5]


def test_seeded_drift_is_reported_at_its_own_line(drift):
    """The three shapes this check exists for, in one file."""
    findings = drift({"services/notes.py": """
        from db.connection import rpc, table


        def list_notes(user_id):
            return table("notes").select("id,title,pinned_at", filters={"user_id": "eq.u"})


        def remember(user_id, title):
            table("notes").upsert({"user_id": user_id, "title": title}, on_conflict="user_id")


        def lock(key):
            return rpc("claim_lease", {"p_key": key, "holder": "me"})
    """})
    assert [(f.file, f.line, f.symbol, f.kind, f.subject) for f in findings] == [
        ("services/notes.py", 5, "list_notes", "unknown_column", "notes.pinned_at"),
        ("services/notes.py", 9, "remember", "on_conflict_no_unique_index", "notes.user_id"),
        ("services/notes.py", 13, "lock", "argument_mismatch", "claim_lease(holder)"),
        ("services/notes.py", 13, "lock", "argument_mismatch", "claim_lease(p_holder)"),
    ]


# ── The audit's false positives stay quiet ───────────────────────────────────


def test_generic_helper_is_checked_once_per_caller_not_as_a_cross_product(scan, drift):
    source = """
        from db.connection import table

        def _count(name, filters, key="id"):
            return len(table(name).select(key, filters=filters))

        def totals(user_id, enrollment_id):
            a = _count("notes", {"user_id": f"eq.{user_id}"})
            b = _count("assignments", {"enrollment_id": f"eq.{enrollment_id}"})
            c = _count("user_profiles", {"user_id": f"eq.{user_id}"}, key="user_id")
            return a + b + c
    """
    # The naive union would test notes.enrollment_id, assignments.user_id and
    # user_profiles.id, none of which exist.
    assert drift(source) == []
    sites = scan(source)
    assert sorted((s.table, s.filters[0].column, s.selects[0].columns[0], s.via) for s in sites) == [
        ("assignments", "enrollment_id", "id", "app.py:8"),
        ("notes", "user_id", "id", "app.py:7"),
        ("user_profiles", "user_id", "user_id", "app.py:9"),
    ]
    assert {s.line for s in sites} == {4}


def test_generic_helper_still_reports_the_caller_that_is_wrong(drift):
    (finding,) = drift("""
        from db.connection import table

        def _count(name, filters):
            return len(table(name).select("id", filters=filters))

        def totals(user_id):
            return _count("notes", {"user_id": "eq.u"}) + _count("assignments", {"user_id": "eq.u"})
    """)
    assert (finding.kind, finding.subject, finding.line, finding.via) == (
        "unknown_column", "assignments.user_id", 4, "app.py:7")
    assert "reached from app.py:7" in finding.render()


def test_same_named_functions_in_different_modules_are_not_confused(drift):
    assert drift({
        "services/notes_store.py": """
            from db.connection import table

            def _insert(row):
                table("notes").insert(row)

            def add_note(user_id):
                _insert({"user_id": user_id, "title": "t"})
        """,
        "services/tag_store.py": """
            from db.connection import table

            def _insert(row):
                table("tags").insert(row)

            def add_tag():
                _insert({"label": "x"})
        """,
    }) == []


def test_branch_on_the_table_name_keeps_each_filter_with_its_table(scan, drift):
    """services/account_summary.py: `if name == "assignments": … enrollment_id`."""
    source = """
        from db.connection import table

        SUMMARY_TABLES = (("enrollments", "id"), ("assignments", "id"), ("notes", "id"),
                          ("documents", "id"))

        def _count(name, filters, key):
            return len(table(name).select(key, filters=filters))

        def summarize(user_id, enrollment_ids):
            counts = {}
            for name, key in SUMMARY_TABLES:
                if name == "enrollments":
                    counts[name] = len(enrollment_ids)
                elif name == "assignments":
                    counts[name] = _count(name, {"enrollment_id": "in.(1)"}, key)
                else:
                    counts[name] = _count(name, {"user_id": f"eq.{user_id}"}, key)
            return counts
    """
    assert drift(source) == []
    assert sorted((s.table, s.filters[0].column) for s in scan(source)) == [
        ("assignments", "enrollment_id"), ("documents", "user_id"), ("notes", "user_id")]


def test_early_exit_guards_what_follows(drift):
    assert drift("""
        from db.connection import table

        def owned(name, owner):
            if name == "assignments":
                return table(name).select("id", filters={"enrollment_id": f"eq.{owner}"})
            return table(name).select("id", filters={"user_id": f"eq.{owner}"})

        def run(owner):
            return owned("assignments", owner), owned("notes", owner)
    """) == []


def test_generic_row_builder_contributes_only_the_keys_of_the_table_it_is_built_for(scan, drift):
    """services/account_bundle.py::_target_row."""
    source = """
        from db.connection import table

        _RESET = {"index_status": "pending"}

        def _target_row(name, row, user_id):
            out = dict(row)
            out["user_id"] = user_id
            if name == "documents":
                out.update(_RESET)
                out["deleted_at"] = None
            return out

        def import_account(user_id):
            profile = _target_row("user_profiles", {"name": "n"}, user_id)
            table("user_profiles").upsert(profile, on_conflict="user_id")
            document = _target_row("documents", {"id": "d"}, user_id)
            table("documents").insert(document)
    """
    assert drift(source) == []
    payloads = {s.table: s.payload for s in scan(source)}
    assert payloads == {
        "user_profiles": ("name", "user_id"),
        "documents": ("deleted_at", "id", "index_status", "user_id"),
    }


def test_plain_data_specs_resolve_through_the_constructor_call(scan, drift):
    """`db(spec.table)` with `SPEC = Spec(table=…)` (the shape the removed
    services/staged_jobs.py used)."""
    files = {
        "services/staged.py": """
            from dataclasses import dataclass
            from typing import Callable

            @dataclass(frozen=True)
            class Spec:
                table: str
                owner_column: str

                @property
                def owner_path(self) -> str:
                    return f"{self.owner_column}->>owner"

            def claim(spec: Spec, db: Callable, row_id: str, owner: str) -> bool:
                return bool(db(spec.table).update(
                    {"stage": "running", spec.owner_column: {"owner": owner}},
                    filters={"id": f"eq.{row_id}", spec.owner_path: f"eq.{owner}"}))
        """,
        "services/uploads.py": """
            from db.connection import table
            from services import staged

            SPEC = staged.Spec(table="uploads", owner_column="progress")

            def run(row_id):
                return staged.claim(SPEC, table, row_id, "me")
        """,
    }
    (site,) = scan(files)
    assert (site.table, site.payload, site.unresolved) == ("uploads", ("progress", "stage"), ())
    assert site.filters == (ColumnRef("id"), ColumnRef("progress"))
    assert drift(files) == []
    files["services/uploads.py"] = files["services/uploads.py"].replace('"progress"', '"owners"')
    # Reported for the write and for the filter: both name the missing column.
    assert set(_kinds(drift(files))) == {("unknown_column", "uploads.owners")}


def test_loop_over_a_registry_of_specs_binds_each_spec_whole(scan, drift):
    source = """
        from dataclasses import dataclass
        from db.connection import table, page_all

        @dataclass(frozen=True)
        class _Spec:
            name: str
            key: str = "user_id"
            order: str = "id"

        SPECS = (_Spec("notes"), _Spec("assignments", key="enrollment_id"),
                 _Spec("user_profiles", order="user_id"))

        def export(owner):
            for spec in SPECS:
                yield from page_all(table(spec.name), filters={spec.key: f"eq.{owner}"},
                                    order=spec.order)
    """
    assert drift(source) == []
    assert sorted((s.table, s.filters[0].column, s.order[0].column) for s in scan(source)) == [
        ("assignments", "enrollment_id", "id"), ("notes", "user_id", "id"),
        ("user_profiles", "user_id", "user_id")]


def test_rows_built_away_from_the_call_are_followed_to_their_keys(scan, drift):
    source = """
        from pydantic import BaseModel
        from db.connection import table

        ALLOWED = {"title", "body"}

        class NoteBody(BaseModel):
            user_id: str
            title: str
            body: str | None = None
            nonce: str = ""

        def create(body: NoteBody):
            table("notes").insert(body.model_dump(exclude={"nonce"}))

        def patch(note_id, incoming: dict):
            changes = {k: v for k, v in incoming.items() if k in ALLOWED}
            changes["meta"] = {}
            table("notes").update(changes, filters={"id": f"eq.{note_id}"})

        def bulk(user_id, titles):
            rows = []
            for title in titles:
                rows.append({"user_id": user_id, "title": title})
            if rows:
                table("notes").insert(rows)

        def seed(user_id):
            row = {"user_id": user_id, **{c: v.upper() for c, v in (("title", "t"), ("body", "b"))}}
            row.update(meta=None)
            table("notes").insert([row])
    """
    assert drift(source) == []
    by_symbol = {s.symbol: s for s in scan(source)}
    assert by_symbol["create"].payload == ("body", "title", "user_id")
    assert by_symbol["patch"].payload == ("body", "meta", "title")
    assert by_symbol["bulk"].payload == ("title", "user_id")
    assert by_symbol["seed"].payload == ("body", "meta", "title", "user_id")
    assert all(s.payload_complete and not s.unresolved for s in by_symbol.values())


def test_a_misnamed_key_in_a_followed_row_is_still_reported(drift):
    findings = drift("""
        from db.connection import table

        ALLOWED = {"title", "colour"}

        def patch(note_id, incoming: dict):
            changes = {k: v for k, v in incoming.items() if k in ALLOWED}
            table("notes").update(changes, filters={"id": f"eq.{note_id}"})

        def bulk(user_id):
            rows = []
            rows.append({"user_id": user_id, "title": "t", "pinned": True})
            table("notes").insert(rows)
    """)
    assert _kinds(findings) == [("unknown_column", "notes.colour"),
                                ("unknown_column", "notes.pinned")]


def test_filters_and_keywords_kept_in_module_constants_are_read(scan, drift):
    source = """
        from db.connection import table

        LIVE = {"deleted_at": "is.null"}
        _READ = {"order": "started_at.desc", "limit": 5}
        _COLUMNS = "id,topic"

        def _own(user_id, **more):
            return {"user_id": f"eq.{user_id}", **more}

        def recent(user_id):
            users = table("users").select("id", filters={"id": f"eq.{user_id}", **LIVE})
            return users, table("sessions").select(_COLUMNS, filters=_own(user_id, topic="eq.x"),
                                                   **_READ)
    """
    assert drift(source) == []
    users, sessions = scan(source)
    assert users.filters == (ColumnRef("id"), ColumnRef("deleted_at"))
    assert sessions.filters == (ColumnRef("user_id"), ColumnRef("topic"))
    assert sessions.order == (ColumnRef("started_at"),) and not sessions.unresolved


# ── What the AST cannot see is recorded, never guessed ───────────────────────


def test_dynamic_parts_are_marked_unresolved_and_pinned(scan, catalog):
    sites = scan("""
        from db.connection import table, rpc

        def read(name, columns, order, filters):
            return table(name).select(",".join(columns), filters=filters, order=order)

        def write(row, target, extra):
            table("notes").upsert(row, on_conflict=target)
            table("notes").update({"title": "t"}, **extra)

        def call(fn, params):
            return rpc(fn, params)
    """)
    assert unresolved_pins(sites) == {
        "app.py::call::args": 1,
        "app.py::call::function": 1,
        "app.py::read::filters": 1,
        "app.py::read::order": 1,
        "app.py::read::select": 1,
        "app.py::read::table": 1,
        "app.py::write::on_conflict": 1,
        "app.py::write::payload": 1,
        "app.py::write::splat": 1,
    }
    # Nothing is invented for the parts that did not resolve.
    assert compare(sites, catalog) == []


def test_pins_fail_in_both_directions():
    baseline = {"a.py::f::table": 1, "a.py::g::payload": 2}
    assert check_pins(dict(baseline), baseline) == []
    (new,) = check_pins({**baseline, "b.py::h::filters": 1}, baseline)
    assert "b.py h" in new and "new call(s)" in new and "filters" in new
    (grown,) = check_pins({**baseline, "a.py::g::payload": 3}, baseline)
    assert "1 new call(s)" in grown
    (stale,) = check_pins({"a.py::g::payload": 2}, baseline)
    assert "a.py f" in stale and "stale pin" in stale


# ── The allowlist ────────────────────────────────────────────────────────────

_DRIFTED = """
    from db.connection import table

    def helper():
        return table("notes").select("id,subtitle")
"""


def test_allowlist_excuses_a_finding_by_site_or_by_subject(drift):
    by_site = Allow(kind="unknown_column", site="app.py::helper", reason="test")
    by_subject = Allow(kind="unknown_column", subject="notes.sub*", reason="test")
    assert len(drift(_DRIFTED)) == 1
    assert drift(_DRIFTED, [by_site]) == []
    assert drift(_DRIFTED, [by_subject]) == []


def test_allowlist_entry_that_matches_nothing_is_itself_a_finding(drift):
    wrong_kind = Allow(kind="unknown_table", site="app.py::helper", reason="test")
    elsewhere = Allow(kind="unknown_column", site="app.py::other", subject="notes.subtitle",
                      reason="test")
    findings = drift(_DRIFTED, [wrong_kind, elsewhere])
    assert sorted(f.kind for f in findings) == ["stale_allowlist", "stale_allowlist",
                                                 "unknown_column"]
    stale = next(f for f in findings if f.kind == "stale_allowlist")
    assert "no longer matches" in stale.problem and "allowlist.py" in stale.fix


@pytest.mark.parametrize("entry", [
    Allow(kind="unknown_column", reason="no site and no subject"),
    Allow(kind="unknown_column", site="a.py::f", reason="  "),
    Allow(kind="typo", site="a.py::f", reason="r"),
    Allow(kind="stale_allowlist", site="a.py::f", reason="r"),
])
def test_allowlist_entry_must_say_what_where_and_why(entry):
    with pytest.raises(ValueError):
        validate_allowlist([entry])


def test_the_committed_allowlist_is_well_formed():
    validate_allowlist(ALLOWLIST)


# ── Catalog rows and the function smoke's argument building ──────────────────


def test_function_row_keeps_input_argument_names_and_the_required_ones():
    fn = function_from_row("f", ["p_a", "p_b", "p_c", "out_x"], ["i", "i", "b", "o"], 3, 1)
    assert (fn.args, fn.required) == (("p_a", "p_b", "p_c"), ("p_a", "p_b"))
    table_fn = function_from_row("g", ["p_a", "id", "name"], ["i", "t", "t"], 1, 0)
    assert (table_fn.args, table_fn.required) == (("p_a",), ("p_a",))
    assert function_from_row("h", [], None, 0, 0) == Function("h")


def test_function_smoke_builds_a_typed_call_and_a_null_call():
    arguments = function_smoke.input_arguments(
        ["p_key", "p_limit", "total"], ["i", "i", "t"], ["text", "integer"])
    assert arguments == [("p_key", "text"), ("p_limit", "integer")]
    typed, nulls = function_smoke.build_calls("claim", arguments, strict=False)
    assert typed == ('select count(*) from "public"."claim"("p_key" => \'schema_drift_smoke\', '
                     '"p_limit" => 1) as smoke')
    assert '"p_key" => null::text' in nulls and '"p_limit" => null::integer' in nulls
    # Postgres does not run a STRICT function on NULL input: nothing to learn.
    assert len(function_smoke.build_calls("claim", arguments, strict=True)) == 1
    assert len(function_smoke.build_calls("overview", [], strict=False)) == 1
    with pytest.raises(KeyError):
        function_smoke.build_calls("f", [("p_shape", "polygon")], strict=False)
    # A type outside the search_path comes back schema-qualified.
    (elsewhere,) = function_smoke.build_calls(
        "match", [("query_embedding", "extensions.vector")], strict=True)
    assert elsewhere.endswith('("query_embedding" => array_fill(0, array[768])::extensions.vector) '
                              "as smoke")


def test_function_smoke_fails_on_drift_and_on_a_body_it_never_reached():
    Call, Result = function_smoke.Call, function_smoke.Result
    ran = Call("select 1")
    drifted = Call("select f()", "42703", 'column "gone" does not exist')
    refused = Call("select g()", "22023", "invalid arguments")
    results = [
        Result("fine()", "fine", (ran, refused)),             # one call got through
        Result("f()", "f", (ran, drifted)),                   # class 42 always fails
        Result("g()", "g", (refused, refused)),               # never ran to the end
        Result("scenario: s", "s", (ran, refused), scripted=True),
        Result("h(p polygon)", "h", (), problem="no dummy value for argument type 'polygon'"),
    ]
    assert [r.status for r in results] == ["ok", "broken", "rejected", "rejected", "broken"]
    problems = function_smoke.failures(results)
    # none of them is in `results`: each is reported as naming no function
    listed = sorted(function_smoke.ARGUMENTS) + sorted(function_smoke.CANNOT_CALL_BLIND)
    assert len(problems) == 4 + len(listed)
    assert "does not have" in problems[0] and "42703" in problems[0]
    assert "CANNOT_CALL_BLIND" in problems[1]
    assert "hand-written statement" in problems[2]
    assert "polygon" in problems[3]


# ── The real tree ────────────────────────────────────────────────────────────


@pytest.fixture(scope="module")
def real_sites():
    started = time.perf_counter()
    sites = inventory(BACKEND)
    return sites, time.perf_counter() - started


def test_the_real_inventory_is_large_fast_and_mostly_resolved(real_sites):
    sites, seconds = real_sites
    resolved = [s for s in sites if not s.unresolved]
    # Floors, not exact counts: they catch the inventory going blind (a renamed
    # `table()` or a moved db layer would drop these to almost nothing).
    assert len(sites) > 800
    assert len({s.table for s in sites if s.table}) > 60
    assert sum(1 for s in sites if s.verb == "rpc") > 20
    assert len(resolved) / len(sites) > 0.85
    assert seconds < 30, f"the inventory took {seconds:.1f}s; it has to stay in seconds"


def test_unresolved_call_sites_match_the_baseline(real_sites):
    """A database call the AST cannot resolve is a hole in the drift check.
    Each one is pinned; a new one has to be looked at before it is added."""
    sites, _ = real_sites
    problems = check_pins(unresolved_pins(sites), load_baseline())
    assert not problems, "schema drift: unresolved call sites changed:\n  " + "\n  ".join(problems)
