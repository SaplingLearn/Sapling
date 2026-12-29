"""Biology major seed pack: a sophomore pre-med-track biology student.

Strengths vary by course on purpose: comfortable with evolution/ecology
(BI 107), solid on the central dogma but shaky on linkage mapping (BI 108),
genuinely struggling with the physical-chemistry side of CH 101, and early in
the signalling half of Cell Biology (BI 203).
"""
from __future__ import annotations

from services.account_seed.schema import (
    MajorPack,
)

from .bi107 import BI107
from .bi108 import BI108
from .bi203 import BI203
from .ch101 import CH101

# ---------------------------------------------------------------------------
# The pack
# ---------------------------------------------------------------------------

PACK = MajorPack(
    key="biology",
    label="Biology",
    blurb=(
        "A biology sophomore juggling two intro bio courses, general chemistry and cell biology, strongest on evolution and weakest on chemistry."
    ),
    courses=[BI107, BI108, CH101, BI203],
    total_xp=1480,
    streak_days=9,
)
