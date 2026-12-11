"""Signals: what a concept's recent history says that its mastery alone does
not (build spec 6.2 and 7.4, ``docs/design/graph-mode-spec.html``).

Three signals ride on top of the seven stages:

    mix_up   The same wrong option, on the same question, in two or more
             attempts — one idea being confused, not a gap in effort.
    stuck    Plenty of answers across several attempts and never a run of
             three right. The fix is underneath it, not more of the same.
    resting  Heavily practised and no longer moving. Nothing is wrong; it can
             be left alone.

The rules are the build spec's (7.4), which differ from the design board's.
The board specifies Misconception off the ``misconceptions`` table and
Wheelspin off ``learner_state``. Both exist now (the learning loop's, spec
§13), but neither says what these signals say: a ``misconceptions`` row is
recorded by the loop's grader and the quiz's confident wrong answers, keyed by
the misconception, not by the option a student picked again; and
``learner_state`` holds the current belief, not the run of answers that makes
a student stuck. The spec's rules read the answers themselves (the old quiz's
``quiz_responses`` and ``quiz_attempts``, and quiz v2's
``quiz_v2_item_responses``) and ``node_mastery_events``.

Thresholds are starting points and live here as named constants so they can be
agreed in one place (build spec 7.4).

Pure functions: ``map.py`` reads the history and hands it over as ``Activity``.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from .model import Concept

#: The bounded window the responses are read over, in days.
WINDOW_DAYS = 30
#: Resting looks at a shorter, fixed window: the build spec's 14 days.
RESTING_WINDOW_DAYS = 14

#: Stuck: this many responses on the concept, over at least this many
#: attempts, with never a run of ``STUCK_RUN`` correct.
STUCK_RESPONSES = 8
STUCK_ATTEMPTS = 2
STUCK_RUN = 3

#: Resting: this many answers in the 14-day window, with mastery moving less
#: than this much in total over the same days (0..1 units).
RESTING_RESPONSES = 10
RESTING_DELTA = 0.05

#: Mix-up: the same wrong option on the same question, in this many attempts.
MIX_UP_ATTEMPTS = 2


@dataclass
class Response:
    """One answer: an old quiz's ``quiz_responses`` row, or a quiz v2
    ``quiz_v2_item_responses`` row."""

    #: The attempt it belongs to (a quiz v2 session is one) — Mix-up counts
    #: ATTEMPTS, not answers, so a student clicking the same wrong option
    #: twice in one sitting is not a pattern.
    attempt_id: str
    #: The stable identity of the question (``quiz/identity.question_hash``).
    #: Empty when the attempt's questions could not be read.
    question_hash: str
    #: The option picked; None for an answer that picked no option (a written
    #: answer, every quiz v2 answer). Mix-up compares options, so it skips
    #: those; every other signal counts them.
    selected_index: int | None
    is_correct: bool


@dataclass
class Activity:
    """One concept's recent history, summarised by ``map.py``."""

    #: Responses in the window, oldest first.
    responses: list[Response] = field(default_factory=list)
    #: Answers in the 14-day window that move mastery, and the mastery
    #: events' summed delta over the same days (``node_mastery_events``).
    responses_14d: int = 0
    net_14d: float = 0.0

    @property
    def attempts(self) -> int:
        return len({r.attempt_id for r in self.responses})


@dataclass
class Signal:
    key: str
    name: str
    #: The short label beside the concept on the map (spec M24), in the
    #: student's own numbers: "same mistake ×2", "12 tries, no streak".
    label: str
    #: One sentence a student reads, with a number in it.
    says: str


def _longest_correct_run(responses: list[Response]) -> int:
    best = run = 0
    for r in responses:
        run = run + 1 if r.is_correct else 0
        best = max(best, run)
    return best


def _mix_up(concept: Concept, act: Activity) -> Signal | None:
    """The same wrong option, on the same question, in 2+ attempts."""
    seen: dict[tuple[str, int], set[str]] = {}
    for r in act.responses:
        if r.is_correct or not r.question_hash or r.selected_index is None:
            continue
        seen.setdefault((r.question_hash, r.selected_index), set()).add(r.attempt_id)
    worst = max((len(a) for a in seen.values()), default=0)
    if worst < MIX_UP_ATTEMPTS:
        return None
    return Signal(
        key="mix_up",
        name="Mix-up",
        label=f"same mistake ×{worst}",
        says=(
            f"You've picked the same wrong answer on {concept.name} in {worst} "
            "separate attempts. That reads like one idea being mixed up, not a "
            "gap in effort."
        ),
    )


def _stuck(concept: Concept, act: Activity) -> Signal | None:
    """Effort without traction: lots of answers, never three right in a row."""
    if len(act.responses) < STUCK_RESPONSES or act.attempts < STUCK_ATTEMPTS:
        return None
    if _longest_correct_run(act.responses) >= STUCK_RUN:
        return None
    return Signal(
        key="stuck",
        name="Stuck",
        label=f"{len(act.responses)} tries, no streak",
        says=(
            f"You've answered {concept.name} {len(act.responses)} times across "
            f"{act.attempts} attempts and never got {STUCK_RUN} right in a row. "
            "That isn't a lack of effort: the gap is underneath it."
        ),
    )


def _resting(concept: Concept, act: Activity) -> Signal | None:
    """Heavily practised and no longer moving: it can be left alone."""
    if act.responses_14d < RESTING_RESPONSES or abs(act.net_14d) >= RESTING_DELTA:
        return None
    return Signal(
        key="resting",
        name="Resting",
        label=f"{act.responses_14d} answers, {round(act.net_14d * 100):+d}",
        says=(
            f"{concept.name} has had {act.responses_14d} answers in the last "
            f"{RESTING_WINDOW_DAYS} days and moved almost nothing. It will hold."
        ),
    )


def signals_for(concept: Concept, act: Activity | None) -> list[Signal]:
    """Every signal this concept is wearing, strongest claim first.

    A concept with no recent history wears none — silence is the common case
    and must stay cheap.
    """
    if act is None:
        return []
    found = [rule(concept, act) for rule in (_mix_up, _stuck, _resting)]
    return [s for s in found if s is not None]
