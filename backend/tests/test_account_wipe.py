"""Admin account tools: `services/account_wipe.py::wipe_account_data`.

Driven against an in-memory PostgREST that honours the filters the module
sends and models the FK cascades the wipe relies on. The REAL
`chunk_visibility.withdraw_document_chunks` runs against the same fake, so the
chunk rules are exercised end to end rather than mocked away (one test swaps
it for a recorder to pin call order, one for a failure).
"""
from db.migration_units import MIGRATION_UNITS
import re
from pathlib import Path

import pytest

from services import account_wipe as aw
from services import check_item_service as cis
from services import chunk_visibility as cv

U, OTHER = "user_wipe", "user_keep"

WIPED = (
    "enrollments", "documents", "document_folders", "notes", "flashcards", "flashcard_sets",
    "course_concept_exclusions", "tutor_artifacts", "plans", "sessions", "study_guides", "quiz_attempts", "quiz_context", "graph_nodes", "xp_events",
    # quiz v2 (docs/design/quiz-v2.md §3)
    "quiz_v2_sessions", "quiz_v2_source_sets",
    "user_achievements", "document_uploads", "tutor_pending_sessions",
    # the learning loop (owner decision: erase)
    "learner_state", "misconceptions", "posttest_poses", "posttest_skips",
    "quiz_evidence_claims", "learning_reveals", "learning_evidence_operations",
    "learning_self_explanations", "learning_prequestions", "learning_evidence_voids",
    # owner decision (#879): erased too, not kept
    "check_item_reports", "ai_tutor_daily_calls",
)
KEPT = (
    "users", "user_profiles", "user_settings", "user_roles", "oauth_tokens",
    "legal_acceptances",
    "gradescope_credentials", "user_cosmetics", "friendships", "rooms",
    "room_members", "feedback", "issue_reports", "events", "llm_usage",
    "admin_audit_log", "offering_concept_stats",
    "checklist_budget_accounts", "checklist_budget_reservations",
)

#: The `learning_account_erase` RPC (20261111030019): the tables it deletes from.
ERASE_RPC_TABLES = ("learning_self_explanations", "learning_prequestions")

#: child table -> (child column, parent table, parent column): ON DELETE CASCADE.
CASCADES = {
    "gradebook_categories": ("enrollment_id", "enrollments", "id"),
    "assignments": ("enrollment_id", "enrollments", "id"),
    "gradescope_course_links": ("enrollment_id", "enrollments", "id"),
    "gradescope_syncs": ("enrollment_id", "enrollments", "id"),
    "topic_checklists": ("enrollment_id", "enrollments", "id"),
    "messages": ("session_id", "sessions", "id"),
    "plan_sessions": ("plan_id", "plans", "id"),
    "quiz_responses": ("attempt_id", "quiz_attempts", "id"),
    # quiz v2: everything below a session or a source set.
    "quiz_v2_items": ("session_id", "quiz_v2_sessions", "id"),
    "quiz_v2_item_responses": ("item_id", "quiz_v2_items", "id"),
    "quiz_v2_item_events": ("session_id", "quiz_v2_sessions", "id"),
    "quiz_v2_blueprints": ("set_id", "quiz_v2_source_sets", "id"),
    "graph_edges": ("source_node_id", "graph_nodes", "id"),
    "node_mastery_events": ("node_id", "graph_nodes", "id"),
    "learner_state": ("node_id", "graph_nodes", "id"),
    "misconceptions": ("node_id", "graph_nodes", "id"),
    "misconception_attempts": ("misconception_id", "misconceptions", "id"),
    "learning_evidence_voids": ("event_id", "node_mastery_events", "id"),
    "course_chunk_sources": ("chunk_id", "course_chunks", "id"),
    "course_chunk_contributors": ("chunk_id", "course_chunks", "id"),
}


def _unquote(v):
    return v[1:-1] if len(v) >= 2 and v[0] == v[-1] == '"' else v


def _match(row, col, cond):
    op, _, val = cond.partition(".")
    cur = row.get(col)
    if op == "eq":
        return cur is not None and str(cur) == val
    if op == "neq":
        return cur is not None and str(cur) != val
    if op == "is":
        return cur is None if val == "null" else str(cur).lower() == val
    if op == "in":
        return str(cur) in {_unquote(v) for v in val.strip("()").split(",")}
    if op == "ov":  # array overlap (check_items.source_document_ids)
        wanted = {_unquote(v) for v in val.strip("{}").split(",")}
        return bool(set(cur or []) & wanted)
    raise AssertionError(f"filter op {op!r} not modelled")


