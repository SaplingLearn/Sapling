"""Shared by the account bundle and self-export tests: the in-memory PostgREST
stand-in and the two databases (#927).
"""

from __future__ import annotations

import base64
import csv
import io
import json
import os
import uuid

import httpx
import pytest
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from services import academics, account_bundle, encryption


KEY_A = AESGCM(bytes.fromhex("11" * 32))  # source environment
KEY_B = AESGCM(bytes.fromhex("22" * 32))  # target environment

UID = "user_1234567890"


def enc(aes: AESGCM, value) -> str:
    nonce = os.urandom(12)
    return base64.b64encode(nonce + aes.encrypt(nonce, str(value).encode(), None)).decode()


def enc_json(aes: AESGCM, value) -> str:
    return enc(aes, json.dumps(value, separators=(",", ":")))


def _parse_in(arg: str) -> set[str]:
    inner = arg[len("in.("):-1]
    return set(next(csv.reader(io.StringIO(inner), quotechar='"', escapechar="\\")))


def _match(row: dict, filters: dict | None) -> bool:
    for col, cond in (filters or {}).items():
        v = row.get(col)
        sv = None if v is None else str(v)
        if cond == "is.null":
            if v is not None:
                return False
        elif cond.startswith("eq."):
            if sv != cond[3:]:
                return False
        elif cond.startswith("neq."):
            if sv == cond[4:]:
                return False
        elif cond.startswith("in.("):
            if sv not in _parse_in(cond):
                return False
        else:
            raise AssertionError(f"fake does not understand filter {col}={cond}")
    return True


class FakeTable:
    def __init__(self, db: "FakeDB", name: str):
        self.db, self.name = db, name

    @property
    def rows(self) -> list[dict]:
        return self.db.data.setdefault(self.name, [])

    def _project(self, row: dict, columns: str) -> dict:
        if columns == "*":
            return dict(row)
        return {c: row.get(c) for c in columns.split(",")}

    def _check_columns(self, columns):
        schema = self.db.schemas.get(self.name)
        if schema is None or columns == "*":
            return
        unknown = set(columns.split(",")) - schema
        if unknown:
            req = httpx.Request("GET", f"http://fake/{self.name}")
            resp = httpx.Response(400, text=f"column {sorted(unknown)} does not exist", request=req)
            raise httpx.HTTPStatusError("400", request=req, response=resp)

    def _sorted(self, rows, order):
        for part in reversed((order or "").split(",")):
            if not part:
                continue
            col, _, direction = part.partition(".")
            rows = sorted(rows, key=lambda r: str(r.get(col) or ""), reverse=direction == "desc")
        return rows

    def select(self, columns="*", filters=None, order=None, limit=None, offset=None, timeout=None):
        self._check_columns(columns)
        rows = self._sorted([r for r in self.rows if _match(r, filters)], order)
        rows = rows[offset or 0:]
        if limit:
            rows = rows[:limit]
        return [self._project(r, columns) for r in rows]

    def select_with_count(self, columns="*", filters=None, order=None, limit=None, offset=None,
                          timeout=None):
        total = len([r for r in self.rows if _match(r, filters)])
        return self.select(columns, filters, order, limit, offset), total

    def insert(self, data):
        self.db.writes.append(("insert", self.name))
        out = []
        for row in data if isinstance(data, list) else [data]:
            row = dict(row)
            if self.name in self.db.id_tables and not row.get("id"):
                row["id"] = str(uuid.uuid4())
            self.rows.append(row)
            out.append(dict(row))
        return out

    def update(self, data, filters, *, prefer_return_minimal=False):
        self.db.writes.append(("update", self.name))
        hit = [r for r in self.rows if _match(r, filters)]
        for r in hit:
            r.update(data)
        return [dict(r) for r in hit]

    def upsert(self, data, on_conflict="id", *, ignore_duplicates=False, columns=None):
        self.db.writes.append(("upsert", self.name))
        keys = on_conflict.split(",")
        out = []
        for row in data if isinstance(data, list) else [data]:
            existing = next((r for r in self.rows if all(r.get(k) == row.get(k) for k in keys)), None)
            if existing is None:
                existing = dict(row)
                self.rows.append(existing)
            else:
                existing.update(row)
            out.append(dict(existing))
        return out

    def delete(self, filters):
        gone = [r for r in self.rows if _match(r, filters)]
        self.db.data[self.name] = [r for r in self.rows if r not in gone]
        return gone


