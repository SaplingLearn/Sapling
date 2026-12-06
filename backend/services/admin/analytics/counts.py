"""
backend/services/admin/analytics/counts.py

One job: decide whether a PostgREST exact count may be reported as a number.

``db/connection.py::select_with_count`` reads the total out of the
Content-Range header and returns ``total = 0`` when that header is missing or
unparseable. Zero is also what a genuinely empty range returns, so the two
opposite answers — "nothing matched" and "the server did not tell us" — arrive
as the same integer. #599 fixed the version of this bug that ends a paging loop
early (``db.connection.page_all`` now owns every full scan); this module fixes
the other half, where the unvouched-for number is handed to a caller as fact.

The precedent is ``services/quiz/grounding.py::_count_course_chunks``, which
hit exactly this and answers ``None`` — "unknown" — rather than a zero it
cannot stand behind, and ``routes/internal_metrics.py``, whose contract is that
"a key the DB cannot answer honestly is omitted ... never zeros".
"""
from __future__ import annotations

import logging

logger = logging.getLogger("sapling.admin_analytics")


def credible_total(
    total: int | None, *, offset: int, got: int, limit: int, where: str,
) -> int | None:
    """The exact count, or ``None`` when the page in hand contradicts it.

    A count and its page come back from ONE request, so they cannot disagree
    about a concurrent write — any disagreement means the count is not a count.
    Two facts the page proves on its own:

    * **A non-empty page is a floor.** Holding ``got`` rows at ``offset``
      proves at least ``offset + got`` rows match, so a smaller ``total`` is
      impossible. ``total = 0`` beside a non-empty page is the missing-header
      case, and the one this exists to catch.
    * **A short page is the end.** Fewer than ``limit`` rows means nothing
      follows, so the count must be exactly ``offset + got``; a larger one
      cannot be reconciled with the rows served and is not reported either.

    An empty page proves only that the range ends at or before ``offset``, so
    ``total`` must be ``<= offset``. That accepts the honest ``total = 0`` of an
    empty range (offset 0) and a caller who paged past the end, and rejects a
    count that claims rows this page should have held.

    ``None`` means unknown, never zero: a consumer renders it as "—" and can
    still page, since a short page marks the end without a total.
    """
    if total is None:
        return None
    if got:
        if total < offset + got or (got < limit and total > offset + got):
            logger.warning(
                "admin_analytics %s: exact count %d cannot hold the page served "
                "(offset=%d rows=%d limit=%d) — reporting the total as unknown",
                where, total, offset, got, limit,
            )
            return None
        return total
    if total > offset:
        logger.warning(
            "admin_analytics %s: exact count %d claims rows past offset=%d but the "
            "page came back empty — reporting the total as unknown",
            where, total, offset,
        )
        return None
    return total
