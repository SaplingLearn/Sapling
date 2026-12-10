"""
backend/services/journal/ — the Sapling Journal (the /news articles on the
landing site), stored in `journal_articles`
(`db/migrations/20261210040046_journal_articles.sql`). ``routes/journal.py``
(public) and ``routes/admin_journal.py`` (admin) are the HTTP surface.

- ``store``: the only reader and writer of the table, and the row <-> wire
  mapping (`category` -> `cat`, `published_at` -> `publishedAt`).
- ``public``: ``list_articles`` / ``get_article``, published articles only,
  each with an ETag from the rows' change keys.
- ``admin``: ``list_all`` (drafts included), ``upsert_article``,
  ``delete_article``; each write is audited.
- ``errors``: domain errors the routes map to HTTP statuses.

The wire shape is ``models/journal.py``, the twin of
``frontend/src/lib/landing/journalArticles.ts``.
"""
from __future__ import annotations

from services.journal.admin import delete_article, list_all, upsert_article
from services.journal.errors import (
    ArticleNotFound,
    InvalidArticle,
    JournalError,
    JournalUnavailable,
)
from services.journal.public import get_article, list_articles

__all__ = [
    "ArticleNotFound",
    "InvalidArticle",
    "JournalError",
    "JournalUnavailable",
    "delete_article",
    "get_article",
    "list_all",
    "list_articles",
    "upsert_article",
]
