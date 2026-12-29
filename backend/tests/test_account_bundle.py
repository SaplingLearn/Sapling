"""services/account_bundle.py — the cross-environment account copy's data half.

Two in-memory "projects" (a source and a target), each with its OWN
ENCRYPTION_KEY and its OWN catalog UUIDs — the two ways staging and prod differ
that make a row-for-row copy wrong. The round trip exports under key A from the
source, imports under key B into the target, and reads the result back under B.
"""
from __future__ import annotations

from db.migration_units import MIGRATION_UNITS
import base64
import json
import os

import pytest
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from services import account_bundle, encryption
from services.account_bundle import AccountNotFound, BundleError
from tests.support.account_bundle import (
    CHECKPOINT,
    DST_ACH_FIRST,
    DST_BIO,
    DST_CS,
    DST_OFF_CS,
    DST_SCHOOL,
    FakeDB,
    KEY_A,
    KEY_B,
    SRC_ACH_FIRST,
    SRC_ACH_GONE,
    SRC_BIO,
    SRC_CS,
    SRC_OFF_BIO,
    SRC_OFF_CS,
    SRC_SCHOOL,
    UID,
    consent_clears as consent_clears,
    enc,
    export_from_source,
    level_for,
    source_db,
    target_db,
    use as use,
    wipes as wipes,
)

KEY_C = AESGCM(bytes.fromhex("33" * 32))  # some third key (a wrong-key row)


def dec(aes: AESGCM, value: str, table: str | None = None, column: str | None = None,
        row: dict | None = None) -> str:
    """Open a v1 value, or a v2 value with the binding of (table, column, row).
    A `column` of the form "loop_state#<path>" names a ciphertext inside
    sessions.loop_state (`encryption.nested_bind`; `row` is the session)."""
    aad = None
    if value.startswith(encryption.V2_PREFIX):
        assert table and column and row is not None, "a v2 value needs its cell"
        if "#" in column:
            col, path = column.split("#", 1)
            aad = encryption.nested_bind(table, col, path, row["id"]).aad()
        else:
            aad = encryption.bind(table, column, row).aad()
        value = value.split(":", 2)[2]
    raw = base64.b64decode(value)
    return aes.decrypt(raw[:12], raw[12:], aad).decode()


# ── Export ───────────────────────────────────────────────────────────────────


def test_export_is_plaintext_with_natural_key_catalog(use):
    bundle = export_from_source(use)

    assert bundle["version"] == account_bundle.BUNDLE_VERSION
    assert bundle["user_id"] == UID and bundle["source_env"] == "staging"
    t = bundle["tables"]
    assert t["documents"][0]["summary"] == "Weekly homework."
    assert t["documents"][0]["concept_notes"] == [{"name": "Recursion", "description": "self-call"}]
    assert t["assignments"][0]["points_earned"] == "88"
    assert t["messages"][1]["content"] == "Hello"
    assert t["quiz_responses"][0]["answer_text"] == {"text": "a base case"}
    assert t["topic_checklists"][0]["content"] == {"topics": [{"name": "Recursion"}]}
    guide = t["study_guides"][0]
    assert guide["content"] == {"exam": "Midterm"}
    assert guide["previous_content"] == {"exam": "Midterm, before the update"}
    assert guide["answers"] == {"s1-i2": {"option_id": "b", "correct": True}}
    assert bundle["profile"]["name"] == "Ada Student"
    assert "avatar_url" not in bundle["profile"]
    assert "equipped_banner_id" not in bundle["settings"]
    assert "featured_achievement_ids" not in bundle["settings"]
    # Only display preferences travel; consent never leaves the source.
    assert bundle["settings"] == {"theme": "dark", "font_size": "large", "accent_color": "#123456"}
    assert bundle["catalog"]["achievements"] == {
        SRC_ACH_FIRST: "first-quiz", SRC_ACH_GONE: "retired-badge",
    }
    assert bundle["user"]["total_xp"] == 420
    assert "email" not in bundle["user"]
    assert "course_chunks" not in t
    # Catalog refs are natural keys; achievements travel by slug.
    assert bundle["catalog"]["courses"][SRC_CS]["course_code"] == "CAS CS 111"
    assert bundle["catalog"]["offerings"][SRC_OFF_BIO]["term_id"] == "spring-2026"
    assert {a["achievement_slug"] for a in t["user_achievements"]} == {"first-quiz", "retired-badge"}


def test_strict_decrypt_refuses_wrong_key_ciphertext(use):
    db = source_db()
    db.data["notes"][0]["body"] = enc(KEY_C, "written under another key")
    use(db, KEY_A, "staging")

    with pytest.raises(BundleError, match=r"notes\.body.*does not decrypt"):
        account_bundle.export_account(UID)


def test_a_wrong_key_value_neither_ships_nor_passes_silently():
    """Why the strict path exists: the app's read helper reads a wrong-key
    value as None (Trov ticket 183; it used to hand it back unchanged, which an export
    would have shipped as 'plaintext'). The export must not drop it quietly
    either, so the strict path refuses."""
    ct = enc(KEY_C, "secret")
    assert encryption.decrypt_if_present(ct) is None
    with pytest.raises(BundleError):
        account_bundle._decrypt_text(ct, "t.c", encryption.bind("notes", "body", "n-1"))


