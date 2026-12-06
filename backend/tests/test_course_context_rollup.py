"""#595: the class-aggregate rollup's four defects, each pinned here.

`services/course_context_service.py::update_course_context` is the single
write chokepoint for `offering_concept_stats` / `offering_summary`:

* F1 — a refresh that cannot publish must UNPUBLISH, and a concept that drops
  out of the refresh must lose its row. The second half is the privacy one:
  withdrawing consent (#72) only takes a student's data out of the aggregate
  for rows the rebuild still writes.
* F2 — a transient `quiz_context` read or decrypt failure must not publish
  `[]` over the previous refresh's real misconception arrays.
* F4 — a legacy non-list under a list-shaped `context_json` key must be
  skipped, not iterated character by character into the class aggregate.
* F11/F12 — one chunked `quiz_context` read and one batch upsert per refresh,
  not one of each per concept.
"""

from __future__ import annotations

from collections import Counter
from unittest.mock import MagicMock, patch

import pytest

from services import course_context_service as ccs

OFFERING = "off-1"
COURSE = "abstract-cs101"


class _Fakes:
    """The table handles one `update_course_context` run touched."""

    def __init__(self):
        self.calls: Counter[str] = Counter()
        self.quiz_filters: list[str] = []
        self.stats = MagicMock()
        self.summary = MagicMock()
        self.summary.select.return_value = []
        self.nodes = MagicMock()
        self.quiz = MagicMock()

    @property
    def upsert_batches(self) -> list[list]:
        return [c[0][0] for c in self.stats.upsert.call_args_list]

    @property
    def upserted_rows(self) -> dict:
        return {
            row["concept_name"]: row
            for batch in self.upsert_batches for row in batch
        }

    def stats_deletes(self) -> list[dict]:
        return [c[0][0] for c in self.stats.delete.call_args_list]


def _run(
    node_rows: list,
    *,
    quiz_rows: list | None = None,
    quiz_error: bool = False,
    settings_rows: list | None = None,
    stored_concepts: list | None = None,
    enrolled: list | None = None,
    resolves_to_course: bool = True,
) -> _Fakes:
    """Run `update_course_context(OFFERING)` against fake tables."""
    f = _Fakes()
    f.nodes.select.return_value = node_rows
    # The roster and the node read page (#595/F1): both feed the set
    # `_prune_dropped_concepts` deletes against, so a silent truncation there
    # would delete live class aggregates. page_all unpacks (rows, total) and
    # takes a short page as the end.
    f.nodes.select_with_count.return_value = (node_rows, 0)
    f.stats.select_with_count.return_value = (
        [{"concept_name": c} for c in (stored_concepts or [])], 0,
    )
    users = enrolled if enrolled is not None else sorted(
        {n["user_id"] for n in node_rows}) or ["u1"]

    def _quiz_select(_cols, filters=None, **_kw):
        f.calls["quiz_context.select"] += 1
        f.quiz_filters.append((filters or {}).get("concept_node_id", ""))
        if quiz_error:
            raise RuntimeError("PostgREST 503")
        return quiz_rows or []

    f.quiz.select.side_effect = _quiz_select

    def _table(name):
        f.calls[name] += 1
        if name == "graph_nodes":
            return f.nodes
        if name == "quiz_context":
            return f.quiz
        if name == "offering_concept_stats":
            return f.stats
        if name == "offering_summary":
            return f.summary
        m = MagicMock()
        if name == "enrollments":
            rows = [{"user_id": u} for u in users]
            m.select.return_value = rows
            m.select_with_count.return_value = (rows, 0)
        elif name == "user_settings":
            m.select.return_value = settings_rows or []
        elif name == "course_offerings":
            m.select.return_value = (
                [{"course_id": COURSE}] if resolves_to_course else []
            )
        elif name == "courses":
            m.select.return_value = [
                {"course_code": "CS101", "course_name": "Intro CS"}]
        else:
            m.select.return_value = []
        return m

    with patch.object(ccs, "table", side_effect=_table), \
            patch("services.academics.table", side_effect=_table), \
            patch.object(ccs, "_generate_summary_with_gemini", return_value="s"):
        ccs.update_course_context(OFFERING)
    return f


def _node(nid: str, user: str, concept: str) -> dict:
    return {"id": nid, "concept_name": concept, "mastery_score": 0.4,
            "mastery_tier": "learning", "user_id": user}