class FakeDB:
    def __init__(self):
        self.rows: dict[str, list[dict]] = {}
        self.log: list[tuple[str, str, dict]] = []  # (op, table, filters/data)

    def add(self, name, **row):
        self.rows.setdefault(name, []).append(row)

    def of(self, name, **match):
        return [r for r in self.rows.get(name, [])
                if all(r.get(k) == v for k, v in match.items())]

    def ops(self, op):
        return [t for o, t, _ in self.log if o == op]

    def _cascade(self, name, gone):
        for child, (col, parent, pcol) in CASCADES.items():
            if parent != name:
                continue
            keys = {r[pcol] for r in gone}
            dead = [r for r in self.rows.get(child, []) if r.get(col) in keys]
            if dead:
                self.rows[child] = [r for r in self.rows[child] if r not in dead]
                self._cascade(child, dead)

    def table(self, name):
        db = self

        def hits(filters):
            # `select` is PostgREST's projection, not a column filter
            return [r for r in db.rows.get(name, [])
                    if all(_match(r, k, v) for k, v in (filters or {}).items() if k != "select")]

        class _T:
            def select(self, columns="*", filters=None, limit=None, **_):
                db.log.append(("select", name, dict(filters or {})))
                rows = [dict(r) for r in hits(filters)]
                return rows[:limit] if limit else rows

            def select_with_count(self, columns="*", filters=None, order=None,
                                  limit=None, offset=0, **_):
                db.log.append(("select", name, dict(filters or {})))
                rows = [dict(r) for r in hits(filters)]
                if order:
                    key = order.split(",")[0].split(".")[0]
                    rows.sort(key=lambda r: str(r.get(key)))
                return rows[offset or 0:(offset or 0) + limit], len(rows)

            def update(self, data, filters, *, prefer_return_minimal=False):
                db.log.append(("update", name, dict(data)))
                for r in hits(filters):
                    r.update(data)
                return []

            def delete(self, filters):
                db.log.append(("delete", name, dict(filters)))
                gone = hits(filters)
                db.rows[name] = [r for r in db.rows.get(name, []) if r not in gone]
                db._cascade(name, gone)
                # PostgREST's Prefer: return=representation (db/connection.py).
                return [dict(r) for r in gone]

        return _T()

    def rpc(self, name, params):
        """`learning_account_erase` as the migration defines it."""
        assert name == "learning_account_erase", name
        self.log.append(("rpc", name, dict(params)))
        uid = params["p_user_id"]
        out = {}
        for t in ERASE_RPC_TABLES:
            mine = [r for r in self.rows.get(t, []) if r.get("user_id") == uid]
            self.rows[t] = [r for r in self.rows.get(t, []) if r not in mine]
            out[t] = len(mine)
        return out


@pytest.fixture
def db(monkeypatch):
    fake = FakeDB()
    monkeypatch.setattr(aw, "table", fake.table)
    monkeypatch.setattr(aw, "rpc", fake.rpc)
    monkeypatch.setattr(cv, "table", fake.table)
    monkeypatch.setattr(cis, "table", fake.table)  # the A23 item retirement
    return fake


