"""`db/seed_local_artifacts.py`: it refuses anything but a local stack, a
second run replaces its rows instead of adding more, every 🔒 value it writes
opens in its own cell, and `--remove` deletes exactly what it wrote.

Runs against an in-memory PostgREST stand-in (tests/seed_memory_db.py, with
the few operators and async verbs this seed's service writers use)."""
from __future__ import annotations

import asyncio
from collections import Counter
from copy import deepcopy

import pytest

import db.seed_local_artifacts as seed
from db import seed_helpers as h
from learning import loop_state_store, session_close
from services import notes_service
from services.encryption import bind, decrypt, decrypt_json
from services.study_guides import store as guide_store
from services.tutor_artifacts import store as artifact_store
from tests.seed_memory_db import MemoryDatabase, _matches

USER = "user_owner"
OTHER = "user_classmate"
COURSE = "course-cs101"
OFFERING = "off-cs101-s26"
CONCEPTS = ["Variables and Types", "Control Flow", "Recursion", "Big-O Analysis", "Linked Lists",
            "Stacks and Queues"]


def _match(stored, expr: str) -> bool:
    """`_matches`, plus the containment filters the seed's markers use."""
    if expr.startswith("cs.{") and expr.endswith("}"):  # text[] contains
        return isinstance(stored, list) and expr[4:-1] in stored
    if expr.startswith('cs.["') and expr.endswith('"]'):  # JSONB array contains
        return isinstance(stored, list) and expr[5:-2] in stored
    return _matches(stored, expr)


class ArtifactsDatabase(MemoryDatabase):
    """Adds delete, bulk inserts, column defaults and the async verbs."""

    def table(self, name):
        db = self

        class Handle:
            def _read(self, filters=None, limit=None):
                rows = [r for r in db.rows[name]
                        if all(_match(r.get(k), v) for k, v in (filters or {}).items())]
                return deepcopy(rows[:limit] if limit else rows)

            def select(self, columns="*", filters=None, limit=None, offset=None, order=None):
                return self._read(filters, limit)

            def insert(self, row):
                rows = row if isinstance(row, list) else [row]
                for one in rows:
                    if one.get("id"):
                        assert not any(r.get("id") == one["id"] for r in db.rows[name]), (name, one["id"])
                    db.rows[name].append({"created_at": "2026-12-01T00:00:00+00:00", **deepcopy(one)})
                return deepcopy(rows)

            def update(self, patch, filters, **_kw):
                hit = [r for r in db.rows[name] if all(_match(r.get(k), v) for k, v in filters.items()
                                                       if k != "select")]
                for r in hit:
                    r.update(deepcopy(patch))
                return deepcopy(hit)

            def delete(self, filters):
                gone = self._read(filters)
                db.rows[name] = [r for r in db.rows[name] if r not in gone]
                return gone

            async def ainsert(self, row):
                return self.insert(row)

            async def aselect(self, columns="*", filters=None, limit=None, offset=None, order=None):
                return self._read(filters, limit)

            async def aupdate(self, patch, filters, **kw):
                return self.update(patch, filters, **kw)

        return Handle()


@pytest.fixture
def database(monkeypatch):
    db = ArtifactsDatabase()
    monkeypatch.setenv("APP_ENV", "local")
    monkeypatch.setenv("SUPABASE_URL", "http://127.0.0.1:54321")
    for module in (seed, h, notes_service, guide_store, artifact_store, session_close, loop_state_store):
        monkeypatch.setattr(module, "table", db.table)
    monkeypatch.setattr(seed, "_course_offering", lambda user_id, course_id: OFFERING)
    db.rows["users"] = [{"id": USER}, {"id": OTHER}]
    db.rows["graph_nodes"] = [
        {"id": f"node-{i}", "user_id": USER, "course_id": COURSE, "concept_name": c, "mastery_tier": "learning"}
        for i, c in enumerate(CONCEPTS)
    ]
    # a classmate's own rows, and the owner's own note: never touched
    db.rows["flashcards"] = [{"id": "fc-classmate", "user_id": OTHER, "offering_id": OFFERING}]
    db.rows["notes"] = [{"id": "note-mine", "user_id": USER, "offering_id": OFFERING, "tags": ["week1"]}]
    return db


