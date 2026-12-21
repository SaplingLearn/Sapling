"""Computer Science seed pack: a sophomore's fall semester across the BU CS core.

Strength profile: confident in CS 111 (Python), solid in CS 112 (data
structures), shaky on proofs in CS 131, mid-pack in CS 210 (C + assembly).
"""
from __future__ import annotations

from services.account_seed.schema import (
    MajorPack,
)

from .cs111 import CS111
from .cs112 import CS112
from .cs131 import CS131
from .cs210 import CS210

# ---------------------------------------------------------------------------
# The pack
# ---------------------------------------------------------------------------

PACK = MajorPack(
    key="cs",
    label="Computer Science",
    blurb=(
        "A CS sophomore in the BU core: confident in Python, solid on data structures, shaky on proofs, halfway through C and assembly."
    ),
    year="Sophomore",
    courses=[CS111, CS112, CS131, CS210],
    total_xp=1480,
    streak_days=9,
)
