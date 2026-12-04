"""Which registrar feed serves a school, and what every feed adapter offers.

A school is named by its ``schools.slug``. Adding a school is one adapter
module plus one line in ``SOURCES``; nothing else in the sync is per school.
"""
from __future__ import annotations

import re
from collections.abc import Iterable, Iterator
from typing import Protocol

from services.offerings_sync.bu import BuClassSearch
from services.offerings_sync.errors import (
    SourceRefusedError,
    TermNotPublishedError,
    UnknownSchoolError,
)

__all__ = [
    "SOURCES",
    "OfferingsSource",
    "SourceRefusedError",
    "TermNotPublishedError",
    "UnknownSchoolError",
    "get_source",
    "term_from_id",
]


class OfferingsSource(Protocol):
    """A registrar feed for one school."""

    #: Written to ``course_offerings.source`` on every row the feed owns.
    name: str

    def resolve_term(self, term_row: dict) -> str:
        """Our ``terms`` row (``label`` is what is read) -> the feed's own code
        for that term. Raises ``TermNotPublishedError`` when the feed does not
        list it."""
        ...

    def iter_sections(
        self, term_code: str, subjects: Iterable[str] | None = None
    ) -> Iterator[dict]:
        """Every active section of the term as a normalized record
        (``normalize.normalize_class``), optionally for some subjects only."""
        ...


#: school slug -> adapter class. Constructing one opens no connection.
SOURCES: dict[str, type] = {
    "boston-university": BuClassSearch,
}


def get_source(school_slug: str, **kwargs) -> OfferingsSource:
    """The feed adapter for a school slug; unknown slugs name the known ones."""
    cls = SOURCES.get((school_slug or "").strip().lower())
    if cls is None:
        raise UnknownSchoolError(
            f"No offerings source for school {school_slug!r}. "
            f"Supported: {', '.join(sorted(SOURCES)) or '(none)'}."
        )
    return cls(**kwargs)


_TERM_ID_RE = re.compile(r"^(spring|summer|fall|winter)-(\d{4})$")


def term_from_id(term: str) -> dict:
    """A term id ("spring-2027") or label ("Spring 2027") -> a minimal term row.

    Lets the scrape step name its term without a database. Only the shape is
    derived here; whether the feed has the term is ``resolve_term``'s answer.
    """
    text = " ".join((term or "").replace("_", "-").split())
    m = _TERM_ID_RE.match(text.lower().replace(" ", "-"))
    if not m:
        raise ValueError(
            f"Cannot read {term!r} as a term. Use an id like 'spring-2027' "
            "or a label like 'Spring 2027'."
        )
    season, year = m.group(1), int(m.group(2))
    return {
        "id": f"{season}-{year}",
        "term": season,
        "year": year,
        "label": f"{season.capitalize()} {year}",
    }
