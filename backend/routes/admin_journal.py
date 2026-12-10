"""The Sapling Journal, admin: every article, drafts included, and the writes.

Mounted at `/api/admin/journal` (admin_service_route: `journal_articles` is
service-only), before the generic admin router. Every endpoint also calls
`require_admin`; the writes need the step-up (`require_admin_recent`), since
they change the public site. Each write is audited (services/journal/admin.py).

* ``GET    /``        ``{"articles": [...]}``: every article, newest first,
                      each with ``published`` / ``createdAt`` / ``updatedAt``
* ``PUT    /{slug}``  create or replace (body: models/journal.py
                      ``JournalArticleWrite``) -> ``{"article": ...}``
* ``DELETE /{slug}``  -> ``{"deleted": slug}``; 404 when there is none
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, Response

from models.journal import JournalArticleWrite
from routes._errors import domain_status
from services import journal
from services.auth_guard import get_session_user_id, require_admin, require_admin_recent

router = APIRouter()

_STATUS = {
    journal.ArticleNotFound: 404,
    journal.InvalidArticle: 422,
    journal.JournalUnavailable: 503,
}


def _http(exc: journal.JournalError) -> HTTPException:
    return HTTPException(status_code=domain_status(exc, _STATUS), detail=exc.detail)


@router.get("")
def list_articles(request: Request, response: Response):
    require_admin(request)
    response.headers["Cache-Control"] = "private"
    return journal.list_all()


@router.put("/{slug}")
def put_article(slug: str, body: JournalArticleWrite, request: Request):
    require_admin_recent(request)
    actor = get_session_user_id(request)
    try:
        return journal.upsert_article(slug, body, actor=actor)
    except journal.JournalError as exc:
        raise _http(exc) from exc


@router.delete("/{slug}")
def delete_article(slug: str, request: Request):
    require_admin_recent(request)
    actor = get_session_user_id(request)
    try:
        return journal.delete_article(slug, actor=actor)
    except journal.JournalError as exc:
        raise _http(exc) from exc
