"""Audit 12-03, phase 3 (isolation map): the suspects a hermetic test can show.

docs/security/audit-1203/phase-3-isolation-map.md has the findings. Each test
asserts the SAFE behaviour and is a strict xfail, so CI stays where it is and
the test flips the day the finding is fixed. Most of phase 3's suspects need a
real database (the retrieval RPC, RLS, grants); phase 4 writes those tests
after confirming them on the range.

Run from backend/:
    python -m pytest tests/test_aud1203_p3_isolation.py -q
    python -m pytest tests/test_aud1203_p3_isolation.py -q --runxfail   # see why each fails
"""
from __future__ import annotations

import asyncio
import re
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest

OFFERING = "off-cs101"
COURSE = "course-cs101"
VICTIM = "user_victim"      # opts out of Class Intel
CLASSMATE = "user_classmate"


# ── a small in-memory PostgREST stand-in ────────────────────────────────────


def _values(operand: str) -> list[str]:
    """The members of an ``in.(a,"b",c)`` operand, quotes stripped."""
    inner = operand[operand.index("(") + 1 : operand.rindex(")")]
    return [v.strip().strip('"') for v in inner.split(",") if v.strip()]


def _matches(row: dict, filters: dict | None) -> bool:
    for col, cond in (filters or {}).items():
        if not isinstance(cond, str):
            continue
        cell = row.get(col)
        if cond.startswith("eq."):
            if str(cell) != cond[3:]:
                return False
        elif cond.startswith("not.in."):
            if str(cell) in _values(cond):
                return False
        elif cond.startswith("in."):
            if str(cell) not in _values(cond):
                return False
        # Anything else (neq.{}, gte., is.null) is not needed by these tests.
    return True


class _Store:
    """``table(name)`` over plain lists: select / upsert / delete, enough for
    ``update_course_context``. Keys for the upsert are the on_conflict columns."""

    def __init__(self, tables: dict[str, list[dict]]):
        self.tables = {name: [dict(r) for r in rows] for name, rows in tables.items()}

    def __call__(self, name: str):
        rows = self.tables.setdefault(name, [])
        handle = MagicMock()

        def select(_columns="*", filters=None, **_kw):
            return [dict(r) for r in rows if _matches(r, filters)]

        def upsert(payload, on_conflict=None, **_kw):
            keys = [k.strip() for k in (on_conflict or "id").split(",")]
            for new in payload if isinstance(payload, list) else [payload]:
                for old in rows:
                    if all(old.get(k) == new.get(k) for k in keys):
                        old.update(new)
                        break
                else:
                    rows.append(dict(new))
            return payload

        def delete(filters=None, **_kw):
            rows[:] = [r for r in rows if not _matches(r, filters)]
            return []

        handle.select.side_effect = select
        handle.upsert.side_effect = upsert
        handle.delete.side_effect = delete
        return handle


def _stats_row(concept: str) -> dict:
    """A class-aggregate row as an earlier refresh wrote it, when the victim
    still shared: three students behind the mistake text (the M8 floor)."""
    return {
        "offering_id": OFFERING,
        "concept_name": concept,
        "student_count": 3,
        "avg_mastery_score": 0.21,
        "pct_mastered": 0.0,
        "pct_struggling": 1.0,
        "pct_unexplored": 0.0,
        "common_misconceptions": ["AUD-CANARY treats a dangling pointer as null"],
        "prerequisite_gaps": [],
        "min_mistake_contributors": 3,
    }


def _refresh(store: _Store) -> None:
    from services import course_context_service as ccs

    with patch.object(ccs, "table", side_effect=store), \
         patch("services.academics.offering_course_id", return_value=COURSE), \
         patch.object(ccs, "_generate_summary_with_gemini", return_value=""):
        ccs.update_course_context(OFFERING)


