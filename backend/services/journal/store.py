"""The `journal_articles` table and its wire shape: the only reader and writer
of the table.

The column is `category` and the date is `published_at`; the wire keys are the
frontend's `cat` and `publishedAt` (models/journal.py). Everything else maps
one to one.
"""
from __future__ import annotations

import logging
import re
from typing import Any

from pydantic import ValidationError

from db.connection import page_all, table
from models.journal import SLUG_MAX, SLUG_PATTERN, JournalArticle, JournalArticleWrite

logger = logging.getLogger("journal")

TABLE = "journal_articles"
#: The public read: no bookkeeping columns beyond the ETag's `updated_at`.
PUBLIC_COLUMNS = "slug,tag,category,published_at,art,title,deck,body,updated_at"
ADMIN_COLUMNS = "slug,tag,category,published_at,art,title,deck,body,published,created_at,updated_at"
#: Newest first; the slug breaks a tie so the order is stable.
ORDER = "published_at.desc,slug.asc"

_SLUG_RE = re.compile(SLUG_PATTERN)


def is_slug(value: str) -> bool:
    return len(value) <= SLUG_MAX and bool(_SLUG_RE.match(value))


def to_wire(row: dict) -> dict[str, Any]:
    """A table row as the frontend's `JournalArticle` keys (no validation)."""
    return {
        "slug": row.get("slug"),
        "tag": row.get("tag"),
        "cat": row.get("category"),
        "publishedAt": row.get("published_at"),
        "art": row.get("art"),
        "title": row.get("title"),
        "deck": row.get("deck"),
        "body": row.get("body") or [],
    }


def validated(row: dict) -> dict[str, Any] | None:
    """A row as the public wire shape, validated against the contract; None
    (and a warning) for a row the contract refuses, so one bad row written by
    hand never takes the whole journal down."""
    try:
        return JournalArticle.model_validate(to_wire(row)).model_dump(mode="json")
    except ValidationError as exc:
        logger.warning("journal: article %r fails the contract, not served (%d errors)",
                       row.get("slug"), exc.error_count())
        return None


def to_row(slug: str, article: JournalArticleWrite) -> dict[str, Any]:
    """The admin upsert body as a table row."""
    data = article.model_dump(mode="json")
    return {
        "slug": slug,
        "tag": data["tag"].strip(),
        "category": data["cat"],
        "published_at": data["publishedAt"],
        "art": data["art"],
        "title": data["title"].strip(),
        "deck": data["deck"].strip(),
        "body": data["body"],
        "published": data["published"],
    }


def read_published(slug: str | None = None) -> list[dict]:
    filters = {"published": "is.true"}
    if slug is not None:
        filters["slug"] = f"eq.{slug}"
        return table(TABLE).select(PUBLIC_COLUMNS, filters=filters) or []
    # page_all: a plain select stops at PostgREST's row cap and would drop
    # the oldest posts from the list without an error.
    return list(page_all(table(TABLE), PUBLIC_COLUMNS, filters=filters, order=ORDER))


def read_all() -> list[dict]:
    return list(page_all(table(TABLE), ADMIN_COLUMNS, order=ORDER))


def read_one(slug: str) -> dict | None:
    rows = table(TABLE).select(ADMIN_COLUMNS, filters={"slug": f"eq.{slug}"}) or []
    return rows[0] if rows else None


def save_row(row: dict) -> dict:
    written = table(TABLE).upsert(row, on_conflict="slug") or []
    return written[0] if written else row


def remove_row(slug: str) -> list[dict]:
    return table(TABLE).delete({"slug": f"eq.{slug}"}) or []
