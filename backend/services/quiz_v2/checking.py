"""Is this written item fit to serve? (spec §6.5)

Five checks, in order, and the order is the point: each is cheaper than the
one after it, so a broken item is thrown away before anything expensive is
spent on it.

1. **Shape.** The payload and key parse as their type's models and pass that
   type's own validator (``services/quiz_v2/types``). A key naming option 4
   of three is caught here, for free.
2. **Arithmetic.** A ``calc``, a ``steps`` or a calculation-worded ``tf``
   has its worked solution recomputed with the safe parser. A model that
   wrote "6.4 / 2 = 3.4" is confident and wrong, and nothing downstream
   would notice.
3. **Gates.** The learning loop's own concept check and blind key solve
   (A145), on a model other than the writer's. ``dropped`` is never served;
   ``practice`` is served but is never evidence.
4. **Repetition.** The E6 question hash against what this student has been
   served recently.
5. **Top-up.** Dropped slots get ONE more batch. Still short, the session
   serves fewer items and says so — spec §11 is explicit that a few drops
   must never fail the whole session.

What this module does NOT do is call anything. The gate verdicts and the
recent hashes are read by the session service and handed in, so every
decision here is a pure function of what it was given and can be tested
without a model or a database.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from fractions import Fraction

from services.quiz_v2 import types
from services.quiz_v2.shared.algebra import parse_algebra
from services.quiz_v2.shared.numbers import numeric_value
from services.quiz_v2.shared.identity import question_hash
from services.quiz_v2.types.base import ItemInvalid
from services.quiz_v2.usefulness import MIN_USEFULNESS, Signals, score

logger = logging.getLogger(__name__)

#: Spec §11: a session with fewer than this is not a session, and the student
#: is told rather than served three questions and a shrug.
MIN_SERVABLE_ITEMS = 3

#: Handoff §10.3: and at least this share of what was asked for.
MIN_SERVABLE_SHARE = 0.6

#: Spec §6.5 step 5: ONE top-up batch. A retry loop on a drifting model burns
#: tokens without converging, and a slightly short quiz beats a slow one.
MAX_TOPUP_ROUNDS = 1

#: Spec §6.5 step 4: the repetition window.
REPETITION_WINDOW_DAYS = 30

#: Why an item was thrown away. Stored on generation_json for the operator,
#: and counted in the admin analytics' drop rate (§13).
SHAPE = "shape_invalid"
ARITHMETIC = "arithmetic_wrong"
GATE_DROPPED = "gate_dropped"
REPEAT = "recently_asked"
NOT_USEFUL = "below_usefulness"


@dataclass(frozen=True)
class Candidate:
    """One written item, before it is known to be servable."""

    slot: int
    type_key: str
    payload: dict
    key: dict
    concept_node_id: str | None = None
    #: The gate's verdict, from learning/quiz_gates.py::decide.
    gate_status: str = "verified"
    #: A132's lint codes, from learning/item_lint.py.
    lint_flags: tuple[str, ...] = ()
    signals: Signals | None = None
    #: Set when a TYPE-SPECIFIC verifier already checked this item's key
    #: against an independent solve — today only §4.16's diagram blind
    #: solve. The generic A124 gate cannot express a label item's key (it
    #: answers in letters and numbers, not chip placements), so without
    #: this every verified diagram would still read as key-unverified and
    #: no `label` item could ever be evidence.
    key_verified: bool = False
    #: The writer's three hints (§6.4 rule 5), in ladder order. Carried
    #: here so they are stored with the item they were written for; they
    #: are leak-checked when one is SERVED (`hints.hint_for`), not here.
    hints: tuple[str, ...] = ()

    def hash_of(self) -> str:
        """The E5 identity: the stem plus the options the student sees.

        Computed from the PAYLOAD, never the key, so two items that look the
        same to a student have the same identity whatever their keys say.
        """
        prompt = str(self.payload.get("prompt") or "")
        options = [
            str(o) for o in (
                self.payload.get("options")
                or self.payload.get("items")
                or self.payload.get("blocks")
                or self.payload.get("chips")
                or []
            )
        ]
        return question_hash(prompt, options)


@dataclass(frozen=True)
class Checked:
    """What the checking step decided about one candidate."""

    candidate: Candidate
    servable: bool
    #: True only when it may become evidence (A145: `verified` and no
    #: evidence-excluding lint flag).
    evidence_eligible: bool = False
    reason: str | None = None
    usefulness: float | None = None


def _arithmetic_ok(type_key: str, key: dict) -> bool:
    """Spec §6.5 step 2: recompute what the model claimed.

    Only for the types that carry a worked solution. Each step's stated
    value is checked against the expression beside it when there is one —
    a model that wrote "6.4 / 2 = 3.4" is confident and wrong, and nothing
    downstream would notice.
    """
    if type_key == "calc":
        worked = key.get("worked") or []
        return all(_line_checks(line) for line in worked if isinstance(line, str))
    if type_key == "steps":
        steps = key.get("steps") or []
        return all(
            _step_checks(step) for step in steps if isinstance(step, dict)
        )
    return True


def _step_checks(step: dict) -> bool:
    """A step's shown value says the same thing its graded value does.

    `show` is what the student reads after they answer and `value` is what
    their answer is graded against, so a step that grades 3.2 and shows
    "3.4 pg" marks a right answer wrong and then tells the student their
    right answer was wrong — the worst outcome in the product.
    """
    shown = str(step.get("show") or "")
    if not _line_checks(shown):
        return False
    graded = _arithmetic_side(str(step.get("value") or ""))
    displayed = _arithmetic_side(shown)
    if graded is None or displayed is None:
        return True
    tol = step.get("tol")
    slack = Fraction(str(tol)) if isinstance(tol, (int, float, str)) and tol else Fraction(0)
    return abs(graded - displayed) <= max(slack, abs(graded) * Fraction(1, 100))


#: Words in a worked line that are units or prose, not algebra. Stripped
#: before the line is read as arithmetic, so "6.4 pg / 2 = 3.2 pg after
#: meiosis I" is checked as "6.4 / 2 = 3.2".
_WORDS = re.compile(r"[A-Za-zµμ°%]+")


#: An operation written as a word, or a percent sign. Stripping these as
#: if they were units changes what the line says: "square root of 0.09 =
#: 0.3" became "0.09 = 0.3" and a correct Hardy-Weinberg item was thrown
#: away as wrong arithmetic (found with the real writer, twice in two
#: runs). A side that names one is not something this check can read.
_OPERATION = re.compile(
    r"%|\b(sqrt|roots?|log\w*|ln|exp|sin|cos|tan|squared|cubed|power|times|"
    r"plus|minus|half|halve[sd]?|doubled?|twice|thirds?|quarters?|divided|"
    r"percent)\b",
    re.IGNORECASE,
)


def _arithmetic_side(text: str) -> Fraction | None:
    """A worked line's side as an exact number, or None when it is not one.

    Units and prose are stripped first; what is left has to be arithmetic
    over numbers. None means "this is not a calculation I can check", which
    is NOT the same as "this is wrong".
    """
    if _OPERATION.search(text):
        return None
    bare = _WORDS.sub(" ", text).strip()
    if not bare or not any(ch.isdigit() for ch in bare):
        return None
    direct = numeric_value(bare)
    if direct is not None:
        return direct
    try:
        numerator, denominator = parse_algebra(bare)
    except Exception:  # noqa: BLE001 - unparseable is not disproved
        return None
    # A constant over a constant is a number; anything with a variable left in
    # it is not something this check can settle.
    if set(numerator) - {()} or set(denominator) - {()}:
        return None
    bottom = denominator.get((), Fraction(0))
    if not bottom:
        return None
    return numerator.get((), Fraction(0)) / bottom


def _line_checks(line: str) -> bool:
    """A worked line of the form "<expression> = <value>" computes.

    A line this cannot read as arithmetic PASSES. The check exists to catch
    a model writing "6.4 / 2 = 3.4", not to throw away a correct item whose
    worked solution happens to contain a sentence — and a solution is
    allowed to contain sentences.
    """
    if "=" not in line:
        return True
    left, _, right = line.rpartition("=")
    computed, stated = _arithmetic_side(left), _arithmetic_side(right)
    if computed is None or stated is None:
        return True
    # A hair of tolerance: a worked line is allowed to round what it shows
    # ("1/3 = 0.33"), and refusing that would fail honest items.
    return abs(computed - stated) <= max(
        Fraction(1, 100), abs(stated) * Fraction(1, 100)
    )


def check(
    candidate: Candidate,
    *,
    recent_hashes: frozenset[str] = frozenset(),
) -> Checked:
    """Run the five checks on one candidate (spec §6.5)."""
    try:
        types.validate_item(candidate.type_key, candidate.payload, candidate.key)
    except ItemInvalid as exc:
        logger.info("quiz_v2: slot %s dropped (%s)", candidate.slot, exc)
        return Checked(candidate, servable=False, reason=SHAPE)

    if not _arithmetic_ok(candidate.type_key, candidate.key):
        return Checked(candidate, servable=False, reason=ARITHMETIC)

    if candidate.gate_status == "dropped":
        # A145: a question the gates dropped is served to NO ONE.
        return Checked(candidate, servable=False, reason=GATE_DROPPED)

    if candidate.hash_of() in recent_hashes:
        return Checked(candidate, servable=False, reason=REPEAT)

    usefulness = score(candidate.signals) if candidate.signals else None
    if usefulness is not None and usefulness < MIN_USEFULNESS:
        return Checked(candidate, servable=False, reason=NOT_USEFUL,
                       usefulness=usefulness)

    return Checked(
        candidate,
        servable=True,
        evidence_eligible=_evidence_eligible(candidate),
        usefulness=usefulness,
    )


def _evidence_eligible(candidate: Candidate) -> bool:
    """A145 and A132: verified, and carrying no cue a student could use
    instead of knowing the answer."""
    from learning.quiz_evidence import evidence_exclusion

    if candidate.gate_status != "verified":
        return False
    return not evidence_exclusion(candidate.lint_flags)


@dataclass(frozen=True)
class Outcome:
    """What a whole round of checking produced."""

    served: list[Checked] = field(default_factory=list)
    dropped: list[Checked] = field(default_factory=list)
    #: How many more items the session still wants.
    short_by: int = 0

    @property
    def counts(self) -> dict[str, int]:
        """Per-reason drop counts, for generation_json and the drop-rate
        analytics. Plaintext enums and numbers only (invariant 14)."""
        tally: dict[str, int] = {}
        for item in self.dropped:
            if item.reason:
                tally[item.reason] = tally.get(item.reason, 0) + 1
        return tally

    @property
    def counts_by_type(self) -> dict[str, dict[str, int]]:
        """Per-type written/dropped counts (spec §13: the drop rate).

        Both halves, because a drop count alone cannot be read: three
        dropped `calc` items is a crisis out of four and a rounding error
        out of three hundred. Types with nothing written are absent rather
        than zero, so a session's row says what it actually attempted.

        Plaintext type keys and numbers only (invariant 14).
        """
        tally: dict[str, dict[str, int]] = {}
        for item in list(self.served) + list(self.dropped):
            key = getattr(item.candidate, "type_key", "") or ""
            if not key:
                continue
            row = tally.setdefault(key, {"written": 0, "dropped": 0})
            row["written"] += 1
        for item in self.dropped:
            key = getattr(item.candidate, "type_key", "") or ""
            if key in tally:
                tally[key]["dropped"] += 1
        return tally


def check_batch(
    candidates: list[Candidate],
    *,
    wanted: int,
    recent_hashes: frozenset[str] = frozenset(),
) -> Outcome:
    """Check a round of written items and say how short the session is."""
    results = [check(c, recent_hashes=recent_hashes) for c in candidates]
    served = [r for r in results if r.servable]
    dropped = [r for r in results if not r.servable]
    return Outcome(served=served, dropped=dropped,
                   short_by=max(0, wanted - len(served)))


def keep_best(results: list[Checked], wanted: int) -> list[Checked]:
    """Spec §16.3: when more items survive than the session needs, keep the
    most useful — and keep the session's own order among equals, so two
    identical runs serve the same quiz.
    """
    ranked = sorted(
        results,
        key=lambda r: (-(r.usefulness if r.usefulness is not None else 0.0),
                       r.candidate.slot),
    )
    return sorted(ranked[:max(0, wanted)], key=lambda r: r.candidate.slot)


#: Spec §9.3 serves at most five retry items, so five spares is the most a
#: session can ever use. Keeping more would be rows nobody reads.
MAX_SPARES = 5


def spares_from(results: list[Checked], wanted: int,
                *, limit: int = MAX_SPARES) -> list[Checked]:
    """The surplus `keep_best` would otherwise throw away (spec §9.3).

    The retry round serves ISOMORPHS of the missed items, written with the
    main batch. These already are that: same generation run, same sources,
    already checked, already deduped against the repetition guard — and
    free, because the model has already been paid for them.

    Ranked exactly as `keep_best` ranks, so the spares are the next-best
    items rather than whatever happened to be at the end of the list, and
    ordered by slot among themselves so two identical runs store the same
    spares.
    """
    ranked = sorted(
        results,
        key=lambda r: (-(r.usefulness if r.usefulness is not None else 0.0),
                       r.candidate.slot),
    )
    return sorted(ranked[max(0, wanted):][:max(0, limit)],
                  key=lambda r: r.candidate.slot)


def enough_to_serve(served: list[Checked], wanted: int | None = None) -> bool:
    """Is this enough of the quiz that was asked for to call it one?

    Spec §11: fewer than three is `not_enough_items`, not a short quiz.
    Handoff §10.3 adds the proportion: at least `MIN_SERVABLE_SHARE` of
    what was requested, so a twenty-question quiz that came back as four
    is told "we couldn't build this" rather than served as if it were the
    quiz the student asked for.
    """
    floor = float(MIN_SERVABLE_ITEMS)
    if wanted:
        floor = max(floor, MIN_SERVABLE_SHARE * wanted)
    return len(served) >= floor


__all__ = [
    "ARITHMETIC",
    "MAX_SPARES",
    "GATE_DROPPED",
    "MAX_TOPUP_ROUNDS",
    "MIN_SERVABLE_ITEMS",
    "MIN_SERVABLE_SHARE",
    "NOT_USEFUL",
    "REPEAT",
    "REPETITION_WINDOW_DAYS",
    "SHAPE",
    "Candidate",
    "Checked",
    "Outcome",
    "check",
    "check_batch",
    "enough_to_serve",
    "keep_best",
    "spares_from",
]