def _base_tables(*, classmate_nodes: list[dict]) -> dict[str, list[dict]]:
    return {
        "enrollments": [
            {"user_id": VICTIM, "offering_id": OFFERING},
            {"user_id": CLASSMATE, "offering_id": OFFERING},
        ],
        # The victim has just switched Class Intel off; the settings PATCH
        # then calls refresh_course_context for each of their offerings.
        "user_settings": [{"user_id": VICTIM, "share_class_context": False}],
        "courses": [{"id": COURSE, "course_code": "CS101", "course_name": "Intro"}],
        "graph_nodes": [
            {"id": "n-victim", "user_id": VICTIM, "course_id": COURSE,
             "concept_name": "Pointers", "mastery_score": 0.2, "mastery_tier": "struggling"},
            *classmate_nodes,
        ],
        "quiz_context": [],
        "offering_concept_stats": [_stats_row("Pointers")],
        "offering_summary": [{
            "offering_id": OFFERING, "student_count": 3, "avg_class_mastery": 0.21,
            "top_struggling_concepts": ["Pointers"], "top_mastered_concepts": [],
            "summary_text": "The class struggles with Pointers.", "summary_hash": "old",
            "updated_at": "2026-11-30T00:00:00+00:00",
        }],
    }


# ── AUD-P3-02: an opt-out leaves the class aggregates it fed ────────────────


@pytest.mark.xfail(strict=True, reason=(
    "AUD-P3-02: update_course_context returns early when the remaining sharers "
    "have no graph nodes, so the opted-out student's class stats are never purged"))
def test_optout_refresh_purges_stats_when_no_remaining_sharer_has_nodes():
    # The classmate is enrolled and still shares, but has no graph nodes yet.
    store = _Store(_base_tables(classmate_nodes=[]))

    _refresh(store)

    assert store.tables["offering_concept_stats"] == [], (
        "the opted-out student's concept row (and its misconception text) is "
        "still what the class reads")
    assert store.tables["offering_summary"] == []


@pytest.mark.xfail(strict=True, reason=(
    "AUD-P3-02: update_course_context only upserts the concepts still present, "
    "so a concept row only the opted-out student held is never deleted"))
def test_optout_refresh_drops_concept_rows_only_the_leaver_held():
    classmate_node = {
        "id": "n-classmate", "user_id": CLASSMATE, "course_id": COURSE,
        "concept_name": "Loops", "mastery_score": 0.9, "mastery_tier": "mastered",
    }
    store = _Store(_base_tables(classmate_nodes=[classmate_node]))

    _refresh(store)

    concepts = {r["concept_name"] for r in store.tables["offering_concept_stats"]}
    assert "Loops" in concepts          # the refresh did run to the end
    assert "Pointers" not in concepts, (
        "a concept no sharing student holds any more is still served, with the "
        "misconception text aggregated while the opted-out student was counted")


# ── AUD-P3-03: deleting an account withdraws nothing it shared ──────────────


@pytest.mark.xfail(strict=True, reason=(
    "AUD-P3-03: delete_account hides the account and removes credentials only; "
    "its shared course_chunks stay in classmates' retrieval until a purge that "
    "is behind a default-off flag"))
def test_account_delete_takes_the_students_shared_chunks_out_of_the_pool():
    from services import chunk_visibility
    from services.profile import deletion

    scheduled: list = []
    with patch.object(deletion, "table", return_value=MagicMock()), \
         patch.object(deletion, "google_tokens", return_value={}), \
         patch.object(deletion, "delete_credentials"), \
         patch.object(deletion, "clear_analytics_consent_cache"), \
         patch.object(deletion, "clear_account_state_cache"), \
         patch.object(chunk_visibility, "resync_user_chunk_visibility") as resync, \
         patch.object(chunk_visibility, "withdraw_document_chunks") as withdraw:
        deletion.delete_account(
            VICTIM, deletion.CONFIRMATION,
            after_response=lambda fn, *a, **k: scheduled.append(fn),
        )
        # Whatever was queued for after the response runs inside the patches.
        ran_after = [getattr(fn, "__name__", "") for fn in scheduled]

    names = " ".join(ran_after)
    withdrew = (
        resync.called or withdraw.called
        or resync in scheduled or withdraw in scheduled
        or re.search(r"chunk|withdraw|resync|wipe|purge", names) is not None
    )
    assert withdrew, (
        "nothing in the delete (or queued behind it) touches course_chunks: "
        f"only {ran_after} run after the response")


