"""Tests for scripts.dedupe_course_chunks.plan_migration — the pure
regrouping logic of the one-time content-hash id migration."""
from services.rag_service import chunk_id


def _row(rid, course, text, embedding=None, doc="doc-1"):
    return {
        "id": rid,
        "course_id": course,
        "doc_id": doc,
        "uploader_id": "user-1",
        "chunk_index": 0,
        "chunk_text": text,
        "chunk_hash": rid,
        "embedding": embedding,
        "category": "document",
        "semester": "current",
        "section_id": None,
        "school": "",
    }


def test_duplicate_rows_collapse_to_one_content_hash_row():
    """Two legacy rows with identical text in the same course become one
    upsert under the content-hash id and two deletes of the legacy ids."""
    from scripts.dedupe_course_chunks import plan_migration

    rows = [
        _row("legacy-a", "CAS CS 330", "memoization basics", embedding="[0.1,0.2]"),
        _row("legacy-b", "CAS CS 330", "memoization basics", doc="doc-2"),
    ]
    upserts, deletes = plan_migration(rows)

    new_id = chunk_id("CAS CS 330", "memoization basics")
    assert [u["id"] for u in upserts] == [new_id]
    assert upserts[0]["chunk_hash"] == new_id
    assert sorted(deletes) == ["legacy-a", "legacy-b"]


def test_winner_is_a_row_that_already_has_an_embedding():
    """The surviving row must reuse an existing embedding rather than
    leaving the merged chunk unembedded."""
    from scripts.dedupe_course_chunks import plan_migration

    rows = [
        _row("legacy-a", "CAS CS 330", "graph traversal", embedding=None),
        _row("legacy-b", "CAS CS 330", "graph traversal", embedding="[0.3,0.4]", doc="doc-2"),
    ]
    upserts, _ = plan_migration(rows)

    assert upserts[0]["embedding"] == "[0.3,0.4]"
    assert upserts[0]["doc_id"] == "doc-2"


def test_rows_already_on_content_hash_ids_are_untouched():
    """Idempotency: a second run over already-migrated data plans no writes."""
    from scripts.dedupe_course_chunks import plan_migration

    cid = chunk_id("CAS CS 330", "sorting algorithms")
    rows = [_row(cid, "CAS CS 330", "sorting algorithms", embedding="[0.5]")]
    upserts, deletes = plan_migration(rows)

    assert upserts == []
    assert deletes == []


def test_same_text_across_courses_stays_separate():
    from scripts.dedupe_course_chunks import plan_migration

    rows = [
        _row("legacy-a", "CAS CS 330", "big-O notation"),
        _row("legacy-b", "CAS CS 111", "big-O notation"),
    ]
    upserts, deletes = plan_migration(rows)

    assert len(upserts) == 2
    assert len({u["id"] for u in upserts}) == 2
    assert sorted(deletes) == ["legacy-a", "legacy-b"]


# ── fetch_document_rows: paging to the END (#599) ────────────────────────────


class _PagedTable:
    """`table()` stand-in that pages, with the Content-Range count switchable.

    `count=0` is what `select_with_count` reports whenever the header is
    missing or unparseable (a PostgREST bump, a proxy that strips it, a
    dropped `Prefer: count=exact`) — the input that made the old
    `offset >= total` terminator end the read on its first lap.
    """

    def __init__(self, rows, count=None):
        self.rows = rows
        self.count = count
        self.calls: list[tuple] = []

    def select_with_count(self, columns="*", filters=None, order=None, limit=None, offset=None):
        self.calls.append((limit, offset, order))
        rows = [r for r in self.rows if r.get("category") != "catalog"
                and r.get("visibility") == "shared"]
        rows.sort(key=lambda r: r["id"])
        total = len(rows) if self.count is None else self.count
        window = rows[(offset or 0):]
        if limit is not None:
            window = window[:limit]
        return window, total


def _shared(rid, text="chunk"):
    return {**_row(rid, "CAS CS 330", text), "visibility": "shared"}


def _fetch(monkeypatch, store):
    import scripts.dedupe_course_chunks as script

    monkeypatch.setattr(script, "table", lambda name: store)
    monkeypatch.setattr(script, "PAGE_SIZE", 2)  # read at call time
    return script.fetch_document_rows()


def test_a_full_page_is_not_the_end_when_the_count_header_is_missing(monkeypatch):
    """THE #599 regression. With `total = 0` the old loop returned after one
    read HOLDING A FULL PAGE, so the script planned a confident migration over
    an arbitrary first page and silently left every later duplicate in place —
    while printing a total that looked like the whole table."""
    store = _PagedTable([_shared(f"legacy-{i}", f"text {i}") for i in range(5)], count=0)
    rows = _fetch(monkeypatch, store)

    assert [r["id"] for r in rows] == [f"legacy-{i}" for i in range(5)]
    assert len(store.calls) == 3  # 2 + 2 + 1: only the SHORT page ends the read


def test_paging_uses_the_primary_key_order(monkeypatch):
    """Offset paging needs a total order or a page boundary can repeat or drop
    rows; `id` is the primary key, so it is already total."""
    store = _PagedTable([_shared(f"legacy-{i}") for i in range(3)], count=0)
    _fetch(monkeypatch, store)

    assert {order for _limit, _offset, order in store.calls} == {"id.asc"}


def test_catalog_and_private_rows_stay_out_of_the_scan(monkeypatch):
    """The filters survived the move to page_all: catalog rows have their own
    id scheme, and re-deriving a private row's id would publish it (#629)."""
    store = _PagedTable([
        _shared("legacy-a", "shared text"),
        {**_row("cat-1", "CAS CS 330", "catalog text"), "category": "catalog",
         "visibility": "shared"},
        {**_row("priv-1", "CAS CS 330", "private text"), "visibility": "private"},
    ], count=0)
    rows = _fetch(monkeypatch, store)

    assert [r["id"] for r in rows] == ["legacy-a"]
