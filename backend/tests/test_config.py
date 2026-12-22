"""
Unit tests for the one score → tier map (PKG-14b, spec §11.2).

config.py's legacy tier function (0.75 / 0.45 / 0.1) is deleted; every caller
uses learning.bkt.tier_for on the spec §3.1 cuts TIER_UNEXPLORED_MAX /
BAND_NOVICE_MAX / BKT_PROFICIENT (0.10 / 0.30 / 0.95). The class name is kept
so the history of these boundary tests reads straight through.
"""
import pytest

from learning.bkt import tier_for
from learning.params import BAND_NOVICE_MAX, BKT_PROFICIENT, TIER_UNEXPLORED_MAX


class TestGetMasteryTier:
    # ── unexplored ────────────────────────────────────────────────────────────

    @pytest.mark.parametrize(
        ("score", "tier"),
        [
            pytest.param(0.0, "unexplored", id="zero"),
            pytest.param(0.09, "unexplored", id="just_below_struggling"),
            pytest.param(0.25, "struggling", id="mid_struggling"),
            pytest.param(0.29, "struggling", id="just_below_learning"),
            pytest.param(0.6, "learning", id="mid_learning"),
            pytest.param(0.94, "learning", id="just_below_mastered"),
            pytest.param(0.97, "mastered", id="mid_mastered"),
            pytest.param(1.0, "mastered", id="perfect_score"),
        ],
    )
    def test_score_inside_a_band_gets_its_tier(self, score, tier):
        assert tier_for(score) == tier

    def test_negative_is_rejected(self):
        # Clamping happens upstream; tier_for refuses a belief outside [0, 1]
        # (spec §Error semantics) instead of classifying it.
        with pytest.raises(ValueError):
            tier_for(-1.0)

    # ── struggling ────────────────────────────────────────────────────────────

    def test_at_struggling_threshold(self):
        assert tier_for(TIER_UNEXPLORED_MAX) == "struggling"

    # ── learning ──────────────────────────────────────────────────────────────

    def test_at_learning_threshold(self):
        assert tier_for(BAND_NOVICE_MAX) == "learning"

    # ── mastered ──────────────────────────────────────────────────────────────

    def test_at_mastered_threshold(self):
        assert tier_for(BKT_PROFICIENT) == "mastered"

    def test_cuts_are_the_spec_3_1_mirror(self):
        assert (TIER_UNEXPLORED_MAX, BAND_NOVICE_MAX, BKT_PROFICIENT) == (0.10, 0.30, 0.95)
