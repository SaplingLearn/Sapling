"""Is this question worth asking THIS student? (spec §16.3)

Every item gets a score ``U`` in 0..1 before it is served. An item below the
threshold is dropped and regenerated once; a session whose average is too low
sends the planner back to relax its type fit and try again.

The point is not quality in the abstract. A perfectly written question about
something the student already has mastered, or that is not on their exam, or
that they answered last Tuesday, is a waste of the ninety seconds they have —
and the five minutes of a quiz is the scarcest thing in the product. ``U``
weighs six things, and three of them are about the STUDENT rather than the
question:

====================================================================
``relevance``  0.30  is it about the concept they asked for
``objective``  0.20  is it on the syllabus, or on the next exam
``level``      0.15  does it ask for thinking, or for recall
``need``       0.15  do they need it — weak, stale, or a known misconception
``novelty``    0.10  have they just seen it
``grounding``  0.10  is it from their material, or invented
====================================================================

The weights are the spec's. What is worth stating is why ``relevance`` is
twice anything else: an item about the wrong concept is not a bad question,
it is the wrong question, and no amount of being well-written rescues it.

Pure: arithmetic over numbers the caller measured. No I/O, no model, no
database — the embedding similarity, the verifier's verdict and the exam tags
are read by the checking step and handed in.
"""

from __future__ import annotations

from dataclasses import dataclass

#: Spec §16.3's weights. They sum to 1, and a test says so.
WEIGHTS: dict[str, float] = {
    "relevance": 0.30,
    "objective": 0.20,
    "level": 0.15,
    "need": 0.15,
    "novelty": 0.10,
    "grounding": 0.10,
}

#: Spec §16.3: below this, the item is dropped and regenerated once.
MIN_USEFULNESS = 0.45

#: And the session's average must clear this, or the planner relaxes its type
#: fit and tries again. A session of barely-acceptable questions is a bad
#: session even when every item passed on its own.
MIN_SESSION_AVERAGE = 0.6

#: Spec §16.3: the exam presets need items that ask for thinking.
MIN_EXAM_LEVEL_AVERAGE = 0.6

#: Spec §16.3's Bloom ladder. `apply`/`analyze` score highest, not
#: `evaluate`/`create`: a quiz question that asks a student to CREATE
#: something cannot be graded in ninety seconds, so scoring it top would
#: reward exactly the questions this product cannot ask well.
BLOOM_LEVEL: dict[str, float] = {
    "remember": 0.3,
    "understand": 0.6,
    "apply": 1.0,
    "analyze": 1.0,
    "evaluate": 0.9,
    "create": 0.9,
}

#: Spec §16.3: material is worth more than catalog, which is worth more than
#: invented. General is ALLOWED — a student with no library still gets a quiz
#: — it is just ranked lower when there is material to choose instead.
GROUNDING_SCORE: dict[str, float] = {
    "material": 1.0,
    "catalog": 0.7,
    "general": 0.5,
}

#: What an unknown `objective` scores: neither credit nor penalty. Most
#: courses have no exam tags, and scoring them 0 would make every item in
#: those courses look useless.
UNKNOWN_OBJECTIVE = 0.5

#: What an unmeasured `relevance` scores. Relevance is measured from the
#: passages an item was written from; an item written from the catalog or
#: from general knowledge has none, so there is nothing to measure. That
#: was scored 0, the score of an item about the WRONG concept, and at 30%
#: of the total it sank them: a `remember` question could never reach the
#: floor, and a student past two-thirds mastery with no uploads had every
#: question dropped. "General is allowed, just ranked lower" (§16.3): the
#: lower grounding score already ranks it lower.
UNKNOWN_RELEVANCE = 0.5

#: Spec §16.3's `need` bonuses, on top of (1 - mastery).
STALE_BONUS = 0.2
MISCONCEPTION_BONUS = 0.3


@dataclass(frozen=True)
class Signals:
    """What the checking step measured about one item."""

    #: Embedding similarity of the item to its concept and focus section,
    #: rescaled to 0..1. The verifier must also agree it is about that
    #: concept — a high similarity on an item the verifier rejected is 0.
    #: None when there were no passages to measure it against.
    relevance: float | None
    #: The item's grounding: material, catalog or general.
    grounding: str
    #: The writer's Bloom level.
    bloom: str = "understand"
    #: Overlap with the syllabus objectives or the exam's coverage. None when
    #: the course has no tags, which is most of them.
    objective: float | None = None
    #: The student's shown mastery of the concept, 0..1.
    mastery: float = 0.5
    #: The concept is past its retention target.
    stale: bool = False
    #: The item targets a misconception this student actually holds.
    targets_misconception: bool = False
    #: Max similarity to anything this student saw in the last 30 days.
    recent_similarity: float = 0.0
    #: The verifier agreed the item is about the concept it claims. False
    #: makes relevance 0 however similar the text was.
    verifier_agrees: bool = True


