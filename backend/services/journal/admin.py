"""The admin's journal: every article (drafts included), upsert by slug and
delete, each write audited (`services/admin_audit.py`).

The body is validated by the route (`models/journal.py::JournalArticleWrite`);
this module checks what the body cannot: the path's slug, and that a slug in
the body matches it.
"""
from __future__ import annotations

from typing import Any

from models.journal import JournalArticleWrite
from services.admin_audit import log_admin_action
from services.journal import store
from services.journal.errors import ArticleNotFound, InvalidArticle


def admin_view(row: dict) -> dict[str, Any]:
    return {
        **store.to_wire(row),
        "published": bool(row.get("published")),
        "createdAt": row.get("created_at"),
        "updatedAt": row.get("updated_at"),
    }


def list_all() -> dict:
    """``{"articles": [...]}``: every article, drafts included, newest first."""
    return {"articles": [admin_view(r) for r in store.read_all()]}


def upsert_article(slug: str, article: JournalArticleWrite, *, actor: str) -> dict:
    """Create or replace the article at `slug`; returns it as the admin list
    shows it."""
    if not store.is_slug(slug):
        raise InvalidArticle("A slug is lowercase words joined by hyphens (e.g. teachback-is-live).")
    if article.slug is not None and article.slug != slug:
        raise InvalidArticle("The slug in the body does not match the path.")
    before = store.read_one(slug)
    row = store.save_row(store.to_row(slug, article))
    log_admin_action(
        actor_id=actor, action="journal.upsert", target_type="journal_article", target_id=slug,
        payload={
            "created": before is None,
            "published_before": None if before is None else bool(before.get("published")),
            "published": article.published,
        },
    )
    return {"article": admin_view(row)}


def delete_article(slug: str, *, actor: str) -> dict:
    """Delete the article at `slug`; ArticleNotFound when there is none."""
    if not store.is_slug(slug):
        raise ArticleNotFound("Article not found")
    deleted = store.remove_row(slug)
    if not deleted:
        raise ArticleNotFound("Article not found")
    log_admin_action(
        actor_id=actor, action="journal.delete", target_type="journal_article", target_id=slug,
        payload={"published": bool(deleted[0].get("published"))},
    )
    return {"deleted": slug}