def _ctx(nid: str, user: str, **context) -> dict:
    return {"user_id": user, "concept_node_id": nid, "context_json": context}


# ── F1: a refresh that publishes nothing must unpublish what stands ──────────


def test_a_concept_nobody_holds_any_more_loses_its_row():
    """The privacy case: the only student who had "Pointers" opted out, so the
    rebuild never writes that concept — and its row, with their mastery and
    whatever was published for it, has to go."""
    f = _run(
        [_node("n1", "u1", "Loops")],
        settings_rows=[{"user_id": "u2", "share_class_context": False}],
        enrolled=["u1", "u2"],
        stored_concepts=["Loops", "Pointers"],
    )
    assert set(f.upserted_rows) == {"Loops"}
    assert f.stats_deletes() == [
        {"offering_id": f"eq.{OFFERING}", "concept_name": 'in.("Pointers")'},
    ]


def test_nothing_is_deleted_when_every_stored_concept_is_still_live():
    f = _run([_node("n1", "u1", "Loops")], stored_concepts=["Loops"])
    assert f.stats.delete.call_args_list == []


def test_concept_names_are_quoted_for_the_prune_filter():
    """Concept names are students' graph text: a bare comma or paren would
    reshape the filter into a different query."""
    f = _run([_node("n1", "u1", "Loops")],
             stored_concepts=["Ethics, Law (and) Society"])
    assert f.stats_deletes()[0]["concept_name"] == 'in.("Ethics, Law (and) Society")'


def test_no_graph_nodes_unpublishes_instead_of_leaving_the_last_refresh():
    """F1: this used to be a bare `return`, so the previous refresh's
    aggregates kept being served after the last node was gone."""
    f = _run([])
    assert f.stats.delete.call_args_list == [
        (({"offering_id": f"eq.{OFFERING}"},),)]
    assert f.summary.delete.call_args_list == [
        (({"offering_id": f"eq.{OFFERING}"},),)]
    assert f.stats.upsert.call_args_list == []
    assert f.summary.upsert.call_args_list == []


def test_an_offering_that_resolves_to_no_course_unpublishes():
    f = _run([_node("n1", "u1", "Loops")], resolves_to_course=False)
    assert f.stats_deletes() == [{"offering_id": f"eq.{OFFERING}"}]
    assert f.stats.upsert.call_args_list == []


def test_an_unpublish_drops_the_cached_read():
    ccs._cache["off-1"] = (float("inf"), {"course_summary": {"summary_text": "old"}})
    _run([])
    assert "off-1" not in ccs._cache


# ── F2: a failed read must not overwrite good arrays with [] ─────────────────

_ARRAY_KEYS = ("common_misconceptions", "prerequisite_gaps", "min_mistake_contributors")


def test_a_failed_quiz_context_read_leaves_the_stored_arrays_alone():
    """The upsert is a merge-duplicates UPDATE, so omitting the three keys
    keeps whatever the last successful refresh published."""
    f = _run([_node("n1", "u1", "Loops")], quiz_error=True)
    row = f.upserted_rows["Loops"]
    for key in _ARRAY_KEYS:
        assert key not in row
    # The mastery half of the refresh is still published.
    assert row["student_count"] == 1
    assert row["avg_mastery_score"] == pytest.approx(0.4)


def test_a_decrypt_failure_leaves_the_stored_arrays_alone():
    with patch.object(ccs, "decrypt_json_column", side_effect=RuntimeError("kid")):
        f = _run([_node("n1", "u1", "Loops")],
                 quiz_rows=[_ctx("n1", "u1", common_mistakes=["Off-by-one"])])
    row = f.upserted_rows["Loops"]
    for key in _ARRAY_KEYS:
        assert key not in row


def test_a_degraded_refresh_is_counted_not_just_logged():
    with patch.object(ccs, "log_event") as log:
        _run([_node("n1", "u1", "Loops")], quiz_error=True)
    assert log.call_count == 1
    assert log.call_args[0][0] == "course_context.quiz_context_degraded"
    assert log.call_args.kwargs["payload"]["concepts_without_arrays"] == 1


def test_a_genuinely_empty_quiz_context_still_publishes_empty_arrays():
    """The other half of F2: "nobody wrote any notes" is a FACT, and writing
    it is how an opt-out purge reaches the arrays. Only a failed read is
    allowed to leave them standing."""
    f = _run([_node("n1", "u1", "Loops")], quiz_rows=[])
    row = f.upserted_rows["Loops"]
    assert row["common_misconceptions"] == []
    assert row["prerequisite_gaps"] == []
    assert row["min_mistake_contributors"] == ccs.MIN_MISTAKE_CONTRIBUTORS