def _clamp(value: float) -> float:
    return min(1.0, max(0.0, float(value)))


def components(signals: Signals) -> dict[str, float]:
    """The six parts, each 0..1, stored on `generation_meta` for analytics
    and for the "Why this question?" popover (spec §16.5)."""
    measured = (UNKNOWN_RELEVANCE if signals.relevance is None
                else _clamp(signals.relevance))
    relevance = measured if signals.verifier_agrees else 0.0
    need = _clamp(
        (1.0 - _clamp(signals.mastery))
        + (STALE_BONUS if signals.stale else 0.0)
        + (MISCONCEPTION_BONUS if signals.targets_misconception else 0.0)
    )
    return {
        "relevance": relevance,
        "objective": UNKNOWN_OBJECTIVE if signals.objective is None
        else _clamp(signals.objective),
        "level": BLOOM_LEVEL.get(signals.bloom, BLOOM_LEVEL["understand"]),
        "need": need,
        "novelty": _clamp(1.0 - _clamp(signals.recent_similarity)),
        "grounding": GROUNDING_SCORE.get(signals.grounding, GROUNDING_SCORE["general"]),
    }


def score(signals: Signals) -> float:
    """``U`` for one item (spec §16.3)."""
    parts = components(signals)
    return round(sum(WEIGHTS[name] * value for name, value in parts.items()), 4)


def is_useful(signals: Signals) -> bool:
    """Whether the item clears the bar on its own."""
    return score(signals) >= MIN_USEFULNESS


@dataclass(frozen=True)
class SessionVerdict:
    """Whether a set of items is a good enough session."""

    average: float
    level_average: float
    good_enough: bool
    #: Why not, when it is not — for the log, not for the student.
    reason: str = ""


def judge_session(scored: list[float], levels: list[float] | None = None,
                  *, exam_preset: bool = False) -> SessionVerdict:
    """Spec §16.3: the session average must clear MIN_SESSION_AVERAGE, and an
    exam preset's items must average enough Bloom level to be exam-like.

    An empty set is not good enough — a session of nothing is not a session,
    and saying so here is what makes the "not enough items" error reachable.
    """
    if not scored:
        return SessionVerdict(0.0, 0.0, False, "no items")
    average = sum(scored) / len(scored)
    level_average = sum(levels) / len(levels) if levels else 0.0
    if average < MIN_SESSION_AVERAGE:
        return SessionVerdict(average, level_average, False,
                              f"session average {average:.2f} below {MIN_SESSION_AVERAGE}")
    if exam_preset and levels and level_average < MIN_EXAM_LEVEL_AVERAGE:
        return SessionVerdict(average, level_average, False,
                              f"exam preset level average {level_average:.2f} too low")
    return SessionVerdict(average, level_average, True)


def keep_best(items: list[tuple[str, float]], wanted: int) -> list[str]:
    """The `wanted` highest-scoring item ids (spec §16.3).

    Ties break on the id, so a session built twice from the same candidates
    serves the same items — a quiz that reshuffled on a retry would make the
    repetition guard and the E2E journeys meaningless.
    """
    ranked = sorted(items, key=lambda pair: (-pair[1], pair[0]))
    return [item_id for item_id, _ in ranked[:max(0, wanted)]]


def why_this_question(signals: Signals) -> list[str]:
    """The "Why this question?" popover's reasons (spec §16.5).

    The student's own words for what the numbers mean — said only when the
    signal is actually strong, because a popover that lists every possible
    reason every time says nothing.
    """
    reasons: list[str] = []
    if signals.targets_misconception:
        reasons.append("You've missed this before")
    if signals.stale:
        reasons.append("It's been a while since you practised this")
    if signals.mastery < 0.5:
        reasons.append("This one is still shaky")
    if signals.objective is not None and signals.objective >= 0.7:
        reasons.append("It's on your next exam")
    if signals.grounding == "material":
        reasons.append("Built from your own materials")
    elif signals.grounding == "general":
        reasons.append("General practice — add notes for questions from your materials")
    return reasons


__all__ = [
    "BLOOM_LEVEL",
    "GROUNDING_SCORE",
    "MIN_EXAM_LEVEL_AVERAGE",
    "MIN_SESSION_AVERAGE",
    "MIN_USEFULNESS",
    "MISCONCEPTION_BONUS",
    "STALE_BONUS",
    "UNKNOWN_OBJECTIVE",
    "WEIGHTS",
    "SessionVerdict",
    "Signals",
    "components",
    "is_useful",
    "judge_session",
    "keep_best",
    "score",
    "why_this_question",
]
