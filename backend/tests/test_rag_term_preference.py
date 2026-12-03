"""Flag `rag_term_preference`: retrieval serves the reader's own term first.

`course_chunks.course_id` is the bare course code, so a class's shared pool
spans every term. With the flag on, `rag_service.prefer_reader_term` asks
`chunk_term_affinity()` (20261203094242_chunk_term_affinity.sql) how each
candidate relates to the reader's term and stable-sorts on the answer, before
the per-uploader cap and the top-k cut. It is a preference: nothing is
dropped, and any failure leaves the similarity order as it was.

The SQL function itself is tested against a real database in
tests/integration/test_chunk_term_affinity_db.py.
"""

from __future__ import annotations

import logging
from unittest.mock import patch

import pytest

from services import rag_service
from services.rag_service import prefer_reader_term, retrieve_chunks_detailed

FLAG_ENV = "SAPLING_FLAG_RAG_TERM_PREFERENCE"
IDS = ("c1", "c2", "c3", "c4", "c5")


@pytest.fixture(autouse=True)
def _fresh_backoff():
    rag_service.reset_term_affinity_backoff()
    yield
    rag_service.reset_term_affinity_backoff()


@pytest.fixture
def flag_on(monkeypatch):
    monkeypatch.setenv(FLAG_ENV, "on")


def _rows(*ids: str) -> list[dict]:
    # Descending similarity, as the RPC returns them.
    return [{"id": cid, "course_id": "CS101", "chunk_text": f"text {cid}",
             "category": "document", "similarity": round(0.95 - 0.01 * n, 2)}
            for n, cid in enumerate(ids)]


class _Rpc:
    """`db.connection.rpc` as rag_service sees it: one answer per function."""

    def __init__(self, matches, affinity=None):
        self.matches = matches
        self.affinity = affinity
        self.calls: list[tuple[str, dict, dict]] = []

    def __call__(self, name, params, **kw):
        self.calls.append((name, params, kw))
        if name == "match_course_chunks":
            return [dict(r) for r in self.matches]
        assert name == "chunk_term_affinity", name
        if isinstance(self.affinity, Exception):
            raise self.affinity
        return [{"chunk_id": cid, "affinity": a} for cid, a in (self.affinity or {}).items()]

    def named(self, name):
        return [c for c in self.calls if c[0] == name]


def _retrieve(fake, *, user_id="reader", k=5):
    # No owners known: the per-uploader cap keeps every row in rank order.
    with (
        patch.object(rag_service, "_embed_query", return_value=[0.1] * 768),
        patch.object(rag_service, "rpc", fake),
        patch.object(rag_service, "_uploaders_of", return_value={}),
    ):
        return retrieve_chunks_detailed("q", "CS101", k=k, user_id=user_id)


def _ids(result) -> list[str]:
    return [r["id"] for r in result.chunks]


# ── Flag off: nothing changes ────────────────────────────────────────────────

def test_flag_off_makes_no_affinity_call_and_keeps_the_order():
    fake = _Rpc(_rows(*IDS), affinity={"c1": 1, "c2": 1})
    result = _retrieve(fake)
    assert _ids(result) == list(IDS)
    assert [c[0] for c in fake.calls] == ["match_course_chunks"]
    # The retrieval call itself is the one pinned before this feature.
    name, params, kw = fake.calls[0]
    assert params == {
        "query_embedding": [0.1] * 768,
        "match_count": 15,
        "filter_course_id": "CS101",
        "filter_user_id": "reader",
    }
    assert kw == {}


def test_flag_off_returns_the_same_list_object():
    rows = _rows(*IDS)
    with patch.object(rag_service, "rpc", side_effect=AssertionError("no call when off")):
        assert prefer_reader_term(rows, reader_id="reader") is rows


# ── Flag on: own term first, rank kept inside each group ─────────────────────

def test_flag_on_orders_by_affinity_and_keeps_rank_inside_each_group(flag_on):
    fake = _Rpc(_rows(*IDS), affinity={"c1": 1, "c2": 0, "c3": 2, "c4": 1, "c5": 0})
    result = _retrieve(fake)
    assert _ids(result) == ["c2", "c5", "c1", "c4", "c3"]
    assert not result.failed
    # Nothing is dropped, and each row keeps its own similarity.
    assert {r["id"]: r["similarity"] for r in result.chunks} == {
        r["id"]: r["similarity"] for r in _rows(*IDS)
    }


def test_the_affinity_call_names_the_candidates_and_the_reader(flag_on):
    fake = _Rpc(_rows(*IDS), affinity={})
    _retrieve(fake)
    [(name, params, kw)] = fake.named("chunk_term_affinity")
    assert params == {"p_chunk_ids": list(IDS), "p_reader": "reader"}
    assert kw == {"timeout": rag_service.TERM_AFFINITY_TIMEOUT_S}


def test_the_preference_is_applied_before_the_top_k_cut(flag_on):
    # The two best-ranked rows are last year's; with k=2 the reader's own
    # term fills the slots instead of being cut off behind them.
    fake = _Rpc(_rows(*IDS), affinity={"c1": 1, "c2": 1, "c3": 0, "c4": 0, "c5": 0})
    assert _ids(_retrieve(fake, k=2)) == ["c3", "c4"]


def test_other_terms_still_fill_the_slots_the_own_term_leaves(flag_on):
    fake = _Rpc(_rows(*IDS), affinity={"c1": 1, "c2": 0, "c3": 1, "c4": 1, "c5": 1})
    assert _ids(_retrieve(fake, k=3)) == ["c2", "c1", "c3"]