# ── AUD-P3-04: moving a document leaves its chunks in the old class pool ────


@pytest.mark.xfail(strict=True, reason=(
    "AUD-P3-04: PATCH /api/documents/doc/{id} rewrites documents.offering_id "
    "and never withdraws or re-indexes, so the chunks stay in the old course's pool"))
def test_moving_a_document_to_another_course_reindexes_or_withdraws_its_chunks():
    from models import UpdateDocumentBody
    from routes import documents as route
    from services import chunk_visibility, document_indexing
    from services.documents import library

    body = UpdateDocumentBody(user_id=VICTIM, course_id="course-other")
    request = SimpleNamespace(state=SimpleNamespace(user_id=VICTIM))
    doc_table = MagicMock()
    doc_table.aupdate = AsyncMock(return_value=[{"id": "doc-1", "offering_id": "off-other"}])

    with patch.object(route, "_session_or_self", AsyncMock(return_value=VICTIM)), \
         patch.object(route, "_require_owned_document", AsyncMock(return_value=None)), \
         patch.object(route.library_api, "offering_for_course",
                      AsyncMock(return_value="off-other")), \
         patch.object(library, "table", return_value=doc_table), \
         patch.object(chunk_visibility, "withdraw_document_chunks") as withdraw, \
         patch.object(document_indexing, "requeue_document", AsyncMock()) as requeue_di, \
         patch.object(library, "requeue_document", AsyncMock()) as requeue_lib, \
         patch.object(document_indexing, "schedule_document_index") as sched_di, \
         patch.object(library, "schedule_document_index") as sched_lib, \
         patch.object(route, "schedule_document_index") as sched_route:
        asyncio.run(route.update_document("doc-1", request, body))

    # The move itself was written ...
    assert doc_table.aupdate.await_args.args[0]["offering_id"] == "off-other"
    # ... and the chunks indexed under the OLD course code must follow it.
    assert any(m.called for m in (
        withdraw, requeue_di, requeue_lib, sched_di, sched_lib, sched_route,
    )), "the document changed course and nothing touched its course_chunks rows"


# ── AUD-P3-05: a lost source-ledger write is reported as a finished index ───


@pytest.mark.xfail(strict=True, reason=(
    "AUD-P3-05: record_sources swallows its failure and _run still answers "
    "'indexed', leaving shared chunks with no source row: those skip both the "
    "school check and the deleted-document check in match_course_chunks"))
def test_index_is_not_finished_when_the_source_ledger_write_failed():
    from services import chunk_visibility, document_indexing as di
    from services.rag_service import ChunkIndexResult

    def _table(name):
        handle = MagicMock()
        if name == "course_chunk_sources":
            handle.upsert.side_effect = httpx.ConnectError("ledger write lost")
        return handle

    row = {
        "id": "doc-1", "user_id": VICTIM, "offering_id": OFFERING,
        "extracted_text": "ciphertext", "category": "lecture_notes",
        "shareability": "course_material", "shareability_confidence": 0.95,
        "share_block_reason": None, "summary": None,
    }
    landed = ChunkIndexResult(upserted=1, total=1, chunk_ids=("chunk-1",))

    with patch.object(di, "decrypt", return_value="Lecture 3: pointers and arrays."), \
         patch.object(di, "chunk_for_category", return_value=["Lecture 3: pointers and arrays."]), \
         patch.object(di, "_course_code", return_value="CS101"), \
         patch.object(di, "decide_visibility", return_value=chunk_visibility.SHARED), \
         patch.object(di, "index_document_chunks_detailed", return_value=landed), \
         patch.object(di, "_observe_course_relevance"), \
         patch.object(chunk_visibility, "table", side_effect=_table):
        outcome = di._run(row)

    assert outcome.status != di.INDEXED, (
        "the shared chunk is live with no course_chunk_sources row, and the "
        "document is recorded as done, so nothing ever re-drives the ledger write")


