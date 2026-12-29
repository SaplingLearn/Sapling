"""Every source that can fill an account, described one way (docs/design/seed-unification.md §1).

A major pack is a source on every environment; the local demo dataset (the rich copy
plus the study layer) is a source only on a developer's local stack. The admin
Account tools dialog and the local hold screen / Settings reseed card render the same
``SeedSource`` JSON with the same component (``frontend/src/components/seed/``).

Counts are computed from the content, never hardcoded, so a pack edit shows up here.
"""
from __future__ import annotations

from datetime import date, timedelta
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from services.account_seed.schema import MajorPack

LOCAL_DEMO_KEY = "local_demo"
#: "Upcoming" = due within this many days of today (the Study hub's horizon).
UPCOMING_DAYS = 14


def _nonzero(counts: dict[str, int]) -> dict[str, int]:
    return {k: v for k, v in counts.items() if v}


def pack_contents(pack: MajorPack, *, today: date | None = None) -> dict[str, int]:
    """What seeding ``pack`` writes, by the SeedSource ``contents`` keys.

    Kept in step with the seeder by ``tests/test_seed_sources.py``, which compares
    these counts with ``build_rows``' output for every pack.
    """
    from services.account_seed import seeder

    return _nonzero(seeder.pack_contents(pack, today=today))


def _major_source(pack: MajorPack, *, today: date | None) -> dict:
    return {
        "key": pack.key,
        "kind": "major",
        "label": pack.label,
        "blurb": getattr(pack, "blurb", "") or f"A {pack.year.lower()} {pack.label} semester.",
        "courses": [{"code": c.code, "name": c.name} for c in pack.courses],
        "contents": pack_contents(pack, today=today),
        "local_only": False,
    }


def local_demo_source() -> dict:
    """The local demo dataset as a SeedSource. Local only; filled in by the
    local seed (``db/seed_local_rich.py::demo_contents``)."""
    from db import seed_local_rich

    return {
        "key": LOCAL_DEMO_KEY,
        "kind": "demo",
        "label": "Sapling demo",
        "blurb": seed_local_rich.DEMO_BLURB,
        "courses": seed_local_rich.demo_courses(),
        "contents": _nonzero(seed_local_rich.demo_contents()),
        "local_only": True,
    }


def seed_sources(*, local: bool, today: date | None = None) -> list[dict]:
    """Every source this environment offers: the majors, then (local only) the demo."""
    from services.account_seed.seeder import packs

    sources = [_major_source(p, today=today) for p in packs().values()]
    if local:
        sources.append(local_demo_source())
    return sources


def is_upcoming(due: date, today: date) -> bool:
    return today < due <= today + timedelta(days=UPCOMING_DAYS)
