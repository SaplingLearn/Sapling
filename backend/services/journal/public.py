"""The public journal reads behind GET /api/journal and /api/journal/{slug}:
published articles only, newest first.

Each returns the payload and an ETag made from the rows' change keys (slug +
`updated_at`), so the route can answer a matching If-None-Match with a 304.
A draft never reaches either: the read filters `published` in the database.
"""
from __future__ import annotations

import logging

from services.http_cache import make_etag
from services.journal import store
from services.journal.errors import ArticleNotFound, JournalUnavailable

logger = logging.getLogger("journal")


def _etag(kind: str, rows: list[dict]) -> str:
    return make_etag("journal", kind, *(f"{r.get('slug')}|{r.get('updated_at')}" for r in rows))


def _read(slug: str | None = None) -> list[dict]:
    try:
        return store.read_published(slug)
    except Exception as exc:  # noqa: BLE001 — any read failure is a 503, never an empty journal
        logger.exception("journal: published read failed")
        raise JournalUnavailable("The journal is unavailable right now. Please try again later.") from exc


def list_articles() -> tuple[dict, str]:
    """``({"articles": [...]}, etag)``: every published article, newest first."""
    rows = _read()
    articles = [a for a in (store.validated(r) for r in rows) if a is not None]
    return {"articles": articles}, _etag("list", rows)


def get_article(slug: str) -> tuple[dict, str]:
    """``(article, etag)`` for one published article; ArticleNotFound for a
    draft, a missing slug or one that is not a slug at all."""
    if not store.is_slug(slug):
        raise ArticleNotFound("Article not found")
    rows = _read(slug)
    article = store.validated(rows[0]) if rows else None
    if article is None:
        raise ArticleNotFound("Article not found")
    return article, _etag("one", rows[:1])
