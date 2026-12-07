#!/usr/bin/env python3
"""
Layer 0 ingestion: bu_catalog_fall_2026.json -> course_chunks table.

Reads the scraped BU catalog JSON, builds one chunk per course
(title + description + prerequisites), embeds with Gemini
text-embedding-004, and upserts into course_chunks.

Run from repo root:
    python backend/scripts/ingest_catalog.py

Resume-safe: already-ingested chunks are skipped via upsert on_conflict=id.
"""

import argparse
import hashlib
import json
import os
import sys
import time
from pathlib import Path

from dotenv import load_dotenv
from google import genai
from google.genai import types as genai_types

# ── Bootstrap paths ────────────────────────────────────────────────────────────
load_dotenv(Path(__file__).parent.parent / ".env")
sys.path.insert(0, str(Path(__file__).parent.parent))

from db.connection import table  # noqa: E402
from services.encryption import bind, encrypt_if_present  # noqa: E402
from services.encryption_canary import abort_unless_key_verified  # noqa: E402

# ── Config ─────────────────────────────────────────────────────────────────────

# The catalog's semester tag: `--semester-tag`, else CATALOG_SEMESTER_TAG, else
# "fall_2026" (the default, so existing chunk rows and the file read are unchanged).
DEFAULT_SEMESTER_TAG = "fall_2026"
EMBED_MODEL   = "gemini-embedding-001"
SEMESTER_TAG  = os.getenv("CATALOG_SEMESTER_TAG", "").strip() or DEFAULT_SEMESTER_TAG
CATALOG_FILE  = Path(__file__).parent.parent / "data" / f"bu_catalog_{SEMESTER_TAG}.json"
BATCH_SIZE    = 50    # courses per Supabase upsert batch
EMBED_BATCH   = 100   # texts per Gemini embed_content call
RATE_DELAY    = 3.0   # 100 texts / 3s = ~2,000 texts/min (limit is 3,000/min)

# Deliberately NOT gated on agents/_providers.model_mode() (#439): this is an
# offline ops CLI, run by hand against a real Gemini key — it is never imported
# on the request path and never runs under the E2E function seam, and catalog
# ingestion is meaningless without real embeddings. What #413 does fix here:
# the client used to be built at module import with api_key=os.getenv(..., ""),
# and genai.Client(api_key="") raises a bare ValueError at construction — so a
# keyless invocation died on an opaque import error. Build lazily and fail
# fast with an actionable message instead.
_gemini: genai.Client | None = None


def _get_gemini() -> genai.Client:
    global _gemini
    if _gemini is None:
        api_key = os.getenv("GEMINI_API_KEY")
        if not api_key:
            sys.exit(
                "GEMINI_API_KEY is not set. ingest_catalog.py embeds with the real "
                "Gemini API and has no offline mode — set the key in backend/.env "
                "(or the environment) and re-run."
            )
        _gemini = genai.Client(api_key=api_key)
    return _gemini


# ── Helpers ────────────────────────────────────────────────────────────────────

def build_chunk_text(course: dict) -> str:
    """Assemble the text that gets embedded for a catalog course."""
    parts = [
        f"Course: {course['course_code']} - {course['title']}",
        f"School: {course['school'].upper()}",
    ]
    if course.get("credits"):
        parts.append(f"Credits: {course['credits']}")
    if course.get("description"):
        parts.append(f"Description: {course['description']}")
    if course.get("prerequisites"):
        parts.append(f"Prerequisites: {course['prerequisites']}")
    if course.get("instructors"):
        parts.append(f"Instructor(s): {', '.join(course['instructors'])}")
    if course.get("semester_offered"):
        parts.append(f"Offered: {', '.join(course['semester_offered'])}")
    return "\n".join(parts)


def chunk_id(course_id: str, chunk_text: str) -> str:
    """Stable SHA-256 ID — same input always produces the same ID (dedup key)."""
    raw = f"{course_id}::{chunk_text}"
    return hashlib.sha256(raw.encode()).hexdigest()


def embed_batch(texts: list[str]) -> list[list[float]]:
    """Embed up to EMBED_BATCH texts in one Gemini call, truncated to 768-dim."""
    response = _get_gemini().models.embed_content(
        model=EMBED_MODEL,
        contents=texts,
        config=genai_types.EmbedContentConfig(
            output_dimensionality=768,
            task_type="RETRIEVAL_DOCUMENT",
        ),
    )
    return [list(e.values) for e in response.embeddings]


# ── Main ───────────────────────────────────────────────────────────────────────

SECOND_TAG_REFUSAL = (
    "The catalog already holds rows under another semester tag. Chunk ids hash "
    "the course code plus its text and nothing is ever deleted, so every course "
    "whose text changed would end up with two catalog chunks (the old term's and "
    "this one's), and the tutor and the quiz would read both. Clear the stale "
    "rows first, or pass --allow-second-tag to ingest anyway."
)