class FakeDB:
    id_tables = {"course_offerings", "courses", "documents", "notes", "achievements"}

    def __init__(self, data: dict[str, list[dict]] | None = None):
        self.data = {k: [dict(r) for r in v] for k, v in (data or {}).items()}
        self.schemas: dict[str, set[str]] = {}
        self.writes: list[tuple[str, str]] = []

    def table(self, name: str) -> FakeTable:
        return FakeTable(self, name)


@pytest.fixture
def use(monkeypatch):
    """Point the module at one environment: its database and its key."""

    def _use(db: FakeDB, key: AESGCM, env: str):
        monkeypatch.setattr(account_bundle, "table", db.table)
        monkeypatch.setattr(academics, "table", db.table)
        monkeypatch.setattr(encryption, "_AESGCM", key)
        monkeypatch.setattr(account_bundle.config, "APP_ENV", env)
        # The level curve lives in growth_stages; a stand-in keeps it pure.
        monkeypatch.setattr(account_bundle, "level_for_xp", level_for)

    return _use


def level_for(xp: int) -> int:
    return 1 + xp // 25


@pytest.fixture
def consent_clears(monkeypatch):
    calls = []
    monkeypatch.setattr(account_bundle, "clear_analytics_consent_cache", calls.append)
    return calls


@pytest.fixture
def wipes(monkeypatch):
    calls = []
    monkeypatch.setattr(account_bundle, "_wipe", lambda uid, *keep: calls.append(uid) or {})
    return calls


# Catalog: same natural keys, different UUIDs per project.
SRC_SCHOOL, DST_SCHOOL = "src-school", "dst-school"
SRC_CS, DST_CS = "src-course-cs", "dst-course-cs"
SRC_BIO, DST_BIO = "src-course-bio", "dst-course-bio"
SRC_OFF_CS, DST_OFF_CS = "src-off-cs-f26", "dst-off-cs-f26"
SRC_OFF_BIO = "src-off-bio-s26"  # absent on the target → created there
SRC_ACH_FIRST, DST_ACH_FIRST = "src-ach-1", "dst-ach-1"
SRC_ACH_GONE = "src-ach-2"  # slug the target does not have

TERMS = [{"id": "fall-2026"}, {"id": "spring-2026"}]

# A pending grade checkpoint as learning/grade_checkpoint.seal writes it: bound
# to the session's (source) course.
CHECKPOINT = {
    "version": 1, "kind": "check", "operation_id": str(uuid.UUID(int=3)), "user_id": UID,
    "session_id": "sess-1", "course_id": SRC_BIO, "question_hash": "qh-cells",
    "goal_version": 1, "evidence": [{"node_id": "node-2"}], "continuation": {},
}
CHECKPOINT_SRC = json.dumps(CHECKPOINT, sort_keys=True, separators=(",", ":"))