def _seed_user(db, uid, *, n=1):
    """One of everything in and out of the wipe scope, ids prefixed by uid."""
    p = uid
    db.add("users", id=uid, total_xp=420, level=7, streak_count=5, longest_streak=9,
           last_active_date="2026-11-08", daily_goal_xp=50)
    db.add("user_settings", user_id=uid, featured_achievement_ids=[f"{p}-ach0"])
    for kept in KEPT:
        if kept not in ("users", "user_settings"):
            db.add(kept, id=f"{p}-{kept}", user_id=uid)
    for i in range(n):
        db.add("enrollments", id=f"{p}-enr{i}", user_id=uid, syllabus_doc_id=f"{p}-doc{i}")
        db.add("gradebook_categories", id=f"{p}-cat{i}", enrollment_id=f"{p}-enr{i}")
        db.add("assignments", id=f"{p}-asg{i}", enrollment_id=f"{p}-enr{i}")
        db.add("topic_checklists", enrollment_id=f"{p}-enr{i}")
        db.add("gradescope_course_links", id=f"{p}-gsl{i}", enrollment_id=f"{p}-enr{i}")
        db.add("gradescope_syncs", id=f"{p}-gss{i}", enrollment_id=f"{p}-enr{i}")
        db.add("document_folders", id=f"{p}-fold{i}", user_id=uid)
        db.add("documents", id=f"{p}-doc{i}", user_id=uid, deleted_at=None,
               folder_id=f"{p}-fold{i}")
        db.add("notes", id=f"{p}-note{i}", user_id=uid)
        db.add("flashcards", id=f"{p}-fc{i}", user_id=uid)
        db.add("flashcard_sets", id=f"{p}-fs{i}", user_id=uid, exam_id=f"{p}-asg{i}")
        db.add("course_concept_exclusions", id=f"{p}-cx{i}", user_id=uid)
        db.add("sessions", id=f"{p}-ses{i}", user_id=uid)
        db.add("messages", id=f"{p}-msg{i}", session_id=f"{p}-ses{i}")
        db.add("tutor_artifacts", id=f"{p}-art{i}", user_id=uid, session_id=f"{p}-ses{i}")
        db.add("plans", id=f"{p}-plan{i}", user_id=uid)
        db.add("plan_sessions", plan_id=f"{p}-plan{i}", idx=1, session_id=f"{p}-ses{i}")
        db.add("study_guides", id=f"{p}-sg{i}", user_id=uid)
        db.add("quiz_attempts", id=f"{p}-qa{i}", user_id=uid)
        db.add("quiz_responses", id=f"{p}-qr{i}", attempt_id=f"{p}-qa{i}")
        db.add("quiz_context", id=f"{p}-qc{i}", user_id=uid)
        # quiz v2: a session with an item, its response and an event, plus a
        # source set with a blueprint.
        db.add("quiz_v2_sessions", id=f"{p}-qs{i}", user_id=uid)
        db.add("quiz_v2_items", id=f"{p}-qi{i}", session_id=f"{p}-qs{i}")
        db.add("quiz_v2_item_responses", id=f"{p}-qir{i}", item_id=f"{p}-qi{i}")
        db.add("quiz_v2_item_events", id=i, session_id=f"{p}-qs{i}")
        db.add("quiz_v2_source_sets", id=f"{p}-qss{i}", user_id=uid)
        db.add("quiz_v2_blueprints", id=f"{p}-qbp{i}", set_id=f"{p}-qss{i}")
        db.add("graph_nodes", id=f"{p}-gn{i}", user_id=uid)
        db.add("graph_edges", id=f"{p}-ge{i}", source_node_id=f"{p}-gn{i}", user_id=uid)
        db.add("node_mastery_events", id=f"{p}-me{i}", node_id=f"{p}-gn{i}")
        db.add("xp_events", id=f"{p}-xp{i}", user_id=uid)
        db.add("user_achievements", achievement_id=f"{p}-ach{i}", user_id=uid)
        db.add("document_uploads", id=f"{p}-up{i}", user_id=uid)
        db.add("tutor_pending_sessions", session_id=f"{p}-tps{i}", user_id=uid)
        # The learning loop's per-student rows.
        db.add("learner_state", user_id=uid, node_id=f"{p}-gn{i}")
        db.add("misconceptions", id=f"{p}-mc{i}", user_id=uid, node_id=f"{p}-gn{i}")
        db.add("misconception_attempts", id=i, misconception_id=f"{p}-mc{i}")
        db.add("learning_evidence_voids", event_id=f"{p}-me{i}", user_id=uid)
        # Two windows on one node: a composite key the wipe deletes by node_id.
        db.add("posttest_poses", user_id=uid, node_id=f"{p}-gn{i}", window_days=7)
        db.add("posttest_skips", user_id=uid, node_id=f"{p}-gn{i}", window_days=30)
        db.add("quiz_evidence_claims", user_id=uid, question_hash=f"qh{i}")  # shared hash
        db.add("learning_reveals", id=f"{p}-rv{i}", user_id=uid)
        db.add("check_item_reports", user_id=uid, course_id="c1", question_hash=f"qh{i}")
        db.add("learning_evidence_operations", operation_id=f"{p}-op{i}", user_id=uid)
        db.add("ai_tutor_daily_calls", user_id=uid, day=f"2026-11-0{i + 1}")
        db.add("learning_prequestions", id=f"{p}-pq{i}", user_id=uid)
        db.add("learning_self_explanations", id=f"{p}-se{i}", user_id=uid)
        # A private chunk of this document, ledgered as its source.
        db.add("course_chunks", id=f"{p}-ck{i}", doc_id=f"{p}-doc{i}", uploader_id=uid,
               visibility="private", category="lecture_notes")
        db.add("course_chunk_sources", chunk_id=f"{p}-ck{i}", doc_id=f"{p}-doc{i}")
        # A course check item drafted from this upload (A23), served to classmates.
        db.add("check_items", id=f"{p}-ci{i}", course_id="c1",
               source_document_ids=[f"{p}-doc{i}"])


# ── guard ───────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("bad", ["", "   ", None])
def test_blank_user_id_is_refused_before_any_db_call(db, bad):
    with pytest.raises(ValueError):
        aw.wipe_account_data(bad)
    assert db.log == []


# ── scope ───────────────────────────────────────────────────────────────────


def test_wipes_the_scope_and_keeps_everything_else(db):
    _seed_user(db, U, n=2)
    _seed_user(db, OTHER, n=2)

    counts = aw.wipe_account_data(U)

    for name in WIPED:
        assert db.of(name, user_id=U) == [], name
        assert len(db.of(name, user_id=OTHER)) == 2, name  # untouched neighbour
    # The cascades the module relies on actually emptied the children.
    for child, (col, _parent, _pc) in CASCADES.items():
        if child.startswith("course_chunk"):
            continue
        assert not any(str(r.get(col, "")).startswith(U) for r in db.rows.get(child, [])), child
        assert any(str(r.get(col, "")).startswith(OTHER) for r in db.rows.get(child, [])), child
    # Kept tables were never the target of a delete, and still hold the row.
    assert not set(db.ops("delete")) & set(KEPT)
    for name in KEPT:
        assert db.of(name, user_id=U) or db.of(name, id=U), name

    assert counts == {
        "assignments": 2, "enrollments": 2, "documents": 2, "document_folders": 2, "course_chunks": 2,
        "course_chunk_contributors": 0, "notes": 2, "flashcards": 2, "flashcard_sets": 2,
        "course_concept_exclusions": 2, "tutor_artifacts": 2, "plans": 2,
        "sessions": 2,
        "study_guides": 2, "quiz_attempts": 2, "quiz_context": 2,
        "quiz_v2_sessions": 2, "quiz_v2_source_sets": 2,
        "graph_nodes": 2,
        "xp_events": 2, "user_achievements": 2, "document_uploads": 2,
        "tutor_pending_sessions": 2,
        "learning_self_explanations": 2, "learning_prequestions": 2,
        "learner_state": 2, "misconceptions": 2, "posttest_poses": 2, "posttest_skips": 2,
        "quiz_evidence_claims": 2, "learning_reveals": 2,
        "learning_evidence_operations": 2,
        "check_item_reports": 2, "ai_tutor_daily_calls": 2, "check_items": 2,
        "courses": 0,
    }
    assert [r["id"] for r in db.rows["course_chunks"]] == [f"{OTHER}-ck0", f"{OTHER}-ck1"]
    # A23: the items drafted from the wiped uploads left the class pool; a
    # classmate's stay.
    assert [r["id"] for r in db.rows["check_items"]] == [f"{OTHER}-ci0", f"{OTHER}-ci1"]


