import hashlib
import json
from copy import deepcopy

import pytest

import db.seed_local_rich as rich
import db.seed_local_study as study
from db import local_study_data, seed_helpers as h, seed_local_owner as owner_seed
from e2e_oracles import judges
from e2e_oracles.gather import ciphertext_manifest
from models.study_guide import GuideContent
from services.encryption import ENCRYPTED_COLUMNS, bind, decrypt, decrypt_json, encrypt
from services import profiles
from tests.seed_memory_db import MemoryDatabase, use_study_seed


def test_guard_refuses_non_local(monkeypatch):
    monkeypatch.setenv("APP_ENV", "local")
    monkeypatch.setenv("SUPABASE_URL", "https://prod.supabase.co")
    with pytest.raises(SystemExit, match="not local"):
        rich._guard_local()


def test_guard_allows_local(monkeypatch):
    monkeypatch.setenv("APP_ENV", "local")
    monkeypatch.setenv("SUPABASE_URL", "http://127.0.0.1:54321")
    rich._guard_local()  # no raise


# ── PKG-14 final fix round: seeded tiers follow the launch cuts (A95) ────────


def _seeded_graph_nodes(monkeypatch) -> list[dict]:
    """Every graph_nodes row the rich seed writes (seed_graph + the loop users),
    captured at the helper seam — no database."""
    from unittest.mock import MagicMock

    rows: list[dict] = []

    def upsert(name, row, **kw):
        if name == "graph_nodes":
            rows.append(dict(row))

    monkeypatch.setattr(rich.h, "upsert", upsert)
    monkeypatch.setattr(rich.h, "insert_if_absent", lambda *a, **k: None)
    monkeypatch.setattr(rich, "table", lambda name: MagicMock(select=MagicMock(return_value=[])))
    rich.seed_graph()
    rich.seed_learning_loop()
    return rows


def test_every_seeded_tier_is_tier_for_its_score(monkeypatch):
    from learning.bkt import tier_for

    rows = _seeded_graph_nodes(monkeypatch)
    assert rows, "the seed writes no graph_nodes rows"
    for row in rows:
        assert row["mastery_tier"] == tier_for(row["mastery_score"]), row["id"]


def test_the_seeded_student_covers_every_tier(monkeypatch):
    """frontend/e2e/graph.spec.ts's journey guard: the rich seed has a node in
    EVERY tier for rich-user-active — after the launch cuts (mastered ≥ 0.95)."""
    from learning.bkt import tier_for

    tiers = {
        tier_for(score)
        for nodes in rich._GRAPH_NODES.values()
        for _id, _name, score in nodes
    }
    assert tiers == {"mastered", "learning", "struggling", "unexplored"}
    active = [r for r in _seeded_graph_nodes(monkeypatch) if r["user_id"] == rich.USER_ACTIVE]
    assert {r["mastery_tier"] for r in active} == tiers


def test_guard_allows_test_environment(monkeypatch):
    # scripts/e2e-up.sh accepts APP_ENV=test; its rich seed must not abort.
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("SUPABASE_URL", "http://127.0.0.1:54321")
    rich._guard_local()


@pytest.mark.parametrize("url", ["http://localhost:54321", "http://[::1]:54321"])
def test_guard_accepts_other_exact_loopback_hosts(monkeypatch, url):
    monkeypatch.setenv("APP_ENV", "local")
    monkeypatch.setenv("SUPABASE_URL", url)
    rich._guard_local()


@pytest.mark.parametrize("environment", ["production", "staging", "dev", "development", ""])
def test_guard_refuses_non_local_environments(monkeypatch, environment):
    monkeypatch.setenv("APP_ENV", environment)
    monkeypatch.setenv("SUPABASE_URL", "http://127.0.0.1:54321")
    with pytest.raises(SystemExit, match="APP_ENV=local"):
        rich._guard_local()


@pytest.mark.parametrize("url", [
    "https://127.0.0.1.evil.example", "https://localhost.evil.example",
    "https://remote.example/localhost", "http://[invalid", "", "file://localhost/database",
])
def test_guard_rejects_loopback_substrings_and_malformed_urls(monkeypatch, url):
    monkeypatch.setenv("APP_ENV", "local")
    monkeypatch.setenv("SUPABASE_URL", url)
    with pytest.raises(SystemExit, match="not local"):
        rich._guard_local()


def _database(monkeypatch):
    db = MemoryDatabase()
    monkeypatch.setenv("APP_ENV", "local")
    monkeypatch.setenv("SUPABASE_URL", "http://127.0.0.1:54321")
    for module in (rich, h, owner_seed, profiles):
        monkeypatch.setattr(module, "table", db.table)
    db.rows["roles"] = [{"id": "11111111-2222-4333-8444-555555555555", "slug": "admin"}]
    db.rows["users"] = [{
        "id": "user-personal", "email": encrypt("developer@gmail.com"),
        "google_id": "personal", "onboarding_completed": False, "is_approved": True,
    }]
    db.rows["user_profiles"] = [{"user_id": "user-personal", "name": encrypt("Real Developer")}]
    return db