def test_legacy_plaintext_in_an_encrypted_column_travels_as_is(use):
    db = source_db()
    db.data["notes"][0]["title"] = "Week 1 (legacy, never backfilled)"
    use(db, KEY_A, "staging")

    bundle = account_bundle.export_account(UID)
    assert bundle["tables"]["notes"][0]["title"] == "Week 1 (legacy, never backfilled)"


def test_unlisted_encrypted_column_fails_the_export(use):
    db = source_db()
    # A hypothetical future column: every real sessions 🔒 column (close_json
    # and loop_brief included) is in encryption.ENCRYPTED_COLUMNS now.
    db.data["sessions"][0]["future_secret"] = enc(KEY_A, "a new 🔒 column nobody listed")
    use(db, KEY_A, "staging")

    with pytest.raises(BundleError, match=r"sessions\.future_secret.*not in account_bundle\.ENCRYPTED"):
        account_bundle.export_account(UID)


def test_unlisted_ciphertext_inside_a_json_column_fails_the_export(use):
    """The sweep looks inside JSON: loop_state's encrypted fields are listed in
    NESTED_ENCRYPTED, and a new one is refused rather than shipped as is."""
    db = source_db()
    db.data["sessions"][0]["loop_state"]["steps"]["qh-cells"]["draft"] = [
        {"text": enc(KEY_A, "a new encrypted field")},
    ]
    use(db, KEY_A, "staging")

    with pytest.raises(BundleError, match=r"sessions\.loop_state\.steps\.qh-cells\.draft\[0\]\.text"):
        account_bundle.export_account(UID)


def test_closed_learning_loop_session_exports_in_plaintext(use):
    """The reported bug: close_json and loop_brief were unlisted, so any account
    with a closed loop session failed to export."""
    t = export_from_source(use)["tables"]

    (session,) = t["sessions"]
    assert session["close_json"] == {"summary": "Cells divide", "concepts": []}
    assert session["loop_brief"] == "Ada mixes up mitosis and meiosis"
    assert session["loop_state"]["goal"]["text_encrypted"] == "pass the midterm"
    assert json.loads(session["loop_state"]["steps"]["qh-cells"]["grade_checkpoint"]) == CHECKPOINT
    assert session["loop_state"]["revealed"] == source_db().data["sessions"][0]["loop_state"]["revealed"]
    assert t["misconceptions"][0]["evidence_text"] == "it just calls itself"
    assert t["learning_prequestions"][0]["guess_json"] == {"answer": "they split"}
    assert t["learning_self_explanations"][0]["reply_text"] == "because the cell copies its DNA first"


def test_export_carries_every_loop_table_the_student_owns(use):
    bundle = export_from_source(use)
    t = bundle["tables"]

    for name in ("learner_state", "misconceptions", "misconception_attempts",
                 "learning_evidence_voids", "posttest_poses", "posttest_skips",
                 "quiz_evidence_claims", "learning_reveals",
                 "learning_prequestions", "learning_self_explanations"):
        assert len(t[name]) == 1, name
    # Course assets, per-environment bookkeeping and the item reports (kept by
    # the wipe: a report count holds an item's quarantine for the whole class)
    # never leave.
    for name in ("check_items", "ai_tutor_daily_calls", "learning_evidence_operations",
                 "check_item_reports"):
        assert name not in t, name
    # Every course a loop row names is described by the catalog.
    assert set(bundle["catalog"]["courses"]) == {SRC_CS, SRC_BIO}


def test_wrong_key_ciphertext_inside_loop_state_is_refused(use):
    db = source_db()
    db.data["sessions"][0]["loop_state"]["goal"]["text_encrypted"] = enc(KEY_C, "other key")
    use(db, KEY_A, "staging")

    with pytest.raises(BundleError, match=r"sessions\.loop_state…text_encrypted.*does not decrypt"):
        account_bundle.export_account(UID)


def _seal_v2(aes: AESGCM, value: str, table: str, column: str, row) -> str:
    nonce = os.urandom(12)
    aad = encryption.bind(table, column, row).aad()
    body = base64.b64encode(nonce + aes.encrypt(nonce, value.encode(), aad)).decode()
    return f"{encryption.V2_PREFIX}{encryption.ACTIVE_KID}:{body}"


def test_export_opens_a_v2_value_in_its_own_cell(use):
    db = source_db()
    db.data["notes"][0]["body"] = _seal_v2(KEY_A, "bound body", "notes", "body", "note-1")
    use(db, KEY_A, "staging")

    assert account_bundle.export_account(UID)["tables"]["notes"][0]["body"] == "bound body"


def test_a_v2_value_moved_from_another_row_fails_the_export(use):
    """Finding M13: a ciphertext copied into this row from another one."""
    db = source_db()
    db.data["notes"][0]["body"] = _seal_v2(KEY_A, "someone else's", "notes", "body", "note-9")
    use(db, KEY_A, "staging")

    with pytest.raises(BundleError, match=r"notes\.body.*does not decrypt"):
        account_bundle.export_account(UID)


