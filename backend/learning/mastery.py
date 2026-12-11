"""The Mastered badge's held-up rule (spec §13 A158). Pure: stdlib + learning.

Mastered is earned, not rounded up to. Belief and answer counts alone
(`bkt.is_mastered`: ≥ 98% and three strong unassisted answers) can all come
from one sitting, so the badge also needs the concept to have HELD UP: a
correct answer on a strong channel, with no help, at least
POSTTEST_WINDOWS_DAYS[0] (7) days after the concept's first graded answer —
the same first window the delayed post-test measures retention at (A112).
That answer is necessarily on a different day from the first, so "shown on
two days" needs no rule of its own.

Reads journal rows (`node_mastery_events`, void rows already left out by the
caller): node_id, created_at, event_type, channel, correct, assisted,
max_rung. A row of another event type, or one missing what the rule needs,
is never a held-up answer.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Literal
from datetime import datetime, timedelta

from learning.bkt import band
from learning.evidence import EVIDENCE_EVENT_TYPE
from learning.learner_state import _parse_ts
from learning.params import POSTTEST_WINDOWS_DAYS, STRONG_CHANNELS

#: How long after a concept's first graded answer a strong unassisted correct
#: answer shows it held up: the post-test's first window (A112).
HELD_UP_AFTER = timedelta(days=POSTTEST_WINDOWS_DAYS[0])


def _held_up_answer(row: Mapping) -> bool:
    return (
        row.get("channel") in STRONG_CHANNELS
        and row.get("correct") is True
        and row.get("assisted") is False
        and row.get("max_rung") == 0
    )


def held_up_nodes(event_rows: Iterable[Mapping]) -> set[str]:
    """The nodes whose journal shows a held-up answer (module docstring)."""
    first: dict[str, datetime] = {}
    held: set[str] = set()
    for row in event_rows:
        if row.get("event_type") != EVIDENCE_EVENT_TYPE:
            continue
        node_id, at = row.get("node_id"), _parse_ts(row.get("created_at"))
        if not isinstance(node_id, str) or at is None:
            continue
        start = first.setdefault(node_id, at)
        start = first[node_id] = min(start, at)
        if _held_up_answer(row) and at - start >= HELD_UP_AFTER:
            held.add(node_id)
    return held


LadderTier = Literal["mastered", "learning", "struggling", "unexplored"]
_BAND_TIER: dict[str, LadderTier] = {"novice": "struggling", "develop": "learning", "profic": "mastered"}


def ladder_tier(skill: float | None) -> LadderTier:
    """A skill as the four-tier vocabulary older readers keep, cut by the one
    ladder (spec §13 A160; frontend lib/levels.ts LEVEL_TIER): Not started
    (None) is "unexplored", then "struggling" (Getting started, below
    BAND_NOVICE_MAX), "learning" (Developing) and "mastered" — which on the
    ladder reads Proficient. The Mastered BADGE is `held_up_nodes` plus
    `bkt.is_mastered`, never a tier."""
    if skill is None:
        return "unexplored"
    return _BAND_TIER[band(skill)]