@pytest.fixture
def local_database(monkeypatch):
    """A local account before its first seed, with the study dataset left
    out: these tests pin the rich copy alone. `database_with_study` has both."""
    monkeypatch.setattr(study, "apply", lambda owner_id, **_: {})
    return _database(monkeypatch)


@pytest.fixture
def database_with_study(monkeypatch):
    """The same account, with the real study seed writing to the same database."""
    db = _database(monkeypatch)
    use_study_seed(monkeypatch, db)
    return db


def _seed_personal():
    rich.main(["--owner-email", " Developer@Gmail.com "])


def test_owner_dataset_populates_all_surfaces_and_is_a_true_noop_on_rerun(local_database):
    before_identity = deepcopy(local_database.rows["users"][0])
    before_profile = deepcopy(local_database.rows["user_profiles"][0])
    _seed_personal()
    assert len(local_database.rows["enrollments"]) == 5
    assert len(local_database.rows["graph_nodes"]) == 13
    assert len(local_database.rows["graph_edges"]) == 7
    assert len(local_database.rows["node_mastery_events"]) == 6
    assert len(local_database.rows["documents"]) == 3
    assert len(local_database.rows["course_chunks"]) == 3
    assert len(local_database.rows["notes"]) == 2
    assert len(local_database.rows["quiz_attempts"]) == 3
    assert len(local_database.rows["gradebook_categories"]) == 9
    assert len(local_database.rows["assignments"]) == 11
    assert len(local_database.rows["rooms"]) == 2
    assert local_database.rows["users"][0] == {**before_identity, "onboarding_completed": True}
    assert local_database.rows["user_profiles"][0] == before_profile
    assert not local_database.rows["user_roles"]
    assert all(row["user_id"] == "user-personal" for row in local_database.rows["graph_nodes"])
    assert all(row["visibility"] == "private" and row["uploader_id"] == "user-personal"
               and len(row["embedding"]) == 768 for row in local_database.rows["course_chunks"])
    snapshot = deepcopy(local_database.rows)
    writes = len(local_database.writes)
    _seed_personal()
    assert local_database.rows == snapshot
    assert len(local_database.writes) == writes


def test_owner_chunks_key_on_course_code_and_invite_codes_are_joinable(local_database):
    _seed_personal()
    codes = {row["course_code"] for row in local_database.rows["courses"]}
    # Retrieval filters course_chunks on the course code, never the courses id.
    assert {row["course_id"] for row in local_database.rows["course_chunks"]} <= codes
    # The join route upper-cases the typed code before its exact-match lookup.
    assert all(row["invite_code"] == row["invite_code"].upper() for row in local_database.rows["rooms"])


@pytest.mark.parametrize("database", ["local_database", "database_with_study"])
def test_owner_seed_keeps_oracle_ciphertext_and_foreign_keys_clean(database, request):
    local_database = request.getfixturevalue(database)
    _seed_personal()
    for table_name, pk, column in ciphertext_manifest():
        # .get: the database, not the study seed, numbers an outline row.
        rows = [row for row in local_database.rows[table_name] if row.get(column) is not None]
        pairs = [(row.get(pk), row[column]) for row in rows]
        # Each value opens in its own cell (finding M13): a value the owner
        # seed copied without re-sealing it for the owner's row would not.
        cell = {row[column]: row for row in rows}

        def opened(value, table_name=table_name, column=column, cell=cell):
            return decrypt(value, bind=bind(table_name, column, cell[value]))

        assert judges.ciphertext_findings(table_name, column, pairs, opened) == []
    references = {
        "enrollments": {"user_id": "users", "offering_id": "course_offerings"},
        "graph_nodes": {"user_id": "users", "course_id": "courses"},
        "graph_edges": {"source_node_id": "graph_nodes", "target_node_id": "graph_nodes"},
        "node_mastery_events": {"node_id": "graph_nodes"},
        "gradebook_categories": {"enrollment_id": "enrollments"},
        "assignments": {"enrollment_id": "enrollments", "category_id": "gradebook_categories"},
        "documents": {"user_id": "users", "offering_id": "course_offerings"},
        "notes": {"user_id": "users", "offering_id": "course_offerings"},
        "course_chunks": {"doc_id": "documents", "uploader_id": "users"},
        "rooms": {"created_by": "users", "owner_id": "users"},
        "room_members": {"room_id": "rooms", "user_id": "users"},
        "room_messages": {"room_id": "rooms", "user_id": "users"},
        "room_summaries": {"room_id": "rooms"},
        "quiz_attempts": {"concept_node_id": "graph_nodes", "user_id": "users"},
        "quiz_context": {"concept_node_id": "graph_nodes", "user_id": "users"},
        "study_guides": {"exam_id": "assignments", "user_id": "users"},
        "sessions": {"offering_id": "course_offerings", "user_id": "users"},
        "messages": {"session_id": "sessions"},
        "quiz_responses": {"attempt_id": "quiz_attempts"},
        "flashcards": {"user_id": "users"},
        "flashcard_sets": {"user_id": "users", "exam_id": "assignments"},
    }
    for child, fields in references.items():
        for field, parent in fields.items():
            parent_ids = {row["id"] for row in local_database.rows[parent]}
            # A null reference is no orphan: a study guide for the whole
            # course has no exam, a study assignment no category.
            orphans = [row.get("id") for row in local_database.rows[child]
                       if row.get(field) is not None and row[field] not in parent_ids]
            assert judges.orphan_findings(f"{child}->{parent}", orphans) == []