def test_unlisted_v2_column_fails_the_export_without_opening_it(use):
    db = source_db()
    db.data["sessions"][0]["future_secret"] = f"{encryption.V2_PREFIX}0:AAAA"
    use(db, KEY_A, "staging")

    with pytest.raises(BundleError, match=r"sessions\.future_secret.*not in account_bundle\.ENCRYPTED"):
        account_bundle.export_account(UID)


def test_legacy_plaintext_is_refused_once_legacy_reads_are_off(use, monkeypatch):
    db = source_db()
    db.data["notes"][0]["title"] = "injected plaintext"
    use(db, KEY_A, "staging")
    monkeypatch.setenv("ENCRYPTION_STRICT_TABLES", "notes")

    with pytest.raises(BundleError, match=r"notes\.title.*legacy plaintext refused"):
        account_bundle.export_account(UID)


def test_encrypted_map_is_the_registry_for_every_bundled_table():
    """account_bundle.ENCRYPTED is derived from encryption.ENCRYPTED_COLUMNS:
    a bundled table's 🔒 columns are exactly the registry's."""
    bundled = {s.name for s in account_bundle.SPECS} | {"user_profiles"}
    registry_tables = {s.table for s in encryption.ENCRYPTED_COLUMNS}
    assert set(account_bundle.ENCRYPTED) == bundled & registry_tables
    for name, cols in account_bundle.ENCRYPTED.items():
        assert cols == {
            s.column: (account_bundle.JSON if s.kind == encryption.JSON else account_bundle.TEXT)
            for s in encryption.ENCRYPTED_COLUMNS if s.table == name
        }


def test_export_unknown_or_deleted_account(use):
    db = source_db()
    db.data["users"][0]["deleted_at"] = "2026-11-01T00:00:00Z"
    use(db, KEY_A, "staging")
    with pytest.raises(AccountNotFound):
        account_bundle.export_account(UID)
    assert account_bundle.account_exists(UID) is False


# ── Round trip: export under key A, import under key B ──────────────────────


def test_round_trip_reencrypts_under_the_target_key_and_remaps_catalog(use, wipes, consent_clears):
    bundle = export_from_source(use)
    dst = target_db()
    use(dst, KEY_B, "production")

    counts = account_bundle.import_account(UID, bundle)

    assert wipes == [UID]
    d = dst.data
    doc = d["documents"][0]
    # Re-encrypted under B, in the v2 envelope bound to the target cell:
    # readable with B in its own cell, not with A, not in another column.
    assert doc["summary"].startswith(encryption.V2_PREFIX)
    assert dec(KEY_B, doc["summary"], "documents", "summary", doc) == "Weekly homework."
    assert json.loads(dec(KEY_B, doc["concept_notes"], "documents", "concept_notes", doc)
                      )[0]["name"] == "Recursion"
    with pytest.raises(Exception):
        dec(KEY_A, doc["summary"], "documents", "summary", doc)
    with pytest.raises(Exception):
        dec(KEY_B, doc["summary"], "documents", "extracted_text", doc)
    # Documents re-index on the target; shareability travels.
    assert doc["index_status"] == "pending"
    assert doc["index_attempts"] == 0 and doc["index_chunk_count"] is None
    assert doc["shareability"] == "course_material"
    # The original stays in the source's bucket: the copy is not linked to one.
    assert "blob_sha256" not in doc
    assert "course_chunks" not in d
    # Offerings remapped: existing one reused, the missing one created.
    assert doc["offering_id"] == DST_OFF_CS
    enr = {e["id"]: e for e in d["enrollments"]}
    assert enr["enr-1"]["offering_id"] == DST_OFF_CS
    bio_off = enr["enr-2"]["offering_id"]
    assert bio_off not in (SRC_OFF_BIO, DST_OFF_CS)
    created = next(o for o in d["course_offerings"] if o["id"] == bio_off)
    assert created["course_id"] == DST_BIO and created["term_id"] == "spring-2026"
    assert created["section"] == ""
    assert d["sessions"][0]["offering_id"] == bio_off
    assert d["flashcards"][0]["offering_id"] is None
    # Saved sets: the course is remapped by course_code, the labels travel as
    # the plaintext they are, and exam_id still names the (id-preserved) assignment.
    sets = {s["id"]: s for s in d["flashcard_sets"]}
    assert sets["fset-1"] == {
        "id": "fset-1", "user_id": UID, "course_id": DST_CS, "name": "Midterm 1",
        "concepts": ["Recursion", "Base cases"],
        "options": {"only_due": True, "shuffle": False}, "exam_id": "asg-1",
        "created_at": "2026-11-01T00:00:00Z", "updated_at": "2026-11-02T00:00:00Z",
    }
    assert sets["fset-1"]["exam_id"] == d["assignments"][0]["id"]
    assert (sets["fset-2"]["course_id"], sets["fset-2"]["exam_id"]) == (DST_BIO, None)
    assert counts["flashcard_sets"] == 2
    # Graph course ids remapped by course_code; row ids preserved.
    nodes = {n["id"]: n["course_id"] for n in d["graph_nodes"]}
    assert nodes == {"node-1": DST_CS, "node-2": DST_BIO}
    assert d["graph_edges"][0]["source_node_id"] == "node-1"
    # Encrypted values everywhere read back under B.
    a = d["assignments"][0]
    assert dec(KEY_B, a["points_earned"], "assignments", "points_earned", a) == "88"
    assert dec(KEY_B, a["notes"], "assignments", "notes", a) == "remember the base case"
    assert [dec(KEY_B, m["content"], "messages", "content", m)
            for m in d["messages"]] == ["Hi", "Hello"]
    resp = d["quiz_responses"][0]
    assert json.loads(dec(KEY_B, resp["answer_text"], "quiz_responses", "answer_text", resp)
                      ) == {"text": "a base case"}
    guide = d["study_guides"][0]
    assert json.loads(dec(KEY_B, guide["content"], "study_guides", "content", guide)
                      ) == {"exam": "Midterm"}
    assert json.loads(dec(KEY_B, guide["previous_content"], "study_guides", "previous_content",
                          guide)) == {"exam": "Midterm, before the update"}
    assert json.loads(dec(KEY_B, guide["answers"], "study_guides", "answers", guide)) == {
        "s1-i2": {"option_id": "b", "correct": True}}
    # The guide's plaintext state travels; its materials and exam keep their
    # ids (row ids are preserved), and the source's generation claim does not.
    assert guide["material_ids"] == [d["documents"][0]["id"]] == ["doc-1"]
    assert guide["exam_id"] == d["assignments"][0]["id"]
    assert (guide["scope_kind"], guide["status"], guide["format"]) == ("exam", "ready", 1)
    assert (guide["read_sections"], guide["saved_at"]) == (["s1"], "2026-11-04T00:00:00Z")
    assert guide["generating_at"] is None
    assert d["quiz_attempts"][0]["answers_json"] is None
    chk = d["topic_checklists"][0]
    assert json.loads(dec(KEY_B, chk["content"], "topic_checklists", "content", chk)
                      )["topics"][0]["name"] == "Recursion"
    # Achievements by slug; one the target lacks is skipped and counted.
    assert d["user_achievements"] == [{
        "user_id": UID, "achievement_id": DST_ACH_FIRST,
        "earned_at": "2026-10-01T00:00:00Z", "is_featured": True,
    }]
    assert counts["user_achievements"] == 1 and counts["user_achievements_skipped"] == 1
    # Profile: re-encrypted, username kept (someone else holds it here), avatar untouched.
    prof = next(p for p in d["user_profiles"] if p["user_id"] == UID)
    assert dec(KEY_B, prof["name"], "user_profiles", "name", prof) == "Ada Student"
    assert prof["username"] == "ada-target"
    assert prof["avatar_url"] == "https://dst/avatar.png"
    assert prof["majors"] == ["Computer Science"]
    # Settings: display preferences move; consent/privacy/notifications stay the target's.
    [settings] = d["user_settings"]
    assert settings == {
        "user_id": UID, "theme": "dark", "font_size": "large", "accent_color": "#123456",
        "share_class_context": True, "analytics_opt_out": False,
        "profile_visibility": "school", "activity_status_visible": False,
        "notification_email": False, "notification_push": True, "notification_in_app": False,
    }
    assert consent_clears == [UID]
    # Counters: the streak moves; total_xp/level are re-derived from the imported
    # ledger (10 + 50 — the retired badge's 25 XP went with the badge).
    user = d["users"][0]
    assert user["total_xp"] == 60 and user["level"] == level_for(60)
    assert user["streak_count"] == 5 and user["onboarding_completed"]
    assert counts["messages"] == 2 and counts["documents"] == 1 and counts["graph_nodes"] == 2