def _counts(db: ArtifactsDatabase) -> Counter:
    return Counter({name: len(rows) for name, rows in db.rows.items()})


def _run(argv: list[str]) -> None:
    seed.main(argv)


@pytest.fixture(autouse=True)
def _no_key_check(monkeypatch):
    monkeypatch.setattr("services.encryption_canary.abort_unless_key_verified", lambda *a, **k: None)


@pytest.mark.parametrize("env", [
    {"APP_ENV": "production", "SUPABASE_URL": "http://127.0.0.1:54321"},
    {"APP_ENV": "staging", "SUPABASE_URL": "http://127.0.0.1:54321"},
    {"APP_ENV": "local", "SUPABASE_URL": "https://abcd.supabase.co"},
    {"APP_ENV": "local", "SUPABASE_URL": "http://127.0.0.1.evil.example:54321"},
])
def test_refuses_anything_but_a_local_stack(database, monkeypatch, env):
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    with pytest.raises(SystemExit) as refused:
        _run(["--user", USER, "--course", COURSE])
    assert "REFUSING" in str(refused.value.code)
    with pytest.raises(SystemExit):
        _run(["--user", USER, "--course", COURSE, "--remove"])
    assert sum(_counts(database).values()) == len(CONCEPTS) + 4  # nothing written, nothing deleted


def test_a_second_run_replaces_its_rows(database):
    before = _counts(database)
    _run(["--user", USER, "--course", COURSE])
    first = _counts(database)
    _run(["--user", USER, "--course", COURSE])
    assert _counts(database) == first
    added = first - before
    assert added["flashcards"] == 8 and added["notes"] == 1 and added["study_guides"] == 1
    assert added["quiz_attempts"] == len(seed.QUIZZES) and added["documents"] == 2
    assert added["sessions"] == 2 and added["tutor_artifacts"] == 4
    assert {r["kind"] for r in database.rows["tutor_artifacts"]} == {"example", "trace", "diagram", "sheet"}


def test_every_sealed_value_opens_in_its_own_cell(database):
    _run(["--user", USER, "--course", COURSE])
    rows = database.rows
    card = next(r for r in rows["flashcards"] if r["id"].startswith("seedart-"))
    assert decrypt(card["front"], bind=bind("flashcards", "front", card))
    attempt = rows["quiz_attempts"][0]
    assert decrypt_json(attempt["questions_json"], bind=bind("quiz_attempts", "questions_json", attempt))
    closed = next(r for r in rows["sessions"] if r["id"] == seed.session_id(USER, "closed"))
    close = decrypt_json(closed["close_json"], bind=bind("sessions", "close_json", closed))
    assert close["if_then"] == seed.CLOSED_IF_THEN and closed["close_phase"] == "teach"
    assert closed["loop_state"]["phase"] == "close"
    message = rows["messages"][0]
    assert decrypt(message["content"], bind=bind("messages", "content", message))
    plan = next(r for r in rows["sessions"] if r["id"] == seed.session_id(USER, "plan"))
    assert plan["ended_at"] is None and plan["loop_state"]["phase"] == "plan"
    assert [a["title"] for a in map(artifact_store.public, rows["tutor_artifacts"])]
    guide = asyncio.run(guide_store.aload_guide(USER, rows["study_guides"][0]["id"]))
    assert guide.status == "ready" and len(guide.content.sections) == 5 and not guide.unreadable


def test_remove_deletes_exactly_what_it_seeded(database):
    before = deepcopy(dict(database.rows))
    _run(["--user", USER, "--course", COURSE])
    _run(["--user", USER, "--course", COURSE, "--remove"])
    assert {k: v for k, v in database.rows.items() if v} == {k: v for k, v in before.items() if v}


def test_a_course_without_the_concepts_is_refused(database):
    database.rows["graph_nodes"] = database.rows["graph_nodes"][:2]
    with pytest.raises(SystemExit) as refused:
        _run(["--user", USER, "--course", COURSE])
    assert refused.value.code == 1
    assert not database.rows["flashcards"][1:]  # only the classmate's card