def other_tag_present(tag: str) -> bool:
    """True when a catalog chunk is stored under a semester tag other than
    ``tag``: the state in which an ingest leaves duplicates behind."""
    rows = table("course_chunks").select(
        "id", filters={"category": "eq.catalog", "semester": f"neq.{tag}"}, limit=1,
    )
    return bool(rows)


def main() -> None:
    global SEMESTER_TAG, CATALOG_FILE
    parser = argparse.ArgumentParser(description="Embed and upsert the BU catalog chunks.")
    parser.add_argument(
        "--semester-tag",
        default=SEMESTER_TAG,
        help="catalog semester tag; reads data/bu_catalog_<tag>.json (default: %(default)s)",
    )
    parser.add_argument(
        "--allow-second-tag",
        action="store_true",
        help="ingest although the catalog holds rows under another tag (leaves two "
             "catalog chunks for every course whose text changed)",
    )
    args = parser.parse_args()
    SEMESTER_TAG = args.semester_tag
    CATALOG_FILE = CATALOG_FILE.with_name(f"bu_catalog_{SEMESTER_TAG}.json")
    # Abort unless ENCRYPTION_KEY opens this database's key canary
    # (services/encryption_canary.py): a wrong key writes unreadable rows.
    # Before the (billable) embedding pass, not just before the upsert.
    abort_unless_key_verified("scripts.ingest_catalog")
    # Also before the embedding pass: refusing after it would bill for nothing.
    if not args.allow_second_tag and other_tag_present(SEMESTER_TAG):
        sys.exit(SECOND_TAG_REFUSAL)
    with open(CATALOG_FILE, encoding="utf-8") as f:
        catalog: list[dict] = json.load(f)

    print(f"Loaded {len(catalog):,} courses from {CATALOG_FILE.name}")

    # Build chunk records
    records: list[dict] = []
    for course in catalog:
        course_id  = course["course_code"]   # e.g. "CAS CS 330"
        chunk_text = build_chunk_text(course)
        cid        = chunk_id(course_id, chunk_text)
        records.append({
            "id":          cid,
            "course_id":   course_id,
            "doc_id":      None,
            "uploader_id": None,
            "chunk_index": 0,
            "chunk_text":  chunk_text,
            "chunk_hash":  cid,
            "embedding":   None,  # filled in below
            "category":    "catalog",
            "semester":    SEMESTER_TAG,
            "section_id":  None,
            "school":      course.get("school", ""),
        })

    print(f"Built {len(records):,} chunk records — embedding now...")

    # Embed in batches of EMBED_BATCH
    texts = [r["chunk_text"] for r in records]
    embeddings: list[list[float]] = []

    for i in range(0, len(texts), EMBED_BATCH):
        batch = texts[i : i + EMBED_BATCH]
        try:
            vecs = embed_batch(batch)
            embeddings.extend(vecs)
        except Exception as exc:
            exc_str = str(exc)
            # Parse retryDelay from Gemini 429 response if present
            import re as _re
            m = _re.search(r'retryDelay.*?(\d+)s', exc_str)
            wait = int(m.group(1)) + 5 if m else 35
            print(f"  Embed error at [{i}:{i+EMBED_BATCH}]: retrying in {wait}s")
            time.sleep(wait)
            try:
                vecs = embed_batch(batch)
                embeddings.extend(vecs)
            except Exception as exc2:
                print(f"  FAILED [{i}:{i+EMBED_BATCH}]: {exc2} — inserting without embedding")
                embeddings.extend([None] * len(batch))

        done = min(i + EMBED_BATCH, len(texts))
        print(f"  embedded {done:,}/{len(texts):,}", flush=True)
        time.sleep(RATE_DELAY)

    # Attach embeddings to records
    for rec, vec in zip(records, embeddings, strict=True):
        rec["embedding"] = vec

    # ADR 0025 / #484: encrypt AFTER embedding (the embed pass above reads
    # `r["chunk_text"]`) and after the ids were computed on the plaintext.
    # Catalog rows are public BU course text with nothing to protect; they are
    # encrypted anyway so the invariant is "chunk_text is ALWAYS ciphertext",
    # which the `ciphertext` e2e oracle can assert. A per-category rule cannot
    # be asserted, and `decrypt_if_present` returns the raw value on failure —
    # in a mixed table that makes a genuine decrypt failure indistinguishable
    # from a legitimately-plaintext row.
    for rec in records:
        rec["chunk_text"] = encrypt_if_present(
            rec["chunk_text"], bind=bind("course_chunks", "chunk_text", rec["id"]))

    # Upsert to Supabase in batches of BATCH_SIZE
    print("\nUpserting to course_chunks...")
    db = table("course_chunks")
    inserted = 0

    for i in range(0, len(records), BATCH_SIZE):
        batch = records[i : i + BATCH_SIZE]
        try:
            db.upsert(batch, on_conflict="id")
            inserted += len(batch)
            print(f"  upserted {inserted:,}/{len(records):,}", flush=True)
        except Exception as exc:
            print(f"  Upsert error at [{i}:{i+BATCH_SIZE}]: {exc}")

    print(f"\nDone: {inserted:,} chunks upserted to course_chunks.")


if __name__ == "__main__":
    main()
