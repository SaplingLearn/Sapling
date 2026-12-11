"""The three hints on a quiz item (spec §19.3.2, §19.4 Q4).

The old quiz's hints were decoration: a sentence the writer produced with the
question, stored beside it, shown on request. These are ladder rungs, which
means three things change.

**They are graded teaching, in order.** H1 is a focus question with no
content — "what is the first thing you need?". H2 points at the passage the
item was built from, verbatim, from the item's own cited chunks. H3 is a
leading question about the very next step. A student who takes all three has
been taught, not told.

**They cost something.** Every rung served is recorded in the help ledger,
and the grade carries the floor (A99): a correct answer after any hint is
assisted, at half weight. That is what makes a hint a real choice rather
than a free peek.

**They are leak-checked before they are shown.** Learning-loop invariant 6 —
the answer is withheld until it is earned — and invariant 27 — every payload
served below H6 passes ``leak.detect_leak`` against the item's own answer.
A hint that states the answer is not a hint.

The quiz stops at H3. The ladder's H4 (a worked example), H5 (a completion
problem) and H6 (the full solution) all show the student a solution, and a
quiz item is a MEASUREMENT: once the answer is on the screen the item has
been spent, and the loop has its own surfaces for teaching that way. That is
the one thing this module is strict about, because it is the thing that
would quietly turn the quiz into a worksheet.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

from learning.ladder import Rung, intent
from learning.params import LOOP_SOURCE_CHUNKS_MAX, RUNG_ASSISTED_MAX

# `learning.leak` is imported INSIDE hint_for, not here. It is a PKG-06
# behaviour module, and `services/quiz_v2/items.py` imports this one, which
# puts it on `main.py`'s import graph — so a module-level import would load
# the loop's leak detector (and, through it, the loop state store) into every
# process at boot, for a feature most requests never touch.
# `tests/test_learning_zpd_policy.py::test_importing_the_app_loads_no_pkg06_module`
# is the fence; the cost is one dict lookup per hint, which is served at
# most three times per item.

logger = logging.getLogger(__name__)

#: Spec §19.4 Q4: H1 to H3 only, never H4 and above. The ladder's own
#: "assisted" band, which is exactly the rungs that do not show a solution.
MAX_QUIZ_RUNG = RUNG_ASSISTED_MAX
QUIZ_RUNGS: tuple[int, ...] = (1, 2, 3)

#: What the student is told when a hint had to be withheld. Not an error: the
#: hint is gone, the question is not, and the help floor is not charged for a
#: hint they never saw.
WITHHELD = "That hint would have given it away. Have another go."


class HintNotAvailable(ValueError):
    """A rung the quiz does not serve, or one past the item's hints."""


@dataclass(frozen=True)
class Hint:
    """One served rung."""

    rung: int
    text: str
    #: Where it came from, for the event log: `written` (the item's own
    #: hint), `passage` (H2, the cited chunk), `withheld`.
    source: str

    @property
    def withheld(self) -> bool:
        return self.source == "withheld"

    @property
    def charges_help(self) -> bool:
        """Whether the help ledger records this rung.

        A withheld hint charges nothing: the student saw no help, and
        flooring their grade for a sentence we decided not to show them
        would be charging them for our own caution.
        """
        return not self.withheld


def _passage_hint(chunks: list[str]) -> str:
    """H2's deterministic content: the cited passage, verbatim (A17).

    Deterministic rather than written: the point of H2 is "look at THIS",
    and a model paraphrase of the passage is a different claim from the
    passage. It is also the cheapest possible hint.
    """
    kept = [c.strip() for c in chunks if c and c.strip()][:LOOP_SOURCE_CHUNKS_MAX]
    return "\n\n".join(kept)


def available_rungs(hints: list[str]) -> list[int]:
    """Which rungs this item can actually serve."""
    return [rung for rung in QUIZ_RUNGS if rung <= len(hints)]


def hint_for(
    rung: int,
    *,
    hints: list[str],
    answer_text: str,
    chunks: list[str] | None = None,
    canonical_answer: str | None = None,
    correct_option: str | None = None,
) -> Hint:
    """The hint for one rung, leak-checked before it leaves (invariant 27).

    ``hints`` are the item's three stored hints, nudge to near-solution.
    ``answer_text`` is the item's own answer — what the hint must not state.
    ``chunks`` are the decrypted passages the item cites, for H2.

    Raises HintNotAvailable for a rung the quiz does not serve. That is
    deliberate and loud: a caller that asked for H4 has misunderstood what a
    quiz hint is, and silently serving H3 instead would hide the mistake.
    """
    if rung not in QUIZ_RUNGS:
        raise HintNotAvailable(
            f"the quiz serves H1..H{MAX_QUIZ_RUNG}; H{rung} shows a solution"
        )
    if rung > len(hints):
        raise HintNotAvailable(f"this item has {len(hints)} hint(s)")

    text = (hints[rung - 1] or "").strip()
    if rung == 2 and chunks:
        # H2's intent is "look at the passage" (RUNG_INTENT[H2]). When the
        # item cites one, the passage IS the hint.
        passage = _passage_hint(chunks)
        if passage:
            text, source = passage, "passage"
        else:
            source = "written"
    else:
        source = "written"
    if not text:
        raise HintNotAvailable(f"H{rung} is empty on this item")

    from learning import leak  # PKG-06: lazy, see the note at the imports

    verdict = leak.detect_leak(
        reference=answer_text,
        emitted=text,
        rung=Rung(rung),
        final_answer=answer_text,
        canonical_answer=canonical_answer,
        correct_option=correct_option,
    )
    if verdict.leaked:
        # Invariant 6: the answer is withheld until it is earned. A hint the
        # check rejects is not served, and the student is told plainly rather
        # than shown a blank.
        logger.warning("quiz_v2: hint H%d withheld (%s)", rung, verdict.detector)
        return Hint(rung=rung, text=WITHHELD, source="withheld")
    return Hint(rung=rung, text=text, source=source)


def rung_intent(rung: int) -> str:
    """What this rung is FOR — the ladder's own words, so a hint written for
    the quiz is written to the same brief as one written for the loop."""
    if rung not in QUIZ_RUNGS:
        raise HintNotAvailable(f"the quiz serves H1..H{MAX_QUIZ_RUNG}")
    return intent(Rung(rung))


def help_floor(rungs_served: list[int]) -> int:
    """The highest rung the student actually saw, for the grade's help floor.

    Read from what was SERVED, never from what was asked for: a hint that was
    withheld shows nothing and charges nothing (A99 takes the floor from the
    ledger immediately before the write, and the ledger records served rungs).
    """
    return max(rungs_served, default=0)


__all__ = [
    "MAX_QUIZ_RUNG",
    "QUIZ_RUNGS",
    "WITHHELD",
    "Hint",
    "HintNotAvailable",
    "available_rungs",
    "help_floor",
    "hint_for",
    "rung_intent",
]