def test_only_rows_over_the_similarity_floor_are_asked_about(flag_on):
    rows = _rows(*IDS)
    rows[3]["similarity"] = 0.2
    fake = _Rpc(rows, affinity={"c1": 1})
    result = _retrieve(fake)
    [(_, params, _kw)] = fake.named("chunk_term_affinity")
    assert params["p_chunk_ids"] == ["c1", "c2", "c3", "c5"]
    assert _ids(result) == ["c2", "c3", "c5", "c1"]


def test_ids_missing_from_the_answer_count_as_own_term(flag_on):
    # The function returns a row for every id asked; a short answer (an older
    # definition, a truncated response) must still not demote anything.
    fake = _Rpc(_rows(*IDS), affinity={"c1": 1, "c3": 2, "c5": 0})
    assert _ids(_retrieve(fake)) == ["c2", "c4", "c5", "c1", "c3"]


def test_unusable_affinity_values_count_as_own_term(flag_on):
    rows = _rows(*IDS)

    def rpc(name, params, **kw):
        if name == "match_course_chunks":
            return [dict(r) for r in rows]
        return [
            {"chunk_id": "c1", "affinity": 1},
            {"chunk_id": "c2", "affinity": "1"},
            {"chunk_id": "c3", "affinity": 9},
            {"chunk_id": "c4", "affinity": None},
            {"chunk_id": None, "affinity": 1},
            "not a row",
        ]

    assert _ids(_retrieve(rpc)) == ["c2", "c3", "c4", "c5", "c1"]


def test_all_own_term_keeps_the_ranked_list(flag_on):
    rows = _rows(*IDS)
    with patch.object(rag_service, "rpc", return_value=[
        {"chunk_id": cid, "affinity": 0} for cid in IDS
    ]):
        assert prefer_reader_term(rows, reader_id="reader") is rows


# ── No reader, nothing to order ─────────────────────────────────────────────

def test_no_reader_makes_no_affinity_call(flag_on):
    fake = _Rpc(_rows(*IDS), affinity={"c1": 1})
    result = _retrieve(fake, user_id=None)
    assert _ids(result) == list(IDS)
    assert fake.named("chunk_term_affinity") == []


@pytest.mark.parametrize("ids", [(), ("c1",)])
def test_fewer_than_two_candidates_make_no_affinity_call(flag_on, ids):
    fake = _Rpc(_rows(*ids), affinity={"c1": 1})
    assert _ids(_retrieve(fake)) == list(ids)
    assert fake.named("chunk_term_affinity") == []


# ── Failure: the ranked order, a warning, never a failed retrieval ───────────

def test_an_affinity_failure_keeps_the_order_and_warns(flag_on, caplog):
    fake = _Rpc(_rows(*IDS), affinity=RuntimeError("PGRST202 function not found"))
    with caplog.at_level(logging.WARNING, logger=rag_service.logger.name):
        result = _retrieve(fake)
    assert _ids(result) == list(IDS)
    assert not result.failed
    warnings = [r for r in caplog.records if "term affinity unavailable" in r.getMessage()]
    assert len(warnings) == 1
    assert warnings[0].levelno == logging.WARNING
    # The error's type only: a PostgREST message can quote values.
    assert "PGRST202" not in warnings[0].getMessage()


def test_after_a_failure_the_call_is_skipped_for_the_backoff_window(flag_on, caplog):
    fake = _Rpc(_rows(*IDS), affinity=RuntimeError("down"))
    with caplog.at_level(logging.WARNING, logger=rag_service.logger.name):
        for _ in range(3):
            assert _ids(_retrieve(fake)) == list(IDS)
    assert len(fake.named("chunk_term_affinity")) == 1
    assert len([r for r in caplog.records if "term affinity" in r.getMessage()]) == 1

    # Once the window has passed the next retrieval asks again.
    rag_service.reset_term_affinity_backoff()
    fake.affinity = {"c1": 1}
    assert _ids(_retrieve(fake)) == ["c2", "c3", "c4", "c5", "c1"]


def test_an_unreadable_flag_keeps_the_order(caplog):
    fake = _Rpc(_rows(*IDS), affinity={"c1": 1})
    with (
        patch.object(rag_service, "flag_on", side_effect=RuntimeError("flag store")),
        caplog.at_level(logging.WARNING, logger=rag_service.logger.name),
    ):
        result = _retrieve(fake)
    assert _ids(result) == list(IDS)
    assert not result.failed
    assert fake.named("chunk_term_affinity") == []


# ── Identity: the affinity read runs as whoever the retrieval runs as ────────

def test_the_affinity_read_is_not_service_scoped(flag_on):
    """Under db_user_scope=enforce it must reach PostgREST with the student's
    token, so the function's COALESCE(app_auth.uid(), p_reader) answers for
    the JWT's user. A `runs_as_service` wrapper would send the service key."""
    from db import scope

    seen: list[bool] = []

    def rpc(name, params, **kw):
        seen.append(bool(scope._SERVICE_SCOPE.get()))
        return []

    with patch.object(rag_service, "rpc", rpc):
        prefer_reader_term(_rows(*IDS), reader_id="reader")
    assert seen == [False]


def test_the_flag_is_registered_server_only_and_per_user(flag_on):
    from services import feature_flags as ff

    fd = ff.REGISTRY[rag_service.TERM_PREFERENCE_FLAG]
    assert fd.variants == ("off", "on")
    assert fd.client_visible is False
    with patch.object(rag_service, "flag_on", return_value=False) as mock_flag:
        prefer_reader_term(_rows(*IDS), reader_id="reader")
    mock_flag.assert_called_once_with("rag_term_preference", "reader")


def test_the_affinity_rpc_is_a_shadow_read():
    """Read-only, so under db_user_scope=shadow it is compared, not recorded
    as a write."""
    from db.connection import SHADOW_READ_RPCS

    assert "chunk_term_affinity" in SHADOW_READ_RPCS