def _seeded_guide(db, user_id):
    row = next(r for r in db.rows["study_guides"] if r["user_id"] == user_id)
    return row, GuideContent.model_validate(
        decrypt_json(row["content"], bind=bind("study_guides", "content", row)))


def test_the_seeded_guide_is_a_ready_format_2_guide_with_every_seedable_block(local_database):
    rich.main([])
    row, content = _seeded_guide(local_database, rich.USER_ACTIVE)

    assert row["id"] == rich.GUIDE_CS_MIDTERM
    assert (row["format"], row["status"], row["scope_kind"]) == (2, "ready", "exam")
    assert row.get("saved_at") is None and row.get("answers") is None
    assert [s.id for s in content.sections] == ["s1", "s2", "s3"]
    assert {s.status for s in content.sections} == {"written"}
    assert sum(s.weight for s in content.sections) == 100
    items = [item for s in content.sections for item in s.items]
    assert {item.type for item in items} == {
        "prose", "formula", "worked_example", "comparison", "key_terms", "concept_map", "check"}
    assert all(item.id.startswith(f"{s.id}-i") for s in content.sections for item in s.items)
    assert len({item.id for item in items}) == len(items)
    assert all(item.summary for item in items if item.type == "prose")
    for check in (item for item in items if item.type == "check"):
        assert check.correct_id in {option.id for option in check.options}
        assert check.explain_correct and check.explain_incorrect


def test_the_seeded_guide_names_concepts_and_documents_the_seed_gives_that_user(local_database):
    rich.main([])
    row, content = _seeded_guide(local_database, rich.USER_ACTIVE)
    nodes = {
        n["concept_name"]: n["mastery_tier"] for n in local_database.rows["graph_nodes"]
        if n["user_id"] == rich.USER_ACTIVE and n["course_id"] == rich.COURSE_CS
    }
    items = [item for s in content.sections for item in s.items]

    assert {s.concept: s.tier for s in content.sections} == {
        name: nodes[name] for name in ("Variables and Types", "Control Flow", "Recursion")}
    assert {item.concept for item in items if item.type == "check"} <= set(nodes)
    assert {n.concept for item in items if item.type == "concept_map" for n in item.nodes} <= set(nodes)

    documents = {
        d["id"]: d["file_name"] for d in local_database.rows["documents"]
        if d["user_id"] == rich.USER_ACTIVE and d["offering_id"] == rich.OFF_CS_F25
    }
    assert row["material_ids"] == list(documents) and documents
    assert {s.id: s.name for s in content.sources} == {
        f"document:{doc_id}": name for doc_id, name in documents.items()}
    cited = {c for item in items if item.type == "prose" for p in item.paragraphs for c in p.citations}
    assert cited and cited <= {s.id for s in content.sources}


def test_the_owners_copy_of_the_guide_points_at_the_owners_own_documents(local_database):
    _seed_personal()
    row, content = _seeded_guide(local_database, "user-personal")
    own_documents = {
        d["id"] for d in local_database.rows["documents"]
        if d["user_id"] == "user-personal" and d["offering_id"] == rich.OFF_CS_F25
    }

    assert row["id"] != rich.GUIDE_CS_MIDTERM
    assert set(row["material_ids"]) == own_documents and own_documents
    assert {s.id for s in content.sources} == {f"document:{doc_id}" for doc_id in own_documents}


def test_owner_can_reuse_existing_enrollment_and_concept_without_resetting_them(local_database):
    local_database.rows["enrollments"].append({
        "id": "my-enrollment", "user_id": "user-personal", "offering_id": rich.OFF_CS_F25,
        "nickname": "Keep my nickname",
    })
    local_database.rows["graph_nodes"].append({
        "id": "my-variable", "user_id": "user-personal", "course_id": rich.COURSE_CS,
        "concept_name": "Variables and Types", "mastery_score": 0.99,
    })
    _seed_personal()
    assert local_database.rows["enrollments"][0]["nickname"] == "Keep my nickname"
    assert local_database.rows["graph_nodes"][0]["mastery_score"] == 0.99
    assert any(row["enrollment_id"] == "my-enrollment" for row in local_database.rows["assignments"])
    assert any(row["node_id"] == "my-variable" for row in local_database.rows["node_mastery_events"])


