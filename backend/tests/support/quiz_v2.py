"""Shared by the quiz v2 session tests: the in-memory store (#927)."""

from __future__ import annotations

import asyncio

import pytest
from quiz_v2_fixtures import ITEMS

from services.quiz_v2 import checking, grounding, store, writing
from services.quiz_v2.planner import ConceptNeed


class FakeStore:
    """Enough of `store` to run a generation, and a record of every write."""

    def __init__(self):
        self.sessions: dict[str, dict] = {}
        self.items: list[dict] = []
        self.fail_on_create = False

    def create_session(self, *, session_id, plan=None, **fields):
        if self.fail_on_create:
            raise RuntimeError("postgrest is down")
        self.sessions[session_id] = {
            "id": session_id, "status": store.GENERATING, "plan": plan or {},
            "generation_json": {}, **fields}
        return self.sessions[session_id]

    def get_session(self, session_id, *, user_id):
        found = self.sessions.get(session_id)
        return dict(found) if found else None

    def update_session(self, session_id, *, user_id, only_if_status=None, **fields):
        row = self.sessions.setdefault(session_id, {})
        if only_if_status and row.get("status") not in only_if_status:
            return
        row.update(fields)

    def insert_items(self, rows):
        self.items.extend(rows)

    def item_positions(self, session_id):
        return sorted(
            ({"id": row["id"], "position": row["position"]} for row in self.items),
            key=lambda row: row["position"])

    def item_row(self, item, *, key, hints):
        return {"id": item.id, "position": item.position, "type": item.type,
                "payload": item.payload, "key": key, "hints": hints,
                "source": item.source, "recommended_ms": item.recommended_ms,
                "generation_meta": item.generation_meta}

    def __getattr__(self, name):
        return getattr(store, name)


def concept(node_id="n1", name="Meiosis", **kw) -> ConceptNeed:
    return ConceptNeed(node_id=node_id, name=name, **kw)


def source(kind=grounding.GENERAL, chunks=()) -> grounding.Source:
    return grounding.Source(kind=kind, chunks=tuple(chunks))


async def _ground(_concept):
    return source()


def candidate(spec, *, type_key="mc", broken=False, prompt=None):
    fixture = ITEMS[type_key]
    return checking.Candidate(
        slot=spec.position,
        type_key=type_key,
        payload={**fixture["payload"],
                 "prompt": prompt or f"Question {spec.position}?"},
        key={"correct": [99]} if broken else fixture["key"],
        concept_node_id=getattr(spec, "concept_node_id", "n1"),
        hints=("Where do you start?", "Look at the slide.", "What comes next?"),
    )


def writer(*, type_key="mc", broken=(), always_broken=(), calls=None):
    """A stub writer.

    `broken` slots come back with an invalid key the FIRST time they are
    asked for and correctly after that; `always_broken` slots never do.
    """
    asked: dict[int, int] = {}

    async def write_batch(specs, sources, groups=None):
        if calls is not None:
            calls.append([spec.position for spec in specs])
        out = []
        for spec in specs:
            asked[spec.position] = asked.get(spec.position, 0) + 1
            bad = spec.position in always_broken or (
                spec.position in broken and asked[spec.position] == 1)
            out.append(candidate(spec, type_key=type_key, broken=bad))
        return out

    return write_batch


def run(gen) -> list[dict]:
    async def drain():
        return [frame async for frame in gen]

    return asyncio.run(drain())


def options(**kw) -> dict:
    out = {
        "user_id": "u1",
        "course_id": "c1",
        "entry": "builder",
        "length": "quick",
        "preset": "learn",
        "types": ["mc"],
        "concepts": [concept()],
        "write_batch": writer(),
        "ground": _ground,
    }
    out.update(kw)
    return out


@pytest.fixture
def function_mode(monkeypatch):
    """Function mode with the E2E handlers registered, whatever ran first
    (see the fixture of the same name in `test_quiz_v2_writer.py`)."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")
    import importlib

    import agents._providers as providers

    monkeypatch.setattr(providers, "_FROZEN_MODE", None, raising=False)
    handlers = importlib.import_module("agents.function_handlers_e2e")
    if "quiz_v2_write" not in providers._FUNCTION_HANDLERS:
        importlib.reload(handlers)
    monkeypatch.setattr(writing, "record_agent_usage", lambda *a, **k: None)