def test_counters_reset_and_featured_achievements_cleared(db):
    _seed_user(db, U)
    _seed_user(db, OTHER)

    aw.wipe_account_data(U)

    (me,) = db.of("users", id=U)
    assert (me["total_xp"], me["level"], me["streak_count"], me["longest_streak"]) == (0, 1, 0, 0)
    assert me["last_active_date"] is None
    assert me["daily_goal_xp"] == 50  # a preference, not a counter
    assert db.of("user_settings", user_id=U)[0]["featured_achievement_ids"] == []
    (them,) = db.of("users", id=OTHER)
    assert them["total_xp"] == 420
    assert db.of("user_settings", user_id=OTHER)[0]["featured_achievement_ids"] == [f"{OTHER}-ach0"]


def test_second_wipe_is_all_zeros(db):
    _seed_user(db, U, n=3)
    aw.wipe_account_data(U)

    again = aw.wipe_account_data(U)

    assert again and set(again.values()) == {0}


def test_deletes_are_batched_and_counts_exact(db):
    db.add("users", id=U)
    for i in range(250):
        db.add("notes", id=f"n{i:03}", user_id=U)

    counts = aw.wipe_account_data(U)

    assert counts["notes"] == 250
    note_deletes = [f for op, t, f in db.log if op == "delete" and t == "notes"]
    assert len(note_deletes) == 3
    assert all(f["user_id"] == f"eq.{U}" for f in note_deletes)  # owner-scoped
    assert db.rows["notes"] == []


# ── order ───────────────────────────────────────────────────────────────────


def test_order_enrollments_then_soft_delete_withdraw_per_doc_then_documents(db, monkeypatch):
    _seed_user(db, U, n=2)
    calls = []

    def record(doc_id, user_id):
        (doc,) = db.of("documents", id=doc_id)
        calls.append((doc_id, user_id, doc["deleted_at"] is not None, len(db.log)))
        return {"chunks_deleted": 1, "contributors_removed": 1}

    monkeypatch.setattr(cv, "withdraw_document_chunks", record)

    counts = aw.wipe_account_data(U)

    assert sorted(c[:2] for c in calls) == [(f"{U}-doc0", U), (f"{U}-doc1", U)]
    # Every document was already soft-deleted when its withdrawal ran.
    assert all(c[2] for c in calls)
    deletes = db.ops("delete")
    first = {t: deletes.index(t) for t in dict.fromkeys(deletes)}
    assert first["enrollments"] < first["documents"]
    # Documents are hard-deleted only after the last withdrawal.
    doc_delete_at = next(i for i, (op, t, _) in enumerate(db.log)
                         if op == "delete" and t == "documents")
    assert max(c[3] for c in calls) <= doc_delete_at
    # Quiz rows go before the graph nodes they reference.
    assert first["quiz_attempts"] < first["graph_nodes"]
    assert first["quiz_context"] < first["graph_nodes"]
    # So do the learning loop's rows that hang off a node.
    assert first["learner_state"] < first["graph_nodes"]
    assert first["misconceptions"] < first["graph_nodes"]
    assert [p for op, t, p in db.log if op == "rpc"] == [{"p_user_id": U}]
    assert counts["course_chunk_contributors"] == 2


def test_failed_withdrawal_stops_before_hard_deleting_documents(db, monkeypatch):
    _seed_user(db, U)
    monkeypatch.setattr(cv, "withdraw_document_chunks",
                        lambda doc_id, user_id: {"failed": True})

    with pytest.raises(aw.AccountWipeIncomplete):
        aw.wipe_account_data(U)

    (doc,) = db.of("documents", user_id=U)
    assert doc["deleted_at"] is not None  # soft-deleted, kept for the re-run
    assert "documents" not in db.ops("delete")


