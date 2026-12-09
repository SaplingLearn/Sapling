"""What formats this student is good at (spec §19.2.3, §19.4 Q6).

Quiz v2 answers 26 kinds of question, and the kinds are not interchangeable.
A student who recognises every definition and cannot apply one is a different
student from the reverse, and before v2 the loop could not tell them apart —
the old quiz wrote only `mc`, so every observation looked the same.

This reads the mastery journal's ``surface_type`` (A158) and reports, per
format, the share of FIRST UNASSISTED attempts the student got right, and
how well their stated confidence tracked it.

Two readers:

* the **learner brief**, which says "strong at recall, weak at transfer:
  prefer teachback" in one line, so the Tutor teaches accordingly;
* the **quiz's own planner**, which reads it back as the learned type
  preference (§6.3), nudging inside the student's selected set.

What it is NOT: it never reaches the grader. Invariant 8 — student words
never steer the grader — extends to facts ABOUT the student: a grader told
"this student is weak at transfer" would mark a transfer answer differently,
and the measurement would stop measuring.

Pure: rows in, numbers out. No I/O, no model, no database.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass

#: The quiz v2 groups (services/quiz_v2/catalog.py's), as the brief talks
#: about them. Named here rather than imported so this module stays inside
#: learning/ and pure — the invariant suite scans its imports.
FORMAT_FAMILIES: dict[str, tuple[str, ...]] = {
    "recall": ("mc", "tf", "fill", "short"),
    "exam": ("data", "passage", "design", "scenario", "why", "case"),
    "reasoning": ("explain", "connect", "compare", "flaw", "dialogue"),
    "visual": ("label", "sequence", "sketch", "sort", "highlight", "position"),
    "quantitative": ("calc", "steps", "manip", "predict", "build"),
}

#: Below this many first unassisted attempts a share is noise. The brief says
#: nothing rather than "0% at transfer" from one answer — a line that would
#: be both wrong and discouraging.
MIN_ATTEMPTS = 4

#: A family at or below this is worth naming as a weakness; at or above the
#: other, as a strength. Between them the student is simply fine at it, and
#: saying so would fill the brief with nothing.
WEAK_AT = 0.5
STRONG_AT = 0.8


@dataclass(frozen=True)
class FormatStat:
    """One format's record, from first unassisted attempts only."""

    key: str
    attempts: int
    correct: int
    #: Mean |stated confidence − outcome|. Lower is better calibrated; None
    #: when the student stated none.
    calibration_error: float | None = None

    @property
    def accuracy(self) -> float:
        return self.correct / self.attempts if self.attempts else 0.0

    @property
    def meaningful(self) -> bool:
        return self.attempts >= MIN_ATTEMPTS


def _first_unassisted(rows: Iterable[Mapping]) -> list[Mapping]:
    """One row per question, the student's FIRST attempt, with no help.

    First because a second attempt on a revealed item measures memory of the
    reveal; unassisted because a hinted answer measures the hint. Those are
    the loop's own rules for what counts as an independent attempt, applied
    here so this report and the learner model agree about what happened.
    """
    seen: set[str] = set()
    kept: list[Mapping] = []
    for row in sorted(rows, key=lambda r: (str(r.get("created_at") or ""), str(r.get("id") or ""))):
        question = str(row.get("question_hash") or row.get("id") or "")
        if not question or question in seen:
            continue
        seen.add(question)
        if row.get("assisted") or int(row.get("max_rung") or 0) > 0:
            continue
        if row.get("same_session_recheck"):
            continue
        kept.append(row)
    return kept


def profile(rows: Iterable[Mapping]) -> dict[str, FormatStat]:
    """Per-format statistics from mastery-journal rows.

    Each row needs ``surface_type`` (A158), ``correct``, and optionally
    ``student_confidence``. Rows with no surface — every row the loop itself
    writes — are skipped: this is a report about QUIZ formats.
    """
    buckets: dict[str, list[Mapping]] = {}
    for row in _first_unassisted(rows):
        surface = row.get("surface_type")
        if isinstance(surface, str) and surface:
            buckets.setdefault(surface, []).append(row)

    stats: dict[str, FormatStat] = {}
    for key, rows_for_key in buckets.items():
        correct = sum(1 for r in rows_for_key if r.get("correct"))
        errors = [
            abs(float(r["student_confidence"]) - (1.0 if r.get("correct") else 0.0))
            for r in rows_for_key
            if r.get("student_confidence") is not None
        ]
        stats[key] = FormatStat(
            key=key,
            attempts=len(rows_for_key),
            correct=correct,
            calibration_error=sum(errors) / len(errors) if errors else None,
        )
    return stats


def by_family(stats: Mapping[str, FormatStat]) -> dict[str, FormatStat]:
    """The same record rolled up to the five families the brief talks in.

    A student rarely answers enough `sketch` items for `sketch` alone to mean
    anything; "visual" does.
    """
    rolled: dict[str, FormatStat] = {}
    for family, keys in FORMAT_FAMILIES.items():
        members = [stats[k] for k in keys if k in stats]
        if not members:
            continue
        attempts = sum(m.attempts for m in members)
        errors = [m.calibration_error for m in members if m.calibration_error is not None]
        rolled[family] = FormatStat(
            key=family,
            attempts=attempts,
            correct=sum(m.correct for m in members),
            calibration_error=sum(errors) / len(errors) if errors else None,
        )
    return rolled


def brief_line(stats: Mapping[str, FormatStat]) -> str:
    """One line for the learner brief, or "" when there is nothing to say.

    Deliberately short and deliberately silent by default: the brief has a
    hard character budget, and a sentence about formats is worth its space
    only when it would change how the Tutor teaches.
    """
    families = {k: s for k, s in by_family(stats).items() if s.meaningful}
    if not families:
        return ""
    strong = sorted(
        (k for k, s in families.items() if s.accuracy >= STRONG_AT),
        key=lambda k: -families[k].accuracy,
    )
    weak = sorted(
        (k for k, s in families.items() if s.accuracy <= WEAK_AT),
        key=lambda k: families[k].accuracy,
    )
    if not strong and not weak:
        return ""
    parts = []
    if strong:
        parts.append(f"strong at {strong[0]}")
    if weak:
        parts.append(f"weak at {weak[0]}")
    return "Formats: " + ", ".join(parts) + "."


def planner_preferences(stats: Mapping[str, FormatStat], *, nudge: float = 0.2) -> dict[str, float]:
    """Per-type nudges for the quiz planner (spec §6.3).

    A format the student is WEAK at is nudged UP, not down: the quiz's job is
    to move mastery, and practising what you are already good at moves none.
    This is the opposite of what a recommendation engine would do, and it is
    the right way round for a study tool.

    Bounded by `nudge` either way, and the planner clamps it again — it
    reorders within the student's selected set and never adds to it.
    """
    preferences: dict[str, float] = {}
    for key, stat in stats.items():
        if not stat.meaningful:
            continue
        # accuracy 0 -> +nudge, accuracy 1 -> -nudge, linear between.
        preferences[key] = round(nudge * (1.0 - 2.0 * stat.accuracy), 4)
    return preferences


__all__ = [
    "FORMAT_FAMILIES",
    "MIN_ATTEMPTS",
    "STRONG_AT",
    "WEAK_AT",
    "FormatStat",
    "brief_line",
    "by_family",
    "planner_preferences",
    "profile",
]