def test_one_unreadable_concept_does_not_hold_back_the_others():
    """A chunk-level read failure cannot be attributed to one concept, so every
    row is written without arrays — but a per-row decrypt failure is: here the
    failure is global, so both batches must still carry their mastery data."""
    f = _run([_node("n1", "u1", "Loops"), _node("n2", "u1", "Recursion")],
             quiz_error=True)
    assert set(f.upserted_rows) == {"Loops", "Recursion"}


# ── F4: legacy shapes under a list-shaped key ────────────────────────────────


def test_a_string_under_common_mistakes_is_not_sprayed_character_by_character():
    rows = [_ctx(f"n{i}", f"u{i}", common_mistakes="off-by-one") for i in (1, 2, 3)]
    f = _run([_node(f"n{i}", f"u{i}", "Loops") for i in (1, 2, 3)], quiz_rows=rows)
    assert f.upserted_rows["Loops"]["common_misconceptions"] == []


def test_a_dict_under_weak_areas_does_not_contribute_its_keys():
    rows = [_ctx(f"n{i}", f"u{i}", weak_areas={"recursion": 3}) for i in (1, 2, 3)]
    f = _run([_node(f"n{i}", f"u{i}", "Loops") for i in (1, 2, 3)], quiz_rows=rows)
    assert f.upserted_rows["Loops"]["prerequisite_gaps"] == []


def test_a_whole_legacy_row_stored_as_a_bare_string_does_not_raise():
    """A plaintext `context_json` is not a value the decrypt seam can open, so
    it lands on the F2 path: the row is published without its arrays (the
    stored ones stand) rather than taking the refresh down with a TypeError."""
    rows = [{"user_id": "u1", "concept_node_id": "n1",
             "context_json": "free-form notes"}]
    f = _run([_node("n1", "u1", "Loops")], quiz_rows=rows)  # must not raise
    row = f.upserted_rows["Loops"]
    assert row["student_count"] == 1
    for key in _ARRAY_KEYS:
        assert key not in row


def test_a_decrypted_value_of_the_wrong_shape_is_skipped():
    """`context_json` that opens to something other than an object has no
    keys to read: skipped, and counted as a legacy shape."""
    rows = [_ctx("n1", "u1", common_mistakes=["Off-by-one"])]
    with patch.object(ccs, "decrypt_json_column", return_value=["Off-by-one"]):
        f = _run([_node("n1", "u1", "Loops")], quiz_rows=rows)
    assert f.upserted_rows["Loops"]["common_misconceptions"] == []


def test_legacy_rows_do_not_block_their_well_formed_neighbours():
    rows = [
        _ctx("n1", "u1", common_mistakes="off-by-one"),
        _ctx("n2", "u2", common_mistakes=["Off-by-one"]),
        _ctx("n3", "u3", common_mistakes=["off-by-one."]),
        _ctx("n4", "u4", common_mistakes=["OFF-BY-ONE"]),
    ]
    f = _run([_node(f"n{i}", f"u{i}", "Loops") for i in (1, 2, 3, 4)], quiz_rows=rows)
    # u2/u3/u4 clear the floor on their own; u1's legacy value simply did not vote.
    assert f.upserted_rows["Loops"]["common_misconceptions"] == ["Off-by-one"]


def test_a_legacy_shape_is_logged_not_swallowed(caplog):
    rows = [_ctx("n1", "u1", common_mistakes="off-by-one")]
    with caplog.at_level("WARNING", logger="services.course_context_service"):
        _run([_node("n1", "u1", "Loops")], quiz_rows=rows)
    assert any("legacy-shaped" in r.getMessage() for r in caplog.records)


# ── F11/F12: one read, one write ─────────────────────────────────────────────


def _many_concepts(n: int) -> tuple[list, list]:
    nodes, ctx = [], []
    for i in range(n):
        for u in ("u1", "u2", "u3"):
            nid = f"n{i}-{u}"
            nodes.append(_node(nid, u, f"Concept {i}"))
            ctx.append(_ctx(nid, u, common_mistakes=["Off-by-one"]))
    return nodes, ctx