def test_items_are_retired_after_the_withdrawals_and_before_the_hard_delete(db, monkeypatch):
    """A23: the wipe retires every check item drafted from the account's
    uploads, once every chunk is withdrawn and while the documents are still
    soft-deleted rows (their ids are what a re-run retires by)."""
    _seed_user(db, U, n=2)
    order = []
    real_withdraw = cv.withdraw_document_chunks
    real_retire = cis.retire_items_for_documents

    def withdraw(doc_id, user_id):
        order.append(("withdraw", doc_id))
        return real_withdraw(doc_id, user_id)

    def retire(doc_ids):
        order.append(("retire", sorted(doc_ids)))
        assert all(db.of("documents", id=d) for d in doc_ids)  # not yet hard-deleted
        return real_retire(doc_ids)

    monkeypatch.setattr(cv, "withdraw_document_chunks", withdraw)
    monkeypatch.setattr(cis, "retire_items_for_documents", retire)

    counts = aw.wipe_account_data(U)

    assert order[-1] == ("retire", [f"{U}-doc0", f"{U}-doc1"])
    assert [o for o, _ in order[:-1]] == ["withdraw", "withdraw"]
    assert counts["check_items"] == 2 and counts["documents"] == 2


def test_a_failed_item_retirement_stops_before_hard_deleting_documents(db, monkeypatch):
    _seed_user(db, U)

    def down(_doc_ids):
        raise RuntimeError("PostgREST down")

    monkeypatch.setattr(cis, "retire_items_for_documents", down)

    with pytest.raises(aw.AccountWipeIncomplete):
        aw.wipe_account_data(U)

    (doc,) = db.of("documents", user_id=U)
    assert doc["deleted_at"] is not None  # soft-deleted, kept for the re-run
    assert "documents" not in db.ops("delete")
    assert db.of("check_items", id=f"{U}-ci0")  # still there: the re-run retires it

    monkeypatch.undo()  # the store is back: a re-run finishes the job
    monkeypatch.setattr(aw, "table", db.table)
    monkeypatch.setattr(aw, "rpc", db.rpc)
    monkeypatch.setattr(cv, "table", db.table)
    monkeypatch.setattr(cis, "table", db.table)
    counts = aw.wipe_account_data(U)
    assert counts["check_items"] == 1 and counts["documents"] == 1
    assert db.rows["check_items"] == [] and db.of("documents", user_id=U) == []


# ── chunks ──────────────────────────────────────────────────────────────────


def test_shared_chunk_from_two_of_the_users_own_docs_is_withdrawn(db):
    """Withdrawing doc A while doc B (same text) is still live would keep the
    chunk — the reason every document is soft-deleted before any withdrawal."""
    db.add("users", id=U)
    db.add("user_settings", user_id=U, share_class_context=True)
    for d in ("dA", "dB"):
        db.add("documents", id=d, user_id=U, deleted_at=None)
        db.add("course_chunk_sources", chunk_id="shared1", doc_id=d)
    db.add("course_chunks", id="shared1", doc_id="dB", uploader_id=U,
           visibility="shared", category="lecture_notes")
    db.add("course_chunk_contributors", chunk_id="shared1", user_id=U)

    counts = aw.wipe_account_data(U)

    assert db.rows["course_chunks"] == []
    assert db.rows.get("course_chunk_contributors") == []
    assert counts["course_chunks"] == 1


def test_classmates_shared_chunk_survives_and_orphan_private_rows_go(db):
    db.add("users", id=U)
    db.add("user_settings", user_id=U, share_class_context=True)
    db.add("user_settings", user_id=OTHER, share_class_context=True)
    db.add("documents", id="mine", user_id=U, deleted_at=None)
    db.add("documents", id="theirs", user_id=OTHER, deleted_at=None)
    # Same text uploaded by both: jointly owned, last writer was U.
    db.add("course_chunks", id="joint", doc_id="mine", uploader_id=U,
           visibility="shared", category="lecture_notes")
    for d in ("mine", "theirs"):
        db.add("course_chunk_sources", chunk_id="joint", doc_id=d)
    for u in (U, OTHER):
        db.add("course_chunk_contributors", chunk_id="joint", user_id=u)
    # Private rows naming U that no ledger or doc_id ties to a document.
    db.add("course_chunks", id="orphan1", doc_id="gone", uploader_id=U,
           visibility="private", category="lecture_notes")
    db.add("course_chunks", id="orphan2", doc_id=None, uploader_id=U,
           visibility="private", category=None)
    # Never a student's: the catalog partition.
    db.add("course_chunks", id="cat1", doc_id=None, uploader_id=U,
           visibility="private", category="catalog")

    counts = aw.wipe_account_data(U)

    assert sorted(r["id"] for r in db.rows["course_chunks"]) == ["cat1", "joint"]
    assert db.rows["course_chunk_contributors"] == [{"chunk_id": "joint", "user_id": OTHER}]
    assert counts["course_chunks"] == 2
    assert counts["course_chunk_contributors"] == 1


# ── The three per-user table sets agree (bundle / wipe / seeder) ────────────

_MIGRATIONS = MIGRATION_UNITS

#: Seeder writes that are not per-user account data (catalog rows it may
#: create on a bare stack, and the account rows it only UPDATEs).
_SEEDER_NOT_ACCOUNT_DATA = {"courses", "course_offerings", "schools", "users", "user_profiles"}


def _create_table_body(name: str) -> str:
    """The column list of the LAST `CREATE TABLE <name>` across the migrations
    (a later rebuild supersedes an earlier definition)."""
    pattern = re.compile(
        rf"CREATE TABLE(?: IF NOT EXISTS)?\s+(?:public\.)?{name}\s*\((.*?)\n\);",
        re.S | re.I,
    )
    bodies = [m.group(1) for f in sorted(_MIGRATIONS.glob("*.sql"))
              for m in pattern.finditer(f.read_text(encoding="utf-8"))]
    assert bodies, f"no CREATE TABLE {name} in the migrations"
    return bodies[-1]


