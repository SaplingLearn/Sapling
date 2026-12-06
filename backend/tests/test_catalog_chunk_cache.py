"""The BU-catalog blurb cache (#98, the #598 shape applied to the catalog read).

``services/tutor/course.py::_get_catalog_chunk`` is read on EVERY tutor turn
(``services/tutor/run.py::_prepare_chat_run``, which every start-session, chat,
action and SSE turn goes through) and on every quiz generate
(``services/quiz/grounding.py::_course_material``), always for the same handful
of course codes, and always against the one partition of ``course_chunks`` that
no request-path writer may touch.

Two halves here, and the second is the load-bearing one:

1. the cache behaves (hit, miss, negative caching, TTL, failure, size bound);
2. the INVALIDATION STORY still holds. The cache has no same-process mutator to
   hook, which is a claim about the repo, not a wish: a static pin re-derives
   the set of modules that write ``course_chunks`` from source, and a runtime
   pin holds the guard that keeps the catalog partition out of the request
   path. A new writer fails these until someone decides whether it needs
   ``clear_catalog_chunk_cache()``.
"""
from __future__ import annotations

import ast
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from services.encryption import bind, encrypt
from services.tutor import course as tutor_course
from services.tutor.course import (
    CATALOG_CHUNK_CACHE_MAX,
    _get_catalog_chunk,
    clear_catalog_chunk_cache,
)

BACKEND = Path(__file__).resolve().parents[1]


def _rows_for(text: str, chunk_id: str = "cat-1") -> list[dict]:
    """One catalog row, sealed the way the store holds it."""
    row = {"id": chunk_id}
    row["chunk_text"] = encrypt(text, bind=bind("course_chunks", "chunk_text", row))
    return [row]


class _CountingStore:
    """A `table()` stand-in that counts the selects it serves."""

    def __init__(self, rows_by_code: dict[str, list[dict]] | None = None, *, raises=None):
        self.rows_by_code = rows_by_code or {}
        self.raises = raises
        self.selects: list[str] = []

    def __call__(self, name):
        assert name == "course_chunks", name
        handle = MagicMock()

        def _select(_cols, *, filters, **_kw):
            code = filters["course_id"].removeprefix("eq.")
            assert filters["category"] == "eq.catalog"
            self.selects.append(code)
            if self.raises is not None:
                raise self.raises
            # A fresh copy per call: the real PostgREST answer is new dicts,
            # and the decrypt loop mutates the rows it is handed.
            return [dict(r) for r in self.rows_by_code.get(code, [])]

        handle.select.side_effect = _select
        return handle

    @property
    def count(self) -> int:
        return len(self.selects)


# ── 1. the cache behaves ────────────────────────────────────────────────────


def test_a_repeated_read_of_one_course_code_hits_the_store_once():
    """The point of the change: a tutor turn and a quiz generate for the same
    course stop paying a round trip each."""
    store = _CountingStore({"CAS CS 330": _rows_for("CS 330. Prerequisites: CS 112.")})
    with patch.object(tutor_course, "table", store):
        first = _get_catalog_chunk("CAS CS 330")
        rest = [_get_catalog_chunk("CAS CS 330") for _ in range(9)]

    assert first == "CS 330. Prerequisites: CS 112."
    assert rest == [first] * 9
    assert store.count == 1, "10 turns for one course must be 1 read, not 10"


def test_each_distinct_course_code_is_read_once():
    """The key is the course code, so two courses do not share an entry."""
    store = _CountingStore({
        "CAS CS 330": _rows_for("CS 330 blurb", "cat-330"),
        "CAS CS 112": _rows_for("CS 112 blurb", "cat-112"),
    })
    with patch.object(tutor_course, "table", store):
        assert _get_catalog_chunk("CAS CS 330") == "CS 330 blurb"
        assert _get_catalog_chunk("CAS CS 112") == "CS 112 blurb"
        assert _get_catalog_chunk("CAS CS 330") == "CS 330 blurb"
        assert _get_catalog_chunk("CAS CS 112") == "CS 112 blurb"

    assert sorted(store.selects) == ["CAS CS 112", "CAS CS 330"]


def test_a_course_that_is_not_in_the_catalog_is_cached_too():
    """"Not in the catalog" is a real fact about the catalog, and it is the
    common case for a course outside BU's listing — the case that would
    otherwise pay a round trip on every single turn forever."""
    store = _CountingStore({})
    with patch.object(tutor_course, "table", store):
        assert _get_catalog_chunk("XX YY 999") == ""
        assert _get_catalog_chunk("XX YY 999") == ""
        assert _get_catalog_chunk("XX YY 999") == ""

    assert store.count == 1