def test_owner_seed_preserves_edits_to_sample_records(local_database):
    _seed_personal()
    assignment = local_database.rows["assignments"][0]
    assignment["title"] = "My revised homework"
    assignment["points_earned"] = encrypt("99")
    note = local_database.rows["notes"][0]
    note["body"] = encrypt("My revised study notes")
    before = deepcopy(local_database.rows)
    local_database.writes.clear()
    _seed_personal()
    assert local_database.rows == before
    assert local_database.writes == []


def test_partial_owner_seed_can_resume_after_a_write_failure(local_database, monkeypatch):
    original_insert = owner_seed.OwnerSeedWriter.insert_if_absent
    failed = False

    def interrupt_once(writer, name, row_id, row):
        nonlocal failed
        if name == "documents" and not failed:
            failed = True
            raise RuntimeError("interrupted")
        return original_insert(writer, name, row_id, row)

    with monkeypatch.context() as context:
        context.setattr(owner_seed.OwnerSeedWriter, "insert_if_absent", interrupt_once)
        with pytest.raises(RuntimeError, match="interrupted"):
            _seed_personal()
    assert local_database.rows["users"][0]["onboarding_completed"] is False
    _seed_personal()
    assert local_database.rows["users"][0]["onboarding_completed"] is True
    assert len(local_database.rows["documents"]) == 3
    assert len(local_database.rows["assignments"]) == 11
    assert len(local_database.rows["graph_nodes"]) == 13


def test_two_owners_get_independent_datasets_and_sample_fixtures_remain_unchanged(local_database):
    rich.main([])
    baseline_nodes = deepcopy([row for row in local_database.rows["graph_nodes"] if row["user_id"] == rich.USER_ACTIVE])
    baseline_assignments = deepcopy(local_database.rows["assignments"])
    _seed_personal()
    local_database.rows["users"].append({"id": "user-second-owner", "onboarding_completed": True})
    rich.main(["--owner-user-id", "user-second-owner"])
    assert [row for row in local_database.rows["graph_nodes"] if row["user_id"] == rich.USER_ACTIVE] == baseline_nodes
    assert all(row in local_database.rows["assignments"] for row in baseline_assignments)
    assert len(local_database.rows["graph_nodes"]) == 39 + len(rich.LOOP_USERS) * rich.SEED_LOOP_CONCEPTS
    assert len(local_database.rows["rooms"]) == 6


@pytest.mark.parametrize("args", [["--owner-email", "missing@gmail.com"], ["--owner-user-id", "missing"]])
def test_missing_owner_fails_before_writing(local_database, args):
    with pytest.raises(SystemExit):
        rich.main(args)
    assert local_database.writes == []


def test_duplicate_email_requires_an_explicit_user_id(local_database):
    local_database.rows["users"].append({"id": "duplicate", "email": encrypt("developer@gmail.com")})
    with pytest.raises(SystemExit):
        _seed_personal()
    assert local_database.writes == []


def test_wrong_encryption_key_fails_before_writing(local_database):
    local_database.rows["users"][0]["email"] = "not-ciphertext"
    with pytest.raises(SystemExit):
        _seed_personal()
    assert local_database.writes == []


def test_cli_refuses_both_owner_options(local_database):
    with pytest.raises(SystemExit):
        rich.main(["--owner-email", "developer@gmail.com", "--owner-user-id", "user-personal"])
    assert local_database.writes == []


