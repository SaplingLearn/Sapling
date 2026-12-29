"""#636: a tutor turn that ran without course material is countable per course.

The event (`learn.turn_grounding`, services/loop/turn_grounding.py) and the staff
report over it (GET /api/admin/analytics/tutor-grounding).
"""
from __future__ import annotations

import json
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

import routes.admin_analytics as analytics
from learning import policy
from main import app
from services import events_service
from services.grounding import passages
from services.loop import context as loop_context
from services.loop import turn_grounding
from services.rag_service import Retrieval

QUERY = "what is a treap, in my own secret words"
MATERIAL = {"id": "k1", "chunk_text": "Slides: treaps.", "similarity": 0.9, "category": "slides"}
CATALOG = {"id": "k2", "chunk_text": "CS 111: intro.", "similarity": 0.8, "category": "catalog"}
TEACH = policy.ContextPolicy(4, False, 0, False, "none")


@pytest.fixture
def events(monkeypatch):
    rows: list[dict] = []
    monkeypatch.setattr(
        events_service, "log_event", lambda event_type, **kw: rows.append({"type": event_type, **kw}))
    return rows


def _run(got, *, counted=0, course_id="c1", code="CS111", context=TEACH, catalog=""):
    """(the blocks, the coverage reads) of one turn's context assembly."""
    info = {"course_code": code} if code else {"course_code": "", "partition": None}
    with patch.object(loop_context, "_get_course_info", return_value=info), \
         patch.object(loop_context, "_get_catalog_chunk", return_value=catalog), \
         patch.object(loop_context, "retrieve_chunks_detailed", return_value=got) as retrieve, \
         patch.object(turn_grounding, "course_chunk_coverage", return_value=counted) as count:
        blocks = loop_context._context_blocks(
            user_id="u1", course_id=course_id, user_message=QUERY, context=context, item=None)
    if retrieve.called:
        assert retrieve.call_args.kwargs["feature"] == "tutor"  # rag.retrieval_failed's tag
    return blocks, count


@pytest.mark.parametrize("got,counted,outcome,reason,k,course_chunks,count_reads", [
    (Retrieval(chunks=[MATERIAL]), 9, "grounded", None, 1, None, 0),
    (Retrieval(chunks=[], failed=True), 9, "failed", "retrieval_failed", 0, None, 0),
    (Retrieval(chunks=[]), 9, "ungrounded", "no_match_for_concept", 0, 9, 1),
    (Retrieval(chunks=[]), 0, "ungrounded", "no_chunks_for_course", 0, 0, 1),
    (Retrieval(chunks=[]), None, "ungrounded", "coverage_unknown", 0, None, 1),
    (Retrieval(chunks=[], skipped=True), 9, "ungrounded", "retrieval_off", 0, None, 0),
])
def test_a_turn_logs_once_whether_it_had_material_and_why(
    events, got, counted, outcome, reason, k, course_chunks, count_reads
):
    _, count = _run(got, counted=counted)

    assert count.call_count == count_reads, "the count is read only for a clean empty search"
    [event] = events
    assert event["type"] == "learn.turn_grounding" in events_service.EVENT_TAXONOMY
    assert event["category"] == events_service.SYSTEM_CATEGORY and event["user_id"] == "u1"
    assert event["payload"] == {
        "course_id": "c1", "outcome": outcome, "reason": reason, "k_chunks": k,
        "course_chunks": course_chunks, "course_description": False,
    }


def test_the_event_carries_no_text(events):
    _run(Retrieval(chunks=[MATERIAL, CATALOG]))
    sent = json.dumps(events)
    assert QUERY not in sent and "treaps" not in sent and "intro" not in sent


def test_a_catalog_description_is_not_course_material(events):
    _, count = _run(Retrieval(chunks=[CATALOG]), counted=0)
    assert count.call_args.kwargs == {"include_catalog": False}
    payload = events[0]["payload"]
    assert (payload["outcome"], payload["reason"]) == ("ungrounded", "no_chunks_for_course")
    assert payload["k_chunks"] == 0 and payload["course_description"] is True


def test_the_openers_catalog_block_counts_as_a_description(events):
    opener = policy.ContextPolicy(4, False, 0, True, "none")
    _run(Retrieval(chunks=[]), counted=3, context=opener, catalog="CS 111: intro.")
    assert events[0]["payload"]["course_description"] is True


@pytest.mark.parametrize("course_id,want", [("", None), ("c1", "c1")])
def test_a_course_with_nothing_to_search_is_unresolved(events, course_id, want):
    _, count = _run(Retrieval(chunks=[]), course_id=course_id, code="")
    count.assert_not_called()
    payload = events[0]["payload"]
    assert (payload["course_id"], payload["outcome"], payload["reason"]) == (
        want, "ungrounded", "course_unresolved")


def test_a_turn_that_never_searches_logs_nothing(events):
    """Hint and feedback turns (the item's own passages), a withheld item, a
    prequestion's explanation: rag_k is 0 by design, not a gap."""
    _run(Retrieval(chunks=[]), context=policy.ContextPolicy(0, False, 2, False, "none"))
    assert events == []


def test_an_ungrounded_turns_prompt_is_unchanged(events):
    """Telemetry only (#636): no block tells the model it has no material."""
    assert _run(Retrieval(chunks=[]))[0] == []
    assert _run(Retrieval(chunks=[], failed=True))[0] == []