def test_an_empty_course_code_never_touches_the_store():
    store = _CountingStore({})
    with patch.object(tutor_course, "table", store):
        assert _get_catalog_chunk("") == ""
    assert store.count == 0


def test_a_failed_read_answers_empty_and_is_not_cached():
    """A transient PostgREST failure must never pin an empty catalog onto a
    course for the whole TTL — that would silently strip the course
    description out of every prompt for ten minutes."""
    failing = _CountingStore({}, raises=RuntimeError("PostgREST 503"))
    with patch.object(tutor_course, "table", failing):
        assert _get_catalog_chunk("CAS CS 330") == ""
        assert _get_catalog_chunk("CAS CS 330") == ""
    assert failing.count == 2, "a failure must be retried, not cached"

    healthy = _CountingStore({"CAS CS 330": _rows_for("CS 330 blurb")})
    with patch.object(tutor_course, "table", healthy):
        assert _get_catalog_chunk("CAS CS 330") == "CS 330 blurb"
    assert healthy.count == 1


def test_the_entry_expires_so_a_long_lived_worker_converges_after_an_ingest():
    """The whole reason this is a TTL cache and not an `lru_cache`: the only
    writer is an offline CLI in another process, so nothing can clear this one
    — the clock has to."""
    store = _CountingStore({"CAS CS 330": _rows_for("old blurb")})
    clock = [1000.0]
    with (
        patch.object(tutor_course.time, "monotonic", lambda: clock[0]),
        patch.object(tutor_course, "table", store),
    ):
        assert _get_catalog_chunk("CAS CS 330") == "old blurb"
        clock[0] += tutor_course.CATALOG_CHUNK_TTL_S / 2
        assert _get_catalog_chunk("CAS CS 330") == "old blurb"
        assert store.count == 1, "still inside the TTL"

        # The ingest ran in its own process; this worker knows nothing of it.
        store.rows_by_code["CAS CS 330"] = _rows_for("re-ingested blurb", "cat-2")
        clock[0] += tutor_course.CATALOG_CHUNK_TTL_S + 1
        assert _get_catalog_chunk("CAS CS 330") == "re-ingested blurb"
        assert store.count == 2


def test_the_ttl_is_bounded_and_jittered_below_its_nominal_value():
    """Jittered so a fleet does not all refetch the same code at the same
    instant, and bounded so staleness has a stated ceiling."""
    assert 0 < tutor_course.CATALOG_CHUNK_TTL_S <= 3600
    store = _CountingStore({"CAS CS 330": _rows_for("blurb")})
    with (
        patch.object(tutor_course.time, "monotonic", lambda: 500.0),
        patch.object(tutor_course, "table", store),
    ):
        _get_catalog_chunk("CAS CS 330")
    expires_at, _ = tutor_course._catalog_cache["CAS CS 330"]
    ttl = expires_at - 500.0
    assert 0 < ttl <= tutor_course.CATALOG_CHUNK_TTL_S
    assert ttl >= tutor_course.CATALOG_CHUNK_TTL_S * (1 - tutor_course._TTL_JITTER)


def test_clear_drops_the_cache():
    store = _CountingStore({"CAS CS 330": _rows_for("blurb")})
    with patch.object(tutor_course, "table", store):
        assert _get_catalog_chunk("CAS CS 330") == "blurb"
        clear_catalog_chunk_cache()
        assert _get_catalog_chunk("CAS CS 330") == "blurb"
    assert store.count == 2


def test_a_clear_during_an_in_flight_read_discards_that_reads_result():
    """The generation guard. Without it a read that started before a clear
    would file its pre-clear answer after it, re-poisoning the cache the clear
    just emptied."""
    store = _CountingStore({"CAS CS 330": _rows_for("stale blurb")})

    def _clear_mid_read(code):
        clear_catalog_chunk_cache()
        return "stale blurb"

    with patch.object(tutor_course, "_read_catalog_chunk", side_effect=_clear_mid_read):
        assert _get_catalog_chunk("CAS CS 330") == "stale blurb"
    assert "CAS CS 330" not in tutor_course._catalog_cache

    with patch.object(tutor_course, "table", store):
        assert _get_catalog_chunk("CAS CS 330") == "stale blurb"
    assert store.count == 1, "the clear must have left nothing behind"


def test_the_cache_holds_its_size_bound():
    """One process must not accumulate BU's whole ~8.7k-course catalog."""
    codes = [f"CAS CS {i}" for i in range(CATALOG_CHUNK_CACHE_MAX + 50)]
    store = _CountingStore({c: _rows_for(f"{c} blurb", f"cat-{i}") for i, c in enumerate(codes)})
    with patch.object(tutor_course, "table", store):
        for code in codes:
            _get_catalog_chunk(code)
    assert len(tutor_course._catalog_cache) <= CATALOG_CHUNK_CACHE_MAX
    # The most recent codes are the ones kept (LRU, newest last).
    assert codes[-1] in tutor_course._catalog_cache
    assert codes[0] not in tutor_course._catalog_cache


