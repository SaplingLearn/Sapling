"""Business Administration seed pack: a Questrom sophomore's semester.

Strength profile: strongest in MO 221 (people and teams), comfortable in
MK 323 and SM 131, struggling with the mechanics of AC 221 (accounting).
"""
from __future__ import annotations

from services.account_seed.schema import (
    MajorPack,
)

from .ac221 import AC221
from .mk323 import MK323
from .mo221 import MO221
from .sm131 import SM131

# ---------------------------------------------------------------------------
# The pack
# ---------------------------------------------------------------------------

PACK = MajorPack(
    key="business",
    label="Business Administration",
    blurb=(
        "A Questrom sophomore: strong on people and teams, comfortable in marketing and strategy, struggling with the mechanics of accounting."
    ),
    year="Sophomore",
    courses=[SM131, AC221, MK323, MO221],
    total_xp=1120,
    streak_days=4,
)
