#!/usr/bin/env python3
"""
One-time dedupe: migrate course_chunks document rows to content-hash ids.

Chunk ids used to be sha256(doc_id::index::text), so the same lecture
slides uploaded by N students stored N copies of every chunk.
services/rag_service.py::chunk_id now scopes ids to
sha256(course_id::document::text); this script rewrites existing rows to
that scheme and collapses duplicates. Catalog rows (category=catalog) use
their own id scheme and are untouched.

PRIVATE rows are untouched too, and that exclusion is not cosmetic (#629).
An opted-out student's chunks live under a per-uploader private id
namespace; re-deriving their ids through the SHARED form would rewrite them
onto the shared id, merge them with the classmates' row, and publish to the
whole class exactly what the opt-out exists to withhold. This script is a
one-shot with documented run instructions, so the filter has to live in the
code rather than in a reader's memory.

For each group of rows sharing chunk_id(course_id, chunk_text), the
winner is the first row (id-ascending) that already has an embedding
(avoids re-embedding); its metadata (doc_id/uploader_id/chunk_index)
carries over. Which legacy row's metadata survives is arbitrary — no
timestamp is consulted — and that is fine: rag_service documents these
columns as non-load-bearing metadata (retrieval reads only course_id +
chunk_text), so the only invariant that matters is keeping an embedding.

Dry-run by default. Run from backend/:
    python scripts/dedupe_course_chunks.py            # preview
    python scripts/dedupe_course_chunks.py --apply    # rewrite rows

Reads .env; for staging run under `dotenv -f .env.staging run -- ...`.
"""
import argparse
import sys
from pathlib import Path

from dotenv import load_dotenv

BASE = Path(__file__).parent.parent
load_dotenv(BASE / ".env")
sys.path.insert(0, str(BASE))

from db.connection import page_all, table  # noqa: E402
from services.encryption import bind, decrypt_if_present, encrypt_if_present  # noqa: E402
from services.encryption_canary import abort_unless_key_verified  # noqa: E402
from services.rag_service import chunk_id  # noqa: E402

PAGE_SIZE = 1000
UPSERT_BATCH = 200
DELETE_BATCH = 50

COLUMNS = (
    "id,course_id,doc_id,uploader_id,chunk_index,chunk_text,chunk_hash,"
    "embedding,category,visibility,semester,section_id,school"
)


def fetch_document_rows() -> list[dict]:
    """Every shared, non-catalog chunk row, paged to the end via ``page_all``.

    Paging is ``db.connection.page_all``'s, not a hand-rolled loop (#599). The
    loop this replaced ended on ``offset >= total``, and ``total`` comes from
    the Content-Range header, which ``select_with_count`` reports as 0 whenever
    the header is missing or unparseable — so lap one ended the read *holding a
    completely full page*, and the script then reported a confident "N document
    rows -> M unique chunks" over an arbitrary first 1000. A short read here is
    worse than a wrong number: the rows it never saw are duplicates it was
    asked to collapse, left behind silently, and a `--apply` run looks like it
    succeeded. ``page_all`` stops only on a SHORT page and trusts ``total``
    only when it is credible.

    ``order="id.asc"`` is already the total order ``page_all`` requires: ``id``
    is the primary key, so no tiebreaker is needed.
    """
    return list(page_all(
        table("course_chunks"),
        COLUMNS,
        # `neq.catalog` rather than `eq.document`: "document rows" is the
        # complement of the catalog namespace, not one literal category —
        # #630 replaces the hardcoded 'document' with the classifier's real
        # category, at which point `eq.document` would quietly stop matching
        # anything. `visibility=eq.shared` is the #629 exclusion explained in
        # the module docstring.
        filters={"category": "neq.catalog", "visibility": "eq.shared"},
        order="id.asc",
        page=PAGE_SIZE,
    ))


def plan_migration(rows: list[dict]) -> tuple[list[dict], list[str]]:
    """Group rows by content-hash id; return (records to upsert, ids to delete)."""
    groups: dict[str, list[dict]] = {}
    for row in rows:
        # DECRYPT first (#484). `chunk_text` is ciphertext in the store, and
        # `chunk_id` is defined over the plaintext — hashing the stored value
        # would derive a different id for every row (AES-GCM draws a fresh nonce
        # per write, so even two identical passages hash differently), which
        # would destroy content-addressing rather than repair it. The row keeps
        # Its ciphertext is bound to its id (AAD, finding M13), so a row that
        # moves to a new id is re-sealed for it below, never copied as is.
        plaintext = decrypt_if_present(
            row["chunk_text"], bind=bind("course_chunks", "chunk_text", row))
        groups.setdefault(chunk_id(row["course_id"], plaintext), []).append(
            {**row, "_plaintext": plaintext})

    upserts: list[dict] = []
    deletes: list[str] = []
    for new_id, members in groups.items():
        winner = next((m for m in members if m.get("embedding")), members[0])
        if winner["id"] != new_id:
            upserts.append({
                **{k: v for k, v in winner.items() if k != "_plaintext"},
                "id": new_id, "chunk_hash": new_id,
                "chunk_text": encrypt_if_present(
                    winner["_plaintext"], bind=bind("course_chunks", "chunk_text", new_id)),
            })
        deletes.extend(m["id"] for m in members if m["id"] != new_id)
    return upserts, deletes


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Collapse duplicate course_chunks rows onto content-hash ids."
    )
    parser.add_argument("--apply", action="store_true", help="Write changes (default: preview).")
    args = parser.parse_args()

    rows = fetch_document_rows()
    upserts, deletes = plan_migration(rows)
    unique = len(rows) - len(deletes)
    print(
        f"{len(rows)} document rows -> {unique} unique chunks "
        f"({len(deletes)} duplicate/legacy-id rows to remove, {len(upserts)} rows to rewrite)."
    )

    if not args.apply:
        print("Dry run — re-run with --apply to write.")
        return

    # Abort unless ENCRYPTION_KEY opens this database's key canary
    # (services/encryption_canary.py): a wrong key writes unreadable rows.
    abort_unless_key_verified("scripts.dedupe_course_chunks")

    # Upsert winners under their new ids first, then delete stale ids, so an
    # interrupted run never leaves a chunk with no surviving row.
    db = table("course_chunks")
    for i in range(0, len(upserts), UPSERT_BATCH):
        db.upsert(upserts[i : i + UPSERT_BATCH], on_conflict="id")
    for i in range(0, len(deletes), DELETE_BATCH):
        batch = deletes[i : i + DELETE_BATCH]
        db.delete(filters={"id": f"in.({','.join(batch)})"})
    print(f"Done: rewrote {len(upserts)} rows, deleted {len(deletes)}.")


if __name__ == "__main__":
    main()
