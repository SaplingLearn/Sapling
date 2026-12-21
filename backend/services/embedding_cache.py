"""The embedding cache (#1087 step 4): identical chunk text is embedded once.

`embedding_cache` (migration 20261214234902) maps sha256 of a chunk's
PLAINTEXT, plus the model, output dimension and task type, to the vector the
embeddings API returned for it. It stores no text. `rag_service` decides when
the cache is used (flag `embedding_cache`, real model mode only) and hands its
indexing pass to `embed_through_cache`, which treats every cache failure as a
miss; `lookup` and `store` only read and write rows.

The hash is over the plaintext, never the stored `course_chunks.chunk_text`
ciphertext: AES-GCM draws a fresh nonce per seal, so ciphertext is never a
dedup key (ADR 0025).
"""
from __future__ import annotations

import hashlib
import json
import logging
from collections.abc import Callable
from typing import TypeVar

from db.connection import pg_quote_value, table

logger = logging.getLogger(__name__)
_T = TypeVar("_T")
_TABLE = "embedding_cache"
#: Hashes per lookup request. 64-hex keys keep one GET under ~7 KB of query.
_LOOKUP_BATCH = 100


def text_sha256(text: str) -> str:
    """The cache key of one chunk text: sha256 hex of its UTF-8 plaintext."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _vector(value) -> list[float]:
    # PostgREST returns a VECTOR column as its text form, "[0.1,...]".
    if isinstance(value, str):
        value = json.loads(value)
    return [float(x) for x in value]


def lookup(
    hashes: list[str], *, model: str, output_dim: int, task_type: str
) -> dict[str, list[float]]:
    """The cached vectors for `hashes` under exactly this model, dimension and
    task type, keyed by hash. A row whose vector is not `output_dim` long is
    left out (a miss). Raises on a failed read: the caller falls back."""
    unique = list(dict.fromkeys(hashes))
    found: dict[str, list[float]] = {}
    for i in range(0, len(unique), _LOOKUP_BATCH):
        batch = unique[i : i + _LOOKUP_BATCH]
        rows = table(_TABLE).select(
            "text_sha256,embedding",
            filters={
                "text_sha256": f"in.({','.join(pg_quote_value(h) for h in batch)})",
                "model": f"eq.{model}",
                "output_dim": f"eq.{output_dim}",
                "task_type": f"eq.{task_type}",
            },
        ) or []
        for row in rows:
            key, raw = row.get("text_sha256"), row.get("embedding")
            if not key or raw is None:
                continue
            vec = _vector(raw)
            if len(vec) == output_dim:
                found[key] = vec
    return found


def store(
    vectors: dict[str, list[float]], *, model: str, output_dim: int, task_type: str
) -> None:
    """Insert one row per hash; a row that already exists is left as it is
    (two indexers embedding the same text at once both get the same answer).
    Raises on a failed write: the caller logs and moves on."""
    if not vectors:
        return
    rows = [
        {
            "text_sha256": key,
            "model": model,
            "output_dim": output_dim,
            "task_type": task_type,
            "embedding": vec,
        }
        for key, vec in vectors.items()
    ]
    table(_TABLE).upsert(
        rows, on_conflict="text_sha256,model,output_dim,task_type", ignore_duplicates=True
    )


def embed_through_cache(
    records: list[dict],
    doc_id: str,
    embed: Callable[[list[dict], str], _T],
    *,
    writes: bool,
    model: str,
    output_dim: int,
    task_type: str,
) -> _T:
    """One indexing pass through the cache: fill in the cached vectors, run
    `embed` (rag_service's batch embedder, which sets `embedding` in place)
    on the misses only, then, with `writes`, store what it embedded. Returns
    `embed`'s answer. The cache itself never fails the pass."""
    space = {"model": model, "output_dim": output_dim, "task_type": task_type}
    keys = _fill_from_cache(records, doc_id, space)
    misses = [r for r in records if r["embedding"] is None]
    result = embed(misses, doc_id)
    if writes:
        _store_in_cache(misses, keys, doc_id, space)
    return result


def _fill_from_cache(records: list[dict], doc_id: str, space: dict) -> dict[str, str]:
    """Set `embedding` on every record whose plaintext is cached; the cache
    key of every record, by record id. A failed read is a miss for all of
    them: the pass embeds everything, as with the flag off."""
    keys = {r["id"]: text_sha256(r["chunk_text"]) for r in records}
    try:
        hits = lookup(list(keys.values()), **space)
    except Exception as e:  # noqa: BLE001 - a cache is never a reason to fail indexing
        logger.warning(
            "[RAG] doc %s: embedding cache read failed (%s); embedding every chunk",
            doc_id, type(e).__name__,
        )
        return keys
    for rec in records:
        vec = hits.get(keys[rec["id"]])
        if vec is not None:
            rec["embedding"] = vec
    if hits:
        logger.info("[RAG] doc %s: %s/%s chunk(s) from the embedding cache",
                    doc_id, sum(r["embedding"] is not None for r in records), len(records))
    return keys


def _store_in_cache(
    embedded: list[dict], keys: dict[str, str], doc_id: str, space: dict
) -> None:
    """Write the vectors this pass paid for. Best effort: a failure is logged."""
    vectors = {keys[r["id"]]: r["embedding"] for r in embedded if r["embedding"] is not None}
    if not vectors:
        return
    try:
        store(vectors, **space)
    except Exception as e:  # noqa: BLE001 - a cache is never a reason to fail indexing
        logger.warning("[RAG] doc %s: embedding cache write failed (%s)", doc_id, type(e).__name__)