def test_one_quiz_context_read_and_one_upsert_for_every_concept():
    nodes, ctx = _many_concepts(12)
    f = _run(nodes, quiz_rows=ctx)
    # 36 node ids, 80 per chunk: one read. Was one read PER CONCEPT (12).
    assert f.calls["quiz_context.select"] == 1
    # One merge-duplicates POST carrying all 12 rows. Was one POST per concept.
    assert f.stats.upsert.call_count == 1
    assert len(f.upsert_batches[0]) == 12
    assert f.upsert_batches[0][0]["offering_id"] == OFFERING


def test_the_single_read_covers_every_concepts_nodes():
    nodes, ctx = _many_concepts(3)
    f = _run(nodes, quiz_rows=ctx)
    sent = f.quiz_filters[0]
    for n in nodes:
        assert f'"{n["id"]}"' in sent


def test_the_read_still_chunks_past_the_node_batch_size():
    """Correctness is not traded for the batching: a class with more nodes than
    one `in.(…)` list should hold still pages through them."""
    nodes = [_node(f"n{i}", f"u{i}", f"Concept {i}") for i in range(ccs._NODE_BATCH + 5)]
    f = _run(nodes)
    assert f.calls["quiz_context.select"] == 2


def test_aggregation_is_unchanged_by_the_batching():
    """Per-concept grouping survives the one-read-for-all-concepts change: a
    mistake three students share on one concept must not leak onto another."""
    nodes = [_node(f"a{i}", f"u{i}", "Loops") for i in (1, 2, 3)]
    nodes += [_node("b1", "u1", "Recursion")]
    ctx = [_ctx(f"a{i}", f"u{i}", common_mistakes=["Off-by-one"]) for i in (1, 2, 3)]
    ctx += [_ctx("b1", "u1", common_mistakes=["Base case"])]
    f = _run(nodes, quiz_rows=ctx)
    assert f.upserted_rows["Loops"]["common_misconceptions"] == ["Off-by-one"]
    assert f.upserted_rows["Recursion"]["common_misconceptions"] == []


# ── The node read pages, because the prune deletes against it ────────────────


def test_a_course_past_max_rows_keeps_the_concepts_beyond_the_cap():
    """A truncated node read must not cost the class its published stats.

    PostgREST answers 206 Partial Content at `max_rows`, which is a 2xx, so an
    unpaged `select()` of a big table comes back silently short
    (`db/connection.py::MAX_ROWS`). `_prune_dropped_concepts` DELETES every
    `offering_concept_stats` row whose concept is absent from this refresh, so
    a short read here does not leave stale rows standing — it deletes the
    aggregates for every concept past the cap. Before #595 truncation cost
    staleness; with the prune it costs data.

    1200 concepts, one node each, with the fake honouring limit/offset the way
    PostgREST does. Every concept must survive, and the read must have taken
    more than one page to get them.
    """
    from db.connection import MAX_ROWS

    nodes = [_node(f"n{i}", "u1", f"Concept {i}") for i in range(1200)]
    assert len(nodes) > MAX_ROWS

    f = _Fakes()
    f.nodes.select.return_value = nodes  # an unpaged read would see all of them
    f.stats.select_with_count.return_value = ([], 0)

    def _paged(_cols, filters=None, order=None, limit=None, offset=0, **_kw):
        window = nodes[offset: offset + (limit or MAX_ROWS)]
        return window, 0  # total=0 is what an unparseable Content-Range reports

    f.nodes.select_with_count.side_effect = _paged

    def _table(name):
        f.calls[name] += 1
        if name == "graph_nodes":
            return f.nodes
        if name == "offering_concept_stats":
            return f.stats
        if name == "offering_summary":
            return f.summary
        m = MagicMock()
        if name == "enrollments":
            m.select.return_value = [{"user_id": "u1"}]
            m.select_with_count.return_value = ([{"user_id": "u1"}], 0)
        elif name == "course_offerings":
            m.select.return_value = [{"course_id": COURSE}]
        elif name == "courses":
            m.select.return_value = [{"course_code": "CS101", "course_name": "Intro"}]
        else:
            m.select.return_value = []
        return m

    with patch.object(ccs, "table", side_effect=_table), \
         patch.object(ccs, "_generate_summary_with_gemini",
                      return_value="summary"), \
         patch("services.academics.table", side_effect=_table):
        ccs.update_course_context(OFFERING)

    assert f.nodes.select_with_count.call_count > 1, "the node read did not page"
    written = {r["concept_name"] for b in f.upsert_batches for r in b}
    assert "Concept 1199" in written, "a concept past max_rows was dropped"
    assert len(written) == 1200