def test_every_bundle_table_is_wiped():
    """Copy = wipe + import: a table the bundle imports but the wipe misses
    would collide with (or stack onto) the target's old rows."""
    from services.account_bundle import SPECS

    wiped = aw.wiped_tables()
    for spec in SPECS:
        assert spec.name in wiped, f"{spec.name} is copied but never wiped"
        if spec.parent is None:
            # Top-level user_id tables: deleted directly, or through a documented
            # cascade parent that is itself deleted directly.
            parent = aw.WIPED_BY_CASCADE.get(spec.name)
            assert spec.name in aw.WIPED_DIRECTLY or parent in aw.WIPED_DIRECTLY, spec.name


#: Wiped but never bundled, each for a stated reason. CLAUDE.md (the admin
#: account tools entry) names the in-flight staging tables; a new per-user
#: table that is wiped but not copied must be added here, with its reason.
WIPED_NOT_BUNDLED = {
    "document_uploads": "in-flight upload staging (#116)",
    "gradescope_syncs": "in-flight Gradescope sync staging (#116)",
    "tutor_pending_sessions": "a tutor session not yet chatted in, or its tombstone (#117)",
    "gradescope_course_links": "Gradescope credentials do not move, so neither do their links",
    # The learning loop's per-environment bookkeeping (account_bundle docstring).
    "learning_evidence_operations": (
        "idempotency receipts of evidence commits, fingerprinted with the source's "
        "course id; the evidence itself is in node_mastery_events and learner_state"
    ),
    # Owner decision (#879): erased by the wipe, never copied.
    "check_item_reports": (
        "reports on THIS environment's course items (items never move); a "
        "quarantine they reached is held on the item, not in the report"
    ),
    "ai_tutor_daily_calls": "per-day tutor-call counts this environment's daily cap reads",
}


def test_wiped_but_not_bundled_tables_are_exactly_the_named_exceptions():
    from services.account_bundle import SPECS

    assert set(aw.wiped_tables()) - {s.name for s in SPECS} == set(WIPED_NOT_BUNDLED)
    claude_md = (Path(__file__).resolve().parents[2] / "CLAUDE.md").read_text(encoding="utf-8")
    exception = claude_md[claude_md.index("Exception: in-flight staging tables"):]
    exception = exception[:exception.index("\n")]
    for name in (
        "document_uploads", "gradescope_syncs", "tutor_pending_sessions",
        "ai_tutor_daily_calls", "learning_evidence_operations", "check_item_reports",
    ):
        assert f"`{name}`" in exception, f"CLAUDE.md's wipe-not-bundle exception omits {name}"


def test_consent_records_are_kept_and_never_bundled_for_a_documented_reason():
    """`legal_acceptances` breaks CLAUDE.md's "a new per-user table belongs in
    BOTH the wipe and the bundle": a consent record belongs to the account in
    the environment where it was given, so the wipe keeps it and a copy never
    carries it to another environment's account. The exception is stated in
    CLAUDE.md, the wipe's KEPT_PER_USER reason and the bundle's docstring."""
    from services import account_bundle

    assert "legal_acceptances" not in aw.wiped_tables()
    assert "legal_acceptances" not in {s.name for s in account_bundle.SPECS}
    assert "environment" in aw.KEPT_PER_USER["legal_acceptances"]
    doc = account_bundle.__doc__
    assert "environment" in doc[doc.index("`legal_acceptances`"):][:200]

    claude_md = (Path(__file__).resolve().parents[2] / "CLAUDE.md").read_text(encoding="utf-8")
    entry = next(
        line for line in claude_md.splitlines()
        if line.startswith("- backend/routes/admin_accounts.py")
    )
    exception = entry[entry.index("Exception: in-flight staging tables"):]
    assert "`legal_acceptances`" in exception, (
        "CLAUDE.md's admin account tools entry must name legal_acceptances's exception"
    )
    assert "environment" in exception[exception.index("`legal_acceptances`"):]


def test_cascade_chains_end_in_a_direct_delete():
    for child, parent in aw.WIPED_BY_CASCADE.items():
        seen = {child}
        while parent in aw.WIPED_BY_CASCADE:
            assert parent not in seen, f"cascade loop at {parent}"
            seen.add(parent)
            parent = aw.WIPED_BY_CASCADE[parent]
        assert parent in aw.WIPED_DIRECTLY, f"{child}'s cascade never reaches a direct delete"


@pytest.mark.parametrize("child,parent", sorted(aw.WIPED_BY_CASCADE.items()))
def test_documented_cascades_exist_in_the_schema(child, parent):
    body = re.sub(r"\s+", " ", _create_table_body(child))
    assert re.search(rf"REFERENCES {parent}\s*\([a-z_]+\) ON DELETE CASCADE", body, re.I), (
        f"{child} does not ON DELETE CASCADE from {parent}; the wipe would leave its rows"
    )