def test_round_trip_moves_the_learning_loop(use, wipes, consent_clears):
    bundle = export_from_source(use)
    dst = target_db()
    use(dst, KEY_B, "production")

    counts = account_bundle.import_account(UID, bundle)

    d = dst.data
    (session,) = d["sessions"]
    assert json.loads(dec(KEY_B, session["close_json"], "sessions", "close_json", session))[
        "summary"] == "Cells divide"
    assert dec(KEY_B, session["loop_brief"], "sessions", "loop_brief", session) == (
        "Ada mixes up mitosis and meiosis")
    with pytest.raises(Exception):
        dec(KEY_A, session["loop_brief"], "sessions", "loop_brief", session)
    state = session["loop_state"]
    assert dec(KEY_B, state["goal"]["text_encrypted"], "sessions",
               "loop_state#goal.text_encrypted", session) == "pass the midterm"
    assert state["goal"]["target_node_ids"] == ["node-2"] and state["steps"]["qh-cells"]["rung"] == 2
    # The pending grade checkpoint is re-sealed under B and bound to the
    # target's course, as open_checkpoint will expect for this session.
    sealed = dec(KEY_B, state["steps"]["qh-cells"]["grade_checkpoint"], "sessions",
                 "loop_state#grade_checkpoint", session)
    assert sealed == json.dumps({**CHECKPOINT, "course_id": DST_BIO}, sort_keys=True,
                                separators=(",", ":"))
    assert session["loop_state_rev"] == 4

    (mc,) = d["misconceptions"]
    assert dec(KEY_B, mc["evidence_text"], "misconceptions", "evidence_text", mc) == (
        "it just calls itself")
    assert mc["node_id"] == "node-1" and mc["check_item_id"] == "item-1"
    (attempt,) = d["misconception_attempts"]
    assert "id" not in attempt  # GENERATED ALWAYS AS IDENTITY: the target numbers it
    assert attempt["misconception_id"] == "mc-1" and attempt["course_id"] == DST_CS
    assert d["learning_evidence_voids"][0]["course_id"] == DST_CS
    assert d["learning_evidence_voids"][0]["event_id"] == "nme-1"
    assert d["posttest_poses"][0]["course_id"] == DST_CS
    assert d["posttest_skips"][0]["course_id"] == DST_BIO
    (pq,) = d["learning_prequestions"]
    assert pq["course_id"] == DST_BIO
    assert json.loads(dec(KEY_B, pq["guess_json"], "learning_prequestions", "guess_json", pq)) == {
        "answer": "they split"}
    (se,) = d["learning_self_explanations"]
    assert se["course_id"] is None
    assert dec(KEY_B, se["reply_text"], "learning_self_explanations", "reply_text", se) == (
        "because the cell copies its DNA first")
    assert d["learner_state"] == [{"user_id": UID, "node_id": "node-1", "p_known": 0.7, "opps": 3}]
    assert d["quiz_evidence_claims"][0]["attempt_id"] == "qa-1"
    assert d["learning_reveals"][0]["session_id"] == "sess-1"
    for name in ("check_items", "ai_tutor_daily_calls", "learning_evidence_operations",
                 "check_item_reports"):
        assert name not in d, name
    assert counts["misconception_attempts"] == 1 and counts["learning_self_explanations"] == 1
    # Parents before children: the void's journal row and the attempt's
    # misconception are inserted first.
    inserts = [name for op, name in dst.writes if op == "insert"]
    assert inserts.index("node_mastery_events") < inserts.index("learning_evidence_voids")
    assert inserts.index("graph_nodes") < inserts.index("learner_state")
    assert inserts.index("misconceptions") < inserts.index("misconception_attempts")


