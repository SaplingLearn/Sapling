"""Psychology major seed pack: a sophomore psychology student.

Strengths vary by course on purpose: confident in the intro survey course
(PS 101) and in developmental theory (PS 241), solid on neuron basics but
weaker on neurotransmitter systems and sensory pathways (PS 231), and
genuinely struggling with inferential statistics in Experimental Design
(PS 211).
"""
from __future__ import annotations

from services.account_seed.schema import (
    MajorPack,
)

from .ps101 import PS101
from .ps211 import PS211
from .ps231 import PS231
from .ps241 import PS241

# ---------------------------------------------------------------------------
# The pack
# ---------------------------------------------------------------------------

PACK = MajorPack(
    key="psychology",
    label="Psychology",
    blurb=(
        "A psychology sophomore across intro psych, research methods, the brain and development, with statistics the weak spot."
    ),
    courses=[PS101, PS211, PS231, PS241],
    total_xp=1120,
    streak_days=4,
)
