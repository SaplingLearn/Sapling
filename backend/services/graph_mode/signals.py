"""Signals: what a concept's recent history says that its mastery alone does
not (handoff §4.2, design board ``docs/design/graph-mode/Signals.dc.html``).

Three signals ride on top of the seven stages:

    mix_up   The same concept failed twice running — a wall, not a gap.
    stuck    Effort without traction: plenty of answers, mastery not moving,
             and still weak. The fix is underneath it, not more of the same.
    resting  Proficient, heavily practised this week, and no longer moving.
             Nothing is wrong; it can be left alone.

**Where these differ from the design board.** The board specifies Misconception
off a ``misconceptions`` table (``wrong_key``, ``count``, ``resolved_at``) and
Wheelspin off ``learner_state`` (``opps``, ``max_streak_unassisted``,
``unassisted_next``). Neither table exists in this codebase — the only
``misconceptions`` column is ``course_concept_stats.common_misconceptions``,
which is class-wide text, not per-student. So both are derived here from what
IS recorded per student: ``node_mastery_events`` (every mastery change, with
its delta) and ``quiz_attempts`` (score, total, concept). The intent is the
board's; the evidence is what the schema actually holds.

Thresholds are starting points and live here as named constants so they can be
agreed in one place (handoff §7.4).

Pure functions: ``map.py`` reads the history and hands it over as ``Activity``.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from .forecast import MASTERY_LEARNING_MIN, MASTERY_MASTERED_MIN
from .model import Concept

#: The window every signal looks back over, in days. Matches the week the
#: Study page and ``week_delta`` already use.
WINDOW_DAYS = 7

#: Mastery movement smaller than this counts as "not moving" (0..1 units).
FLAT_DELTA = 0.02

#: Answers in the window before "lots of effort" is a fair thing to say.
STUCK_ANSWERS = 10
#: Resting asks for more than stuck: it is telling a student to STOP, so it
#: should be slower to fire. The design board's number.
RESTING_ANSWERS = 20

#: Consecutive failed attempts on one concept before it reads as a wall.
MIX_UP_FAILURES = 2
#: An attempt scoring at or below this fraction counts as failed.
MIX_UP_SCORE = 0.5


@dataclass
class Activity:
    """One concept's recent history, summarised by ``map.py``."""

    #: Mastery events in the window — how many answers touched this concept.
    answers: int = 0
    #: Summed mastery delta over the window (0..1 units; may be negative).
    net: float = 0.0
    #: Completed quiz attempts in the window.
    attempts: int = 0
    #: Most recent run of consecutive failed attempts.
    failed_runs: int = 0


@dataclass
class Signal:
    key: str
    name: str
    #: One sentence a student reads, with a number in it.
    says: str


@dataclass
class SignalSet:
    signals: list[Signal] = field(default_factory=list)


def _mix_up(concept: Concept, act: Activity) -> Signal | None:
    if act.failed_runs < MIX_UP_FAILURES:
        return None
    return Signal(
        key="mix_up",
        name="Mix-up",
        says=(
            f"You've hit the same wall {act.failed_runs} times on {concept.name}. "
            "That reads like one idea being mixed up, not a gap in effort."
        ),
    )


def _stuck(concept: Concept, act: Activity) -> Signal | None:
    if concept.p >= MASTERY_LEARNING_MIN:
        return None
    if act.answers < STUCK_ANSWERS or act.net >= FLAT_DELTA:
        return None
    return Signal(
        key="stuck",
        name="Stuck",
        says=(
            f"You've answered {concept.name} {act.answers} times this week and it "
            "has barely moved. That isn't a lack of effort: the gap is underneath it."
        ),
    )


def _resting(concept: Concept, act: Activity) -> Signal | None:
    if concept.p < MASTERY_MASTERED_MIN:
        return None
    if act.answers < RESTING_ANSWERS or abs(act.net) >= FLAT_DELTA:
        return None
    return Signal(
        key="resting",
        name="Resting",
        says=(
            f"You've given {concept.name} {act.answers} answers this week and it "
            "moved almost nothing. It is solid and it will hold."
        ),
    )


def signals_for(concept: Concept, act: Activity | None) -> list[Signal]:
    """Every signal this concept is wearing, strongest claim first.

    A concept with no recent history wears none — silence is the common case
    and must stay cheap.
    """
    if act is None:
        return []
    found = [
        rule(concept, act) for rule in (_mix_up, _stuck, _resting)
    ]
    return [s for s in found if s is not None]