@pytest.mark.parametrize("child,column", [
    ("learner_state", "node_id"),
    ("misconceptions", "node_id"),
    ("learning_evidence_voids", "event_id"),
])
def test_loop_row_naming_a_parent_outside_the_bundle_refuses_before_the_wipe(
    use, wipes, child, column,
):
    bundle = export_from_source(use)
    bundle["tables"][child][0][column] = "not-in-the-bundle"
    use(target_db(), KEY_B, "production")

    with pytest.raises(BundleError, match=rf"{child}\.{column}"):
        account_bundle.import_account(UID, bundle)
    assert wipes == []


def test_loop_course_missing_from_the_catalog_refuses_before_the_wipe(use, wipes):
    bundle = export_from_source(use)
    bundle["tables"]["posttest_poses"][0]["course_id"] = "src-course-unknown"
    use(target_db(), KEY_B, "production")

    with pytest.raises(BundleError, match="posttest_poses: course src-course-unknown"):
        account_bundle.import_account(UID, bundle)
    assert wipes == []


def test_a_version_one_bundle_without_the_loop_is_refused(use, wipes):
    """A v1 exporter carries no loop tables; importing it would wipe the
    target's loop rows and replace them with nothing."""
    bundle = export_from_source(use)
    bundle["version"] = 1
    use(target_db(), KEY_B, "production")
    with pytest.raises(BundleError, match="version"):
        account_bundle.import_account(UID, bundle)
    assert wipes == []


def _schema_columns(name: str) -> set[str]:
    """Columns of `name` across the migrations: its last CREATE TABLE plus
    every ALTER TABLE … ADD COLUMN."""
    import re

    from tests.test_account_wipe import _create_table_body

    cols = {m.group(1) for m in re.finditer(r"^\s*(\w+)\s+\w", _create_table_body(name), re.M)}
    migrations = MIGRATION_UNITS
    for path in sorted(migrations.glob("*.sql")):
        for stmt in re.findall(rf"ALTER TABLE (?:public\.)?{name}\b([^;]*);", path.read_text(), re.I):
            cols |= set(re.findall(r"ADD COLUMN(?: IF NOT EXISTS)?\s+(\w+)", stmt, re.I))
    return cols


def test_every_encrypted_learning_column_of_a_bundled_table_is_listed():
    """The loop's own list of encrypted columns (tests/test_learning_loop_invariants)
    against the bundle's: a bundled table's encrypted loop column that
    ENCRYPTED does not name would fail every export that has one."""
    from tests.test_account_wipe import _loop_rls_tables
    from tests.support.loop_invariants import ENCRYPTED_LEARNING_COLUMNS

    # The loop's tables, and the existing tables its migrations add columns to.
    loop = set(_loop_rls_tables()) | {"sessions", "node_mastery_events", "flashcards"}
    missing = []
    for spec in account_bundle.SPECS:
        if spec.name not in loop:
            continue
        cols = _schema_columns(spec.name)
        for column in set(ENCRYPTED_LEARNING_COLUMNS) & cols:
            if column not in account_bundle.ENCRYPTED.get(spec.name, {}):
                missing.append(f"{spec.name}.{column}")
    assert not missing
    assert account_bundle.ENCRYPTED["sessions"].keys() >= {"close_json", "loop_brief"}


def test_username_moves_when_free_on_the_target(use, wipes):
    bundle = export_from_source(use)
    dst = target_db()
    dst.data["user_profiles"] = [p for p in dst.data["user_profiles"] if p["user_id"] == UID]
    use(dst, KEY_B, "production")

    account_bundle.import_account(UID, bundle)
    assert dst.data["user_profiles"][0]["username"] == "ada"