# ── 2. what is cached, and that it cannot be a per-reader value ─────────────


def test_the_cached_value_is_the_decrypted_text_not_the_ciphertext():
    """Deliberate (and stated in the docstring): the saved work is the AES-GCM
    open of up to 5 chunks as well as the round trip. Safe because the value
    is public BU course-catalog text, which this very read already injects
    verbatim into the prompt of every student who asks about the course."""
    plaintext = "CS 330. Prerequisites: CS 112."
    store = _CountingStore({"CAS CS 330": _rows_for(plaintext)})
    with patch.object(tutor_course, "table", store):
        assert _get_catalog_chunk("CAS CS 330") == plaintext

    _, cached = tutor_course._catalog_cache["CAS CS 330"]
    assert cached == plaintext
    assert not cached.startswith("enc"), "a ciphertext would have to be re-opened per turn"


def test_the_read_names_no_reader_so_the_course_code_is_a_complete_key():
    """The privacy question. Caching a PER-READER value under a course key
    would be a leak, so the filters are pinned: course code + the catalog
    partition, and nothing about who asked. The row set is reader-independent
    in the database too — catalog rows are `visibility='shared'` with no
    `course_chunk_sources`, so `course_chunks_select_readable`'s
    `app_auth.chunk_in_reader_school` arm short-circuits true for ANY reader,
    and they carry no `uploader_id` and no contributor row, so no per-student
    arm of that policy is involved at all."""
    seen: list[dict] = []

    def _table(name):
        handle = MagicMock()

        def _select(_cols, *, filters, **_kw):
            seen.append(filters)
            return []

        handle.select.side_effect = _select
        return handle

    with patch.object(tutor_course, "table", _table):
        _get_catalog_chunk("CAS CS 330")

    assert seen == [{"course_id": "eq.CAS CS 330", "category": "eq.catalog"}]
    for key in ("user_id", "uploader_id", "visibility", "school"):
        assert key not in seen[0], f"{key} would make this a per-reader value"


def test_two_different_readers_share_one_entry():
    """Follows from the above, asserted directly: the second reader is served
    the first reader's fill, which is only correct because the value does not
    depend on who asked."""
    store = _CountingStore({"CAS CS 330": _rows_for("public BU blurb")})
    with patch.object(tutor_course, "table", store):
        # No reader is threaded into this read at all — there is no argument
        # for one — so "another student asks" is simply the next call.
        assert _get_catalog_chunk("CAS CS 330") == "public BU blurb"
        assert _get_catalog_chunk("CAS CS 330") == "public BU blurb"
    assert store.count == 1


def test_caching_preserves_the_prerequisites_and_longest_chunk_choice():
    """The behaviour test_chunk_text_encryption.py pins, re-checked through the
    cache: a hit must return what the first (uncached) call chose, not the
    first row or a ciphertext-length winner."""
    short_with_prereq = "CS 330. Prerequisites: CS 112."
    long_without = "CS 330. " + ("Algorithms and data structures. " * 20)
    rows = []
    for i, text in enumerate((long_without, short_with_prereq)):
        rows.extend(_rows_for(text, f"cat-{i}"))
    store = _CountingStore({"CAS CS 330": rows})
    with patch.object(tutor_course, "table", store):
        assert _get_catalog_chunk("CAS CS 330") == short_with_prereq
        assert _get_catalog_chunk("CAS CS 330") == short_with_prereq
    assert store.count == 1


# ── 3. the invalidation story: no in-process mutator of the catalog ─────────

#: Every module under services/, routes/ or worker/ that WRITES `course_chunks`,
#: with why it cannot touch the `category='catalog'` partition. This is the
#: cache's invalidation story stated as a pin: with no in-process writer of the
#: catalog, a TTL is the whole story, and a new entry here has to be reviewed
#: for whether it needs `clear_catalog_chunk_cache()`.
CATALOG_SAFE_CHUNK_WRITERS: dict[str, str] = {
    "services/rag_service.py":
        "index_document_chunks raises on category='catalog' (pinned below)",
    "services/chunk_visibility.py":
        "its candidate read filters category=neq.catalog, and catalog rows have "
        "no contributor row for the resync to walk",
    "services/account_purge.py":
        "its course_chunks delete carries category=neq.catalog",
    "services/account_wipe.py":
        "drops r['category'] == 'catalog' before deleting, and reads private "
        "rows only (the catalog is shared)",
}

_WRITE_VERBS = {"insert", "upsert", "update", "delete"}