def test_every_seeded_table_is_wiped_and_copied():
    """What seed writes, wipe must remove (re-seed replaces, never stacks) and
    copy must move (a seeded account copies whole)."""
    from services.account_bundle import SPECS
    from services.account_seed.seeder import INSERT_ORDER

    copied = {s.name for s in SPECS}
    wiped = aw.wiped_tables()
    for name in set(INSERT_ORDER) - _SEEDER_NOT_ACCOUNT_DATA:
        assert name in wiped, f"seeder writes {name} but the wipe never removes it"
        assert name in copied, f"seeder writes {name} but the copy never moves it"


# ── Schema guards: every per-user table is wiped or kept for a reason ───────

_STATEMENT = re.compile(
    r"CREATE TABLE(?: IF NOT EXISTS)?\s+(?:public\.)?\"?(?P<create>\w+)\"?\s*\((?P<body>.*?)\n\s*\);"
    r"|DROP TABLE(?: IF EXISTS)?\s+(?P<drop>[\w.,\s\"]+?)(?:\s+CASCADE|\s+RESTRICT)?\s*;"
    r"|ALTER TABLE(?: IF EXISTS)?(?: ONLY)?\s+(?:public\.)?\"?(?P<altered>\w+)\"?\s+(?P<alter>[^;]*);",
    re.S | re.I,
)


def schema_user_id_columns() -> dict[str, bool]:
    """table -> whether it has a `user_id` column, replaying the migrations in
    order: CREATE TABLE (a later one supersedes), DROP TABLE, RENAME TO (how
    user_courses became enrollments), ADD/DROP/RENAME COLUMN user_id.
    Shared with tests/test_account_purge.py."""
    tables: dict[str, bool] = {}
    for path in sorted(_MIGRATIONS.glob("*.sql")):
        sql = re.sub(r"--[^\n]*", "", path.read_text(encoding="utf-8"))
        for m in _STATEMENT.finditer(sql):
            if m.group("create"):
                tables[m.group("create").lower()] = bool(
                    re.search(r"(?:^|,)\s*user_id\s", m.group("body"), re.M)
                )
            elif m.group("drop") is not None:
                for name in m.group("drop").split(","):
                    tables.pop(name.strip().strip('"').removeprefix("public.").lower(), None)
            else:
                name, alter = m.group("altered").lower(), m.group("alter")
                if name not in tables:
                    continue
                renamed = re.match(r"\s*RENAME TO\s+\"?(\w+)\"?\s*$", alter, re.I)
                if renamed:
                    tables[renamed.group(1).lower()] = tables.pop(name)
                elif re.search(r"ADD COLUMN(?: IF NOT EXISTS)?\s+user_id\b"
                               r"|RENAME COLUMN\s+\w+\s+TO\s+user_id\b", alter, re.I):
                    tables[name] = True
                elif re.search(r"DROP COLUMN(?: IF EXISTS)?\s+user_id\b"
                               r"|RENAME COLUMN\s+user_id\s+TO\b", alter, re.I):
                    tables[name] = False
    return tables


def test_the_schema_scan_sees_renames_drops_and_the_loop():
    tables = schema_user_id_columns()
    assert tables["enrollments"] is True and "user_courses" not in tables  # 0020 rename
    assert "course_categories" not in tables  # dropped in 0021
    assert tables["feedback"] is True  # dropped and recreated in 0026
    assert tables["learning_prequestions"] is True and tables["check_items"] is False
    assert tables["users"] is False


def test_every_table_with_a_user_id_is_wiped_or_kept_for_a_stated_reason():
    """A new per-user table must be erased by the wipe or named in
    `account_wipe.KEPT_PER_USER` with its reason. Owner decision for the
    learning loop: erase."""
    user_tables = {t for t, has in schema_user_id_columns().items() if has}
    assert len(user_tables) > 30, "the migration scan found too few user_id tables"
    unaccounted = sorted(user_tables - aw.wiped_tables() - set(aw.KEPT_PER_USER))
    assert not unaccounted, (
        f"tables with a user_id that the account wipe neither deletes nor keeps for "
        f"a stated reason: {unaccounted}. Wipe them (services/account_wipe.py) or add "
        "them to KEPT_PER_USER with the reason."
    )
    assert not set(aw.KEPT_PER_USER) & aw.wiped_tables()
    stale = sorted(set(aw.KEPT_PER_USER) - user_tables)
    assert not stale, f"KEPT_PER_USER names tables with no user_id column: {stale}"
    assert all(reason.strip() for reason in aw.KEPT_PER_USER.values())


def test_every_wiped_table_exists_in_the_schema():
    tables = schema_user_id_columns()
    missing = sorted(aw.wiped_tables() - set(tables))
    assert not missing, f"the wipe names tables no migration creates: {missing}"


_LOOP_RLS = _MIGRATIONS / "20261109032302_learning_loop_rls.sql"

#: Learning-loop tables that hold no student's rows: course assets and the
#: staff's decisions about them (check_item_reviews.reviewed_by and
#: check_item_audits.audited_by name the admin, never a student).
LOOP_COURSE_SHARED = {
    "check_items": "course asset, generated per course and served to every student",
    "check_item_draft_failures": "per-course drafting bookkeeping",
    "check_item_reviews": "staff decision about a course item",
    "check_item_audits": "staff key audit of a course item",
}


