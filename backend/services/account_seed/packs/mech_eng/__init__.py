"""Mechanical Engineering seed pack.

Student profile: a confident MATLAB programmer and solid on Physics 1
kinematics, steady but slipping in multivariable calculus once integrals
arrive, and genuinely struggling with trusses in Statics.
"""
from __future__ import annotations

from services.account_seed.schema import (
    MajorPack,
)

from .ek125 import EK125
from .ek301 import EK301
from .ma225 import MA225
from .py211 import PY211

# ---------------------------------------------------------------------------
# The pack
# ---------------------------------------------------------------------------

PACK = MajorPack(
    key="mech_eng",
    label="Mechanical Engineering",
    blurb=(
        "A mechanical engineering sophomore: MATLAB, statics, multivariable calculus and physics, with the calculus midterm still ahead."
    ),
    year="Sophomore",
    courses=[EK125, EK301, MA225, PY211],
    total_xp=1140,
    streak_days=4,
)