def test_soft_deleted_document_imports_skipped_not_pending(use, wipes):
    src = source_db()
    src.data["documents"][0]["deleted_at"] = "2026-10-01T00:00:00Z"
    use(src, KEY_A, "staging")
    bundle = json.loads(json.dumps(account_bundle.export_account(UID)))
    dst = target_db()
    use(dst, KEY_B, "production")

    account_bundle.import_account(UID, bundle)
    assert dst.data["documents"][0]["index_status"] == "skipped"


# ── Import refusals: all BEFORE the wipe ────────────────────────────────────


def test_version_mismatch(use, wipes):
    bundle = export_from_source(use)
    use(target_db(), KEY_B, "production")
    bundle["version"] = 99
    with pytest.raises(BundleError, match="version"):
        account_bundle.import_account(UID, bundle)
    assert wipes == []


def test_user_mismatch(use, wipes):
    bundle = export_from_source(use)
    use(target_db(), KEY_B, "production")
    with pytest.raises(BundleError, match="different account"):
        account_bundle.import_account("user_someone_else", bundle)
    assert wipes == []


def test_target_account_must_exist(use, wipes):
    bundle = export_from_source(use)
    dst = target_db()
    dst.data["users"] = []
    use(dst, KEY_B, "production")
    with pytest.raises(AccountNotFound):
        account_bundle.import_account(UID, bundle)
    assert wipes == []


def test_course_missing_from_target_catalog(use, wipes):
    bundle = export_from_source(use)
    dst = target_db()
    dst.data["courses"] = [c for c in dst.data["courses"] if c["course_code"] != "CAS BI 108"]
    use(dst, KEY_B, "production")
    with pytest.raises(BundleError, match="CAS BI 108"):
        account_bundle.import_account(UID, bundle)
    assert wipes == []


def test_term_missing_from_target(use, wipes):
    bundle = export_from_source(use)
    dst = target_db()
    dst.data["terms"] = [{"id": "fall-2026"}]
    use(dst, KEY_B, "production")
    with pytest.raises(BundleError, match="spring-2026"):
        account_bundle.import_account(UID, bundle)
    assert wipes == []


def test_target_schema_missing_a_column_fails_before_the_wipe(use, wipes):
    bundle = export_from_source(use)
    bundle["tables"]["notes"][0]["brand_new_column"] = 1
    dst = target_db()
    dst.schemas["notes"] = {"id", "user_id", "offering_id", "title", "body", "last_summary",
                            "tags", "deleted_at"}
    use(dst, KEY_B, "production")
    with pytest.raises(BundleError, match="notes table cannot take"):
        account_bundle.import_account(UID, bundle)
    assert wipes == []
    assert not any(op == "insert" and name == "notes" for op, name in dst.writes)


def test_unknown_table_in_bundle_is_refused(use, wipes):
    bundle = export_from_source(use)
    use(target_db(), KEY_B, "production")
    bundle["tables"]["oauth_tokens"] = [{"user_id": UID}]
    with pytest.raises(BundleError, match="oauth_tokens"):
        account_bundle.import_account(UID, bundle)
    assert wipes == []


# ── Consent ─────────────────────────────────────────────────────────────────


def test_consent_in_a_peer_bundle_is_never_written(use, wipes, consent_clears):
    """Even a bundle that carries consent columns (an older/foreign exporter)
    cannot write them: the allowlist is enforced on the target side too."""
    bundle = export_from_source(use)
    bundle["settings"].update(share_class_context=False, analytics_opt_out=True,
                              notification_email=True)
    dst = target_db()
    use(dst, KEY_B, "production")

    account_bundle.import_account(UID, bundle)
    [settings] = dst.data["user_settings"]
    assert settings["share_class_context"] is True
    assert settings["analytics_opt_out"] is False
    assert settings["notification_email"] is False
    assert settings["theme"] == "dark"


def test_target_without_settings_row_gets_only_display_preferences(use, wipes, consent_clears):
    bundle = export_from_source(use)
    dst = target_db()
    dst.data["user_settings"] = []
    use(dst, KEY_B, "production")

    account_bundle.import_account(UID, bundle)
    [settings] = dst.data["user_settings"]
    # Consent columns are absent → the column defaults (opted in to the class
    # pool, not opted out of analytics) apply, as for any fresh account here.
    assert set(settings) == {"user_id", "theme", "font_size", "accent_color"}


# ── XP ledger ───────────────────────────────────────────────────────────────


def test_achievement_xp_is_remapped_to_the_target_achievement(use, wipes, consent_clears):
    from services.xp_service import idempotency_key

    bundle = export_from_source(use)
    dst = target_db()
    use(dst, KEY_B, "production")

    counts = account_bundle.import_account(UID, bundle)
    xp = {r["id"]: r for r in dst.data["xp_events"]}
    # Exactly what award_xp writes for this badge on the target (and what
    # achievement_service._heal_grants looks up by source_id).
    assert xp["xp-2"]["source_id"] == DST_ACH_FIRST
    assert xp["xp-2"]["idempotency_key"] == idempotency_key(
        "achievement_unlocked", "achievement", DST_ACH_FIRST)
    assert xp["xp-2"]["user_id"] == UID and xp["xp-2"]["amount"] == 50
    # The retired badge (unknown here) is dropped with its XP; other rules untouched.
    assert "xp-3" not in xp
    assert xp["xp-1"]["idempotency_key"] == "quiz_completed:quiz:qa-1"
    assert counts["xp_events"] == 2 and counts["xp_events_skipped"] == 1
    assert not any(SRC_ACH_FIRST in str(r) or SRC_ACH_GONE in str(r)
                   for r in dst.data["xp_events"])