@pytest.mark.parametrize("reader,visible", [
    ("u1", {"or": '(visibility.eq.shared,uploader_id.eq."u1")'}),
    (None, {"visibility": "eq.shared"}),
])
def test_the_count_can_leave_catalog_rows_out(monkeypatch, reader, visible):
    seen: list[dict] = []

    class _Chunks:
        def select_with_count(self, columns, filters=None, limit=None):
            seen.append(filters)
            return [], 0

    monkeypatch.setattr(passages, "table", lambda name: _Chunks())
    assert passages.course_chunk_coverage("CS111", reader) == 0
    assert passages.course_chunk_coverage("CS111", reader, include_catalog=False) == 0
    assert seen[0] == {"course_id": "eq.CS111", **visible}, "the quiz's count is as it was"
    assert seen[1] == {**seen[0], "and": "(or(category.is.null,category.neq.catalog))"}


# ── GET /api/admin/analytics/tutor-grounding ────────────────────────────────

URL = "/api/admin/analytics/tutor-grounding"
RANGE = {"from": "2026-12-01T00:00:00+00:00", "to": "2026-12-31T00:00:00+00:00"}
_CUSTOM = "custom:c-typed"


def _turn(course_id, outcome, reason=None, at="2026-12-10T00:00:00+00:00", event="learn.turn_grounding"):
    return {"event_type": event, "created_at": at,
            "payload": {"course_id": course_id, "outcome": outcome, "reason": reason}}


def _chunk(i, course_id, category="slides", visibility="shared"):
    return {"id": f"k{i}", "course_id": course_id, "category": category, "visibility": visibility}


@pytest.fixture
def store(monkeypatch):
    rows = {
        "events": [
            _turn("c-1", "grounded"), _turn("c-1", "grounded"), _turn("c-1", "grounded"),
            _turn("c-1", "ungrounded", "no_match_for_concept"),
            _turn("c-typed", "ungrounded", "no_chunks_for_course"),
            _turn("c-typed", "failed", "retrieval_failed"),
            _turn(None, "ungrounded", "course_unresolved"),
            _turn("c-1", "failed", "retrieval_failed", at="2020-01-01T00:00:00+00:00"),
            _turn("c-1", "failed", "x", event="quiz.rag_uncovered"),
        ],
        "courses": [
            {"id": "c-1", "course_code": "CAS CS 330", "owner_user_id": None},
            {"id": "c-typed", "course_code": "my secret class", "owner_user_id": "u9"},
        ],
        "course_chunks": [
            _chunk(1, "CAS CS 330"), _chunk(2, "CAS CS 330", None, "private"),
            _chunk(3, "CAS CS 330", "catalog"), _chunk(4, "CAS CS 999"),
        ],
    }

    class _Table:
        def __init__(self, name):
            self.rows = rows[name]

        @staticmethod
        def _ok(value, cond):
            op, _, arg = cond.partition(".")
            if op == "in":
                return value in [v.strip('"') for v in arg.strip("()").split(",")]
            return {"eq": value == arg, "gte": str(value) >= arg, "lte": str(value) <= arg}[op]

        def select(self, columns="*", filters=None, **kw):
            return self.select_with_count(columns, filters)[0]

        def select_with_count(self, columns="*", filters=None, order=None, limit=None, offset=0, **kw):
            kept = [r for r in self.rows if all(
                self._ok(r.get(col), c)
                for col, cond in (filters or {}).items()
                for c in (cond if isinstance(cond, list) else [cond]))]
            return kept[offset or 0:][:limit], len(kept)

    for module in ("scan", "tutor_grounding"):
        monkeypatch.setattr(f"services.admin.analytics.{module}.table", _Table)
    return rows


def _get(**params):
    r = TestClient(app).get(URL, params={**RANGE, **params})
    assert r.status_code == 200, r.text
    return r


def test_the_report_gives_each_course_its_turns_reasons_and_chunks(store):
    r = _get()
    body = r.json()
    assert r.headers["cache-control"] == "private" and body["truncated"] is False
    assert body["totals"] == {
        "turns": 7, "grounded": 3, "ungrounded": 3, "failed": 1, "without_material_rate": 4 / 7,
        "reasons": {"no_match_for_concept": 1, "no_chunks_for_course": 1, "retrieval_failed": 1,
                    "course_unresolved": 1},
    }
    typed, none, cs330 = body["courses"]  # most turns without material first
    assert typed == {
        "course_id": "c-typed", "course_code": _CUSTOM, "turns": 2, "grounded": 0,
        "ungrounded": 1, "failed": 1, "without_material_rate": 1.0,
        "reasons": {"no_chunks_for_course": 1, "retrieval_failed": 1}, "chunks": 0, "shared_chunks": 0,
    }
    assert (none["course_id"], none["course_code"], none["chunks"]) == (None, None, None)
    assert (cs330["course_code"], cs330["turns"], cs330["without_material_rate"]) == ("CAS CS 330", 4, 0.25)
    assert (cs330["chunks"], cs330["shared_chunks"]) == (2, 1), "catalog rows are not material"
    assert "secret" not in r.text, "what a student typed never reaches staff"


def test_the_report_pages_and_is_empty_without_events(store):
    body = _get(limit=1, offset=1).json()
    assert [c["course_id"] for c in body["courses"]] == [None] and body["total_courses"] == 3
    store["events"].clear()
    body = _get().json()
    assert body["courses"] == [] and body["totals"]["without_material_rate"] is None


def test_past_the_chunk_cap_the_counts_are_left_out(store, monkeypatch):
    monkeypatch.setattr("services.admin.analytics.tutor_grounding._CHUNK_CAP", 2)
    assert _get().json()["courses"][2]["chunks"] is None


def test_the_report_is_admin_only(store, monkeypatch):
    from fastapi import HTTPException

    def _deny(request):
        raise HTTPException(status_code=403, detail="Admin access required")

    monkeypatch.setattr(analytics, "require_admin", _deny)
    assert TestClient(app).get(URL, params=RANGE).status_code == 403
