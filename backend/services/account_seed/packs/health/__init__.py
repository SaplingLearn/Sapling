"""Health Science seed pack (BU Sargent pre-nursing / health track).

Student profile: strong on the people-and-systems side (Health Professions,
Nutrition), shaky on the quantitative side of Epidemiology, and mid-way
through the memorisation grind of Gross Anatomy.
"""
from __future__ import annotations

from services.account_seed.schema import (
    MajorPack,
)

from .hp151 import HP151
from .hs201 import HS201
from .hs300 import HS300
from .hs369 import HS369

# ---------------------------------------------------------------------------
# The pack
# ---------------------------------------------------------------------------

PACK = MajorPack(
    key="health",
    label="Health Science",
    blurb=(
        "A Sargent health science sophomore: at home in health professions and nutrition, working hard at epidemiology and gross anatomy."
    ),
    year="Sophomore",
    courses=[HP151, HS201, HS300, HS369],
    total_xp=1380,
    streak_days=9,
)
