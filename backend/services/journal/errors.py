"""
backend/services/journal/errors.py

Domain errors the journal package raises instead of ``HTTPException`` (no
``fastapi`` in a domain package, #118). ``routes/journal.py`` and
``routes/admin_journal.py`` map each class to its status; ``detail`` is the
client-facing message.
"""
from __future__ import annotations


class JournalError(Exception):
    def __init__(self, detail: str):
        super().__init__(detail)
        self.detail = detail


class ArticleNotFound(JournalError):
    """404: no (published, for the public routes) article has this slug."""


class InvalidArticle(JournalError):
    """422: a write the table's CHECKs or the article contract would refuse."""


class JournalUnavailable(JournalError):
    """503: the read failed. Never answered with an empty journal."""