# ── AUD-P3-06: a "school only" profile is named on the everyone leaderboard ─


@pytest.mark.xfail(strict=True, reason=(
    "AUD-P3-06: the leaderboard hides profile_visibility='private' only, so a "
    "student who chose 'school' is listed by name to a viewer outside their school"))
def test_everyone_leaderboard_does_not_name_a_school_only_student_to_an_outsider():
    import json

    from routes import gamification as lb
    from services.profile import public

    outsider = "user_outsider"
    settings = [{"user_id": VICTIM, "profile_visibility": "school"}]
    users = [
        {"id": VICTIM, "level": 4, "total_xp": 900, "streak_count": 3, "last_active_date": None},
        {"id": outsider, "level": 1, "total_xp": 10, "streak_count": 0, "last_active_date": None},
    ]
    store = _Store({"user_settings": settings, "users": users})
    request = MagicMock()
    request.headers = {}

    # What the profile route answers the same viewer: the 'school' setting
    # behaves as private for someone outside the school (the stub, no name).
    with patch.object(public, "_get_user_or_404",
                      return_value={"id": VICTIM, "name": "Vera Victim", "username": "vera"}), \
         patch.object(public, "_get_or_create_settings", return_value=settings[0]), \
         patch.object(public, "_get_user_roles", return_value=[]), \
         patch.object(public, "_get_equipped_cosmetics", return_value={}), \
         patch.object(public, "school_peer_user_ids", return_value={VICTIM}):
        profile = public.public_profile(VICTIM, outsider)
    assert not profile.get("name"), "precondition: the profile route withholds the name"

    with patch.object(lb, "require_self"), \
         patch.object(lb, "events_since", return_value=[{"user_id": VICTIM, "amount": 50}]), \
         patch.object(lb, "table", side_effect=store), \
         patch.object(lb, "get_display_names", return_value={VICTIM: "Vera Victim",
                                                             outsider: "Olive Outsider"}), \
         patch.object(lb, "effective_streak", return_value=0):
        response = lb.get_leaderboard(outsider, request, scope="everyone")

    body = response if isinstance(response, dict) else json.loads(response.body)
    listed = {r["user_id"]: r["name"] for r in body.get("rows") or body.get("leaderboard") or []}
    assert listed, "precondition: the board has rows"
    assert VICTIM not in listed, (
        f"the outsider's board names the school-only student: {listed.get(VICTIM)!r}")


# ── AUD-P3-07: the self-export opens any v1 ciphertext found in a plain column ─


@pytest.mark.xfail(strict=True, reason=(
    "AUD-P3-07: full_export decrypts a ciphertext-shaped value in an UNREGISTERED "
    "column with no binding, so a student who files someone else's v1 ciphertext "
    "in their own session topic reads it back decrypted"))
@pytest.mark.parametrize("legacy_reads", ["allow", "refuse"])
def test_self_export_does_not_decrypt_foreign_ciphertext_in_a_plain_column(monkeypatch, legacy_reads):
    from services import encryption
    from services.profile import full_export

    # Even the strict setting does not help: it only applies to bound reads.
    monkeypatch.setenv("ENCRYPTION_LEGACY_READS", legacy_reads)
    monkeypatch.setenv("ENCRYPTION_WRITE_V2", "off")   # today's default: v1 on the wire
    secret = "AUD-CANARY victim bio: 12 Elm St"
    stolen = encryption.encrypt(
        secret, bind=encryption.bind("user_profiles", "bio", {"user_id": VICTIM}))
    assert not encryption.is_v2(stolen)

    # sessions.topic is plaintext the student types (POST /api/learn/start-session).
    row = {"id": "sess-1", "user_id": "user_outsider", "topic": stolen}
    exported = full_export.plain_row("sessions", row)

    assert exported["topic"] != secret, (
        "the export handed back the victim's plaintext from the attacker's own row")