def test_achievement_xp_key_held_by_another_account_gets_a_user_suffix(use, wipes, consent_clears):
    """xp_events.idempotency_key is UNIQUE across all users and the canonical
    achievement key has no user in it: re-inserting one another account holds
    would fail after the wipe. Decided before the wipe instead."""
    bundle = export_from_source(use)
    dst = target_db()
    canonical = f"achievement_unlocked:achievement:{DST_ACH_FIRST}"
    dst.data["xp_events"] = [{"id": "other-xp", "user_id": "user_other", "amount": 50,
                              "rule_key": "achievement_unlocked", "source_type": "achievement",
                              "source_id": DST_ACH_FIRST, "idempotency_key": canonical}]
    use(dst, KEY_B, "production")

    account_bundle.import_account(UID, bundle)
    mine = next(r for r in dst.data["xp_events"] if r["id"] == "xp-2")
    assert mine["idempotency_key"] == f"{canonical}:{UID}"
    assert mine["source_id"] == DST_ACH_FIRST  # what _heal_grants reads
    keys = [r["idempotency_key"] for r in dst.data["xp_events"]]
    assert len(keys) == len(set(keys))


def test_bundle_without_achievement_catalog_drops_achievement_xp(use, wipes, consent_clears):
    bundle = export_from_source(use)
    del bundle["catalog"]["achievements"]
    dst = target_db()
    use(dst, KEY_B, "production")

    counts = account_bundle.import_account(UID, bundle)
    assert [r["id"] for r in dst.data["xp_events"]] == ["xp-1"]
    assert counts["xp_events_skipped"] == 2
    assert dst.data["users"][0]["total_xp"] == 10


# ── Offering remap ──────────────────────────────────────────────────────────


def test_sectionless_offering_never_lands_on_another_section(use, wipes, consent_clears):
    """resolve_offering matches (course, term) with ANY section; the import
    must match the exact triple and create the sectionless one."""
    bundle = export_from_source(use)
    dst = target_db()
    dst.data["course_offerings"] = [
        {"id": "dst-off-cs-a1", "course_id": DST_CS, "term_id": "fall-2026", "section": "A1",
         "created_at": "2025-01-01"},
    ]
    use(dst, KEY_B, "production")

    account_bundle.import_account(UID, bundle)
    enr = {e["id"]: e for e in dst.data["enrollments"]}
    cs_off = enr["enr-1"]["offering_id"]
    assert cs_off != "dst-off-cs-a1"
    made = next(o for o in dst.data["course_offerings"] if o["id"] == cs_off)
    assert (made["course_id"], made["term_id"], made["section"]) == (DST_CS, "fall-2026", "")


def test_null_section_resolves_as_the_empty_section(use, wipes, consent_clears):
    bundle = export_from_source(use)
    bundle["catalog"]["offerings"][SRC_OFF_CS]["section"] = None
    dst = target_db()
    use(dst, KEY_B, "production")

    account_bundle.import_account(UID, bundle)
    enr = {e["id"]: e for e in dst.data["enrollments"]}
    assert enr["enr-1"]["offering_id"] == DST_OFF_CS


def test_enrollments_colliding_on_one_target_offering_refuse_before_the_wipe(use, wipes):
    # Two source courses share a course_code (two schools); the target has one.
    src = source_db()
    src.data["schools"].append({"id": "src-school-2", "slug": "met"})
    src.data["courses"].append({"id": "src-course-cs-met", "course_code": "CAS CS 111",
                                "course_name": "Intro CS (MET)", "school_id": "src-school-2"})
    src.data["course_offerings"].append({
        "id": "src-off-cs-met", "course_id": "src-course-cs-met", "term_id": "fall-2026",
        "section": "", "instructor_name": None, "meeting_times": None, "location": None,
    })
    src.data["enrollments"].append({"id": "enr-3", "user_id": UID, "offering_id": "src-off-cs-met",
                                    "color": "#111", "nickname": "CS2", "syllabus_doc_id": None,
                                    "curve_mode": "raw"})
    use(src, KEY_A, "staging")
    bundle = json.loads(json.dumps(account_bundle.export_account(UID)))
    dst = target_db()
    use(dst, KEY_B, "production")

    with pytest.raises(BundleError, match="would map onto one"):
        account_bundle.import_account(UID, bundle)
    assert wipes == []
    assert ("insert", "course_offerings") not in dst.writes


@pytest.mark.parametrize("bad", [["first-quiz"], {SRC_ACH_FIRST: ["first-quiz"]}])
def test_malformed_achievement_catalog_is_refused_before_the_wipe(use, wipes, bad):
    bundle = export_from_source(use)
    bundle["catalog"]["achievements"] = bad
    use(target_db(), KEY_B, "production")
    with pytest.raises(BundleError, match="achievements"):
        account_bundle.import_account(UID, bundle)
    assert wipes == []


