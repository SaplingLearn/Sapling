"""Per-school, per-term course-offerings sync.

One job per file, all of it free of network and database access at import:

- ``sources``   which registrar feed serves a school (by school slug), and the
                small interface every feed adapter implements.
- ``bu``        Boston University's public class search (the adapter does the
                HTTP; nothing runs until it is asked for data).
- ``normalize`` one raw feed class -> one normalized section record (pure).
- ``plan``      normalized sections + what the database already holds -> the
                rows to insert and update (pure; never deletes).

The CLI that scrapes a term to a file and imports that file is
``scripts/sync_offerings.py``; it is the only caller that touches the database.
"""
from services.offerings_sync.normalize import (
    course_code_for,
    is_well_formed_code,
    normalize_class,
    recode_sections,
)
from services.offerings_sync.plan import Plan, apply_plan_to_rows, build_plan
from services.offerings_sync.sources import (
    SOURCES,
    OfferingsSource,
    SourceRefusedError,
    TermNotPublishedError,
    UnknownSchoolError,
    get_source,
    term_from_id,
)

__all__ = [
    "SOURCES",
    "OfferingsSource",
    "Plan",
    "SourceRefusedError",
    "TermNotPublishedError",
    "UnknownSchoolError",
    "apply_plan_to_rows",
    "build_plan",
    "course_code_for",
    "get_source",
    "is_well_formed_code",
    "normalize_class",
    "recode_sections",
    "term_from_id",
]