def _modules_writing_course_chunks() -> set[str]:
    """Re-derive, by AST, the application modules that write `course_chunks`.

    Two shapes, because the repo uses both: a `table("course_chunks")` handle
    with a write verb called on it (directly or through a local name it was
    bound to), and a shared helper that takes the table NAME and writes it
    (`account_wipe._delete_keys("course_chunks", ...)`).
    """
    found: set[str] = set()
    for root in ("services", "routes", "worker"):
        for path in sorted((BACKEND / root).rglob("*.py")):
            tree = ast.parse(path.read_text())
            handles: set[str] = set()
            # `db = table("course_chunks")` — remember the local name.
            for node in ast.walk(tree):
                if isinstance(node, ast.Assign) and _is_chunks_table(node.value):
                    for target in node.targets:
                        if isinstance(target, ast.Name):
                            handles.add(target.id)
            for node in ast.walk(tree):
                if not isinstance(node, ast.Call):
                    continue
                func = node.func
                name = func.attr if isinstance(func, ast.Attribute) else getattr(func, "id", "")
                if isinstance(func, ast.Attribute) and name in _WRITE_VERBS:
                    obj = func.value
                    if _is_chunks_table(obj) or (isinstance(obj, ast.Name) and obj.id in handles):
                        found.add(str(path.relative_to(BACKEND)))
                        continue
                # A helper named for a write, handed the table name.
                if any(verb in name for verb in _WRITE_VERBS) and any(
                    isinstance(a, ast.Constant) and a.value == "course_chunks" for a in node.args
                ):
                    found.add(str(path.relative_to(BACKEND)))
    return found


def _is_chunks_table(node: ast.AST) -> bool:
    return (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Name)
        and node.func.id == "table"
        and len(node.args) == 1
        and isinstance(node.args[0], ast.Constant)
        and node.args[0].value == "course_chunks"
    )


def test_no_unreviewed_in_process_writer_of_course_chunks():
    """The cache's invalidation story, enforced. If this fails, a new module
    writes `course_chunks` in the serving process: check whether it can reach
    `category='catalog'`, and if it can, make it call
    `services.tutor.course.clear_catalog_chunk_cache()` — then list it here."""
    found = _modules_writing_course_chunks()
    expected = set(CATALOG_SAFE_CHUNK_WRITERS)
    assert found == expected, (
        f"new course_chunks writer(s): {sorted(found - expected)}; "
        f"gone: {sorted(expected - found)}"
    )


def test_the_request_path_cannot_write_the_catalog_partition():
    """The guard the pin above leans on, at runtime rather than by comment:
    the one request-path writer of `course_chunks` refuses the partition."""
    from services.rag_service import index_document_chunks

    with pytest.raises(ValueError, match="catalog"):
        index_document_chunks(
            "CAS CS 330", "d1", "u1", ["some document text"],
            visibility="shared", category="catalog",
        )


def test_the_only_catalog_writer_is_an_offline_cli_no_module_imports():
    """Why a restart-only cache would have been defensible but a TTL is better:
    `scripts/ingest_catalog.py` genuinely cannot run in a serving process (it
    is `__main__`-guarded and nothing imports it), so no clear hook there could
    ever reach a worker — which is exactly why the clock has to."""
    source = (BACKEND / "scripts" / "ingest_catalog.py").read_text()
    assert '__name__ == "__main__"' in source

    importers: list[str] = []
    for root in ("services", "routes", "worker", "agents", "db", "models"):
        base = BACKEND / root
        if not base.exists():
            continue
        for path in sorted(base.rglob("*.py")):
            tree = ast.parse(path.read_text())
            for node in ast.walk(tree):
                names: list[str] = []
                if isinstance(node, ast.Import):
                    names = [a.name for a in node.names]
                elif isinstance(node, ast.ImportFrom):
                    names = [node.module or ""]
                if any("ingest_catalog" in n for n in names):
                    importers.append(str(path.relative_to(BACKEND)))
    assert importers == [], f"ingest_catalog is imported in-process by {importers}"


def test_conftest_clears_the_catalog_cache_between_tests():
    """#98 requires the autouse `_clear_lru_caches` fixture to reset this, or
    one test's mocked catalog leaks into the next. Pinned because the
    registration is one easily-lost line in a much-edited file."""
    conftest = (BACKEND / "tests" / "conftest.py").read_text()
    assert conftest.count("clear_catalog_chunk_cache()") == 2, (
        "expected the clear in both halves of _clear_lru_caches (setup + teardown)"
    )


def test_the_autouse_fixture_actually_left_an_empty_cache():
    """The pin above reads source; this one observes the effect. Any earlier
    test in this file filled the cache, so an empty one here means the fixture
    ran."""
    assert tutor_course._catalog_cache == {}