# ── Saved flashcard sets: course-keyed, no offering ─────────────────────────


def test_flashcard_set_course_reaches_the_catalog_without_an_offering(use, wipes, consent_clears):
    """A set keys on the abstract course alone, so its course must reach the
    bundle's catalog even when no exported row names an offering of it."""
    src = source_db()
    src.data["courses"].append({"id": "src-course-ma", "course_code": "CAS MA 123",
                                "course_name": "Calculus", "school_id": SRC_SCHOOL})
    src.data["flashcard_sets"].append({
        "id": "fset-3", "user_id": UID, "course_id": "src-course-ma", "name": "Limits",
        "concepts": ["Limits"], "options": {}, "exam_id": None,
    })
    use(src, KEY_A, "staging")
    bundle = json.loads(json.dumps(account_bundle.export_account(UID)))
    assert bundle["catalog"]["courses"]["src-course-ma"]["course_code"] == "CAS MA 123"

    dst = target_db()
    dst.data["courses"].append({"id": "dst-course-ma", "course_code": "CAS MA 123",
                                "school_id": DST_SCHOOL})
    use(dst, KEY_B, "production")
    account_bundle.import_account(UID, bundle)

    moved = {s["id"]: s["course_id"] for s in dst.data["flashcard_sets"]}
    assert moved["fset-3"] == "dst-course-ma"


def test_flashcard_set_course_outside_the_catalog_is_refused_before_the_wipe(use, wipes):
    bundle = export_from_source(use)
    bundle["tables"]["flashcard_sets"][0]["course_id"] = "src-course-unknown"
    use(target_db(), KEY_B, "production")
    with pytest.raises(BundleError, match="flashcard_sets: course src-course-unknown"):
        account_bundle.import_account(UID, bundle)
    assert wipes == []


# ── The Tutor's plans ───────────────────────────────────────────────────────


def _source_with_a_plan() -> FakeDB:
    src = source_db()
    src.data["plans"] = [{
        "id": "plan-1", "user_id": UID, "course_id": SRC_BIO, "target_kind": "exam",
        "target_ref": "asg-1", "target_title": "Midterm 1", "target_date": "2026-12-12",
        "status": "active", "concept_ids": ["node-2"], "prerequisite_ids": [],
        "note": enc(KEY_A, "go slow on cells"), "session_minutes": 30, "check_in": True,
        "practice_exam": True, "readiness_start": {"node-2": 0.1}, "readiness_end": None,
        "created_at": "2026-12-01T00:00:00Z", "ended_at": None,
    }]
    src.data["plan_sessions"] = [
        {"plan_id": "plan-1", "idx": 1, "kind": "learn", "planned_date": "2026-12-02",
         "concept_ids": ["node-2"], "check_in": True, "session_id": "sess-1",
         "finished_at": "2026-12-02T10:00:00Z"},
        {"plan_id": "plan-1", "idx": 2, "kind": "practice_exam", "planned_date": None,
         "concept_ids": ["node-2"], "check_in": False, "session_id": None, "finished_at": None},
    ]
    src.data["sessions"][0]["plan_id"] = "plan-1"
    return src


def test_round_trip_moves_plans_with_their_sessions(use, wipes, consent_clears):
    use(_source_with_a_plan(), KEY_A, "staging")
    bundle = json.loads(json.dumps(account_bundle.export_account(UID)))
    assert bundle["tables"]["plans"][0]["note"] == "go slow on cells"  # plaintext in transit
    dst = target_db()
    use(dst, KEY_B, "production")

    counts = account_bundle.import_account(UID, bundle)

    (plan,) = dst.data["plans"]
    assert plan["course_id"] == DST_BIO and plan["user_id"] == UID
    assert dec(KEY_B, plan["note"], "plans", "note", plan) == "go slow on cells"
    assert plan["concept_ids"] == ["node-2"] and plan["readiness_start"] == {"node-2": 0.1}
    assert [(s["idx"], s["session_id"]) for s in dst.data["plan_sessions"]] == [
        (1, "sess-1"), (2, None)]
    assert dst.data["sessions"][0]["plan_id"] == "plan-1"
    assert counts["plans"] == 1 and counts["plan_sessions"] == 2
    # FK order: the plan before the session naming it, the session before
    # the plan session naming it.
    inserts = [name for op, name in dst.writes if op == "insert"]
    assert inserts.index("plans") < inserts.index("sessions") < inserts.index("plan_sessions")


@pytest.mark.parametrize("child,column", [("sessions", "plan_id"), ("plan_sessions", "session_id")])
def test_a_plan_link_outside_the_bundle_refuses_before_the_wipe(use, wipes, child, column):
    use(_source_with_a_plan(), KEY_A, "staging")
    bundle = json.loads(json.dumps(account_bundle.export_account(UID)))
    bundle["tables"][child][0][column] = "not-in-the-bundle"
    use(target_db(), KEY_B, "production")

    with pytest.raises(BundleError, match=rf"{child}\.{column}"):
        account_bundle.import_account(UID, bundle)
    assert wipes == []
