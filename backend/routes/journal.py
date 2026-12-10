"""The Sapling Journal, public: the /news articles on the landing site.

Mounted at `/api/journal` with the service role (`_SVC` in main.py:
`journal_articles` is service-only); no session, like careers and the
newsletter. The logic lives in services/journal/ (#118).

* ``GET /``        ``{"articles": [...]}``: published articles, newest first
* ``GET /{slug}``  one published article, else 404

The wire shape is the frontend's `JournalArticle` (models/journal.py).
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request

from routes._errors import domain_status
from services import abuse_limits, journal
from services.http_cache import cached_json, conditional
from services.request_limits import enforce_abuse_limit, public_route_limit

router = APIRouter()

# PUBLIC, unlike services/http_cache.py's always-`private` rule: that rule is
# for user-scoped, app-decrypted data. These two routes serve the same
# published, non-user content to everyone (no session, nothing encrypted), so
# a shared cache / CDN may hold them: a minute in the browser, five at the edge.
PUBLIC_CACHE_CONTROL = "public, max-age=60, s-maxage=300"

_STATUS = {
    journal.ArticleNotFound: 404,
    journal.InvalidArticle: 422,
    journal.JournalUnavailable: 503,
}


def _http(exc: journal.JournalError) -> HTTPException:
    return HTTPException(status_code=domain_status(exc, _STATUS), detail=exc.detail)


def _limit(request: Request) -> None:
    # Public: per client address when it is a public one, else a shared ceiling
    # (request_limits.public_route_limit).
    enforce_abuse_limit(*public_route_limit(
        request, abuse_limits.JOURNAL_READ, abuse_limits.JOURNAL_READ_SHARED,
    ))


@router.get("")
def list_articles(request: Request):
    _limit(request)
    try:
        payload, etag = journal.list_articles()
    except journal.JournalError as exc:
        raise _http(exc) from exc
    return conditional(request, etag, PUBLIC_CACHE_CONTROL) or cached_json(
        payload, etag, PUBLIC_CACHE_CONTROL,
    )


@router.get("/{slug}")
def get_article(slug: str, request: Request):
    _limit(request)
    try:
        article, etag = journal.get_article(slug)
    except journal.JournalError as exc:
        raise _http(exc) from exc
    return conditional(request, etag, PUBLIC_CACHE_CONTROL) or cached_json(
        article, etag, PUBLIC_CACHE_CONTROL,
    )
