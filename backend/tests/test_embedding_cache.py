"""The embedding cache (#1087 step 4): identical chunk text is embedded once.

`services/embedding_cache.py` reads and writes the `embedding_cache` rows;
`services/rag_service.py::_embed_records` decides when (flag
`embedding_cache`, real model mode) and treats every cache failure as a miss.
"""
from __future__ import annotations

import json
from unittest.mock import MagicMock, patch

import pytest

from services import embedding_cache

DIM = 768
MODEL = "gemini-embedding-001"
TASK = "RETRIEVAL_DOCUMENT"


def _vec(seed: float) -> list[float]:
    return [seed] * DIM


class _FakeCache:
    """`table("embedding_cache")` over a dict, speaking PostgREST's filter
    strings and returning vectors as PostgREST does (their text form)."""

    def __init__(self) -> None:
        self.rows: dict[tuple, list[float]] = {}
        self.selects = 0
        self.upserts: list[dict] = []
        self.fail_select = False
        self.fail_upsert = False

    def put(self, text: str, vec, *, model=MODEL, dim=DIM, task=TASK) -> None:
        self.rows[(embedding_cache.text_sha256(text), model, dim, task)] = vec

    def table(self, name: str):
        assert name == "embedding_cache"
        handle = MagicMock()
        handle.select.side_effect = self._select
        handle.upsert.side_effect = self._upsert
        return handle

    def _select(self, cols, filters):
        self.selects += 1
        if self.fail_select:
            raise RuntimeError("PostgREST 503")
        assert cols == "text_sha256,embedding"
        wanted = {h.strip('"') for h in filters["text_sha256"][len("in.("):-1].split(",")}
        model = filters["model"].removeprefix("eq.")
        dim = int(filters["output_dim"].removeprefix("eq."))
        task = filters["task_type"].removeprefix("eq.")
        return [
            {"text_sha256": k[0], "embedding": json.dumps(v)}
            for k, v in self.rows.items()
            if k[0] in wanted and k[1:] == (model, dim, task)
        ]

    def _upsert(self, rows, on_conflict, ignore_duplicates=False):
        if self.fail_upsert:
            raise RuntimeError("PostgREST 503")
        assert on_conflict == "text_sha256,model,output_dim,task_type"
        assert ignore_duplicates is True
        for row in rows:
            assert set(row) == {"text_sha256", "model", "output_dim", "task_type", "embedding"}
            self.upserts.append(row)
            key = (row["text_sha256"], row["model"], row["output_dim"], row["task_type"])
            self.rows.setdefault(key, row["embedding"])
        return []


@pytest.fixture
def cache(monkeypatch):
    monkeypatch.setenv("SAPLING_MODEL_MODE", "real")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("SAPLING_FLAG_EMBEDDING_CACHE", "on")
    fake = _FakeCache()
    monkeypatch.setattr(embedding_cache, "table", fake.table)
    return fake


@pytest.fixture
def embed():
    """`_embed_documents_batch`, answering each text with its own vector."""
    with patch("services.rag_service._embed_documents_batch") as mock:
        mock.side_effect = lambda texts: [_vec(float(len(t))) for t in texts]
        yield mock


def _index(chunks, *, course="CAS CS 330", visibility="shared"):
    """Index `chunks`; the upserted course_chunks rows, in payload order."""
    from services.rag_service import index_document_chunks_detailed

    with patch("services.rag_service.table") as chunks_table, \
         patch("services.rag_service.record_contributors"), \
         patch("services.rag_service._reconcile_if_consent_changed"):
        chunks_table.return_value.upsert.return_value = []
        result = index_document_chunks_detailed(
            course, "doc-1", "user-1", chunks, visibility=visibility, category="lecture_notes",
        )
        upserts = chunks_table.return_value.upsert.call_args_list
    rows = upserts[0].args[0] if upserts else []
    return result, rows


def _embedded_texts(embed_mock) -> list[str]:
    return [t for call in embed_mock.call_args_list for t in call.args[0]]


def test_text_sha256_is_the_plaintext_hash():
    import hashlib

    assert embedding_cache.text_sha256("é") == hashlib.sha256("é".encode()).hexdigest()


def test_hits_skip_the_embed_call(cache, embed):
    cache.put("alpha text", _vec(0.5))
    cache.put("beta text", _vec(0.25))

    result, rows = _index(["alpha text", "beta text"])

    embed.assert_not_called()
    assert result.upserted == result.total == 2
    assert [r["embedding"] for r in rows] == [_vec(0.5), _vec(0.25)]
    assert cache.upserts == []  # nothing new to store


def test_misses_are_embedded_and_written_back(cache, embed):
    result, rows = _index(["gamma", "delta!"])

    assert _embedded_texts(embed) == ["gamma", "delta!"]
    assert result.upserted == 2
    stored = {(r["text_sha256"], r["model"], r["output_dim"], r["task_type"]): r["embedding"]
              for r in cache.upserts}
    assert stored == {
        (embedding_cache.text_sha256("gamma"), MODEL, DIM, TASK): _vec(5.0),
        (embedding_cache.text_sha256("delta!"), MODEL, DIM, TASK): _vec(6.0),
    }
    # The cache row never carries the text, plain or sealed.
    assert all("gamma" not in json.dumps(r) for r in cache.upserts)
    # A second course with the same text is now a hit: no embed call.
    embed.reset_mock()
    _, rows2 = _index(["gamma", "delta!"], course="CAS CS 111")
    embed.assert_not_called()
    assert [r["embedding"] for r in rows2] == [_vec(5.0), _vec(6.0)]