def test_cli_checks_environment_before_looking_up_an_owner(local_database, monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")

    def unexpected_database_access(_name):
        pytest.fail("the guard must run before any database access")

    monkeypatch.setattr(owner_seed, "table", unexpected_database_access)
    with pytest.raises(SystemExit, match="APP_ENV=local"):
        _seed_personal()
    assert local_database.writes == []


def test_email_lookup_pages_past_the_postgrest_row_cap(local_database):
    local_database.rows["users"] = [
        {"id": f"a-{i:04d}", "email": encrypt(f"user{i}@example.test")} for i in range(1001)
    ] + local_database.rows["users"]
    assert owner_seed.resolve_owner(email="developer@gmail.com")["id"] == "user-personal"


def test_email_lookup_skips_a_row_encrypted_under_another_key(local_database):
    local_database.rows["users"].insert(0, {"id": "a-stray", "email": "not-ciphertext"})
    assert owner_seed.resolve_owner(email="developer@gmail.com")["id"] == "user-personal"


def test_email_lookup_names_the_key_when_nothing_matches_and_rows_were_unreadable(local_database):
    local_database.rows["users"].insert(0, {"id": "a-stray", "email": "not-ciphertext"})
    with pytest.raises(ValueError, match="ENCRYPTION_KEY"):
        owner_seed.resolve_owner(email="nobody@gmail.com")


def test_owner_room_messages_carry_the_owner_name(local_database):
    _seed_personal()
    mine = [row for row in local_database.rows["room_messages"] if row["user_id"] == "user-personal"]
    assert mine and all(row["user_name"] == "Real Developer" for row in mine)


# ── seed_owner: the callable both the CLI and the local-seed watcher run ────


def test_seed_owner_is_quiet_and_returns_what_it_created(local_database, capsys):
    """The watcher seeds in a backend thread: no stdout summary, a count instead."""
    owner = {"id": "user-personal", "onboarding_completed": False}
    created = rich.seed_owner(owner, report=False)
    assert created > 0
    assert capsys.readouterr().out == ""
    assert local_database.rows["users"][0]["onboarding_completed"] is True
    assert rich.seed_owner({"id": "user-personal", "onboarding_completed": True}, report=False) == 0


def test_seed_owner_counts_only_its_own_run(local_database):
    """h.counts is process-global; a second owner's run must not inherit the first's."""
    local_database.rows["users"].append({"id": "user-other", "onboarding_completed": False})
    rich.seed_owner({"id": "user-personal"}, report=False)
    before = len(local_database.writes)
    second = rich.seed_owner({"id": "user-other"}, report=False)
    inserts = [write for write in local_database.writes[before:] if write[1] == "insert"]
    assert second == len(inserts) > 0


def test_seed_owner_refuses_outside_local_without_exiting(local_database, monkeypatch):
    """A watcher thread must get an exception, never SystemExit."""
    monkeypatch.setenv("SUPABASE_URL", "https://prod.supabase.co")
    with pytest.raises(RuntimeError, match="local"):
        rich.seed_owner({"id": "user-personal"}, report=False)
    assert local_database.writes == []


def test_owner_seed_skips_the_sample_feedback_and_issue_reports(local_database):
    """Those rows exist for the ciphertext oracle's baseline, not as account
    content: on a developer's account they would read as real submissions."""
    _seed_personal()
    assert local_database.rows["feedback"] == []
    assert local_database.rows["issue_reports"] == []


def test_owner_seed_existence_probes_select_only_key_columns(local_database):
    """A probe must not drag back ciphertext or 768-float embeddings."""
    _seed_personal()
    probes = [(name, columns) for name, columns in local_database.selects if columns == "*"]
    assert probes == []
    chunk_probes = {columns for name, columns in local_database.selects if name == "course_chunks"}
    assert chunk_probes == {"id"}


def test_default_seed_retains_learning_loop_assets(local_database):
    """The owner-aware CLI must still supply the full function-mode E2E bank."""
    rich.main([])
    expected_nodes = {
        rich.loop_node_id(user_id, slug)
        for user_id in rich.LOOP_USERS
        for slug, _name, _text in rich.LOOP_NODES
    }
    nodes = [row for row in local_database.rows["graph_nodes"] if row["user_id"] in rich.LOOP_USERS]
    assert {row["id"] for row in nodes} == expected_nodes
    assert len(local_database.rows["check_items"]) == rich.SEED_LOOP_CONCEPTS * rich.SEED_LOOP_ITEMS_PER_CONCEPT
    assert {row["user_id"] for row in local_database.rows["llm_usage"]} == {rich.USER_CAPPED}
    assert any(row["id"] == rich.LOOP_DOC_ID for row in local_database.rows["documents"])


def test_owner_seed_does_not_copy_loop_qa_identity_or_budget(local_database):
    """Automatic owner samples cannot seed unrelated QA learning/billing state."""
    _seed_personal()
    assert not any(row["id"] in rich.LOOP_USERS for row in local_database.rows["users"])
    assert not any(row["user_id"] in rich.LOOP_USERS for row in local_database.rows["graph_nodes"])
    assert local_database.rows["check_items"] == []
    assert local_database.rows["llm_usage"] == []
    assert local_database.rows["feature_flags"] == []


# ── the study dataset: an account's first seed only ─────────────────────────


def _study_rows(db, table_name):
    """The rows the study seed made (it updates a concept the account already
    has under the id it has, so those are not among them)."""
    return [row for row in db.rows[table_name] if str(row.get("id", "")).startswith("study-")]


def test_a_new_owner_gets_the_rich_copy_and_the_study_dataset(database_with_study, capsys):
    db = database_with_study
    before_profile = deepcopy(db.rows["user_profiles"][0])
    created = rich.seed_owner({"id": "user-personal", "onboarding_completed": False}, report=False)

    assert created > 0 and capsys.readouterr().out == ""  # a watcher thread prints nothing
    assert db.rows["users"][0]["onboarding_completed"] is True
    assert db.rows["user_profiles"][0] == before_profile
    # The rich copy is all there, exactly as without the study seed.
    for table_name, rich_rows in {"documents": 3, "assignments": 11, "quiz_attempts": 3,
                                  "flashcards": 6, "study_guides": 1, "sessions": 2}.items():
        made = len(_study_rows(db, table_name))
        assert made > rich_rows, table_name  # the study seed adds far more than the copy has
        assert len(db.rows[table_name]) - made == rich_rows, table_name
    assert len(db.rows["enrollments"]) == 5 and len(db.rows["course_chunks"]) == 3
    # One tree per class: the 13 concepts of the rich copy keep their rows and
    # the study seed's other concepts join them. No name is there twice.
    nodes = db.rows["graph_nodes"]
    assert len(nodes) - len(_study_rows(db, "graph_nodes")) == 13
    assert len({(n["course_id"], n["concept_name"]) for n in nodes}) == len(nodes)
    assert sum(len(c.concepts) for c in local_study_data.CLASSES) == len(nodes)
    # Everything is the account's own, and every class got its outline.
    for table_name in ("graph_nodes", "documents", "quiz_attempts", "flashcards", "study_guides"):
        assert {row["user_id"] for row in db.rows[table_name]} == {"user-personal"}, table_name
    outlines = [row for row in db.rows["topic_checklists"]
                if row["input_hash"] == f"hash-of-{row['enrollment_id']}"]
    assert len(outlines) == len(local_study_data.CLASSES)


def test_a_later_owner_seed_writes_nothing_and_keeps_what_the_developer_changed(database_with_study):
    """The study seed rewrites its rows, so only the first seed may run it."""
    db = database_with_study
    _seed_personal()
    guide = _study_rows(db, "study_guides")[0]
    guide["read_sections"], guide["saved_at"] = ["s1"], "2026-11-12T09:00:00+00:00"
    _study_rows(db, "assignments")[0]["due_date"] = "2027-01-15"
    db.rows["flashcards"].remove(_study_rows(db, "flashcards")[0])
    before = deepcopy(db.rows)
    db.writes.clear()

    _seed_personal()  # the manual command, which reads the account as it now is
    rich.seed_owner(db.rows["users"][0], report=False)  # a watcher pass

    assert db.rows == before
    assert db.writes == []


def test_an_onboarded_account_gets_the_rich_copy_only(local_database, monkeypatch):
    """It may hold the developer's own work, which the study seed would reset;
    `python -m db.seed_local_study` is the explicit way to ask for that."""
    local_database.rows["users"][0]["onboarding_completed"] = True
    monkeypatch.setattr(study, "apply", lambda *_, **__: pytest.fail("the study seed ran"))
    _seed_personal()
    assert len(local_database.rows["documents"]) == 3


def test_a_failing_study_seed_still_completes_the_account_with_one_warning(local_database, monkeypatch, caplog):
    def refused(owner_id, **_):
        raise RuntimeError("Client error '400 Bad Request'\nFor more information check: https://httpstatuses.com/400")

    monkeypatch.setattr(study, "apply", refused)
    with caplog.at_level("WARNING"):
        created = rich.seed_owner({"id": "user-personal", "onboarding_completed": False}, report=False)

    assert created > 0 and len(local_database.rows["documents"]) == 3
    assert local_database.rows["users"][0]["onboarding_completed"] is True
    [warning] = caplog.records
    # One line and no traceback: the E2E logscan oracle reads one as a crash.
    assert warning.levelname == "WARNING" and warning.exc_info is None
    message = warning.getMessage()
    assert "\n" not in message
    assert "user-personal" in message and "RuntimeError: Client error '400 Bad Request'" in message
    assert "python -m db.seed_local_study --owner-user-id user-personal" in message


def test_a_first_seed_that_stopped_before_the_study_dataset_gets_it_on_the_next_run(database_with_study, monkeypatch):
    original_insert = owner_seed.OwnerSeedWriter.insert_if_absent

    def interrupt(writer, name, row_id, row):
        if name == "documents":
            raise RuntimeError("interrupted")
        return original_insert(writer, name, row_id, row)

    with monkeypatch.context() as context:
        context.setattr(owner_seed.OwnerSeedWriter, "insert_if_absent", interrupt)
        with pytest.raises(RuntimeError, match="interrupted"):
            _seed_personal()
    assert database_with_study.rows["study_guides"] == []
    _seed_personal()
    assert database_with_study.rows["users"][0]["onboarding_completed"] is True
    assert _study_rows(database_with_study, "study_guides")


# ── stages and the SeedResult (docs/design/seed-unification.md §2-3) ────────

#: The tables whose every row, on a fresh account, one owner seed made.
_RESULT_TABLES = ("graph_nodes", "graph_edges", "documents", "assignments", "quiz_attempts",
                  "flashcards", "flashcard_sets", "sessions", "messages", "study_guides",
                  "enrollments", "course_chunks")


def test_a_first_seed_reports_every_stage_but_wipe_and_returns_a_seed_result(database_with_study):
    db = database_with_study
    stages = []
    result = rich.run_owner_seed({"id": "user-personal", "onboarding_completed": False},
                                 on_stage=stages.append)

    assert stages == ["prepare", "courses", "coursework", "study", "finish"]
    assert set(result) == {"source", "wiped", "created"}
    assert result["source"] == "local_demo" and result["wiped"] == {}
    # The rich copy's and the study layer's rows, merged per table; a concept
    # the study layer updated in place is not counted twice.
    for name in _RESULT_TABLES:
        assert result["created"][name] == len(db.rows[name]), name
    assert all(count > 0 for count in result["created"].values())
    assert db.rows["users"][0]["onboarding_completed"] is True


def test_the_stage_is_reported_before_its_rows_are_written(database_with_study):
    db = database_with_study
    seen = {}
    rich.run_owner_seed({"id": "user-personal", "onboarding_completed": False},
                        on_stage=lambda key: seen.setdefault(key, {
                            name: len(db.rows[name]) for name in
                            ("enrollments", "graph_nodes", "quiz_attempts", "study_guides")}))
    assert seen["courses"]["enrollments"] == 0
    assert seen["coursework"]["enrollments"] == 5 and seen["coursework"]["graph_nodes"] == 0
    # `study` starts with the study layer's quizzes; its concepts are in by then.
    assert seen["study"]["graph_nodes"] == len(db.rows["graph_nodes"])
    assert seen["study"]["study_guides"] == 1  # the rich copy's one
    assert seen["finish"]["study_guides"] == len(db.rows["study_guides"])


def test_a_later_seed_skips_the_study_stage(local_database):
    local_database.rows["users"][0]["onboarding_completed"] = True
    stages = []
    result = rich.run_owner_seed(local_database.rows["users"][0], on_stage=stages.append)
    assert stages == ["prepare", "courses", "coursework", "finish"]
    assert "flashcard_sets" not in result["created"]


def test_the_study_layer_can_be_asked_for_on_an_onboarded_account(database_with_study):
    """The local reseed wipes, then asks for both layers on an onboarded account."""
    db = database_with_study
    db.rows["users"][0]["onboarding_completed"] = True
    stages = []
    result = rich.run_owner_seed(db.rows["users"][0], on_stage=stages.append, study=True,
                                 wiped={"documents": 4})
    assert "study" in stages and result["wiped"] == {"documents": 4}
    assert result["created"]["study_guides"] == len(db.rows["study_guides"]) > 1


def test_a_failed_study_layer_leaves_its_tables_out_of_the_result(local_database, monkeypatch):
    monkeypatch.setattr(study, "apply", lambda *_a, **_k: (_ for _ in ()).throw(RuntimeError("no")))
    result = rich.run_owner_seed({"id": "user-personal", "onboarding_completed": False})
    assert result["created"]["documents"] == 3 and "flashcard_sets" not in result["created"]


def test_a_reseed_that_asked_for_the_study_layer_fails_when_it_fails(local_database, monkeypatch):
    """The reseed wiped the study rows first: Ready over half a dataset would
    hide the failure, so it reaches the watcher (Failed, Retry)."""
    local_database.rows["users"][0]["onboarding_completed"] = True
    monkeypatch.setattr(study, "apply", lambda *_a, **_k: (_ for _ in ()).throw(RuntimeError("no")))
    with pytest.raises(RuntimeError, match="no"):
        rich.run_owner_seed(local_database.rows["users"][0], study=True)


def test_seed_owner_keeps_its_count_of_rich_rows(local_database):
    """The CLI's return value, unchanged: the rich copy's rows created."""
    created = rich.seed_owner({"id": "user-personal", "onboarding_completed": False}, report=False)
    assert created == sum(1 for write in local_database.writes if write[1] == "insert")


# ── the local demo as a seed source ─────────────────────────────────────────


def test_the_demo_describes_its_classes():
    assert rich.demo_courses() == [
        {"code": "CS101", "name": "Introduction to Computer Science"},
        {"code": "MATH210", "name": "Linear Algebra"},
        {"code": "BIO110", "name": "Cell Biology"},
        {"code": "ENG150", "name": "College Writing"},
    ]
    assert rich.DEMO_BLURB and "\n" not in rich.DEMO_BLURB


def test_the_demo_contents_count_what_a_first_seed_writes(database_with_study):
    """sources.local_demo_source() shows these on the picker card: they must be
    what the seed really writes, not a hand-kept number."""
    from datetime import date

    from services.account_seed.sources import is_upcoming

    db = database_with_study
    contents = rich.demo_contents()
    rich.run_owner_seed({"id": "user-personal", "onboarding_completed": False})
    today = date.today()
    assert contents == {
        "concepts": len(db.rows["graph_nodes"]),
        "documents": len(db.rows["documents"]),
        "assignments": len(db.rows["assignments"]),
        "flashcards": len(db.rows["flashcards"]),
        "flashcard_sets": len(db.rows["flashcard_sets"]),
        "quizzes": len(db.rows["quiz_attempts"]),
        "study_guides": len(db.rows["study_guides"]),
        "tutor_sessions": len(db.rows["sessions"]),
        "upcoming": sum(is_upcoming(date.fromisoformat(a["due_date"][:10]), today)
                        for a in db.rows["assignments"]),
    }
    assert contents["upcoming"] > 0  # the study layer dates an exam into the next two weeks


def test_the_demo_source_reads_no_database(monkeypatch):
    from services.account_seed import sources

    def unexpected(_name):
        pytest.fail("describing the demo must not read the database")

    monkeypatch.setattr(rich, "table", unexpected)
    monkeypatch.setattr(study, "table", unexpected)
    source = sources.local_demo_source()
    assert source["key"] == "local_demo" and source["local_only"] is True
    assert source["courses"] == rich.demo_courses()
    assert source["contents"] == {k: v for k, v in rich.demo_contents().items() if v}


# ── the default dataset: the baseline every other lane asserts on ───────────

#: sha256 of the default dataset, encrypted columns decrypted (see _digest).
#: Includes the learning loop's seed (the loop users, the check-item bank, the
#: capped student's spend and due card), M8's min_mistake_contributors, the
#: active student's finished Tutor plan (seed_plans), the two sessions rows
#: without the dead `name` column (main), and the CS101 syllabus's three
#: concepts (a study guide is written as the outline planned from them), and
#: that syllabus's stored share decision, course_material at 0.9 (Trov #176:
#: the CS101 guide's check questions count only from course material).
BASELINE_DIGEST = "46a6a40e0d6b9649314f50cc0de8156c76618b6d5c8e8de1a0a8f66dba4431bc"

#: Stamped from the clock on every seed, by design (seed_learning_loop: the
#: capped student's spend and due card must be "today" on every run), so the
#: digest reads them as a marker.
_CLOCK_COLUMNS = {("flashcards", "due_at"), ("llm_usage", "created_at")}


_SEALED = {(spec.table, spec.column) for spec in ENCRYPTED_COLUMNS}


def _digest(db) -> str:
    def plain(name, key, value, row):
        if not isinstance(value, str) or (name, key) not in _SEALED:
            return value
        try:
            # A nonce makes two encryptions of one value differ; each opens
            # with its own row's binding.
            return decrypt(value, bind=bind(name, key, row))
        except Exception:
            return value

    def cell(name, key, value, row):
        if (name, key) in _CLOCK_COLUMNS and value is not None:
            return "<now>"
        return plain(name, key, value, row)

    rows = {name: [{key: cell(name, key, value, row) for key, value in row.items()}
                   for row in table_rows]
            for name, table_rows in sorted(db.rows.items())}
    return hashlib.sha256(json.dumps(rows, sort_keys=True).encode()).hexdigest()


def test_the_default_dataset_is_unchanged_and_never_runs_the_study_seed(monkeypatch):
    """The `rich-*` accounts are what the E2E journeys, the oracles and the
    integration suite assert on, row for row. If this fails because the
    dataset was changed on purpose, check those lanes, then update the digest."""
    import config

    db = _database(monkeypatch)
    db.rows["users"], db.rows["user_profiles"] = [], []  # no developer account: the fixtures only
    # The capped student's spend is priced off the daily cap: pin the
    # owner-approved default, which a local .env may raise for dev testing.
    monkeypatch.setattr(config, "STUDENT_DAILY_BUDGET_USD", 0.20)
    monkeypatch.setattr(study, "apply", lambda *_, **__: pytest.fail("the study seed ran"))
    rich.main([])
    assert not any(str(row.get("id", "")).startswith("study-") for rows in db.rows.values() for row in rows)
    assert _digest(db) == BASELINE_DIGEST


class _ConflictRecorder:
    """Writer stand-in that only records what each upsert keys on."""

    def __init__(self):
        self.targets = []

    def upsert(self, table_name, row, on_conflict):
        self.targets.append((table_name, on_conflict))

    def insert_if_absent(self, table_name, row_id, row):
        pass


def test_rooms_upsert_on_the_primary_key_not_the_invite_code():
    """#610. `rooms.id` is the PK; `invite_code` is a UNIQUE column that other
    local tooling (db/seed_showcase.py) rewrites. Keyed on the code, a re-seed
    after that rewrite matched nothing and collided on `rooms_pkey` instead."""
    recorder = _ConflictRecorder()

    rich.seed_rooms(writer=recorder)

    assert ("rooms", "id") in recorder.targets
    assert not any(name == "rooms" and target == "invite_code"
                   for name, target in recorder.targets)


def test_a_rich_reseed_after_the_showcase_overlay_restores_the_rooms(local_database, monkeypatch):
    """The two-seed round trip #610 broke: rich → showcase overlay → rich.

    The overlay renames both rooms and both invite codes for the /gallery
    captures. The second rich seed used to find no row under the old code, fall
    through to an INSERT and die on the primary key — a PostgREST 409 that
    aborted the seed and, with it, `e2e-up`. Now it writes its own name and code
    back over the overlay's, so the round trip settles exactly where it started.
    """
    import db.seed_showcase as showcase

    monkeypatch.setattr(showcase, "table", local_database.table)

    rich.seed_rooms()
    baseline = deepcopy(local_database.rows["rooms"])
    assert {row["invite_code"] for row in baseline} == {"RICH-CS101", "RICH-LOUNGE"}

    showcase.overlay_rooms()
    assert {row["invite_code"] for row in local_database.rows["rooms"]} == {
        "CS101-FALL", "LATE-NIGHT"}

    rich.seed_rooms()

    assert local_database.rows["rooms"] == baseline
    assert len(local_database.rows["rooms"]) == 2

    # And the overlay is still idempotent from there.
    showcase.overlay_rooms()
    showcase.overlay_rooms()
    assert len(local_database.rows["rooms"]) == 2