def source_db() -> FakeDB:
    A = KEY_A
    return FakeDB({
        "users": [{
            "id": UID, "deleted_at": None, "total_xp": 420, "level": 3, "streak_count": 5,
            "longest_streak": 9, "onboarding_completed": True,
            "last_active_date": "2026-11-07", "daily_goal_xp": 50,
            "email": enc(A, "student@bu.edu"),
        }],
        "user_profiles": [{
            "user_id": UID, "name": enc(A, "Ada Student"), "first_name": enc(A, "Ada"),
            "last_name": enc(A, "Student"), "bio": enc(A, "I like graphs"), "location": None,
            "username": "ada", "avatar_url": "https://src.example/avatar.png",
            "year": "Junior", "majors": ["Computer Science"], "minors": [],
            "learning_style": "visual", "website": None,
            "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-02T00:00:00Z",
        }],
        "user_settings": [{
            "user_id": UID, "theme": "dark", "font_size": "large", "accent_color": "#123456",
            "share_class_context": False, "analytics_opt_out": True,
            "profile_visibility": "private", "activity_status_visible": True,
            "notification_email": True, "notification_push": False, "notification_in_app": True,
            "equipped_banner_id": "cosmetic-1", "featured_role_id": "role-1",
            "featured_achievement_ids": [SRC_ACH_FIRST],
            "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-01T00:00:00Z",
        }],
        "schools": [{"id": SRC_SCHOOL, "slug": "bu"}],
        "courses": [
            {"id": SRC_CS, "course_code": "CAS CS 111", "course_name": "Intro CS",
             "school_id": SRC_SCHOOL},
            {"id": SRC_BIO, "course_code": "CAS BI 108", "course_name": "Biology",
             "school_id": SRC_SCHOOL},
        ],
        "terms": TERMS,
        "course_offerings": [
            {"id": SRC_OFF_CS, "course_id": SRC_CS, "term_id": "fall-2026", "section": "",
             "instructor_name": "Dr. A", "meeting_times": None, "location": None},
            {"id": SRC_OFF_BIO, "course_id": SRC_BIO, "term_id": "spring-2026", "section": "",
             "instructor_name": None, "meeting_times": None, "location": None},
        ],
        "achievements": [
            {"id": SRC_ACH_FIRST, "slug": "first-quiz"},
            {"id": SRC_ACH_GONE, "slug": "retired-badge"},
        ],
        "graph_nodes": [
            {"id": "node-1", "user_id": UID, "course_id": SRC_CS, "concept_name": "Recursion",
             "mastery_score": 0.6, "mastery_tier": "learning"},
            {"id": "node-2", "user_id": UID, "course_id": SRC_BIO, "concept_name": "Cells",
             "mastery_score": 0.1, "mastery_tier": "struggling"},
        ],
        "graph_edges": [
            {"id": "edge-1", "user_id": UID, "source_node_id": "node-1",
             "target_node_id": "node-2", "relationship_type": "related", "strength": 0.5},
        ],
        "node_mastery_events": [
            {"id": "nme-1", "node_id": "node-1", "delta": 0.2, "reason": "quiz"},
        ],
        "documents": [{
            "id": "doc-1", "user_id": UID, "offering_id": SRC_OFF_CS, "file_name": "syllabus.pdf",
            "category": "syllabus", "summary": enc(A, "Weekly homework."),
            "concept_notes": enc_json(A, [{"name": "Recursion", "description": "self-call"}]),
            "extracted_text": enc(A, "CS 111 syllabus text"), "flashcards": None,
            "deleted_at": None, "shareability": "course_material", "shareability_confidence": 0.9,
            "index_status": "indexed", "index_attempts": 1, "index_chunk_count": 4,
            "index_leased_at": "2026-11-01T00:00:00Z", "index_error": None,
            # #1087: the kept original lives in the source environment's bucket.
            "blob_sha256": "a" * 64,
        }],
        "course_chunks": [{"id": "chunk-1", "doc_id": "doc-1", "chunk_text": enc(A, "chunk")}],
        "enrollments": [
            {"id": "enr-1", "user_id": UID, "offering_id": SRC_OFF_CS, "color": "#fff",
             "nickname": "CS", "syllabus_doc_id": "doc-1", "curve_mode": "raw"},
            {"id": "enr-2", "user_id": UID, "offering_id": SRC_OFF_BIO, "color": "#000",
             "nickname": "Bio", "syllabus_doc_id": None, "curve_mode": "raw"},
        ],
        "gradebook_categories": [
            {"id": "cat-1", "enrollment_id": "enr-1", "name": "Homework", "weight": 0.5},
        ],
        "assignments": [{
            "id": "asg-1", "enrollment_id": "enr-1", "category_id": "cat-1", "title": "HW1",
            "notes": enc(A, "remember the base case"), "points_possible": enc(A, "100"),
            "points_earned": enc(A, "88"), "source": "manual",
        }],
        "topic_checklists": [{
            "enrollment_id": "enr-1", "input_hash": "h",
            "content": enc_json(A, {"topics": [{"name": "Recursion"}]}),
        }],
        "topic_checklist_progress": [{"enrollment_id": "enr-1", "topic_key": "recursion"}],
        "notes": [{
            "id": "note-1", "user_id": UID, "offering_id": SRC_OFF_CS,
            "title": enc(A, "Week 1"), "body": enc(A, "Body text"), "last_summary": None,
            "tags": ["w1"], "deleted_at": None,
        }],
        "note_concepts": [{"note_id": "note-1", "concept_node_id": "node-1"}],
        "flashcards": [{
            "id": "fc-1", "user_id": UID, "offering_id": None, "topic": "CS",
            "front": enc(A, "What is recursion?"), "back": enc(A, "A self call"),
        }],
        # Plaintext labels (no 🔒 column). `course_id` is a catalog UUID;
        # `exam_id` is an assignment id, which keeps its value across the copy.
        "flashcard_sets": [
            {"id": "fset-1", "user_id": UID, "course_id": SRC_CS, "name": "Midterm 1",
             "concepts": ["Recursion", "Base cases"],
             "options": {"only_due": True, "shuffle": False}, "exam_id": "asg-1",
             "created_at": "2026-11-01T00:00:00Z", "updated_at": "2026-11-02T00:00:00Z"},
            {"id": "fset-2", "user_id": UID, "course_id": SRC_BIO, "name": "Cells",
             "concepts": ["Cells"], "options": {}, "exam_id": None,
             "created_at": "2026-11-03T00:00:00Z", "updated_at": "2026-11-03T00:00:00Z"},
        ],
        "sessions": [{
            "id": "sess-1", "user_id": UID, "offering_id": SRC_OFF_BIO, "mode": "socratic",
            "topic": "Cells", "summary_json": enc_json(A, {"bullets": ["mitochondria"]}),
            # A closed learning-loop session (the export used to refuse these).
            "close_json": enc_json(A, {"summary": "Cells divide", "concepts": []}),
            "close_phase": "close", "loop_brief": enc(A, "Ada mixes up mitosis and meiosis"),
            "loop_state": {
                "goal": {"target_node_ids": ["node-2"], "text_encrypted": enc(A, "pass the midterm")},
                "goal_version": 1,
                "steps": {"qh-cells": {"rung": 2, "grade_checkpoint": enc(A, CHECKPOINT_SRC)}},
                "revealed": ["e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
            },
            "loop_state_rev": 4,
        }],
        "messages": [
            {"id": "msg-1", "session_id": "sess-1", "role": "user", "content": enc(A, "Hi")},
            {"id": "msg-2", "session_id": "sess-1", "role": "assistant", "content": enc(A, "Hello")},
        ],
        "study_guides": [{
            "id": "sg-1", "user_id": UID, "offering_id": SRC_OFF_CS, "exam_id": "asg-1",
            "content": enc_json(A, {"exam": "Midterm"}),
            "previous_content": enc_json(A, {"exam": "Midterm, before the update"}),
            "answers": enc_json(A, {"s1-i2": {"option_id": "b", "correct": True}}),
            "scope_kind": "exam", "status": "ready", "format": 1,
            "material_ids": ["doc-1"], "read_sections": ["s1"],
            "saved_at": "2026-11-04T00:00:00Z", "generating_at": "2026-11-05T00:00:00Z",
        }],
        "quiz_attempts": [{
            "id": "qa-1", "user_id": UID, "concept_node_id": "node-1", "score": 3, "total": 4,
            "questions_json": enc_json(A, [{"q": "?"}]), "answers_json": None,
        }],
        "quiz_responses": [{
            "id": "qr-1", "attempt_id": "qa-1", "question_index": 0, "is_correct": True,
            "answer_text": enc_json(A, {"text": "a base case"}),
        }],
        "quiz_context": [{
            "id": "qc-1", "user_id": UID, "concept_node_id": "node-1",
            "context_json": enc_json(A, {"misconceptions": []}),
        }],
        "xp_events": [
            {"id": "xp-1", "user_id": UID, "rule_key": "quiz_completed", "amount": 10,
             "source_type": "quiz", "source_id": "qa-1",
             "idempotency_key": "quiz_completed:quiz:qa-1"},
            # Achievement payouts name the SOURCE catalog UUID twice.
            {"id": "xp-2", "user_id": UID, "rule_key": "achievement_unlocked", "amount": 50,
             "source_type": "achievement", "source_id": SRC_ACH_FIRST,
             "idempotency_key": f"achievement_unlocked:achievement:{SRC_ACH_FIRST}"},
            {"id": "xp-3", "user_id": UID, "rule_key": "achievement_unlocked", "amount": 25,
             "source_type": "achievement", "source_id": SRC_ACH_GONE,
             "idempotency_key": f"achievement_unlocked:achievement:{SRC_ACH_GONE}"},
        ],
        "user_achievements": [
            {"user_id": UID, "achievement_id": SRC_ACH_FIRST, "earned_at": "2026-10-01T00:00:00Z",
             "is_featured": True},
            {"user_id": UID, "achievement_id": SRC_ACH_GONE, "earned_at": "2026-10-02T00:00:00Z",
             "is_featured": False},
        ],
        # ── The learning loop ──
        "learner_state": [{"user_id": UID, "node_id": "node-1", "p_known": 0.7, "opps": 3}],
        "misconceptions": [{
            "id": "mc-1", "user_id": UID, "node_id": "node-1", "check_item_id": "item-1",
            "wrong_key": "no_base_case", "evidence_text": enc(A, "it just calls itself"),
            "count": 2,
        }],
        "misconception_attempts": [{
            "id": 7, "misconception_id": "mc-1", "course_id": SRC_CS, "question_hash": "qh-rec",
            "check_item_id": "item-1", "recorded_at": "2026-11-01T00:00:00Z",
        }],
        "learning_evidence_voids": [{
            "event_id": "nme-1", "user_id": UID, "node_id": "node-1", "course_id": SRC_CS,
            "question_hash": "qh-rec", "check_item_id": "item-1", "reason": "item_retired",
            "event_created_at": "2026-11-01T00:00:00Z", "operation_id": str(uuid.UUID(int=1)),
        }],
        "posttest_poses": [{"user_id": UID, "node_id": "node-1", "window_days": 7,
                            "course_id": SRC_CS, "question_hash": "qh-rec"}],
        "posttest_skips": [{"user_id": UID, "node_id": "node-2", "window_days": 30,
                            "course_id": SRC_BIO, "reason": "no_items"}],
        "quiz_evidence_claims": [{"user_id": UID, "question_hash": "qh-quiz", "attempt_id": "qa-1"}],
        "learning_reveals": [{"id": "rv-1", "user_id": UID, "kind": "reveal",
                              "question_hash": "qh-rec", "session_id": "sess-1"}],
        "check_item_reports": [{"user_id": UID, "course_id": SRC_CS, "question_hash": "qh-rec",
                                "reason": "unclear", "surface": "loop"}],
        "learning_prequestions": [{
            "id": "pq-1", "user_id": UID, "session_id": "sess-1", "course_id": SRC_BIO,
            "node_id": "node-2", "question_hash": "qh-cells", "format": "free", "difficulty": 1,
            "no_idea": False, "guess_json": enc_json(A, {"answer": "they split"}),
        }],
        "learning_self_explanations": [{
            "id": "se-1", "user_id": UID, "session_id": "sess-1", "course_id": None,
            "node_id": "node-2", "juncture": "first_correct", "status": "replied",
            "reply_text": enc(A, "because the cell copies its DNA first"), "reply_chars": 37,
        }],
        # Never copied: per-environment bookkeeping and the course's own items.
        "ai_tutor_daily_calls": [{"user_id": UID, "day": "2026-11-07", "calls": 4}],
        "learning_evidence_operations": [{"operation_id": str(uuid.UUID(int=2)), "user_id": UID,
                                          "course_id": SRC_CS, "plan": {}, "changes": []}],
        "check_items": [{"id": "item-1", "course_id": SRC_CS, "prompt": enc(A, "Define recursion")}],
    })


def target_db() -> FakeDB:
    return FakeDB({
        "users": [{"id": UID, "deleted_at": None, "total_xp": 0, "level": 1}],
        # The target's own privacy/consent/notification choices: never overwritten.
        "user_settings": [{
            "user_id": UID, "theme": "light", "share_class_context": True,
            "analytics_opt_out": False, "profile_visibility": "school",
            "activity_status_visible": False, "notification_email": False,
            "notification_push": True, "notification_in_app": False,
        }],
        "user_profiles": [
            {"user_id": UID, "username": "ada-target", "avatar_url": "https://dst/avatar.png"},
            {"user_id": "someone-else", "username": "ada"},
        ],
        "schools": [{"id": DST_SCHOOL, "slug": "bu"}],
        "courses": [
            {"id": DST_CS, "course_code": "CAS CS 111", "school_id": DST_SCHOOL},
            {"id": DST_BIO, "course_code": "CAS BI 108", "school_id": DST_SCHOOL},
        ],
        "terms": TERMS,
        "course_offerings": [
            {"id": DST_OFF_CS, "course_id": DST_CS, "term_id": "fall-2026", "section": "",
             "created_at": "2026-01-01"},
        ],
        "achievements": [{"id": DST_ACH_FIRST, "slug": "first-quiz"}],
    })


def export_from_source(use) -> dict:
    use(source_db(), KEY_A, "staging")
    bundle = account_bundle.export_account(UID)
    # It crosses the wire as JSON: anything not serialisable fails here.
    return json.loads(json.dumps(bundle))
