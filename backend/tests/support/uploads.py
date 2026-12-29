"""Shared by the upload tests: the documents table, the pipeline's agents and the
SSE reader (#927).
"""

from __future__ import annotations

import contextlib
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import httpx

from services.documents import persistence
from services.documents.persistence import DocumentSave
from tests.split_patches import patch_documents


USER, OFFERING, REQUEST_ID = "u1", "off-1", "req-race-1"


def _pg_error(status: int, code: str, message: str, details: str | None = None):
    """The error `db.connection` raises for a PostgREST refusal: httpx's
    `raise_for_status()` exception, with PostgREST's JSON body on the response."""
    request = httpx.Request("POST", "http://test/rest/v1/documents")
    response = httpx.Response(status, request=request, json={
        "code": code, "details": details, "hint": None, "message": message,
    })
    return httpx.HTTPStatusError(
        f"Client error '{status}' for url '{request.url}'", request=request, response=response,
    )


def _key_conflict():
    return _pg_error(
        409, "23505",
        'duplicate key value violates unique constraint "documents_user_request_key"',
        f"Key (user_id, request_id)=({USER}, {REQUEST_ID}) already exists.",
    )


def _result():
    from tests.support.documents import _make_orchestrator_result

    return _make_orchestrator_result(concept_names=["Backprop"])


class _Documents:
    """The `documents` table as the upload paths use it.

    `unique=True` enforces the key the migration adds, over live rows only,
    exactly as the partial index does. `racer`, when set, runs once, right
    after a lookup has answered "no such document": the other attempt of the
    same request saving first.
    """

    def __init__(self, *, unique: bool = True):
        self.unique = unique
        self.rows: list[dict] = []
        self.insert_calls = 0
        self.racer = None

    @staticmethod
    def _matches(row: dict, filters: dict) -> bool:
        for key, want in filters.items():
            have = row.get(key)
            if want == "is.null":
                ok = have is None
            elif want == "not.is.null":
                ok = have is not None
            else:
                assert want.startswith("eq."), want
                ok = have == want[3:]
            if not ok:
                return False
        return True

    def _holds_key(self, row: dict) -> bool:
        return any(
            r.get("deleted_at") is None
            and r.get("user_id") == row.get("user_id")
            and r.get("request_id") == row.get("request_id")
            for r in self.rows
        )

    def select(self, columns="*", filters=None, **_):
        hits = [r for r in self.rows if self._matches(r, filters or {})]
        if not hits and self.racer is not None:
            racer, self.racer = self.racer, None
            racer()
        if columns == "*":
            return [dict(r) for r in hits]
        return [{c: r.get(c) for c in columns.split(",")} for r in hits]

    def insert(self, row):
        self.insert_calls += 1
        if (self.unique and row.get("request_id") and row.get("deleted_at") is None
                and self._holds_key(row)):
            raise _key_conflict()
        self.rows.append(dict(row))
        return [dict(row)]

    def update(self, data, filters, **_):
        hits = [r for r in self.rows if self._matches(r, filters)]
        for r in hits:
            after = {**r, **data}
            if (self.unique and after.get("request_id") and after.get("deleted_at") is None
                    and any(o is not r and o.get("deleted_at") is None
                            and o.get("user_id") == after.get("user_id")
                            and o.get("request_id") == after.get("request_id")
                            for o in self.rows)):
                raise _key_conflict()
        for r in hits:
            r.update(data)
        return [dict(r) for r in hits]

    def __call__(self, name):
        handle = MagicMock()
        if name == "documents":
            handle.select.side_effect = self.select
            handle.insert.side_effect = self.insert
            handle.update.side_effect = self.update
            handle.aupdate = AsyncMock(side_effect=self.update)
        return handle

    def live(self) -> list[dict]:
        return [r for r in self.rows if r.get("deleted_at") is None]


def _text(n: int = 120) -> str:
    return "document text " * (n // 14 + 1)


def _parse_sse(raw: bytes) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    cur: dict = {}
    for line in raw.decode("utf-8").splitlines():
        if not line.strip():
            if cur:
                events.append((cur["event"], json.loads(cur["data"])))
                cur = {}
            continue
        if line.startswith(":") or ":" not in line:
            continue
        field, _, value = line.partition(":")
        cur[field.strip()] = value.lstrip()
    if cur:
        events.append((cur["event"], json.loads(cur["data"])))
    return events


def _agent_patches():
    from agents.classifier import DocumentClassification
    from agents.concept_extraction import Concept, ConceptList
    from agents.summary import Summary

    cls = DocumentClassification(
        category="lecture_notes", is_syllabus=False, confidence=0.9, rationale="t",
    )
    summary = Summary(headline="h", abstract="Fresh abstract.", key_points=["a", "b", "c"])
    concepts = ConceptList(concepts=[Concept(name="Backprop", description="d", importance=0.9)])
    return (
        patch("agents.classifier.classifier_agent.run",
              AsyncMock(return_value=SimpleNamespace(output=cls))),
        patch("agents.summary.summary_agent.run",
              AsyncMock(return_value=SimpleNamespace(output=summary))),
        patch("agents.concept_extraction.concept_extraction_agent.run",
              AsyncMock(return_value=SimpleNamespace(output=concepts))),
        patch("agents.document.apply_concepts_to_graph", AsyncMock(return_value=0)),
    )


@contextlib.contextmanager
def _upload_env(docs: _Documents):
    """Both upload routes over the `documents` fake with the REAL pipeline:
    only the three model calls are stubbed. `merge` is `apply_graph_update`
    as the pipeline's merge AND the graph backstop look it up; `order` is
    the sequence of documents inserts and merges as they happened."""
    order: list[str] = []
    merge = MagicMock(side_effect=lambda *a, **k: order.append("merge"))
    real_insert = docs.insert

    def _insert(row):
        order.append("insert")
        return real_insert(row)

    with contextlib.ExitStack() as stack:
        enter = stack.enter_context
        enter(patch.object(docs, "insert", _insert))
        enter(patch_documents("_validate_user"))
        enter(patch_documents("require_course_enrollment", return_value=OFFERING))
        enter(patch_documents("extract_text_from_file", return_value=_text()))
        enter(patch_documents("table", side_effect=docs))
        for agent_patch in _agent_patches()[:3]:  # classifier, summary, concepts
            enter(agent_patch)
        enter(patch("agents.tools.graph.apply_graph_update", merge))
        enter(patch_documents("apply_graph_update", merge))
        enter(patch.object(persistence.events_service, "log_event"))
        enter(patch_documents("award_xp_safe"))
        yield SimpleNamespace(
            merge=merge, order=order,
            syllabus=enter(patch_documents("_save_orchestrator_syllabus")),
            spawn=enter(patch_documents("_spawn_post_roll")),
            # the post-response index (+ the learning loop's check-item
            # drafting, one chained task: services/documents/post_roll.py)
            sched=enter(patch_documents("_index_then_check_items")),
            refresh=enter(patch_documents("_refresh_course_context")),
            achievements=enter(patch_documents("_check_upload_achievements")),
        )


def _save(**overrides) -> DocumentSave:
    return DocumentSave(**{
        "user_id": USER, "offering_id": OFFERING, "filename": "notes.pdf",
        "request_id": REQUEST_ID, "course_id": "c-1", "extracted_text": "text",
        "page_count": lambda: 3, **overrides,
    })