def test_a_mixed_batch_keeps_each_vector_on_its_own_chunk(cache, embed):
    cache.put("hit one", _vec(0.1))
    cache.put("hit two", _vec(0.2))
    chunks = ["miss a", "hit one", "miss bb", "hit two", "miss ccc"]

    result, rows = _index(chunks)

    assert _embedded_texts(embed) == ["miss a", "miss bb", "miss ccc"]
    assert result.upserted == 5
    assert [r["chunk_index"] for r in rows] == [0, 1, 2, 3, 4]
    assert [r["embedding"] for r in rows] == [
        _vec(6.0), _vec(0.1), _vec(7.0), _vec(0.2), _vec(8.0)]
    assert {r["text_sha256"] for r in cache.upserts} == {
        embedding_cache.text_sha256(t) for t in ("miss a", "miss bb", "miss ccc")}


def test_a_failed_cache_read_falls_back_to_embedding_everything(cache, embed, caplog):
    cache.put("alpha text", _vec(0.5))
    cache.fail_select = True

    with caplog.at_level("WARNING", logger="services.rag_service"):
        result, rows = _index(["alpha text", "beta text"])

    assert _embedded_texts(embed) == ["alpha text", "beta text"]
    assert result.upserted == 2 and result.embed_error is None
    assert any("embedding cache read failed" in r.getMessage() for r in caplog.records)
    # The log names the error class only, never chunk text.
    assert not any("alpha text" in r.getMessage() for r in caplog.records)


def test_a_failed_cache_write_does_not_fail_indexing(cache, embed):
    cache.fail_upsert = True

    result, rows = _index(["gamma"])

    assert result.upserted == 1 and result.embed_error is None
    assert rows[0]["embedding"] == _vec(5.0)


def test_a_failed_embed_writes_nothing_to_the_cache(cache, embed):
    embed.side_effect = Exception("API error")

    result, _ = _index(["gamma"])

    assert result.upserted == 0 and result.embed_error == "Exception"
    assert cache.upserts == []


def test_flag_off_is_untouched(cache, embed, monkeypatch):
    monkeypatch.setenv("SAPLING_FLAG_EMBEDDING_CACHE", "off")
    cache.put("alpha text", _vec(0.5))

    result, rows = _index(["alpha text"])

    assert cache.selects == 0 and cache.upserts == []
    assert _embedded_texts(embed) == ["alpha text"]
    assert rows[0]["embedding"] == _vec(10.0)


def test_function_mode_never_reads_the_cache_or_the_flag(cache, monkeypatch):
    # The real embed path, so the #439 seam answers as it does in function mode.
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    cache.put("alpha text", _vec(0.5))
    with patch("services.rag_service.flag_on") as flag:
        result, rows = _index(["alpha text"])

    flag.assert_not_called()
    assert cache.selects == 0 and cache.upserts == []
    # Exactly today's function-mode outcome: nothing indexed, seam reported.
    assert rows == [] and result.embedding_disabled is True


@pytest.mark.parametrize("model,dim,task", [
    ("text-embedding-004", DIM, TASK),        # another model
    (MODEL, 1536, TASK),                      # another dimension
    (MODEL, DIM, "RETRIEVAL_QUERY"),          # a query vector, not a document one
])
def test_another_model_dimension_or_task_never_hits(cache, embed, model, dim, task):
    cache.put("alpha text", _vec(0.5), model=model, dim=dim, task=task)

    _, rows = _index(["alpha text"])

    assert _embedded_texts(embed) == ["alpha text"]
    assert rows[0]["embedding"] == _vec(10.0)


def test_a_cached_vector_of_the_wrong_length_is_a_miss(cache, embed):
    cache.put("alpha text", [0.5] * 3)

    _, rows = _index(["alpha text"])

    assert _embedded_texts(embed) == ["alpha text"]
    assert rows[0]["embedding"] == _vec(10.0)


def test_a_private_pass_reads_the_cache_but_never_writes_it(cache, embed):
    cache.put("shared slide", _vec(0.5))

    result, rows = _index(["shared slide", "my own answer"], visibility="private")

    assert _embedded_texts(embed) == ["my own answer"]
    assert [r["embedding"] for r in rows] == [_vec(0.5), _vec(13.0)]
    assert cache.upserts == []


def test_hits_index_while_the_breaker_refuses_the_misses(cache, embed):
    from services.rag_service import EmbeddingUnavailable

    cache.put("alpha text", _vec(0.5))
    embed.side_effect = EmbeddingUnavailable("open", reason="failures")

    result, rows = _index(["alpha text", "beta text"])

    assert result.embedding_unavailable is True
    assert result.upserted == 1 and result.total == 2
    assert [r["embedding"] for r in rows] == [_vec(0.5)]
    assert cache.upserts == []


def test_lookup_batches_and_dedupes_its_reads(cache):
    keys = [embedding_cache.text_sha256(str(i)) for i in range(250)]
    embedding_cache.lookup(keys + keys[:10], model=MODEL, output_dim=DIM, task_type=TASK)
    assert cache.selects == 3