def _loop_rls_tables() -> list[str]:
    sql = _LOOP_RLS.read_text()
    block = re.search(r"tables\s+CONSTANT TEXT\[\] := ARRAY\[(.*?)\];", sql, re.S)
    assert block, "could not find the loop table list in the loop RLS migration"
    return re.findall(r"'(\w+)'", block.group(1))


def test_every_learning_loop_table_is_erased_kept_or_course_shared():
    """The loop RLS migration lists every table the loop's migrations create;
    each is erased by the wipe, kept for a stated reason, or holds no
    student's rows."""
    loop = _loop_rls_tables()
    assert len(loop) == 19, loop
    accounted = aw.wiped_tables() | set(aw.KEPT_PER_USER) | set(LOOP_COURSE_SHARED)
    assert sorted(set(loop) - accounted) == []
    schema = schema_user_id_columns()
    for name in LOOP_COURSE_SHARED:
        assert name in loop and schema[name] is False, name


def test_append_only_loop_records_are_never_a_direct_postgrest_delete():
    """service_role holds no DELETE on the loop records the RLS migration
    narrows; the wipe reaches each through a cascade or the erase RPC."""
    sql = _LOOP_RLS.read_text()
    narrowed = set(re.findall(r"'(\w+)'", re.search(r"IF t IN \(([^)]*)\)", sql).group(1)))
    narrowed |= set(re.findall(r"ELSIF t = '(\w+)'", sql))
    assert narrowed == {
        "learning_evidence_voids", "misconception_attempts",
        "learning_prequestions", "learning_self_explanations",
    }
    direct = {name for name, _ in aw._USER_TABLES} | {"enrollments", "documents"}
    for name in narrowed:
        assert name not in direct, f"{name}: service_role cannot DELETE it over PostgREST"
        assert name in aw.WIPED_BY_CASCADE or name in aw._ERASED_BY_RPC, name
    assert set(aw._ERASED_BY_RPC) == set(ERASE_RPC_TABLES)


def test_the_erase_rpc_deletes_only_its_tables_and_only_service_role_runs_it():
    (path,) = sorted(_MIGRATIONS.glob("*_learning_account_erase.sql"))
    sql = re.sub(r"--[^\n]*", "", path.read_text())
    assert f"FUNCTION {aw._ERASE_RPC}(p_user_id text)" in sql
    assert "SECURITY DEFINER" in sql and "SET search_path = public, pg_temp" in sql
    deletes = re.findall(r"DELETE FROM (\w+) WHERE user_id = p_user_id;", sql)
    assert sorted(deletes) == sorted(aw._ERASED_BY_RPC)
    assert len(re.findall(r"\bDELETE\b", sql)) == len(deletes)
    assert re.findall(r"'(\w+)', n_", sql) == list(aw._ERASED_BY_RPC)
    assert "REVOKE ALL ON FUNCTION learning_account_erase(text) FROM PUBLIC;" in sql
    assert "REVOKE ALL ON FUNCTION learning_account_erase(text) FROM %I" in sql
    assert "GRANT EXECUTE ON FUNCTION learning_account_erase(text) TO service_role;" in sql


@pytest.mark.parametrize("bad", [None, [], {"learning_prequestions": 1}])
def test_an_unexpected_erase_rpc_result_stops_the_wipe(db, monkeypatch, bad):
    _seed_user(db, U)
    monkeypatch.setattr(aw, "rpc", lambda name, params: bad)

    with pytest.raises(aw.AccountWipeIncomplete):
        aw.wipe_account_data(U)

    assert db.of("graph_nodes", user_id=U)  # stopped before the rest of the loop


# ── owned courses (services/custom_courses.py) ──────────────────────────────


def test_the_students_typed_courses_go_last_and_nobody_elses(db):
    _seed_user(db, U)
    _seed_user(db, OTHER)
    db.add("courses", id="own-1", owner_user_id=U, course_code="", course_name="Pottery")
    db.add("courses", id="own-2", owner_user_id=U, course_code="CHEM 101", course_name="Chem")
    db.add("courses", id="theirs", owner_user_id=OTHER, course_code="CHEM 101", course_name="Chem")
    db.add("courses", id="catalog", owner_user_id=None, course_code="CAS CS 111", course_name="Intro")

    counts = aw.wipe_account_data(U)

    assert counts["courses"] == 2
    assert sorted(r["id"] for r in db.rows["courses"]) == ["catalog", "theirs"]
    # After every row that could be filed under one of them.
    deletes = [t for o, t, _ in db.log if o == "delete"]
    assert deletes[-1] == "courses" and deletes.index("courses") > deletes.index("graph_nodes")


def test_the_account_copy_keeps_the_owned_courses_it_resolved(db):
    _seed_user(db, U)
    db.add("courses", id="own-1", owner_user_id=U, course_code="", course_name="Pottery")
    db.add("courses", id="own-2", owner_user_id=U, course_code="", course_name="Weaving")

    counts = aw.wipe_account_data(U, keep_courses=["own-2"])

    assert counts["courses"] == 1
    assert [r["id"] for r in db.rows["courses"]] == ["own-2"]
